# Claims

Each claim is limited to what the committed runs and traces show. Confidence is my
own, in the sense "how likely is this to hold if someone rechecks the files".

- **The router loads in Harbor's Pi container and writes one decision record per call.** In all five Best runs the plugin wrote JSONL records with engine inputs/output, the policy rule, stay/switch estimates, reported usage and a receipt; `scripts/check_traces.py` validates 5/5 files. Confidence: 0.95. File: `traces/`, `plugin/index.mjs`.
- **On the five held-out ids, Best passed 1/5 and B passed 1/5; A passed 0/5 because every A run was stopped by the daily quota.** Confidence: 0.95. File: `runs/`, `RESULTS.md`.
- **Best cost 27% more per passed task than B ($0.165930 vs $0.131012) for the same pass count.** One sample per task, so this is a statement about these runs, not a general one. Confidence: 0.9. File: `runs/`, `scripts/summarize_runs.py`.
- **No model switch took effect in any Best run.** 75 decisions: 54 `hold_warm_cache`, 9 `tool_guard`, 5 `allow_suggestion`, 5 initial pins, 2 `latency_fast`. Confidence: 0.95. File: `traces/`.
- **A mid-run switch after tool calls is rejected by Google for missing thought signatures, and the tool guard prevents it.** One observed 400 in a smoke run, then zero recurrences in 15 final runs. Confidence: 0.85. File: `archive/smoke-thought-signature-2026-12-12/`, `plugin/router-core.mjs`.
- **The policy rules are enforced after the engine's advice.** Unit tests cover the sensitive floor, the cost ceiling, the latency rule, the tool guard, the cost model and the receipt (21 tests pass). Confidence: 0.9. File: `tests/`, `plugin/router-core.mjs`.
- **The "stay pinned to A" dollar figure is an estimate, not a measured counterfactual.** It prices the same decisions at A's list prices. Confidence: 0.95. File: `plugin/router-core.mjs` (`buildTaskReceipt`), `DESIGN.md`.
