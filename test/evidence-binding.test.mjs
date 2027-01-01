import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  EVIDENCE_BINDING_SCHEMA,
  EVIDENCE_BINDING_STATUS,
  digestRuleSet,
  lineRangeDigest,
  gradeEvidenceOccurrence,
  createEvidenceOccurrence,
} from "../src/evidence-binding.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/evidence-binding.v1.json", import.meta.url)),
);
const schema = JSON.parse(
  readFileSync(
    new URL("../schemas/evidence-binding.v1.schema.json", import.meta.url),
  ),
);

function resolveContext(vector) {
  const ctx = {};
  if (vector.context?.sourceRef) ctx.source = vectors.fixture[vector.context.sourceRef];
  if (vector.context?.source !== undefined) ctx.source = vector.context.source;
  if (vector.context?.pinnedRef) ctx.pinned = vectors.fixture[vector.context.pinnedRef];
  if (vector.context?.pinned !== undefined) ctx.pinned = vector.context.pinned;
  if (vector.context?.sourcePath !== undefined) ctx.sourcePath = vector.context.sourcePath;
  return ctx;
}

test("evidence binding vectors: BOUND only on exact bytes and the pinned rule/tool revision", () => {
  for (const vector of vectors.vectors) {
    const result = gradeEvidenceOccurrence(vector.occurrence, resolveContext(vector));
    assert.equal(result.schema, EVIDENCE_BINDING_SCHEMA, vector.id);
    assert.equal(result.status, vector.expect.status, vector.id);
    assert.equal(result.bound, vector.expect.bound, vector.id);
    assert.deepEqual(result.reasons, vector.expect.reasons, vector.id);
    if (vector.expect.computedSha256 !== undefined) {
      assert.equal(result.computedSha256, vector.expect.computedSha256, vector.id);
    }
    if (result.status !== EVIDENCE_BINDING_STATUS.BOUND) {
      assert.equal(result.bound, false, vector.id);
    }
  }
});

test("normalization example: covered bytes are lines joined with \\n plus one trailing \\n", () => {
  const { example } = vectors.normalization;
  const digest = lineRangeDigest(example.source, example.lineStart, example.lineEnd);
  assert.equal(digest.ok, true);
  assert.equal(digest.sha256, example.sha256);
  assert.equal(digest.lineCount, 3);

  const single = lineRangeDigest(example.source, 2, 2);
  assert.equal(single.sha256, "56ec4de4bc20e691672595847bda75f91ff304a59645fe776ed6eae4f0aff20c");
});

test("1-byte tamper in the covered range is a DIGEST_MISMATCH", () => {
  const occurrence = createEvidenceOccurrence({
    path: "src/config/sample.txt",
    lineStart: 1,
    lineEnd: 2,
    source: vectors.fixture.source,
    ruleSet: vectors.fixture.ruleSet,
    toolRevision: vectors.fixture.toolRevision,
  });
  assert.equal(occurrence.sha256, "f36e7a84bf30f80aa5ab0c351808af9ee3bb012a963cb02306e3ac5106f9a215");
  assert.equal(occurrence.ruleSetDigest, vectors.fixture.ruleSetDigest);

  const pinned = vectors.fixture.pinned;
  const bound = gradeEvidenceOccurrence(occurrence, {
    source: vectors.fixture.source,
    pinned,
  });
  assert.equal(bound.status, EVIDENCE_BINDING_STATUS.BOUND);

  const tampered = gradeEvidenceOccurrence(occurrence, {
    source: vectors.fixture.sourceTampered,
    pinned,
  });
  assert.equal(tampered.status, EVIDENCE_BINDING_STATUS.DIGEST_MISMATCH);
  assert.notEqual(tampered.computedSha256, tampered.claimedSha256);
  assert.equal(tampered.bound, false);
});

test("range out of bounds and missing revision are never BOUND", () => {
  const base = createEvidenceOccurrence({
    path: "src/config/sample.txt",
    lineStart: 1,
    lineEnd: 2,
    source: vectors.fixture.source,
    ruleSet: vectors.fixture.ruleSet,
    toolRevision: vectors.fixture.toolRevision,
  });
  const pinned = vectors.fixture.pinned;
  const source = vectors.fixture.source;

  const outOfBounds = gradeEvidenceOccurrence(
    { ...base, lineEnd: 9 },
    { source, pinned },
  );
  assert.equal(outOfBounds.status, EVIDENCE_BINDING_STATUS.RANGE_OUT_OF_BOUNDS);
  assert.deepEqual(outOfBounds.reasons, ["line_end_past_eof"]);

  const noRuleRevision = gradeEvidenceOccurrence(
    { ...base, ruleSetDigest: undefined },
    { source, pinned },
  );
  assert.equal(noRuleRevision.status, EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED);
  assert.deepEqual(noRuleRevision.reasons, ["rule_set_digest_missing"]);

  const noToolRevision = gradeEvidenceOccurrence(
    { ...base, toolRevision: undefined },
    { source, pinned },
  );
  assert.equal(noToolRevision.status, EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED);
  assert.deepEqual(noToolRevision.reasons, ["tool_revision_missing"]);

  const unpinned = gradeEvidenceOccurrence(base, { source });
  assert.equal(unpinned.status, EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED);
  assert.deepEqual(unpinned.reasons, ["pin_missing"]);
});

test("insufficient input is NOT_EVALUABLE", () => {
  const base = createEvidenceOccurrence({
    path: "src/config/sample.txt",
    lineStart: 1,
    lineEnd: 2,
    source: vectors.fixture.source,
    ruleSet: vectors.fixture.ruleSet,
    toolRevision: vectors.fixture.toolRevision,
  });
  const ctx = { source: vectors.fixture.source, pinned: vectors.fixture.pinned };

  assert.equal(gradeEvidenceOccurrence(null, ctx).status, "NOT_EVALUABLE");
  assert.equal(gradeEvidenceOccurrence(undefined, ctx).status, "NOT_EVALUABLE");
  assert.equal(
    gradeEvidenceOccurrence({ ...base, path: "C:\\temp\\sample.txt" }, ctx).status,
    "NOT_EVALUABLE",
  );
  assert.equal(
    gradeEvidenceOccurrence({ ...base, path: "./src/config/sample.txt" }, ctx).status,
    "NOT_EVALUABLE",
  );
  assert.equal(
    gradeEvidenceOccurrence({ ...base, lineStart: 2, lineEnd: 1 }, ctx).status,
    "NOT_EVALUABLE",
  );
  assert.equal(
    gradeEvidenceOccurrence({ ...base, sha256: "xyz" }, ctx).status,
    "NOT_EVALUABLE",
  );
  assert.equal(gradeEvidenceOccurrence(base, { pinned: vectors.fixture.pinned }).status, "NOT_EVALUABLE");
  assert.equal(
    gradeEvidenceOccurrence(base, { source: "x", sourcePath: "other.txt", pinned: vectors.fixture.pinned }).status,
    "NOT_EVALUABLE",
  );
});

test("digestRuleSet is canonical (key order does not matter) and sha256 hex", () => {
  const reordered = {
    rules: vectors.fixture.ruleSet.rules,
    version: vectors.fixture.ruleSet.version,
    family: vectors.fixture.ruleSet.family,
  };
  assert.equal(digestRuleSet(vectors.fixture.ruleSet), vectors.fixture.ruleSetDigest);
  assert.equal(digestRuleSet(reordered), vectors.fixture.ruleSetDigest);
  assert.match(digestRuleSet(vectors.fixture.ruleSet), /^[0-9a-f]{64}$/);
  assert.notEqual(digestRuleSet(reordered), vectors.fixture.otherRuleSetDigest);
  assert.throws(() => digestRuleSet(null), TypeError);
});

test("uppercase hex compares as the same digest bytes", () => {
  const base = createEvidenceOccurrence({
    path: "src/config/sample.txt",
    lineStart: 1,
    lineEnd: 2,
    source: vectors.fixture.source,
    ruleSet: vectors.fixture.ruleSet,
    toolRevision: vectors.fixture.toolRevision,
  });
  const upper = {
    ...base,
    sha256: base.sha256.toUpperCase(),
    ruleSetDigest: base.ruleSetDigest.toUpperCase(),
  };
  const pinned = {
    ruleSetDigest: vectors.fixture.pinned.ruleSetDigest.toUpperCase(),
    toolRevision: vectors.fixture.pinned.toolRevision,
  };
  assert.equal(
    gradeEvidenceOccurrence(upper, { source: vectors.fixture.source, pinned }).status,
    EVIDENCE_BINDING_STATUS.BOUND,
  );
});

test("schema declares the five binding statuses and the BOUND contract", () => {
  assert.equal(schema.properties.schema.const, EVIDENCE_BINDING_SCHEMA);
  assert.deepEqual(schema.properties.status.enum, [
    "BOUND",
    "DIGEST_MISMATCH",
    "RANGE_OUT_OF_BOUNDS",
    "RULE_REVISION_UNPINNED",
    "NOT_EVALUABLE",
  ]);
  assert.equal(schema.properties.bound.type, "boolean");
  const sample = gradeEvidenceOccurrence(
    createEvidenceOccurrence({
      path: "src/config/sample.txt",
      lineStart: 1,
      lineEnd: 2,
      source: vectors.fixture.source,
      ruleSet: vectors.fixture.ruleSet,
      toolRevision: vectors.fixture.toolRevision,
    }),
    { source: vectors.fixture.source, pinned: vectors.fixture.pinned },
  );
  assert.deepEqual(Object.keys(sample).sort(), [...schema.required].sort());
  assert.equal(schema.properties.status.enum.filter((s) => s === "BOUND").length, 1);
});
