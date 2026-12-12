// Bounded, quota-aware retry helpers for router-owned HTTP calls.
//
// This module is intentionally independent of Pi and of the routing policy so
// the same helper can be used by both engines and by tests. It never retries a
// daily/monthly quota error: those cannot be fixed by waiting a few seconds and
// retrying would only consume more of a scarce quota.

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

const HARD_QUOTA_PATTERN =
  /per\s+day|per\s+month|daily|monthly|requests?\s+per\s+day|insufficient_quota|exceeded\s+your\s+current\s+quota|billing/i;

const NETWORK_CODES = new Set([
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "EAI_AGAIN",
  "ENETUNREACH",
  "ENOTFOUND",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
]);

export const INLINE_RETRY = Object.freeze({
  maxAttempts: 2,
  baseDelayMs: 300,
  maxSingleDelayMs: 750,
  maxRetryAfterMs: 1200,
  totalBudgetMs: 2500,
  jitter: true,
});

export const BACKGROUND_RETRY = Object.freeze({
  maxAttempts: 3,
  baseDelayMs: 500,
  maxSingleDelayMs: 5000,
  maxRetryAfterMs: 30000,
  totalBudgetMs: 30000,
  jitter: true,
});

function asHeaders(headers) {
  if (!headers) return {};
  if (typeof headers.get === "function") {
    const out = {};
    for (const name of ["retry-after", "x-ratelimit-reset", "x-request-id"]) {
      const value = headers.get(name);
      if (value != null) out[name] = value;
    }
    // Some fetch mocks expose entries but not get().
    if (typeof headers.entries === "function" && Object.keys(out).length === 0) {
      for (const [k, v] of headers.entries()) out[String(k).toLowerCase()] = v;
    }
    return out;
  }
  const out = {};
  for (const [k, v] of Object.entries(headers)) out[String(k).toLowerCase()] = v;
  return out;
}

export function parseRetryAfter(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;

  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const seconds = Number(text);
    return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 1000)) : null;
  }

  const date = Date.parse(text);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function parseDuration(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.round(value * 1000));
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  if (/^\d+(?:\.\d+)?s$/i.test(text)) {
    return Math.round(Number(text.slice(0, -1)) * 1000);
  }

  const match = text.match(
    /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/i
  );
  if (!match) return null;
  const [, h, m, s] = match;
  if (!h && !m && !s) return null;
  const ms =
    (Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(s || 0)) * 1000;
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : null;
}

function collectText(value, depth = 0, seen = new Set()) {
  if (depth > 4 || value == null) return "";
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return "";
    if (seen.has(text)) return "";
    seen.add(text);
    if (/^[{[]/.test(text)) {
      try {
        return text + " " + collectText(JSON.parse(text), depth + 1, seen);
      } catch {
        return text;
      }
    }
    return text;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => collectText(item, depth + 1, seen)).join(" ");
  }
  if (typeof value === "object") {
    const keys = ["body", "message", "error", "details", "response", "cause", "data"];
    const parts = [];
    for (const key of keys) {
      if (key in value) parts.push(collectText(value[key], depth + 1, seen));
    }
    for (const [key, item] of Object.entries(value)) {
      if (keys.includes(key)) continue;
      if (typeof item === "string" || typeof item === "object") {
        parts.push(collectText(item, depth + 1, seen));
      }
    }
    return parts.filter(Boolean).join(" ");
  }
  return "";
}

function bodyRetryDelayMs(bodyText) {
  if (!bodyText) return null;

  const retryInfo = bodyText.match(
    /"retryDelay"\s*:\s*"([^"]+)"|retryDelay["'\s:=]+([0-9hms.]+)/i
  );
  if (retryInfo) {
    const parsed = parseDuration(retryInfo[1] || retryInfo[2]);
    if (parsed != null) return parsed;
  }

  const retryIn = bodyText.match(/Please retry in\s+([0-9hms.]+)/i);
  if (retryIn) {
    const parsed = parseDuration(retryIn[1]);
    if (parsed != null) return parsed;
  }
  return null;
}

function statusFromError(error, text) {
  const direct =
    error?.status ?? error?.statusCode ?? error?.response?.status ?? error?.cause?.status;
  if (Number.isFinite(Number(direct))) return Number(direct);

  const codeMatch = text.match(/"code"\s*:\s*(\d{3})/);
  if (codeMatch) return Number(codeMatch[1]);

  const httpMatch = text.match(/\bHTTP\s+(\d{3})\b/i);
  if (httpMatch) return Number(httpMatch[1]);

  return null;
}

export function classifyError(error, options = {}) {
  const maxRetryAfterMs = options.maxRetryAfterMs ?? 60000;
  const text = collectText(error).slice(0, 20000);
  const status = statusFromError(error, text);
  const headers = asHeaders(error?.headers ?? error?.response?.headers);
  const retryAfterMs =
    parseRetryAfter(headers["retry-after"]) ?? bodyRetryDelayMs(text);
  const quotaText =
    HARD_QUOTA_PATTERN.test(text) || /RESOURCE_EXHAUSTED/i.test(text);

  const name = String(error?.name || "");
  const code = String(error?.code || error?.cause?.code || "");
  const networkLike =
    name === "TypeError" ||
    name === "FetchError" ||
    name === "TimeoutError" ||
    Boolean(error?.timeout) ||
    NETWORK_CODES.has(code) ||
    /network|fetch failed|socket hang up|timed out|timeout/i.test(text);
  const aborted = name === "AbortError" || code === "ABORT_ERR";

  if (aborted) {
    return {
      status,
      retryable: false,
      quotaExhausted: false,
      retryAfterMs,
      reason: "aborted",
      networkLike: false,
    };
  }

  if (networkLike && status == null) {
    return {
      status: null,
      retryable: true,
      quotaExhausted: false,
      retryAfterMs,
      reason: "network_error",
      networkLike: true,
    };
  }

  if (status == null) {
    return {
      status: null,
      retryable: false,
      quotaExhausted: quotaText,
      retryAfterMs,
      reason: quotaText ? "quota_exhausted" : "unknown_error",
      networkLike: false,
    };
  }

  if (status === 429) {
    const hardQuota = quotaText || (retryAfterMs != null && retryAfterMs > maxRetryAfterMs);
    if (hardQuota) {
      return {
        status,
        retryable: false,
        quotaExhausted: true,
        retryAfterMs,
        reason: "quota_exhausted",
        networkLike: false,
      };
    }
  }

  if (status === 429 && retryAfterMs != null && retryAfterMs > maxRetryAfterMs) {
    return {
      status,
      retryable: false,
      quotaExhausted: false,
      retryAfterMs,
      reason: "server_retry_after_too_long",
      networkLike: false,
    };
  }

  if (!RETRYABLE_STATUS.has(status)) {
    return {
      status,
      retryable: false,
      quotaExhausted: quotaText,
      retryAfterMs,
      reason: quotaText ? "quota_exhausted" : "non_retryable_status",
      networkLike: false,
    };
  }

  return {
    status,
    retryable: true,
    quotaExhausted: false,
    retryAfterMs,
    reason: "retryable_status",
    networkLike: false,
  };
}

export function sleep(ms, signal) {
  const delay = Math.max(0, Math.round(Number(ms) || 0));
  if (signal?.aborted) {
    return Promise.reject(
      Object.assign(new Error("aborted during retry sleep"), { name: "AbortError" })
    );
  }
  return new Promise((resolve, reject) => {
    if (delay === 0) return resolve();
    const timer = setTimeout(resolve, delay);
    if (signal?.addEventListener) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(
            Object.assign(new Error("aborted during retry sleep"), {
              name: "AbortError",
            })
          );
        },
        { once: true }
      );
    }
  });
}

export class CircuitBreaker {
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 600000;
    this.now = options.now ?? (() => Date.now());
    this.failures = 0;
    this.state = "closed";
    this.openedAt = null;
    this.lastReason = null;
  }

  #refresh() {
    if (this.state === "open" && this.now() - this.openedAt >= this.cooldownMs) {
      this.state = "half-open";
    }
  }

  canAttempt() {
    this.#refresh();
    return this.state !== "open";
  }

  recordSuccess() {
    this.failures = 0;
    this.state = "closed";
    this.openedAt = null;
    this.lastReason = null;
  }

  recordFailure(reason) {
    this.failures += 1;
    this.lastReason = reason || this.lastReason;
    if (this.state === "half-open" || this.failures >= this.failureThreshold) {
      this.state = "open";
      this.openedAt = this.now();
    }
  }

  snapshot() {
    this.#refresh();
    return {
      state: this.state,
      failures: this.failures,
      openedAt: this.openedAt,
      cooldownMs: this.cooldownMs,
      lastReason: this.lastReason,
    };
  }
}

/**
 * Run an async operation with bounded retries.
 *
 * Returns { ok, value } on success or { ok: false, error, classification,
 * attempts, elapsedMs } on failure. It never throws for provider failures.
 */
export async function retryWithBackoff(operation, options = {}, signal) {
  const opts = {
    ...INLINE_RETRY,
    ...options,
  };
  const now = opts.now ?? (() => Date.now());
  const wait = opts.sleep ?? sleep;
  const startedAt = now();
  const breaker = opts.breaker ?? null;
  let attempt = 0;
  let lastClassification = null;
  let lastError = null;

  const fail = (classification, error) => ({
    ok: false,
    error,
    classification,
    attempts: attempt,
    elapsedMs: Math.max(0, now() - startedAt),
    breaker: breaker?.snapshot?.() ?? null,
  });

  if (signal?.aborted) {
    return fail(
      {
        status: null,
        retryable: false,
        quotaExhausted: false,
        retryAfterMs: null,
        reason: "aborted",
      },
      Object.assign(new Error("aborted before retry"), { name: "AbortError" })
    );
  }

  if (breaker && !breaker.canAttempt()) {
    return fail(
      {
        status: null,
        retryable: false,
        quotaExhausted: false,
        retryAfterMs: null,
        reason: "circuit_open",
      },
      new Error("router circuit breaker is open")
    );
  }

  for (;;) {
    attempt += 1;
    try {
      const value = await operation({ attempt, signal });
      breaker?.recordSuccess?.();
      return {
        ok: true,
        value,
        attempts: attempt,
        elapsedMs: Math.max(0, now() - startedAt),
        breaker: breaker?.snapshot?.() ?? null,
      };
    } catch (error) {
      lastError = error;
      lastClassification = classifyError(error, opts);
      breaker?.recordFailure?.(lastClassification.reason);

      const elapsed = Math.max(0, now() - startedAt);
      if (!lastClassification.retryable) {
        return fail(lastClassification, error);
      }
      if (attempt >= opts.maxAttempts) {
        return fail({ ...lastClassification, reason: "attempts_exhausted" }, error);
      }
      if (elapsed >= opts.totalBudgetMs) {
        return fail({ ...lastClassification, reason: "budget_exhausted" }, error);
      }

      const serverDelay = lastClassification.retryAfterMs;
      if (serverDelay != null) {
        if (serverDelay > opts.maxRetryAfterMs) {
          return fail(
            { ...lastClassification, retryable: false, reason: "server_retry_after_too_long" },
            error
          );
        }
      }

      const exponential = Math.min(
        opts.maxSingleDelayMs,
        opts.baseDelayMs * 2 ** (attempt - 1)
      );
      const jittered = opts.jitter ? Math.random() * exponential : exponential;
      const delay = Math.max(
        0,
        Math.round(serverDelay != null ? serverDelay : jittered)
      );

      if (elapsed + delay > opts.totalBudgetMs) {
        return fail({ ...lastClassification, reason: "budget_exhausted" }, error);
      }

      try {
        opts.onRetry?.({
          attempt,
          delayMs: delay,
          classification: lastClassification,
          error,
        });
        await wait(delay, signal);
      } catch (sleepError) {
        return fail(
          {
            ...lastClassification,
            retryable: false,
            reason: signal?.aborted ? "aborted" : "sleep_failed",
          },
          sleepError
        );
      }
    }
  }
}

export function isQuotaExhausted(error, options = {}) {
  return classifyError(error, options).quotaExhausted;
}
