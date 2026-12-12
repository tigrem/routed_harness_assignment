# Known Gaps

1. Compaction does not trigger an explicit cache reset.
2. `buildTaskReceipt` was updated in `plugin/router-core.mjs` to branch on switch vs. stay cost estimates rather than summing `switchCostEst` across decisions, and still needs multi-turn container trace verification.
3. Harbor runs Pi inside isolated containers; in `jobs/2026-12-12__10-45-23`, `artifacts/logs/artifacts/traces` existed as an empty directory while no `.jsonl` trace file was found under `artifacts/`.
4. Held-out runs in the earlier batch reported mean `0.0` and zero/null token and cost fields in `result.json`, and the `10-45-23` run on `nesquena__hermes-webui-330_interface` also ended with reward `0.0` (`4 failed, 4 passed` in `tests/test_sprint39.py`).
5. Free-tier daily request limits (`20` requests/day on `gemini-3.8-flash` in `10-32-32`) can halt multi-turn runs with `429 RESOURCE_EXHAUSTED` until daily quota resets or another project/billing tier is used.
