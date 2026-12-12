import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { applyPolicy, buildTaskReceipt, estimateInputCost } from "../plugin/router-core.mjs";

const policy = JSON.parse(
  fs.readFileSync(new URL("../policy/policy.json", import.meta.url), "utf8")
);

function baseState() {
  return {
    activeModel: policy.pinned_model_b,
    lastRanModel: policy.pinned_model_b,
    lastContextChars: 8000,
    lastCallTimestampSec: Date.now() / 1000 - 5,
    routingEnabled: true,
    sensitiveTouch: false,
    sawToolCall: false,
    signals: {},
    policyPricedSpendUsd: 0,
    lastCallDurationMs: 0,
  };
}

const upgrade = {
  suggestedModel: policy.pinned_model_a,
  suggestedEffort: "high",
  reasons: [],
};

test("sensitive floor overrides a fast suggestion", () => {
  const state = baseState();
  state.sensitiveTouch = true;
  const decision = applyPolicy(
    { suggestedModel: policy.fast_model, suggestedEffort: "low" },
    state,
    policy
  );
  assert.equal(decision.chosenModel, policy.sensitive_min_model);
  assert.equal(decision.chosenEffort, "high");
  assert.equal(decision.ruleFired, "sensitive_floor");
});

test("tool guard holds the model after a tool call and records the blocked rule", () => {
  const state = baseState();
  state.sawToolCall = true;
  const decision = applyPolicy(upgrade, state, policy);
  assert.equal(decision.chosenModel, policy.pinned_model_b);
  assert.equal(decision.ruleFired, "tool_guard");
  assert.equal(decision.toolGuard.blockedModel, policy.pinned_model_a);
});

test("without a tool call the same suggestion is applied", () => {
  const decision = applyPolicy(upgrade, baseState(), policy);
  assert.equal(decision.chosenModel, policy.pinned_model_a);
  assert.equal(decision.ruleFired, "allow_suggestion");
});

test("cost ceiling drops to the cheapest tier", () => {
  const state = baseState();
  state.policyPricedSpendUsd = policy.cost_ceiling_usd_per_task;
  const decision = applyPolicy(upgrade, state, policy);
  assert.equal(decision.chosenModel, policy.pinned_model_b);
  assert.equal(decision.ruleFired, "cost_ceiling");
});

test("latency target drops the next call to the fast tier", () => {
  const state = baseState();
  state.lastCallDurationMs = policy.latency_target_ms_per_call + 1;
  const decision = applyPolicy(
    { suggestedModel: policy.pinned_model_a, suggestedEffort: "high" },
    state,
    policy
  );
  assert.equal(decision.chosenModel, policy.fast_model);
  assert.equal(decision.ruleFired, "latency_fast");
});

test("cache reads are one tenth of input and switches are priced as writes", () => {
  const read = estimateInputCost(policy.pinned_model_a, 1000, "read", policy);
  const base = estimateInputCost(policy.pinned_model_a, 1000, "base", policy);
  const write = estimateInputCost(policy.pinned_model_a, 1000, "write", policy);
  assert.equal(base, 0.00075);
  assert.equal(read, 0.000075);
  assert.equal(write, 0.0009375);
});

test("receipt reports zero switches when every call ran the same model", () => {
  const state = baseState();
  state.decisions = [
    { executed: true, ranModel: policy.pinned_model_b, policyDecision: { chosenInputCostEst: 0.0001 } },
    { executed: true, ranModel: policy.pinned_model_b, policyDecision: { chosenInputCostEst: 0.0001 } },
  ];
  state.usageTotals = { input: 100, output: 10, cacheRead: 900, cacheWrite: 0, costUsd: 0.001 };
  const receipt = buildTaskReceipt(state, policy);
  assert.equal(receipt.switches, 0);
  assert.equal(receipt.cacheHitRate, 0.9);
});
