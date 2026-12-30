import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateExpectedRecipient,
  bindingKeyOf,
  recipientRecordKey,
  sameRecipient,
  assessMethodSpecificState,
  assessPublishedBindings,
  createRecipientRecord,
  MPP_BINDING_CHECK,
  MPP_BINDING_DECISION,
  MPP_CREDENTIAL,
  MPP_FIRST_PAYMENT_POLICY,
} from "../src/mpp-binding.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/mpp-binding.v1.json", import.meta.url), "utf8"),
);

test("every vector row evaluates to its expected decision, reason, basis and credential", () => {
  for (const vector of vectors.vectors) {
    const verdict = evaluateExpectedRecipient(vector.input);
    assert.equal(verdict.decision, vector.expect.decision, vector.id);
    assert.equal(verdict.reason, vector.expect.reason, vector.id);
    assert.equal(verdict.basis, vector.expect.basis, vector.id);
    assert.equal(verdict.firstPayment, vector.expect.firstPayment, vector.id);
    assert.equal(verdict.credential, vector.expect.credential, vector.id);
    assert.equal(
      verdict.payable,
      vector.expect.decision === MPP_BINDING_DECISION.EXPECTED,
      vector.id,
    );
    assert.equal(
      verdict.credential === MPP_CREDENTIAL.PERMITTED,
      verdict.decision === MPP_BINDING_DECISION.EXPECTED,
      vector.id,
    );
  }
});

test("the record key separates realm, payment method and network", () => {
  const base = {
    realm: "https://merchant.example",
    paymentMethod: "evm-charge",
    network: "eip155:8453",
  };
  const key = bindingKeyOf(base);
  assert.equal(typeof key, "string");
  assert.equal(recipientRecordKey(base), key);
  assert.notEqual(key, bindingKeyOf({ ...base, realm: "https://other.example" }));
  assert.notEqual(key, bindingKeyOf({ ...base, paymentMethod: "evm-session" }));
  assert.notEqual(key, bindingKeyOf({ ...base, network: "eip155:1" }));
  assert.equal(bindingKeyOf({ ...base, paymentMethod: "" }), null);
  assert.equal(bindingKeyOf({ realm: base.realm, network: base.network }), null);
});

test("EVM recipients compare case-insensitively; other networks compare exactly", () => {
  assert.equal(
    sameRecipient("0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a", "0x2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A2A", "eip155:8453"),
    true,
  );
  assert.equal(
    sameRecipient("AddrA", "addra", "solana:mainnet"),
    false,
  );
  assert.equal(sameRecipient("", "x", "eip155:1"), false);
});

test("method-specific state compares canonically and detects a proxy implementation swap", () => {
  const recorded = { codeHash: "0xaaaa", implementation: "0x1111" };
  const unchanged = assessMethodSpecificState({
    recorded,
    observed: { completed: true, value: { implementation: "0x1111", codeHash: "0xaaaa" } },
  });
  assert.equal(unchanged.status, MPP_BINDING_CHECK.UNCHANGED);
  assert.equal(unchanged.same, true);

  const swapped = assessMethodSpecificState({
    recorded,
    observed: { completed: true, value: { codeHash: "0xaaaa", implementation: "0x2222" } },
  });
  assert.equal(swapped.status, MPP_BINDING_CHECK.CHANGED);
  assert.equal(swapped.same, false);

  const incomplete = assessMethodSpecificState({
    recorded,
    observed: { completed: false },
  });
  assert.equal(incomplete.status, MPP_BINDING_CHECK.NOT_OBSERVED);
  assert.equal(incomplete.same, null);

  const notRecorded = assessMethodSpecificState({
    recorded: undefined,
    observed: { completed: true, value: recorded },
  });
  assert.equal(notRecorded.status, MPP_BINDING_CHECK.NOT_RECORDED);

  const nonJson = assessMethodSpecificState({
    recorded,
    observed: { completed: true, value: { implementation: () => "changed" } },
  });
  assert.equal(nonJson.status, MPP_BINDING_CHECK.INVALID);
});

test("published records: a record that exists but names another recipient is not a pass", () => {
  const recipient = "0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a";
  const other = "0x3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b";
  const later = assessPublishedBindings({
    recipient,
    network: "eip155:8453",
    observation: { completed: true, records: [{ source: "dns", recipient: other }] },
    requireNamesRecipient: false,
  });
  assert.equal(later.status, MPP_BINDING_CHECK.CONFLICT);

  const firstDifferent = assessPublishedBindings({
    recipient,
    network: "eip155:8453",
    observation: { completed: true, records: [{ source: "dns", recipient: other }] },
    requireNamesRecipient: true,
  });
  assert.equal(firstDifferent.status, MPP_BINDING_CHECK.CONFLICT);

  const firstNames = assessPublishedBindings({
    recipient,
    network: "eip155:8453",
    observation: { completed: true, records: [{ source: "dns", recipient }] },
    requireNamesRecipient: true,
  });
  assert.equal(firstNames.status, MPP_BINDING_CHECK.NAMES_RECIPIENT);

  const firstEmpty = assessPublishedBindings({
    recipient,
    network: "eip155:8453",
    observation: { completed: true, records: [] },
    requireNamesRecipient: true,
  });
  assert.equal(firstEmpty.status, MPP_BINDING_CHECK.NONE_NAMES_RECIPIENT);

  const incomplete = assessPublishedBindings({
    recipient,
    network: "eip155:8453",
    observation: { completed: false },
    requireNamesRecipient: false,
  });
  assert.equal(incomplete.status, MPP_BINDING_CHECK.NOT_LOOKED_UP);

  const malformed = assessPublishedBindings({
    recipient,
    network: "eip155:8453",
    observation: { completed: true, records: [{ recipient: "" }] },
    requireNamesRecipient: false,
  });
  assert.equal(malformed.status, MPP_BINDING_CHECK.INVALID);
});

test("createRecipientRecord round-trips into a later expected evaluation", () => {
  const record = createRecipientRecord({
    realm: "https://merchant.example",
    paymentMethod: "evm-charge",
    network: "eip155:8453",
    recipient: "0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a",
    splitRecipients: ["0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a"],
    methodSpecificState: { codeHash: "0xaaaa", implementation: "0x1111" },
    paymentId: "pay-0001",
    recordedAt: "2026-12-29T10:00:00Z",
  });
  assert.equal(Object.isFrozen(record), true);
  assert.equal(record.key, recipientRecordKey(record));

  const verdict = evaluateExpectedRecipient({
    realm: record.realm,
    paymentMethod: record.paymentMethod,
    network: record.network,
    recipient: record.recipient,
    splitRecipients: ["0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a"],
    priorRecords: [record],
    methodState: { completed: true, value: { implementation: "0x1111", codeHash: "0xaaaa" } },
    publishedBindings: { completed: true, records: [] },
  });
  assert.equal(verdict.decision, MPP_BINDING_DECISION.EXPECTED);
  assert.equal(verdict.matchedPaymentId, "pay-0001");

  assert.throws(() =>
    createRecipientRecord({
      realm: "https://merchant.example",
      paymentMethod: "evm-charge",
      network: "eip155:8453",
      recipient: "0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a",
      methodSpecificState: { codeHash: "0xaaaa" },
      recordedAt: "not-a-time",
    }),
  );
});

test("an unknown or missing first-payment policy fails closed", () => {
  const base = {
    realm: "https://merchant.example",
    paymentMethod: "evm-charge",
    network: "eip155:8453",
    recipient: "0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a",
    priorRecords: [],
  };
  const missing = evaluateExpectedRecipient(base);
  assert.equal(missing.decision, MPP_BINDING_DECISION.NOT_EVALUABLE);
  assert.equal(missing.reason, "FIRST_PAYMENT_POLICY_UNKNOWN");
  assert.equal(missing.credential, MPP_CREDENTIAL.NOT_PERMITTED);

  const withinMissingLimit = evaluateExpectedRecipient({
    ...base,
    firstPaymentPolicy: MPP_FIRST_PAYMENT_POLICY.RECORD_WITHIN_LIMIT,
  });
  assert.equal(withinMissingLimit.decision, MPP_BINDING_DECISION.NOT_EVALUABLE);
  assert.equal(withinMissingLimit.reason, "AMOUNT_NOT_COMPARABLE");

  const badKey = evaluateExpectedRecipient({ ...base, network: "" });
  assert.equal(badKey.decision, MPP_BINDING_DECISION.NOT_EVALUABLE);
  assert.equal(badKey.reason, "BINDING_KEY_INVALID");

  const missingRecipient = evaluateExpectedRecipient({ ...base, recipient: "" });
  assert.equal(missingRecipient.decision, MPP_BINDING_DECISION.NOT_EVALUABLE);
  assert.equal(missingRecipient.reason, "RECIPIENT_MISSING");
});
