import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import {
  evaluateCrossChainReceipt,
  validateCrossChainReceipt,
  crossChainReceiptPayloadHash,
  CROSS_CHAIN_RECEIPT_HASH_DOMAIN,
  CROSS_CHAIN_VERDICT,
  CROSS_CHAIN_REASON,
  ANCHOR_AGREEMENT,
} from "../src/cross-chain-receipt.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/cross-chain-receipt.v1.json", import.meta.url)),
);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function setPath(target, dottedPath, value) {
  const parts = dottedPath.split(".");
  let cur = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    cur = cur[parts[i]];
  }
  cur[parts.at(-1)] = clone(value);
}

function fillHashTokens(value, hash) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      value[i] = fillHashTokens(v, hash);
    });
    return value;
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      value[key] = fillHashTokens(value[key], hash);
    }
    return value;
  }
  return value === "@receiptPayloadHash" ? hash : value;
}

function receiptFor(vector) {
  const receipt = clone(vectors.base);
  for (const [path, value] of Object.entries(vector.set ?? {})) {
    setPath(receipt, path, value);
  }
  const payloadHash = crossChainReceiptPayloadHash(receipt);
  return fillHashTokens(receipt, payloadHash);
}

test("cross-chain receipt vectors: verdict ladder is fail-closed", () => {
  for (const vector of vectors.vectors) {
    const receipt = receiptFor(vector);
    if (vector.expect.verdict !== "NOT_EVALUABLE") {
      assert.deepEqual(validateCrossChainReceipt(receipt), [], `${vector.id}: shape`);
    }
    const verdict = evaluateCrossChainReceipt(receipt);
    assert.equal(verdict.verdict, vector.expect.verdict, vector.id);
    assert.equal(verdict.settled, vector.expect.settled, vector.id);
    assert.equal(verdict.hold, vector.expect.hold, vector.id);
    if (vector.expect.reason === null) {
      assert.deepEqual(verdict.reasons, [], vector.id);
    } else {
      assert.ok(verdict.reasons.includes(vector.expect.reason), `${vector.id}: ${verdict.reasons.join(",")}`);
    }
    assert.equal(verdict.actionable, false, vector.id);
    assert.equal(verdict.fundMovementByEvidenceChain, 0, vector.id);
    assert.equal(verdict.crossChainAssetTransferClaimed, false, vector.id);
    if (verdict.verdict === "NOT_EVALUABLE") {
      assert.equal(verdict.receiptPayloadHash, null, vector.id);
    } else {
      assert.match(verdict.receiptPayloadHash, /^[0-9a-f]{64}$/, vector.id);
    }
  }
});

test("anchor agreement is reported separately from the execution leg", () => {
  const withAnchor = vectors.vectors.find((v) => v.id === "official-usdc-matching-anchor-settles");
  const settled = evaluateCrossChainReceipt(receiptFor(withAnchor));
  assert.equal(settled.evidenceAgreement.anchor, ANCHOR_AGREEMENT.MATCH);
  assert.equal(settled.verdict, CROSS_CHAIN_VERDICT.SETTLED);

  const withoutAnchor = vectors.vectors.find((v) => v.id === "official-usdc-no-anchor-reconciles");
  const reconciled = evaluateCrossChainReceipt(receiptFor(withoutAnchor));
  assert.equal(reconciled.evidenceAgreement.anchor, ANCHOR_AGREEMENT.ABSENT);
  assert.equal(reconciled.verdict, CROSS_CHAIN_VERDICT.RECONCILED);
});

test("INDETERMINATE is HOLD and never FAILED", () => {
  const vector = vectors.vectors.find((v) => v.id === "indeterminate-finality-holds-not-failed");
  const verdict = evaluateCrossChainReceipt(receiptFor(vector));
  assert.equal(verdict.verdict, "HOLD");
  assert.equal(verdict.verdict, CROSS_CHAIN_VERDICT.HOLD);
  assert.ok(verdict.reasons.includes(CROSS_CHAIN_REASON.FINALITY_INDETERMINATE));
  assert.notEqual(verdict.verdict, CROSS_CHAIN_VERDICT.FAILED);
});

test("the payload hash is a domain-separated sha256 that ignores the anchor leg", () => {
  const base = clone(vectors.base);
  const hash = crossChainReceiptPayloadHash(base);
  assert.match(hash, /^[0-9a-f]{64}$/);
  const canonicalize = (value) => {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (value && typeof value === "object") {
      const out = {};
      for (const key of Object.keys(value).sort()) {
        if (value[key] !== undefined) out[key] = canonicalize(value[key]);
      }
      return out;
    }
    return value;
  };
  const payload = canonicalize({
    schema: base.schema,
    receiptId: base.receiptId,
    intentId: base.intentId,
    execution: base.execution,
    settlement: base.settlement ?? null,
    fundMovementByEvidenceChain: base.fundMovementByEvidenceChain,
    crossChainAssetTransferClaimed: base.crossChainAssetTransferClaimed,
  });
  assert.equal(
    hash,
    createHash("sha256")
      .update(`${CROSS_CHAIN_RECEIPT_HASH_DOMAIN}:${JSON.stringify(payload)}`)
      .digest("hex"),
  );
  const withAnchor = { ...clone(base), anchor: { network: "x", anchoredPayloadHash: "0".repeat(64) } };
  assert.equal(crossChainReceiptPayloadHash(withAnchor), hash);
  const changed = clone(base);
  changed.execution.transfer.amountMinor = "10000001";
  assert.notEqual(crossChainReceiptPayloadHash(changed), hash);
});

test("shape errors are NOT_EVALUABLE and never settle", () => {
  const bad = clone(vectors.base);
  bad.execution.transfer.amountMinor = "1.5";
  const verdict = evaluateCrossChainReceipt(bad);
  assert.equal(verdict.verdict, CROSS_CHAIN_VERDICT.NOT_EVALUABLE);
  assert.equal(verdict.settled, false);
  assert.ok(verdict.reasons.includes("transfer_amountMinor_invalid"));
  assert.equal(verdict.receiptPayloadHash, null);
  assert.equal(evaluateCrossChainReceipt(null).verdict, CROSS_CHAIN_VERDICT.NOT_EVALUABLE);
});
