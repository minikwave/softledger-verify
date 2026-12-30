import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  AttemptLedger,
  validateAttemptReceipt,
  RESOLUTION,
  ATTEMPT_RECEIPT_SCHEMA,
} from "../src/wimse-attempt.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/wimse-attempt-receipt.v1.json", import.meta.url)),
);

function project(result, expect) {
  const out = {};
  const receipt = result.receipt ?? null;
  for (const key of Object.keys(expect)) {
    switch (key) {
      case "acceptedNonce":
        out.acceptedNonce =
          result.accepted?.nonce ?? receipt?.accepted?.nonce ?? null;
        break;
      case "presentations":
        out.presentations = (receipt?.presentations ?? []).map((p) => ({
          presentationId: p.presentationId,
          disposition: p.disposition,
        }));
        break;
      case "receiptResolution":
        out.receiptResolution = receipt?.resolution ?? null;
        break;
      case "receiptUseCount":
        out.receiptUseCount = receipt?.useCount ?? null;
        break;
      case "receiptIssuedAt":
        out.receiptIssuedAt = receipt?.issuedAt ?? null;
        break;
      case "receiptValidUntil":
        out.receiptValidUntil = receipt?.validUntil ?? null;
        break;
      default:
        out[key] = result[key];
    }
  }
  return out;
}

test("every attempt vector step matches the reference ledger", () => {
  assert.equal(vectors.vectors.length, 9);
  for (const vector of vectors.vectors) {
    const ledger = new AttemptLedger();
    for (const [index, step] of vector.steps.entries()) {
      const result =
        step.op === "present"
          ? ledger.present(step.input)
          : ledger.resolve(step.input.attemptId, step.input);
      assert.equal(result.ok, true, `${vector.id} step ${index + 1}`);
      assert.deepEqual(
        project(result, step.expect),
        step.expect,
        `${vector.id} step ${index + 1} (${step.op})`,
      );
    }
  }
});

test("every receipt snapshot satisfies the structural invariants", () => {
  const ledger = new AttemptLedger();
  const approval = {
    occurrenceId: "ord-1",
    termsHash: "sha256:t1",
    issuedAt: "2026-12-30T00:00:00Z",
    validUntil: "2026-12-31T00:00:00Z",
  };
  ledger.present({
    attemptId: "a-1",
    presentationId: "p-1",
    nonce: "n-1",
    authority: "confirmed",
    approval,
  });
  ledger.present({
    attemptId: "a-2",
    presentationId: "p-2",
    nonce: "n-2",
    authority: "unknown",
    approval,
  });
  ledger.present({
    attemptId: "a-3",
    presentationId: "p-3",
    nonce: "n-3",
    authority: "withdrawn",
    approval,
  });
  for (const receipt of ledger.receipts()) {
    assert.equal(receipt.schema, ATTEMPT_RECEIPT_SCHEMA);
    assert.deepEqual(validateAttemptReceipt(receipt), [], receipt.attemptId);
  }
});

test("receipt snapshots are immutable copies", () => {
  const ledger = new AttemptLedger();
  ledger.present({
    attemptId: "a-1",
    presentationId: "p-1",
    nonce: "n-1",
    authority: "confirmed",
    approval: {
      occurrenceId: "ord-1",
      termsHash: "sha256:t1",
      issuedAt: "2026-12-30T00:00:00Z",
      validUntil: "2026-12-31T00:00:00Z",
    },
  });
  const receipt = ledger.getReceipt("a-1");
  receipt.resolution = "TAMPERED";
  receipt.presentations.push({ presentationId: "x" });
  const fresh = ledger.getReceipt("a-1");
  assert.equal(fresh.resolution, RESOLUTION.COMMITTED);
  assert.equal(fresh.presentations.length, 1);
});

test("invalid presentations are rejected without creating an attempt", () => {
  const ledger = new AttemptLedger();
  const result = ledger.present({ attemptId: "", presentationId: "", nonce: "" });
  assert.equal(result.ok, false);
  assert.equal(result.error, "invalid_presentation");
  assert.equal(ledger.receipts().length, 0);
});

test("hold never asks the buyer again", () => {
  const ledger = new AttemptLedger();
  const result = ledger.present({
    attemptId: "a-hold",
    presentationId: "p-hold",
    nonce: "n-hold",
    authority: "unknown",
    approval: {
      occurrenceId: "ord-1",
      termsHash: "sha256:t1",
      issuedAt: "2026-12-30T00:00:00Z",
      validUntil: "2026-12-31T00:00:00Z",
    },
  });
  assert.equal(result.resolution, RESOLUTION.HOLD_RECONCILE);
  assert.equal(result.hold, true);
  assert.equal(result.noBuyerReask, true);
  assert.equal(result.useCount, 0);
  assert.equal(result.effectCount, 0);
});
