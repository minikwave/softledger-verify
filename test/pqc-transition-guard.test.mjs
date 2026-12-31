import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  classicalTransitionStatus,
  classifyAlgorithmFamily,
  classifyCompositeAlgorithm,
  cryptosuiteParameterScope,
  evaluateAlgorithmVisibility,
  NIST_TRANSITION_TIMELINE,
  TRANSITION_STATUS,
  PQC_ALGORITHM_PINS,
  VCWG_QUANTUM_RESISTANT_CRYPTOSUITES,
  JOSE_COMPOSITE_SIGS_DRAFT_07,
} from "../src/pqc-transition-guard.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/pqc-transition-guard.v1.json", import.meta.url)),
);

test("every transition vector matches its expected status, reason and family", () => {
  assert.equal(vectors.vectors.length, 16);
  for (const vector of vectors.vectors) {
    const result = classicalTransitionStatus(vector.input);
    assert.equal(result.status, vector.expect.status, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.family, vector.expect.family, vector.id);
    if (vector.expect.pin) {
      assert.equal(result.pin.parameterSet, vector.expect.pin.parameterSet, vector.id);
      assert.equal(result.pin.cryptosuiteScope, vector.expect.pin.cryptosuiteScope, vector.id);
    }
  }
});

test("the NIST timeline constants pin the dates of 2026-12-30", () => {
  assert.equal(NIST_TRANSITION_TIMELINE.ecUnder384DeprecatedFrom, "2026-12-30");
  assert.equal(NIST_TRANSITION_TIMELINE.ecUnder384DisallowedAfter, "2027-12-31");
  assert.equal(NIST_TRANSITION_TIMELINE.otherQuantumVulnerableDeprecatedAfter, "2028-12-31");
  assert.equal(NIST_TRANSITION_TIMELINE.quantumVulnerableDisallowedAfter, "2032-12-31");
  assert.match(NIST_TRANSITION_TIMELINE.source, /last updated 2026-12-30/);
});

test("EC under 384 is deprecated now; after 2027-12-31 it is disallowed, verifying is legacy use", () => {
  const deprecated = classicalTransitionStatus({
    algorithm: "Ed25519",
    use: "SIGNING",
    evaluatedAt: "2026-12-31T00:00:00Z",
  });
  assert.equal(deprecated.status, TRANSITION_STATUS.DEPRECATED);
  assert.deepEqual(deprecated.nextChange, {
    after: "2027-12-31",
    status: TRANSITION_STATUS.DISALLOWED,
  });

  const verifyLater = classicalTransitionStatus({
    algorithm: "Ed25519",
    use: "VERIFYING",
    evaluatedAt: "2028-01-01T00:00:00Z",
  });
  assert.equal(verifyLater.status, TRANSITION_STATUS.LEGACY_USE_ONLY);

  const deprecatedVerify = classicalTransitionStatus({
    algorithm: "Ed25519",
    use: "VERIFYING",
    evaluatedAt: "2027-06-01T00:00:00Z",
  });
  assert.equal(deprecatedVerify.nextChange.status, TRANSITION_STATUS.LEGACY_USE_ONLY);
});

test("RSA and P-384 follow the 2028 / 2032 dates; missing date fails closed", () => {
  assert.equal(
    classicalTransitionStatus({ algorithm: "P-384", use: "SIGNING", evaluatedAt: "2028-12-31T23:59:59Z" }).status,
    TRANSITION_STATUS.ACCEPTABLE,
  );
  assert.equal(
    classicalTransitionStatus({ algorithm: "P-521", use: "SIGNING", evaluatedAt: "2029-01-01T00:00:00Z" }).status,
    TRANSITION_STATUS.DEPRECATED,
  );
  assert.equal(
    classicalTransitionStatus({ algorithm: "RSA-4096", use: "SIGNING", evaluatedAt: "2033-01-01T00:00:00Z" }).status,
    TRANSITION_STATUS.DISALLOWED,
  );
  assert.equal(
    classicalTransitionStatus({ algorithm: "RSA-2048", use: "VERIFYING", evaluatedAt: "2033-01-01T00:00:00Z" }).status,
    TRANSITION_STATUS.LEGACY_USE_ONLY,
  );
  assert.equal(classicalTransitionStatus({ algorithm: "P-256", use: "SIGNING" }).reason, "EVALUATED_AT_INVALID");
  assert.equal(classicalTransitionStatus({}).reason, "ALGORITHM_MISSING");
  assert.equal(classicalTransitionStatus({ algorithm: "Ed25519", use: "SIGNING", evaluatedAt: "bad" }).status, "UNKNOWN");
});

test("ML-DSA parameter sets are version-pinned and the VCWG cryptosuite scope is stated", () => {
  assert.equal(PQC_ALGORITHM_PINS["ML-DSA-44"].parameterSet, "ML_DSA_44");
  assert.equal(PQC_ALGORITHM_PINS["ML-DSA-65"].cryptosuiteScope, "EDITORS_DRAFT_ONLY");
  assert.equal(cryptosuiteParameterScope("ML-DSA-44"), "PUBLISHED_WD");
  assert.equal(cryptosuiteParameterScope("ML-DSA-65"), "EDITORS_DRAFT_ONLY");
  assert.equal(cryptosuiteParameterScope("ML-DSA-87"), "NOT_NAMED");
  assert.equal(cryptosuiteParameterScope("Ed25519"), "NOT_ML_DSA");
  assert.deepEqual([...VCWG_QUANTUM_RESISTANT_CRYPTOSUITES.publishedWorkingDraft], ["ML-DSA-44"]);
  assert.deepEqual([...VCWG_QUANTUM_RESISTANT_CRYPTOSUITES.editorsDraftOnly], ["ML-DSA-65"]);
});

test("JOSE composite -07 keeps five algorithms and drops ML-DSA-65-Ed25519 / ML-DSA-87-Ed448", () => {
  assert.equal(JOSE_COMPOSITE_SIGS_DRAFT_07.registered.length, 5);
  assert.deepEqual([...JOSE_COMPOSITE_SIGS_DRAFT_07.removed], ["ML-DSA-65-Ed25519", "ML-DSA-87-Ed448"]);
  for (const vector of vectors.composite) {
    assert.equal(classifyCompositeAlgorithm(vector.algorithm).status, vector.expect, vector.id);
  }
  assert.equal(classifyCompositeAlgorithm("").status, "UNKNOWN");
  assert.equal(classifyCompositeAlgorithm("ML-DSA-99-ES256").status, "UNKNOWN");
});

test("algorithm visibility: every hop must name its signature algorithm", () => {
  for (const vector of vectors.visibility) {
    const result = evaluateAlgorithmVisibility(vector.hops);
    assert.equal(result.visible, vector.expect.visible, vector.id);
    assert.deepEqual(result.missingHops, vector.expect.missingHops, vector.id);
  }
  const visible = evaluateAlgorithmVisibility([
    "ML-DSA-44-ES256",
    { algorithm: "ML-DSA-65-ES256" },
  ]);
  assert.deepEqual(visible.algorithms, ["ML-DSA-44-ES256", "ML-DSA-65-ES256"]);
  assert.equal(visible.hopCount, 2);
  assert.equal(evaluateAlgorithmVisibility(null).visible, false);
});

test("algorithm family classification separates composite labels from bare curves", () => {
  assert.equal(classifyAlgorithmFamily("ML-DSA-65-Ed25519"), "COMPOSITE");
  assert.equal(classifyAlgorithmFamily("ML-DSA-44-ES256"), "COMPOSITE");
  assert.equal(classifyAlgorithmFamily("Ed25519"), "EC_UNDER_384");
  assert.equal(classifyAlgorithmFamily("P-384"), "EC_384_OR_LARGER");
  assert.equal(classifyAlgorithmFamily("RSA-2048"), "RSA_OR_DH");
  assert.equal(classifyAlgorithmFamily("ML-DSA-65"), "POST_QUANTUM_ML_DSA");
  assert.equal(classifyAlgorithmFamily("ML-KEM-768"), "POST_QUANTUM_OTHER");
  assert.equal(classifyAlgorithmFamily("BLS12-381"), "UNKNOWN");
});
