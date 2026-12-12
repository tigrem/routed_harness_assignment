import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decideWithEngine } from "./engines.mjs";
import {
  appendTrace,
  applyPolicy,
  buildTaskReceipt,
  estimateInputCost,
  estimateOutputCost,
  loadPolicy,
} from "./router-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidateRoots = [
  process.env.ROUTER_REPO_ROOT,
  path.resolve(__dirname, ".."),
  "/tmp/harbor-router",
  "/root/ha",
].filter(Boolean);
const repoRoot =
  candidateRoots.find((r) => fs.existsSync(path.join(r, "policy", "policy.json"))) ||
  path.resolve(__dirname, "..");

function modelString(model) {
  if (!model) return null;
  if (typeof model === "string") {
    return model.includes("/") ? model : "google/" + model;
  }
  if (model.provider && model.id) return model.provider + "/" + model.id;
  return null;
}

function findModel(ctx, name) {
  const text = String(name || "");
  const slash = text.indexOf("/");
  const provider = slash > 0 ? text.slice(0, slash) : "google";
  const id = slash > 0 ? text.slice(slash + 1) : text;
  try {
    return ctx?.modelRegistry?.find?.(provider, id) || null;
  } catch {
    return null;
  }
}

function usageFromMessage(message) {
  const usage = message?.usage || {};
  const cost = usage.cost || {};
  return {
    input: Number(usage.input || 0),
    output: Number(usage.output || 0),
    cacheRead: Number(usage.cacheRead || 0),
    cacheWrite: Number(usage.cacheWrite || 0),
    reasoning: Number(usage.reasoning || 0),
    totalTokens: Number(usage.totalTokens || 0),
    costUsd: Number.isFinite(Number(cost.total)) ? Number(cost.total) : null,
    cost: {
      input: Number(cost.input || 0),
      output: Number(cost.output || 0),
      cacheRead: Number(cost.cacheRead || 0),
      cacheWrite: Number(cost.cacheWrite || 0),
      total: Number(cost.total || 0),
      totalFromProvider: Boolean(cost.totalFromProvider),
    },
  };
}

export default function routerExtension(pi) {
  const policy = loadPolicy(repoRoot);
  const state = {
    sessionId: "pi-" + Date.now(),
    engine: policy.default_engine || "heuristic",
    routingEnabled: policy.routing_enabled !== false,
    pinnedModel: policy.pinned_model_a,
    activeModel: policy.pinned_model_a,
    lastRanModel: null,
    lastContextChars: 0,
    lastCallTimestampSec: null,
    lastCallDurationMs: null,
    sensitiveTouch: false,
    sawToolCall: false,
    signals: {
      failedCommands: 0,
      failingTests: 0,
      repeatSameRegionEdits: 0,
      noProgressTurns: 0,
    },
    editedTargets: [],
    decisions: [],
    pendingDecisions: [],
    subtasks: [],
    usageTotals: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 },
    policyPricedSpendUsd: 0,
    lastAssistant: null,
    currentCallResponses: [],
    currentCallModel: null,
    currentCallDecisionCount: 0,
    nextDecisionIndex: 1,
    receiptWritten: false,
  };

  function finishReceipt() {
    if (state.receiptWritten) return;
    state.receiptWritten = true;

    for (const rec of state.pendingDecisions.splice(0)) {
      appendTrace(repoRoot, {
        ...rec,
        decisionIndex: state.nextDecisionIndex++,
        executed: false,
        callOutcome: "not_executed",
        reportedUsage: null,
      });
    }

    const rc = buildTaskReceipt(state, policy);
    appendTrace(repoRoot, {
      ts: new Date().toISOString(),
      event: "task_receipt",
      ...rc,
    });
    if (pi?.events?.emit) pi.events.emit("router:task_receipt", rc);
  }

  pi.on("session_start", async (e, ctx) => {
    state.sessionId = e?.sessionId || state.sessionId;
    state.lastRanModel = modelString(ctx?.model) || state.lastRanModel;
    state.activeModel = state.lastRanModel || state.activeModel;
    appendTrace(repoRoot, {
      ts: new Date().toISOString(),
      event: "plugin_loaded",
      sessionId: state.sessionId,
      engine: state.engine,
      routingEnabled: state.routingEnabled,
      initialModel: state.lastRanModel,
      repoRoot,
      policyVersion: policy.version,
    });
    if (ctx?.ui?.notify) {
      ctx.ui.notify("Router plugin loaded (" + state.engine + ")", "info");
    }
  });

  pi.on("tool_result", async (e) => {
    state.sawToolCall = true;
    const t = e?.input?.path || e?.input?.file_path || "";
    const txt = JSON.stringify(e?.result || "");
    if (t) {
      const pfx = policy.sensitive_path_prefixes || ["payments/", "auth/"];
      if (pfx.some((p) => String(t).includes(p))) state.sensitiveTouch = true;
      state.editedTargets.push(String(t));
      if (state.editedTargets.slice(-4).filter((x) => x === String(t)).length >= 2) {
        state.signals.repeatSameRegionEdits += 1;
      }
    }
    if (e?.isError || /FAIL|Error|AssertionError|failed/i.test(txt)) {
      state.signals.failedCommands += 1;
      if (/pytest|test|spec|jest|vitest|cargo test/i.test(txt)) {
        state.signals.failingTests += 1;
      }
    }
  });

  pi.on("after_provider_response", async (e) => {
    const headers = e?.headers || {};
    state.currentCallResponses.push({
      status: e?.status ?? null,
      retryAfter: headers["retry-after"] ?? null,
      requestId: headers["x-request-id"] ?? null,
    });
    if (state.currentCallResponses.length > 8) state.currentCallResponses.shift();
  });

  pi.on("before_provider_request", async (e, ctx) => {
    state.lastContextChars = JSON.stringify(e?.payload || "").length;
    const ranModel =
      modelString(ctx?.model) || state.lastRanModel || state.pinnedModel;
    const nowSec = Date.now() / 1000;
    const idleSec = state.lastCallTimestampSec
      ? nowSec - state.lastCallTimestampSec
      : null;
    const warm = Boolean(
      state.lastRanModel === ranModel &&
        idleSec !== null &&
        idleSec <= (policy.cache_ttl_seconds || 300)
    );

    state.currentCallResponses = [];
    state.currentCallModel = ranModel;
    // Decisions made during this call apply to the next call, so only
    // decisions that already existed when this call started can be paired
    // with this call's usage.
    state.currentCallDecisionCount = state.pendingDecisions.length;
    const eCtx = {
      turnIndex: state.decisions.length + state.pendingDecisions.length + 1,
      contextChars: state.lastContextChars,
      cacheWarm: warm,
      sensitiveTouch: state.sensitiveTouch,
      lastCallDurationMs: state.lastCallDurationMs,
      signals: { ...state.signals },
    };

    const sug = await decideWithEngine(
      state.engine,
      eCtx,
      policy,
      process.env.GEMINI_API_KEY || ""
    );

    // applyPolicy compares the candidate against the model that actually ran
    // for the call we just finished, so warm-cache decisions use real history.
    state.activeModel = ranModel;
    state.lastCallTimestampSec = nowSec;
    const dec = applyPolicy(sug, state, policy);

    let modelApplied = true;
    if (dec.chosenModel !== ranModel) {
      const model = findModel(ctx, dec.chosenModel);
      if (!model) {
        modelApplied = false;
      } else {
        try {
          if (typeof pi.setModel === "function") {
            modelApplied = (await pi.setModel(model)) !== false;
          } else if (typeof ctx.setModel === "function") {
            modelApplied = (await ctx.setModel(model)) !== false;
          } else {
            modelApplied = false;
          }
        } catch {
          modelApplied = false;
        }
      }
    }

    const effectiveNext = modelApplied ? dec.chosenModel : ranModel;
    state.activeModel = effectiveNext;

    let effortApplied = true;
    if (typeof pi.setThinkingLevel === "function") {
      try {
        pi.setThinkingLevel(dec.chosenEffort);
      } catch {
        effortApplied = false;
      }
    } else {
      effortApplied = false;
    }

    const rec = {
      ts: new Date().toISOString(),
      event: "routing_decision",
      sessionId: state.sessionId,
      requestedEngine: state.engine,
      engine: sug.engine || state.engine,
      routingEnabled: state.routingEnabled,
      appliesTo: "next_call",
      ranModelAtDecision: ranModel,
      engineInputs: eCtx,
      engineOutput: sug,
      policyDecision: dec,
      switchAttempted: dec.chosenModel !== ranModel,
      modelApplied,
      effortApplied,
      effectiveNextModel: effectiveNext,
      piSetModelNote:
        "Pi resolves the request model before before_provider_request; setModel here takes effect on the next LLM call.",
    };
    state.pendingDecisions.push(rec);
    state.lastRanModel = ranModel;
  });

  pi.on("message_end", async (e) => {
    const message = e?.message;
    if (!message || message.role !== "assistant") return;

    if (
      Array.isArray(message.content) &&
      message.content.some((block) => block?.type === "toolCall")
    ) {
      state.sawToolCall = true;
    }

    const ranModel =
      state.currentCallModel ||
      (message.provider && message.model
        ? message.provider + "/" + message.model
        : state.lastRanModel);
    const usage = usageFromMessage(message);
    state.usageTotals.input += usage.input;
    state.usageTotals.output += usage.output;
    state.usageTotals.cacheRead += usage.cacheRead;
    state.usageTotals.cacheWrite += usage.cacheWrite;
    state.usageTotals.costUsd += usage.costUsd || 0;
    state.policyPricedSpendUsd +=
      estimateInputCost(ranModel, usage.input, "base", policy) +
      estimateInputCost(ranModel, usage.cacheRead, "read", policy) +
      estimateInputCost(ranModel, usage.cacheWrite, "write", policy) +
      estimateOutputCost(ranModel, usage.output, policy);
    state.lastCallDurationMs =
      Number.isFinite(message.durationMs) ? message.durationMs : null;
    state.lastAssistant = {
      stopReason: message.stopReason || null,
      errorMessage: message.errorMessage
        ? String(message.errorMessage).slice(0, 1000)
        : null,
      model: ranModel,
    };

    const callOutcome =
      message.stopReason || (message.errorMessage ? "error" : "unknown");
    const base = {
      ts: new Date().toISOString(),
      sessionId: state.sessionId,
      ranModel,
      reportedUsage: usage,
      callOutcome,
      durationMs: message.durationMs ?? null,
      providerResponses: state.currentCallResponses,
      errorMessage: message.errorMessage
        ? String(message.errorMessage).slice(0, 1000)
        : null,
      thinkingLevel: message.thinkingLevel ?? null,
    };

    const rec =
      state.currentCallDecisionCount > 0 ? state.pendingDecisions.shift() : null;
    if (rec) {
      rec.executed = true;
      rec.decisionIndex = state.nextDecisionIndex++;
      rec.reportedAt = base.ts;
      rec.ranModel = ranModel;
      rec.modelAppliedReported =
        rec.policyDecision?.chosenModel === ranModel;
      rec.reportedUsage = usage;
      rec.callOutcome = callOutcome;
      rec.durationMs = base.durationMs;
      rec.providerResponses = base.providerResponses;
      rec.errorMessage = base.errorMessage;
      rec.thinkingLevel = base.thinkingLevel;
      appendTrace(repoRoot, rec);
      state.decisions.push(rec);
      return;
    }

    // First call of a run: the CLI pinned the model before any decision.
    const initial = {
      ...base,
      event: "routing_decision",
      decisionIndex: state.nextDecisionIndex++,
      engine: "initial_pin",
      appliesTo: "current_call",
      engineInputs: null,
      engineOutput: null,
      policyDecision: {
        chosenModel: ranModel,
        chosenEffort: message.thinkingLevel || "medium",
        ruleFired: "initial_pin",
        estPrefixTokens: Math.max(100, Math.round((state.lastContextChars || 4000) / 4)),
        stayCostEst: 0,
        switchCostEst: 0,
        chosenInputCostEst: 0,
      },
      executed: true,
    };
    appendTrace(repoRoot, initial);
    state.decisions.push(initial);
  });

  pi.on("agent_settled", async () => {
    finishReceipt();
  });

  pi.on("session_shutdown", async (_e, ctx) => {
    finishReceipt();
    if (ctx?.ui?.notify) {
      const rc = buildTaskReceipt(state, policy);
      ctx.ui.notify(
        "Receipt: policy-priced=$" +
          rc.policyPricedSpendUsd +
          ", stay_pinned_to_A_est=$" +
          rc.stayPinnedToAEstimatedUsd +
          " (estimate)",
        "info"
      );
    }
  });

  pi.registerCommand("route", {
    description:
      "Inspect or control routing: /route [heuristic|gemini-router|on|off|pin <model>]",
    handler: async (args, ctx) => {
      const a = String(args || "").trim();
      if (a === "heuristic" || a === "gemini-router") state.engine = a;
      else if (a === "on") state.routingEnabled = true;
      else if (a === "off") {
        state.routingEnabled = false;
        state.activeModel = state.pinnedModel || policy.pinned_model_a;
      } else if (a.startsWith("pin ")) {
        const m = a.slice(4).trim();
        if (m) {
          state.routingEnabled = false;
          state.pinnedModel = m;
          state.activeModel = m;
        }
      }
      const last = state.decisions[state.decisions.length - 1];
      const msg =
        "engine=" +
        state.engine +
        " | enabled=" +
        state.routingEnabled +
        " | activeModel=" +
        state.activeModel +
        " | last=" +
        (last
          ? last.ranModel + " (" + last.policyDecision.ruleFired + ")"
          : "none");
      if (ctx?.ui?.notify) ctx.ui.notify(msg, "info");
      return msg;
    },
  });

  pi.registerCommand("route-off", {
    description: "Turn routing off and pin to configured model A",
    handler: async (_a, ctx) => {
      state.routingEnabled = false;
      state.activeModel = state.pinnedModel || policy.pinned_model_a;
      const msg = "Routing OFF; pinned to " + state.activeModel;
      if (ctx?.ui?.notify) ctx.ui.notify(msg, "info");
      return msg;
    },
  });

  pi.registerTool({
    name: "delegate_subtask",
    description: "Delegate a scoped sub-task to a fresh context with a written spec.",
    parameters: {
      type: "object",
      properties: {
        objective: { type: "string" },
        files_or_scope: { type: "string" },
        constraints: { type: "string" },
        expected_output: { type: "string" },
      },
      required: ["objective", "expected_output"],
    },
    execute: async (_id, params) => {
      const spec = {
        objective: params.objective,
        files_or_scope: params.files_or_scope || "workspace",
        constraints:
          params.constraints || "Scoped fresh context; do not inherit full session history.",
        expected_output: params.expected_output,
        model: policy.subtask_model || policy.fast_model || policy.pinned_model_a,
        max_turns: policy.max_subtask_turns || 6,
        fresh_context: true,
      };
      state.subtasks.push(spec);
      appendTrace(repoRoot, {
        ts: new Date().toISOString(),
        event: "subtask_spec_created",
        sessionId: state.sessionId,
        spec,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ status: "spec_recorded", fresh_context: true, spec }, null, 2),
          },
        ],
      };
    },
  });
}
