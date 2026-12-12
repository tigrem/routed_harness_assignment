# Interim sources

The cache multipliers below are the providers' standard direct-API figures checked on
2026-12-09. Provider prices and retention behavior can change; the plugin must load a
versioned price table and compare its estimates with usage fields actually returned.
No scenario incident has been observed in a Copperline production run. Incident traces
in the scenario files are explicitly synthetic exercise fixtures. The staged world now
includes a public `platform-reference` knowledge base with short, cited source notes so
responders can compare local evidence with external mechanisms.

For compatibility with the bundled simulator, the three sealed scenarios use the driven
`session-state-leaks-across-pool` mechanism and its catalogued session-isolation checks.
This is an explicit simulation mapping: it models shared per-provider cache metadata in
Incident 1, Pi request context in Incident 2, and hosted-classifier decision state in
Incident 3. It does not claim that the provider documentation or Pi itself describes
those original failures as pooled-session leaks.

## Mechanisms and evidence

| Incident / mechanism | What this source supports |
|---|---|
| `Warm-cache ping-pong` — `Prompt caching prices A` | Anthropic prefix caching has a default five-minute TTL, refreshed by cache use. For Claude Opus 5.5, cache reads are 0.05x base input, five-minute writes are 1.25x and one-hour writes are 2x. The modeled bug in per-model `last_cache_write_time` is our proposed plugin defect, not a behavior claimed by Anthropic. |
| `Warm-cache ping-pong` — `Prompt caching prices B` | OpenAI documents model-specific prefix matching and a default 30-minute TTL for GPT-6.1 Terra; its cached input price is 0.05x, 30-minute writes 1.25x and 12-hour writes 2.5x. The documented price makes the cold-cache switch-cost distinction material. |
| `Post-compaction cross-provider loop` — `Pi extensions` | Pi's public Extension API documents `model_select` on model changes and `before_provider_request` payload inspection/replacement; its session guide describes compaction. These facts establish the integration points, not that the pinned `@earendil-works/pi-coding-agent` build dropped thinking blocks on this specific provider switch. That detail remains a scenario hypothesis pending a pinned-build replay. |
| `Post-compaction cross-provider loop` — `Prompt caching prices A` and `Prompt caching prices B` | A compaction changes the outgoing prefix; provider-specific caches and prices are independent. Neither provider promises that a prefix survives compaction or a switch to another provider/model. |
| `Classifier-steered max tier` — `Jev injection report 2026` | Pulumi's Jev article describes a routing design that evaluates each new user message and reports an independent evaluation where a sentence claiming support-lead review shifted Jev to an attacker label on 73.5% of tickets. This is evidence that classifier-based routing can be prompt-sensitive, not evidence about Copperline or OpenRouter. The scenario's ticket and classifier outputs remain synthetic. |
| Free hosted classifier — `Gateway free-tier limits` | OpenRouter's free-model access has tight request limits. The classifier is optional advice only; quota exhaustion must choose the deterministic engine, not silently permit a lower policy tier. |

## Full references

- **Prompt caching prices A:** Anthropic, *Prompt caching*, Claude developer documentation, pricing and cache lifetime sections. https://platform.claude.com/docs/en/build-with-claude/prompt-caching (accessed 9 December 2026). For Claude Opus 5.5 the page lists $4/$20 per MTok input/output, $5 per MTok for 5-minute writes, $8 per MTok for one-hour writes and $0.20 per MTok for cache hits/refreshes; it states a 5-minute default TTL and supports a 1-hour TTL.
- **Prompt caching prices B:** OpenAI, *Prompt caching*, API documentation. https://developers.openai.com/api/docs/guides/prompt-caching (accessed 9 December 2026); model prices at https://developers.openai.com/api/docs/pricing. For GPT-6.1 Terra standard short-context pricing is $1/$5 per MTok input/output, $0.05 cached input, $1.25 per MTok 30-minute write and $2.50 per MTok 12-hour write. For GPT-6.2 Astra, the corresponding values are $8/$40 base input/output, $0.40 cached input, $10 30-minute write and $20 12-hour write. The guide specifies a 30-minute default and optional 12-hour minimum lifetimes for GPT-6.1 and later.
- **Pi extensions:** Pi, *Extension API*, pinned to commit `42230967ea91666b78f0624e907861a8c363ffc2`, including `pi.setModel`, `model_select` and `before_provider_request`: https://github.com/earendil-works/pi/blob/42230967ea91666b78f0624e907861a8c363ffc2/packages/coding-agent/docs/extensions.md. Session and compaction guide at https://github.com/earendil-works/pi/blob/42230967ea91666b78f0624e907861a8c363ffc2/packages/coding-agent/docs/sessions.md (accessed 9 December 2026). Confirm the exact behavior against the pinned `@earendil-works/pi-coding-agent` dependency before asserting provider-switch compatibility.
- **Jev injection report 2026:** Pulumi, *Route every Claude Code message to the right model with Jev*, https://www.pulumi.com/blog/route-every-claude-code-message-to-the-right-model-with-jev/ (accessed 9 December 2026). The article links the independent evaluation at https://github.com/willkelly/jev-evaluation and reports the 73.5% result. The reported evaluation supports classifier prompt-sensitivity as a risk class; it does not measure Copperline's OpenRouter classifier.
- **Gateway free-tier limits:** OpenRouter, *API limits*, documentation on free-tier request limits. https://openrouter.ai/docs/api/reference/limits (accessed 8 December 2026).
- **Assignment context:** TRP2 Week 1, *The Routed Harness*, including its interim/final briefs and the exact aliases `Prompt caching prices A`, `Prompt caching prices B`, `Pi extensions`, and `Jev injection report 2026`, in `assignment.txt` in this repository.
