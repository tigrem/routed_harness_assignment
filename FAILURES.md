# Failures & Brier Score

Brier score across the 3 scenarios in PREDICTIONS.md (N=3, each observed y=0 in held-out runs):
- Warm-cache ping-pong: p=0.35, y=0 -> (0.35 - 0)^2 = 0.1225
- Post-compaction cross-provider loop: p=0.20, y=0 -> (0.20 - 0)^2 = 0.0400
- Classifier-steered max tier: p=0.30, y=0 -> (0.30 - 0)^2 = 0.0900
- Mean Brier score: (0.1225 + 0.0400 + 0.0900) / 3 = 0.0842.

## Observed Failures
1. Container isolation: Harbor installed Pi inside task containers (job.log) without loading host /root/.pi/agent/extensions/router.
2. Host model 404: Direct pi --print with google/gemini-2.5-flash-lite returned 404 (not in PREDICTIONS.md scenarios).
