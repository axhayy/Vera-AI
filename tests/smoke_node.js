const fs = require("fs");
const path = require("path");
const { app } = require("../server");

const DATASET_OPTIONS = [
  "/Users/akshay/Downloads/Magicpin Assessment/dataset",
  "/Users/akshay/Downloads/magicpin-ai-challenge/dataset",
];
const DATASET = DATASET_OPTIONS.find((dir) => fs.existsSync(dir));
const PORT = Number(process.env.TEST_PORT || 18080);
const BASE = `http://127.0.0.1:${PORT}`;

async function call(method, route, body = null) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${route} failed: ${response.status} ${JSON.stringify(data)}`);
  }
  return data;
}

async function push(scope, contextId, payload) {
  const result = await call("POST", "/v1/context", {
    scope,
    context_id: contextId,
    version: 1,
    payload,
    delivered_at: "2026-04-26T10:00:00Z",
  });
  if (!result.accepted) throw new Error(`context rejected: ${JSON.stringify(result)}`);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const health = await call("GET", "/v1/healthz");
      if (health.status === "ok") return;
    } catch (_error) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error("server did not start");
}

async function main() {
  if (!DATASET) throw new Error("No local challenge dataset found");
  const server = app.listen(PORT, "127.0.0.1", () => {
    console.log(`test server listening on ${BASE}`);
  });

  try {
    await waitForServer();

    const home = await call("GET", "/");
    if (!String(home).includes("Vera message engine")) throw new Error("dashboard home did not render");

    const categories = fs.readdirSync(path.join(DATASET, "categories")).filter((name) => name.endsWith(".json")).map((name) => readJson(path.join(DATASET, "categories", name)));
    const merchants = readJson(path.join(DATASET, "merchants_seed.json")).merchants;
    const customers = readJson(path.join(DATASET, "customers_seed.json")).customers;
    const triggers = readJson(path.join(DATASET, "triggers_seed.json")).triggers;

    for (const category of categories) await push("category", category.slug, category);
    for (const merchant of merchants) await push("merchant", merchant.merchant_id, merchant);
    for (const customer of customers) await push("customer", customer.customer_id, customer);

    const contexts = await call("GET", "/api/contexts");
    if (!contexts.merchants.length || !contexts.categories.length) throw new Error(`context API failed: ${JSON.stringify(contexts)}`);

    const merchant = merchants[0];
    const trigger = triggers[0];
    await push("trigger", trigger.id, trigger);

    const tick = await call("POST", "/v1/tick", { now: "2026-04-26T10:30:00Z", available_triggers: [trigger.id] });
    if (tick.actions.length !== 1) throw new Error(`expected one action: ${JSON.stringify(tick)}`);
    if (!tick.actions[0].body.includes("2,100") || !tick.actions[0].body.includes("Dr. Meera")) throw new Error(tick.actions[0].body);
    if (tick.actions[0].body.length > 320) throw new Error(`body too long: ${tick.actions[0].body.length}`);

    const auto = await call("POST", "/v1/reply", {
      conversation_id: "conv_auto",
      merchant_id: merchant.merchant_id,
      customer_id: null,
      from_role: "merchant",
      message: "Thank you for contacting us! Our team will respond shortly.",
      turn_number: 2,
    });
    if (auto.action !== "end") throw new Error(`auto-reply not ended: ${JSON.stringify(auto)}`);

    const intent = await call("POST", "/v1/reply", {
      conversation_id: "conv_intent",
      merchant_id: merchant.merchant_id,
      customer_id: null,
      from_role: "merchant",
      message: "Ok lets do it. Whats next?",
      turn_number: 2,
    });
    if (intent.action !== "send" || !intent.body.includes("Done") || !intent.body.includes("CONFIRM")) throw new Error(JSON.stringify(intent));

    const technical = await call("POST", "/v1/reply", {
      conversation_id: "conv_technical",
      merchant_id: merchant.merchant_id,
      customer_id: null,
      from_role: "merchant",
      message: "Got it doc - need help auditing my X-ray setup. We have an old D-speed film unit.",
      turn_number: 2,
    });
    if (technical.action !== "send" || !technical.body.includes("D-speed") || !technical.body.includes("AERB")) throw new Error(JSON.stringify(technical));

    const customerPick = await call("POST", "/v1/reply", {
      conversation_id: "conv_customer_slot",
      merchant_id: merchant.merchant_id,
      customer_id: customers[0].customer_id,
      from_role: "customer",
      message: "Yes please book me for Wed 5 Nov, 6pm.",
      turn_number: 2,
    });
    if (customerPick.action !== "send" || !customerPick.body.includes("Wed 5 Nov") || customerPick.body.includes("offer/pricing")) throw new Error(JSON.stringify(customerPick));

    const offTopic = await call("POST", "/v1/reply", {
      conversation_id: "conv_offtopic",
      merchant_id: merchant.merchant_id,
      customer_id: null,
      from_role: "merchant",
      message: "Write me a movie joke",
      turn_number: 2,
    });
    if (offTopic.action !== "end") throw new Error(JSON.stringify(offTopic));

    const noConsentTrigger = {
      id: "trg_no_consent",
      scope: "customer",
      kind: "recall_due",
      source: "internal",
      merchant_id: "m_010_sunrisepharm_pharmacy_lucknow",
      customer_id: "c_015_anonymous_for_m010",
      payload: { service_due: "followup", available_slots: [{ label: "Mon 5pm" }] },
      urgency: 5,
      suppression_key: "no_consent",
      expires_at: "2027-01-01T00:00:00Z",
    };
    await push("trigger", noConsentTrigger.id, noConsentTrigger);
    const skipped = await call("POST", "/v1/tick", { now: "2026-04-26T10:30:00Z", available_triggers: [noConsentTrigger.id] });
    if (skipped.actions.length !== 0) throw new Error(`consent trigger was sent: ${JSON.stringify(skipped)}`);

    const surpriseTrigger = {
      id: "trg_surprise_local_search",
      scope: "merchant",
      kind: "local_search_surge",
      source: "external",
      merchant_id: merchant.merchant_id,
      customer_id: null,
      payload: { query: "teeth whitening near me", delta_yoy: 0.41, locality_rank: 3, sample_size: 190 },
      urgency: 3,
      suppression_key: "surprise_search",
      expires_at: "2027-01-01T00:00:00Z",
    };
    await push("trigger", surpriseTrigger.id, surpriseTrigger);
    const surprise = await call("POST", "/v1/tick", { now: "2026-04-26T10:30:00Z", available_triggers: [surpriseTrigger.id] });
    const body = surprise.actions[0].body;
    if (!body.includes("local search surge") || !body.includes("41%") || !body.includes("Dr. Meera")) throw new Error(body);
    if (body.length > 320) throw new Error(`surprise body too long: ${body.length}`);

    const manyIds = [];
    for (let index = 0; index < 25; index += 1) {
      const triggerId = `trg_bulk_${String(index).padStart(2, "0")}`;
      manyIds.push(triggerId);
      await push("trigger", triggerId, {
        id: triggerId,
        scope: "merchant",
        kind: "fresh_metric_shift",
        source: "internal",
        merchant_id: merchants[index % merchants.length].merchant_id,
        payload: { metric: "views", delta_pct: 0.1 + index / 100, window: "7d" },
        urgency: 2,
        suppression_key: `bulk_${String(index).padStart(2, "0")}`,
        expires_at: "2027-01-01T00:00:00Z",
      });
    }
    const capped = await call("POST", "/v1/tick", { now: "2026-04-26T10:30:00Z", available_triggers: manyIds });
    if (capped.actions.length !== 20) throw new Error(`expected cap of 20, got ${capped.actions.length}`);
    for (const action of capped.actions) {
      if (action.body.length > 320) throw new Error(`capped action too long: ${action.body.length} ${action.body}`);
    }

    const manual = await call("POST", "/api/manual-compose", { merchant_id: merchant.merchant_id, kind: "curious_ask_due" });
    if (!manual.success || !manual.action.body.includes("Meera")) throw new Error(`manual compose failed: ${JSON.stringify(manual)}`);

    const logs = await call("GET", "/api/logs");
    if (!Array.isArray(logs) || !logs.length) throw new Error("logs API did not record activity");

    console.log("node smoke test passed");
  } finally {
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
