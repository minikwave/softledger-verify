/**
 * Budget reservation settlement — partial capture and the release of only
 * what was not spent.
 *
 * Source issues: Interledger Rafiki #4041 (a partly-sent payment that then
 * failed returned the grant's whole limit, allowing spending past the limit;
 * a failure in the previous interval reset the current interval's start
 * value to zero), tigerbeetle two-phase transfers (partial post, void the
 * remainder, timeout) and the SoftLedger budget-reservation states
 * (RESERVED → CAPTURED / RELEASED / EXPIRED, TTL 5 minutes by default).
 *
 * Fixed rules ("money that left is never put back"):
 *
 *   - CAPTURE may be partial (captured ≤ reserved) and moves that amount from
 *     reserved to spent.
 *   - RELEASE frees only what is still reserved; releasing more than remains,
 *     or releasing a closed reservation, is DOUBLE_RELEASE.
 *   - FAIL releases the unspent remainder only — the captured part stays
 *     spent. A later new reservation sees the reduced grant.
 *   - Spend is attributed to the reservation's interval by the ledger event,
 *     never re-attributed to a newer interval: a capture that names another
 *     interval is INTERVAL_CROSS. The grant limit is not reset at an interval
 *     boundary — spent and still-active amounts carry over, so a previous
 *     interval's failure cannot zero the next interval's start value.
 *   - A capture that arrives after the reservation expired is HOLD_RECONCILE
 *     (a late post is not silently posted, and not silently dropped).
 *   - A reservation above the remaining grant is OVER_LIMIT.
 *
 * Offline, pure and dependency-free: amounts are integer minor units.
 */

export const RESERVATION_SETTLEMENT_SCHEMA =
  "softledger-verify.reservation-settlement.v1";

export const RESERVATION_VERDICT = Object.freeze({
  OK: "OK",
  OVER_LIMIT: "OVER_LIMIT",
  INTERVAL_CROSS: "INTERVAL_CROSS",
  DOUBLE_RELEASE: "DOUBLE_RELEASE",
  HOLD_RECONCILE: "HOLD_RECONCILE",
});

export const RESERVATION_REASON = Object.freeze({
  RESERVED: "RESERVED",
  CAPTURED: "CAPTURED",
  RELEASED: "RELEASED",
  EXPIRED: "EXPIRED",
  FAILED_REMAINDER_RELEASED: "FAILED_REMAINDER_RELEASED",
  GRANT_EXCEEDED: "GRANT_EXCEEDED",
  RESERVATION_NOT_FOUND: "RESERVATION_NOT_FOUND",
  CAPTURE_EXCEEDS_RESERVED: "CAPTURE_EXCEEDS_RESERVED",
  RELEASE_EXCEEDS_RESERVED: "RELEASE_EXCEEDS_RESERVED",
  RESERVATION_CLOSED: "RESERVATION_CLOSED",
  INTERVAL_MISMATCH: "INTERVAL_MISMATCH",
  LATE_POST_AFTER_EXPIRY: "LATE_POST_AFTER_EXPIRY",
  INVALID_EVENT: "INVALID_EVENT",
  INVALID_INPUT: "INVALID_INPUT",
});

const OPEN_STATES = new Set(["RESERVED", "PARTIAL"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isPositiveMinor(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function intervalState(state, key) {
  if (!state.intervals[key]) state.intervals[key] = { spent: 0, active: 0 };
  return state.intervals[key];
}

function totals(state) {
  let spent = 0;
  let active = 0;
  for (const bucket of Object.values(state.intervals)) {
    spent += bucket.spent;
    active += bucket.active;
  }
  return { spent, active };
}

function snapshot(state, extra) {
  const { spent, active } = totals(state);
  return {
    schema: RESERVATION_SETTLEMENT_SCHEMA,
    interval: state.interval,
    grantLimit: state.grantLimit,
    spent,
    reserved: active,
    remainingGrant: state.grantLimit - spent - active,
    intervals: Object.fromEntries(
      Object.entries(state.intervals).map(([key, value]) => [key, { ...value }]),
    ),
    reservations: Object.fromEntries(
      Object.entries(state.reservations).map(([key, value]) => [key, { ...value }]),
    ),
    ...extra,
  };
}

function fail(state, verdict, reason, eventIndex) {
  return {
    ok: false,
    verdict,
    reason,
    eventIndex,
    ...snapshot(state),
  };
}

/**
 * Evaluate a sequence of reservation events against one grant.
 *
 * @param {{
 *   grantLimit: number,
 *   interval: string,
 *   events: Array<{
 *     type: "RESERVE" | "CAPTURE" | "RELEASE" | "FAIL" | "EXPIRE",
 *     reservationId?: string,
 *     attemptId?: string,
 *     interval?: string,
 *     amount?: number
 *   }>
 * }} input
 */
export function evaluateReservationSettlement(input) {
  const state = {
    grantLimit: isPlainObject(input) ? input.grantLimit : undefined,
    interval: isPlainObject(input) ? input.interval : undefined,
    intervals: {},
    reservations: {},
  };
  if (
    !isPlainObject(input) ||
    !Number.isSafeInteger(input.grantLimit) ||
    input.grantLimit < 0 ||
    !isNonEmptyString(input.interval) ||
    !Array.isArray(input.events)
  ) {
    return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_INPUT, -1);
  }
  intervalState(state, state.interval);

  for (let index = 0; index < input.events.length; index += 1) {
    const event = input.events[index];
    if (!isPlainObject(event) || !isNonEmptyString(event.reservationId)) {
      return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_EVENT, index);
    }
    const id = event.reservationId;

    if (event.type === "RESERVE") {
      if (!isNonEmptyString(event.attemptId) || !isPositiveMinor(event.amount)) {
        return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_EVENT, index);
      }
      const eventInterval = event.interval ?? state.interval;
      if (Object.hasOwn(state.reservations, id)) {
        return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_EVENT, index);
      }
      const bucket = intervalState(state, eventInterval);
      const { spent, active } = totals(state);
      if (event.amount > state.grantLimit - spent - active) {
        return fail(state, RESERVATION_VERDICT.OVER_LIMIT, RESERVATION_REASON.GRANT_EXCEEDED, index);
      }
      bucket.active += event.amount;
      state.reservations[id] = {
        interval: eventInterval,
        attemptId: event.attemptId,
        reserved: event.amount,
        remaining: event.amount,
        captured: 0,
        released: 0,
        state: "RESERVED",
      };
      continue;
    }

    const reservation = state.reservations[id];
    if (!reservation) {
      return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.RESERVATION_NOT_FOUND, index);
    }
    if (event.interval !== undefined && event.interval !== reservation.interval) {
      return fail(state, RESERVATION_VERDICT.INTERVAL_CROSS, RESERVATION_REASON.INTERVAL_MISMATCH, index);
    }
    const bucket = intervalState(state, reservation.interval);

    if (event.type === "CAPTURE") {
      if (!isPositiveMinor(event.amount)) {
        return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_EVENT, index);
      }
      if (reservation.state === "EXPIRED") {
        return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.LATE_POST_AFTER_EXPIRY, index);
      }
      if (!OPEN_STATES.has(reservation.state)) {
        return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.RESERVATION_CLOSED, index);
      }
      if (event.amount > reservation.remaining) {
        return fail(state, RESERVATION_VERDICT.OVER_LIMIT, RESERVATION_REASON.CAPTURE_EXCEEDS_RESERVED, index);
      }
      reservation.remaining -= event.amount;
      reservation.captured += event.amount;
      bucket.active -= event.amount;
      bucket.spent += event.amount;
      reservation.state = reservation.remaining === 0 ? "CAPTURED" : "PARTIAL";
      continue;
    }

    if (event.type === "RELEASE") {
      if (!isPositiveMinor(event.amount)) {
        return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_EVENT, index);
      }
      if (!OPEN_STATES.has(reservation.state) || event.amount > reservation.remaining) {
        return fail(state, RESERVATION_VERDICT.DOUBLE_RELEASE, RESERVATION_REASON.RELEASE_EXCEEDS_RESERVED, index);
      }
      reservation.remaining -= event.amount;
      reservation.released += event.amount;
      bucket.active -= event.amount;
      reservation.state = reservation.remaining === 0 ? "RELEASED" : "PARTIAL";
      continue;
    }

    if (event.type === "FAIL") {
      if (!OPEN_STATES.has(reservation.state)) {
        // Releasing nothing twice is not a second release; the record stays.
        continue;
      }
      const unspent = reservation.remaining;
      reservation.remaining = 0;
      reservation.released += unspent;
      bucket.active -= unspent;
      reservation.state = "FAILED";
      continue;
    }

    if (event.type === "EXPIRE") {
      if (!OPEN_STATES.has(reservation.state)) continue;
      const unspent = reservation.remaining;
      reservation.remaining = 0;
      reservation.released += unspent;
      bucket.active -= unspent;
      reservation.state = "EXPIRED";
      continue;
    }

    return fail(state, RESERVATION_VERDICT.HOLD_RECONCILE, RESERVATION_REASON.INVALID_EVENT, index);
  }

  return {
    ok: true,
    verdict: RESERVATION_VERDICT.OK,
    reason: RESERVATION_REASON.RESERVED,
    eventIndex: -1,
    ...snapshot(state),
  };
}
