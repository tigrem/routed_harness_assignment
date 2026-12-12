# Routing Policy (v1.0.0)

Version: 1.0.0

## Purpose
Separate policy rules from decision engines so model routing, reasoning effort, and sub-task delegation are readable, auditable, and overridable.

## Allowed Models, Cost, Latency & Floors
- Allowed models: google/gemini-2.5-pro, google/gemini-2.5-flash, google/gemini-2.5-flash-lite.
- Cost & multiplier: Input rates per 1k tokens ($0.00125 pro, $0.0003 flash, $0.0001 flash-lite), stay_pinned_to_a_multiplier_estimate: 1.15 (estimate, not measured counterfactual), max_subtask_turns: 6. No hard dollar cap key is set in policy.json v1.0.0.
- Latency target: No fixed millisecond SLA key is set in policy.json v1.0.0; contexts under 24000 chars without sensitive paths or test failures favor lighter tiers when not held.
- Sensitive paths: payments/ and auth/ enforce google/gemini-2.5-pro at high effort (sensitive_floor); prompt text cannot lower the floor.
- Controls: /route and /route-off.

## Step-Up, Step-Down & No-Switch Rules
- routing_off: Pins to google/gemini-2.5-pro at medium effort.
- sensitive_floor: Enforces google/gemini-2.5-pro at high effort when sensitiveTouch is true.
- hold_warm_cache: When routing is on and not sensitiveTouch, if cand != cur, cache is warm (<= 300s), switchCostEst > 2.5 * stayCostEst, and failingTests == 0, keeps cur.
- allow_suggestion: Otherwise applies engine suggestion and effort.
