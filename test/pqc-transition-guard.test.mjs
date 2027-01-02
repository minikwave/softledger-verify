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
  PQC_REFERENCE_DOCS,
  COMPOSITE_SIGNATURE_VERDICT,
  evaluateCompositeSignature,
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

test("RFC 9964 is the fixed ML-DSA JOSE/COSE reference and the drafts stay watched, not fixed", () => {
  assert.equal(PQC_REFERENCE_DOCS.rfc9964.id, "RFC 9964");
  assert.equal(PQC_REFERENCE_DOCS.rfc9964.published, "2026-05");
  assert.equal(PQC_REFERENCE_DOCS.rfc9964.role, "FIXED_REFERENCE");
  assert.deepEqual([...PQC_REFERENCE_DOCS.rfc9964.algorithms], ["ML-DSA-44", "ML-DSA-65", "ML-DSA-87"]);
  assert.match(PQC_REFERENCE_DOCS.rfc9964.url, /rfc-editor\.org\/rfc\/rfc9964\.html$/);
  assert.equal(PQC_REFERENCE_DOCS.coseDilithiumWatch.role, "WATCH_ONLY");
  assert.equal(PQC_REFERENCE_DOCS.coseDilithiumWatch.lastDraftRevision, "11");
  assert.equal(PQC_REFERENCE_DOCS.coseDilithiumWatch.publishedAs, "RFC 9964");
  assert.equal(PQC_REFERENCE_DOCS.joseCompositeSigs07.role, "WATCH_ONLY");
  assert.equal(PQC_REFERENCE_DOCS.joseCompositeSigs07.expires, "2027-05-27");
  assert.equal(PQC_REFERENCE_DOCS.rfc10073.profile, "X.509");
  assert.equal(PQC_REFERENCE_DOCS.rfc10082.profile, "CMS");
  assert.equal(PQC_REFERENCE_DOCS.rfc10073.published, "2026-11");
  assert.equal(PQC_REFERENCE_DOCS.rfc10082.published, "2026-11");
  assert.match(vectors.source.references, /RFC 9964/);
});

test("a composite signature is valid only when both component signatures are VALID", () => {
  assert.equal(vectors.compositeVerdicts.length, 6);
  for (const vector of vectors.compositeVerdicts) {
    const result = evaluateCompositeSignature({
      algorithm: vector.algorithm,
      components: vector.components,
    });
    assert.equal(result.verdict, vector.expect.verdict, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.valid, vector.expect.valid, vector.id);
    assert.equal(result.valid, result.verdict === COMPOSITE_SIGNATURE_VERDICT.VALID, vector.id);
  }
  const oneBad = evaluateCompositeSignature({
    algorithm: "ML-DSA-44-ES256",
    components: [
      { type: "PQ", status: "VALID" },
      { type: "TRADITIONAL", status: "INVALID" },
    ],
  });
  assert.deepEqual(oneBad.failedComponents, ["TRADITIONAL"]);
  const bothUnknown = evaluateCompositeSignature({
    algorithm: "ML-DSA-44-ES256",
    components: [
      { type: "PQ", status: "UNKNOWN" },
      { type: "TRADITIONAL", status: "INVALID" },
    ],
  });
  assert.equal(bothUnknown.verdict, "INVALID");
  assert.equal(evaluateCompositeSignature({}).verdict, "NOT_EVALUABLE");
});
