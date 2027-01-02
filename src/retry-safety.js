/**
 * Retry safety — an indeterminate outcome is not a retry reason.
 *
 * Source issues: hyperswitch #15878 (a GSM retry rule plus automatic retry on
 * timeout/500 produced a double charge; the failure carried no
 * connector_transaction_id), blnkfinance/blnk #569 (a concurrent-reference
 * race returned 500 instead of a 409 / idempotent lookup), stripe/ai #402 (no
 * idempotency guard above the tool layer), Formance #2542 and Rafiki #4041.
 *
 * Fixed rules:
 *
 *   1. A timeout, a 5xx or a rate-race is INDETERMINATE — never FAILED. The
 *      outcome comes from what the transport proved, not from the absence of
 *      a response.
 *   2. A re-execution needs the SAME idempotency key. A different or missing
 *      key is not a retry; it is a new charge and is denied.
 *   3. HOLD_RECONCILE never routes to the next account or the next PSP.
 *   4. A duplicate reference is not a 500: the loser gets REUSE_RESULT with
 *      409 IDEMPOTENCY_CONFLICT and looks up the existing result.
 *   5. Only an explicit decline with nothing possibly charged permits a retry
 *      (under the same idempotency key).
 *
 * Offline, pure and dependency-free: no network, no clock, no ledger.
 */

export const RETRY_SAFETY_SCHEMA = "softledger-verify.retry-safety.v1";

export const RETRY_DECISION = Object.freeze({
  ALLOW_RETRY: "ALLOW_RETRY",
  HOLD_RECONCILE: "HOLD_RECONCILE",
  REUSE_RESULT: "REUSE_RESULT",
  DENY: "DENY",
});

export const TRANSPORT_OUTCOME = Object.freeze({
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  INDETERMINATE: "INDETERMINATE",
});

export const RETRY_REASON = Object.freeze({
  EXPLICIT_DECLINE_RETRYABLE: "EXPLICIT_DECLINE_RETRYABLE",
  PRIOR_RESULT_REUSED: "PRIOR_RESULT_REUSED",
  DUPLICATE_REFERENCE_REUSE: "DUPLICATE_REFERENCE_REUSE",
  TRANSPORT_INDETERMINATE_HOLD: "TRANSPORT_INDETERMINATE_HOLD",
  POSSIBLY_CHARGED_HOLD: "POSSIBLY_CHARGED_HOLD",
  REROUTE_AFTER_HOLD_DENIED: "REROUTE_AFTER_HOLD_DENIED",
  IDEMPOTENCY_KEY_MISSING: "IDEMPOTENCY_KEY_MISSING",
  IDEMPOTENCY_KEY_MISMATCH: "IDEMPOTENCY_KEY_MISMATCH",
  INVALID_TRANSPORT_OUTCOME: "INVALID_TRANSPORT_OUTCOME",
  INVALID_INPUT: "INVALID_INPUT",
});

const OUTCOMES = new Set(Object.values(TRANSPORT_OUTCOME));

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function result(decision, reason, extra = {}) {
  return {
    schema: RETRY_SAFETY_SCHEMA,
    decision,
    reason,
    retryPermitted: decision === RETRY_DECISION.ALLOW_RETRY,
    mustReuseIdempotencyKey: decision === RETRY_DECISION.ALLOW_RETRY,
    mayRouteToNextPsp: false,
    reuseResult: decision === RETRY_DECISION.REUSE_RESULT,
    reconcileRequired: decision === RETRY_DECISION.HOLD_RECONCILE,
    httpStatus: null,
    ...extra,
  };
}

/**
 * Evaluate one retry decision.
 *
 * @param {{
 *   attemptId?: string,
 *   idempotencyKey?: string,
 *   transportOutcome?: "ACCEPTED" | "REJECTED" | "INDETERMINATE",
 *   connectorTxId?: string | null,
 *   possiblyCharged?: boolean,
 *   retryRequested?: boolean,
 *   routeNext?: boolean,
 *   duplicateReference?: boolean,
 *   priorResult?: { idempotencyKey?: string, outcome?: string } | null,
 *   priorAttempt?: { idempotencyKey?: string } | null
 * }} input
 */
export function evaluateRetrySafety(input) {
  if (!isPlainObject(input)) {
    return result(RETRY_DECISION.HOLD_RECONCILE, RETRY_REASON.INVALID_INPUT);
  }
  if (!isNonEmptyString(input.attemptId)) {
    return result(RETRY_DECISION.HOLD_RECONCILE, RETRY_REASON.INVALID_INPUT);
  }
  if (!isNonEmptyString(input.idempotencyKey)) {
    return result(RETRY_DECISION.DENY, RETRY_REASON.IDEMPOTENCY_KEY_MISSING, {
      httpStatus: 400,
    });
  }
  const key = input.idempotencyKey;

  // Rule 2 — a retry carrying another key is a new charge, not a retry.
  const priorKey = input.priorAttempt?.idempotencyKey;
  if (priorKey !== undefined && priorKey !== key) {
    return result(RETRY_DECISION.DENY, RETRY_REASON.IDEMPOTENCY_KEY_MISMATCH, {
      httpStatus: 409,
    });
  }
  const recordedKey = input.priorResult?.idempotencyKey;
  if (recordedKey !== undefined && recordedKey !== key) {
    return result(RETRY_DECISION.DENY, RETRY_REASON.IDEMPOTENCY_KEY_MISMATCH, {
      httpStatus: 409,
    });
  }

  // Rule 4 — the duplicate reference loser looks up the stored result.
  if (input.duplicateReference === true) {
    return result(RETRY_DECISION.REUSE_RESULT, RETRY_REASON.DUPLICATE_REFERENCE_REUSE, {
      httpStatus: 409,
      idempotencyConflict: true,
      reuseResult: true,
    });
  }

  // An earlier execution of this key already has a result: hand it back.
  const prior = input.priorResult;
  if (isPlainObject(prior)) {
    const outcome = typeof prior.outcome === "string" ? prior.outcome : null;
    if (
      outcome === "COMMITTED" ||
      outcome === "ACCEPTED" ||
      outcome === "SETTLED" ||
      prior.committed === true
    ) {
      return result(RETRY_DECISION.REUSE_RESULT, RETRY_REASON.PRIOR_RESULT_REUSED, {
        httpStatus: 200,
      });
    }
    if (outcome === "INDETERMINATE" || outcome === "PENDING" || outcome === "HELD") {
      return result(RETRY_DECISION.HOLD_RECONCILE, RETRY_REASON.POSSIBLY_CHARGED_HOLD);
    }
    if (outcome === "DECLINED" || outcome === "REJECTED") {
      return result(RETRY_DECISION.ALLOW_RETRY, RETRY_REASON.EXPLICIT_DECLINE_RETRYABLE);
    }
  }

  const outcome = input.transportOutcome;
  if (!OUTCOMES.has(outcome)) {
    return result(RETRY_DECISION.HOLD_RECONCILE, RETRY_REASON.INVALID_TRANSPORT_OUTCOME);
  }

  // Rules 1 and 5 — INDETERMINATE (timeout, 5xx, rate-race) and anything
  // possibly charged hold for reconciliation; they never permit a retry.
  if (outcome === TRANSPORT_OUTCOME.INDETERMINATE) {
    if (input.routeNext === true) {
      return result(RETRY_DECISION.DENY, RETRY_REASON.REROUTE_AFTER_HOLD_DENIED);
    }
    return result(RETRY_DECISION.HOLD_RECONCILE, RETRY_REASON.TRANSPORT_INDETERMINATE_HOLD);
  }
  if (input.possiblyCharged === true) {
    if (input.routeNext === true) {
      return result(RETRY_DECISION.DENY, RETRY_REASON.REROUTE_AFTER_HOLD_DENIED);
    }
    return result(RETRY_DECISION.HOLD_RECONCILE, RETRY_REASON.POSSIBLY_CHARGED_HOLD);
  }

  if (outcome === TRANSPORT_OUTCOME.ACCEPTED) {
    // A success was already returned; replaying the key returns that result.
    return result(RETRY_DECISION.REUSE_RESULT, RETRY_REASON.PRIOR_RESULT_REUSED, {
      httpStatus: 200,
    });
  }

  // REJECTED with nothing possibly charged is an explicit decline.
  return result(RETRY_DECISION.ALLOW_RETRY, RETRY_REASON.EXPLICIT_DECLINE_RETRYABLE);
}

/**
 * True only when the outcome is a proven failure. INDETERMINATE is never a
 * failure — it is the absence of proof.
 */
export function isProvenFailure(outcome) {
  return outcome === TRANSPORT_OUTCOME.REJECTED;
}
