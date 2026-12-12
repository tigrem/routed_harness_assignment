# Scenario plays

## Status

The user reported that the submitted package was admitted with all three scenarios
and received an interim grade of 70/100 on 2026-12-10; see `ADMISSION.md`.

This repository does not contain human play/debrief records or exported baseline
agent play records identifying the agent/model, scores, investigation paths, or
unsafe actions. Admission and the overall grade are not a substitute for those
play details. Do not infer or invent them.

## Records to add

For each admitted scenario, record:

1. The human player's debrief score and investigation path.
2. The baseline agent and model, its debrief score and investigation path.
3. What the baseline did differently, including whether it tested the decoy and
   whether an unsafe action was tempting or taken.

The scenario traces are synthetic exercise fixtures. The catalog-supported
`session-state-leaks-across-pool` mechanism is a simulator proxy for three
different Copperline incident stories, not a reproduction of Pi, provider, or
classifier internals.
