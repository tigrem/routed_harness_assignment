# Admission and interim grade

## Submitted package

The source files in `interim/world/` now match the package the user reported
uploading:

- Package: `interim/simhours-copperline-grade-improved.zip`
- SHA-256: `4b0d136c4b8e8ede90a000ef80863544539e81cfa519c0c82d862edf23d425cd`
- User-reported Sim Hours admission and grade date: 2026-12-10

The ZIP is retained locally as an upload artifact and ignored by Git. The source
world and scenario files are included under `interim/world/`.

## Sim Hours result

The user-provided project status reported:

| Check | Result |
|---|---|
| World compiles | Pass |
| Target domain | Pass: `software` |
| Observability | Pass: observed through `trace-audit` |
| Components | Pass: 8 of 6 required |
| Admitted scenarios | Pass: 3 of 3 |
| Sealed halves complete | Pass: 3 of 3 |

| Scenario | User-reported result |
|---|---|
| `copperline-classifier-cost-ceiling` | Admitted |
| `copperline-payments-compaction-loop` | Admitted |
| `copperline-warm-prefix-cost` | Admitted |

The user subsequently reported an interim grade of **70/100**. The axis-by-axis
grader breakdown was not provided here, so no more specific score attribution is
claimed.

## Scope and evidence caveat

These are results reported by the user from the Sim Hours project page and grade
screen; this repository session did not independently query the Sim Hours service.
Admission confirms the platform accepted the world/scenarios and their sealed
halves. It does not prove that the synthetic incident traces are production
observations or that the simulated pooled-session fault reproduces the underlying
Pi, provider, or classifier internals.
