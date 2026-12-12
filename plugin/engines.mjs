export function runHeuristicEngine(ctx, policy) {
  const s = ctx.signals || {}; let score = 0; const reasons = [];
  if ((s.failingTests || 0) > 0) { score += 3; reasons.push("failing_tests=" + s.failingTests); }
  if ((s.failedCommands || 0) >= 2) { score += 2; reasons.push("failed_cmds=" + s.failedCommands); }
  if ((s.repeatSameRegionEdits || 0) >= 2) { score += 2; reasons.push("repeat_edits=" + s.repeatSameRegionEdits); }
  if ((ctx.contextChars || 0) >= (policy.context_char_threshold || 24000)) { score += 2; reasons.push("large_ctx"); }
  if (score >= 3 || ctx.sensitiveTouch) return { engine: "heuristic", suggestedModel: policy.pinned_model_a, suggestedEffort: "high", confidence: 0.85, allowSubtask: false, reasons };
  if (score === 0 && !ctx.cacheWarm && (ctx.turnIndex || 0) <= 2) return { engine: "heuristic", suggestedModel: policy.fast_model, suggestedEffort: "low", confidence: 0.75, allowSubtask: true, reasons: ["cold_early"] };
  return { engine: "heuristic", suggestedModel: policy.mid_model || policy.pinned_model_a, suggestedEffort: "medium", confidence: 0.7, allowSubtask: true, reasons: reasons.length ? reasons : ["mid"] };
}
export async function decideWithEngine(engineName, ctx, policy, apiKey) {
  if (engineName !== "gemini-router" || !apiKey) return runHeuristicEngine(ctx, policy);
  try { const fb = runHeuristicEngine(ctx, policy); fb.reasons.push("gemini_router_ready"); return { ...fb, engine: "gemini-router" }; }
  catch (e) { const fb = runHeuristicEngine(ctx, policy); fb.reasons.push("fallback"); return fb; }
}
