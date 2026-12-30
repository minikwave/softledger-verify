import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateRevocationPromptness,
  NTI_PROMPTNESS_PROFILE,
  NTI_PROMPTNESS_VERDICT,
  NTI_PROMPTNESS_REASON,
} from "../src/nti-revocation-promptness.js";

const vectors = JSON.parse(
  readFileSync(
    new URL("../vectors/nti-revocation-promptness.v1.json", import.meta.url),
    "utf8",
  ),
);

test("every vector row evaluates to its expected verdict, reason and delay", () => {
  for (const vector of vectors.vectors) {
    const verdict = evaluateRevocationPromptness(vector.input);
    assert.equal(
      verdict.profile,
      vector.input.profile ?? NTI_PROMPTNESS_PROFILE,
      vector.id,
    );
    assert.equal(verdict.layer, "promptness", vector.id);
    assert.equal(verdict.verdict, vector.expect.verdict, vector.id);
    assert.equal(verdict.reason, vector.expect.reason, vector.id);
    assert.equal(verdict.delayMs, vector.expect.delayMs, vector.id);
    assert.equal(
      verdict.orderingEstablished,
      vector.expect.orderingEstablished,
      vector.id,
    );
    assert.equal(verdict.layerOnly, vector.expect.layerOnly, vector.id);
    assert.equal(
      verdict.pass,
      vector.expect.verdict === NTI_PROMPTNESS_VERDICT.PASS,
      vector.id,
    );
    assert.equal(
      verdict.fail,
      vector.expect.verdict === NTI_PROMPTNESS_VERDICT.FAIL,
      vector.id,
    );
    assert.equal(
      verdict.conditional,
      vector.expect.verdict === NTI_PROMPTNESS_VERDICT.ALLOW_CONDITIONAL,
      vector.id,
    );
    assert.equal(verdict.postApplicationCorrectness, "NOT_EVALUATED_HERE", vector.id);
    assert.equal(verdict.independentOfApplicationRules, true, vector.id);
    assert.equal(verdict.delaySource, "VERIFIER_REPORTED", vector.id);
    assert.equal(verdict.actionable, false, vector.id);
  }
});

test("a FAIL over the bound leaves post-application correctness untouched", () => {
  const verdict = evaluateRevocationPromptness({
    verifierIdentity: "verifier-a",
    receivedAt: "2026-12-30T10:00:00Z",
    appliedAt: "2026-12-30T11:00:00Z",
    position: {
      verifierIdentity: "verifier-a",
      epoch: "e1",
      sequence: 7,
      contentHash: "h-7",
    },
    ordering: { established: true },
    delayBound: 60,
  });
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.FAIL);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.DELAY_EXCEEDS_BOUND);
  assert.equal(verdict.delayMs, 3600000);
  assert.equal(verdict.layerOnly, true);
  assert.equal(verdict.postApplicationCorrectness, "NOT_EVALUATED_HERE");
  assert.equal(verdict.independentOfApplicationRules, true);
});

test("ordering established only by the explicit flag still needs a valid position", () => {
  const verdict = evaluateRevocationPromptness({
    verifierIdentity: "verifier-a",
    receivedAt: "2026-12-30T10:00:00Z",
    appliedAt: "2026-12-30T10:00:01Z",
    position: { verifierIdentity: "verifier-a", epoch: 3, sequence: 0 },
    ordering: { established: true },
    delayBound: 5,
  });
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.PASS);
  assert.equal(verdict.delayMs, 1000);
  assert.equal(verdict.appliedAtSource, "AUTHENTICATED_VERIFIER_POSITION");
});

test("missing ordering evidence makes promptness NOT_EVALUABLE regardless of times", () => {
  const verdict = evaluateRevocationPromptness({
    verifierIdentity: "verifier-a",
    receivedAt: "2026-12-30T10:00:00Z",
    appliedAt: "2026-12-30T10:00:00Z",
    position: { verifierIdentity: "verifier-a", epoch: "e1", sequence: 1 },
    delayBoundSeconds: 60,
  });
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.ORDERING_NOT_ESTABLISHED);
  assert.equal(verdict.pass, false);
  assert.equal(verdict.delayMs, null);
  assert.equal(verdict.appliedAt, null);
});

test("missing time is reported as null delay, never zero", () => {
  const verdict = evaluateRevocationPromptness({
    verifierIdentity: "verifier-a",
    appliedAt: "2026-12-30T10:00:05Z",
    position: { verifierIdentity: "verifier-a", epoch: "e1", sequence: 1 },
    ordering: { commit: true, quorum: true, positionAuthenticated: true },
    delayBoundSeconds: 60,
  });
  assert.equal(verdict.delayMs, null);
  assert.notEqual(verdict.delayMs, 0);
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.TIME_MISSING);
});

test("an invalid position (negative or non-integer sequence) is not evaluable", () => {
  for (const position of [
    { verifierIdentity: "verifier-a", epoch: "e1", sequence: -1 },
    { verifierIdentity: "verifier-a", epoch: "e1", sequence: 1.5 },
    { verifierIdentity: "verifier-a", epoch: "", sequence: 1 },
  ]) {
    const verdict = evaluateRevocationPromptness({
      verifierIdentity: "verifier-a",
      receivedAt: "2026-12-30T10:00:00Z",
      appliedAt: "2026-12-30T10:00:01Z",
      position,
      ordering: { commit: true, quorum: true, positionAuthenticated: true },
      delayBoundSeconds: 60,
    });
    assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
    assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.POSITION_INVALID);
  }
});
