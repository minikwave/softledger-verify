import { test } from "node:test";
import assert from "node:assert/strict";

import {
  canTransitionFinality,
  assertFinalityTransition,
  isReceiptHandoffReady,
  isIndeterminateFinality,
  finalityCapabilities,
  SOFTLEDGER_FINALITY_STATES,
  summarizeFinalityStates,
} from "../src/softledger-finality.js";

test("finality state machine keeps INDETERMINATE distinct from FAILED", () => {
  assert.equal(SOFTLEDGER_FINALITY_STATES.length, 7);
  assert.equal(canTransitionFinality("AUTHORIZED", "CAPTURED"), true);
  assert.equal(canTransitionFinality("CAPTURED", "SETTLED"), true);
  assert.equal(canTransitionFinality("AUTHORIZED", "INDETERMINATE"), true);
  assert.equal(canTransitionFinality("INDETERMINATE", "CAPTURED"), true);
  assert.equal(canTransitionFinality("INDETERMINATE", "FAILED"), true);
  assert.equal(canTransitionFinality("SETTLED", "FAILED"), false);
  assert.equal(canTransitionFinality("FAILED", "CAPTURED"), false);
  assert.equal(isIndeterminateFinality("INDETERMINATE"), true);
  assert.equal(isIndeterminateFinality("FAILED"), false);
});

test("receipt handoff is ready only at CAPTURED or REFUNDED", () => {
  assert.equal(isReceiptHandoffReady("CAPTURED"), true);
  assert.equal(isReceiptHandoffReady("REFUNDED"), true);
  assert.equal(isReceiptHandoffReady("SETTLED"), false);
  assert.equal(isReceiptHandoffReady("INDETERMINATE"), false);
  assert.equal(isReceiptHandoffReady("AUTHORIZED"), false);
});

test("invalid transitions throw and capabilities state timeout ≠ failed", () => {
  assert.throws(() => assertFinalityTransition("SETTLED", "CAPTURED"));
  const caps = finalityCapabilities();
  assert.equal(caps.timeoutNeqFailed, true);
  assert.equal(caps.plane, "finality");
});

test("summary counts INDETERMINATE separately and never folds it into FAILED", () => {
  const summary = summarizeFinalityStates([
    "SETTLED",
    "FAILED",
    "INDETERMINATE",
    "INDETERMINATE",
    "CAPTURED",
  ]);
  assert.equal(summary.total, 5);
  assert.equal(summary.failed, 1);
  assert.equal(summary.indeterminate, 2);
  assert.equal(summary.indeterminateCountedAsFailed, false);
  assert.equal(summary.failed + summary.indeterminate, 3);
  assert.deepEqual(summary.open, ["CAPTURED", "INDETERMINATE"]);
  assert.equal(summarizeFinalityStates(["NOT_A_STATE"]).invalid, 1);
});
