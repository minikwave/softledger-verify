import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  evaluateHandoffProfile,
  digestHandoffRequirementTable,
  DEFAULT_HANDOFF_SCENARIOS,
  HANDOFF_REASON,
  HANDOFF_REASON_VERDICT,
  HANDOFF_VERDICT,
} from "../src/handoff-profile.js";

// v0.4.0 receiver-pinned regression rows: the probes that used to pass
// (P2 empty required_fields, P3 narrowed required_fields, P12 record-set
// at_approval, clock alone non-exact/omitted) and the provenance of the
// requirement table.

const clean = () => ({
  scenario: "order_handoff",
  expected_approver_id: "principal-a",
  approval: {
    approver_id: "principal-a",
    given_at: "2026-12-31T10:00:00Z",
    content: { amount: 100, delivery_address: "addr-1" },
  },
  action: {
    content: { amount: 100, delivery_address: "addr-1" },
    performed_at: "2026-12-31T10:05:00Z",
  },
  checked_at: "2026-12-31T10:06:00Z",
  clock: "exact",
});

test("P2: required_fields [] can no longer drop the pinned fields -> NOT_EVALUABLE", () => {
  const record = { ...clean(), required_fields: [] };
  const r = evaluateHandoffProfile(record);
  assert.equal(r.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);
  assert.equal(r.reason, "required_fields_narrowed");
  assert.equal(r.effectCount, 0);
  assert.equal(r.actionable, false);
  assert.deepEqual(r.requiredFields, ["amount", "delivery_address"]);
  assert.deepEqual(r.narrowedFields, ["amount", "delivery_address"]);
  assert.deepEqual(r.missingFields, []);
  assert.deepEqual(r.mismatchedFields, []);
});

test("P3: required_fields [amount] narrows the pinned list -> NOT_EVALUABLE, pinned field still checked", () => {
  const record = { ...clean(), required_fields: ["amount"] };
  record.approval.content = { amount: 100 };
  record.action.content = { amount: 100 };
  const r = evaluateHandoffProfile(record);
  assert.equal(r.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);
  assert.equal(r.reason, "required_fields_narrowed");
  assert.equal(r.effectCount, 0);
  assert.deepEqual(r.requiredFields, ["amount", "delivery_address"]);
  assert.deepEqual(r.narrowedFields, ["delivery_address"]);
  // delivery_address is still required on both sides; absence is reported.
  assert.deepEqual(r.missingFields, [
    { side: "approval", field: "delivery_address" },
    { side: "action", field: "delivery_address" },
  ]);

  // With the pinned field present but different on the two sides, the pinned
  // field refuses even though the record tried to drop it.
  const differing = { ...clean(), required_fields: ["amount"] };
  differing.action.content = { amount: 100, delivery_address: "addr-1" };
  differing.approval.content = { amount: 100, delivery_address: "addr-2" };
  const refused = evaluateHandoffProfile(differing);
  assert.equal(refused.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(refused.reason, "required_field_value_mismatch");
  assert.deepEqual(refused.mismatchedFields, ["delivery_address"]);
  assert.deepEqual(refused.narrowedFields, ["delivery_address"]);
});

test("required_fields is additive: a record may add fields, the effective list is the union", () => {
  const record = { ...clean(), required_fields: ["amount", "delivery_address", "note"] };
  record.approval.content = { ...record.approval.content, note: "gift" };
  record.action.content = { ...record.action.content, note: "gift" };
  const ok = evaluateHandoffProfile(record);
  assert.equal(ok.verdict, HANDOFF_VERDICT.ALLOW);
  assert.deepEqual(ok.requiredFields, ["amount", "delivery_address", "note"]);
  assert.deepEqual(ok.narrowedFields, []);

  record.action.content = { amount: 100, delivery_address: "addr-1" };
  const missing = evaluateHandoffProfile(record);
  assert.equal(missing.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);
  assert.equal(missing.reason, "required_field_missing");
  assert.deepEqual(missing.missingFields, [{ side: "action", field: "note" }]);
});

test("P11: revocation before dispatch under the default receiver policy is REFUSE", () => {
  const record = { ...clean(), revoked_at: "2026-12-31T10:04:00Z" };
  const r = evaluateHandoffProfile(record);
  assert.equal(r.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(r.reason, "authority_revoked_before_dispatch");
  assert.equal(r.revocationPolicy, "at_dispatch");
  assert.equal(r.revocationPolicySource, "default");
  assert.equal(r.authorityCheck, "revoked_before_dispatch");
});

test("P12: a record-set revocation_policy at_approval is ignored (default strict)", () => {
  const record = {
    ...clean(),
    revoked_at: "2026-12-31T10:04:00Z",
    revocation_policy: "at_approval",
  };
  const r = evaluateHandoffProfile(record);
  assert.equal(r.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(r.reason, "authority_revoked_before_dispatch");
  assert.equal(r.revocationPolicy, "at_dispatch");
  assert.equal(r.revocationPolicySource, "default");
  assert.equal(r.authorityCheck, "revoked_before_dispatch");

  // The same hold with the receiver refusing self-issued policy records:
  // the revocation still refuses (REFUSE wins), and the self-issued finding
  // is carried in reasons.
  const refused = evaluateHandoffProfile(record, { recordRevocationPolicy: "refuse" });
  assert.equal(refused.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(refused.reason, "authority_revoked_before_dispatch");
  assert.ok(refused.reasons.includes("revocation_policy_self_issued"));

  // Without a revocation, a record carrying its own policy is rejected outright.
  const selfOnly = evaluateHandoffProfile(
    { ...clean(), revocation_policy: "at_approval" },
    { recordRevocationPolicy: "refuse" },
  );
  assert.equal(selfOnly.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);
  assert.equal(selfOnly.reason, "revocation_policy_self_issued");
  assert.equal(selfOnly.effectCount, 0);
});

test("revocation_policy is a receiver option: at_approval only when the receiver pins it", () => {
  const record = { ...clean(), revoked_at: "2026-12-31T09:00:00Z" };
  // Default strict refuses.
  assert.equal(evaluateHandoffProfile(record).verdict, HANDOFF_VERDICT.REFUSE);

  const atApproval = evaluateHandoffProfile(record, { revocationPolicy: "at_approval" });
  assert.equal(atApproval.verdict, HANDOFF_VERDICT.ALLOW);
  assert.equal(atApproval.revocationPolicy, "at_approval");
  assert.equal(atApproval.revocationPolicySource, "receiver");
  assert.equal(atApproval.authorityCheck, "checked_at_approval");

  const strict = evaluateHandoffProfile(record, { revocationPolicy: "strict" });
  assert.equal(strict.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(strict.revocationPolicy, "at_dispatch");
  assert.equal(strict.revocationPolicySource, "receiver");

  // authority_checked_at on the record never selects at_approval.
  const claim = { ...clean(), revoked_at: "2026-12-31T10:04:00Z", authority_checked_at: "approval" };
  const claimed = evaluateHandoffProfile(claim);
  assert.equal(claimed.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(claimed.revocationPolicy, "at_dispatch");
  assert.equal(claimed.revocationPolicySource, "default");

  // refuse option: a record carrying its own revocation_policy is not evaluable.
  const selfIssued = evaluateHandoffProfile(
    { ...clean(), revocation_policy: "at_dispatch" },
    { recordRevocationPolicy: "refuse" },
  );
  assert.equal(selfIssued.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);
  assert.equal(selfIssued.reason, "revocation_policy_self_issued");
  assert.equal(selfIssued.effectCount, 0);
});

test("clock alone: interval_straddle, holder_only and omitted are NOT_EVALUABLE, never ALLOW", () => {
  const variants = [
    { name: "interval_straddle", clock: "interval_straddle" },
    { name: "holder_only", clock: "holder_only" },
    { name: "omitted", clock: undefined },
    { name: "unknown value", clock: "wall_clock" },
  ];
  for (const variant of variants) {
    const record = clean();
    if (variant.clock === undefined) delete record.clock;
    else record.clock = variant.clock;
    const r = evaluateHandoffProfile(record);
    assert.equal(r.verdict, HANDOFF_VERDICT.NOT_EVALUABLE, variant.name);
    assert.equal(r.reason, "clock_basis_not_proven", variant.name);
    assert.equal(r.effectCount, 0, variant.name);
    assert.equal(r.actionable, false, variant.name);
  }

  const exact = evaluateHandoffProfile(clean());
  assert.equal(exact.verdict, HANDOFF_VERDICT.ALLOW);
  assert.equal(exact.effectCount, 1);
});

test("clock not proven: a sequence can still refuse a late change, but never allows", () => {
  const record = clean();
  record.clock = "interval_straddle";
  record.change_recorded_at = "2026-12-31T10:04:00Z";
  record.change_sequence = 2;
  record.action.sequence = 1;
  const late = evaluateHandoffProfile(record);
  assert.equal(late.verdict, HANDOFF_VERDICT.REFUSE);
  assert.equal(late.reason, "change_recorded_after_action");
  assert.ok(late.reasons.includes("clock_basis_not_proven"));

  const before = clean();
  before.clock = "holder_only";
  before.change_recorded_at = "2026-12-31T10:04:00Z";
  before.change_sequence = 1;
  before.action.sequence = 2;
  const held = evaluateHandoffProfile(before);
  assert.equal(held.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);
  assert.equal(held.changeOrder, "before");
  assert.equal(held.reason, "clock_basis_not_proven");
});

test("requirement table provenance: source and digest on every result", () => {
  const defaultDigest = createHash("sha256")
    .update(
      JSON.stringify({
        order_handoff: { required_fields: ["amount", "delivery_address"] },
        payment_handoff: { required_fields: ["amount", "recipient"] },
      }),
    )
    .digest("hex");

  assert.equal(digestHandoffRequirementTable(), defaultDigest);
  assert.deepEqual(digestHandoffRequirementTable(DEFAULT_HANDOFF_SCENARIOS), defaultDigest);

  const base = evaluateHandoffProfile(clean());
  assert.equal(base.requirementTableSource, "default");
  assert.equal(base.requirementTableDigest, defaultDigest);
  assert.match(base.requirementTableDigest, /^[0-9a-f]{64}$/);

  const custom = { custom_scenario: { required_fields: ["amount", "delivery_address"] } };
  const receiver = evaluateHandoffProfile({ ...clean(), scenario: "custom_scenario" }, { scenarios: custom });
  assert.equal(receiver.verdict, HANDOFF_VERDICT.ALLOW);
  assert.equal(receiver.requirementTableSource, "receiver");
  assert.equal(receiver.requirementTableDigest, digestHandoffRequirementTable(custom));
  assert.notEqual(receiver.requirementTableDigest, defaultDigest);

  // Provenance is still written on the early exits and on a fail-closed catch.
  const unknownField = evaluateHandoffProfile({ ...clean(), extra_field: 1 });
  assert.equal(unknownField.reason, "unknown_field");
  assert.equal(unknownField.requirementTableSource, "default");
  assert.equal(unknownField.requirementTableDigest, defaultDigest);

  const unknownScenario = evaluateHandoffProfile({ ...clean(), scenario: "nope" });
  assert.equal(unknownScenario.reason, "scenario_unknown");
  assert.equal(unknownScenario.requirementTableSource, "default");
  assert.equal(unknownScenario.requirementTableDigest, defaultDigest);

  const hostile = evaluateHandoffProfile({
    get scenario() {
      throw new Error("boom");
    },
  });
  assert.equal(hostile.reason, "evaluation_error");
  assert.equal(hostile.requirementTableSource, "default");
  assert.equal(hostile.requirementTableDigest, defaultDigest);

  // A different pin changes the digest; malformed entries still change it,
  // and key order does not.
  const other = { custom_scenario: { required_fields: ["amount"] } };
  assert.notEqual(digestHandoffRequirementTable(other), digestHandoffRequirementTable(custom));
  assert.notEqual(
    digestHandoffRequirementTable({ a: { required_fields: ["x"] }, b: "bad" }),
    digestHandoffRequirementTable({ a: { required_fields: ["x"] } }),
  );
  assert.equal(
    digestHandoffRequirementTable({ a: { required_fields: ["x"] }, b: { required_fields: ["y"] } }),
    digestHandoffRequirementTable({ b: { required_fields: ["y"] }, a: { required_fields: ["x"] } }),
  );
});

test("every new reason maps to NOT_EVALUABLE and the schema enum lists it", async () => {
  for (const reason of [
    HANDOFF_REASON.REQUIRED_FIELDS_NARROWED,
    HANDOFF_REASON.CLOCK_BASIS_NOT_PROVEN,
    HANDOFF_REASON.REVOCATION_POLICY_SELF_ISSUED,
  ]) {
    assert.equal(HANDOFF_REASON_VERDICT[reason], HANDOFF_VERDICT.NOT_EVALUABLE, reason);
  }
  const { readFileSync } = await import("node:fs");
  const schema = JSON.parse(
    readFileSync(new URL("../schemas/handoff-profile-verdict.v1.schema.json", import.meta.url)),
  );
  for (const reason of Object.values(HANDOFF_REASON)) {
    assert.equal(schema.properties.reason.enum.includes(reason), true, reason);
    assert.equal(schema.properties.reasons.items.enum.includes(reason), true, reason);
  }
  for (const field of ["requirementTableSource", "requirementTableDigest", "narrowedFields", "revocationPolicySource"]) {
    assert.equal(schema.required.includes(field), true, field);
    assert.equal(Object.hasOwn(schema.properties, field), true, field);
  }
});
