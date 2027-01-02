import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  decodePointer,
  resolvePointer,
  iterLeafPaths,
  isWhitespaceOnly,
  evaluateFieldBindings,
  evaluateUsesRemaining,
  FIELD_BINDING_REASON,
  FIELD_BINDING_PRECEDENCE,
  TRAVERSAL_TOKENS,
  USES_REMAINING_BINDING,
} from "../src/wimse-field-bindings.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/wimse-field-bindings.v1.json", import.meta.url)),
);

test("all 31 field_bindings KAT cases match their expected decision and reason code", () => {
  assert.equal(vectors.vectors.length, 31);
  for (const vector of vectors.vectors) {
    const result = evaluateFieldBindings(vector.manifest, vector.arguments);
    assert.equal(result.decision, vector.expect.decision, vector.id);
    assert.equal(result.reasonCode, vector.expect.reasonCode, vector.id);
    if (vector.expect.decision === "ALLOW") {
      assert.deepEqual(result.extracted, vector.expect.extracted, vector.id);
    } else {
      assert.equal(result.extracted, null, vector.id);
    }
  }
});

test("the KAT covers every group and every reason code", () => {
  const groups = new Set(vectors.vectors.map((vector) => vector.group));
  assert.equal(groups.size, 10);
  const codes = new Set(vectors.vectors.map((vector) => vector.expect.reasonCode));
  assert.deepEqual(
    [...codes].sort(),
    [
      "authorized",
      "closed_surface_violation",
      "invalid_pointer",
      "missing_bound_value",
      "path_traversal_rejected",
      "whitespace_only_missing",
    ],
  );
  assert.deepEqual(FIELD_BINDING_PRECEDENCE, [
    "invalid_pointer",
    "path_traversal_rejected",
    "closed_surface_violation",
    "missing_bound_value",
    "whitespace_only_missing",
  ]);
  assert.deepEqual([...TRAVERSAL_TOKENS].sort(), ["__proto__", "constructor", "prototype"]);
});

test("RFC 6901 section 5 pointer vectors decode and resolve", () => {
  const doc = {
    foo: ["bar", "baz"],
    "": 0,
    "a/b": 1,
    "c%d": 2,
    "e^f": 3,
    "g|h": 4,
    "i\\j": 5,
    "k\"l": 6,
    " ": 7,
    "m~n": 8,
  };
  const cases = [
    ["", doc],
    ["/foo", ["bar", "baz"]],
    ["/foo/0", "bar"],
    ["/", 0],
    ["/a~1b", 1],
    ["/c%d", 2],
    ["/e^f", 3],
    ["/g|h", 4],
    ["/i\\j", 5],
    ["/k\"l", 6],
    ["/ ", 7],
    ["/m~0n", 8],
  ];
  for (const [pointer, expected] of cases) {
    const decoded = decodePointer(pointer);
    assert.equal(decoded.ok, true, pointer);
    assert.deepEqual(resolvePointer(decoded.tokens, doc), { status: "VALUE", value: expected }, pointer);
  }
});

test("decode once: ~01 is the literal key ~1 and never a slash", () => {
  assert.deepEqual(decodePointer("/a~01b"), { ok: true, tokens: ["a~1b"] });
  assert.deepEqual(decodePointer("/~10"), { ok: true, tokens: ["/0"] });
  assert.deepEqual(decodePointer("/~0~1"), { ok: true, tokens: ["~/"] });
  assert.deepEqual(decodePointer(""), { ok: true, tokens: [] });
  assert.deepEqual(decodePointer("/"), { ok: true, tokens: [""] });
});

test("invalid pointers are rejected: ~x escapes, trailing ~, missing leading slash", () => {
  assert.equal(decodePointer("/a~2b").ok, false);
  assert.equal(decodePointer("/a~2b").error, "invalid_escape");
  assert.equal(decodePointer("/a~").ok, false);
  assert.equal(decodePointer("/a~").error, "trailing_tilde");
  assert.equal(decodePointer("amount").ok, false);
  assert.equal(decodePointer(42).ok, false);
  assert.equal(decodePointer(undefined).ok, false);
});

test("array index tokens: 0 or [1-9][0-9]*, out-of-range is absent, not invalid", () => {
  const doc = { items: [{ amount: 5 }] };
  assert.equal(resolvePointer(["items", "0", "amount"], doc).status, "VALUE");
  assert.equal(resolvePointer(["items", "01", "amount"], doc).status, "INVALID_INDEX");
  assert.equal(resolvePointer(["items", "-", "amount"], doc).status, "INVALID_INDEX");
  assert.equal(resolvePointer(["items", "first", "amount"], doc).status, "INVALID_INDEX");
  assert.equal(resolvePointer(["items", "2", "amount"], doc).status, "ABSENT");
  assert.equal(resolvePointer(["amount"], doc).status, "ABSENT");
  assert.equal(resolvePointer(["items", "0", "amount", "x"], doc).status, "ABSENT");
});

test("leaf paths: scalars including null are leaves; empty containers supply none", () => {
  assert.deepEqual(iterLeafPaths({ a: [], b: {}, c: { d: null } }), [["c", "d"]]);
  assert.deepEqual(iterLeafPaths("root-scalar"), [[]]);
  assert.deepEqual(iterLeafPaths({ x: [1, true] }), [["x", "0"], ["x", "1"]]);
  assert.deepEqual(iterLeafPaths({}), []);
});

test("whitespace-only includes U+3000 and U+00A0; padded content is a value", () => {
  for (const value of ["   ", "\t\n\u3000 ", "", "\u00a0"]) {
    assert.equal(isWhitespaceOnly(value), true, JSON.stringify(value));
  }
  assert.equal(isWhitespaceOnly("  acct-1  "), false);
  assert.equal(isWhitespaceOnly(0), false);
});

test("closed surface: a pointer to /items/0/amount covers that index only", () => {
  const manifest = { field_bindings: [{ constraint_key: "max_amount", pointer: "/items/0/amount" }] };
  const one = evaluateFieldBindings(manifest, { items: [{ amount: 5 }] });
  assert.equal(one.decision, "ALLOW");
  assert.deepEqual(one.extracted, { max_amount: 5 });
  const two = evaluateFieldBindings(manifest, { items: [{ amount: 5 }, { amount: 6 }] });
  assert.equal(two.decision, "DENY");
  assert.equal(two.reasonCode, "closed_surface_violation");
});

test("null is a present leaf and cannot satisfy a bound value; 0 and false are values", () => {
  const manifest = { field_bindings: [{ constraint_key: "max_amount", pointer: "/amount" }] };
  assert.equal(evaluateFieldBindings(manifest, { amount: null }).reasonCode, "missing_bound_value");
  assert.equal(evaluateFieldBindings(manifest, {}).reasonCode, "missing_bound_value");
  assert.equal(evaluateFieldBindings(manifest, { amount: 0 }).decision, "ALLOW");
  assert.equal(evaluateFieldBindings(manifest, { amount: false }).decision, "ALLOW");
  assert.equal(
    evaluateFieldBindings(manifest, { amount: 1, currency: null }).reasonCode,
    "closed_surface_violation",
  );
});

test("evaluateFieldBindings fails closed on a malformed manifest and never throws", () => {
  // Structural manifest failures are `invalid_manifest` (phase 0), before any
  // pointer is decoded or any surface is walked — a malformed manifest is
  // never read as zero bindings.
  assert.equal(evaluateFieldBindings(null, { a: 1 }).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings(undefined, {}).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings([], {}).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings({ field_bindings: "nope" }, { a: 1 }).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings({ field_bindings: {} }, {}).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings({ field_bindings: [null] }, {}).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings({ field_bindings: [{}] }, {}).reasonCode, "invalid_manifest");
  assert.equal(
    evaluateFieldBindings({ field_bindings: [{ constraint_key: " ", pointer: "/amount" }] }, { amount: 1 }).reasonCode,
    "invalid_manifest",
  );
  assert.equal(evaluateFieldBindings({}, {}).decision, "ALLOW");
  // A scalar (including null) root document is an undeclared leaf when nothing covers it.
  assert.equal(
    evaluateFieldBindings({ field_bindings: [] }, null).reasonCode,
    "closed_surface_violation",
  );
  const proto = JSON.parse('{"amount":1,"__proto__":{"isAdmin":true}}');
  const manifest = { field_bindings: [{ constraint_key: "max_amount", pointer: "/amount" }] };
  assert.equal(evaluateFieldBindings(manifest, proto).reasonCode, "path_traversal_rejected");
});

test("AMEP-equivalent order: a structural manifest defect decides before pointer, traversal and surface rules", () => {
  // First bad binding at index 0 is a pointer defect, the later one is
  // structural: both are checked as forms before the argument document is
  // read, and the structural defect is the first applicable outcome.
  const manifest = {
    field_bindings: [
      { constraint_key: "amount", pointer: "/amount" },
      { pointer: "/note" },
    ],
  };
  assert.equal(evaluateFieldBindings(manifest, { amount: 1, note: "x" }).reasonCode, "invalid_manifest");
  assert.equal(evaluateFieldBindings(manifest, {}).reasonCode, "invalid_manifest");

  // No pointer is decoded from a malformed manifest: a value that would fail
  // the closed-surface and bound-value phases still yields invalid_manifest.
  assert.equal(
    evaluateFieldBindings({ field_bindings: [{ constraint_key: "amount", pointer: "/amount" }, { constraint_key: "" }] }, { other: 1 })
      .reasonCode,
    "invalid_manifest",
  );
});

test("uses_remaining: a new attempt does not create a new use", () => {
  assert.equal(USES_REMAINING_BINDING, "uses_remaining");
  assert.equal(vectors.usesRemaining.length, 7);
  for (const vector of vectors.usesRemaining) {
    const result = evaluateUsesRemaining(vector.usesRemaining);
    assert.equal(result.status, vector.expect.status, vector.id);
    assert.equal(result.reasonCode, vector.expect.reasonCode, vector.id);
    assert.equal(result.useGranted, vector.expect.useGranted, vector.id);
    assert.equal(result.buyerReapprovalRequired, vector.expect.buyerReapprovalRequired, vector.id);
    assert.equal(result.remainingAfterUse, vector.expect.remainingAfterUse, vector.id);
  }
  // The function reads only uses_remaining; an attemptId cannot change the answer.
  assert.equal(evaluateUsesRemaining.length, 1);
  assert.equal(evaluateUsesRemaining(0).status, "REFUSE");
  assert.equal(evaluateUsesRemaining(0).buyerReapprovalRequired, true);
  assert.equal(evaluateUsesRemaining(1).remainingAfterUse, 0);
});
