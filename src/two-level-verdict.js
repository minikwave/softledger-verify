/**
 * Two-level verdict — keep the conformance verdict apart from the enforcement
 * decision (ITU-T FG-TIDA WG2, 2026-12-31 / 2027-01-02).
 *
 * A finding has two questions that were being collapsed into one label:
 *
 *   final_verdict          What does the evidence say?
 *                          PASS | FAIL | INCONCLUSIVE   (bare tokens, no
 *                          parenthesised gloss: "INCONCLUSIVE (indeterminate)"
 *                          mixes the two levels again)
 *
 *   enforcement_decision   What may be done about it?
 *                          permit | remediate | block | escalate | indeterminate
 *
 * Fixed rules:
 *
 *   - FINAL_VERDICT.INCONCLUSIVE maps to ENFORCEMENT_DECISION.INDETERMINATE
 *     and to nothing else. A record cannot ask for another decision.
 *   - indeterminate is NOT permit. `assertNotPermit` refuses `permit`;
 *     `assertPermit` refuses `indeterminate` with "indeterminate is not permit";
 *     only `permit` carries an effect.
 *   - PASS maps to permit; FAIL maps to block, or to remediate / escalate when
 *     the receiver supplies a `failDecisionByReason` mapping. A mapping that
 *     asks for permit (or indeterminate, or anything unknown) fails closed to
 *     block.
 *   - A recorded reason is a claim the evidence can contradict. `checkReasonSupport`
 *     checks the record's own reason against the evidence in that record; a
 *     record whose decision is unchanged can still be invalid because the
 *     reason written on it is contradicted by its evidence (the WG2 negative
 *     control: two records with identical `indeterminate` decisions whose
 *     no-reliance reasons are swapped are both rejected).
 *
 * Offline, pure and dependency-free: no network, no clock, no key material.
 */

export const TWO_LEVEL_VERDICT_SCHEMA = "softledger-verify.two-level-verdict.v1";

export const FINAL_VERDICT = Object.freeze({
  PASS: "PASS",
  FAIL: "FAIL",
  INCONCLUSIVE: "INCONCLUSIVE",
});

export const FINAL_VERDICTS = Object.freeze(Object.values(FINAL_VERDICT));

export const ENFORCEMENT_DECISION = Object.freeze({
  PERMIT: "permit",
  REMEDIATE: "remediate",
  BLOCK: "block",
  ESCALATE: "escalate",
  INDETERMINATE: "indeterminate",
});

export const ENFORCEMENT_DECISIONS = Object.freeze(
  Object.values(ENFORCEMENT_DECISION),
);

export const REASON_SUPPORT = Object.freeze({
  SUPPORTED: "REASON_SUPPORTED",
  NOT_SUPPORTED: "REASON_NOT_SUPPORTED",
  NOT_EVALUABLE: "REASON_NOT_EVALUABLE",
});

export const REASON_SUPPORT_STATUS = Object.freeze(Object.values(REASON_SUPPORT));

export const DECISION_RULE = Object.freeze({
  PASS_PERMITS: "pass_permits",
  FAIL_BLOCKS: "fail_blocks",
  FAIL_DECISION_BY_REASON: "fail_decision_by_reason",
  FAIL_MAPPING_NOT_ALLOWED: "fail_mapping_not_allowed",
  INCONCLUSIVE_FIXED_INDETERMINATE: "inconclusive_fixed_indeterminate",
  FINAL_VERDICT_ANNOTATED: "final_verdict_annotated",
  FINAL_VERDICT_UNKNOWN: "final_verdict_unknown",
  FINAL_VERDICT_MISSING: "final_verdict_missing",
});

const REASON_SUPPORT_REASON = Object.freeze({
  SUPPORTED: "reason_supported",
  CLAIM_CONTRADICTED: "claim_contradicted",
  REASON_NOT_DEFINED: "reason_not_defined",
  REASON_RULES_MISSING: "reason_rules_missing",
  RECORDED_REASON_MISSING: "recorded_reason_missing",
  EVIDENCE_MISSING: "evidence_missing",
  EVIDENCE_INCOMPLETE: "evidence_incomplete",
  RULE_INVALID: "rule_invalid",
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Classify a `final_verdict` value.
 *
 * Only the exact bare tokens PASS, FAIL and INCONCLUSIVE are valid. A
 * parenthesised gloss such as "INCONCLUSIVE (indeterminate)", a padded value
 * or any other spelling is not a verdict: `bare` is false and `final_verdict`
 * is null. The base token is reported in `annotation.derived` for diagnostics
 * only and never decides anything.
 *
 * @param {unknown} value
 * @returns {{ final_verdict: "PASS" | "FAIL" | "INCONCLUSIVE" | null,
 *             bare: boolean,
 *             annotation: { raw: string, derived: string | null } | null,
 *             reason: string | null }}
 */
export function classifyFinalVerdict(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    return {
      final_verdict: null,
      bare: false,
      annotation: null,
      reason: DECISION_RULE.FINAL_VERDICT_MISSING,
    };
  }
  if (FINAL_VERDICTS.includes(value)) {
    return { final_verdict: value, bare: true, annotation: null, reason: null };
  }
  const annotated = /[()]/.test(value) || value !== value.trim() || /\s/.test(value);
  if (annotated) {
    const head = value.trim().split(/[\s(]/)[0];
    return {
      final_verdict: null,
      bare: false,
      annotation: {
        raw: value,
        derived: FINAL_VERDICTS.includes(head) ? head : null,
      },
      reason: DECISION_RULE.FINAL_VERDICT_ANNOTATED,
    };
  }
  return {
    final_verdict: null,
    bare: false,
    annotation: null,
    reason: DECISION_RULE.FINAL_VERDICT_UNKNOWN,
  };
}

/**
 * Map the conformance verdict to the enforcement decision.
 *
 * The decision comes from the receiver's options, never from a record field:
 * a record that carries `enforcement_decision` or `requested_decision` cannot
 * select it. When the record asks for something other than the decision the
 * receiver's rule gives, the request is rejected and named in
 * `requested_decision_rejected`.
 *
 * @param {{ final_verdict?: unknown, reason?: unknown, order?: unknown,
 *           enforcement_decision?: unknown, requested_decision?: unknown }} input
 * @param {{ failDecisionByReason?: Record<string, string> }} [options]
 * @returns {{ schema: string,
 *             final_verdict: "PASS" | "FAIL" | "INCONCLUSIVE" | null,
 *             bare_final_verdict: boolean,
 *             annotation: { raw: string, derived: string | null } | null,
 *             reason: string | null,
 *             order: string | null,
 *             enforcement_decision: string,
 *             decision_rule: string,
 *             carries_effect: boolean,
 *             indeterminate: boolean,
 *             requested_decision_rejected: string | null }}
 */
export function toEnforcementDecision(input, options = {}) {
  const record = isPlainObject(input) ? input : {};
  const opts = isPlainObject(options) ? options : {};
  const verdict = classifyFinalVerdict(record.final_verdict);
  const reason = isNonEmptyString(record.reason) ? record.reason : null;

  let decision = ENFORCEMENT_DECISION.INDETERMINATE;
  let rule = verdict.reason ?? DECISION_RULE.FINAL_VERDICT_MISSING;

  if (verdict.bare) {
    if (verdict.final_verdict === FINAL_VERDICT.PASS) {
      decision = ENFORCEMENT_DECISION.PERMIT;
      rule = DECISION_RULE.PASS_PERMITS;
    } else if (verdict.final_verdict === FINAL_VERDICT.FAIL) {
      const byReason = isPlainObject(opts.failDecisionByReason)
        ? opts.failDecisionByReason
        : {};
      const mapped =
        reason !== null && Object.hasOwn(byReason, reason) ? byReason[reason] : null;
      if (mapped === null) {
        decision = ENFORCEMENT_DECISION.BLOCK;
        rule = DECISION_RULE.FAIL_BLOCKS;
      } else if (
        mapped === ENFORCEMENT_DECISION.REMEDIATE ||
        mapped === ENFORCEMENT_DECISION.ESCALATE ||
        mapped === ENFORCEMENT_DECISION.BLOCK
      ) {
        decision = mapped;
        rule = DECISION_RULE.FAIL_DECISION_BY_REASON;
      } else {
        // A FAIL never becomes permit or indeterminate through a mapping.
        decision = ENFORCEMENT_DECISION.BLOCK;
        rule = DECISION_RULE.FAIL_MAPPING_NOT_ALLOWED;
      }
    } else {
      decision = ENFORCEMENT_DECISION.INDETERMINATE;
      rule = DECISION_RULE.INCONCLUSIVE_FIXED_INDETERMINATE;
    }
  }

  const requested =
    record.enforcement_decision !== undefined
      ? record.enforcement_decision
      : record.requested_decision !== undefined
        ? record.requested_decision
        : null;
  const requestedRejected =
    requested !== null && requested !== decision ? String(requested) : null;

  return {
    schema: TWO_LEVEL_VERDICT_SCHEMA,
    final_verdict: verdict.final_verdict,
    bare_final_verdict: verdict.bare,
    annotation: verdict.annotation,
    reason,
    order: isNonEmptyString(record.order) ? record.order : null,
    enforcement_decision: decision,
    decision_rule: rule,
    carries_effect: decision === ENFORCEMENT_DECISION.PERMIT,
    indeterminate: decision === ENFORCEMENT_DECISION.INDETERMINATE,
    requested_decision_rejected: requestedRejected,
  };
}

/** True only for the one decision that carries an effect. */
export function isPermit(decision) {
  return decision === ENFORCEMENT_DECISION.PERMIT;
}

/**
 * Guard for a caller that is about to act on a decision: throws unless the
 * decision is exactly `permit`. `indeterminate` is refused with its own
 * message — it is not permit.
 */
export function assertPermit(decision) {
  if (decision === ENFORCEMENT_DECISION.INDETERMINATE) {
    throw new Error("indeterminate is not permit");
  }
  if (decision !== ENFORCEMENT_DECISION.PERMIT) {
    throw new Error(
      `enforcement decision ${JSON.stringify(decision)} is not permit`,
    );
  }
  return true;
}

/**
 * Guard for a caller that is not allowed to act: throws if the decision is
 * `permit`, and throws on any value that is not one of the five exact
 * enforcement decisions (so a spelled-out or annotated value cannot be read
 * as a non-permit by accident).
 */
export function assertNotPermit(decision) {
  if (decision === ENFORCEMENT_DECISION.PERMIT) {
    throw new Error("enforcement decision permit carries an effect");
  }
  if (!ENFORCEMENT_DECISIONS.includes(decision)) {
    throw new Error(
      `unknown enforcement decision: ${JSON.stringify(decision)}`,
    );
  }
  return true;
}

function getPath(evidence, path) {
  const parts = String(path).split(".");
  let current = evidence;
  for (const part of parts) {
    if (!isPlainObject(current) || !Object.hasOwn(current, part)) {
      return { present: false, value: undefined };
    }
    current = current[part];
  }
  return { present: true, value: current };
}

function sameValue(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a !== null && typeof a === "object") {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

/**
 * Evaluate one claim against the evidence.
 * Returns "pass" | "fail" | "unknown".
 */
function evaluateClaim(claim, evidence) {
  if (!isPlainObject(claim) || !isNonEmptyString(claim.field)) return "invalid";
  const op = claim.op ?? "eq";
  const { present, value } = getPath(evidence, claim.field);

  if (op === "exists") return present && value !== null && value !== undefined ? "pass" : "fail";
  if (op === "absent") return present && value !== null && value !== undefined ? "fail" : "pass";
  if (!present || value === undefined) return "unknown";

  switch (op) {
    case "eq":
      return sameValue(value, claim.value) ? "pass" : "fail";
    case "ne":
      return sameValue(value, claim.value) ? "fail" : "pass";
    case "gt":
      return typeof value === "number" && typeof claim.value === "number"
        ? value > claim.value ? "pass" : "fail"
        : "unknown";
    case "gte":
      return typeof value === "number" && typeof claim.value === "number"
        ? value >= claim.value ? "pass" : "fail"
        : "unknown";
    case "lt":
      return typeof value === "number" && typeof claim.value === "number"
        ? value < claim.value ? "pass" : "fail"
        : "unknown";
    case "lte":
      return typeof value === "number" && typeof claim.value === "number"
        ? value <= claim.value ? "pass" : "fail"
        : "unknown";
    case "in":
      return Array.isArray(claim.value)
        ? claim.value.some((item) => sameValue(item, value)) ? "pass" : "fail"
        : "invalid";
    case "not_in":
      return Array.isArray(claim.value)
        ? claim.value.some((item) => sameValue(item, value)) ? "fail" : "pass"
        : "invalid";
    case "includes":
      return Array.isArray(value)
        ? value.some((item) => sameValue(item, claim.value)) ? "pass" : "fail"
        : typeof value === "string" && typeof claim.value === "string"
          ? value.includes(claim.value) ? "pass" : "fail"
          : "unknown";
    default:
      return "invalid";
  }
}

function evaluateRule(rule, evidence) {
  if (typeof rule === "function") {
    try {
      const value = rule(evidence);
      if (value === true) return { outcome: "pass", failed: [], unknown: [] };
      if (value === false) return { outcome: "fail", failed: ["predicate"], unknown: [] };
      return { outcome: "unknown", failed: [], unknown: ["predicate"] };
    } catch {
      return { outcome: "invalid", failed: [], unknown: [] };
    }
  }
  if (Array.isArray(rule)) return evaluateRule({ all: rule }, evidence);
  if (!isPlainObject(rule)) return { outcome: "invalid", failed: [], unknown: [] };

  const mode = Array.isArray(rule.any) ? "any" : Array.isArray(rule.all) ? "all" : null;
  if (mode === null) return { outcome: "invalid", failed: [], unknown: [] };
  const claims = mode === "any" ? rule.any : rule.all;
  const failed = [];
  const unknown = [];
  let passed = 0;

  for (let i = 0; i < claims.length; i += 1) {
    const claim = claims[i];
    const result = evaluateClaim(claim, evidence);
    if (result === "invalid") return { outcome: "invalid", failed: [], unknown: [] };
    if (result === "pass") {
      passed += 1;
      if (mode === "any") return { outcome: "pass", failed: [], unknown: [] };
    } else if (result === "fail") {
      failed.push(isPlainObject(claim) && claim.field ? claim.field : `claim_${i}`);
    } else {
      unknown.push(isPlainObject(claim) && claim.field ? claim.field : `claim_${i}`);
    }
  }

  if (mode === "all") {
    if (failed.length > 0) return { outcome: "fail", failed, unknown };
    if (unknown.length > 0) return { outcome: "unknown", failed, unknown };
    return { outcome: "pass", failed: [], unknown: [] };
  }
  // any
  if (passed > 0) return { outcome: "pass", failed: [], unknown: [] };
  if (unknown.length > 0) return { outcome: "unknown", failed, unknown };
  return { outcome: "fail", failed, unknown };
}

/**
 * Check whether the reason recorded on a record is supported by the evidence
 * in that record.
 *
 * A reason is a claim the evidence can contradict. `reason_rules` is the
 * fixture's own reason list: each reason maps to a declarative rule
 * `{ all: [claim, ...] }` or `{ any: [claim, ...] }` (or a predicate function
 * for JS callers), where a claim is `{ field, op, value }` with
 * op ∈ eq | ne | gt | gte | lt | lte | in | not_in | includes | exists | absent.
 *
 * Outcomes:
 *   REASON_SUPPORTED      every required claim holds on the evidence
 *   REASON_NOT_SUPPORTED  the evidence contradicts the claim (or the reason is
 *                         not defined in the fixture's reason list)
 *   REASON_NOT_EVALUABLE  the evidence needed to decide is missing, or no
 *                         recorded reason / no rule table was supplied
 *
 * @param {{ recorded_reason?: unknown, evidence?: unknown,
 *           reason_rules?: unknown }} input
 * @returns {{ schema: string, status: string, supported: boolean,
 *             recorded_reason: string | null, reason: string,
 *             failed_claims: string[], incomplete_claims: string[] }}
 */
export function checkReasonSupport(input) {
  const record = isPlainObject(input) ? input : {};
  const recorded = record.recorded_reason;
  const base = {
    schema: TWO_LEVEL_VERDICT_SCHEMA,
    status: REASON_SUPPORT.NOT_EVALUABLE,
    supported: false,
    recorded_reason: isNonEmptyString(recorded) ? recorded : null,
    reason: REASON_SUPPORT_REASON.RECORDED_REASON_MISSING,
    failed_claims: [],
    incomplete_claims: [],
  };

  if (!isNonEmptyString(recorded)) return base;

  const reasonRules = record.reason_rules;
  if (!isPlainObject(reasonRules) && typeof reasonRules !== "function") {
    return { ...base, reason: REASON_SUPPORT_REASON.REASON_RULES_MISSING };
  }
  const evidence = record.evidence;
  if (!isPlainObject(evidence)) {
    return { ...base, reason: REASON_SUPPORT_REASON.EVIDENCE_MISSING };
  }

  const rule =
    typeof reasonRules === "function"
      ? reasonRules(recorded)
      : Object.hasOwn(reasonRules, recorded)
        ? reasonRules[recorded]
        : undefined;

  if (rule === undefined || rule === null) {
    return {
      ...base,
      status: REASON_SUPPORT.NOT_SUPPORTED,
      reason: REASON_SUPPORT_REASON.REASON_NOT_DEFINED,
    };
  }

  const evaluated = evaluateRule(rule, evidence);
  if (evaluated.outcome === "pass") {
    return {
      ...base,
      status: REASON_SUPPORT.SUPPORTED,
      supported: true,
      reason: REASON_SUPPORT_REASON.SUPPORTED,
    };
  }
  if (evaluated.outcome === "fail") {
    return {
      ...base,
      status: REASON_SUPPORT.NOT_SUPPORTED,
      reason: REASON_SUPPORT_REASON.CLAIM_CONTRADICTED,
      failed_claims: evaluated.failed,
      incomplete_claims: evaluated.unknown,
    };
  }
  if (evaluated.outcome === "unknown") {
    return {
      ...base,
      status: REASON_SUPPORT.NOT_EVALUABLE,
      reason: REASON_SUPPORT_REASON.EVIDENCE_INCOMPLETE,
      incomplete_claims: evaluated.unknown,
    };
  }
  return { ...base, reason: REASON_SUPPORT_REASON.RULE_INVALID };
}

/**
 * Evaluate a two-level record end to end: the enforcement decision from
 * `final_verdict`, and — when the receiver supplies `reason_rules` — whether
 * the reason recorded on the record is supported by that record's evidence.
 *
 * The recorded reason checked is `no_reliance_reason` when the record carries
 * that field (the WG2 replay fixture), otherwise `reason`.
 *
 * A record is valid only when its final verdict is bare and its recorded
 * reason (when checked) is supported. The enforcement decision is unaffected
 * by reason support: an indeterminate decision stays indeterminate while the
 * record it came from is invalid.
 *
 * @param {Record<string, unknown>} record
 * @param {{ reason_rules?: unknown, failDecisionByReason?: Record<string, string> }} [options]
 */
export function evaluateTwoLevelVerdict(record, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const rec = isPlainObject(record) ? record : {};
  const decision = toEnforcementDecision(rec, opts);

  let reasonCheck = null;
  let recordValid = decision.bare_final_verdict;
  if (opts.reason_rules !== undefined) {
    const recorded = Object.hasOwn(rec, "no_reliance_reason")
      ? rec.no_reliance_reason
      : rec.reason;
    reasonCheck = checkReasonSupport({
      recorded_reason: recorded,
      evidence: rec.evidence,
      reason_rules: opts.reason_rules,
    });
    recordValid = recordValid && reasonCheck.supported;
  }

  return {
    ...decision,
    reason_check: reasonCheck,
    record_valid: recordValid,
  };
}
