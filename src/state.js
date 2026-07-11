const SCOPES = new Set(["category", "merchant", "customer", "trigger"]);

function utcNowIso() {
  return new Date().toISOString();
}

class ContextStore {
  constructor() {
    this.startedAt = Date.now();
    this.contexts = {
      category: {},
      merchant: {},
      customer: {},
      trigger: {},
    };
    this.versions = {
      category: {},
      merchant: {},
      customer: {},
      trigger: {},
    };
    this.sentSuppressionKeys = new Set();
    this.conversations = {};
  }

  put(scope, contextId, version, payload) {
    if (!SCOPES.has(scope)) {
      return [false, { accepted: false, reason: "invalid_scope", details: `Unknown scope: ${scope}` }];
    }
    if (!contextId) {
      return [false, { accepted: false, reason: "missing_context_id" }];
    }
    if (!Number.isInteger(version) || version < 1) {
      return [false, { accepted: false, reason: "invalid_version" }];
    }

    const current = this.versions[scope][contextId] || 0;
    if (version < current) {
      return [false, { accepted: false, reason: "stale_version", current_version: current }];
    }
    if (version === current) {
      return [true, { accepted: true, ack_id: `ack_${contextId}_${version}`, stored_at: utcNowIso() }];
    }

    this.contexts[scope][contextId] = payload || {};
    this.versions[scope][contextId] = version;
    return [true, { accepted: true, ack_id: `ack_${Math.random().toString(16).slice(2, 14)}`, stored_at: utcNowIso() }];
  }

  counts() {
    return Object.fromEntries(Object.entries(this.contexts).map(([scope, items]) => [scope, Object.keys(items).length]));
  }

  uptimeSeconds() {
    return Math.floor((Date.now() - this.startedAt) / 1000);
  }

  categoryFor(merchant) {
    if (!merchant) return {};
    return this.contexts.category[merchant.category_slug] || {};
  }

  list(scope) {
    return Object.entries(this.contexts[scope] || {}).map(([id, payload]) => ({ id, payload }));
  }

  clear() {
    this.contexts = {
      category: {},
      merchant: {},
      customer: {},
      trigger: {},
    };
    this.versions = {
      category: {},
      merchant: {},
      customer: {},
      trigger: {},
    };
    this.sentSuppressionKeys = new Set();
    this.conversations = {};
  }
}

module.exports = { ContextStore };
