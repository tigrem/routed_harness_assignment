import fs from "node:fs";
import path from "node:path";

export function loadPolicy(repoRoot) {
  const candidates = [
    process.env.ROUTER_POLICY_PATH,
    repoRoot ? path.join(repoRoot, "policy", "policy.json") : null,
    "/tmp/harbor-router/policy/policy.json",
    "/root/ha/policy/policy.json",
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, "utf8"));
    }
  }
  throw new Error("policy.json not found in expected locations");
}

const round8 = (n) => Number((Number(n) || 0).toFixed(8));

// Estimate the input side of one call.
//
// mode:
//   "read"  - the prefix is already cached for this model (cache read price)
//   "base"  - the prefix is not cached (full input price)
//   "write" - switching to this model writes a fresh cache (cache write price)
//
// A boolean is accepted for backward compatibility: true -> "read",
// false -> "base".
export function estimateInputCost(model, tokens, mode, policy) {
  const prices = policy.model_prices_per_1k_input || {};
  const rate = (prices[model] ?? prices[policy.pinned_model_a] ?? 0.001) / 1000;
  let normalized = mode;
  if (normalized === true) normalized = "read";
  else if (normalized === false) normalized = "base";
  let mult = 1;
  if (normalized === "read") mult = policy.cache_read_multiplier ?? 0.1;
  else if (normalized === "write") mult = policy.cache_write_multiplier ?? 1.25;
  return round8(Math.max(0, Number(tokens || 0)) * rate * mult);
}

export function estimateOutputCost(model, tokens, policy) {
  const prices = policy.model_prices_per_1k_output || {};
  const inputRate =
    (policy.model_prices_per_1k_input?.[model] ??
      policy.model_prices_per_1k_input?.[policy.pinned_model_a] ??
      0.001) / 1000;
  const rate = (prices[model] ?? inputRate * (policy.output_price_multiplier ?? 5)) / 1000;
  return round8(Math.max(0, Number(tokens || 0)) * rate);
}

// Backward-compatible alias used by earlier callers/tests.
export function estimateCallCost(model, tokens, warm, policy) {
  return estimateInputCost(model, tokens, warm, policy);
}

function cheapestModel(policy) {
  return policy.pinned_model_b || policy.fast_model || policy.subtask_model || policy.pinned_model_a;
}

export function applyPolicy(suggestion, state, policy) {
  const cur = state.activeModel || policy.pinned_model_a;
  const tok = Math.max(100, Math.round((state.lastContextChars || 4000) / 4));
  const idle = state.lastCallTimestampSec
    ? Date.now() / 1000 - state.lastCallTimestampSec
    : 9999;
  const warm =
    state.lastRanModel === cur && idle <= (policy.cache_ttl_seconds || 300);
  const stayEst = estimateInputCost(cur, tok, warm ? "read" : "base", policy);
  const cand = suggestion.suggestedModel || cur;
  const swEst =
    cand === cur ? stayEst : estimateInputCost(cand, tok, "write", policy);

  let model = cand;
  let effort = suggestion.suggestedEffort || "medium";
  let rule = "allow_suggestion";
  const ceiling = Number(policy.cost_ceiling_usd_per_task || 0);
  const spent = Number(state.policyPricedSpendUsd || 0);
  const nextEst = model === cur ? stayEst : swEst;

  if (!state.routingEnabled) {
    model = state.pinnedModel || policy.pinned_model_a;
    effort = "medium";
    rule = "routing_off";
  } else if (state.sensitiveTouch) {
    // Floors are applied after the engine's advice: no engine and no task
    // text can push a sensitive edit below this tier.
    model = policy.sensitive_min_model || policy.pinned_model_a;
    effort = "high";
    rule = "sensitive_floor";
  } else if (ceiling > 0 && spent + nextEst > ceiling) {
    model = cheapestModel(policy);
    effort = "low";
    rule = "cost_ceiling";
  } else if (
    Number(policy.latency_target_ms_per_call || 0) > 0 &&
    Number(state.lastCallDurationMs || 0) > Number(policy.latency_target_ms_per_call) &&
    cand !== policy.fast_model
  ) {
    model = policy.fast_model || cheapestModel(policy);
    effort = "low";
    rule = "latency_fast";
  } else if (
    cand !== cur &&
    warm &&
    swEst - stayEst > Number(policy.warm_switch_absolute_usd_threshold || 0.002) &&
    swEst > stayEst * 2.5 &&
    (state.signals?.failingTests || 0) === 0
  ) {
    model = cur;
    rule = "hold_warm_cache";
  }

  // Provider constraint, not a policy preference: after a tool call the
  // request carries functionCall parts whose thought signatures belong to the
  // model that produced them. A different model rejects the request (Google:
  // "Function call is missing a thought_signature"), so no switch is safe
  // until the context is rebuilt (compaction). Hold the current model and
  // record which rule was deferred.
  let toolGuard = null;
  if (state.sawToolCall && model !== cur) {
    toolGuard = { blockedRule: rule, blockedModel: model };
    model = cur;
    rule = "tool_guard";
  }

  const chosenEst =
    model === cur ? stayEst : estimateInputCost(model, tok, "write", policy);

  return {
    chosenModel: model,
    chosenEffort: effort,
    ruleFired: rule,
    cacheWarm: warm,
    idleSeconds: Math.round(idle * 1000) / 1000,
    estPrefixTokens: tok,
    stayMode: warm ? "read" : "base",
    stayCostEst: stayEst,
    switchCostEst: swEst,
    chosenInputCostEst: chosenEst,
    toolGuard,
    costCeilingUsd: ceiling || null,
    policySpendBeforeUsd: round8(spent),
    latencyTargetMsPerCall: policy.latency_target_ms_per_call || null,
    reasons: suggestion.reasons || [],
  };
}

export function appendTrace(repoRoot, record) {
  const dirs = [
    process.env.ROUTER_TRACE_DIR,
    "/logs/artifacts/traces",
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
  const executed = (state.decisions || []).filter((d) => d.executed !== false);
  const mix = {};
  let switches = 0;
  let previous = null;
  let estimatedInputSpend = 0;

  for (const d of executed) {
    const ran = d.ranModel || d.policyDecision?.chosenModel || state.activeModel;
    mix[ran] = (mix[ran] || 0) + 1;
    if (previous !== null && ran !== previous) switches += 1;
    previous = ran;
    estimatedInputSpend += Number(d.policyDecision?.chosenInputCostEst || 0);
  }

  const usage = state.usageTotals || {};
  const cachedTok = Number(usage.cacheRead || 0);
  const uncachedTok = Number(usage.input || 0);
  const outputTok = Number(usage.output || 0);
  const totalPromptTok = cachedTok + uncachedTok;
  const cacheHitRate =
    totalPromptTok > 0 ? Number((cachedTok / totalPromptTok).toFixed(4)) : 0;

  // Counterfactual: the same calls, pinned to model A. The first call writes a
  // cache; later calls read it. This is an estimate, not a measured rerun.
  let pinnedWarm = false;
  let stayPinnedEst = 0;
  for (const d of executed) {
    const tok = Number(d.policyDecision?.estPrefixTokens || 0);
    const out = Number(d.reportedUsage?.output || 0);
    stayPinnedEst +=
      estimateInputCost(policy.pinned_model_a, tok, pinnedWarm ? "read" : "base", policy) +
      estimateOutputCost(policy.pinned_model_a, out, policy);
    pinnedWarm = true;
  }

  return {
    sessionId: state.sessionId,
    engine: state.engine,
    routingEnabled: state.routingEnabled,
    totalDecisions: executed.length,
    unexecutedDecisions: (state.decisions || []).filter((d) => d.executed === false).length,
    subtasksDelegated: (state.subtasks || []).length,
    switches,
    modelMix: mix,
    cacheHitRate,
    inputTokens: uncachedTok,
    cacheReadTokens: cachedTok,
    cacheWriteTokens: Number(usage.cacheWrite || 0),
    outputTokens: outputTok,
    reportedSpendUsd: round8(usage.costUsd || 0),
    policyPricedSpendUsd: round8(state.policyPricedSpendUsd || 0),
    estimatedInputSpendUsd: round8(estimatedInputSpend),
    stayPinnedToAEstimatedUsd: round8(stayPinnedEst),
    stopReason: state.lastAssistant?.stopReason || null,
    errorMessage: state.lastAssistant?.errorMessage || null,
    finalModel: state.lastAssistant?.model || null,
    taskOutcome: null,
    disclaimer:
      "stayPinnedToAEstimatedUsd is an estimate from reported prefix tokens and policy prices, not a measured counterfactual run.",
  };
}
