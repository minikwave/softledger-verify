import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PQC_INPUT_VALIDATION_SCHEMA,
  ML_KEM_PARAMETER_SETS,
  ML_DSA_PARAMETER_SETS,
  INPUT_CHECK_REASONS,
  validateMlKemEncapsulationKey,
  validateMlKemDecapsulationKey,
  validateMlKemCiphertext,
  validateMlKemDecapsulationInput,
  unpackMlDsaHint,
  validateMlDsaSignature,
} from "../src/pqc-input-validation.js";

const kemVectors = JSON.parse(
  readFileSync(new URL("../vectors/ml-kem-input-validation.v1.json", import.meta.url)),
);
const dsaVectors = JSON.parse(
  readFileSync(new URL("../vectors/ml-dsa-signature-validation.v1.json", import.meta.url)),
);

const kemValidators = {
  encapsulationKey: validateMlKemEncapsulationKey,
  decapsulationKey: validateMlKemDecapsulationKey,
  ciphertext: validateMlKemCiphertext,
};

test("ML-KEM negative vectors: each invalid input is rejected with its one reason and valid controls pass", () => {
  assert.equal(kemVectors.schema, "softledger-verify.pqc-input-validation-vector.v1");
  assert.equal(kemVectors.vectors.length, 12);
  for (const vector of kemVectors.vectors) {
    const result = kemValidators[vector.check](vector.parameterSet, vector.input);
    assert.equal(result.valid, vector.expect.valid, vector.id);
    if (vector.expect.reason === null) {
      assert.deepEqual(result.reasons, [], vector.id);
    } else {
      assert.deepEqual(result.reasons, [vector.expect.reason], vector.id);
    }
    assert.equal(result.schema, PQC_INPUT_VALIDATION_SCHEMA, vector.id);
  }
  const invalid = kemVectors.vectors.filter((v) => !v.expect.valid).length;
  assert.equal(invalid, 8);
});

test("ML-KEM encapsulation key modulus check locates the first out-of-range coefficient", () => {
  const vector = kemVectors.vectors.find((v) => v.id === "MK-02");
  const result = validateMlKemEncapsulationKey(vector.parameterSet, vector.input);
  assert.equal(result.checks.modulus.ok, false);
  assert.equal(result.checks.modulus.q, 3329);
  assert.equal(result.checks.modulus.firstBadValue, 3329);
  assert.equal(result.checks.modulus.checkedCoefficients, 768);
  const boundary = kemVectors.vectors.find((v) => v.id === "MK-06");
  const ok = validateMlKemEncapsulationKey(boundary.parameterSet, boundary.input);
  assert.equal(ok.checks.modulus.ok, true);
  assert.equal(ok.checks.modulus.firstBadIndex, null);
});

test("ML-KEM decapsulation input check combines ciphertext length and decapsulation key length / hash", () => {
  const validDk = kemVectors.vectors.find((v) => v.id === "MK-07").input;
  const badCt = kemVectors.vectors.find((v) => v.id === "MK-10").input;
  const badDk = kemVectors.vectors.find((v) => v.id === "MK-08").input;
  const validCt = "00".repeat(ML_KEM_PARAMETER_SETS["ML-KEM-768"].ctLength);

  const ok = validateMlKemDecapsulationInput("ML-KEM-768", {
    decapsulationKey: validDk,
    ciphertext: validCt,
  });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.reasons, []);

  const wrongCt = validateMlKemDecapsulationInput("ML-KEM-768", {
    decapsulationKey: validDk,
    ciphertext: badCt,
  });
  assert.equal(wrongCt.valid, false);
  assert.deepEqual(wrongCt.reasons, ["CIPHERTEXT_LENGTH"]);

  const wrongHash = validateMlKemDecapsulationInput("ML-KEM-768", {
    decapsulationKey: badDk,
    ciphertext: validCt,
  });
  assert.equal(wrongHash.valid, false);
  assert.deepEqual(wrongHash.reasons, ["DK_HASH"]);
  assert.equal(wrongHash.checks.decapsulationKey.hash.hashAlgorithm, "SHA3-256");
});

test("unknown parameter set and malformed hex fail closed", () => {
  assert.equal(validateMlKemEncapsulationKey("ML-KEM-999", "00").reasons[0], INPUT_CHECK_REASONS.PARAMETER_SET_UNKNOWN);
  assert.equal(validateMlKemCiphertext("ML-KEM-768", "zz").reasons[0], INPUT_CHECK_REASONS.INPUT_INVALID);
  assert.equal(validateMlDsaSignature("ML-DSA-999", "00").reasons[0], INPUT_CHECK_REASONS.PARAMETER_SET_UNKNOWN);
  assert.equal(validateMlDsaSignature("ML-DSA-44", new Uint8Array(0)).reasons[0], INPUT_CHECK_REASONS.SIGNATURE_LENGTH);
});

test("ML-DSA negative vectors: length, norm bound, hint weight / ordering / padding and valid controls", () => {
  assert.equal(dsaVectors.vectors.length, 12);
  for (const vector of dsaVectors.vectors) {
    const result = validateMlDsaSignature(vector.parameterSet, vector.input);
    assert.equal(result.valid, vector.expect.valid, vector.id);
    if (vector.expect.reason === null) {
      assert.deepEqual(result.reasons, [], vector.id);
    } else {
      assert.deepEqual(result.reasons, [vector.expect.reason], vector.id);
    }
  }
  const invalid = dsaVectors.vectors.filter((v) => !v.expect.valid);
  assert.equal(invalid.length, 8);
  const reasons = new Set(invalid.map((v) => v.expect.reason));
  assert.deepEqual(
    [...reasons].sort(),
    ["HINT_ORDERING", "HINT_PADDING", "HINT_WEIGHT", "NORM_BOUND", "SIGNATURE_LENGTH"],
  );
});

test("ML-DSA norm bound is strict: gamma1 - beta fails and gamma1 - beta - 1 passes", () => {
  const atBound = dsaVectors.vectors.find((v) => v.id === "DS-02");
  const below = dsaVectors.vectors.find((v) => v.id === "DS-03");
  const rAt = validateMlDsaSignature(atBound.parameterSet, atBound.input);
  const rBelow = validateMlDsaSignature(below.parameterSet, below.input);
  assert.equal(rAt.checks.normBound.limit, 130994);
  assert.equal(rAt.checks.normBound.maxAbs, 130994);
  assert.equal(rAt.checks.normBound.ok, false);
  assert.equal(rAt.checks.normBound.firstBadIndex, 5);
  assert.equal(rBelow.checks.normBound.maxAbs, 130993);
  assert.equal(rBelow.checks.normBound.ok, true);
  assert.equal(rAt.checks.normBound.coefficientCount, 1024);
});

test("ML-DSA hint unpack (Algorithm 21): ordering, weight and padding are separate failures", () => {
  const repeated = unpackMlDsaHint(new Uint8Array(84).fill(0), 80, 4);
  assert.equal(repeated.decoded, true);
  assert.equal(repeated.hint.weight, 0);

  const ordering = new Uint8Array(84);
  ordering[0] = 5;
  ordering[1] = 5;
  ordering[80] = 2;
  ordering[81] = 2;
  ordering[82] = 2;
  ordering[83] = 2;
  assert.deepEqual(unpackMlDsaHint(ordering, 80, 4).reasons, ["HINT_ORDERING"]);

  const weight = new Uint8Array(84);
  weight[83] = 81;
  assert.deepEqual(unpackMlDsaHint(weight, 80, 4).reasons, ["HINT_WEIGHT"]);

  const padding = new Uint8Array(84);
  padding[0] = 7;
  padding[50] = 9;
  padding[80] = 1;
  padding[81] = 1;
  padding[82] = 1;
  padding[83] = 1;
  assert.deepEqual(unpackMlDsaHint(padding, 80, 4).reasons, ["HINT_PADDING"]);
  assert.equal(unpackMlDsaHint(new Uint8Array(10), 80, 4).decoded, false);
});

test("parameter tables pin the FIPS 203 / FIPS 204 sizes and bounds", () => {
  assert.deepEqual(Object.keys(ML_KEM_PARAMETER_SETS), ["ML-KEM-512", "ML-KEM-768", "ML-KEM-1024"]);
  assert.equal(ML_KEM_PARAMETER_SETS["ML-KEM-512"].ekLength, 800);
  assert.equal(ML_KEM_PARAMETER_SETS["ML-KEM-768"].dkLength, 2400);
  assert.equal(ML_KEM_PARAMETER_SETS["ML-KEM-1024"].ctLength, 1568);
  assert.equal(ML_DSA_PARAMETER_SETS["ML-DSA-44"].signatureLength, 2420);
  assert.equal(ML_DSA_PARAMETER_SETS["ML-DSA-65"].signatureLength, 3309);
  assert.equal(ML_DSA_PARAMETER_SETS["ML-DSA-87"].signatureLength, 4627);
  assert.equal(ML_DSA_PARAMETER_SETS["ML-DSA-44"].gamma1 - ML_DSA_PARAMETER_SETS["ML-DSA-44"].beta, 130994);
  assert.equal(ML_DSA_PARAMETER_SETS["ML-DSA-65"].beta, 196);
  assert.equal(ML_DSA_PARAMETER_SETS["ML-DSA-87"].omega, 75);
});

test("vector files cite FIPS 203/204, the ACVP drafts and ePrint 2026/3388", () => {
  assert.match(kemVectors.source.standard, /FIPS 203/);
  assert.match(kemVectors.source.acvp, /draft-celi-acvp-ml-kem-01/);
  assert.match(kemVectors.source.acvp, /FIPS203-tr1/);
  assert.match(kemVectors.source.analysis, /2026\/3388/);
  assert.match(dsaVectors.source.standard, /FIPS 204/);
  assert.match(dsaVectors.source.acvp, /draft-celi-acvp-ml-dsa-01/);
  assert.match(dsaVectors.source.analysis, /CVE-2026-24850/);
});
