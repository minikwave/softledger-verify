/**
 * CFRG ML-DSA context-mode case identity (offline).
 *
 * In draft-irtf-cfrg-cryptography-specification-03 verification vectors, two
 * rows can share the same `inputId` while being DIFFERENT cases:
 *
 *   .1  context omitted (the default empty context is applied by the caller)
 *   .2  context supplied explicitly as the empty string
 *
 * Joining vectors on `inputId` alone collapses the pair into one row and
 * inflates coverage: a set of 51 selected rows joined against a restricted
 * runner on inputId alone yields 10 rows, while joining on (id, inputId) —
 * or on the case key that includes the context form — yields 7. The three
 * extra rows are exactly wy44.1 / wy65.1 / wy87.1 (omitted) sharing inputId
 * with wy44.2 / wy65.2 / wy87.2 (explicit empty).
 *
 * Pooled counts belong in the run report only, never in the case list.
 */

export const CONTEXT_MODE = Object.freeze({
  OMITTED: "OMITTED",
  EXPLICIT_EMPTY: "EXPLICIT_EMPTY",
  EXPLICIT_NONEMPTY: "EXPLICIT_NONEMPTY",
  UNKNOWN: "UNKNOWN",
});

export const PARAMETER_SETS = Object.freeze([
  "ML_DSA_44",
  "ML_DSA_65",
  "ML_DSA_87",
  "SLH_DSA_SHA2_128S",
]);

export const IMPLEMENTATION_VERSION = Object.freeze({
  FIPS_204_FINAL: "FIPS_204_FINAL",
  DRAFT_ROUND3: "DRAFT_ROUND3",
  UNKNOWN: "UNKNOWN",
});

/**
 * Context mode of a vector row.
 * @param {{ form?: string, ctxBytes?: number | string }} row
 * @returns {"OMITTED" | "EXPLICIT_EMPTY" | "EXPLICIT_NONEMPTY" | "UNKNOWN"}
 */
export function contextModeOf(row) {
  const form = row?.form;
  const ctxBytes = Number(row?.ctxBytes);
  if (!Number.isInteger(ctxBytes) || ctxBytes < 0) return CONTEXT_MODE.UNKNOWN;
  if (form === "omitted" && ctxBytes === 0) return CONTEXT_MODE.OMITTED;
  if (form === "explicit" && ctxBytes === 0) return CONTEXT_MODE.EXPLICIT_EMPTY;
  if (form === "explicit" && ctxBytes > 0) return CONTEXT_MODE.EXPLICIT_NONEMPTY;
  return CONTEXT_MODE.UNKNOWN;
}

/**
 * Distinct case key. Two rows that differ only by omitted vs explicit-empty
 * context always get different keys.
 * @param {{ id: string, alg: string, form?: string, ctxBytes?: number | string,
 *           inputId?: string }} row
 */
export function caseKey(row) {
  return [
    row.alg,
    row.id,
    row.form ?? "unknown",
    String(Number(row.ctxBytes)),
  ].join("|");
}

/**
 * Group runner rows whose `inputId` is shared by more than one distinct case.
 * @param {Array<Record<string, any>>} runnerRows
 */
export function collapsedInputIdGroups(runnerRows) {
  const groups = new Map();
  for (const row of runnerRows) {
    if (!row?.inputId) continue;
    if (!groups.has(row.inputId)) groups.set(row.inputId, []);
    groups.get(row.inputId).push(row);
  }
  return [...groups.entries()]
    .filter(([, rows]) => new Set(rows.map((r) => r.id)).size > 1)
    .map(([inputId, rows]) => ({
      inputId,
      ids: rows.map((r) => r.id),
      modes: rows.map((r) => contextModeOf(r)),
    }));
}

/**
 * Join selected rows against runner rows on `inputId` alone.
 * Duplicate inputIds produce duplicate join rows — which is exactly the
 * collapse this helper makes visible.
 * @param {Array<Record<string, any>>} selectedRows
 * @param {Array<Record<string, any>>} runnerRows
 */
export function joinByInputId(selectedRows, runnerRows) {
  const byInputId = new Map();
  for (const row of runnerRows) {
    if (!byInputId.has(row.inputId)) byInputId.set(row.inputId, []);
    byInputId.get(row.inputId).push(row);
  }
  const joined = [];
  for (const selected of selectedRows) {
    const matches = byInputId.get(selected.inputId) ?? [];
    for (const runner of matches) {
      joined.push({
        selectedId: selected.id,
        runnerId: runner.id,
        inputId: selected.inputId,
        selectedForm: selected.form,
        runnerForm: runner.form,
        collapsed: selected.id !== runner.id,
      });
    }
  }
  return joined;
}

/**
 * Join selected rows against runner rows on the case identity:
 * same `id` AND same `inputId` (and therefore the same context form).
 * @param {Array<Record<string, any>>} selectedRows
 * @param {Array<Record<string, any>>} runnerRows
 */
export function joinByCase(selectedRows, runnerRows) {
  const byCase = new Map();
  for (const row of runnerRows) {
    byCase.set(`${row.id}|${row.inputId}`, row);
  }
  const joined = [];
  for (const selected of selectedRows) {
    const runner = byCase.get(`${selected.id}|${selected.inputId}`);
    if (runner) {
      joined.push({
        id: selected.id,
        inputId: selected.inputId,
        alg: selected.alg,
        form: selected.form,
        contextMode: contextModeOf(selected),
        expected: selected.expected,
        result: runner.result,
      });
    }
  }
  return joined;
}

/**
 * Build the run report. Pooled counts are reported here only.
 * @param {Array<{ id: string, alg: string, form?: string, ctxBytes?: number | string,
 *                 inputId?: string, expected?: string, result?: string }>} runnerRows
 */
export function buildRunReport(runnerRows) {
  const cases = runnerRows.map((row) => ({
    caseKey: caseKey(row),
    id: row.id,
    alg: row.alg,
    contextMode: contextModeOf(row),
    expected: row.expected ?? null,
    result: row.result ?? null,
  }));
  const byParameterSet = {};
  for (const c of cases) {
    if (!byParameterSet[c.alg]) {
      byParameterSet[c.alg] = { accept: 0, reject: 0, unsupported: 0 };
    }
    const bucket = byParameterSet[c.alg];
    if (c.expected === "accept") bucket.accept += 1;
    else if (c.expected === "reject") bucket.reject += 1;
    else bucket.unsupported += 1;
  }
  const groups = collapsedInputIdGroups(runnerRows);
  return {
    reportKind: "run-report",
    countsPlacement: "run-report-only",
    distinctCases: cases.length,
    distinctCaseKeys: new Set(cases.map((c) => c.caseKey)).size,
    inputIds: new Set(runnerRows.map((r) => r.inputId)).size,
    omittedCases: cases.filter((c) => c.contextMode === CONTEXT_MODE.OMITTED).length,
    explicitEmptyCases: cases.filter(
      (c) => c.contextMode === CONTEXT_MODE.EXPLICIT_EMPTY,
    ).length,
    byParameterSet,
    collapsedInputIds: groups.map((g) => ({ inputId: g.inputId, ids: g.ids })),
    cases,
  };
}

function normalizeLabel(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/-/g, "_");
}

/**
 * Check a signature label against the implementation that reports it.
 * A label alone (for example "ML-DSA-65") is reported-only until a vector
 * run with a known implementation version and context mode verifies it.
 *
 * @param {{
 *   label: string,
 *   parameterSet?: string,
 *   implementationVersion?: "FIPS_204_FINAL" | "DRAFT_ROUND3" | "UNKNOWN",
 *   contextMode?: "OMITTED" | "EXPLICIT_EMPTY" | "EXPLICIT_NONEMPTY" | "UNKNOWN",
 *   verifiedByVector?: boolean
 * }} input
 */
export function assessSignatureLabel(input) {
  const label = normalizeLabel(input?.label);
  const parameterSet = normalizeLabel(input?.parameterSet);
  const version = input?.implementationVersion ?? IMPLEMENTATION_VERSION.UNKNOWN;
  const contextMode = input?.contextMode ?? CONTEXT_MODE.UNKNOWN;
  const verifiedByVector = input?.verifiedByVector === true;
  const reasons = [];

  if (!PARAMETER_SETS.includes(label)) {
    return {
      status: "UNKNOWN",
      label: input?.label ?? null,
      reasons: ["unknown_label"],
      verified: false,
    };
  }
  if (parameterSet && parameterSet !== label) {
    reasons.push("label_parameter_mismatch");
    return {
      status: "REJECTED",
      label: input.label,
      parameterSet,
      reasons,
      verified: false,
    };
  }
  if (version === IMPLEMENTATION_VERSION.UNKNOWN) {
    reasons.push("implementation_version_unknown");
  } else if (version === IMPLEMENTATION_VERSION.DRAFT_ROUND3) {
    reasons.push("implementation_version_not_fips_204_final");
  }
  if (contextMode === CONTEXT_MODE.UNKNOWN) {
    reasons.push("context_mode_unknown");
  }
  if (!verifiedByVector) {
    reasons.push("not_verified_by_vector");
  }
  if (reasons.length > 0) {
    return {
      status: "REPORTED_ONLY",
      label: input.label,
      parameterSet: parameterSet || label,
      implementationVersion: version,
      contextMode,
      reasons,
      verified: false,
    };
  }
  return {
    status: "VERIFIED",
    label: input.label,
    parameterSet,
    implementationVersion: version,
    contextMode,
    reasons: [],
    verified: true,
  };
}
