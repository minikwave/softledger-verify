import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateRevocationPromptness,
  NTI_PROMPTNESS_PROFILE,
  NTI_PROMPTNESS_VERDICT,
  NTI_PROMPTNESS_REASON,
  NTI_PROMPTNESS_CLOCK_CAVEAT,
  NTI_PROMPTNESS_APPLICATION_VERDICT,
  NTI_PROMPTNESS_DELAY_BOUND_SOURCE,
  NTI_PROMPTNESS_CLOCK_BASIS,
} from "../src/nti-revocation-promptness.js";

const vectors = JSON.parse(
  readFileSync(
    new URL("../vectors/nti-revocation-promptness.v1.json", import.meta.url),
    "utf8",
  ),
);
const verdictSchema = JSON.parse(
  readFileSync(
    new URL(
      "../schemas/nti-revocation-promptness-verdict.v1.schema.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function hasBoundValue(input) {
  return (
    input.delayBoundSeconds !== undefined ||
    input.delayBound !== undefined ||
    input.delay_bound !== undefined
  );
}

function base(extra = {}) {
  return {
    verifierIdentity: "verifier-a",
    receivedAt: "2026-12-30T10:00:00.000Z",
    appliedAt: "2026-12-30T10:00:05.000Z",
    position: {
      verifierIdentity: "verifier-a",
      epoch: "e1",
      sequence: 42,
      contentHash: "application-record-hash-42",
    },
    ordering: { commit: true, quorum: true, positionAuthenticated: true },
    ...extra,
  };
}

test("the verdict has exactly the fields of the verdict schema", () => {
  const verdict = evaluateRevocationPromptness(base({ delayBoundSeconds: 60 }));
  assert.deepEqual(
    Object.keys(verdict).sort(),
    [...verdictSchema.required].sort(),
  );
  assert.equal(verdict.actionable, false);
});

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
    assert.equal(verdict.promptness_verdict, vector.expect.verdict, vector.id);
    assert.equal(
      verdict.application_verdict,
      NTI_PROMPTNESS_APPLICATION_VERDICT,
      vector.id,
    );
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
    assert.equal(verdict.actionable, false, vector.id);

    const expectedDelayBoundSource = hasOwn(vector.expect, "delayBoundSource")
      ? vector.expect.delayBoundSource
      : hasBoundValue(vector.input)
        ? NTI_PROMPTNESS_DELAY_BOUND_SOURCE.DEPLOYMENT_NAMED
        : NTI_PROMPTNESS_DELAY_BOUND_SOURCE.UNNAMED;
    assert.equal(
      verdict.delay_bound_source,
      expectedDelayBoundSource,
      vector.id,
    );

    const expectedClockBasis = hasOwn(vector.expect, "clockBasis")
      ? vector.expect.clockBasis
      : NTI_PROMPTNESS_CLOCK_BASIS.VERIFIER_REPORTED;
    assert.equal(verdict.clock_basis, expectedClockBasis, vector.id);
    assert.equal(
      verdict.clock_basis_caveat,
      expectedClockBasis === NTI_PROMPTNESS_CLOCK_BASIS.VERIFIER_REPORTED
        ? NTI_PROMPTNESS_CLOCK_CAVEAT
        : null,
      vector.id,
    );
    const expectedDelaySource = hasOwn(vector.expect, "delaySource")
      ? vector.expect.delaySource
      : expectedClockBasis === NTI_PROMPTNESS_CLOCK_BASIS.VERIFIER_REPORTED
        ? "VERIFIER_REPORTED"
        : expectedClockBasis ===
            NTI_PROMPTNESS_CLOCK_BASIS.INDEPENDENTLY_WITNESSED
          ? "INDEPENDENTLY_WITNESSED"
          : null;
    assert.equal(verdict.delaySource, expectedDelaySource, vector.id);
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
  assert.equal(verdict.promptness_verdict, NTI_PROMPTNESS_VERDICT.FAIL);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.DELAY_EXCEEDS_BOUND);
  assert.equal(verdict.delayMs, 3600000);
  assert.equal(verdict.layerOnly, true);
  assert.equal(verdict.postApplicationCorrectness, "NOT_EVALUATED_HERE");
  assert.equal(verdict.application_verdict, "NOT_EVALUATED_HERE");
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

test("delay_bound_source unnamed is at most ALLOW_CONDITIONAL and never applies the value", () => {
  const verdict = evaluateRevocationPromptness(
    base({ delayBoundSeconds: 1, delay_bound_source: "unnamed" }),
  );
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.ALLOW_CONDITIONAL);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.DELAY_BOUND_NOT_NAMED);
  assert.equal(verdict.delay_bound_source, "unnamed");
  assert.equal(verdict.delayBoundSeconds, null);
  assert.equal(verdict.delayBoundMs, null);
  assert.equal(verdict.delayMs, 5000);
  assert.equal(verdict.pass, false);
  assert.equal(verdict.fail, false);
});

test("a supplied bound with no declared source is deployment-named; declared sources pass through", () => {
  const inferred = evaluateRevocationPromptness(base({ delayBoundSeconds: 60 }));
  assert.equal(inferred.delay_bound_source, "deployment-named");
  assert.equal(inferred.verdict, NTI_PROMPTNESS_VERDICT.PASS);

  const profileNamed = evaluateRevocationPromptness(
    base({ delay_bound: { seconds: 60, source: "profile-named" } }),
  );
  assert.equal(profileNamed.delay_bound_source, "profile-named");
  assert.equal(profileNamed.verdict, NTI_PROMPTNESS_VERDICT.PASS);

  const deploymentNamed = evaluateRevocationPromptness(
    base({ delayBound: { seconds: 60, source: "deployment-named" } }),
  );
  assert.equal(deploymentNamed.delay_bound_source, "deployment-named");
  assert.equal(deploymentNamed.verdict, NTI_PROMPTNESS_VERDICT.PASS);

  const camel = evaluateRevocationPromptness(
    base({
      delayBoundSeconds: 60,
      delayBoundSource: "profile-named",
      clockBasis: "verifier_reported",
    }),
  );
  assert.equal(camel.delay_bound_source, "profile-named");
  assert.equal(camel.clock_basis, "verifier_reported");

  // A declared source with no bound value leaves the bound unnamed.
  const sourceWithoutValue = evaluateRevocationPromptness(
    base({ delay_bound_source: "profile-named" }),
  );
  assert.equal(sourceWithoutValue.delay_bound_source, "unnamed");
  assert.equal(
    sourceWithoutValue.verdict,
    NTI_PROMPTNESS_VERDICT.ALLOW_CONDITIONAL,
  );
  assert.equal(
    sourceWithoutValue.reason,
    NTI_PROMPTNESS_REASON.DELAY_BOUND_NOT_NAMED,
  );
});

test("an unknown delay_bound_source is NOT_EVALUABLE", () => {
  const verdict = evaluateRevocationPromptness(
    base({ delayBoundSeconds: 60, delay_bound_source: "operator-named" }),
  );
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.DELAY_BOUND_SOURCE_INVALID);
  assert.equal(verdict.delay_bound_source, null);
  assert.equal(verdict.pass, false);
});

test("clock_basis defaults to verifier_reported and carries the caveat in the record", () => {
  const verdict = evaluateRevocationPromptness(base({ delayBoundSeconds: 60 }));
  assert.equal(verdict.clock_basis, "verifier_reported");
  assert.equal(verdict.clock_basis_caveat, NTI_PROMPTNESS_CLOCK_CAVEAT);
  assert.equal(
    verdict.clock_basis_caveat,
    "VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF",
  );
  assert.equal(verdict.delaySource, "VERIFIER_REPORTED");
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.PASS);
});

test("an independently witnessed clock basis is carried without the verifier-reported caveat", () => {
  const verdict = evaluateRevocationPromptness(
    base({ delayBoundSeconds: 60, clock_basis: "independently_witnessed" }),
  );
  assert.equal(verdict.clock_basis, "independently_witnessed");
  assert.equal(verdict.clock_basis_caveat, null);
  assert.equal(verdict.delaySource, "INDEPENDENTLY_WITNESSED");
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.PASS);
});

test("an unknown clock_basis is NOT_EVALUABLE", () => {
  const verdict = evaluateRevocationPromptness(
    base({ delayBoundSeconds: 60, clock_basis: "verifier_asserted" }),
  );
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.CLOCK_BASIS_INVALID);
  assert.equal(verdict.clock_basis, null);
  assert.equal(verdict.clock_basis_caveat, null);
  assert.equal(verdict.delaySource, null);
  assert.equal(verdict.pass, false);
});

test("an over-bound FAIL sets promptness_verdict only and leaves application_verdict untouched", () => {
  const verdict = evaluateRevocationPromptness(base({ delayBoundSeconds: 4 }));
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.FAIL);
  assert.equal(verdict.promptness_verdict, NTI_PROMPTNESS_VERDICT.FAIL);
  assert.equal(verdict.application_verdict, "NOT_EVALUATED_HERE");
  assert.equal(verdict.postApplicationCorrectness, "NOT_EVALUATED_HERE");
  assert.equal(verdict.independentOfApplicationRules, true);
  assert.equal(verdict.layerOnly, true);
});

test("a negative delay is NOT_EVALUABLE, never a pass and never zero", () => {
  const verdict = evaluateRevocationPromptness(
    base({
      appliedAt: "2026-12-30T09:59:59.000Z",
      delayBoundSeconds: 60,
    }),
  );
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.APPLIED_BEFORE_RECEIVED);
  assert.equal(verdict.delayMs, -1000);
  assert.notEqual(verdict.delayMs, 0);
  assert.equal(verdict.pass, false);
  assert.equal(verdict.promptness_verdict, NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE);
});

test("at-bound is within: a delay equal to the bound passes", () => {
  const verdict = evaluateRevocationPromptness(
    base({
      appliedAt: "2026-12-30T10:01:00.000Z",
      delayBoundSeconds: 60,
    }),
  );
  assert.equal(verdict.delayMs, 60000);
  assert.equal(verdict.delayBoundMs, 60000);
  assert.equal(verdict.verdict, NTI_PROMPTNESS_VERDICT.PASS);
  assert.equal(verdict.reason, NTI_PROMPTNESS_REASON.WITHIN_DELAY_BOUND);
  assert.equal(verdict.promptness_verdict, NTI_PROMPTNESS_VERDICT.PASS);
});
