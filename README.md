# The Routed Harness

The Copperline router is a Pi extension that routes model and reasoning effort one
LLM call at a time. It prices each switch against a warm cache, applies a readable
policy after the engine's advice, writes a JSONL record per decision, and exposes
`/route` plus a task receipt.

## Versions and adapter

- **Pi:** `@earendil-works/pi-coding-agent@1.10.0`
- **Harbor:** `0.28.0` (`uv tool`)
- **Agent adapter:** `custom_routed_pi:RoutedPiAgent` (subclasses Harbor's built-in
  `Pi` adapter and pins Pi 1.10.0)
- **Baselines:** Harbor's built-in `pi` adapter, pinned to model A or B

## Install the plugin (one command)

```bash
bash scripts/install_plugin.sh
```

It installs Pi 1.10.0 if needed, symlinks `plugin/` to
`$HOME/.pi/agent/extensions/router`, and writes the retry settings Pi needs.

## Run a configuration on every held-out id (one command)

```bash
bash scripts/run_config.sh A      # Pi pinned to the strongest model
bash scripts/run_config.sh B      # Pi pinned to the cheapest model
bash scripts/run_config.sh Best   # router plugin, heuristic engine
```

The script reads `HELDOUT.md`, runs one trial per id through Harbor, and writes the
job directories to `runs/<config>/`. It expects `GEMINI_API_KEY` in the
environment. Run one trial at a time (`CONCURRENCY=1`) on the free tier: the
per-minute request limit is shared by every trial using the same key.

## Tests

```bash
node --test tests/
```

covers the retry/fallback engine, the policy rules (floor, ceiling, latency, tool
guard), the cost model and the receipt.

## What is committed

- `plugin/` - extension entry point, engines, policy enforcement, retry helper
- `policy/policy.json` - policy v1.1.0
- `runs/A`, `runs/B`, `runs/Best` - Harbor output for the three configurations
- `traces/` - one JSONL record per Best decision plus the verifier outcome
- `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md` - the report
- `scripts/summarize_runs.py` - recomputes every figure in `RESULTS.md` from `runs/`
- `scripts/finalize_traces.py` - copies real Best traces and attaches the reward
- `archive/` - earlier invalid runs and traces, kept for audit only

## Credit

Built on Harbor 0.28.0 and Pi 1.10.0 (`@earendil-works/pi-coding-agent`). The
adapter subclasses Harbor's Pi agent; the subclass, the router extension, policy,
tests and report are authored in this repository. SWE-rebench tasks come from the
program's shared held-out list. No other project code was forked.
