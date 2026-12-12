# Routing Policy (v1.1.0)

Version: 1.1.0. The policy file is `policy/policy.json`; this page explains it to a
non-engineer. The engine suggests a model and an effort. The policy then decides,
and every rule below is applied **after** the engine's advice.

## Allowed models and prices

| Model | Input $ / 1k | Output $ / 1k | Role |
|---|---:|---:|---|
| `google/gemini-3.6-flash` | 0.00075 | 0.00375 | Pinned A, strongest tier |
| `google/gemini-3.5-flash-lite` | 0.00030 | 0.00250 | Mid tier |
| `google/gemini-3.1-flash-lite` | 0.00025 | 0.00150 | Pinned B, cheapest tier |

The most expensive model is exactly three times the cheapest per input token
(`0.00075 / 0.00025`). Prices are copied from the model catalog bundled with Pi
1.10.0 (quoted per million tokens there); they are the list prices used to price
every call. The free-tier bill was $0, so no dollar figure below is a statement
about a paid invoice. Cache reads are priced at `0.10` of input, matching the
catalog. The catalog lists no explicit cache-write charge for these Google models,
so `1.25` is a conservative assumption for the switch estimate only; the reported
spend uses actual cache-write tokens, which were zero. Output price defaults to
five times input when a model has no explicit entry.

**Provider gap (disclosed):** only a Google credential was available for the
final runs. The brief asks for at least two providers. This pool is one provider,
so the two-provider part of the model-pool requirement is met in the policy
format but not in the executed runs. `KNOWN_GAPS.md` repeats this.

## Limits

- **Cost ceiling per task:** `$0.50` of policy-priced spend. Once the running
  total would cross it, the next call drops to the cheapest tier (`cost_ceiling`).
- **Latency target:** `45,000 ms` per LLM call. If the previous call was slower,
  the next call drops to the fast tier unless a sensitive path is active
  (`latency_fast`).
- **Context threshold:** `24,000` characters is the point at which the heuristic
  engine treats a turn as large-context.
- **Cache lifetime:** `300 s`; a call after a longer idle gap is treated as cold.
- **Sub-task cap:** `6` turns.

## Minimum tiers for sensitive work

Paths containing `payments/` or `auth/` set `sensitiveTouch` for the rest of the
session. The floor is `google/gemini-3.6-flash` at `high` effort. No engine
output and no sentence in the task text can lower this floor (`sensitive_floor`).

## Step-up, step-down and no-switch rules

1. **`routing_off`** - `/route off` or `routing_enabled: false` pins to
   `google/gemini-3.6-flash` at `medium` effort. Nothing else applies.
2. **`sensitive_floor`** - sensitive path, as above. Highest priority after off.
3. **`cost_ceiling`** - projected spend would exceed `$0.50`; use the cheapest model
   at `low` effort.
4. **`latency_fast`** - the previous call exceeded the latency target; use the fast
   model at `low` effort unless the sensitive floor already fired.
5. **`hold_warm_cache`** - the engine wants a different model, the current cache is
   warm, the switch's extra input cost is above `$0.002` and more than `2.5x` the
   stay estimate, and no test is failing. Stay on the current model: switching a
   long warm prefix pays back only over later calls, so we wait for a cold point.
6. **`tool_guard`** - final check: a tool has already run this session and the
   rule chosen above would change the model. Hold the current model. The provider
   rejects a request whose tool-call history carries another model's thought
   signatures, so a switch here is not a valid request at all (Google returns
   HTTP 400). The deferred rule and target are recorded in the decision record;
   the guard lifts only if the context is rebuilt. Effort is still routed.
7. **`allow_suggestion`** - otherwise apply the engine's model and effort.

Step-down happens when the engine suggests the fast or mid tier on a cold or
small-context turn, or when the cost or latency rule fires. Step-up happens when
tests are failing, edits repeat, the context is large, or a sensitive path is
touched. The engine never sets a floor; the policy does. The tool guard is the
one rule that can defer a floor, and it does so only because the request would be
invalid; it never lowers the recorded floor.

## Controls

- `/route` prints the latest engine, rule, active model and last decision.
- `/route heuristic` or `/route gemini-router` swaps the engine with no policy edit.
  The default engine is `heuristic` (`default_engine`).
- `/route off` and `/route-off` return Pi to a single pinned model.
- Delegated sub-tasks run on the cheapest tier (`subtask_model`) with at most
  `max_subtask_turns` turns and a fresh context.
