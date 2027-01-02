import { test } from "node:test";
import assert from "node:assert/strict";

import {
  RESERVATION_VERDICT,
  RESERVATION_REASON,
  evaluateReservationSettlement,
} from "../src/reservation-settlement.js";

const I1 = "2027-01-02T10:00Z/2027-01-02T10:05Z";
const I2 = "2027-01-02T10:05Z/2027-01-02T10:10Z";

test("Rafiki #4041 (a): a partial capture keeps spent after failure; the new 100 is over limit", () => {
  const out = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", amount: 60 },
      { type: "FAIL", reservationId: "r1", attemptId: "a1" },
    ],
  });
  assert.equal(out.ok, true);
  assert.equal(out.verdict, RESERVATION_VERDICT.OK);
  assert.equal(out.spent, 60, "the 60 that was sent stays spent");
  assert.equal(out.reserved, 0);
  assert.equal(out.remainingGrant, 40);
  assert.equal(out.reservations.r1.captured, 60);
  assert.equal(out.reservations.r1.released, 40);

  // A new 100 cannot fit in the 40 that remains.
  const over = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", amount: 60 },
      { type: "FAIL", reservationId: "r1", attemptId: "a1" },
      { type: "RESERVE", reservationId: "r2", attemptId: "a2", amount: 100 },
    ],
  });
  assert.equal(over.ok, false);
  assert.equal(over.verdict, RESERVATION_VERDICT.OVER_LIMIT);
  assert.equal(over.reason, RESERVATION_REASON.GRANT_EXCEEDED);
  assert.equal(over.eventIndex, 3);

  // The remaining 40 is exactly spendable.
  const fits = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", amount: 60 },
      { type: "FAIL", reservationId: "r1", attemptId: "a1" },
      { type: "RESERVE", reservationId: "r2", attemptId: "a2", amount: 40 },
    ],
  });
  assert.equal(fits.ok, true);
  assert.equal(fits.remainingGrant, 0);
});

test("Rafiki #4041 (b): a capture naming another interval is INTERVAL_CROSS, never a reset", () => {
  const out = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I2,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", interval: I1, amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", interval: I2, amount: 60 },
    ],
  });
  assert.equal(out.ok, false);
  assert.equal(out.verdict, RESERVATION_VERDICT.INTERVAL_CROSS);
  assert.equal(out.reason, RESERVATION_REASON.INTERVAL_MISMATCH);
  assert.equal(out.intervals[I2]?.spent ?? 0, 0, "nothing was re-attributed to the new interval");
  assert.equal(out.intervals[I1]?.spent ?? 0, 0, "the capture did not post at all");
});

test("a failure in the previous interval does not reset the next interval's start value", () => {
  // The captured 60 stays spent after the failure in I1; the grant does not
  // start again from zero when I2 opens.
  const out = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I2,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", interval: I1, amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", interval: I1, amount: 60 },
      { type: "FAIL", reservationId: "r1", attemptId: "a1", interval: I1 },
      { type: "RESERVE", reservationId: "r2", attemptId: "a2", interval: I2, amount: 100 },
    ],
  });
  assert.equal(out.ok, false);
  assert.equal(out.verdict, RESERVATION_VERDICT.OVER_LIMIT);
  assert.equal(out.spent, 60);
  assert.equal(out.intervals[I1].spent, 60);
  assert.deepEqual(out.intervals[I2], { spent: 0, active: 0 });

  // The remaining 40 is still available in the new interval.
  const fits = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I2,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", interval: I1, amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", interval: I1, amount: 60 },
      { type: "FAIL", reservationId: "r1", attemptId: "a1", interval: I1 },
      { type: "RESERVE", reservationId: "r2", attemptId: "a2", interval: I2, amount: 40 },
    ],
  });
  assert.equal(fits.ok, true);
  assert.equal(fits.remainingGrant, 0);
});

test("double release is rejected", () => {
  const out = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 100 },
      { type: "FAIL", reservationId: "r1", attemptId: "a1" },
      { type: "RELEASE", reservationId: "r1", attemptId: "a1", amount: 10 },
    ],
  });
  assert.equal(out.ok, false);
  assert.equal(out.verdict, RESERVATION_VERDICT.DOUBLE_RELEASE);
  assert.equal(out.reason, RESERVATION_REASON.RELEASE_EXCEEDS_RESERVED);
  assert.equal(out.eventIndex, 2);
});

test("releasing more than remains or a partial double release is rejected", () => {
  const partial = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 100 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", amount: 60 },
      { type: "RELEASE", reservationId: "r1", attemptId: "a1", amount: 30 },
      { type: "RELEASE", reservationId: "r1", attemptId: "a1", amount: 20 },
    ],
  });
  assert.equal(partial.ok, false);
  assert.equal(partial.verdict, RESERVATION_VERDICT.DOUBLE_RELEASE);
  assert.equal(partial.spent, 60);
});

test("a capture after TTL expiry is HOLD_RECONCILE, not posted and not dropped", () => {
  const out = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 100 },
      { type: "EXPIRE", reservationId: "r1", attemptId: "a1" },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", amount: 10 },
    ],
  });
  assert.equal(out.ok, false);
  assert.equal(out.verdict, RESERVATION_VERDICT.HOLD_RECONCILE);
  assert.equal(out.reason, RESERVATION_REASON.LATE_POST_AFTER_EXPIRY);
  assert.equal(out.spent, 0);
  assert.equal(out.reservations.r1.state, "EXPIRED");
});

test("a capture above the reserved amount is OVER_LIMIT (no capture beyond what was reserved)", () => {
  const out = evaluateReservationSettlement({
    grantLimit: 100,
    interval: I1,
    events: [
      { type: "RESERVE", reservationId: "r1", attemptId: "a1", amount: 40 },
      { type: "CAPTURE", reservationId: "r1", attemptId: "a1", amount: 60 },
    ],
  });
  assert.equal(out.ok, false);
  assert.equal(out.verdict, RESERVATION_VERDICT.OVER_LIMIT);
  assert.equal(out.reason, RESERVATION_REASON.CAPTURE_EXCEEDS_RESERVED);
});
