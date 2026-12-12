# Archived invalid runs

These directories are kept for audit only and are **not** used by `RESULTS.md`.

- `invalid-runs-2026-12-12/` and `invalid-traces-2026-12-12/` - what was in
  `runs/A`, `runs/B`, `runs/Best` and `traces/` before the final evaluation set.
- `partial-concurrent-2026-12-12/` - a first attempt at the final runs with three
  configurations in parallel. The shared free-tier key hit the per-minute request
  limit, so several trials ended on a 429. They were replaced by the sequential run.
- `smoke-thought-signature-2026-12-12/` - a smoke run that exposed the HTTP 400
  `thought_signature` failure after a mid-run model switch (see `FAILURES.md`).

Why the earlier runs were replaced:

- Several trials recorded zero input/output tokens and `cost_usd: null` because the
  free-tier daily request quota was exhausted, so the agent never produced a turn.
- The old `traces/*.jsonl` files did not match the runs: they were hand-written
  placeholders from before the plugin emitted real records, not records copied from
  a run.
- The old Best runs used an earlier plugin build whose `ctx.setModel(provider, id)`
  call never changed the model, so they did not exercise routing.

The final runs under `runs/A`, `runs/B` and `runs/Best` were produced by
`scripts/run_config.sh` on the five `HELDOUT.md` ids; `traces/` is regenerated from
the Best runs by `scripts/finalize_traces.py`.

