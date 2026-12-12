# Known Gaps

1. Compaction does not trigger an explicit cache reset.
2. buildTaskReceipt sums switchCostEst across decisions rather than branching on switch vs. stay.
3. Harbor runs Pi inside containers separate from host /root/.pi/agent/extensions/router.
4. All held-out runs in this batch reported mean 0.0 and cost_usd null in Harbor result.json.
