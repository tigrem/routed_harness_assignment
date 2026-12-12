# Final Submission Report - The Routed Harness (TRP2 Week 1)

- **Repository:** `/root/ha`, remote `git@github.com:tigrem/routed_harness_assignment.git`
- **Base commit audited:** `b030237` (the final submission commit is the one that contains
  this report; run `git log --oneline -1` to print it)
- **Date:** 2026-12-12 (UTC)
- **Pi:** `@earendil-works/pi-coding-agent` 1.10.0
- **Harbor:** 0.28.0
- **Agent adapter:** `custom_routed_pi:RoutedPiAgent` (subclasses Harbor's built-in `Pi`)
- **Provider limitation:** only a Google credential (`GEMINI_API_KEY`) was available.
  The executed model pool is therefore single-provider; the brief asks for at least
  two providers. This is disclosed in `POLICY.md`, `RESULTS.md` and `KNOWN_GAPS.md`.

This report is the text-file submission summary. It is generated from the committed
files and from commands run in this repository; no figure below is estimated by hand.

---

## 1. The plugin and run commands - `README.md` - DONE

**Requirement:** one command that installs the plugin into the pinned Pi version; one
command that runs a configuration through Harbor on a list of task ids; the Pi version,
the Harbor version and the agent adapter; credit for forked code with own parts marked.

**Evidence:**
- Install: `bash scripts/install_plugin.sh` (`scripts/install_plugin.sh` exists and is
  executable; it installs `@earendil-works/pi-coding-agent@1.10.0` if needed, links
  `plugin/` into `$HOME/.pi/agent/extensions/router` and writes the retry settings).
- Run: `bash scripts/run_config.sh A|B|Best` (`scripts/run_config.sh` reads `HELDOUT.md`,
  runs one trial per id through Harbor and writes to `runs/<config>/`).
- Versions: Pi 1.10.0 (`pi --version` -> `1.10.0`), Harbor 0.28.0
  (`harbor --version` -> `0.28.0`), adapter `custom_routed_pi:RoutedPiAgent`.
- Credit: `README.md` "Credit" section says the adapter subclasses Harbor's Pi agent and
  marks the subclass, router extension, policy, tests and report as authored here.

**Gap:** none for this deliverable. The free-tier provider limitation is disclosed
above and in the linked documents.

## 2. The policy - `POLICY.md` and `policy/policy.json` - DONE

**Requirement:** allowed models, cost ceiling per task, latency target, minimum tiers
for sensitive paths, step-up / step-down / no-switch rules, a version number, readable
by a non-engineer.

**Evidence:**
- `policy/policy.json` is version `1.1.0`; `POLICY.md` is titled `Routing Policy (v1.1.0)`.
- Allowed models and prices: `google/gemini-3.6-flash`, `google/gemini-3.5-flash-lite`,
  `google/gemini-3.1-flash-lite` (max/cheapest input ratio exactly 3x: `0.00075/0.00025`).
- Cost ceiling `$0.50` per task, latency target `45,000 ms` per call, sensitive floors for
  `payments/` and `auth/` at `gemini-3.6-flash` / high effort.
- The seven rules named in `POLICY.md` are exactly the seven rule names in
  `applyPolicy()` in `plugin/router-core.mjs`: `routing_off`, `sensitive_floor`,
  `cost_ceiling`, `latency_fast`, `hold_warm_cache`, `tool_guard`, `allow_suggestion`
  (verified by extracting both sets and diffing them: no rule is in one and not the other).

**Changed in this audit:** removed the stale, unused key
`stay_pinned_to_a_multiplier_estimate` from `policy/policy.json` (nothing read it), and
documented the `default_engine` and `subtask_model` settings in `POLICY.md` so every
key in the policy file is described.

## 3. The design - `DESIGN.md` - DONE

**Requirement:** at most two pages, covering the engines and their shared interface, the
levels of routing and the context each receives, the switch-cost model, what each switch
loses, how compaction is handled, whether a model change takes effect at the next LLM
call, and how it was tested.

**Evidence:** `DESIGN.md` is 97 lines / 744 words (well under two pages of text) and has one
section for each requirement, including the measured finding that `before_provider_request`
runs after Pi fixes the request model (so a change applies to the next call), the
`setModel` API bug that was found and fixed, and the thought-signature loss on a switch.

## 4. Held-out ids - `HELDOUT.md` - DONE

**Requirement:** the shared list, unchanged.

**Evidence:** five ids (`nesquena__hermes-webui-330_interface`,
`pyinfra-dev__pyinfra-1679_interface`, `copier-org__copier-2646`,
`olofk__fusesoc-776_interface`, `sigma67__ytmusicapi-909_interface`).
`git diff HEAD -- HELDOUT.md` prints nothing (0 bytes).

## 5. Run outputs - `runs/` - DONE

**Requirement:** Harbor output of A, B and Best on every held-out id: the test result,
the provider-reported token usage and, for Best, the receipt.

**Evidence:** 15 trial directories with `result.json` (5 per configuration). Each has a
verifier reward and an `agent_result` with the provider-reported tokens (zero for runs
stopped by the quota); every Best trial has the plugin's JSONL receipt in
`agent/traces/`.

| Config | Trials | Passed | Uncached input | Cached input | Output | List-price cost |
|---|---:|---:|---:|---:|---:|---:|
| A | 5 | 0 | 29,141 | 0 | 652 | $0.024301 |
| B | 5 | 1 | 383,832 | 674,656 | 12,125 | $0.131012 |
| Best | 5 | 1 | 437,335 | 668,556 | 26,588 | $0.165930 |

The only passed task is `olofk__fusesoc-776_interface` (B and Best, reward 1.0).

## 6. Decision records - `traces/` - DONE

**Requirement:** one JSONL record per decision in the Best runs: engine inputs and
output, the policy rule that fired, the stay and switch estimates, the reported usage
and the task outcome.

**Evidence:** five JSONL files (one per Best task) plus `manifest.json`.
`python3 scripts/check_traces.py --traces traces` prints `5/5 trace files valid`.
Across the five files: 75 decision records (5 initial pins, 5 `allow_suggestion`,
9 `tool_guard`, 54 `hold_warm_cache`, 2 `latency_fast`), every executed decision has
`engineInputs`, `engineOutput`, `policyDecision.ruleFired`, `stayCostEst`,
`switchCostEst`, `estPrefixTokens` and `reportedUsage`, and every file carries the
verifier outcome (`taskOutcome`) on its receipt and as a final `task_outcome` record.

## 7. Results - `RESULTS.md` - DONE

**Requirement:** one table with A, B and Best on the held-out ids, with the figures
listed under "How you prove it" (tasks passed, cost per passed task split cached and
uncached input and output, cache hit rate, median latency per LLM call, wall-clock per
task, switch count), and a plain statement of where Best did worse than A.

**Evidence:** exactly one table, 15 rows (all five ids x A/B/C), recomputed by
`scripts/summarize_runs.py` from `runs/` and verified row by row against it.

| Config | Tasks | Passed | Cost/pass USD | Cache hit | Median call ms | Mean wall s | Switches |
|---|---:|---:|---:|---:|---:|---:|---:|
| A | 5 | 0 | n/a (nothing passed) | 0.00% | 972.0 | 85.6 | 0 |
| B | 5 | 1 | 0.131012 | 63.74% | 1155.5 | 106.3 | 0 |
| Best | 5 | 1 | 0.165930 | 60.45% | 1638.0 | 136.4 | 0 |

Cost per passed task split (Best): uncached input `$0.109334`, cached input
`$0.016714`, cache write `$0.000000`, output `$0.039882` (B: `$0.095958`, `$0.016866`,
`$0.000000`, `$0.018187`). `RESULTS.md` states plainly that Best did worse than A
nowhere in passes (A 0/5, Best 1/5), that A is not a fair baseline because all five A
runs were stopped by the daily quota, and that Best is higher than A in total cost and
latency.

**Changed in this audit:** the Best-versus-A sentence now also compares total cost
(`$0.165930` vs `$0.024301`) and median call latency (1638 ms vs 972 ms) explicitly.

## 8. Failures - `FAILURES.md` - DONE

**Requirement:** every failure of the plugin seen in the runs, each matched to a
`PREDICTIONS.md` scenario where one fits, plus calibration.

**Evidence:** `FAILURES.md` lists the four observed failure classes:
1. mid-run switch rejected with HTTP 400 `thought_signature` (plugin failure; evidence
   in `archive/smoke-thought-signature-2026-12-12/`; fixed by `tool_guard`, zero
   recurrences in the 15 final runs),
2. daily quota 429 (all A runs),
3. per-minute 429 / 503 (several B and Best runs),
4. earlier invalid runs (replaced, archived).

The three pre-registered scenarios all have outcome 0 in these runs, so the Brier score
is `(0.35^2 + 0.20^2 + 0.30^2)/3 = 0.0842`. The one failure that was not predicted
(thought signatures) is recorded as a miss with its closest scenario named.

## 9. Claims and gaps - `CLAIMS.md` and `KNOWN_GAPS.md` - DONE

**Requirement:** each claim with confidence and the file behind it; every known gap.

**Evidence:** `CLAIMS.md` has 7 claims, each with a confidence value and file
references, none reaching beyond the held-out runs. `KNOWN_GAPS.md` has 10 entries,
including the single-provider pool, the tool guard preventing mid-run switches,
compaction not hooked as a cache reset, inferred cache warmth, the estimate-only
counterfactual, list prices instead of an invoice, free-tier quota, the hosted engine
not being used in the final Best runs, k=1 and traces existing only for Best.

## 10. The memo - `MEMO.md` - DONE

**Requirement:** one page to Copperline's VP of Engineering: recommendation first,
what routing saved and cost on these tasks, what an engineer will see, how to turn it
off.

**Evidence:** `MEMO.md` opens with the recommendation (keep routing behind the flag,
do not default to Best), gives the measured numbers (1/5 vs 1/5 vs 0/5, `$0.1659` vs
`$0.1310` vs n/a per pass, `$0.1890` estimated stay-on-A cost vs `$0.1659` actual), what
an engineer sees (`traces/`, `/route`, receipts, `runs/`), and how to turn it off
(policy flag, `/route off`, remove the extension).

---

## Verification commands and real output

```
$ node --test tests/
# tests 21
# suites 0
# pass 21
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 199.352982

$ python3 scripts/check_traces.py --traces traces
ok   traces/best-Best_copier-org__copier-2646-copier-org__copier-2646.jsonl
ok   traces/best-Best_nesquena__hermes-webui-330_interface-nesquena__hermes-webui-330_interface.jsonl
ok   traces/best-Best_olofk__fusesoc-776_interface-olofk__fusesoc-776_interface.jsonl
ok   traces/best-Best_pyinfra-dev__pyinfra-1679_interface-pyinfra-dev__pyinfra-1679_interface.jsonl
ok   traces/best-Best_sigma67__ytmusicapi-909_interface-sigma67__ytmusicapi-909_interface.jsonl

5/5 trace files valid

$ python3 scripts/summarize_runs.py --runs runs
| Config | Tasks | Passed | Pass rate | Cost/pass USD | Cache hit | Median call ms | Mean wall s | Switches |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 5 | 0 | 0.0 | n/a | 0.00% | 972.0 | 85.6 | 0 |
| B | 5 | 1 | 0.2 | 0.13101191 | 63.74% | 1155.5 | 106.3 | 0 |
| Best | 5 | 1 | 0.2 | 0.16592965 | 60.45% | 1638.0 | 136.4 | 0 |

$ python3 -B -m py_compile custom_routed_pi.py
custom_routed_pi.py: OK

$ git diff HEAD -- HELDOUT.md PREDICTIONS.md
(no output, 0 bytes)
```

## Honest limitations

- **Single provider.** Only Google credentials were available; the two-provider part of
  the model-pool requirement is not met in the executed runs.
- **Free-tier quota and rate limits.** The daily cap (20 requests/day on some models)
  stopped every A run, and per-minute 429/503 errors hit several B and Best runs.
- **k = 1.** One sample per task and configuration, so no variance estimate.
- **Best did not beat B.** Same pass count (1/5) at 27% higher cost per passed task and
  higher median latency. Best also did not beat A on passes, but A is quota-limited and
  not a fair baseline.
- **No model switch took effect in Best.** `tool_guard` holds the model after the first
  tool call because Google rejects a request whose tool history carries another model's
  thought signatures; only effort is still routed.
- **The stay-pinned-to-A figure is an estimate**, not a measured counterfactual rerun.

## Final checklist

| # | Deliverable | Where | Status |
|---|---|---|---|
| 1 | Plugin and run commands | `README.md`, `scripts/` | DONE |
| 2 | Policy | `POLICY.md`, `policy/policy.json` | DONE |
| 3 | Design (<= 2 pages) | `DESIGN.md` | DONE |
| 4 | Held-out ids unchanged | `HELDOUT.md` | DONE |
| 5 | Run outputs | `runs/A`, `runs/B`, `runs/Best` | DONE |
| 6 | Decision records | `traces/` | DONE |
| 7 | Results | `RESULTS.md` | DONE |
| 8 | Failures | `FAILURES.md` | DONE |
| 9 | Claims and gaps | `CLAIMS.md`, `KNOWN_GAPS.md` | DONE |
| 10 | Memo | `MEMO.md` | DONE |

Gaps are disclosed, not hidden: the single-provider pool, the free-tier limits, k=1,
the tool guard and the estimate-only counterfactual are all in `KNOWN_GAPS.md`.
