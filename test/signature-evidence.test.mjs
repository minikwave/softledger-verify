import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import {
  SIGNATURE_EVIDENCE_SCHEMA,
  SIGNATURE_EVIDENCE_STATUS,
  SIGNATURE_REASON,
  SIGNATURE_ROLE,
  SIGNATURE_ERROR_LABEL,
  SECP256K1_N,
  SECP256K1_HALF_N,
  keccak256,
  recoverSignerAddress,
  gradeSignatureEvidence,
} from "../src/signature-evidence.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/signature-evidence.v1.json", import.meta.url)),
);
const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/signature-evidence.v1.schema.json", import.meta.url),
  ),
);
const byId = Object.fromEntries(vectors.vectors.map((v) => [v.id, v]));
const hex = (bytes) => Buffer.from(bytes).toString("hex");

test("signature evidence vectors match every expected field", () => {
  assert.equal(vectors.vectors.length, 27);
  for (const vector of vectors.vectors) {
    const result = gradeSignatureEvidence(vector.input);
    assert.equal(result.schema, SIGNATURE_EVIDENCE_SCHEMA, vector.id);
    assert.equal(result.status, vector.expect.status, vector.id);
    assert.equal(result.valid, vector.expect.valid, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.ercLabel, vector.expect.ercLabel, vector.id);
    for (const key of [
      "recoveredAddress",
      "signerMatched",
      "lowS",
      "signatureBytes",
      "signatureHex",
      "role",
    ]) {
      if (Object.hasOwn(vector.expect, key)) {
        assert.deepEqual(result[key], vector.expect[key], `${vector.id}: ${key}`);
      }
    }
    // Only VALID is true; VALID carries no reason and no error label.
    assert.equal(result.valid, result.status === "VALID", vector.id);
    if (result.status === "VALID") {
      assert.deepEqual(result.reasons, [], vector.id);
      assert.equal(result.reason, null, vector.id);
      assert.equal(result.ercLabel, null, vector.id);
      assert.equal(result.signerMatched, true, vector.id);
      assert.equal(result.lowS, true, vector.id);
    } else {
      assert.notEqual(result.reason, null, vector.id);
      assert.deepEqual(result.reasons, [result.reason], vector.id);
    }
  }
});

test("the result schema lists every field and every reason", () => {
  for (const vector of vectors.vectors) {
    const out = gradeSignatureEvidence(vector.input);
    assert.deepEqual([...schema.required].sort(), Object.keys(out).sort(), vector.id);
    assert.equal(
      schema.properties.status.enum.includes(out.status),
      true,
      vector.id,
    );
    if (out.reason !== null) {
      assert.equal(schema.properties.reason.enum.includes(out.reason), true, vector.id);
    }
    if (out.ercLabel !== null) {
      assert.equal(schema.properties.ercLabel.enum.includes(out.ercLabel), true, vector.id);
    }
  }
  for (const reason of Object.values(SIGNATURE_REASON)) {
    assert.equal(schema.properties.reason.enum.includes(reason), true, reason);
  }
  assert.deepEqual(
    [SIGNATURE_EVIDENCE_STATUS.VALID, SIGNATURE_EVIDENCE_STATUS.INVALID, SIGNATURE_EVIDENCE_STATUS.UNKNOWN],
    ["VALID", "INVALID", "UNKNOWN"],
  );
  assert.equal(SIGNATURE_EVIDENCE_STATUS.INVALID, "INVALID");
  assert.equal(SIGNATURE_EVIDENCE_STATUS.UNKNOWN, "UNKNOWN");
  assert.equal(SIGNATURE_ROLE.RECEIPT, "receipt");
  assert.equal(SIGNATURE_ROLE.ATTESTATION, "attestation");
  assert.equal(SIGNATURE_ERROR_LABEL.InvalidSignature, "InvalidSignature");
  assert.equal(
    SIGNATURE_ERROR_LABEL.ATTESTATION_SIGNATURE_INVALID,
    "ATTESTATION_SIGNATURE_INVALID",
  );
});

test("keccak256 is Ethereum Keccak-256, not SHA3-256", () => {
  assert.equal(
    hex(keccak256("")),
    "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
  );
  assert.equal(
    hex(keccak256("abc")),
    "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45",
  );
  assert.equal(
    hex(keccak256("The quick brown fox jumps over the lazy dog")),
    "4d741b6f1eb29cb2a9b9911c82f56fa8d73b04959d3d9d222895df6c0b28aa15",
  );
  assert.equal(
    hex(keccak256("testing")),
    "5f16f4c7f149ac4f9510d9cf8cf384038ad348b3bcdc01915f95de12df9d1b02",
  );
  // Padding edges: 135 bytes, exactly one rate block (136), two blocks (272).
  assert.equal(
    hex(keccak256(new Uint8Array(135))),
    "29e3704feeca7fb9ba229f0fa04d9b36449cf3ad6e1d85d9cfff3a10df9abc3e",
  );
  assert.equal(
    hex(keccak256(new Uint8Array(136))),
    "3a5912a7c5faa06ee4fe906253e339467a9ce87d533c65be3c15cb231cdb25f9",
  );
  assert.equal(
    hex(keccak256(new Uint8Array(272))),
    "a8005c7a3125b6c3629b4181eca54d18721e41fef639718d205beb00b366ed7d",
  );
  // node:crypto sha3-256 uses different padding and is not keccak-256.
  const sha3Empty = createHash("sha3-256").update("").digest("hex");
  assert.equal(
    sha3Empty,
    "a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a",
  );
  assert.notEqual(hex(keccak256("")), sha3Empty);
  assert.equal(hex(keccak256(new TextEncoder().encode("abc"))), hex(keccak256("abc")));
  assert.throws(() => keccak256(123), TypeError);
});

test("the high-s rows are the n - s, v-flipped forms of the valid signatures", () => {
  const valid = byId["SE-01-valid-receipt"].input.signatureHex;
  const highS = byId["SE-06-high-s-receipt"].input.signatureHex;
  const validAtt = byId["SE-04-valid-attestation"].input.signatureHex;
  const highSAtt = byId["SE-08-high-s-attestation"].input.signatureHex;

  function assertHighSForm(lowHex, highHex) {
    const lo = Buffer.from(lowHex.slice(2), "hex");
    const hi = Buffer.from(highHex.slice(2), "hex");
    assert.equal(lo.length, 65);
    assert.equal(hi.length, 65);
    assert.deepEqual(lo.subarray(0, 32), hi.subarray(0, 32), "same r");
    const sLo = BigInt(`0x${lo.subarray(32, 64).toString("hex")}`);
    const sHi = BigInt(`0x${hi.subarray(32, 64).toString("hex")}`);
    assert.ok(sLo <= SECP256K1_HALF_N);
    assert.ok(sHi > SECP256K1_HALF_N);
    assert.equal(sHi, SECP256K1_N - sLo);
    const vLo = lo[64] >= 27 ? lo[64] - 27 : lo[64];
    const vHi = hi[64] >= 27 ? hi[64] - 27 : hi[64];
    assert.equal(vHi, vLo ^ 1, "v flipped");
  }
  assertHighSForm(valid, highS);
  assertHighSForm(validAtt, highSAtt);
  // A high-s form recovers to the same signer under a plain ecrecover, which
  // is why low-s is a separate rule: the grade is INVALID SIGNATURE_HIGH_S
  // before recovery runs.
  assert.equal(
    gradeSignatureEvidence(byId["SE-06-high-s-receipt"].input).reason,
    SIGNATURE_REASON.SIGNATURE_HIGH_S,
  );
});

test("recoverSignerAddress enforces the same rules and returns the signer", () => {
  const valid = byId["SE-01-valid-receipt"].input;
  const ok = recoverSignerAddress(valid.digestHex, valid.signatureHex);
  assert.equal(ok.address, valid.expectedSigner);
  assert.equal(ok.reason, null);
  assert.equal(ok.lowS, true);

  const high = byId["SE-06-high-s-receipt"].input;
  assert.deepEqual(recoverSignerAddress(high.digestHex, high.signatureHex), {
    address: null,
    reason: SIGNATURE_REASON.SIGNATURE_HIGH_S,
    lowS: false,
  });
  const wrong = byId["SE-05-wrong-signer-receipt"].input;
  assert.equal(
    recoverSignerAddress(wrong.digestHex, wrong.signatureHex).address,
    byId["SE-05-wrong-signer-receipt"].expect.recoveredAddress,
  );
  assert.equal(
    recoverSignerAddress("0x12", valid.signatureHex).reason,
    SIGNATURE_REASON.DIGEST_INVALID,
  );
  assert.equal(
    recoverSignerAddress(valid.digestHex, null).reason,
    SIGNATURE_REASON.SIGNATURE_MISSING,
  );
});

test("tampered and malformed evidence fails closed (never VALID)", () => {
  const valid = byId["SE-01-valid-receipt"].input;
  const base = Buffer.from(valid.signatureHex.slice(2), "hex");

  // Flip one bit in the digest -> recovers another address -> INVALID.
  const flippedDigest = Buffer.from(valid.digestHex.slice(2), "hex");
  flippedDigest[31] ^= 0x01;
  const tamperedDigest = gradeSignatureEvidence({
    ...valid,
    digestHex: `0x${flippedDigest.toString("hex")}`,
  });
  assert.equal(tamperedDigest.status, "INVALID");
  assert.equal(tamperedDigest.valid, false);
  assert.ok(tamperedDigest.reason !== null);

  // One bit changed in r, s or v is never VALID.
  for (const index of [0, 31, 32, 63, 64]) {
    const changed = Buffer.from(base);
    changed[index] ^= 0x80;
    const out = gradeSignatureEvidence({
      ...valid,
      signatureHex: `0x${changed.toString("hex")}`,
    });
    assert.notEqual(out.status, "VALID", `byte ${index}`);
    assert.equal(out.valid, false, `byte ${index}`);
  }

  // A trailing or leading byte is a length failure, not a valid signature.
  assert.equal(
    gradeSignatureEvidence({ ...valid, signatureHex: `${valid.signatureHex}00` }).reason,
    SIGNATURE_REASON.SIGNATURE_LENGTH,
  );
  assert.equal(
    gradeSignatureEvidence({ ...valid, signatureHex: `00${valid.signatureHex.slice(2)}` }).reason,
    SIGNATURE_REASON.SIGNATURE_LENGTH,
  );
  // Non-string and non-object inputs never throw and never pass.
  for (const bad of [undefined, {}, [], 42, { ...valid, signatureHex: 42 }]) {
    const out = gradeSignatureEvidence(bad);
    assert.equal(out.valid, false);
    assert.notEqual(out.status, "VALID");
  }
  assert.equal(gradeSignatureEvidence("x").reason, SIGNATURE_REASON.INPUT_INVALID);
});

test("a wrong role or malformed digest/signer is UNKNOWN, not a verdict on the signature", () => {
  const valid = byId["SE-01-valid-receipt"].input;
  assert.equal(
    gradeSignatureEvidence({ ...valid, role: "evaluator" }).reason,
    SIGNATURE_REASON.ROLE_INVALID,
  );
  assert.equal(
    gradeSignatureEvidence({ ...valid, digestHex: "0x" + "g".repeat(64) }).reason,
    SIGNATURE_REASON.DIGEST_INVALID,
  );
  assert.equal(
    gradeSignatureEvidence({ ...valid, expectedSigner: valid.expectedSigner + "00" }).reason,
    SIGNATURE_REASON.SIGNER_INVALID,
  );
  // UNKNOWN results carry no ERC error label; only INVALID does.
  assert.equal(gradeSignatureEvidence({ ...valid, digestHex: "0x1234" }).ercLabel, null);
});

test("grading is deterministic and does not mutate its input", () => {
  const input = JSON.parse(JSON.stringify(byId["SE-01-valid-receipt"].input));
  const snapshot = JSON.stringify(input);
  const a = gradeSignatureEvidence(input);
  const b = gradeSignatureEvidence(input);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(input), snapshot);
  const frozen = Object.freeze({ ...input });
  assert.equal(gradeSignatureEvidence(frozen).status, "VALID");
});
