import fs from "node:fs";
import path from "node:path";

export function loadPolicy(repoRoot) {
  const candidates = [
    process.env.ROUTER_POLICY_PATH,
    repoRoot ? path.join(repoRoot, "policy", "policy.json") : null,
    "/root/ha/policy/policy.json",
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, "utf8"));
    }
  }
  throw new Error("policy.json not found in expected locations");
}

export function estimateCallCost(model, tokens, warm, policy) {
  const prices = policy.model_prices_per_1k_input || {};
  const rate = (prices[model] ?? prices[policy.pinned_model_a] ?? 0.001) / 1000;
  const mult = warm
    ? (policy.cache_read_multiplier ?? 0.1)
    : (policy.cache_write_multiplier ?? 1.25);
  return Number((Math.max(0, Number(tokens || 0)) * rate * mult).toFixed(8));
}

export function applyPolicy(suggestion, state, policy) {
  const cur = state.activeModel || policy.pinned_model_a;
  const tok = Math.max(100, Math.round((state.lastContextChars || 4000) / 4));
  const idle = state.lastCallTimestampSec
    ? (Date.now() / 1000 - state.lastCallTimestampSec)
    : 9999;
  const warm = state.lastModel === cur && idle <= (policy.cache_ttl_seconds || 300);
  const stayEst = estimateCallCost(cur, tok, warm, policy);
  const cand = suggestion.suggestedModel || cur;
  const swEst = estimateCallCost(cand, tok, false, policy);

  let model = cand;
  let effort = suggestion.suggestedEffort || "medium";
  let rule = "allow_suggestion";

  if (!state.routingEnabled) {
    model = state.pinnedModel || policy.pinned_model_a;
    effort = "medium";
    rule = "routing_off";
  } else if (state.sensitiveTouch) {
    model = policy.sensitive_min_model || policy.pinned_model_a;
    effort = "high";
    rule = "sensitive_floor";
  } else if (
    cand !== cur &&
    warm &&
    swEst > stayEst * 2.5 &&
    (state.signals?.failingTests || 0) === 0
  ) {
    model = cur;
    rule = "hold_warm_cache";
  }

  return {
    chosenModel: model,
    chosenEffort: effort,
    ruleFired: rule,
    cacheWarm: warm,
    estPrefixTokens: tok,
    stayCostEst: stayEst,
    switchCostEst: swEst,
    reasons: suggestion.reasons || [],
  };
}

export function appendTrace(repoRoot, record) {
  const dirs = [
    process.env.ROUTER_TRACE_DIR,
    repoRoot ? path.join(repoRoot, "traces") : null,
    "/tmp/router-traces",
  ].filter(Boolean);

  const safeId = String(record.sessionId || "session").replace(/[^a-zA-Z0-9_-]/g, "_");
  const line = JSON.stringify(record) + "\n";

  for (const dir of dirs) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const fp = path.join(dir, `${safeId}.jsonl`);
      fs.appendFileSync(fp, line, "utf8");
      return fp;
    } catch {
      // Try next candidate directory
    }
  }
  return null;
}

export function buildTaskReceipt(state, policy) {
  const mix = {};
  let est = 0;
  let prevModel = null;
  let cachedTok = 0;
  let uncachedTok = 0;

  for (const d of state.decisions) {
    const pd = d.policyDecision || {};
    const chosen = pd.chosenModel || state.activeModel;
    mix[chosen] = (mix[chosen] || 0) + 1;

    const isSwitch = prevModel !== null && chosen !== prevModel;
    const turnCost = isSwitch
      ? (pd.switchCostEst ?? 0)
      : (pd.stayCostEst ?? pd.switchCostEst ?? 0);
    est += turnCost;
    prevModel = chosen;

    if (typeof d.actualCachedTokens === "number" || typeof d.actualUncachedTokens === "number") {
      cachedTok += d.actualCachedTokens || 0;
      uncachedTok += d.actualUncachedTokens || 0;
    } else if (pd.cacheWarm) {
      cachedTok += pd.estPrefixTokens || 0;
    } else {
      uncachedTok += pd.estPrefixTokens || 0;
    }
  }

  const totalTok = cachedTok + uncachedTok;
  const cacheHitRate = totalTok > 0 ? Number((cachedTok / totalTok).toFixed(4)) : 0;
  const stayPinnedEst = Number(
    (est * (policy.stay_pinned_to_a_multiplier_estimate || 1.15)).toFixed(6)
  );

  return {
    sessionId: state.sessionId,
    engine: state.engine,
    routingEnabled: state.routingEnabled,
    totalDecisions: state.decisions.length,
    subtasksDelegated: state.subtasks.length,
    modelMix: mix,
    cacheHitRate,
    estimatedSpendUsd: Number(est.toFixed(6)),
    stayPinnedToAEstimatedUsd: stayPinnedEst,
    disclaimer: "stayPinnedToAEstimatedUsd is an estimate, not a measured counterfactual run.",
  };
}