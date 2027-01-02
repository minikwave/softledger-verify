import { test } from "node:test";
import assert from "node:assert/strict";

import {
  RETRY_DECISION,
  RETRY_REASON,
  TRANSPORT_OUTCOME,
  evaluateRetrySafety,
  isProvenFailure,
} from "../src/retry-safety.js";

const base = {
  attemptId: "att-1",
  idempotencyKey: "idem-1",
};

test("HS #15878: retry rule + timeout/500 → HOLD_RECONCILE, never ALLOW_RETRY", () => {
  const out = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.INDETERMINATE,
    possiblyCharged: true,
    retryRequested: true,
    connectorTxId: null,
  });
  assert.equal(out.decision, RETRY_DECISION.HOLD_RECONCILE);
  assert.equal(out.reason, RETRY_REASON.TRANSPORT_INDETERMINATE_HOLD);
  assert.equal(out.retryPermitted, false);
  assert.equal(out.reconcileRequired, true);
  assert.equal(out.mayRouteToNextPsp, false);
  assert.notEqual(out.decision, RETRY_DECISION.ALLOW_RETRY);
});

test("rule 3: a held outcome never routes to the next account or PSP", () => {
  const out = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.INDETERMINATE,
    routeNext: true,
  });
  assert.equal(out.decision, RETRY_DECISION.DENY);
  assert.equal(out.reason, RETRY_REASON.REROUTE_AFTER_HOLD_DENIED);
  assert.equal(out.mayRouteToNextPsp, false);
});

test("blnk #569: the duplicate-reference loser gets REUSE_RESULT 409, not 500", () => {
  const out = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.INDETERMINATE,
    duplicateReference: true,
  });
  assert.equal(out.decision, RETRY_DECISION.REUSE_RESULT);
  assert.equal(out.reason, RETRY_REASON.DUPLICATE_REFERENCE_REUSE);
  assert.equal(out.httpStatus, 409);
  assert.equal(out.idempotencyConflict, true);
  assert.equal(out.reuseResult, true);
});

test("a duplicate success response returns the stored result", () => {
  const out = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.ACCEPTED,
    connectorTxId: "0xabc",
  });
  assert.equal(out.decision, RETRY_DECISION.REUSE_RESULT);
  assert.equal(out.httpStatus, 200);

  const fromPrior = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.INDETERMINATE,
    priorResult: { idempotencyKey: "idem-1", outcome: "COMMITTED" },
  });
  assert.equal(fromPrior.decision, RETRY_DECISION.REUSE_RESULT);
  assert.equal(fromPrior.reason, RETRY_REASON.PRIOR_RESULT_REUSED);
});

test("only an explicit decline with nothing charged permits a retry under the same key", () => {
  const out = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.REJECTED,
    possiblyCharged: false,
  });
  assert.equal(out.decision, RETRY_DECISION.ALLOW_RETRY);
  assert.equal(out.reason, RETRY_REASON.EXPLICIT_DECLINE_RETRYABLE);
  assert.equal(out.mustReuseIdempotencyKey, true);
  assert.equal(out.retryPermitted, true);

  const charged = evaluateRetrySafety({
    ...base,
    transportOutcome: TRANSPORT_OUTCOME.REJECTED,
    possiblyCharged: true,
  });
  assert.equal(charged.decision, RETRY_DECISION.HOLD_RECONCILE);
  assert.equal(charged.reason, RETRY_REASON.POSSIBLY_CHARGED_HOLD);
});

test("a different or missing idempotency key is denied", () => {
  const mismatch = evaluateRetrySafety({
    ...base,
    priorAttempt: { idempotencyKey: "idem-other" },
    transportOutcome: TRANSPORT_OUTCOME.REJECTED,
  });
  assert.equal(mismatch.decision, RETRY_DECISION.DENY);
  assert.equal(mismatch.reason, RETRY_REASON.IDEMPOTENCY_KEY_MISMATCH);

  const missing = evaluateRetrySafety({
    attemptId: "att-1",
    transportOutcome: TRANSPORT_OUTCOME.REJECTED,
  });
  assert.equal(missing.decision, RETRY_DECISION.DENY);
  assert.equal(missing.reason, RETRY_REASON.IDEMPOTENCY_KEY_MISSING);
});

test("INDETERMINATE is never FAILED", () => {
  assert.equal(isProvenFailure(TRANSPORT_OUTCOME.INDETERMINATE), false);
  assert.equal(isProvenFailure(TRANSPORT_OUTCOME.REJECTED), true);
  assert.equal(isProvenFailure("FAILED"), false);
  const unknownOutcome = evaluateRetrySafety({
    ...base,
    transportOutcome: "FAILED",
  });
  assert.equal(unknownOutcome.decision, RETRY_DECISION.HOLD_RECONCILE);
  assert.equal(unknownOutcome.reason, RETRY_REASON.INVALID_TRANSPORT_OUTCOME);
});
