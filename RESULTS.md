# Held-Out Results (`HELDOUT.md`)

Five held-out ids, one sample each (`k = 1`), run through Harbor 0.28.0 on
2026-12-12 between 15:27 and 15:56 UTC. Pi is pinned to 1.10.0.

- **A** - `google/gemini-3.6-flash`, the strongest (priciest) model in the pool, at Pi's default effort, plain Pi.
- **B** - `google/gemini-3.1-flash-lite`, the cheapest model in the pool, plain Pi.
- **Best** - `custom_routed_pi:RoutedPiAgent` (the router plugin) with the `heuristic` engine, launched on `google/gemini-3.1-flash-lite`.

Every number in the table is recomputed from the committed run files by
`python3 scripts/summarize_runs.py --runs runs`: reward from
`verifier/reward.txt` or `result.json`, tokens and call latency from the
`message_end` events in `agent/pi.txt`, wall clock from `result.json`
`started_at`/`finished_at`, and cost by pricing the reported tokens at the
list prices in `policy/policy.json`. The Best decision records behind the
switch counts are in `traces/` (validated by `scripts/check_traces.py`).

**Single-provider disclosure:** only Google credentials were available, so all
three configurations run on one provider. The two-provider part of the model-pool
requirement is not met in the executed runs; see `KNOWN_GAPS.md`.

## Results

| Config | Task | Reward | Calls | Uncached input | Cached input | Output | Cost USD | Cache hit | Median call ms | Wall s | Switches |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A | copier-org/copier-2646 | 0.0 | 1 | 0 | 0 | 0 | 0.000000 | 0.00% | 369.0 | 160.66 | 0 |
| A | nesquena/hermes-webui-330 | 0.0 | 6 | 24,529 | 0 | 441 | 0.020050 | 0.00% | 2063.5 | 92.917 | 0 |
| A | olofk/fusesoc-776 | 0.0 | 1 | 0 | 0 | 0 | 0.000000 | 0.00% | 972.0 | 60.455 | 0 |
| A | pyinfra-dev/pyinfra-1679 | 0.0 | 3 | 4,612 | 0 | 211 | 0.004250 | 0.00% | 1130.0 | 59.229 | 0 |
| A | sigma67/ytmusicapi-909 | 0.0 | 1 | 0 | 0 | 0 | 0.000000 | 0.00% | 376.0 | 54.602 | 0 |
| B | copier-org/copier-2646 | 0.0 | 14 | 72,209 | 194,198 | 1,785 | 0.025585 | 72.90% | 1155.5 | 162.127 | 0 |
| B | nesquena/hermes-webui-330 | 0.0 | 25 | 136,988 | 252,633 | 4,275 | 0.046975 | 64.84% | 1843.0 | 126.811 | 0 |
| B | olofk/fusesoc-776 | 1.0 | 10 | 34,599 | 55,013 | 2,775 | 0.014188 | 61.39% | 1134.0 | 67.978 | 0 |
| B | pyinfra-dev/pyinfra-1679 | 0.0 | 18 | 56,778 | 32,042 | 794 | 0.016187 | 36.08% | 978.5 | 73.06 | 0 |
| B | sigma67/ytmusicapi-909 | 0.0 | 17 | 83,258 | 140,770 | 2,496 | 0.028078 | 62.84% | 1756.0 | 101.424 | 0 |
| Best | copier-org/copier-2646 | 0.0 | 17 | 142,226 | 281,817 | 5,945 | 0.051519 | 66.46% | 1638.0 | 187.581 | 0 |
| Best | nesquena/hermes-webui-330 | 0.0 | 12 | 92,775 | 132,922 | 3,853 | 0.032296 | 58.89% | 2320.0 | 93.162 | 0 |
| Best | olofk/fusesoc-776 | 1.0 | 15 | 57,352 | 108,088 | 2,726 | 0.021129 | 65.33% | 945.0 | 66.131 | 0 |
| Best | pyinfra-dev/pyinfra-1679 | 0.0 | 10 | 65,895 | 12,661 | 4,937 | 0.024196 | 16.12% | 2828.0 | 230.927 | 0 |
| Best | sigma67/ytmusicapi-909 | 0.0 | 16 | 79,087 | 133,068 | 9,127 | 0.036789 | 62.72% | 1376.0 | 104.051 | 0 |

## Per-configuration figures

- **A**: 0/5 tasks passed (pass rate 0.0).
  - Cost per passed task: n/a (no task passed)
  - Total list-price cost: $0.024301. Cache hit rate: 0.00%.
  - Median latency per LLM call (median of per-task medians): 972.0 ms. Mean wall clock per task: 85.6 s. Switches: 0.
- **B**: 1/5 tasks passed (pass rate 0.2).
  - Cost per passed task: $0.131012
  - ...split: uncached input $0.095958, cached input $0.016866, cache write $0.000000, output $0.018187.
  - Total list-price cost: $0.131012. Cache hit rate: 63.74%.
  - Median latency per LLM call (median of per-task medians): 1155.5 ms. Mean wall clock per task: 106.3 s. Switches: 0.
- **Best**: 1/5 tasks passed (pass rate 0.2).
  - Cost per passed task: $0.165930
  - ...split: uncached input $0.109334, cached input $0.016714, cache write $0.000000, output $0.039882.
  - Total list-price cost: $0.165930. Cache hit rate: 60.45%.
  - Median latency per LLM call (median of per-task medians): 1638.0 ms. Mean wall clock per task: 136.4 s. Switches: 0.

## What the numbers say

- The only task any configuration passed is `olofk/fusesoc-776` (B and Best, reward 1.0). Every other row has reward 0 with a `FAILED` verifier line in `verifier/test-stdout.txt`.
- **Best versus A:** Best did worse than A nowhere in passes (A 0/5, Best 1/5), but that is not a capability comparison: all five A runs died on the daily quota (`429`, `limit: 20` requests/day) after 1-6 calls, so A never had a fair run. On cost and latency Best is higher than A ($0.165930 vs $0.024301 total list price; median call 1638 ms vs 972.0 ms), but A's figures are an artifact of the runs being cut short, so neither direction is a fair model comparison.
- **Best versus B:** same pass count (1/5), but Best cost 27% more per passed task ($0.165930 vs $0.131012) and had a higher median call latency (1638 ms vs 1155.5 ms). Best did not improve on simply using the cheapest model.
- The plugin made 75 decision records across the five Best runs: 5 initial pins, 5 `allow_suggestion`, 9 `tool_guard`, 54 `hold_warm_cache` and 2 `latency_fast`. No model switch was attempted at all: `tool_guard` held the model on 9 decisions after the first tool call (a mid-run switch makes Google reject the request for missing thought signatures), and `hold_warm_cache` held it on 54 more.
- Even sequential runs hit the free tier's per-minute limits (`15` requests/min and `250,000` tokens/min on `gemini-3.1-flash-lite`); these 429s appear as `message_end` errors in the run files and are part of why four tasks failed.

Predictions are unchanged in `PREDICTIONS.md`; outcomes and the Brier score are recorded in `FAILURES.md`.
