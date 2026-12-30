import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  classifyTransaction,
  evaluateSettlementReference,
  parseCaip2,
  decodeBase58,
  isSolanaSignature,
  TRANSACTION_CLASS,
} from "../src/x402-settlement.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/x402-settlement-reference.v1.json", import.meta.url)),
);
const verdictSchema = JSON.parse(
  readFileSync(new URL("../schemas/x402-settlement-verdict.v1.schema.json", import.meta.url)),
);

test("the grader output has exactly the fields of the verdict schema", () => {
  const result = evaluateSettlementReference(vectors.vectors[0].input);
  assert.deepEqual(Object.keys(result).sort(), [...verdictSchema.required].sort());
  assert.equal(result.actionable, false);
});

test("the 12 settlement reference vectors match the grader", () => {
  assert.equal(vectors.vectors.length, 12);
  for (const vector of vectors.vectors) {
    const result = evaluateSettlementReference(vector.input);
    assert.deepEqual(result, vector.expect, `vector ${vector.id}`);
  }
});

test("grounded and pending-clarification rows stay separated", () => {
  const pending = vectors.vectors.filter((v) => v.specStatus === "pending_clarification");
  const grounded = vectors.vectors.filter((v) => v.specStatus !== "pending_clarification");
  assert.equal(pending.length, 6);
  assert.equal(grounded.length, 6);
  for (const v of pending) assert.equal(v.specRef, null);
  for (const v of grounded) assert.equal(typeof v.specRef, "string");
});

test("empty string and blank string are different inputs", () => {
  assert.equal(classifyTransaction(""), TRANSACTION_CLASS.EMPTY);
  assert.equal(classifyTransaction(" "), TRANSACTION_CLASS.BLANK);
  assert.equal(classifyTransaction("\t"), TRANSACTION_CLASS.BLANK);
  assert.equal(classifyTransaction("\n  "), TRANSACTION_CLASS.BLANK);
  assert.equal(classifyTransaction(undefined), TRANSACTION_CLASS.NONCANONICAL);
  assert.notEqual(classifyTransaction(" "), classifyTransaction(""));
});

test("canonical transaction identifiers classify as PRESENT", () => {
  const evmHash = "0x" + "ab".repeat(32);
  assert.equal(classifyTransaction(evmHash), TRANSACTION_CLASS.PRESENT);
  const solanaSignature = "5".repeat(88);
  assert.equal(isSolanaSignature(solanaSignature), true);
  assert.equal(decodeBase58(solanaSignature).length, 64);
  assert.equal(classifyTransaction(solanaSignature), TRANSACTION_CLASS.PRESENT);
  assert.equal(classifyTransaction("0x" + "ab".repeat(31)), TRANSACTION_CLASS.NONCANONICAL);
});

test("CAIP-2 parsing rejects bare prefixes, whitespace and a second colon", () => {
  assert.equal(parseCaip2("solana:").ok, false);
  assert.equal(parseCaip2("eip155:").ok, false);
  assert.equal(parseCaip2("solana:main net").ok, false);
  assert.equal(parseCaip2("solana:mainnet:extra").ok, false);
  assert.deepEqual(parseCaip2("eip155:8453"), {
    ok: true,
    namespace: "eip155",
    reference: "8453",
    knownFamily: true,
  });
  const unknown = parseCaip2("cosmos:cosmoshub-4");
  assert.equal(unknown.ok, true);
  assert.equal(unknown.knownFamily, false);
});

test("reference value and transaction must be byte-equal; nothing is normalized", () => {
  const hashA = "0x" + "11".repeat(32);
  const hashB = "0x" + "22".repeat(32);
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: hashA,
      network: "eip155:8453",
      reference: { type: "tx_hash", value: hashB },
    },
  });
  assert.equal(result.referenceGrade, "malformed");
  assert.equal(result.gradeReason, "reference_transaction_disagreement");
  assert.equal(result.hold, true);
  assert.deepEqual(result.disagreement, { reference: hashB, transaction: hashA });
});

test("omitted reference beside a carried transaction is unknown, not malformed", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "0x" + "33".repeat(32),
      network: "eip155:8453",
    },
  });
  assert.equal(result.referenceGrade, "unknown");
  assert.equal(result.gradeReason, "reference_omitted");
  assert.equal(result.hold, false);
});

test("a network family with no canonical form grades unknown for tx_hash", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "abc",
      network: "cosmos:cosmoshub-4",
      reference: { type: "tx_hash", value: "abc" },
    },
  });
  assert.equal(result.referenceGrade, "unknown");
  assert.equal(result.gradeReason, "canonical_form_undefined");
  assert.equal(result.hold, false);
});

test("tx_hash beside an exactly empty transaction is malformed", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "",
      network: "eip155:8453",
      reference: { type: "tx_hash", value: "0x" + "44".repeat(32) },
    },
  });
  assert.equal(result.referenceGrade, "malformed");
  assert.equal(result.gradeReason, "reference_beside_empty_transaction");
  assert.equal(result.hold, true);
});

test("commitment may sit beside an exactly empty transaction and is accepted", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "",
      network: "eip155:8453",
      reference: { type: "commitment", value: "deadbeef", scheme: "hex8" },
    },
    knownSchemes: { hex8: "^[0-9a-f]{8}$" },
  });
  assert.equal(result.referenceGrade, "accepted");
  assert.equal(result.canonicalRule, "commitment-scheme:hex8");
  assert.deepEqual(result.checkableFields, { scheme: "hex8" });
  assert.equal(result.hold, false);
});

test("commitment with an unknown scheme is unknown, not malformed", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "",
      network: "eip155:8453",
      reference: { type: "commitment", value: "deadbeef", scheme: "unknown-scheme" },
    },
    knownSchemes: { hex8: "^[0-9a-f]{8}$" },
  });
  assert.equal(result.referenceGrade, "unknown");
  assert.equal(result.gradeReason, "unrecognized_scheme");
  assert.equal(result.hold, false);
});

test("clearing_digest requires an algorithm and a non-empty transaction", () => {
  const digest = "0x" + "55".repeat(32);
  const accepted = evaluateSettlementReference({
    response: {
      success: true,
      transaction: digest,
      network: "eip155:8453",
      reference: { type: "clearing_digest", value: digest, algorithm: "sha256" },
    },
    knownAlgorithms: { sha256: "^0x[0-9a-f]{64}$" },
  });
  assert.equal(accepted.referenceGrade, "accepted");
  assert.equal(accepted.canonicalRule, "clearing-digest:sha256");

  const missing = evaluateSettlementReference({
    response: {
      success: true,
      transaction: digest,
      network: "eip155:8453",
      reference: { type: "clearing_digest", value: digest },
    },
    knownAlgorithms: { sha256: "^0x[0-9a-f]{64}$" },
  });
  assert.equal(missing.referenceGrade, "unknown");
  assert.equal(missing.gradeReason, "missing_qualifier");
});

test("psp_reference without an issuer is unknown", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "ref-1",
      network: "eip155:8453",
      reference: { type: "psp_reference", value: "ref-1" },
    },
  });
  assert.equal(result.referenceGrade, "unknown");
  assert.equal(result.gradeReason, "missing_qualifier");
});

test("a valid none reference is a declared absence distinct from an omitted reference", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "",
      network: "eip155:8453",
      reference: { type: "none" },
    },
  });
  assert.equal(result.referenceGrade, "none");
  assert.equal(result.gradeReason, "ok");
  assert.equal(result.hold, false);

  const besideFailed = evaluateSettlementReference({
    response: {
      success: false,
      errorReason: "insufficient_funds",
      transaction: "",
      network: "eip155:8453",
      reference: { type: "none" },
    },
  });
  assert.equal(besideFailed.referenceGrade, "malformed");
  assert.equal(besideFailed.gradeReason, "none_beside_non_settled");
});

test("network disagreement between request and response holds malformed", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "0x" + "66".repeat(32),
      network: "eip155:8453",
      reference: { type: "tx_hash", value: "0x" + "66".repeat(32) },
    },
    request: { network: "eip155:84532" },
  });
  assert.equal(result.referenceGrade, "malformed");
  assert.equal(result.gradeReason, "network_mismatch");
  assert.equal(result.hold, true);
});

test("unknown reference type grades unknown and is never assumed to be tx_hash", () => {
  const result = evaluateSettlementReference({
    response: {
      success: true,
      transaction: "0x" + "77".repeat(32),
      network: "eip155:8453",
      reference: { type: "voucher", value: "x" },
    },
  });
  assert.equal(result.referenceGrade, "unknown");
  assert.equal(result.gradeReason, "unknown_reference_type");
});
