# Design

## Engines and their shared interface

Two engines sit behind one interface, `decideWithEngine(engineName, ctx, policy, apiKey)`
in `plugin/engines.mjs`:

- **`heuristic`** - deterministic. Scores failing tests, failed commands, repeated
  edits, large context and sensitive paths; returns a model, effort, confidence and
  reasons.
- **`gemini-router`** - one bounded hosted classifier call with JSON-only telemetry.
  Its model must be in the policy allowlist; invalid JSON, a disallowed model,
  quota exhaustion or a network failure falls back to the deterministic engine with
  `fallbackReason`. A circuit breaker stops repeated failures.

Both return the same shape: `{ engine, suggestedModel, suggestedEffort, confidence,
allowSubtask, reasons }`. `applyPolicy` in `plugin/router-core.mjs` then applies the
rules in `POLICY.md`. The engine's answer is advice; it cannot lower a floor. Swapping
`/route heuristic` and `/route gemini-router` changes no policy file.

## Routing levels and the context each receives

- **Turn level.** `before_provider_request` receives a compact telemetry object:
  turn index, serialized context size, whether the cache is warm, sensitive-path
  flag, last-call duration and tool signals (failed commands, failing tests,
  repeated edits). It does not receive the task text.
- **Sub-task level.** `delegate_subtask` records a bounded spec
  (`objective`, `files_or_scope`, `constraints`, `expected_output`, model,
  `max_turns`, `fresh_context: true`). A sub-task starts cold; that is the cheap
  moment to change model.
- The plugin never rewrites Pi's messages outside a sub-task. It changes one
  thing: the selected model/effort for the next call.

## Switch-cost model

`estimateInputCost(model, tokens, mode, policy)` prices the input side of a call:

```
rate   = model input $ / 1k / 1000
mode   read  -> rate × cache_read_multiplier (0.10)
         base  -> rate
         write -> rate × cache_write_multiplier (1.25)
prefix = max(100, round(context_chars / 4))
stay   = estimateInputCost(current, prefix, warm ? "read" : "base")
switch = estimateInputCost(candidate, prefix, "write")   (candidate != current)
```

Output is priced separately at `model_prices_per_1k_output` (default five times
input). Every decision record logs `estPrefixTokens`, `cacheWarm`, `stayCostEst`,
`switchCostEst`, `chosenInputCostEst` and the reported token usage of the call the
decision produced, so the estimate can be checked against the provider's numbers.
The receipt also reports the policy-priced spend and an **estimate** of staying
pinned to model A for the same prefix sizes; it is labelled an estimate, not a
measured counterfactual.

## What a switch loses

- The target model cannot read the previous model's prompt cache. The next call
  pays a cache write on the full prefix (1.25x input) instead of a cache read
  (0.10x).
- Pi drops another model's thinking blocks after a switch, and providers differ in
  tool and reasoning formatting. On Google this is fatal for tool calls: the
  functionCall parts carry the producing model's `thought_signature`, and a
  different model rejects the request with HTTP 400 ("Function call is missing a
  thought_signature"). `tool_guard` in `POLICY.md` therefore holds the model after
  the first tool call; only effort is still routed.
- A sub-task loses the parent's full history; only the written spec crosses over.
- Pi's compaction is effectively a cache reset. The plugin does not hook compaction
  as a cache reset (disclosed in `KNOWN_GAPS.md`); the next call after compaction is
  simply treated as cold by the cache-age and prefix checks.

## When a model change takes effect, and how it was tested

Pi resolves the model for a request **before** `before_provider_request` runs: the
agent calls `streamFn(model, context, options)` with the model already fixed, and
`before_provider_request` only transforms the payload (see Pi 1.10.0
`dist/core/sdk.js`). Therefore a `pi.setModel()` made in that hook takes effect on
the **next** LLM call. The plugin records `appliesTo: "next_call"` and pairs each
decision with the usage of the call it actually caused; the first call is recorded
separately as `initial_pin`.

This also exposed a real bug in the first implementation: it called
`ctx.setModel(provider, id)`, but Pi exposes `setModel(modelObject)` on both the
extension API and the event context. The context version returned `false` in the
real harness; the extension-API `pi.setModel(object)` changed the model. The fix
resolves the model with `ctx.modelRegistry.find(provider, id)` and calls
`pi.setModel(object)`; `modelApplied` is logged per decision. Effort is applied the
same way with `pi.setThinkingLevel(effort)`, and `effortApplied` is logged too.

Testing: `node --test tests/` covers the retry/fallback engine and the policy
rules (floor, cost ceiling, latency, tool guard, costing, receipt);
a mock extension harness drives `session_start -> before_provider_request ->
message_end -> agent_settled` and checks pairing, estimates and receipts; a Harbor
smoke run on a held-out id checks that `plugin_loaded` and routing records appear in
`traces/` inside the container. The thought-signature failure was observed in a
real Harbor smoke run (`router_retry.json` recorded status 400) and is reproduced in
`FAILURES.md`.
