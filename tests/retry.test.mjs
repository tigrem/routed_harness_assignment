import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import {
  CircuitBreaker,
  classifyError,
  parseRetryAfter,
  retryWithBackoff,
} from "../plugin/retry.mjs";
import { decideWithEngine, runHeuristicEngine } from "../plugin/engines.mjs";

const policy = JSON.parse(
  fs.readFileSync(new URL("../policy/policy.json", import.meta.url), "utf8")
);

function httpError(status, { body = "", headers = {} } = {}) {
  const error = new Error("HTTP " + status);
  error.status = status;
  error.body = body;
  error.headers = headers;
  return error;
}

function mockResponse(status, payload, headers = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[String(name).toLowerCase()] ?? null;
      },
    },
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

test("retries transient 503 twice and then succeeds", async () => {
  let calls = 0;
  const sleeps = [];
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      if (calls < 3) throw httpError(503, { body: "high demand" });
      return "ok";
    },
    {
      maxAttempts: 4,
      baseDelayMs: 10,
      maxSingleDelayMs: 500,
      totalBudgetMs: 10000,
      jitter: false,
      sleep: async (ms) => sleeps.push(ms),
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.value, "ok");
  assert.equal(result.attempts, 3);
  assert.deepEqual(sleeps, [10, 20]);
});

test("honours a short Retry-After on 429", async () => {
  let calls = 0;
  const sleeps = [];
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      if (calls === 1) {
        throw httpError(429, {
          body: "rate limited",
          headers: { "retry-after": "1" },
        });
      }
      return "ok";
    },
    {
      maxAttempts: 3,
      baseDelayMs: 10,
      maxSingleDelayMs: 100,
      maxRetryAfterMs: 5000,
      totalBudgetMs: 10000,
      jitter: false,
      sleep: async (ms) => sleeps.push(ms),
    }
  );

  assert.equal(result.ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [1000]);
});

test("does not retry a daily quota 429", async () => {
  let calls = 0;
  const body = JSON.stringify({
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      message:
        "You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, per day. Please retry in 17h24m18s.",
    },
  });
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      throw httpError(429, { body });
    },
    {
      maxAttempts: 3,
      baseDelayMs: 10,
      maxSingleDelayMs: 100,
      maxRetryAfterMs: 60000,
      totalBudgetMs: 10000,
      jitter: false,
      sleep: async () => {
        throw new Error("must not sleep on quota exhaustion");
      },
    }
  );

  assert.equal(result.ok, false);
  assert.equal(calls, 1);
  assert.equal(result.classification.quotaExhausted, true);
  assert.equal(result.classification.reason, "quota_exhausted");
});

test("does not retry authentication failures", async () => {
  let calls = 0;
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      throw httpError(401, { body: "invalid key" });
    },
    { maxAttempts: 3, jitter: false, sleep: async () => {} }
  );

  assert.equal(result.ok, false);
  assert.equal(calls, 1);
  assert.equal(result.classification.reason, "non_retryable_status");
});

test("retries timeouts and reports attempts exhausted", async () => {
  let calls = 0;
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      throw Object.assign(new Error("timed out"), {
        name: "TimeoutError",
        timeout: true,
      });
    },
    {
      maxAttempts: 3,
      baseDelayMs: 10,
      maxSingleDelayMs: 10,
      totalBudgetMs: 10000,
      jitter: false,
      sleep: async () => {},
    }
  );

  assert.equal(result.ok, false);
  assert.equal(calls, 3);
  assert.equal(result.classification.reason, "attempts_exhausted");
});

test("opens a circuit after repeated failures", async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 60000 });
  const run = () =>
    retryWithBackoff(
      async () => {
        throw httpError(503, { body: "unavailable" });
      },
      { maxAttempts: 1, breaker, jitter: false, sleep: async () => {} }
    );

  await run();
  await run();
  assert.equal(breaker.canAttempt(), false);

  const blocked = await run();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.classification.reason, "circuit_open");
  assert.equal(blocked.attempts, 0);
});

test("stops cleanly when aborted during retry sleep", async () => {
  const controller = new AbortController();
  const result = await retryWithBackoff(
    async () => {
      throw httpError(503, { body: "unavailable" });
    },
    {
      maxAttempts: 3,
      jitter: false,
      sleep: async () => {
        controller.abort();
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      },
    },
    controller.signal
  );

  assert.equal(result.ok, false);
  assert.equal(result.classification.reason, "aborted");
});

test("parses Retry-After seconds and HTTP dates", () => {
  assert.equal(parseRetryAfter("2"), 2000);
  const future = new Date(Date.now() + 5000).toUTCString();
  const parsed = parseRetryAfter(future);
  assert.ok(parsed >= 3000 && parsed <= 6000);
  assert.equal(parseRetryAfter("not-a-date"), null);
});

test("classifies nested JSON error strings and retryDelay", () => {
  const nested = JSON.stringify({
    error: {
      message: JSON.stringify({
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message:
            "Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, per day",
          details: [{ retryDelay: "68693s" }],
        },
      }),
    },
  });
  const classification = classifyError(
    Object.assign(new Error(nested), { body: nested }),
    { maxRetryAfterMs: 60000 }
  );
  assert.equal(classification.status, 429);
  assert.equal(classification.quotaExhausted, true);
  assert.equal(classification.retryable, false);
  assert.equal(classification.retryAfterMs, 68693000);
});

test("gemini-router validates a hosted suggestion", async () => {
  let calls = 0;
  const result = await decideWithEngine(
    "gemini-router",
    {
      turnIndex: 1,
      contextChars: 4000,
      cacheWarm: false,
      sensitiveTouch: false,
      signals: { failedCommands: 0, failingTests: 0, repeatSameRegionEdits: 0 },
    },
    policy,
    "test-key",
    {
      breaker: new CircuitBreaker(),
      fetchImpl: async () => {
        calls += 1;
        return mockResponse(200, {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      model: "gemini-3.1-flash-lite",
                      effort: "low",
                      confidence: 0.81,
                      reason: "cold early turn",
                    }),
                  },
                ],
              },
            },
          ],
        });
      },
    }
  );

  assert.equal(calls, 1);
  assert.equal(result.engine, "gemini-router");
  assert.equal(result.suggestedModel, policy.fast_model);
  assert.equal(result.suggestedEffort, "low");
  assert.equal(result.attempts, 1);
});

test("gemini-router falls back to heuristic on exhausted quota", async () => {
  let calls = 0;
  const result = await decideWithEngine(
    "gemini-router",
    {
      turnIndex: 3,
      contextChars: 8000,
      cacheWarm: true,
      sensitiveTouch: false,
      signals: { failedCommands: 1, failingTests: 0, repeatSameRegionEdits: 0 },
    },
    policy,
    "test-key",
    {
      breaker: new CircuitBreaker(),
      fetchImpl: async () => {
        calls += 1;
        return mockResponse(429, {
          error: {
            code: 429,
            status: "RESOURCE_EXHAUSTED",
            message:
              "Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, per day",
          },
        });
      },
    }
  );

  assert.equal(calls, 1);
  assert.equal(result.engine, "heuristic");
  assert.equal(result.fallbackReason, "quota_exhausted");
  assert.equal(result.quotaExhausted, true);
  assert.equal(result.providerStatus, 429);
});

test("gemini-router rejects a model outside the policy allowlist", async () => {
  const result = await decideWithEngine(
    "gemini-router",
    {
      turnIndex: 2,
      contextChars: 8000,
      cacheWarm: false,
      sensitiveTouch: false,
      signals: {},
    },
    policy,
    "test-key",
    {
      breaker: new CircuitBreaker(),
      fetchImpl: async () =>
        mockResponse(200, {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      model: "gemini-4-neon",
                      effort: "high",
                      confidence: 0.99,
                    }),
                  },
                ],
              },
            },
          ],
        }),
    }
  );

  assert.equal(result.engine, "heuristic");
  assert.equal(result.fallbackReason, "invalid_or_disallowed_suggestion");
});

test("gemini-router without a key uses the deterministic engine", async () => {
  const result = await decideWithEngine(
    "gemini-router",
    {
      turnIndex: 1,
      contextChars: 4000,
      cacheWarm: false,
      sensitiveTouch: false,
      signals: {},
    },
    policy,
    ""
  );
  assert.equal(result.engine, "heuristic");
  assert.equal(result.fallbackReason, "no_api_key");
});

test("engine swap does not change the heuristic answer", () => {
  const ctx = {
    turnIndex: 1,
    contextChars: 4000,
    cacheWarm: false,
    sensitiveTouch: false,
    signals: { failedCommands: 0, failingTests: 0, repeatSameRegionEdits: 0 },
  };
  assert.deepEqual(runHeuristicEngine(ctx, policy), runHeuristicEngine(ctx, policy));
  assert.equal(runHeuristicEngine(ctx, policy).engine, "heuristic");
});
