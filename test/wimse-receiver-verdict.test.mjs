import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateReceiverVerdict,
  freshnessState,
  assertNoEffect,
  summarizeReceiverVerdicts,
  RECEIVER_VERDICT,
  RECEIVER_REASON,
  AUDIT_OUTCOMES,
  FRESHNESS,
} from "../src/wimse-receiver-verdict.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/wimse-receiver-verdict.v1.json", import.meta.url)),
);

test("every receiver verdict vector matches its expected state", () => {
  assert.equal(vectors.vectors.length, 24);
  for (const vector of vectors.vectors) {
    const result = evaluateReceiverVerdict(vector.input);
    assert.equal(result.verdict, vector.expect.verdict, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.effectCount, vector.expect.effectCount, vector.id);
    assert.equal(result.askPerson, vector.expect.askPerson, vector.id);
    assert.equal(result.actionable, vector.expect.actionable, vector.id);
    assert.equal(result.auditOutcome, result.verdict, vector.id);
    if (Object.hasOwn(vector.expect, "algorithmsVisible")) {
      assert.equal(result.algorithmsVisible, vector.expect.algorithmsVisible, vector.id);
    }
    assert.equal(assertNoEffect(result), true, vector.id);
  }
});

test("the four audit outcomes exist beside ALLOW and REFUSE", () => {
  assert.deepEqual(AUDIT_OUTCOMES, ["ALLOW", "REFUSE", "STALE", "NOT_EVALUABLE"]);
  assert.deepEqual(Object.values(RECEIVER_VERDICT).sort(), [...AUDIT_OUTCOMES].sort());
  assert.equal(Object.values(RECEIVER_VERDICT).length, 4);
});

test("ALLOW is the only state with an effect and the only state not asking a person", () => {
  const allow = evaluateReceiverVerdict(vectors.vectors[0].input);
  assert.equal(allow.verdict, "ALLOW");
  assert.equal(allow.effect, "ONE");
  assert.equal(allow.effectCount, 1);
  assert.equal(allow.askPerson, false);
  assert.equal(allow.authorizationEvaluable, true);
  assert.deepEqual(allow.reasons, [RECEIVER_REASON.AUTHORIZED]);

  const notEvaluable = evaluateReceiverVerdict({});
  assert.equal(notEvaluable.verdict, "NOT_EVALUABLE");
  assert.equal(notEvaluable.effect, "NONE");
  assert.equal(notEvaluable.effectCount, 0);
  assert.equal(notEvaluable.askPerson, true);
  assert.equal(notEvaluable.authorizationEvaluable, false);

  assert.throws(() =>
    assertNoEffect({ verdict: "NOT_EVALUABLE", effectCount: 1 }),
  );
  assert.throws(() => assertNoEffect({ verdict: "STALE", effectCount: 1 }));
  assert.throws(() => assertNoEffect({ verdict: "REFUSE", effectCount: 1 }));
});

test("a NOT_EVALUABLE verdict never lists AUTHORIZED and never refuses", () => {
  for (const vector of vectors.vectors) {
    const result = evaluateReceiverVerdict(vector.input);
    if (result.verdict === "NOT_EVALUABLE") {
      assert.equal(result.reasons.includes(RECEIVER_REASON.AUTHORIZED), false, vector.id);
      assert.equal(result.reasons.includes(RECEIVER_REASON.SIGNATURE_INVALID), false, vector.id);
    }
  }
});

test("freshness: at-bound is STALE, one millisecond before is FRESH, bad input is UNKNOWN", () => {
  assert.equal(
    freshnessState({ evaluatedAt: "2026-12-31T10:00:00Z", validUntil: "2026-12-31T10:00:00Z" }),
    FRESHNESS.STALE,
  );
  assert.equal(
    freshnessState({ evaluatedAt: "2026-12-31T10:00:00Z", validUntil: "2026-12-31T10:00:00.001Z" }),
    FRESHNESS.FRESH,
  );
  assert.equal(freshnessState({ evaluatedAt: "2026-12-31T10:00:00Z" }), FRESHNESS.UNKNOWN);
  assert.equal(
    freshnessState({ evaluatedAt: "2026-12-31T10:00:00Z", validUntil: "not-a-date" }),
    FRESHNESS.UNKNOWN,
  );
  assert.equal(freshnessState(null), FRESHNESS.UNKNOWN);
});

test("provenance accepts a string or an object and defaults to UNCONFIRMED", () => {
  const base = vectors.vectors[0].input;
  assert.equal(evaluateReceiverVerdict({ ...base, securityContext: "VERIFIED" }).verdict, "ALLOW");
  assert.equal(
    evaluateReceiverVerdict({ ...base, securityContext: { provenance: "VERIFIED" } }).verdict,
    "ALLOW",
  );
  assert.equal(
    evaluateReceiverVerdict({ ...base, securityContext: undefined }).reason,
    "PROVENANCE_UNCONFIRMED",
  );
  assert.equal(
    evaluateReceiverVerdict({ ...base, securityContext: { provenance: "MAYBE" } }).reason,
    "PROVENANCE_UNCONFIRMED",
  );
});

test("summarizeReceiverVerdicts counts the four audit outcomes and effects only ALLOW", () => {
  const results = vectors.vectors.map((vector) => evaluateReceiverVerdict(vector.input));
  const summary = summarizeReceiverVerdicts(results);
  assert.equal(summary.total, 24);
  assert.equal(summary.counts.ALLOW, 2);
  assert.equal(summary.counts.REFUSE, 6);
  assert.equal(summary.counts.STALE, 3);
  assert.equal(summary.counts.NOT_EVALUABLE, 13);
  assert.equal(summary.effectCount, 2);
  assert.equal(summary.askPersonCount, 13);
  assert.equal(
    Object.values(summary.counts).reduce((a, b) => a + b, 0),
    summary.total,
  );
});

test("evaluateReceiverVerdict is deterministic and does not mutate its input", () => {
  const input = JSON.parse(JSON.stringify(vectors.vectors[0].input));
  const snapshot = JSON.stringify(input);
  const a = evaluateReceiverVerdict(input);
  const b = evaluateReceiverVerdict(input);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(input), snapshot);
});

test("the verdict schema lists every result field and the four-state enum", () => {
  const schema = JSON.parse(
    readFileSync(new URL("../schemas/wimse-receiver-verdict.v1.schema.json", import.meta.url)),
  );
  const result = evaluateReceiverVerdict(vectors.vectors[0].input);
  assert.deepEqual([...schema.required].sort(), Object.keys(result).sort());
  assert.equal(schema.properties.verdict.enum.length, 4);
  for (const vector of vectors.vectors) {
    const out = evaluateReceiverVerdict(vector.input);
    for (const key of schema.required) {
      assert.notEqual(out[key], undefined, `${vector.id}:${key}`);
    }
    assert.equal(schema.properties.verdict.enum.includes(out.verdict), true, vector.id);
  }
});
