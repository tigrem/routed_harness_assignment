# Known Gaps

1. Compaction does not trigger an explicit cache reset.
2. buildTaskReceipt previously summed switchCostEst across decisions rather than branching on switch vs. stay (updated in plugin/router-core.mjs, awaiting live container trace verification).
3. Harbor runs Pi inside isolated containers; although RoutedPiAgent uploads plugin and policy files and requests --artifact /logs/artifacts, no new .jsonl trace files appeared under trial artifacts/ during the 2026-12-12 08:49-08:57 runs.
4. All held-out runs in this batch reported mean 0.0 and null/zero token/cost fields in Harbor result.json.
