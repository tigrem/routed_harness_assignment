# Failures & Brier Score

Brier score across the 3 scenarios in PREDICTIONS.md (N=3, each observed y=0 in held-out runs):
- Warm-cache ping-pong: p=0.35, y=0 -> (0.35 - 0)^2 = 0.1225
- Post-compaction cross-provider loop: p=0.20, y=0 -> (0.20 - 0)^2 = 0.0400
- Classifier-steered max tier: p=0.30, y=0 -> (0.30 - 0)^2 = 0.0900
- Mean Brier score: (0.1225 + 0.0400 + 0.0900) / 3 = 0.0842.

## Observed Failures
1. Container isolation: Harbor installed Pi inside task containers (job.log) without loading host /root/.pi/agent/extensions/router.
2. Host model 404: Direct pi --print with google/gemini-2.5-flash-lite returned 404 (not in PREDICTIONS.md scenarios).
3. Free-tier daily quota exhaustion (`429 RESOURCE_EXHAUSTED`): In `jobs/2026-12-12__10-32-32`, `gemini-3.8-flash` hit the free-tier daily cap (`20` requests/day), stopping after 1 turn until switching to a key from another project (`jobs/2026-12-12__10-45-23`).
4. Unresolved task failures on `nesquena__hermes-webui-330_interface` (`10-45-23`): Completed in `8m 44s` with `0` exceptions (`$0.071245` estimated cost), but `tests/test_sprint39.py` had 4 failures (`test_skip_env_1_and_chat_ready_marks_completed`, `test_skip_env_true_and_chat_ready_marks_completed`, `test_skip_env_yes_and_chat_ready_marks_completed`, `test_api_key_set_in_os_environ_after_apply`), yielding reward `0.0`.
