# Memo to Copperline VP of Engineering

Recommendation: Keep the router behind routing_enabled / /route off, mount/inject the extension into container runs, and run multi-trial evaluations before defaulting to Best.

Cost & Savings: On the 5 held-out tasks, A, B, and Best finished with 0 exceptions, mean 0.0, and Harbor cost_usd null; verified savings are not established (stayPinnedToAEstimatedUsd is a 1.15x estimate).

What an Engineer Will See: JSONL traces in traces/ (routing_decision and task_receipt) and /route status/control commands.

How to Turn It Off: Set routing_enabled to false in policy/policy.json, run /route off or /route-off, or remove /root/.pi/agent/extensions/router.
