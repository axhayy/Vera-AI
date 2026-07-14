const express = require("express");
const path = require("path");
const { compose, replyAction } = require("./src/composer");
const { rankedTriggers } = require("./src/planner");
const { ContextStore } = require("./src/state");

const app = express();
const store = new ContextStore();
const activityLogs = [];

app.use(express.json({ limit: "500kb" }));
app.use(express.static(path.join(__dirname, "public")));

function addLog(type, message, details = null) {
  activityLogs.push({
    ts: new Date().toISOString(),
    type,
    message,
    details,
  });
  if (activityLogs.length > 120) activityLogs.shift();
}

function safeId(value) {
  return String(value || "x").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
}

function conversationIdFor(action, trigger) {
  const target = action.customer_id || action.merchant_id || "unknown";
  return `conv_${safeId(target)}_${safeId(trigger.kind)}_${safeId(trigger.id).slice(-16)}`;
}

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/v1/healthz", (_req, res) => {
  res.json({
    status: "ok",
    uptime_seconds: store.uptimeSeconds(),
    contexts_loaded: store.counts(),
  });
});

app.get("/v1/metadata", (_req, res) => {
  res.json({
    team_name: process.env.TEAM_NAME || "Vera AI",
    team_members: (process.env.TEAM_MEMBERS || "Akshay").split(",").filter(Boolean),
    model: "deterministic-express-context-composer",
    approach: "stateful Express/Node composer: trigger ranking, category voice rules, consent checks, source-grounded WhatsApp copy, and fast reply routing",
    contact_email: process.env.CONTACT_EMAIL || "akshaykanha31@gmail.com",
    version: "0.1.0",
    submitted_at: "2026-04-26T08:00:00Z",
  });
});

app.post("/v1/context", (req, res) => {
  const [ok, payload] = store.put(req.body.scope, req.body.context_id, req.body.version, req.body.payload || {});
  const status = ok ? 200 : payload.reason === "stale_version" ? 409 : 400;
  addLog(ok ? "context" : "warn", `${req.body.scope || "unknown"}:${req.body.context_id || "missing"} v${req.body.version || "?"}`, payload);
  res.status(status).json(payload);
});

app.post("/v1/tick", (req, res) => {
  const planned = rankedTriggers(
    req.body.available_triggers || [],
    store.contexts.trigger,
    store.contexts.merchant,
    store.contexts.customer,
    store.sentSuppressionKeys,
    req.body.now,
    20,
  );

  const actions = [];
  for (const { trigger, merchant, customer } of planned) {
    const triggerId = trigger.id || "";
    const suppressionKey = trigger.suppression_key || triggerId;
    const category = store.categoryFor(merchant);
    const action = compose(category, merchant, trigger, customer);
    action.conversation_id = conversationIdFor(action, trigger);
    actions.push(action);
    store.sentSuppressionKeys.add(suppressionKey);
    store.conversations[action.conversation_id] = {
      merchant_id: action.merchant_id,
      customer_id: action.customer_id,
      trigger_id: triggerId,
      last_action: action,
    };
    addLog("tick", `sent ${trigger.kind} for ${merchant.identity?.name || merchant.merchant_id}`, {
      trigger_id: triggerId,
      body: action.body,
    });
  }
  if (!actions.length) addLog("tick", "no action selected", { available_triggers: req.body.available_triggers || [] });
  res.json({ actions });
});

app.post("/v1/reply", (req, res) => {
  const merchant = store.contexts.merchant[req.body.merchant_id];
  const customer = req.body.customer_id ? store.contexts.customer[req.body.customer_id] : null;
  const action = replyAction(req.body.message, merchant, {
    from_role: req.body.from_role,
    customer,
    conversation: req.body.conversation_id ? store.conversations[req.body.conversation_id] : null,
  });
  if (req.body.conversation_id) {
    store.conversations[req.body.conversation_id] = {
      ...(store.conversations[req.body.conversation_id] || { merchant_id: req.body.merchant_id }),
      last_reply: req.body,
      last_response: action,
    };
  }
  addLog("reply", `reply handled for ${req.body.merchant_id || "unknown merchant"}`, {
    message: req.body.message,
    action: action.action,
  });
  res.json(action);
});

app.post("/v1/teardown", (_req, res) => {
  store.clear();
  activityLogs.length = 0;
  addLog("system", "state cleared");
  res.json({ accepted: true });
});

app.get("/api/logs", (_req, res) => {
  res.json(activityLogs.slice().reverse());
});

app.get("/api/contexts", (_req, res) => {
  const merchants = store.list("merchant").map(({ id, payload }) => ({
    id,
    name: payload.identity?.name || id,
    category_slug: payload.category_slug,
    locality: payload.identity?.locality,
    city: payload.identity?.city,
  }));
  res.json({
    counts: store.counts(),
    categories: store.list("category").map(({ id, payload }) => ({ id, name: payload.display_name || id })),
    merchants,
    triggers: store.list("trigger").map(({ id, payload }) => ({ id, kind: payload.kind, merchant_id: payload.merchant_id })),
  });
});

app.get("/api/conversations", (_req, res) => {
  res.json(Object.entries(store.conversations).map(([id, conversation]) => ({ id, ...conversation })));
});

app.post("/api/manual-compose", (req, res) => {
  const merchantId = req.body.merchant_id;
  const kind = req.body.kind || "curious_ask_due";
  const merchant = store.contexts.merchant[merchantId] || Object.values(store.contexts.merchant)[0];
  if (!merchant) {
    res.status(400).json({ success: false, error: "Load merchant context first, then try the sandbox." });
    return;
  }
  const category = store.categoryFor(merchant);
  const existingTrigger = Object.values(store.contexts.trigger).find((trigger) => trigger.merchant_id === merchant.merchant_id && trigger.kind === kind);
  const trigger = existingTrigger || {
    id: `sandbox_${kind}_${Date.now()}`,
    scope: "merchant",
    kind,
    source: "sandbox",
    merchant_id: merchant.merchant_id,
    payload: {
      metric: "views",
      delta_pct: -0.18,
      window: "7d",
      note: "manual sandbox run",
    },
    urgency: 2,
    suppression_key: `sandbox:${kind}:${merchant.merchant_id}`,
    expires_at: "2027-01-01T00:00:00Z",
  };
  const action = compose(category, merchant, trigger, null);
  addLog("sandbox", `manual compose: ${kind}`, { merchant: merchant.identity?.name, body: action.body });
  res.json({ success: true, action });
});

app.use((err, _req, res, _next) => {
  if (err instanceof SyntaxError) {
    res.status(400).json({ accepted: false, reason: "invalid_json", details: err.message });
    return;
  }
  res.status(500).json({ error: "internal_error", details: err.message });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || "127.0.0.1";
  app.listen(port, host, () => {
    console.log(`Vera AI server listening on http://${host}:${port}`);
  });
}

module.exports = { app, store };
