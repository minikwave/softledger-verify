import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  TWO_LEVEL_VERDICT_SCHEMA,
  FINAL_VERDICT,
  FINAL_VERDICTS,
  ENFORCEMENT_DECISION,
  ENFORCEMENT_DECISIONS,
  REASON_SUPPORT,
  DECISION_RULE,
  classifyFinalVerdict,
  toEnforcementDecision,
  isPermit,
  assertPermit,
  assertNotPermit,
  checkReasonSupport,
  evaluateTwoLevelVerdict,
} from "../src/two-level-verdict.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/two-level-verdict.v1.json", import.meta.url)),
);
const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/two-level-verdict.v1.schema.json", import.meta.url),
  ),
);

test("two-level verdict vectors: final_verdict and enforcement_decision stay apart", () => {
  for (const vector of vectors.vectors) {
    const options = vector.options?.failDecisionByReasonRef
      ? { failDecisionByReason: vectors.failDecisionByReason }
      : {};
    const result = toEnforcementDecision(vector.record, options);
    for (const [key, expected] of Object.entries(vector.expect)) {
      assert.deepEqual(result[key], expected, `${vector.id}: ${key}`);
    }
    assert.equal(result.schema, TWO_LEVEL_VERDICT_SCHEMA, vector.id);
    assert.equal(
      result.carries_effect,
      result.enforcement_decision === ENFORCEMENT_DECISION.PERMIT,
      vector.id,
    );
  }
});

test("INCONCLUSIVE is a bare token and maps to indeterminate, never permit", () => {
  assert.deepEqual(FINAL_VERDICTS, ["PASS", "FAIL", "INCONCLUSIVE"]);
  assert.equal(FINAL_VERDICT.INCONCLUSIVE, "INCONCLUSIVE");
  for (const requested of [
    "permit",
    "remediate",
    "block",
    "escalate",
    "indeterminate",
    "allow",
  ]) {
    const result = toEnforcementDecision({
      final_verdict: "INCONCLUSIVE",
      reason: "NOT_EVALUABLE",
      requested_decision: requested,
    });
    assert.equal(result.enforcement_decision, "indeterminate");
    assert.equal(result.decision_rule, DECISION_RULE.INCONCLUSIVE_FIXED_INDETERMINATE);
    assert.equal(result.carries_effect, false);
    assert.equal(result.indeterminate, true);
    if (requested !== "indeterminate") {
      assert.equal(result.requested_decision_rejected, requested);
    }
  }
});

test("a parenthesised gloss is not a valid final_verdict", () => {
  for (const raw of [
    "INCONCLUSIVE (indeterminate)",
    "INCONCLUSIVE(indeterminate)",
    "FAIL (block)",
    " PASS ",
    "PASS (permit)",
  ]) {
    const verdict = classifyFinalVerdict(raw);
    assert.equal(verdict.final_verdict, null, raw);
    assert.equal(verdict.bare, false, raw);
    assert.ok(verdict.annotation, raw);
    assert.equal(verdict.reason, DECISION_RULE.FINAL_VERDICT_ANNOTATED, raw);
    const result = toEnforcementDecision({ final_verdict: raw });
    assert.equal(result.enforcement_decision, "indeterminate", raw);
    assert.equal(result.carries_effect, false, raw);
  }
  assert.equal(classifyFinalVerdict("INCONCLUSIVE").bare, true);
  assert.equal(classifyFinalVerdict(undefined).reason, DECISION_RULE.FINAL_VERDICT_MISSING);
  assert.equal(classifyFinalVerdict("MAYBE").reason, DECISION_RULE.FINAL_VERDICT_UNKNOWN);
});

test("indeterminate is not permit: guards refuse the wrong reading", () => {
  assert.notEqual(
    ENFORCEMENT_DECISION.INDETERMINATE,
    ENFORCEMENT_DECISION.PERMIT,
  );
  assert.deepEqual(ENFORCEMENT_DECISIONS, [
    "permit",
    "remediate",
    "block",
    "escalate",
    "indeterminate",
  ]);
  assert.equal(isPermit("indeterminate"), false);
  assert.equal(isPermit("PERMIT"), false);
  assert.equal(isPermit("permit"), true);

  // assertNotPermit: an indeterminate decision is not a permit and passes the
  // not-a-permit guard; permit is refused; any other spelling is refused.
  assert.equal(assertNotPermit("indeterminate"), true);
  assert.equal(assertNotPermit("block"), true);
  assert.equal(assertNotPermit("remediate"), true);
  assert.equal(assertNotPermit("escalate"), true);
  assert.throws(() => assertNotPermit("permit"), /permit carries an effect/);
  assert.throws(() => assertNotPermit("PERMIT"), /unknown enforcement decision/);
  assert.throws(
    () => assertNotPermit("indeterminate (permit)"),
    /unknown enforcement decision/,
  );

  // assertPermit refuses indeterminate with its own message.
  assert.equal(assertPermit("permit"), true);
  assert.throws(() => assertPermit("indeterminate"), /indeterminate is not permit/);
  assert.throws(() => assertPermit("block"), /is not permit/);
});

test("Lei negative control: swapped no_reliance_reason keeps the decision and fails both records", () => {
  const { F, T_A } = { F: vectors.lei_fixture.F, T_A: vectors.lei_fixture["T-A"] };
  const options = { reason_rules: vectors.reason_rules };

  const fOriginal = evaluateTwoLevelVerdict(F, options);
  const taOriginal = evaluateTwoLevelVerdict(T_A, options);
  assert.equal(fOriginal.enforcement_decision, "indeterminate");
  assert.equal(taOriginal.enforcement_decision, "indeterminate");
  assert.equal(fOriginal.reason_check.status, REASON_SUPPORT.SUPPORTED);
  assert.equal(taOriginal.reason_check.status, REASON_SUPPORT.SUPPORTED);
  assert.equal(fOriginal.record_valid, true);
  assert.equal(taOriginal.record_valid, true);

  // Swap the two records' no_reliance_reason values.
  const fSwapped = { ...F, no_reliance_reason: T_A.no_reliance_reason };
  const taSwapped = { ...T_A, no_reliance_reason: F.no_reliance_reason };

  // The enforcement decision is identical before and after the swap...
  assert.equal(
    toEnforcementDecision(fSwapped).enforcement_decision,
    toEnforcementDecision(F).enforcement_decision,
  );
  assert.equal(
    toEnforcementDecision(taSwapped).enforcement_decision,
    toEnforcementDecision(T_A).enforcement_decision,
  );
  assert.equal(toEnforcementDecision(fSwapped).enforcement_decision, "indeterminate");
  assert.equal(toEnforcementDecision(taSwapped).enforcement_decision, "indeterminate");

  // ...but the checker rejects both records as invalid.
  const fChecked = checkReasonSupport({
    recorded_reason: fSwapped.no_reliance_reason,
    evidence: fSwapped.evidence,
    reason_rules: vectors.reason_rules,
  });
  const taChecked = checkReasonSupport({
    recorded_reason: taSwapped.no_reliance_reason,
    evidence: taSwapped.evidence,
    reason_rules: vectors.reason_rules,
  });
  assert.equal(fChecked.status, REASON_SUPPORT.NOT_SUPPORTED);
  assert.equal(taChecked.status, REASON_SUPPORT.NOT_SUPPORTED);
  assert.equal(fChecked.supported, false);
  assert.equal(taChecked.supported, false);

  const fSwappedEval = evaluateTwoLevelVerdict(fSwapped, options);
  const taSwappedEval = evaluateTwoLevelVerdict(taSwapped, options);
  assert.equal(fSwappedEval.enforcement_decision, "indeterminate");
  assert.equal(taSwappedEval.enforcement_decision, "indeterminate");
  assert.equal(fSwappedEval.record_valid, false);
  assert.equal(taSwappedEval.record_valid, false);
  assert.equal(fSwappedEval.reason_check.status, REASON_SUPPORT.NOT_SUPPORTED);
  assert.equal(taSwappedEval.reason_check.status, REASON_SUPPORT.NOT_SUPPORTED);
});

test("reason support vectors: recorded reason must be backed by the record's evidence", () => {
  for (const vector of vectors.reason_support_vectors) {
    let record;
    if (vector.recordRef) {
      record = { ...vectors.lei_fixture[vector.recordRef] };
      if (vector.swapNoRelianceReasonFrom) {
        record.no_reliance_reason =
          vectors.lei_fixture[vector.swapNoRelianceReasonFrom].no_reliance_reason;
      }
    } else {
      record = vector.record;
    }
    const result = evaluateTwoLevelVerdict(record, {
      reason_rules: vectors.reason_rules,
      failDecisionByReason: vectors.failDecisionByReason,
    });
    const expect = vector.expect;
    assert.equal(result.reason_check.status, expect.reason_status, vector.id);
    assert.equal(result.reason_check.supported, expect.supported, vector.id);
    assert.equal(result.enforcement_decision, expect.enforcement_decision, vector.id);
    assert.equal(result.record_valid, expect.record_valid, vector.id);
    assert.deepEqual(result.reason_check.failed_claims, expect.failed_claims, vector.id);
  }
});

test("checkReasonSupport handles missing rules, predicates and any-claims", () => {
  const missingRules = checkReasonSupport({
    recorded_reason: "SAME_DELIVERY_READ_TWICE",
    evidence: { reads_of_delivery: 2 },
  });
  assert.equal(missingRules.status, REASON_SUPPORT.NOT_EVALUABLE);
  assert.equal(missingRules.reason, "reason_rules_missing");

  const missingEvidence = checkReasonSupport({
    recorded_reason: "SAME_DELIVERY_READ_TWICE",
    evidence: null,
    reason_rules: vectors.reason_rules,
  });
  assert.equal(missingEvidence.status, REASON_SUPPORT.NOT_EVALUABLE);
  assert.equal(missingEvidence.reason, "evidence_missing");

  const predicate = checkReasonSupport({
    recorded_reason: "custom",
    evidence: { count: 3 },
    reason_rules: {
      custom: (evidence) => evidence.count >= 3,
    },
  });
  assert.equal(predicate.status, REASON_SUPPORT.SUPPORTED);
  assert.equal(predicate.supported, true);

  const anyRule = checkReasonSupport({
    recorded_reason: "either",
    evidence: { report_stale: false, deliveries_of_report: 2 },
    reason_rules: {
      either: {
        any: [
          { field: "report_stale", op: "eq", value: true },
          { field: "deliveries_of_report", op: "gt", value: 1 },
        ],
      },
    },
  });
  assert.equal(anyRule.status, REASON_SUPPORT.SUPPORTED);

  const absentRule = checkReasonSupport({
    recorded_reason: "absent",
    evidence: { note: undefined },
    reason_rules: { absent: { all: [{ field: "note", op: "absent" }] } },
  });
  assert.equal(absentRule.status, REASON_SUPPORT.SUPPORTED);
});

test("evaluateTwoLevelVerdict without reason_rules checks only the bare verdict", () => {
  const plain = evaluateTwoLevelVerdict({ final_verdict: "PASS", reason: "OK" });
  assert.equal(plain.reason_check, null);
  assert.equal(plain.record_valid, true);
  assert.equal(plain.enforcement_decision, "permit");

  const annotated = evaluateTwoLevelVerdict({
    final_verdict: "INCONCLUSIVE (indeterminate)",
  });
  assert.equal(annotated.reason_check, null);
  assert.equal(annotated.record_valid, false);
  assert.equal(annotated.enforcement_decision, "indeterminate");
});

test("schema declares the five enforcement decisions and the three bare verdicts", () => {
  assert.equal(schema.properties.schema.const, TWO_LEVEL_VERDICT_SCHEMA);
  assert.deepEqual(schema.properties.enforcement_decision.enum, [
    "permit",
    "remediate",
    "block",
    "escalate",
    "indeterminate",
  ]);
  assert.deepEqual(schema.properties.final_verdict.enum, [
    "PASS",
    "FAIL",
    "INCONCLUSIVE",
    null,
  ]);
  assert.ok(!schema.properties.final_verdict.enum.includes("INCONCLUSIVE (indeterminate)"));
  for (const key of Object.keys(toEnforcementDecision({ final_verdict: "PASS" }))) {
    assert.ok(schema.required.includes(key), key);
  }
});
