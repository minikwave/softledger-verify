import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateHandoffProfile,
  parseHandoffInstant,
  assertNoHandoffEffect,
  summarizeHandoffVerdicts,
  HANDOFF_PROFILE_SCHEMA,
  HANDOFF_VERDICT,
  HANDOFF_VERDICTS,
  HANDOFF_REASON,
  HANDOFF_REASON_VERDICT,
  DEFAULT_HANDOFF_SCENARIOS,
} from "../src/handoff-profile.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/handoff-profile.v1.json", import.meta.url)),
);

const EXPECT_KEYS = [
  "verdict",
  "reason",
  "effectCount",
  "askPerson",
  "reconfirmRequired",
  "approverStatus",
  "governingApproval",
  "changeOrder",
  "authorityCheck",
  "revocationPolicy",
  "reconfirmed",
  "unknownFields",
  "missingFields",
  "mismatchedFields",
  "requiredFields",
  "reasons",
];

test("every handoff profile vector matches its expected verdict, reason and detail", () => {
  assert.equal(vectors.vectors.length, 64);
  for (const vector of vectors.vectors) {
    const result = evaluateHandoffProfile(vector.input, vector.options);
    for (const key of EXPECT_KEYS) {
      if (Object.hasOwn(vector.expect, key)) {
        assert.deepEqual(result[key], vector.expect[key], `${vector.id}:${key}`);
      }
    }
    assert.equal(result.schema, HANDOFF_PROFILE_SCHEMA, vector.id);
    assert.equal(assertNoHandoffEffect(result), true, vector.id);
  }
});

test("the vectors cover every verdict and every group", () => {
  const verdicts = new Set(vectors.vectors.map((v) => v.expect.verdict));
  assert.deepEqual([...verdicts].sort(), [...HANDOFF_VERDICTS].sort());
  const groups = new Set(vectors.vectors.map((v) => v.group));
  for (const group of [
    "baseline",
    "approver_id",
    "required_fields",
    "scenario",
    "closed_shape",
    "change_record",
    "authority",
    "conflict",
    "precedence",
    "robustness",
  ]) {
    assert.equal(groups.has(group), true, group);
  }
});

test("every reason code maps to exactly one verdict, and each vector's reason agrees", () => {
  const reasons = Object.values(HANDOFF_REASON);
  assert.equal(new Set(reasons).size, reasons.length);
  for (const reason of reasons) {
    assert.equal(Object.hasOwn(HANDOFF_REASON_VERDICT, reason), true, reason);
    assert.equal(HANDOFF_VERDICTS.includes(HANDOFF_REASON_VERDICT[reason]), true, reason);
  }
  for (const vector of vectors.vectors) {
    const result = evaluateHandoffProfile(vector.input, vector.options);
    assert.equal(HANDOFF_REASON_VERDICT[result.reason], result.verdict, vector.id);
    assert.equal(result.reasons[0], result.reason, vector.id);
    assert.equal(result.reasons.includes(result.reason), true, vector.id);
  }
});

test("ALLOW is the only state with an effect; the other three ask a person or refuse", () => {
  const allow = evaluateHandoffProfile(vectors.vectors[0].input);
  assert.equal(allow.verdict, "ALLOW");
  assert.equal(allow.effect, "ONE");
  assert.equal(allow.effectCount, 1);
  assert.equal(allow.actionable, true);
  assert.equal(allow.askPerson, false);
  assert.equal(allow.reconfirmRequired, false);

  for (const vector of vectors.vectors) {
    const result = evaluateHandoffProfile(vector.input, vector.options);
    if (result.verdict === "ALLOW") {
      assert.equal(result.effectCount, 1, vector.id);
      assert.equal(result.effect, "ONE", vector.id);
      assert.equal(result.actionable, true, vector.id);
      assert.equal(result.askPerson, false, vector.id);
      assert.deepEqual(result.reasons, [HANDOFF_REASON.APPROVED], vector.id);
    } else {
      assert.equal(result.effectCount, 0, vector.id);
      assert.equal(result.effect, "NONE", vector.id);
      assert.equal(result.actionable, false, vector.id);
      assert.equal(result.reasons.includes(HANDOFF_REASON.APPROVED), false, vector.id);
    }
  }

  assert.throws(() => assertNoHandoffEffect({ verdict: "REFUSE", effectCount: 1 }));
  assert.throws(() => assertNoHandoffEffect({ verdict: "NOT_EVALUABLE", effectCount: 1 }));
  assert.throws(() => assertNoHandoffEffect({ verdict: "HOLD_RECONFIRM", effectCount: 1 }));
});

test("approver_id: missing evidence is NOT_EVALUABLE, a different account is REFUSE", () => {
  const base = vectors.vectors[0].input;
  const missing = evaluateHandoffProfile({
    ...base,
    approval: { ...base.approval, approver_id: null },
  });
  assert.equal(missing.verdict, "NOT_EVALUABLE");
  assert.equal(missing.reason, "approver_id_missing");
  assert.equal(missing.approverStatus, "missing");

  const mismatch = evaluateHandoffProfile({
    ...base,
    approval: { ...base.approval, approver_id: "acct:stranger-1" },
  });
  assert.equal(mismatch.verdict, "REFUSE");
  assert.equal(mismatch.reason, "approver_mismatch");
  assert.equal(mismatch.approverStatus, "mismatch");

  // Absence on the approval is not covered by the expected approver's name.
  const unnamed = evaluateHandoffProfile({
    ...base,
    approval: { ...base.approval, approver_id: undefined },
  });
  assert.equal(unnamed.reason, "approver_id_missing");
});

test("required_fields: both sides are checked and absence agreeing with absence is not evidence", () => {
  const base = vectors.vectors[0].input;
  const strip = (content) => {
    const copy = { ...content };
    delete copy.delivery_address;
    return copy;
  };
  const both = evaluateHandoffProfile({
    ...base,
    approval: { ...base.approval, content: strip(base.approval.content) },
    action: { ...base.action, content: strip(base.action.content) },
  });
  assert.equal(both.verdict, "NOT_EVALUABLE");
  assert.equal(both.reason, "required_field_missing");
  assert.deepEqual(both.missingFields, [
    { side: "approval", field: "delivery_address" },
    { side: "action", field: "delivery_address" },
  ]);
});

test("unknown scenario and malformed records resolve to NOT_EVALUABLE, never throw", () => {
  const malformed = [null, undefined, 42, "order_handoff", [], [1, 2, 3], true];
  for (const input of malformed) {
    const result = evaluateHandoffProfile(input);
    assert.equal(result.verdict, "NOT_EVALUABLE");
    assert.equal(result.reason, "scenario_unknown");
    assert.equal(result.effectCount, 0);
  }
  const hostile = {
    get scenario() {
      throw new Error("boom");
    },
  };
  const caught = evaluateHandoffProfile(hostile);
  assert.equal(caught.verdict, "NOT_EVALUABLE");
  assert.equal(caught.reason, "evaluation_error");
  assert.equal(caught.effectCount, 0);
  assert.equal(assertNoHandoffEffect(caught), true);
});

test("the closed shape reports unknown paths at every level; closed:false only reports them", () => {
  const base = vectors.vectors[0].input;
  const withUnknowns = {
    ...base,
    extra: true,
    approval: { ...base.approval, extra: 1 },
    action: { ...base.action, extra: 2 },
    reconfirmation: { approver_id: "acct:customer-1", content: base.action.content, extra: 3 },
    later_approvals: [{ approver_id: "acct:customer-1", content: base.action.content, extra: 4 }],
  };
  const closed = evaluateHandoffProfile(withUnknowns);
  assert.equal(closed.closed, true);
  assert.equal(closed.verdict, "NOT_EVALUABLE");
  assert.equal(closed.reason, "unknown_field");
  assert.deepEqual(closed.unknownFields, [
    "extra",
    "approval.extra",
    "action.extra",
    "reconfirmation.extra",
    "later_approvals[0].extra",
  ]);

  const open = evaluateHandoffProfile(withUnknowns, { closed: false });
  assert.equal(open.closed, false);
  assert.equal(open.verdict, "ALLOW");
  assert.deepEqual(open.unknownFields, closed.unknownFields);
});

test("HOLD_RECONFIRM is its own state, distinct from NOT_EVALUABLE", () => {
  const base = vectors.vectors[0].input;
  const confirmContent = { amount: 49, delivery_address: "80 Harbour Road" };
  const hold = evaluateHandoffProfile({
    ...base,
    later_approvals: [{ approver_id: null, given_at: "2026-12-30T12:05:00Z", content: confirmContent }],
  });
  assert.equal(hold.verdict, "HOLD_RECONFIRM");
  assert.equal(hold.reason, "conflicting_unattributed_approval");
  assert.equal(hold.reconfirmRequired, true);
  assert.equal(hold.askPerson, true);
  assert.equal(hold.effectCount, 0);
  assert.notEqual(hold.verdict, HANDOFF_VERDICT.NOT_EVALUABLE);

  const missing = evaluateHandoffProfile({ ...base, approval: { ...base.approval, approver_id: null } });
  assert.equal(missing.askPerson, true);
  assert.equal(missing.reconfirmRequired, false);
});

test("precedence: REFUSE > HOLD_RECONFIRM > NOT_EVALUABLE > ALLOW", () => {
  const base = vectors.vectors[0].input;
  const moved = { amount: 49, delivery_address: "80 Harbour Road" };

  // HOLD_RECONFIRM over NOT_EVALUABLE: conflict plus a missing required field.
  const conflictAndMissing = evaluateHandoffProfile({
    ...base,
    action: { ...base.action, content: { amount: 49 } },
    later_approvals: [{ approver_id: null, given_at: "2026-12-30T12:05:00Z", content: moved }],
  });
  assert.equal(conflictAndMissing.verdict, "HOLD_RECONFIRM");
  assert.equal(conflictAndMissing.reason, "conflicting_unattributed_approval");
  assert.deepEqual(conflictAndMissing.reasons, [
    "conflicting_unattributed_approval",
    "required_field_missing",
  ]);

  // REFUSE over HOLD_RECONFIRM: conflict plus a revoked authority before dispatch.
  const conflictAndRevoked = evaluateHandoffProfile({
    ...base,
    later_approvals: [{ approver_id: null, given_at: "2026-12-30T12:05:00Z", content: moved }],
    revocation_policy: "at_dispatch",
    revoked_at: "2026-12-30T12:06:00Z",
  });
  assert.equal(conflictAndRevoked.verdict, "REFUSE");
  assert.equal(conflictAndRevoked.reason, "authority_revoked_before_dispatch");
  assert.equal(conflictAndRevoked.reconfirmRequired, false);
  assert.deepEqual(conflictAndRevoked.reasons, [
    "authority_revoked_before_dispatch",
    "conflicting_unattributed_approval",
  ]);

  // REFUSE over NOT_EVALUABLE: wrong approver plus a missing field.
  const mismatchAndMissing = evaluateHandoffProfile({
    ...base,
    approval: { ...base.approval, approver_id: "acct:stranger-1" },
    action: { ...base.action, content: { amount: 49 } },
  });
  assert.equal(mismatchAndMissing.verdict, "REFUSE");
  assert.equal(mismatchAndMissing.reason, "approver_mismatch");
});

test("time: explicit offsets only; same-second and non-exact clocks need a sequence", () => {
  assert.equal(parseHandoffInstant("2026-12-30T12:08:00Z"), Date.parse("2026-12-30T12:08:00Z"));
  assert.equal(
    parseHandoffInstant("2026-12-30T21:08:00+09:00"),
    Date.parse("2026-12-30T12:08:00Z"),
  );
  assert.equal(parseHandoffInstant("2026-12-30T12:08:00.250Z"), Date.parse("2026-12-30T12:08:00.250Z"));
  assert.equal(parseHandoffInstant("2026-12-30T12:08:00"), null);
  assert.equal(parseHandoffInstant("2026-12-30"), null);
  assert.equal(parseHandoffInstant("2026-12-30T12:08:00+0900"), null);
  assert.equal(parseHandoffInstant("not a time"), null);
  assert.equal(parseHandoffInstant(12345), null);
  assert.equal(parseHandoffInstant(null), null);
});

test("the scenario table: defaults stay closed unless the caller declares its own", () => {
  assert.deepEqual(Object.keys(DEFAULT_HANDOFF_SCENARIOS).sort(), ["order_handoff", "payment_handoff"]);

  const base = vectors.vectors[0].input;
  // A caller-supplied table replaces the defaults: order_handoff is now unknown.
  const replaced = evaluateHandoffProfile(base, {
    scenarios: { refund_handoff: { required_fields: ["amount"] } },
  });
  assert.equal(replaced.verdict, "NOT_EVALUABLE");
  assert.equal(replaced.reason, "scenario_unknown");

  // A malformed scenario declaration is unknown, not a throw.
  const malformed = evaluateHandoffProfile(
    { ...base, scenario: "bad" },
    { scenarios: { bad: { required_fields: "amount" } } },
  );
  assert.equal(malformed.reason, "scenario_unknown");
});

test("summarizeHandoffVerdicts counts the four outcomes; only ALLOW carries an effect", () => {
  const results = vectors.vectors.map((v) => evaluateHandoffProfile(v.input, v.options));
  const summary = summarizeHandoffVerdicts(results);
  assert.equal(summary.total, 64);
  const expected = { ALLOW: 0, REFUSE: 0, HOLD_RECONFIRM: 0, NOT_EVALUABLE: 0 };
  for (const vector of vectors.vectors) expected[vector.expect.verdict] += 1;
  assert.deepEqual(summary.counts, expected);
  assert.equal(summary.effectCount, expected.ALLOW);
  assert.equal(summary.askPersonCount, expected.NOT_EVALUABLE + expected.HOLD_RECONFIRM);
  assert.equal(summary.reconfirmRequiredCount, expected.HOLD_RECONFIRM);
  assert.equal(
    Object.values(summary.counts).reduce((a, b) => a + b, 0),
    summary.total,
  );
});

test("evaluateHandoffProfile is deterministic and does not mutate its input", () => {
  for (const vector of vectors.vectors) {
    const input = JSON.parse(JSON.stringify(vector.input));
    const snapshot = JSON.stringify(input);
    const a = evaluateHandoffProfile(input, vector.options);
    const b = evaluateHandoffProfile(input, vector.options);
    assert.deepEqual(a, b, vector.id);
    assert.equal(JSON.stringify(input), snapshot, vector.id);
  }
});

test("the verdict schema lists every result field and the four-state enum", () => {
  const schema = JSON.parse(
    readFileSync(new URL("../schemas/handoff-profile-verdict.v1.schema.json", import.meta.url)),
  );
  const result = evaluateHandoffProfile(vectors.vectors[0].input);
  assert.deepEqual([...schema.required].sort(), Object.keys(result).sort());
  assert.equal(schema.properties.verdict.enum.length, 4);
  assert.deepEqual(
    [...schema.properties.verdict.enum].sort(),
    [...HANDOFF_VERDICTS].sort(),
  );
  assert.deepEqual(
    [...schema.properties.reason.enum].sort(),
    Object.values(HANDOFF_REASON).sort(),
  );
  for (const vector of vectors.vectors) {
    const out = evaluateHandoffProfile(vector.input, vector.options);
    for (const key of schema.required) {
      assert.notEqual(out[key], undefined, `${vector.id}:${key}`);
    }
    assert.equal(schema.properties.verdict.enum.includes(out.verdict), true, vector.id);
    assert.equal(schema.properties.reason.enum.includes(out.reason), true, vector.id);
  }
});
