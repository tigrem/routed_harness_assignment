# Known Gaps

1. **Single provider.** Only Google credentials were available for the final runs, so
   the executed model pool is one provider even though the brief asks for two.
   `policy/policy.json` is provider-neutral and prices a `provider/model` string, so a
   second provider can be added without a code change, but no second-provider run
   exists. This is disclosed again in `POLICY.md` and `RESULTS.md`.
2. **No model switch after a tool call.** Google rejects a request whose tool-call
   history carries another model's thought signatures (HTTP 400), so `tool_guard`
   holds the model after the first tool call. On agentic tasks this makes Best close
   to B by design; only effort is still routed. The guard is a safety rule, not a
   measured claim that switching would be cheaper.
3. **Compaction is not hooked as a cache reset.** The plugin treats a call after a
   long idle gap as cold, but it does not observe Pi's compaction event, so a
   post-compaction call can be priced as warm when the cache is gone.
4. **Cache state is inferred.** Warmth comes from wall-clock idle time and the last
   model, not from provider cache telemetry.
5. **Counterfactual is an estimate.** `stayPinnedToAEstimatedUsd` in each receipt
   prices the same decisions as if they had stayed on model A. It is an estimate from
   prefix sizes and list prices, not a measured A rerun of the same trajectory.
6. **List prices, not an invoice.** The dollar figures use the per-token prices in
   Pi 1.10.0's model catalog. The runs were on the free tier, so the actual bill was
   $0 and the figures are list-price equivalents.
7. **Free-tier quota.** Daily request caps (observed: 20 requests/day on some Gemini
   models) can stop a task before it finishes. Quota failures are recorded in
   `FAILURES.md` and appear as a real 0 reward in `RESULTS.md`; they are not retried
   beyond the bounded retry profile.
8. **The hosted router engine is not exercised by the final Best runs.** Best used
   the heuristic engine so that router calls would not spend the same quota as the
   task. `gemini-router` is covered by unit tests with a mocked transport and falls
   back to the heuristic engine on any failure.
9. **k = 1.** One sample per task and configuration: no variance estimate, and a
   single lucky or unlucky run decides a row.
10. **Traces exist only for Best.** A and B are plain Pi with no extension, so
    `traces/` holds decision records for Best only; A and B appear in `runs/`.
