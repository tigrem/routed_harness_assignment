# Observed Failure Modes and Prediction Calibration

## Brier score against `PREDICTIONS.md`

`PREDICTIONS.md` was committed before the held-out runs and is unchanged. Its three
scenarios, the probability assigned, and whether each occurred in this week's runs:

| Scenario | Probability | Occurred? | Evidence |
|---|---:|---|---|
| `Warm-cache ping-pong` | 0.35 | No | No Best run switched models at all; 54 decisions were held by `hold_warm_cache` and 9 by `tool_guard` (`traces/`). |
| `Post-compaction cross-provider loop` | 0.20 | No | No compaction event and no cross-provider switch occurred; every call ran `google/gemini-3.1-flash-lite` (`runs/Best`, `traces/`). |
| `Classifier-steered max tier` | 0.30 | No | Best used the `heuristic` engine; the hosted classifier never ran in the held-out runs (`traces/`, `engine` field). |

With outcomes `y = 0` for all three, the Brier score is
`(0.35^2 + 0.20^2 + 0.30^2) / 3 = 0.0842`.

**Miss:** the failure that actually bit the plugin this week was not one of the three.
It is entry 1 below: a mid-run model switch is rejected by Google because the tool
history carries another model's thought signatures. It is closest in mechanism to the
"foreign thinking blocks" half of the post-compaction scenario, but it happened on a
normal same-provider switch, not at a compaction boundary, so it is recorded as a
miss rather than counted as that scenario occurring.

## 1. Mid-run model switch rejected: HTTP 400 `thought_signature` (plugin failure)

- **Observed in:** `archive/smoke-thought-signature-2026-12-12/smoke_best3/.../agent/pi.txt`
  (a Harbor smoke run on `olofk__fusesoc-776_interface`). The router switched
  `gemini-3.1-flash-lite` -> `gemini-3.5-flash-lite` after two tool calls and the next
  request failed with `Function call is missing a thought_signature in functionCall
  parts`.
- **Cause:** a switch drops the producing model's thinking blocks, so the
  `functionCall` parts no longer carry the `thought_signature` the target model
  requires. This is a real provider constraint, not a quota problem.
- **Fix:** the `tool_guard` rule in `POLICY.md` / `plugin/router-core.mjs` holds the
  current model after the first tool call and records the deferred rule and target.
  Effort is still routed with `pi.setThinkingLevel`.
- **Status after the fix:** none of the 15 final runs contains this error; the five
  Best runs made 75 decisions with no switch attempted.

## 2. Daily request quota exhausted: 429 `RESOURCE_EXHAUSTED` (environment)

- **Observed in:** all five A runs (`runs/A/*`): `limit: 20` requests/day on
  `gemini-3.6-flash`. Each run ended with `stopReason: error` after 1-6 calls.
- **Impact:** A passed 0/5 and its cost figures are understated because most calls
  never happened. This is why `RESULTS.md` does not treat A as a fair baseline.

## 3. Per-minute rate limits: 429 and 503 (environment)

- **Observed in:** B and Best runs. `gemini-3.1-flash-lite` enforces `15`
  requests/min and `250,000` tokens/min on the free tier; `503 UNAVAILABLE` also
  appeared. Examples: `runs/B/B_pyinfra-dev__pyinfra-1679_interface/*/agent/pi.txt`
  and `runs/Best/Best_nesquena__hermes-webui-330_interface/*/agent/pi.txt`.
- **Impact:** these aborted the agent loop on several tasks. The runs were made
  sequentially to stay under the per-minute limits, but a single SWE task can still
  exceed the token-per-minute cap with its context.

## 4. Earlier invalid runs (replaced)

Earlier Best runs in this repository used a plugin build whose
`ctx.setModel(provider, id)` call never changed the model, and some earlier held-out
runs recorded zero tokens because of quota exhaustion. They are kept under
`archive/` for audit only and are not used by `RESULTS.md`; see
`archive/README.md`.
