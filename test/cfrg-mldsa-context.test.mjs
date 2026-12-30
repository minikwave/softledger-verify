import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  contextModeOf,
  caseKey,
  collapsedInputIdGroups,
  joinByInputId,
  joinByCase,
  buildRunReport,
  assessSignatureLabel,
  CONTEXT_MODE,
} from "../src/cfrg-mldsa-context.js";

const data = JSON.parse(
  readFileSync(new URL("../vectors/cfrg-ml-dsa-context.v1.json", import.meta.url)),
);

test("omitted and explicit-empty context are different case identities", () => {
  const runner = data.runnerRows;
  assert.equal(runner.length, 16);
  const omitted = runner.filter((r) => contextModeOf(r) === CONTEXT_MODE.OMITTED);
  const explicitEmpty = runner.filter(
    (r) => contextModeOf(r) === CONTEXT_MODE.EXPLICIT_EMPTY,
  );
  assert.equal(omitted.length, 3);
  assert.equal(explicitEmpty.length, 13);
  const byId = new Map(runner.map((r) => [r.id, r]));
  for (const [a, b] of data.expectedJoins.collapsedPairs) {
    const rowA = byId.get(a);
    const rowB = byId.get(b);
    assert.equal(rowA.inputId, rowB.inputId);
    assert.equal(rowA.form, "omitted");
    assert.equal(rowB.form, "explicit");
    assert.notEqual(caseKey(rowA), caseKey(rowB));
  }
});

test("inputId-only join collapses omitted and explicit-empty rows (10 vs 7)", () => {
  const inputJoin = joinByInputId(data.selectedRows, data.runnerRows);
  const caseJoin = joinByCase(data.selectedRows, data.runnerRows);
  assert.equal(inputJoin.length, data.expectedJoins.inputIdOnly);
  assert.equal(caseJoin.length, data.expectedJoins.idAndInputId);
  assert.equal(inputJoin.length, 10);
  assert.equal(caseJoin.length, 7);
  const collapsed = inputJoin.filter((row) => row.collapsed).map((row) => row.runnerId);
  assert.deepEqual(collapsed.sort(), [...data.expectedJoins.extraRowsFromInputIdJoin].sort());
});

test("collapsed inputId groups report the three omitted/explicit pairs", () => {
  const groups = collapsedInputIdGroups(data.runnerRows);
  assert.equal(groups.length, data.expectedJoins.collapsedInputIdGroups);
  const idPairs = groups.map((g) => g.ids.slice().sort());
  for (const [a, b] of data.expectedJoins.collapsedPairs) {
    assert.ok(idPairs.some((pair) => pair[0] === a && pair[1] === b), `${a}/${b}`);
  }
});

test("run report keeps distinct cases and pooled counts only in the report", () => {
  const report = buildRunReport(data.runnerRows);
  assert.equal(report.reportKind, "run-report");
  assert.equal(report.countsPlacement, "run-report-only");
  assert.equal(report.distinctCases, data.expectedJoins.distinctRunnerCases);
  assert.equal(report.distinctCaseKeys, 16);
  assert.equal(report.omittedCases, 3);
  assert.equal(report.explicitEmptyCases, 13);
  assert.equal(report.collapsedInputIds.length, 3);
  assert.equal(report.byParameterSet["ML-DSA-44"].reject, 4);
  assert.equal(report.byParameterSet["ML-DSA-44"].accept, 2);
  assert.equal(report.byParameterSet["ML-DSA-65"].accept, 2);
  assert.equal(report.byParameterSet["ML-DSA-87"].accept, 2);
});

test("a signature label is reported-only until version, parameter set, context mode and vector agree", () => {
  for (const labelCase of data.labelCases) {
    const result = assessSignatureLabel(labelCase.input);
    assert.equal(result.status, labelCase.expect.status, labelCase.id);
    assert.equal(result.verified, labelCase.expect.verified, labelCase.id);
  }
});
