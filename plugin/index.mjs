import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decideWithEngine } from "./engines.mjs";
import { appendTrace, applyPolicy, buildTaskReceipt, loadPolicy } from "./router-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidateRoots = [
  process.env.ROUTER_REPO_ROOT,
  path.resolve(__dirname, ".."),
  "/root/ha",
].filter(Boolean);
const repoRoot =
  candidateRoots.find((r) => fs.existsSync(path.join(r, "policy", "policy.json"))) ||
  path.resolve(__dirname, "..");

export default function routerExtension(pi) {
  const policy = loadPolicy(repoRoot);
  const state = {
    sessionId: "pi-" + Date.now(),
    engine: policy.default_engine || "heuristic",
    routingEnabled: policy.routing_enabled !== false,
    pinnedModel: policy.pinned_model_a,
    activeModel: policy.pinned_model_a,
    lastModel: null,
    lastContextChars: 0,
    lastCallTimestampSec: null,
    sensitiveTouch: false,
    signals: {
      failedCommands: 0,
      failingTests: 0,
      repeatSameRegionEdits: 0,
      noProgressTurns: 0,
    },
    editedTargets: [],
    decisions: [],
    subtasks: [],
  };

  pi.on("session_start", async (e, ctx) => {
    state.sessionId = e?.sessionId || state.sessionId;
    appendTrace(repoRoot, {
      ts: new Date().toISOString(),
      event: "plugin_loaded",
      sessionId: state.sessionId,
      engine: state.engine,
      routingEnabled: state.routingEnabled,
    });
    if (ctx?.ui?.notify) {
      ctx.ui.notify("Router plugin loaded (" + state.engine + ")", "info");
    }
  });

  pi.on("tool_result", async (e) => {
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

  pi.on("before_provider_request", async (e, ctx) => {
    state.lastContextChars = JSON.stringify(e?.payload || "").length;
    const warm = Boolean(
      state.lastModel === state.activeModel &&
        state.lastCallTimestampSec &&
        Date.now() / 1000 - state.lastCallTimestampSec <= (policy.cache_ttl_seconds || 300)
    );
    const eCtx = {
      turnIndex: state.decisions.length + 1,
      contextChars: state.lastContextChars,
      cacheWarm: warm,
      sensitiveTouch: state.sensitiveTouch,
      signals: { ...state.signals },
    };
    const sug = await decideWithEngine(
      state.engine,
      eCtx,
      policy,
      process.env.GEMINI_API_KEY || ""
    );
    const dec = applyPolicy(sug, state, policy);
    state.lastModel = state.activeModel;
    state.lastCallTimestampSec = Date.now() / 1000;
    state.activeModel = dec.chosenModel;

    if (ctx?.setModel && dec.chosenModel) {
      const [pr, ...rest] = String(dec.chosenModel).split("/");
      await ctx.setModel(
        rest.length ? pr : "google",
        rest.length ? rest.join("/") : dec.chosenModel
      );
    }

    const rec = {
      ts: new Date().toISOString(),
      event: "routing_decision",
      sessionId: state.sessionId,
      engine: state.engine,
      routingEnabled: state.routingEnabled,
      engineInputs: eCtx,
      engineOutput: sug,
      policyDecision: dec,
    };
    state.decisions.push(rec);
    appendTrace(repoRoot, rec);
  });

  pi.on("session_shutdown", async (_e, ctx) => {
    const rc = buildTaskReceipt(state, policy);
    appendTrace(repoRoot, {
      ts: new Date().toISOString(),
      event: "task_receipt",
      ...rc,
    });
    if (ctx?.ui?.notify) {
      ctx.ui.notify(
        "Receipt: est=$" +
          rc.estimatedSpendUsd +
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
          ? last.policyDecision.chosenModel + " (" + last.policyDecision.ruleFired + ")"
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