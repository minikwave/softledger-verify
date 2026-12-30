import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluatePayToReadiness,
  classifyPayoutDestination,
  PAY_TO_STATUS,
} from "../src/x402-payto.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/x402-payto-readiness.v1.json", import.meta.url)),
);

test("every payTo readiness vector returns the expected status, readiness and decision", () => {
  assert.equal(vectors.readinessVectors.length, 17);
  for (const vector of vectors.readinessVectors) {
    const result = evaluatePayToReadiness(vector.input);
    assert.equal(result.status, vector.expect.status, vector.id);
    assert.equal(result.ready, vector.expect.ready, vector.id);
    assert.equal(result.decision, vector.expect.decision, vector.id);
    if (!result.ready) {
      assert.equal(result.decision, "ASK", vector.id);
      assert.ok(result.nextActions.length > 0, vector.id);
    }
  }
});

test("a missing observation is never treated as ready", () => {
  const result = evaluatePayToReadiness({
    chain: "solana",
    address: "11111111111111111111111111111111",
    configured: true,
    observed: null,
  });
  assert.equal(result.status, PAY_TO_STATUS.OBSERVATION_INCOMPLETE);
  assert.equal(result.ready, false);
  assert.equal(result.decision, "ASK");
});

test("payout destination classification catches a redirect to another account", () => {
  assert.equal(vectors.destinationVectors.length, 4);
  for (const vector of vectors.destinationVectors) {
    const result = classifyPayoutDestination(vector.input);
    assert.equal(result.verdict, vector.expect.verdict, vector.id);
    assert.equal(result.reachesPayTo, vector.expect.reachesPayTo, vector.id);
  }
});
