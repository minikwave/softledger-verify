import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateAuthorityOrder,
  isNotEvaluable,
  assertNoChoice,
  compareSequence,
  verdictDigestInput,
  VERDICT,
  NOT_EVALUABLE_REASON,
} from "../src/w3c-not-evaluable.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/w3c-not-evaluable.v1.json", import.meta.url)),
);

test("every NOT_EVALUABLE vector matches its expected verdict", () => {
  assert.equal(vectors.vectors.length, 11);
  for (const vector of vectors.vectors) {
    const result = evaluateAuthorityOrder({ ...vector.input, mode: vector.mode });
    assert.equal(result.verdict, vector.expect.verdict, vector.id);
    assert.equal(result.reason, vector.expect.reason, vector.id);
    assert.equal(result.decision, vector.expect.decision, vector.id);
    if (vector.expect.choose === null) {
      assert.equal(result.choose, null, vector.id);
    } else if (vector.expect.governing) {
      assert.deepEqual(result.governing, vector.expect.governing, vector.id);
    }
    if (result.verdict === VERDICT.NOT_EVALUABLE) {
      assert.equal(isNotEvaluable(result), true);
      assert.equal(result.callAnyoneFailure, false);
      assert.equal(assertNoChoice(result), true);
    }
  }
});

test("authorityEffectiveAt is never read in conformance mode (invariance)", () => {
  const group = vectors.invariance[0];
  const digests = group.variants.map((variant) => {
    const result = evaluateAuthorityOrder(variant.input);
    assert.equal(result.verdict, group.expect.verdict, variant.name);
    assert.equal(result.reason, group.expect.reason, variant.name);
    assert.equal(result.decision, group.expect.decision, variant.name);
    assert.deepEqual(result.governing, group.expect.governing, variant.name);
    assert.equal(result.authorityEffectiveAtRead, false, variant.name);
    return verdictDigestInput(result);
  });
  assert.equal(new Set(digests).size, 1);
});

test("assertNoChoice refuses a NOT_EVALUABLE result that chose a record", () => {
  assert.throws(() =>
    assertNoChoice({ verdict: VERDICT.NOT_EVALUABLE, choose: { sequence: 1 }, decision: null }),
  );
});

test("compareSequence scopes sequences by verifier identity and epoch", () => {
  const a = { verifierIdentity: "v1", epoch: "e1", sequence: 1, contentHash: "h1" };
  const b = { verifierIdentity: "v1", epoch: "e1", sequence: 2, contentHash: "h2" };
  assert.equal(compareSequence(a, b).relation, "BEFORE");
  assert.equal(compareSequence(a, a).relation, "SAME");
  assert.equal(
    compareSequence(a, { ...a, contentHash: "h-other" }).reason,
    NOT_EVALUABLE_REASON.SAME_SEQUENCE_DIFFERENT_CONTENT,
  );
  assert.equal(
    compareSequence(a, { ...b, epoch: "e2" }).reason,
    NOT_EVALUABLE_REASON.EPOCH_GAP,
  );
  assert.equal(
    compareSequence(a, { ...b, verifierIdentity: "v2" }).relation,
    "INCOMPARABLE",
  );
  assert.equal(
    compareSequence(a, { ...b, epoch: "e2" }, [
      { verifierIdentity: "v1", fromEpoch: "e1", toEpoch: "e2" },
    ]).relation,
    "BEFORE",
  );
});
