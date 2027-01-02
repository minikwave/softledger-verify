import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateReceiverVerdict,
  freshnessState,
  assertNoEffect,
  RECEIVER_VERDICT,
  RECEIVER_REASON,
  FRESHNESS,
} from "../src/wimse-receiver-verdict.js";
import { gradeSignatureEvidence } from "../src/signature-evidence.js";

const vectors = JSON.parse(
  readFileSync(
    new URL("../vectors/wimse-receiver-verdict-v05.v1.json", import.meta.url),
  ),
);
const original = JSON.parse(
  readFileSync(
    new URL("../vectors/wimse-receiver-verdict.v1.json", import.meta.url),
  ),
);
const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/wimse-receiver-verdict.v1.schema.json", import.meta.url),
  ),
);
const signatureVectors = JSON.parse(
  readFileSync(
    new URL("../vectors/signature-evidence.v1.json", import.meta.url),
  ),
);
const sigById = Object.fromEntries(signatureVectors.vectors.map((v) => [v.id, v]));

test("v0.5 additive rows match their expected verdicts", () => {
  assert.equal(vectors.vectors.length, 21);
  for (const vector of vectors.vectors) {
    const result = evaluateReceiverVerdict(vector.input);
    assert.equal(result.verdict, vector.expect.verdict, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.effectCount, vector.expect.effectCount, vector.id);
    assert.equal(result.askPerson, vector.expect.askPerson, vector.id);
    assert.equal(result.actionable, vector.expect.actionable, vector.id);
    assert.equal(result.freshness, vector.expect.freshness, vector.id);
    assert.equal(result.signature, vector.expect.signature, vector.id);
    assert.equal(result.effectCount, result.verdict === "ALLOW" ? 1 : 0, vector.id);
    assert.equal(assertNoEffect(result), true, vector.id);
  }
});

test("the original 24 receiver verdict rows keep their verdicts and gain no evidence", () => {
  assert.equal(original.vectors.length, 24);
  for (const vector of original.vectors) {
    const result = evaluateReceiverVerdict(vector.input);
    assert.equal(result.verdict, vector.expect.verdict, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.effectCount, vector.expect.effectCount, vector.id);
    assert.equal(result.signatureEvidence, null, vector.id);
    assert.notEqual(result.freshness, "NOT_YET_VALID", vector.id);
  }
});

test("freshnessState: the window is [validFrom, validUntil) and NOT_YET_VALID is distinct from STALE", () => {
  const evaluatedAt = "2026-12-31T10:00:00Z";
  const validFrom = "2026-12-31T10:00:01Z";
  const validUntil = "2026-12-31T10:05:00Z";
  assert.equal(
    freshnessState({ evaluatedAt, validFrom, validUntil }),
    FRESHNESS.NOT_YET_VALID,
  );
  assert.equal(FRESHNESS.NOT_YET_VALID, "NOT_YET_VALID");
  // at the start instant -> FRESH (inclusive); one ms before -> NOT_YET_VALID
  assert.equal(
    freshnessState({ evaluatedAt: validFrom, validFrom, validUntil }),
    FRESHNESS.FRESH,
  );
  assert.equal(
    freshnessState({
      evaluatedAt: "2026-12-31T10:00:00.999Z",
      validFrom,
      validUntil,
    }),
    FRESHNESS.NOT_YET_VALID,
  );
  // at or past the end -> STALE (exclusive end)
  assert.equal(
    freshnessState({ evaluatedAt: validUntil, validFrom, validUntil }),
    FRESHNESS.STALE,
  );
  // notBefore is an alias for the same start boundary
  assert.equal(
    freshnessState({
      evaluatedAt,
      notBefore: validFrom,
      validUntil,
    }),
    FRESHNESS.NOT_YET_VALID,
  );
  // without a start boundary the behaviour is unchanged
  assert.equal(freshnessState({ evaluatedAt, validUntil }), FRESHNESS.FRESH);
  // malformed, inverted, empty or conflicting boundaries fail closed to UNKNOWN
  assert.equal(
    freshnessState({ evaluatedAt, validFrom: "not-a-date", validUntil }),
    FRESHNESS.UNKNOWN,
  );
  assert.equal(
    freshnessState({ evaluatedAt, validFrom: 12345, validUntil }),
    FRESHNESS.UNKNOWN,
  );
  assert.equal(
    freshnessState({ evaluatedAt, validFrom: "2026-12-31T10:06:00Z", validUntil }),
    FRESHNESS.UNKNOWN,
  );
  assert.equal(
    freshnessState({
      evaluatedAt: "2026-12-31T09:00:00Z",
      validFrom: validUntil,
      validUntil,
    }),
    FRESHNESS.UNKNOWN,
  );
  assert.equal(
    freshnessState({ evaluatedAt, validFrom: validFrom, notBefore: validUntil, validUntil }),
    FRESHNESS.UNKNOWN,
  );
  // a start boundary alone cannot establish freshness
  assert.equal(freshnessState({ evaluatedAt, validFrom }), FRESHNESS.UNKNOWN);
});

test("NOT_YET_VALID is NOT_EVALUABLE with no effect, never ALLOW and never REFUSE by itself", () => {
  const base = {
    securityContext: { provenance: "VERIFIED" },
    delegation: {
      chainComplete: true,
      hops: [{ algorithm: "ML-DSA-65", signatureValid: true }],
    },
    signature: "VALID",
    identity: "MATCH",
    scope: "SATISFIED",
    policy: "PERMITTED",
    freshness: {
      evaluatedAt: "2026-12-31T10:00:00Z",
      validFrom: "2026-12-31T10:00:01Z",
      validUntil: "2026-12-31T10:05:00Z",
    },
  };
  const notYet = evaluateReceiverVerdict(base);
  assert.equal(notYet.verdict, RECEIVER_VERDICT.NOT_EVALUABLE);
  assert.equal(notYet.reason, RECEIVER_REASON.NOT_YET_VALID);
  assert.equal(notYet.effectCount, 0);
  assert.equal(notYet.actionable, false);
  assert.equal(notYet.askPerson, true);
  assert.equal(notYet.freshness, FRESHNESS.NOT_YET_VALID);
  assert.equal(notYet.reasons.includes(RECEIVER_REASON.AUTHORIZED), false);
  assert.equal(notYet.reasons.includes(RECEIVER_REASON.EVIDENCE_STALE), false);

  // A proven mismatch still refuses first (precedence REFUSE > NOT_EVALUABLE).
  const refused = evaluateReceiverVerdict({ ...base, identity: "MISMATCH" });
  assert.equal(refused.verdict, RECEIVER_VERDICT.REFUSE);
  assert.equal(refused.reason, RECEIVER_REASON.IDENTITY_MISMATCH);

  // STALE stays its own state when the window has already ended.
  const stale = evaluateReceiverVerdict({
    ...base,
    freshness: {
      evaluatedAt: "2026-12-31T10:05:00Z",
      validFrom: "2026-12-31T10:00:00Z",
      validUntil: "2026-12-31T10:05:00Z",
    },
  });
  assert.equal(stale.verdict, RECEIVER_VERDICT.STALE);
  assert.equal(stale.reason, RECEIVER_REASON.EVIDENCE_STALE);
});

test("signatureEvidence replaces a signature assertion with a graded result", () => {
  const base = {
    securityContext: { provenance: "VERIFIED" },
    delegation: {
      chainComplete: true,
      hops: [{ algorithm: "ML-DSA-65", signatureValid: true }],
    },
    identity: "MATCH",
    scope: "SATISFIED",
    policy: "PERMITTED",
    freshness: {
      evaluatedAt: "2026-12-31T10:00:00Z",
      validUntil: "2026-12-31T10:05:00Z",
    },
  };
  const valid = sigById["SE-01-valid-receipt"].input;
  const high = sigById["SE-06-high-s-receipt"].input;

  const allowed = evaluateReceiverVerdict({ ...base, signatureEvidence: valid });
  assert.equal(allowed.verdict, "ALLOW");
  assert.equal(allowed.signature, "VALID");
  assert.equal(allowed.signatureEvidence.status, "VALID");
  assert.equal(allowed.signatureEvidence.recoveredAddress, valid.expectedSigner);

  const refused = evaluateReceiverVerdict({ ...base, signatureEvidence: high });
  assert.equal(refused.verdict, "REFUSE");
  assert.equal(refused.reason, "SIGNATURE_INVALID");
  assert.equal(refused.signature, "INVALID");
  assert.equal(refused.signatureEvidence.reason, "SIGNATURE_HIGH_S");

  // Raw evidence with a malformed digest -> UNKNOWN -> NOT_EVALUABLE.
  const unknown = evaluateReceiverVerdict({
    ...base,
    signatureEvidence: {
      digestHex: "0x1234",
      signatureHex: valid.signatureHex,
      expectedSigner: valid.expectedSigner,
    },
  });
  assert.equal(unknown.verdict, "NOT_EVALUABLE");
  assert.equal(unknown.reason, "SIGNATURE_UNKNOWN");
  assert.equal(unknown.signature, "UNKNOWN");

  // A claimed status is never trusted: re-grading a forged VALID object fails.
  const forged = {
    ...gradeSignatureEvidence(high),
    status: "VALID",
    valid: true,
    reason: null,
    reasons: [],
    ercLabel: null,
  };
  const forgedResult = evaluateReceiverVerdict({
    ...base,
    signatureEvidence: forged,
  });
  assert.equal(forgedResult.verdict, "REFUSE");
  assert.equal(forgedResult.signatureEvidence.status, "INVALID");

  // Every graded result round-trips: VALID -> VALID, INVALID -> INVALID,
  // UNKNOWN -> UNKNOWN (an invalid role is not re-read as the receipt default).
  const expectedMap = { VALID: "VALID", INVALID: "INVALID", UNKNOWN: "UNKNOWN" };
  for (const vector of signatureVectors.vectors) {
    const graded = gradeSignatureEvidence(vector.input);
    const wired = evaluateReceiverVerdict({ ...base, signatureEvidence: graded });
    assert.equal(wired.signature, expectedMap[graded.status], vector.id);
    assert.equal(wired.signatureEvidence.status, graded.status, vector.id);
  }
});

test("signature and signatureEvidence conflicts fail closed", () => {
  const base = {
    securityContext: { provenance: "VERIFIED" },
    delegation: {
      chainComplete: true,
      hops: [{ algorithm: "ML-DSA-65", signatureValid: true }],
    },
    identity: "MATCH",
    scope: "SATISFIED",
    policy: "PERMITTED",
    freshness: {
      evaluatedAt: "2026-12-31T10:00:00Z",
      validUntil: "2026-12-31T10:05:00Z",
    },
  };
  const valid = sigById["SE-01-valid-receipt"].input;
  const high = sigById["SE-06-high-s-receipt"].input;
  const unknownEvidence = {
    digestHex: "0x1234",
    signatureHex: valid.signatureHex,
    expectedSigner: valid.expectedSigner,
  };

  const a = evaluateReceiverVerdict({ ...base, signature: "VALID", signatureEvidence: high });
  assert.equal(a.verdict, "REFUSE");
  assert.equal(a.signature, "INVALID");
  const b = evaluateReceiverVerdict({ ...base, signature: "INVALID", signatureEvidence: valid });
  assert.equal(b.verdict, "REFUSE");
  assert.equal(b.signature, "INVALID");
  const c = evaluateReceiverVerdict({ ...base, signature: "VALID", signatureEvidence: unknownEvidence });
  assert.equal(c.verdict, "NOT_EVALUABLE");
  assert.equal(c.reason, "SIGNATURE_UNKNOWN");
  const d = evaluateReceiverVerdict({ ...base, signature: "UNKNOWN", signatureEvidence: valid });
  assert.equal(d.verdict, "ALLOW");
  assert.equal(d.signature, "VALID");
});

test("the updated schema lists every result field, the NOT_YET_VALID freshness and signatureEvidence", () => {
  const sample = evaluateReceiverVerdict(vectors.vectors[0].input);
  assert.deepEqual([...schema.required].sort(), Object.keys(sample).sort());
  assert.equal(schema.required.includes("signatureEvidence"), true);
  assert.equal(
    schema.properties.freshness.enum.includes("NOT_YET_VALID"),
    true,
  );
  assert.deepEqual(
    schema.properties.freshness.enum,
    ["FRESH", "STALE", "NOT_YET_VALID", "UNKNOWN"],
  );
  for (const vector of vectors.vectors) {
    const out = evaluateReceiverVerdict(vector.input);
    assert.equal(
      schema.properties.freshness.enum.includes(out.freshness),
      true,
      vector.id,
    );
    for (const key of schema.required) {
      assert.notEqual(out[key], undefined, `${vector.id}:${key}`);
    }
  }
});

test("evaluateReceiverVerdict stays deterministic and does not mutate its input", () => {
  const input = JSON.parse(
    JSON.stringify(vectors.vectors.find((v) => v.id === "SB-01-valid-signature-evidence").input),
  );
  const snapshot = JSON.stringify(input);
  const a = evaluateReceiverVerdict(input);
  const b = evaluateReceiverVerdict(input);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(input), snapshot);
});
