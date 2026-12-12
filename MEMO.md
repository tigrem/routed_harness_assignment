# Memo to Copperline's VP of Engineering

**Recommendation: keep the router behind its flag and do not default to Best yet.**
On this week's five held-out tasks the router did not raise the pass rate, cost more
than simply using the cheapest model, and could not safely change models mid-run on
the available provider. What is worth shipping now is the decision record and the
safety rules, not the routing itself.

## What routing saved and what it cost on these tasks

- Best passed 1 of 5 tasks; the cheapest model (B) also passed 1 of 5; the strongest
  model (A) passed 0 of 5, but every A run was cut short by the daily quota, so A is
  not a fair comparison.
- List-price cost per passed task: Best **$0.1659**, B **$0.1310**, A n/a (nothing
  passed). Best spent about 27% more than B for the same result.
- The plugin's own receipt estimates that staying pinned to A would have cost
  **$0.1890** for the same decisions versus **$0.1659** actually spent - a ~12%
  estimated saving against A. That number is an estimate, not a rerun, and it does
  not beat simply using B.
- No model switch took effect. 75 decisions were logged: 54 held for a warm cache,
  9 held because a switch after a tool call would make the request invalid, 2 for
  latency, 5 allowed, 5 initial pins.

## What an engineer will see

- `traces/` - one JSONL record per Best decision with the engine's inputs and
  output, the rule that fired, the stay/switch cost estimates, the reported usage
  and the task outcome, plus a task receipt per run.
- `/route` prints the active engine, model and last decision; `/route-off` pins one
  model; `/route heuristic|gemini-router` swaps the engine with no policy edit.
- `runs/A`, `runs/B`, `runs/Best` - the raw Harbor output behind every figure in
  `RESULTS.md`, recomputable with `scripts/summarize_runs.py`.

## How to turn it off

Set `routing_enabled: false` in `policy/policy.json`, or run `/route off` (or
`/route-off`) in a session, or remove the extension from
`$HOME/.pi/agent/extensions/router`. Plain `pi -m <model>` is A or B with no plugin.

## Why not recommend Best

The per-minute and per-day limits on the free tier caused 429/503 errors in most
runs, and the one provider-valid reason to hold back is structural: switching models
after a tool call loses the thought signatures the next request needs. Until the
router can switch only at genuinely safe boundaries, its upside is small and its
extra cost is real.
