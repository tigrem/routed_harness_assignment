# Predictions — committed before the interim runs

These are prior probabilities for whether the corresponding failure occurs at least
once in this week's tuning/held-out runs. The plugin and its traces have not yet been
implemented or run, so these are design-based forecasts, not measurements. Keep these
values fixed for Saturday's Brier score; record outcomes in `FAILURES.md` instead.

| Scenario | Probability | Why this is not more/less likely |
|---|---:|---|
| `Warm-cache ping-pong` | 0.35 | The design tracks cache age per provider/model and compares stay-versus-switch cost before a switch. That is a high-risk state boundary: an implementation that stores one `last_cache_write_time` per session instead of per model can misclassify the old provider's cache as warm after returning to it. Until the bookkeeping is tested with A→B→A sequences and a 60k-token prefix, this is a substantial but not dominant risk. |
| `Post-compaction cross-provider loop` | 0.20 | Pi, not the plugin, assembles and compacts normal session context; the router will not rewrite the conversation. The plugin can still trigger a cross-provider change at a compaction boundary, where the old cache is cold and foreign thinking blocks may not be retained. The planned policy's compaction reset and sensitive-path floor reduce exposure, but the exact behavior is not yet verified on the pinned Pi version. |
| `Classifier-steered max tier` | 0.30 | The hosted classifier receives task/session features derived partly from untrusted ticket text, so persuasive boilerplate could inflate its suggestion. The policy is intended to apply path floors, per-task ceiling and latency/cost limits after the engine, which prevents a below-floor recommendation but does not stop upward cost pressure. Bounded classifier inputs, confidence thresholds and ceiling enforcement are not yet exercised. |

The probabilities differ because the first incident depends on one narrow bookkeeping bug,
the second requires a specific Pi lifecycle boundary plus an actual provider switch, and
the third has a direct text-to-engine influence path but is partly contained by policy
limits. No tuning or held-out run outcomes are available yet.
