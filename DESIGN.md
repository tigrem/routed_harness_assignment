# Design

## Engines & Shared Interface
plugin/engines.mjs provides heuristic and gemini-router behind decideWithEngine, returning { suggestedModel, suggestedEffort, reasons }. applyPolicy in plugin/router-core.mjs applies policy rules afterward without policy edits when swapping engines.

## Routing Levels & Context
Turn-level routing (before_provider_request) receives compact telemetry (turnIndex, lastContextChars, cacheWarm, sensitiveTouch, signals). Sub-task delegation (delegate_subtask) records a bounded spec with fresh_context: true.

## Switch-Cost Model & What Switches Lose
estimateCallCost estimates prefix tokens (max(100, round(chars/4))) times model_prices_per_1k_input times cache_read_multiplier (0.1) or cache_write_multiplier (1.25). Switching models or missing warm cache loses warm cache-read pricing on the target prefix and alters model behavior; request payloads are not rewritten outside sub-tasks.

## Compaction, Model Change Timing & Testing
Model changes call ctx.setModel in before_provider_request for the next LLM call; compaction is not hooked as a cache reset (see KNOWN_GAPS.md). Tested via router-core/engine checks, Harbor runs on vp-applications, and JSONL traces in traces/.
