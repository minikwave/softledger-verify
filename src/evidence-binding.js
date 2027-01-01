/**
 * Evidence binding — tie a finding to the exact bytes it was found in and to
 * the rule set and tool revision that produced it (pqaudit CBOM / SARIF
 * discussion, PR #70 comparison).
 *
 * A scanner occurrence that names a file and a line range is a claim about
 * bytes. Without a digest of those bytes, and without the rule set digest and
 * tool revision that produced the finding, the occurrence cannot be replayed:
 * the file may have changed, or the finding may have come from another rule
 * revision. This module grades that claim offline:
 *
 *   occurrence = { path, lineStart, lineEnd, sha256, ruleSetDigest, toolRevision }
 *
 * Normalization (fixed, so two implementations agree on the bytes):
 *
 *   - `path` is a POSIX relative path (no leading `/`, no `..` segment, no
 *     backslash, no drive letter)
 *   - `lineStart`..`lineEnd` are 1-based and inclusive
 *   - source newlines are normalized to `\n` (`\r\n` and `\r` become `\n`)
 *   - the covered bytes are the covered lines joined with `\n` plus exactly
 *     one trailing `\n`; a trailing newline at end of file does not add a line
 *
 * Status (precedence in this order):
 *
 *   NOT_EVALUABLE          input is insufficient to evaluate: occurrence or
 *                          source missing, malformed path, range or digest
 *   RANGE_OUT_OF_BOUNDS    the line range falls outside the source
 *   RULE_REVISION_UNPINNED ruleSetDigest / toolRevision missing, or not equal
 *                          to the receiver's pinned values, or no pin supplied
 *   DIGEST_MISMATCH        the sha256 of the covered bytes differs (1 byte is
 *                          enough)
 *   BOUND                  exact bytes and pinned rule/tool revision agree
 *
 * Reproducibility is not attestation: a BOUND result says the finding can be
 * replayed against these bytes under this rule set, not that anyone signed it.
 *
 * Offline, pure and dependency-free: node:crypto sha256 only.
 */

import { createHash } from "node:crypto";

export const EVIDENCE_BINDING_SCHEMA = "softledger-verify.evidence-binding.v1";

export const EVIDENCE_BINDING_STATUS = Object.freeze({
  BOUND: "BOUND",
  DIGEST_MISMATCH: "DIGEST_MISMATCH",
  RANGE_OUT_OF_BOUNDS: "RANGE_OUT_OF_BOUNDS",
  RULE_REVISION_UNPINNED: "RULE_REVISION_UNPINNED",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

const SHA256_HEX = /^[0-9a-f]{64}$/i;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** Deterministic JSON with sorted object keys. */
function canonical(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonical(item)).join(",")}]`;
  }
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}

/**
 * sha256 of a rule set object over its canonical JSON (sorted keys,
 * `undefined` dropped), as 64-char lowercase hex.
 *
 * @param {unknown} ruleSet
 * @returns {string}
 */
export function digestRuleSet(ruleSet) {
  if (ruleSet === null || typeof ruleSet !== "object") {
    throw new TypeError("digestRuleSet requires a rule set object or array");
  }
  return createHash("sha256").update(canonical(ruleSet)).digest("hex");
}

function normalizeSource(source) {
  return source.replace(/\r\n?/g, "\n");
}

function splitSourceLines(source) {
  const normalized = normalizeSource(source);
  if (normalized.length === 0) return [];
  const lines = normalized.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Digest of the covered lines: lines `lineStart`..`lineEnd` (1-based,
 * inclusive) joined with `\n` plus one trailing `\n`.
 *
 * @param {unknown} source
 * @param {unknown} lineStart
 * @param {unknown} lineEnd
 * @returns {{ ok: boolean, sha256: string | null, lineCount: number,
 *             reason: string | null }}
 */
export function lineRangeDigest(source, lineStart, lineEnd) {
  if (typeof source !== "string") {
    return { ok: false, sha256: null, lineCount: 0, reason: "source_unavailable" };
  }
  if (
    !Number.isInteger(lineStart) ||
    !Number.isInteger(lineEnd) ||
    lineStart < 1 ||
    lineEnd < lineStart
  ) {
    return { ok: false, sha256: null, lineCount: 0, reason: "range_invalid" };
  }
  const lines = splitSourceLines(source);
  if (lineStart > lines.length) {
    return {
      ok: false,
      sha256: null,
      lineCount: lines.length,
      reason: "line_start_past_eof",
    };
  }
  if (lineEnd > lines.length) {
    return {
      ok: false,
      sha256: null,
      lineCount: lines.length,
      reason: "line_end_past_eof",
    };
  }
  const covered = `${lines.slice(lineStart - 1, lineEnd).join("\n")}\n`;
  return {
    ok: true,
    sha256: createHash("sha256").update(covered).digest("hex"),
    lineCount: lines.length,
    reason: null,
  };
}

function isPosixRelativePath(path) {
  if (!isNonEmptyString(path)) return false;
  if (path !== path.trim()) return false;
  if (path.startsWith("/") || path.endsWith("/")) return false;
  if (path.includes("\\") || path.includes("\0")) return false;
  if (/^[A-Za-z]:/.test(path)) return false;
  const segments = path.split("/");
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function result(status, fields, reasons) {
  return {
    schema: EVIDENCE_BINDING_SCHEMA,
    status,
    bound: status === EVIDENCE_BINDING_STATUS.BOUND,
    path: fields.path ?? null,
    lineStart: fields.lineStart ?? null,
    lineEnd: fields.lineEnd ?? null,
    computedSha256: fields.computedSha256 ?? null,
    claimedSha256: fields.claimedSha256 ?? null,
    ruleSetDigest: fields.ruleSetDigest ?? null,
    toolRevision: fields.toolRevision ?? null,
    pinned: fields.pinned ?? null,
    reasons,
  };
}

/**
 * Grade an evidence occurrence against the source text and the receiver's
 * pinned rule set / tool revision.
 *
 * @param {{
 *   path?: unknown, lineStart?: unknown, lineEnd?: unknown,
 *   sha256?: unknown, ruleSetDigest?: unknown, toolRevision?: unknown,
 *   source?: unknown
 * }} occurrence
 * @param {{
 *   source?: unknown,
 *   sourcePath?: string,
 *   pinned?: { ruleSetDigest?: unknown, toolRevision?: unknown }
 * }} [context]
 * @returns {{ schema: string, status: string, bound: boolean,
 *             path: string | null, lineStart: number | null,
 *             lineEnd: number | null, computedSha256: string | null,
 *             claimedSha256: string | null, ruleSetDigest: string | null,
 *             toolRevision: string | null,
 *             pinned: { ruleSetDigest: string, toolRevision: string } | null,
 *             reasons: string[] }}
 */
export function gradeEvidenceOccurrence(occurrence, context = {}) {
  const occ = isPlainObject(occurrence) ? occurrence : {};
  const ctx = isPlainObject(context) ? context : {};
  const source =
    typeof ctx.source === "string"
      ? ctx.source
      : typeof occ.source === "string"
        ? occ.source
        : undefined;

  const fields = {
    path: typeof occ.path === "string" ? occ.path : null,
    lineStart: Number.isInteger(occ.lineStart) ? occ.lineStart : null,
    lineEnd: Number.isInteger(occ.lineEnd) ? occ.lineEnd : null,
    claimedSha256: typeof occ.sha256 === "string" ? occ.sha256 : null,
    ruleSetDigest: typeof occ.ruleSetDigest === "string" ? occ.ruleSetDigest : null,
    toolRevision: typeof occ.toolRevision === "string" ? occ.toolRevision : null,
  };

  if (!isPlainObject(occurrence)) {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["occurrence_invalid"]);
  }
  if (!isPosixRelativePath(occ.path)) {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["path_invalid"]);
  }
  if (
    !Number.isInteger(occ.lineStart) ||
    !Number.isInteger(occ.lineEnd) ||
    occ.lineStart < 1 ||
    occ.lineEnd < occ.lineStart
  ) {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["range_invalid"]);
  }
  if (typeof occ.sha256 !== "string" || !SHA256_HEX.test(occ.sha256)) {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["sha256_invalid"]);
  }
  if (ctx.sourcePath !== undefined && ctx.sourcePath !== occ.path) {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["source_path_mismatch"]);
  }
  if (typeof source !== "string") {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["source_unavailable"]);
  }

  // Bounds next: an out-of-range selection cannot produce covered bytes.
  const covered = lineRangeDigest(source, occ.lineStart, occ.lineEnd);
  if (!covered.ok) {
    if (covered.reason === "range_invalid") {
      return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, [covered.reason]);
    }
    return result(EVIDENCE_BINDING_STATUS.RANGE_OUT_OF_BOUNDS, fields, [
      covered.reason,
    ]);
  }
  fields.computedSha256 = covered.sha256;

  // Rule set and tool revision: both must be recorded and pinned.
  if (!isNonEmptyString(occ.ruleSetDigest)) {
    return result(EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED, fields, [
      "rule_set_digest_missing",
    ]);
  }
  if (!isNonEmptyString(occ.toolRevision)) {
    return result(EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED, fields, [
      "tool_revision_missing",
    ]);
  }
  const pinned = ctx.pinned;
  if (pinned === undefined || pinned === null) {
    return result(EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED, fields, [
      "pin_missing",
    ]);
  }
  if (
    !isPlainObject(pinned) ||
    !isNonEmptyString(pinned.ruleSetDigest) ||
    !SHA256_HEX.test(pinned.ruleSetDigest) ||
    !isNonEmptyString(pinned.toolRevision)
  ) {
    return result(EVIDENCE_BINDING_STATUS.NOT_EVALUABLE, fields, ["pin_incomplete"]);
  }
  fields.pinned = {
    ruleSetDigest: pinned.ruleSetDigest,
    toolRevision: pinned.toolRevision,
  };
  const reasons = [];
  if (occ.ruleSetDigest.toLowerCase() !== pinned.ruleSetDigest.toLowerCase()) {
    reasons.push("rule_set_digest_mismatch");
  }
  if (occ.toolRevision !== pinned.toolRevision) {
    reasons.push("tool_revision_mismatch");
  }
  if (reasons.length > 0) {
    return result(EVIDENCE_BINDING_STATUS.RULE_REVISION_UNPINNED, fields, reasons);
  }

  if (occ.sha256.toLowerCase() !== covered.sha256) {
    return result(EVIDENCE_BINDING_STATUS.DIGEST_MISMATCH, fields, [
      "range_digest_mismatch",
    ]);
  }

  return result(EVIDENCE_BINDING_STATUS.BOUND, fields, []);
}

/**
 * Producer helper: build an occurrence from source bytes, a line range and
 * the rule set object (or a precomputed digest) and tool revision.
 *
 * @param {{ path: string, lineStart: number, lineEnd: number, source: string,
 *           ruleSet?: unknown, ruleSetDigest?: string, toolRevision: string }} input
 */
export function createEvidenceOccurrence(input) {
  const occ = isPlainObject(input) ? input : {};
  const ruleSetDigest =
    occ.ruleSetDigest !== undefined
      ? occ.ruleSetDigest
      : occ.ruleSet !== undefined
        ? digestRuleSet(occ.ruleSet)
        : null;
  const covered = lineRangeDigest(occ.source, occ.lineStart, occ.lineEnd);
  return {
    path: occ.path,
    lineStart: occ.lineStart,
    lineEnd: occ.lineEnd,
    sha256: covered.ok ? covered.sha256 : null,
    ruleSetDigest,
    toolRevision: occ.toolRevision,
  };
}
