/**
 * Bounded wait and permit pool — never wait without a deadline.
 *
 * Two failure modes from production readers shape this helper:
 *
 *   - a request that waits for a shared permit without a bound, so the
 *     caller hangs instead of being told to retry later;
 *   - work that was abandoned by its caller still holding the permit until
 *     a long timeout, instead of being cleaned up and released promptly.
 *
 * The rules this module makes explicit:
 *
 *   1. A permit wait needs a positive, finite `timeoutMs`. An unbounded
 *      wait is rejected before any waiting starts.
 *   2. Validate the request first; take the permit only after the check
 *      passes (`acquirePermitAfterCheck`). A rejected request consumes no
 *      permit.
 *   3. A saturated pool answers TIMEOUT after the bound instead of hanging.
 *   4. When work fails or is abandoned, run its cleanup while the permit is
 *      still held, await the cleanup, and release the permit only after the
 *      cleanup finishes (`runWithHeldPermit`).
 *
 * Offline and side-effect free apart from the timers the caller asks for.
 */

export const BOUNDED_WAIT_REASON = Object.freeze({
  ACQUIRED: "ACQUIRED",
  TIMEOUT: "TIMEOUT",
  CLOSED: "CLOSED",
  ABORTED: "ABORTED",
  PRECHECK_FAILED: "PRECHECK_FAILED",
  PRECHECK_THREW: "PRECHECK_THREW",
});

/**
 * Reject a missing, non-positive or non-finite timeout. There is no
 * unbounded default: the caller states the bound.
 */
export function assertBoundedTimeoutMs(timeoutMs) {
  if (
    typeof timeoutMs !== "number" ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    throw new RangeError("timeoutMs must be a positive finite number");
  }
  return timeoutMs;
}

function nowMs() {
  return Date.now();
}

/**
 * A counting permit pool whose waiters always carry a deadline.
 *
 * @param {number} maxConcurrent
 */
export function createPermitPool(maxConcurrent) {
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new RangeError("maxConcurrent must be a positive integer");
  }
  let inFlight = 0;
  let closed = false;
  /** @type {Array<any>} */
  const waiters = [];

  function makePermit() {
    let released = false;
    return Object.freeze({
      get released() {
        return released;
      },
      release() {
        if (released) return false;
        released = true;
        if (waiters.length > 0) {
          const next = waiters.shift();
          next.grant();
        } else {
          inFlight -= 1;
        }
        return true;
      },
    });
  }

  function acquire(options = {}) {
    const timeoutMs = assertBoundedTimeoutMs(options?.timeoutMs);
    const signal = options?.signal;
    if (closed) {
      return Promise.resolve({
        ok: false,
        reason: BOUNDED_WAIT_REASON.CLOSED,
        waitedMs: 0,
      });
    }
    if (signal?.aborted) {
      return Promise.resolve({
        ok: false,
        reason: BOUNDED_WAIT_REASON.ABORTED,
        waitedMs: 0,
      });
    }
    if (waiters.length === 0 && inFlight < maxConcurrent) {
      inFlight += 1;
      return Promise.resolve({
        ok: true,
        reason: BOUNDED_WAIT_REASON.ACQUIRED,
        permit: makePermit(),
        waitedMs: 0,
      });
    }
    return new Promise((resolve) => {
      const started = nowMs();
      const waiter = {
        settled: false,
        timer: null,
        onAbort: null,
        started,
        finish: null,
      };
      const cleanup = () => {
        if (waiter.timer !== null) clearTimeout(waiter.timer);
        if (signal && waiter.onAbort) {
          signal.removeEventListener("abort", waiter.onAbort);
        }
      };
      const finish = (result) => {
        if (waiter.settled) return;
        waiter.settled = true;
        cleanup();
        resolve(result);
      };
      waiter.finish = finish;
      waiter.grant = () => {
        finish({
          ok: true,
          reason: BOUNDED_WAIT_REASON.ACQUIRED,
          permit: makePermit(),
          waitedMs: Math.max(0, nowMs() - started),
        });
      };
      waiter.timer = setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        finish({
          ok: false,
          reason: BOUNDED_WAIT_REASON.TIMEOUT,
          waitedMs: Math.max(0, nowMs() - started),
        });
      }, timeoutMs);
      if (signal) {
        waiter.onAbort = () => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          finish({
            ok: false,
            reason: BOUNDED_WAIT_REASON.ABORTED,
            waitedMs: Math.max(0, nowMs() - started),
          });
        };
        signal.addEventListener("abort", waiter.onAbort, { once: true });
      }
      waiters.push(waiter);
    });
  }

  function close() {
    closed = true;
    while (waiters.length > 0) {
      const waiter = waiters.shift();
      waiter.finish({
        ok: false,
        reason: BOUNDED_WAIT_REASON.CLOSED,
        waitedMs: Math.max(0, nowMs() - waiter.started),
      });
    }
  }

  function stats() {
    return {
      maxConcurrent,
      inFlight,
      free: maxConcurrent - inFlight,
      waiting: waiters.length,
      closed,
    };
  }

  return Object.freeze({ acquire, close, stats });
}

/**
 * Validate the request first, then wait for a permit with a bound.
 * A rejected check consumes no permit and returns PRECHECK_FAILED /
 * PRECHECK_THREW instead of waiting.
 */
export async function acquirePermitAfterCheck(pool, check, options = {}) {
  if (!pool || typeof pool.acquire !== "function") {
    throw new TypeError("permit pool is required");
  }
  if (typeof check !== "function") {
    throw new TypeError("check must be a function");
  }
  let checked;
  try {
    checked = await check();
  } catch (error) {
    return {
      ok: false,
      stage: "precheck",
      reason: BOUNDED_WAIT_REASON.PRECHECK_THREW,
      error,
      checked: null,
    };
  }
  if (!checked || checked.ok !== true) {
    return {
      ok: false,
      stage: "precheck",
      reason: checked?.reason ?? BOUNDED_WAIT_REASON.PRECHECK_FAILED,
      checked: checked ?? null,
    };
  }
  const got = await pool.acquire(options);
  if (!got.ok) {
    return {
      ok: false,
      stage: "acquire",
      reason: got.reason,
      waitedMs: got.waitedMs,
      checked,
    };
  }
  return {
    ok: true,
    stage: "acquired",
    permit: got.permit,
    waitedMs: got.waitedMs,
    checked,
  };
}

/**
 * Run work while holding a permit. If work throws or is abandoned, an
 * optional cleanup is awaited BEFORE the permit is released, so the
 * resource stays held until cleanup finishes (for example until a cancel
 * acknowledgement comes back).
 *
 * Returns a result object; it never throws for work or cleanup failures.
 */
export async function runWithHeldPermit(pool, options, work, cleanup) {
  if (!pool || typeof pool.acquire !== "function") {
    throw new TypeError("permit pool is required");
  }
  if (typeof work !== "function") {
    throw new TypeError("work must be a function");
  }
  const got = await pool.acquire(options);
  if (!got.ok) {
    return {
      ok: false,
      stage: "acquire",
      reason: got.reason,
      waitedMs: got.waitedMs,
    };
  }
  let value;
  let workError = null;
  let cleanupError = null;
  try {
    value = await work(got.permit);
  } catch (error) {
    workError = error;
  }
  if (typeof cleanup === "function") {
    try {
      await cleanup({ permit: got.permit, error: workError, value });
    } catch (error) {
      cleanupError = error;
    }
  }
  got.permit.release();
  if (workError) {
    return {
      ok: false,
      stage: "work",
      error: workError,
      cleanupError,
      waitedMs: got.waitedMs,
    };
  }
  if (cleanupError) {
    return {
      ok: false,
      stage: "cleanup",
      error: cleanupError,
      waitedMs: got.waitedMs,
    };
  }
  return { ok: true, value, waitedMs: got.waitedMs };
}
