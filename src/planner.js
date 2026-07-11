const HIGH_VALUE_KINDS = {
  supply_alert: 40,
  regulation_change: 35,
  active_planning_intent: 34,
  chronic_refill_due: 32,
  recall_due: 30,
  perf_dip: 28,
  gbp_unverified: 26,
  renewal_due: 24,
  review_theme_emerged: 23,
  competitor_opened: 21,
  customer_lapsed_hard: 20,
  customer_lapsed_soft: 19,
  wedding_package_followup: 19,
  appointment_tomorrow: 18,
  unplanned_slot_open: 18,
  ipl_match_today: 18,
  research_digest: 15,
  research_digest_release: 15,
  category_research_digest_release: 15,
  category_trend_movement: 15,
  category_seasonal: 14,
  weather_heatwave: 14,
  local_news_event: 14,
  perf_spike: 13,
  curious_ask_due: 10,
  scheduled_recurring: 10,
  seasonal_perf_dip: 8,
};

const MERCHANT_SIGNAL_WEIGHTS = {
  engaged_in_last_24h: 12,
  engaged_in_last_48h: 9,
  active_planning: 10,
  perf_dip: 7,
  perf_dip_severe: 12,
  renewal_due: 8,
  unverified_gbp: 8,
  no_active_offers: 5,
  no_recent_post: 4,
  stale_posts: 4,
  dormant: -4,
  winback_eligible: 4,
};

function parseTime(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function isExpired(trigger, nowIso) {
  const now = parseTime(nowIso) || Date.now();
  const expires = parseTime(trigger.expires_at);
  return Boolean(expires && expires < now);
}

function customerHasConsent(customer, trigger) {
  if (trigger.scope !== "customer") return true;
  if (!customer) return false;
  const prefs = customer.preferences || {};
  const consent = customer.consent || {};
  const scopes = consent.scope || [];
  if (prefs.reminder_opt_in === false) return false;
  if (!consent.opted_in_at && scopes.length === 0) return false;

  const kind = trigger.kind || "";
  if (["recall_due", "appointment_tomorrow"].includes(kind)) {
    return scopes.some((s) => ["recall_reminders", "appointment_reminders"].includes(s));
  }
  if (["chronic_refill_due", "supply_alert"].includes(kind)) {
    return scopes.some((s) => ["refill_reminders", "recall_alerts", "delivery_notifications"].includes(s));
  }
  if (kind.includes("followup") || kind === "trial_followup") {
    return scopes.some((s) => s.includes("followup") || s.includes("updates") || s.includes("appointment"));
  }
  if (kind.includes("lapsed") || kind.includes("winback") || kind === "unplanned_slot_open") {
    return scopes.some((s) => ["winback_offers", "renewal_reminders", "promotional_offers"].includes(s));
  }
  return scopes.length > 0;
}

function triggerScore(trigger, merchant, customer) {
  const kind = trigger.kind || "";
  let score = HIGH_VALUE_KINDS[kind] || 11;
  score += Number(trigger.urgency || 0) * 7;

  if (trigger.scope === "customer") {
    score += 7;
    if (customer && ["lapsed_soft", "lapsed_hard", "active"].includes(customer.state)) score += 3;
  }

  for (const signal of merchant.signals || []) {
    const text = String(signal);
    for (const [prefix, weight] of Object.entries(MERCHANT_SIGNAL_WEIGHTS)) {
      if (text.startsWith(prefix) || text.includes(prefix)) score += weight;
    }
  }

  const payload = trigger.payload || {};
  score += Math.min(10, Object.keys(payload).length);
  if (Object.values(payload).some((value) => typeof value === "number")) score += 3;

  const history = merchant.conversation_history || [];
  if (history.length) {
    const last = history[history.length - 1];
    if (["merchant_replied", "intent_action", "intent_question"].includes(last.engagement)) score += 8;
    else if (last.engagement === "merchant_no_reply") score -= 3;
  }
  return score;
}

function rankedTriggers(triggerIds, triggers, merchants, customers, sentSuppressionKeys, nowIso, limit = 20) {
  const candidates = [];
  for (const triggerId of triggerIds || []) {
    const trigger = triggers[triggerId];
    if (!trigger) continue;
    const suppressionKey = trigger.suppression_key || trigger.id || triggerId;
    if (sentSuppressionKeys.has(suppressionKey) || isExpired(trigger, nowIso)) continue;
    const merchantId = trigger.merchant_id || (trigger.payload || {}).merchant_id;
    const merchant = merchants[merchantId];
    if (!merchant) continue;
    const customerId = trigger.customer_id || (trigger.payload || {}).customer_id;
    const customer = customerId ? customers[customerId] : null;
    if (!customerHasConsent(customer, trigger)) continue;
    candidates.push({ score: triggerScore(trigger, merchant, customer), trigger, merchant, customer });
  }

  candidates.sort((a, b) => b.score - a.score || String(a.trigger.id || "").localeCompare(String(b.trigger.id || "")));
  return candidates.slice(0, limit);
}

module.exports = { rankedTriggers, customerHasConsent, triggerScore };
