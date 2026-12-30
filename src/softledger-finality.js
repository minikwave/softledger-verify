/**
 * SoftLedger finality profile — adapted from the SoftLedger Engine finality
 * module (`finality.ts`) so the state machine can be verified in isolation.
 *
 * Core rule: INDETERMINATE = timeout/unknown and is NOT FAILED. An
 * indeterminate result stays open until an external lookup resolves it; it is
 * never counted as a failure and never silently becomes a success.
 *
 * This module records finality only. It does not move funds or make a
 * settlement claim.
 */

export const SOFTLEDGER_FINALITY_STATES = Object.freeze([
  "AUTHORIZED",
  "CAPTURED",
  "SETTLED",
  "FAILED",
  "REFUNDED",
  "CANCELLED",
  "INDETERMINATE",
]);

/** @type {Record<string, string[]>} */
const ALLOWED = {
  AUTHORIZED: ["CAPTURED", "FAILED", "CANCELLED", "INDETERMINATE"],
  CAPTURED: ["SETTLED", "REFUNDED", "INDETERMINATE"],
  SETTLED: [],
  FAILED: [],
  REFUNDED: [],
  CANCELLED: [],
  // timeout != failed — may later resolve to CAPTURED/FAILED/CANCELLED/REFUNDED
  INDETERMINATE: ["CAPTURED", "FAILED", "CANCELLED", "REFUNDED"],
};

/**
 * @param {string} from
 * @param {string} to
 */
export function canTransitionFinality(from, to) {
  return (ALLOWED[from] ?? []).includes(to);
}

/**
 * @param {string} from
 * @param {string} to
 */
export function assertFinalityTransition(from, to) {
  if (!canTransitionFinality(from, to)) {
    throw new Error(`invalid finality transition ${from} → ${to}`);
  }
}

/** Handoff is receipt-ready only at CAPTURED or REFUNDED. */
export function isReceiptHandoffReady(state) {
  return state === "CAPTURED" || state === "REFUNDED";
}

/** timeout ≠ failed — INDETERMINATE must not be treated as definitive FAILED. */
export function isIndeterminateFinality(state) {
  return state === "INDETERMINATE";
}

/**
 * Count finality states without folding INDETERMINATE into FAILED.
 *
 * `failed` counts FAILED only; `indeterminate` is reported beside it and is
 * never added to `failed`. Invalid values are counted separately.
 *
 * @param {string[]} states
 */
export function summarizeFinalityStates(states) {
  /** @type {Record<string, number>} */
  const counts = {
    AUTHORIZED: 0,
    CAPTURED: 0,
    SETTLED: 0,
    FAILED: 0,
    REFUNDED: 0,
    CANCELLED: 0,
    INDETERMINATE: 0,
  };
  let total = 0;
  let invalid = 0;
  for (const state of Array.isArray(states) ? states : []) {
    if (Object.prototype.hasOwnProperty.call(counts, state)) {
      counts[state] += 1;
      total += 1;
    } else {
      invalid += 1;
    }
  }
  return {
    counts,
    total,
    invalid,
    failed: counts.FAILED,
    indeterminate: counts.INDETERMINATE,
    indeterminateCountedAsFailed: false,
    open: ["AUTHORIZED", "CAPTURED", "INDETERMINATE"].filter(
      (s) => counts[s] > 0,
    ),
  };
}

export function finalityCapabilities() {
  return {
    plane: "finality",
    states: [...SOFTLEDGER_FINALITY_STATES],
    note: "Paper profile — SETTLED requires a port mint behind a human gate. No sub-minute SLA claim. INDETERMINATE ≠ FAILED.",
    timeoutNeqFailed: true,
  };
}
