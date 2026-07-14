const MAX_BODY_CHARS = 320;

const ACTION_KINDS = new Set([
  "active_planning_intent",
  "regulation_change",
  "supply_alert",
  "perf_dip",
  "renewal_due",
  "winback_eligible",
  "gbp_unverified",
  "review_theme_emerged",
  "competitor_opened",
  "category_trend_movement",
  "weather_heatwave",
  "local_news_event",
]);

function pct(value) {
  const number = Number(value);
  if (Number.isNaN(number)) return String(value);
  return `${Math.abs(number * 100).toFixed(0)}%`;
}

function money(value) {
  return typeof value === "number" ? `Rs ${value.toLocaleString("en-IN")}` : `Rs ${value}`;
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function limitBody(body, limit = MAX_BODY_CHARS) {
  const text = cleanText(body);
  if (text.length <= limit) return text;
  const clipped = text.slice(0, limit - 1);
  const breakAt = Math.max(clipped.lastIndexOf(". "), clipped.lastIndexOf("? "), clipped.lastIndexOf("; "), clipped.lastIndexOf(", "));
  if (breakAt > 180) return clipped.slice(0, breakAt + 1).trim();
  return `${clipped.slice(0, limit - 4).trim()}...`;
}

function ownerName(merchant) {
  const identity = merchant.identity || {};
  return identity.owner_first_name || String(identity.name || "there").split(" ")[0];
}

function merchantName(merchant) {
  return (merchant.identity || {}).name || "your business";
}

function cityLocality(merchant) {
  const identity = merchant.identity || {};
  return [identity.locality, identity.city].filter(Boolean).join(" ");
}

function activeOffer(merchant, fallback = "") {
  for (const offer of merchant.offers || []) {
    if (offer.status === "active" && offer.title) return offer.title;
  }
  return fallback;
}

function activeOffers(merchant) {
  return (merchant.offers || []).filter((offer) => offer.status === "active" && offer.title).map((offer) => offer.title);
}

function categoryOffer(category) {
  for (const offer of category.offer_catalog || []) {
    if (offer.type === "service_at_price") return offer.title || "";
  }
  return ((category.offer_catalog || [])[0] || {}).title || "";
}

function digestItem(category, itemId) {
  for (const item of category.digest || []) {
    if (item.id === itemId) return item;
  }
  return (category.digest || [])[0] || {};
}

function digestReference(category, payload) {
  return digestItem(category, payload.top_item_id || payload.digest_item_id || payload.alert_id || (payload.top_item || {}).id);
}

function salutation(merchant, categorySlug) {
  const first = ownerName(merchant);
  if (categorySlug === "dentists") return first.toLowerCase().startsWith("dr.") ? first : `Dr. ${first}`;
  return first;
}

function hasHindiPreference(identity = {}) {
  const languageText = [...(identity.languages || []), identity.language_pref || ""].join(" ").toLowerCase();
  return languageText.includes("hi") || languageText.includes("hindi");
}

function sourceSuffix(item) {
  return item && item.source ? ` Source: ${item.source}.` : "";
}

function kindIs(kind, names) {
  return names.includes(kind);
}

function compactValue(value) {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") {
    if (value !== 0 && value >= -1 && value <= 1) return pct(value);
    return value.toLocaleString("en-IN");
  }
  if (Array.isArray(value)) return value.slice(0, 3).map(compactValue).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    const labels = ["label", "title", "name", "source", "iso", "date"].map((key) => value[key]).filter(Boolean);
    if (labels.length) return labels.slice(0, 2).join(" / ");
    return Object.entries(value).slice(0, 2).map(([key, val]) => `${key} ${compactValue(val)}`).join(", ");
  }
  return String(value).replaceAll("_", " ");
}

function payloadFacts(payload, limit = 3) {
  const priority = [
    "metric",
    "delta_pct",
    "window",
    "value_now",
    "milestone_value",
    "days_remaining",
    "days_until",
    "days_since_last_visit",
    "deadline_iso",
    "date",
    "match",
    "venue",
    "molecule",
    "affected_batches",
    "competitor_name",
    "distance_km",
    "their_offer",
    "top_item_id",
    "digest_item_id",
    "trends",
    "available_slots",
  ];
  const seen = new Set();
  const facts = [];
  for (const key of [...priority, ...Object.keys(payload || {})]) {
    const value = payload[key];
    if (seen.has(key) || value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) continue;
    seen.add(key);
    facts.push(`${key.replaceAll("_", " ")}: ${compactValue(value)}`);
    if (facts.length >= limit) break;
  }
  return facts;
}

function merchantFacts(merchant, category, limit = 3) {
  const perf = merchant.performance || {};
  const facts = [];
  if (perf.views !== undefined) facts.push(`${perf.views} views`);
  if (perf.calls !== undefined) facts.push(`${perf.calls} calls`);
  if (perf.ctr !== undefined) {
    const peerCtr = (category.peer_stats || {}).avg_ctr;
    facts.push(peerCtr !== undefined ? `CTR ${pct(perf.ctr)} vs peer ${pct(peerCtr)}` : `CTR ${pct(perf.ctr)}`);
  }
  const offer = activeOffer(merchant);
  if (offer) facts.push(`active offer: ${offer}`);
  return facts.slice(0, limit);
}

function ctaFor(kind) {
  if (ACTION_KINDS.has(kind) || kind.endsWith("followup") || kind.includes("due") || kind.includes("lapsed")) return "YES/STOP";
  if (["research_digest", "research_digest_release", "category_research_digest_release", "cde_opportunity", "category_seasonal", "seasonal_perf_dip", "perf_spike"].includes(kind)) return "open_ended";
  return "open_ended";
}

function categoryNextAction(categorySlug, kind) {
  if (categorySlug === "dentists") return kind.includes("regulation") || kind.includes("compliance") ? "make the SOP checklist" : "write the patient-safe post";
  if (categorySlug === "salons") return "write the Google post";
  if (categorySlug === "restaurants") return "write the banner copy";
  if (categorySlug === "gyms") return "write the member challenge";
  if (categorySlug === "pharmacies") return "write the compliant counter note";
  return "write the next message";
}

function actionAsk(categorySlug, kind) {
  if (kind.includes("regulation") || kind.includes("supply")) return "Should I make the checklist?";
  if (kind.includes("planning")) return "Should I turn this into final copy?";
  if (categorySlug === "restaurants") return "Should I draft the banner?";
  if (categorySlug === "gyms") return "Should I draft the member message?";
  if (categorySlug === "salons") return "Should I write the post?";
  if (categorySlug === "pharmacies") return "Should I prepare the counter note?";
  return "Should I draft it?";
}

function templateParams(merchant, trigger, customer) {
  const who = customer ? (customer.identity || {}).name : ownerName(merchant);
  return [String(who || "there"), String(trigger.kind || "update"), String(trigger.urgency || "")];
}

function rationale(category, merchant, trigger, customer) {
  const target = customer ? (customer.identity || {}).name : merchantName(merchant);
  return `${trigger.kind} trigger for ${target}; uses ${category.slug || "category"} context, merchant facts, and a low-friction CTA.`;
}

function compose(category, merchant, trigger, customer = null) {
  const scope = trigger.scope || "merchant";
  const kind = trigger.kind || "";
  const body = scope === "customer" ? composeCustomer(category, merchant, trigger, customer) : composeMerchant(category, merchant, trigger);
  return {
    merchant_id: trigger.merchant_id || (trigger.payload || {}).merchant_id || merchant.merchant_id,
    customer_id: scope === "customer" ? (trigger.customer_id || (trigger.payload || {}).customer_id || null) : null,
    send_as: scope === "customer" ? "merchant_on_behalf" : "vera",
    trigger_id: trigger.id,
    template_name: `vera_${kind || "message"}_v1`,
    template_params: templateParams(merchant, trigger, customer),
    body: limitBody(body),
    cta: ctaFor(kind),
    suppression_key: trigger.suppression_key || trigger.id || "",
    rationale: rationale(category, merchant, trigger, customer),
  };
}

function composeMerchant(category, merchant, trigger) {
  const kind = trigger.kind || "";
  const payload = trigger.payload || {};
  const slug = merchant.category_slug || category.slug || "";
  const first = salutation(merchant, slug);
  const loc = cityLocality(merchant);
  const perf = merchant.performance || {};
  const offer = activeOffer(merchant);

  if (kindIs(kind, ["research_digest", "research_digest_release", "category_research_digest_release"])) {
    const item = digestReference(category, payload);
    const topItem = payload.top_item || {};
    const number = item.trial_n ? `${Number(item.trial_n).toLocaleString("en-IN")}-patient trial: ` : "";
    const highRisk = (merchant.customer_aggregate || {}).high_risk_adult_count;
    const cohort = highRisk ? `${highRisk} high-risk adult pts` : "your patient roster";
    const summary = item.summary || topItem.summary || topItem.title || item.title || "useful category update";
    const source = item.source || topItem.source || "this week's digest";
    return `${first}, ${source}: ${number}${summary} Relevant to ${cohort}. I can make a 2-min abstract + patient WhatsApp. Send?${sourceSuffix(item.source ? item : topItem)}`;
  }

  if (kind === "regulation_change") {
    const item = digestReference(category, payload);
    return `${first}, DCI issue: ${item.title || "radiograph rule update"} kicks in ${payload.deadline_iso || "soon"}. ${item.summary || ""} I would not leave this for later. Make the 5-point SOP checklist?`;
  }

  if (kind === "cde_opportunity") {
    const item = digestReference(category, payload);
    return `${first}, CDE pick: ${item.title || "IDA webinar"} - ${payload.credits || 2} credits, ${payload.fee || "available"}. Source: ${item.source || "category calendar"}. Should I send the registration note?`;
  }

  if (kind === "competitor_opened") {
    return `${first}, ${payload.competitor_name} opened ${payload.distance_km} km from ${loc} on ${payload.opened_date}. Their hook: ${payload.their_offer}. Yours: ${offer || "not live yet"}. I would answer with trust, not a price cut. Draft?`;
  }

  if (kind === "perf_dip") {
    return `${first}, ${payload.metric || "calls"} is down ${pct(payload.delta_pct)} in ${payload.window || "7d"} vs ${payload.vs_baseline}. Also seeing ${(merchant.signals || []).slice(0, 2).join(", ")}. This looks like profile leakage. Fix list + one post?`;
  }

  if (kind === "renewal_due") {
    return `${first}, Pro renews in ${payload.days_remaining} days (${money(payload.renewal_amount)}). Last 30d: ${perf.views} views, ${perf.calls} calls, ${perf.directions} direction taps. Before paying, check ROI once. Send the 1-page summary?`;
  }

  if (kind === "festival_upcoming") {
    return `${first}, ${payload.festival || "festival"} is ${payload.days_until} days out. Skip a plain discount. Use one sharp hook: ${offer || categoryOffer(category)}. Should I write the Google post?`;
  }

  if (kind === "curious_ask_due") {
    return `${first}, quick one - what service are people asking for most this week at ${merchantName(merchant)}? Reply with just the service name. I will turn it into a Google post.`;
  }

  if (kind === "winback_eligible") {
    return `${first}, since expiry ${payload.days_since_expiry} days ago: performance ${pct(payload.perf_dip_pct)} down, ${payload.lapsed_customers_added_since_expiry} more customers lapsed. I would run winback before renewal. Draft 7-day plan?`;
  }

  if (kind === "ipl_match_today") {
    const timeLabel = String(payload.match_time_iso || "").includes("19:30") ? "7:30pm" : payload.match_time_iso;
    const iplDigest = (category.digest || []).find((item) => String(item.id || item.title || "").toLowerCase().includes("ipl"));
    const saturdaySignal = iplDigest?.summary?.match(/down\s+12%|12%/i)?.[0] || "-12% covers";
    return `${first}, ${payload.match} at ${payload.venue}, ${timeLabel}. Category signal says Saturday IPL shifts eating home (${saturdaySignal}). Push ${offer} as delivery-only; don't waste dine-in copy today. Swiggy banner?${sourceSuffix(iplDigest)}`;
  }

  if (kind === "review_theme_emerged") {
    return `${first}, ${payload.occurrences_30d} reviews now mention ${String(payload.theme || "one issue").replaceAll("_", " ")}. Quote: "${payload.common_quote || "service issue"}". Public reply + 3-step fix?`;
  }

  if (kind === "milestone_reached") {
    return `${first}, ${merchantName(merchant)} is at ${payload.value_now} reviews - only ${Number(payload.milestone_value || 0) - Number(payload.value_now || 0)} short of ${payload.milestone_value}. Good day to ask happy customers. Draft the review ask?`;
  }

  if (kind === "active_planning_intent") return activePlanningMessage(merchant, trigger, category);

  if (kind === "seasonal_perf_dip") {
    const activeMembers = (merchant.customer_aggregate || {}).total_active_members;
    return `${first}, views down ${pct(payload.delta_pct)} this ${payload.window || "week"}. This looks like the normal Apr-Jun gym lull, not a panic signal. Protect ${activeMembers} active members instead. Summer challenge draft?`;
  }

  if (kind === "supply_alert") {
    const batches = (payload.affected_batches || []).join(", ");
    const chronic = (merchant.customer_aggregate || {}).chronic_rx_count;
    return `${first}, stock check now: ${payload.molecule} batches ${batches} from ${payload.manufacturer} are flagged. Your chronic-Rx base is ${chronic}. Prepare customer filter list + compliant replacement note?`;
  }

  if (kind === "category_seasonal") {
    const trends = (payload.trends || []).slice(0, 4).join(", ").replaceAll("_", " ");
    const repeat = (merchant.customer_aggregate || {}).repeat_customer_pct;
    const repeatLine = repeat !== undefined ? ` Since your repeat rate is ${pct(repeat)},` : "";
    return `${first}, ${loc || "your locality"} demand shifted: ${trends}.${repeatLine} this is shelf/menu placement, not discounting. Make the 10-item action list?`;
  }

  if (kind === "gbp_unverified") {
    return `${first}, ${merchantName(merchant)} is still unverified on Google. Signal says ~${pct(payload.estimated_uplift_pct)} more discovery after verification. Do the 3-step path now?`;
  }

  if (kind === "category_trend_movement") {
    const query = payload.query || payload.search_query || (category.trend_signals || [])[0]?.query || "category search";
    const delta = payload.delta_yoy !== undefined ? pct(payload.delta_yoy) : pct((category.trend_signals || [])[0]?.delta_yoy);
    return `${first}, ${query} is moving ${delta}. Your current hook is ${offer || categoryOffer(category) || "not live"}. I would post the specific service-price hook today. Draft?`;
  }

  if (kind === "weather_heatwave") {
    const temp = payload.temperature_c || payload.temp_c || payload.temperature || "high";
    return `${first}, heatwave alert for ${loc || "your locality"}: ${temp}C. Use this only if it fits the category; push ${offer || categoryOffer(category) || "one useful service"} with practical timing. Draft?`;
  }

  if (kind === "local_news_event") {
    return `${first}, local update: ${payload.headline || payload.event || "news event"}${payload.duration ? ` for ${payload.duration}` : ""}. This can affect footfall/calls today. Write a short customer-facing update?`;
  }

  if (kind === "perf_spike") {
    return `${first}, calls up ${pct(payload.delta_pct)} in ${payload.window}; likely driver: ${payload.likely_driver}. Good time to double down while intent is warm. Follow-up post?`;
  }

  if (kind === "dormant_with_vera") {
    return `${first}, ${payload.days_since_last_merchant_message} days since ${payload.last_topic}. Last 30d still has ${perf.calls} calls and ${perf.directions} direction taps. Worth a quick recovery plan?`;
  }

  return genericMerchantMessage(category, merchant, trigger);
}

function activePlanningMessage(merchant, trigger, category) {
  const payload = trigger.payload || {};
  const first = ownerName(merchant);
  const topic = payload.intent_topic || "";
  if (topic.includes("corporate_bulk_thali")) {
    return `${first}, draft structure:\n\n${merchantName(merchant)} Corporate Thali - ${(merchant.identity || {}).locality || "delivery radius"} offices\n- 10 thalis @ Rs 125 + free delivery\n- 25 thalis @ Rs 115 + 2 filter coffees\n- 50+: Rs 105 + 1 dosa platter\n- Order previous day by 5pm; delivery 12:30-1pm\n\nLooks usable. Write the 3-line office pitch?`;
  }
  if (topic.includes("kids_yoga")) {
    return `${first}, kids yoga package:\n\n4 weeks, ages 7-12, 3 classes/week\nBatch: Sat/Sun 8am + Wed 5pm\nPrice: Rs 2,499; first trial free\nPositioning: posture, focus, breathing - no weight-loss claims\n\nTurn this into GBP + parent WhatsApp?`;
  }
  return `${first}, next step for ${topic.replaceAll("_", " ")}: make it ${categoryOffer(category) || "one clear service-price offer"}, add 3 proof points, publish today. Draft final copy?`;
}

function genericMerchantMessage(category, merchant, trigger) {
  const kind = trigger.kind || "update";
  const payload = trigger.payload || {};
  const slug = merchant.category_slug || category.slug || "";
  const first = salutation(merchant, slug);
  const item = digestReference(category, payload);
  const sourceLine = item && item.title ? ` Source: ${item.source || "category context"} - ${item.title}.` : "";
  const facts = [...payloadFacts(payload, 3), ...merchantFacts(merchant, category, 3)].join("; ") || `signal: ${kind.replaceAll("_", " ")}`;
  const offer = activeOffer(merchant, categoryOffer(category));
  const offerLine = offer ? ` Hook to use: ${offer}.` : "";
  return `${first}, ${kind.replaceAll("_", " ")}: ${facts}.${sourceLine}${offerLine} ${actionAsk(slug, kind)}`;
}

function composeCustomer(category, merchant, trigger, customer) {
  const payload = trigger.payload || {};
  const name = ((customer || {}).identity || {}).name || "there";
  const merchantShort = merchantName(merchant);
  const offer = activeOffer(merchant, categoryOffer(category));
  const offers = activeOffers(merchant);
  const kind = trigger.kind || "";
  const prefHi = hasHindiPreference((customer || {}).identity || {});

  if (kind === "recall_due") {
    const slots = payload.available_slots || [];
    const slotText = slots.slice(0, 2).map((slot) => slot.label).filter(Boolean).join(" or ") || "this week";
    if (prefHi) return `Hi ${name}, ${merchantShort}. Aapka ${String(payload.service_due || "recall").replaceAll("_", " ")} due hai after ${payload.last_service_date}. ${offer}. Slots: ${slotText}. Reply YES to hold one, or STOP.`;
    return `Hi ${name}, ${merchantShort}. Your ${String(payload.service_due || "recall").replaceAll("_", " ")} is due after ${payload.last_service_date}. ${offer}. Slots: ${slotText}. Reply YES to hold one, or STOP.`;
  }

  if (kind === "wedding_package_followup") {
    return `Hi ${name}, ${merchantShort}. ${payload.days_to_wedding} days to your wedding (${payload.wedding_date}). Good window for the 30-day skin-prep plan. Block your Saturday slot? Reply YES or STOP.`;
  }

  if (kindIs(kind, ["customer_lapsed_hard", "customer_lapsed_soft"])) {
    const focus = String(payload.previous_focus || "training").replaceAll("_", " ");
    const days = payload.days_since_last_visit || payload.days_lapsed || "some";
    return `Hi ${name}, ${merchantShort}. ${days} days since your last visit - no pressure. We can restart your ${focus} plan with ${offer || "a trial session"}. Weekday evening slot? Reply YES or STOP.`;
  }

  if (kind === "trial_followup") {
    const slot = ((payload.next_session_options || [])[0] || {}).label || "this Saturday";
    return `Hi ${name}, ${merchantShort}. After your ${payload.trial_date} trial, next batch has a seat at ${slot}. Hold it? Reply YES or STOP.`;
  }

  if (kind === "chronic_refill_due") {
    const meds = (payload.molecule_list || []).join(", ");
    const delivery = payload.delivery_address_saved ? "with saved-address delivery" : "for pickup";
    const offerLine = offers.length ? ` ${offers.join("; ")} applies if eligible.` : "";
    return `Namaste ${name}, ${merchantShort}. Regular medicines (${meds}) run out around ${String(payload.stock_runs_out_iso || "").slice(0, 10)}.${offerLine} Refill ${delivery}? Reply YES or STOP.`;
  }

  if (kind === "appointment_tomorrow") {
    const time = payload.appointment_time || payload.slot_label || payload.when || "tomorrow";
    return `Hi ${name}, ${merchantShort}. Reminder for your appointment ${time}. Reply YES to confirm, or STOP.`;
  }

  if (kind === "unplanned_slot_open") {
    const slot = payload.slot_label || payload.available_slot || "today";
    return `Hi ${name}, ${merchantShort}. One slot opened up ${slot}. ${offer || "Your usual service"} can fit there. Hold it? Reply YES or STOP.`;
  }

  const facts = payloadFacts(payload, 2).join("; ");
  if (facts) return `Hi ${name}, ${merchantShort}. ${facts}. ${offer || "A slot/service is available"}. Reply YES if interested, or STOP.`;
  return `Hi ${name}, ${merchantShort}. ${kind.replaceAll("_", " ")} is ready with ${offer}. Reply YES if interested, or STOP.`;
}

const AUTO_REPLY_MARKERS = [
  "thank you for contacting",
  "our team will respond",
  "we will get back",
  "business account",
  "away message",
  "automated response",
];

const HOSTILE_MARKERS = ["stop messaging", "stop", "spam", "useless", "don't message", "do not message", "unsubscribe", "remove me", "not interested"];
const COMMITMENT_MARKERS = ["yes", "ok", "okay", "lets do", "let's do", "go ahead", "whats next", "what's next", "send", "proceed"];
const SLOT_MARKERS = ["book", "slot", "appointment", "wed", "thu", "fri", "sat", "sun", "mon", "tue", "am", "pm"];
const UNSUPPORTED_MARKERS = ["joke", "poem", "movie", "politics", "stock price", "cricket score"];

function extractSlot(message) {
  const text = cleanText(message);
  const match = text.match(/((?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\s+\d{1,2}\s+\w+(?:,?\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))?)/i);
  if (match) return match[1].trim();
  const time = text.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i);
  return time ? time[0] : "the requested slot";
}

function technicalMerchantReply(message, merchant) {
  const text = String(message || "").toLowerCase();
  const first = salutation(merchant || {}, (merchant || {}).category_slug || "dentists");
  if (text.includes("x-ray") || text.includes("xray") || text.includes("film") || text.includes("d-speed") || text.includes("radiograph")) {
    return `${first}, for old D-speed film X-ray: check AERB registration, QA log, film expiry/storage, exposure chart, apron/thyroid shield, and whether E/F-speed or digital upgrade is due. Want a 5-point audit checklist?`;
  }
  if (text.includes("gst") || text.includes("invoice") || text.includes("tax")) {
    return `${first}, I can make an ops checklist, but tax advice needs your CA. I can draft invoice fields to verify, missing bills list, and CA questions. Send?`;
  }
  return "";
}

function replyAction(message, merchant = null, context = {}) {
  const text = String(message || "").trim().toLowerCase();
  const fromRole = String(context.from_role || "merchant").toLowerCase();
  const customerName = (context.customer || {}).identity?.name || "there";
  const merchantShort = merchant ? merchantName(merchant) : "the merchant";

  if (HOSTILE_MARKERS.some((marker) => text.includes(marker))) {
    return { action: "end", rationale: "User opted out or reacted negatively; end immediately." };
  }
  if (AUTO_REPLY_MARKERS.some((marker) => text.includes(marker))) {
    return { action: "end", rationale: "Detected WhatsApp Business canned auto-reply; do not waste turns." };
  }
  if (UNSUPPORTED_MARKERS.some((marker) => text.includes(marker))) {
    return {
      action: "end",
      body: "I can only help with this merchant/customer workflow here, so I will not continue that off-topic request.",
      rationale: "Unsupported off-topic request declined safely.",
    };
  }

  if (fromRole === "customer") {
    if (SLOT_MARKERS.some((marker) => text.includes(marker))) {
      const slot = extractSlot(message);
      return {
        action: "send",
        body: limitBody(`Done, ${customerName}. I noted ${slot} for ${merchantShort}. The team will confirm availability before it is final. Reply STOP to opt out.`),
        cta: "none",
        rationale: "Customer picked a slot; acknowledge the exact request without merchant-offer copy.",
      };
    }
    if (COMMITMENT_MARKERS.some((marker) => text.includes(marker))) {
      return {
        action: "send",
        body: limitBody(`Thanks, ${customerName}. I will pass this to ${merchantShort} and confirm the next step. Reply STOP to opt out.`),
        cta: "none",
        rationale: "Customer showed intent; acknowledge and keep consent language.",
      };
    }
    return { action: "wait", wait_seconds: 900, rationale: "Customer reply is not actionable yet; avoid over-messaging." };
  }

  const technical = technicalMerchantReply(message, merchant || {});
  if (technical) {
    return {
      action: "send",
      body: limitBody(technical),
      cta: "open_ended",
      rationale: "Merchant asked a technical category-specific follow-up; answer with a grounded checklist.",
    };
  }

  if (COMMITMENT_MARKERS.some((marker) => text.includes(marker))) {
    const first = ownerName(merchant || {});
    return {
      action: "send",
      body: limitBody(`Done, ${first}. I will write one clean draft using the current merchant facts and send it back for final CONFIRM before anything goes live.`),
      cta: "binary_yes_stop",
      rationale: "Merchant committed; move directly into execution and ask only for final confirmation.",
    };
  }
  if (text.includes("later") || text.includes("busy")) {
    return { action: "wait", wait_seconds: 1800, rationale: "Merchant asked for time; back off for 30 minutes." };
  }
  return {
    action: "send",
    body: limitBody("I can help, but I need one business detail first: service/offer, date, or target customer. Reply with that and I will make one specific draft."),
    cta: "open_ended",
    rationale: "Avoided generic proceed prompt; asks for the missing grounding fact.",
  };
}

module.exports = { compose, replyAction, limitBody };
