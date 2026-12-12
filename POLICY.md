# Routing Policy (v1.0.0)

Version: 1.0.0

## Purpose
Separate policy rules from decision engines so model routing, reasoning effort, and sub-task delegation are readable, auditable, and overridable.

## Allowed Models, Cost, Latency & Floors
- Allowed models: google/gemini-3.8-flash, google/gemini-3-flash-preview, google/gemini-3.5-flash-lite, google/gemini-3.1-flash-lite.
- Cost & multiplier: Input rates per 1k tokens ($0.00075 gemini-3.8-flash, $0.0005 gemini-3-flash-preview, $0.0003 gemini-3.5-flash-lite, $0.00025 gemini-3.1-flash-lite), stay_pinned_to_a_multiplier_estimate: 1.15 (estimate, not measured counterfactual), max_subtask_turns: 6. No hard dollar cap key is set in policy.json v1.0.0.
- Latency target: No fixed millisecond SLA key is set in policy.json v1.0.0; contexts under 24000 chars without sensitive paths or test failures favor lighter tiers when not held.
- Sensitive paths: payments/ and auth/ enforce google/gemini-3.8-flash at high effort (sensitive_floor); prompt text cannot lower the floor.
- Controls: /route and /route-off.

## Step-Up, Step-Down & No-Switch Rules
- routing_off: Pins to google/gemini-3.8-flash at medium effort.
- sensitive_floor: Enforces google/gemini-3.8-flash at high effort when sensitiveTouch is true.
- hold_warm_cache: When routing is on and not sensitiveTouch, if cand != cur, cache is warm (<= 300s), switchCostEst > 2.5 * stayCostEst, and failingTests == 0, keeps cur.
- allow_suggestion: Otherwise applies engine suggestion and effort.