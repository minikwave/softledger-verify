/**
 * Handoff profile verdict — the profile layer over the receiver-verdict core.
 *
 * Source: the W3C Agent Protocol Community Group thread "Worked example of
 * approval during an agent handoff" (public-agentprotocol, 2026-12-31) and the
 * 15-case approver-authority candidate (Agent-Authority-Conformance/
 * aps-conformance-suite PR #318, `candidates/aeoess-approver-authority`).
 * There, a stranger approving an order gave the same result as the customer
 * approving it, deleting a field from both sides still applied, an undeclared
 * scenario raised instead of holding, and a change record stamped after the
 * action still named the actor. The profile layer answers those four rows.
 *
 * Layering: the receiver-verdict core (`wimse-receiver-verdict`) decides
 * ALLOW / REFUSE / STALE / NOT_EVALUABLE over a delegated authorization. This
 * module is the separate profile layer for the handoff fields the core does
 * not carry: `approver_id`, `required_fields`, `scenario`, `change_recorded_at`
 * and the authority state at dispatch. v0.3.0 is left untouched; nothing here
 * changes an existing module.
 *
 * v0.4.0 — receiver-pinned requirements (breaking-clean from v0.4.0-draft):
 *   - The requirement table is the receiver's: `options.scenarios` when given
 *     (source "receiver"), otherwise `DEFAULT_HANDOFF_SCENARIOS` (source
 *     "default"). Every result records `requirementTableSource` and
 *     `requirementTableDigest` (sha256 of the canonical resolved table) so the
 *     receipt shows which table decided.
 *   - A record's `required_fields` is additive only: the effective list is the
 *     receiver-pinned scenario list UNION the record's additions. A record
 *     list that omits any receiver-required field (including the empty list
 *     `[]`) is `NOT_EVALUABLE` `required_fields_narrowed` (`narrowedFields`).
 *   - `revocation_policy` is decided by the receiver (`options.revocationPolicy`,
 *     default `strict` = at_dispatch). A record's `revocation_policy` or
 *     `authority_checked_at` never selects the policy; with
 *     `options.recordRevocationPolicy: "refuse"` a record that carries its own
 *     `revocation_policy` is `NOT_EVALUABLE` `revocation_policy_self_issued`.
 *   - The clock basis is a proven prerequisite: `record.clock` must be `exact`.
 *     Omitted, `interval_straddle`, `holder_only` or unknown values are
 *     `NOT_EVALUABLE` `clock_basis_not_proven`; only an `exact` clock lets a
 *     timestamp comparison decide an order (sequence numbers still decide a
 *     same-second pair).
 *
 * Outcomes (fixed precedence: REFUSE > HOLD_RECONFIRM > NOT_EVALUABLE > ALLOW):
 *
 *   ALLOW            every profile check is proven and satisfied; one effect.
 *   REFUSE           a proven mismatch or prohibited act: an approver other
 *                    than the one whose authority is relied on, required fields
 *                    that differ between approval and action, a change recorded
 *                    after the action, authority revoked before dispatch.
 *   HOLD_RECONFIRM   a later approval that conflicts with the approved content
 *                    and names no approver. It cannot override the approval,
 *                    but it is a conflicting signal, so dispatch is held until
 *                    the principal reconfirms (`conflicting_unattributed_approval`).
 *                    This state is kept distinct from NOT_EVALUABLE: it is not
 *                    missing evidence, it is a conflict that needs a person.
 *   NOT_EVALUABLE    missing or unproven evidence, never a pass: no approver
 *                    recorded, required field absent on either side, unknown
 *                    scenario, change order not proven, missing change record,
 *                    authority order not proven, a record that tries to narrow
 *                    the receiver's required fields, a clock basis that is not
 *                    proven exact, a self-issued revocation policy when the
 *                    receiver refuses one, or an unknown field in the closed
 *                    shape. Never throws.
 *
 * Fixed reason names follow the named cells agreed on the thread:
 *   approver_id_missing / approver_mismatch
 *   required_field_missing / required_field_value_mismatch / required_fields_narrowed
 *   scenario_unknown
 *   change_record_missing / change_recorded_after_action / change_order_not_proven
 *   authority_revoked_before_dispatch / authority_order_not_proven /
 *   dispatch_instant_missing / revocation_policy_self_issued
 *   clock_basis_not_proven
 *   conflicting_unattributed_approval
 *   unknown_field
 * plus `expected_approver_missing`, `required_fields_invalid` and the
 * fail-closed `evaluation_error`.
 *
 * Time: instants must be ISO 8601 date-times with an explicit offset (Z or
 * ±hh:mm); anything else is treated as an unproven time, never as local time.
 * The clock basis is proven only by `clock: "exact"`; omitted, "interval_straddle",
 * "holder_only" or any other value is NOT_EVALUABLE `clock_basis_not_proven`.
 * On an exact clock a same-second change or revocation proves no order: a
 * sequence number on the record (`change_sequence` / `revoke_sequence` against
 * `action.sequence`) is needed to show which came first.
 *
 * Closed shape: by default (`options.closed !== false`) any field outside the
 * profile shape — top level, inside `approval`, `action`, `reconfirmation` or a
 * `later_approvals` entry — makes the record NOT_EVALUABLE (`unknown_field`)
 * with the paths in `unknownFields`. With `{ closed: false }` the unknown
 * fields are still reported in `unknownFields` and evaluation continues.
 */

import { createHash } from "node:crypto";

export const HANDOFF_PROFILE_SCHEMA = "softledger-verify.handoff-profile.v1";

export const HANDOFF_VERDICT = Object.freeze({
  ALLOW: "ALLOW",
  REFUSE: "REFUSE",
  HOLD_RECONFIRM: "HOLD_RECONFIRM",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

/** Audit order: strongest state first. Only ALLOW carries an effect. */
export const HANDOFF_VERDICTS = Object.freeze([
  HANDOFF_VERDICT.REFUSE,
  HANDOFF_VERDICT.HOLD_RECONFIRM,
  HANDOFF_VERDICT.NOT_EVALUABLE,
  HANDOFF_VERDICT.ALLOW,
]);

export const HANDOFF_REASON = Object.freeze({
  APPROVED: "approved",
  APPROVER_ID_MISSING: "approver_id_missing",
  APPROVER_MISMATCH: "approver_mismatch",
  EXPECTED_APPROVER_MISSING: "expected_approver_missing",
  REQUIRED_FIELD_MISSING: "required_field_missing",
  REQUIRED_FIELD_VALUE_MISMATCH: "required_field_value_mismatch",
  REQUIRED_FIELDS_INVALID: "required_fields_invalid",
  REQUIRED_FIELDS_NARROWED: "required_fields_narrowed",
  SCENARIO_UNKNOWN: "scenario_unknown",
  CHANGE_RECORD_MISSING: "change_record_missing",
  CHANGE_RECORDED_AFTER_ACTION: "change_recorded_after_action",
  CHANGE_ORDER_NOT_PROVEN: "change_order_not_proven",
  AUTHORITY_REVOKED_BEFORE_DISPATCH: "authority_revoked_before_dispatch",
  AUTHORITY_ORDER_NOT_PROVEN: "authority_order_not_proven",
  DISPATCH_INSTANT_MISSING: "dispatch_instant_missing",
  REVOCATION_POLICY_SELF_ISSUED: "revocation_policy_self_issued",
  CLOCK_BASIS_NOT_PROVEN: "clock_basis_not_proven",
  CONFLICTING_UNATTRIBUTED_APPROVAL: "conflicting_unattributed_approval",
  UNKNOWN_FIELD: "unknown_field",
  EVALUATION_ERROR: "evaluation_error",
});

/** Which verdict each reason belongs to. Every reason maps to exactly one. */
export const HANDOFF_REASON_VERDICT = Object.freeze({
  [HANDOFF_REASON.APPROVED]: HANDOFF_VERDICT.ALLOW,
  [HANDOFF_REASON.APPROVER_ID_MISSING]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.APPROVER_MISMATCH]: HANDOFF_VERDICT.REFUSE,
  [HANDOFF_REASON.EXPECTED_APPROVER_MISSING]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.REQUIRED_FIELD_MISSING]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.REQUIRED_FIELD_VALUE_MISMATCH]: HANDOFF_VERDICT.REFUSE,
  [HANDOFF_REASON.REQUIRED_FIELDS_INVALID]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.REQUIRED_FIELDS_NARROWED]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.SCENARIO_UNKNOWN]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.CHANGE_RECORD_MISSING]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.CHANGE_RECORDED_AFTER_ACTION]: HANDOFF_VERDICT.REFUSE,
  [HANDOFF_REASON.CHANGE_ORDER_NOT_PROVEN]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.AUTHORITY_REVOKED_BEFORE_DISPATCH]: HANDOFF_VERDICT.REFUSE,
  [HANDOFF_REASON.AUTHORITY_ORDER_NOT_PROVEN]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.DISPATCH_INSTANT_MISSING]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.REVOCATION_POLICY_SELF_ISSUED]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.CLOCK_BASIS_NOT_PROVEN]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.CONFLICTING_UNATTRIBUTED_APPROVAL]: HANDOFF_VERDICT.HOLD_RECONFIRM,
  [HANDOFF_REASON.UNKNOWN_FIELD]: HANDOFF_VERDICT.NOT_EVALUABLE,
  [HANDOFF_REASON.EVALUATION_ERROR]: HANDOFF_VERDICT.NOT_EVALUABLE,
});

export const HANDOFF_CLOCK_BASIS = Object.freeze({
  EXACT: "exact",
  INTERVAL_STRADDLE: "interval_straddle",
  HOLDER_ONLY: "holder_only",
});

export const HANDOFF_REVOCATION_POLICY = Object.freeze({
  STRICT: "strict",
  AT_DISPATCH: "at_dispatch",
  AT_APPROVAL: "at_approval",
});

export const HANDOFF_REQUIREMENT_TABLE_SOURCE = Object.freeze({
  DEFAULT: "default",
  RECEIVER: "receiver",
});

export const HANDOFF_REVOCATION_POLICY_SOURCE = Object.freeze({
  DEFAULT: "default",
  RECEIVER: "receiver",
});

/**
 * Built-in scenario declarations. A scenario names the required fields that
 * must be present on BOTH sides (approval content and action content). The
 * receiver declares its own pinned table with `options.scenarios` (it replaces
 * this table; the result records `requirementTableSource: "receiver"` and the
 * table digest); a scenario not in the effective table is `scenario_unknown`,
 * never a throw. A record's own `required_fields` may only add to the pinned
 * list, never narrow it.
 */
export const DEFAULT_HANDOFF_SCENARIOS = Object.freeze({
  order_handoff: Object.freeze({
    required_fields: Object.freeze(["amount", "delivery_address"]),
  }),
  payment_handoff: Object.freeze({
    required_fields: Object.freeze(["amount", "recipient"]),
  }),
});

const KNOWN_TOP_LEVEL = new Set([
  "scenario",
  "required_fields",
  "approval",
  "action",
  "expected_approver_id",
  "change_recorded_at",
  "change_sequence",
  "revocation_policy",
  "authority_checked_at",
  "revoked_at",
  "revoke_sequence",
  "later_approvals",
  "reconfirmation",
  "clock",
  "checked_at",
]);

const KNOWN_APPROVAL_KEYS = new Set(["approver_id", "given_at", "content"]);
const KNOWN_ACTION_KEYS = new Set(["content", "performed_at", "sequence"]);
const KNOWN_LATER_APPROVAL_KEYS = new Set(["approver_id", "given_at", "content", "sequence"]);
const KNOWN_RECONFIRMATION_KEYS = new Set(["approver_id", "at", "content"]);

// ISO 8601 date-time with an explicit offset. No local-time interpretation.
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

const VERDICT_RANK = Object.freeze({
  [HANDOFF_VERDICT.ALLOW]: 0,
  [HANDOFF_VERDICT.NOT_EVALUABLE]: 1,
  [HANDOFF_VERDICT.HOLD_RECONFIRM]: 2,
  [HANDOFF_VERDICT.REFUSE]: 3,
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isMissingValue(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === "string" && value.trim().length === 0) return true;
  return false;
}

function isStringArray(value) {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && item.length > 0)
  );
}

/** Deterministic JSON with sorted object keys, used for value equality. */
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

/** Parse an ISO 8601 instant with an explicit offset. Returns ms or null. */
export function parseHandoffInstant(value) {
  if (typeof value !== "string" || !ISO_INSTANT.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function collectUnknownFields(record) {
  const unknown = [];
  if (!isPlainObject(record)) return unknown;
  for (const key of Object.keys(record)) {
    if (!KNOWN_TOP_LEVEL.has(key)) unknown.push(key);
  }
  const nested = (obj, prefix, known) => {
    if (!isPlainObject(obj)) return;
    for (const key of Object.keys(obj)) {
      if (!known.has(key)) unknown.push(`${prefix}.${key}`);
    }
  };
  nested(record.approval, "approval", KNOWN_APPROVAL_KEYS);
  nested(record.action, "action", KNOWN_ACTION_KEYS);
  nested(record.reconfirmation, "reconfirmation", KNOWN_RECONFIRMATION_KEYS);
  if (Array.isArray(record.later_approvals)) {
    record.later_approvals.forEach((entry, index) => {
      nested(entry, `later_approvals[${index}]`, KNOWN_LATER_APPROVAL_KEYS);
    });
  }
  return unknown;
}

function resolveScenario(registry, id) {
  if (typeof id !== "string" || id.length === 0) return null;
  if (!Object.hasOwn(registry, id)) return null;
  const def = registry[id];
  let fields;
  if (Array.isArray(def)) fields = def;
  else if (isPlainObject(def) && Array.isArray(def.required_fields)) {
    fields = def.required_fields;
  } else return null;
  if (!isStringArray(fields)) return null;
  return { required_fields: fields };
}

function hasField(content, field) {
  if (!isPlainObject(content)) return false;
  if (!Object.hasOwn(content, field)) return false;
  return !isMissingValue(content[field]);
}

function normalizeExpected(value) {
  if (typeof value === "string") return value.trim().length > 0 ? [value] : null;
  if (Array.isArray(value)) {
    const list = value.filter((item) => isNonEmptyString(item));
    return list.length === value.length && list.length > 0 ? list : null;
  }
  return null;
}

/**
 * Resolve a scenario table into a canonical, comparable shape: every own key
 * sorted, each value `{ required_fields: [...] }` when the entry is valid and
 * `null` when it is not (so a malformed pin still changes the digest).
 */
function resolveRequirementTable(registry) {
  const resolved = {};
  for (const key of Object.keys(registry).sort()) {
    const def = resolveScenario(registry, key);
    resolved[key] = def ? { required_fields: [...def.required_fields] } : null;
  }
  return resolved;
}

function digestResolvedRequirementTable(resolved) {
  return createHash("sha256").update(canonical(resolved)).digest("hex");
}

/**
 * Digest of a receiver-pinned requirement table (sha256 hex over the canonical
 * resolved table). Pass the same `options.scenarios` object to compare pins.
 * @param {Record<string, { required_fields: string[] } | string[]>} [scenarios]
 * @returns {string} 64-char lowercase hex sha256
 */
export function digestHandoffRequirementTable(scenarios) {
  const registry = isPlainObject(scenarios) ? scenarios : DEFAULT_HANDOFF_SCENARIOS;
  return digestResolvedRequirementTable(resolveRequirementTable(registry));
}

/**
 * The revocation policy is the receiver's option, never the record's.
 * `strict` (the default) and `at_dispatch` select at_dispatch; `at_approval`
 * selects at_approval. An unknown value fails closed to strict at_dispatch.
 */
function resolveReceiverRevocationPolicy(opts) {
  if (opts.revocationPolicy === HANDOFF_REVOCATION_POLICY.AT_APPROVAL) {
    return {
      policy: HANDOFF_REVOCATION_POLICY.AT_APPROVAL,
      source: HANDOFF_REVOCATION_POLICY_SOURCE.RECEIVER,
    };
  }
  if (
    opts.revocationPolicy === HANDOFF_REVOCATION_POLICY.STRICT ||
    opts.revocationPolicy === HANDOFF_REVOCATION_POLICY.AT_DISPATCH
  ) {
    return {
      policy: HANDOFF_REVOCATION_POLICY.AT_DISPATCH,
      source: HANDOFF_REVOCATION_POLICY_SOURCE.RECEIVER,
    };
  }
  return {
    policy: HANDOFF_REVOCATION_POLICY.AT_DISPATCH,
    source: HANDOFF_REVOCATION_POLICY_SOURCE.DEFAULT,
  };
}

/**
 * Compare two instants. Only an explicitly `exact` clock lets the second
 * decide when two instants differ; a same-second pair, and any record whose
 * clock is not proven exact, is ordered only by sequence numbers (the clock
 * guard separately makes a non-exact clock NOT_EVALUABLE).
 *
 * @returns {"before" | "after" | "same" | "not_proven"} where "same" means
 *   same second with no sequence proof, and "not_proven" means no proof either way.
 */
function orderInstants({ earlierMs, laterMs, earlierSeq, laterSeq, clock }) {
  const exact = clock === HANDOFF_CLOCK_BASIS.EXACT;
  const sequencesKnown = Number.isInteger(earlierSeq) && Number.isInteger(laterSeq);
  if (exact) {
    const aSec = Math.floor(earlierMs / 1000);
    const bSec = Math.floor(laterMs / 1000);
    if (aSec < bSec) return "before";
    if (aSec > bSec) return "after";
  }
  if (!sequencesKnown) return "not_proven";
  if (earlierSeq < laterSeq) return "before";
  if (earlierSeq > laterSeq) return "after";
  return "not_proven";
}

function evaluateChangeOrder(record, action) {
  const raw = record.change_recorded_at;
  if (isMissingValue(raw)) {
    return {
      status: "missing",
      finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.CHANGE_RECORD_MISSING },
    };
  }
  const recorded = parseHandoffInstant(raw);
  if (recorded === null) {
    return {
      status: "not_proven",
      finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.CHANGE_ORDER_NOT_PROVEN },
    };
  }
  const performed = parseHandoffInstant(action.performed_at);
  const checked = parseHandoffInstant(record.checked_at);
  const reference = performed !== null ? performed : checked;
  if (reference === null) {
    return {
      status: "not_proven",
      finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.CHANGE_ORDER_NOT_PROVEN },
    };
  }
  const order = orderInstants({
    earlierMs: recorded,
    laterMs: reference,
    earlierSeq: record.change_sequence,
    laterSeq: action.sequence,
    clock: record.clock,
  });
  if (order === "before") return { status: "before", finding: null };
  if (order === "after") {
    return {
      status: "after",
      finding: { verdict: HANDOFF_VERDICT.REFUSE, reason: HANDOFF_REASON.CHANGE_RECORDED_AFTER_ACTION },
    };
  }
  return {
    status: "not_proven",
    finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.CHANGE_ORDER_NOT_PROVEN },
  };
}

function evaluateAuthorityAtDispatch(record, action, policy) {
  const applicable = Object.hasOwn(record, "revoked_at") || Object.hasOwn(record, "authority_checked_at");
  if (!applicable) return { applicable: false };
  if (policy === HANDOFF_REVOCATION_POLICY.AT_APPROVAL) {
    return { applicable: true, policy, status: "checked_at_approval", finding: null };
  }
  const raw = record.revoked_at;
  if (isMissingValue(raw)) {
    return { applicable: true, policy, status: "no_revocation", finding: null };
  }
  const revoked = parseHandoffInstant(raw);
  if (revoked === null) {
    return {
      applicable: true,
      policy,
      status: "order_not_proven",
      finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.AUTHORITY_ORDER_NOT_PROVEN },
    };
  }
  const performed = parseHandoffInstant(action.performed_at);
  const checked = parseHandoffInstant(record.checked_at);
  const dispatch = performed !== null ? performed : checked;
  if (dispatch === null) {
    return {
      applicable: true,
      policy,
      status: "dispatch_instant_missing",
      finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.DISPATCH_INSTANT_MISSING },
    };
  }
  const order = orderInstants({
    earlierMs: revoked,
    laterMs: dispatch,
    earlierSeq: record.revoke_sequence,
    laterSeq: action.sequence,
    clock: record.clock,
  });
  if (order === "before") {
    return {
      applicable: true,
      policy,
      status: "revoked_before_dispatch",
      finding: { verdict: HANDOFF_VERDICT.REFUSE, reason: HANDOFF_REASON.AUTHORITY_REVOKED_BEFORE_DISPATCH },
    };
  }
  if (order === "after") {
    return { applicable: true, policy, status: "present_at_dispatch", finding: null };
  }
  return {
    applicable: true,
    policy,
    status: "order_not_proven",
    finding: { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.AUTHORITY_ORDER_NOT_PROVEN },
  };
}

function emptyResult() {
  return {
    schema: HANDOFF_PROFILE_SCHEMA,
    verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
    reason: HANDOFF_REASON.EVALUATION_ERROR,
    reasons: [HANDOFF_REASON.EVALUATION_ERROR],
    effect: "NONE",
    effectCount: 0,
    actionable: false,
    askPerson: true,
    reconfirmRequired: false,
    scenario: null,
    closed: true,
    unknownFields: [],
    requirementTableSource: null,
    requirementTableDigest: null,
    requiredFields: [],
    narrowedFields: [],
    approverStatus: "unknown",
    governingApproval: null,
    missingFields: [],
    mismatchedFields: [],
    changeOrder: "not_applicable",
    revocationPolicy: null,
    revocationPolicySource: null,
    authorityCheck: "not_applicable",
    reconfirmed: false,
  };
}

function finish(out, findings) {
  let verdict = HANDOFF_VERDICT.ALLOW;
  for (const finding of findings) {
    if (VERDICT_RANK[finding.verdict] > VERDICT_RANK[verdict]) verdict = finding.verdict;
  }
  let reason;
  let reasons;
  if (verdict === HANDOFF_VERDICT.ALLOW) {
    reason = HANDOFF_REASON.APPROVED;
    reasons = [reason];
  } else {
    reason = findings.find((finding) => finding.verdict === verdict).reason;
    // Primary reason first, then the remaining findings in check order.
    reasons = [reason];
    for (const finding of findings) {
      if (!reasons.includes(finding.reason)) reasons.push(finding.reason);
    }
  }
  const allow = verdict === HANDOFF_VERDICT.ALLOW;
  out.verdict = verdict;
  out.reason = reason;
  out.reasons = reasons;
  out.effect = allow ? "ONE" : "NONE";
  out.effectCount = allow ? 1 : 0;
  out.actionable = allow;
  out.askPerson =
    verdict === HANDOFF_VERDICT.NOT_EVALUABLE || verdict === HANDOFF_VERDICT.HOLD_RECONFIRM;
  out.reconfirmRequired = verdict === HANDOFF_VERDICT.HOLD_RECONFIRM;
  return out;
}

/**
 * Evaluate the handoff profile over a record. Pure, deterministic, offline.
 * Never throws: malformed or hostile input resolves to NOT_EVALUABLE.
 *
 * @param {object} record
 * @param {{
 *   closed?: boolean,
 *   scenarios?: Record<string, { required_fields: string[] } | string[]>,
 *   revocationPolicy?: "strict" | "at_dispatch" | "at_approval",
 *   recordRevocationPolicy?: "ignore" | "refuse",
 * }} [options] receiver-pinned options (never taken from the record)
 * @returns {object} verdict record (see `schemas/handoff-profile-verdict.v1.schema.json`)
 */
export function evaluateHandoffProfile(record, options) {
  const out = emptyResult();
  try {
    return evaluate(record, options, out);
  } catch {
    // Fail closed: an evaluation error is never a pass and never a throw.
    out.verdict = HANDOFF_VERDICT.NOT_EVALUABLE;
    out.reason = HANDOFF_REASON.EVALUATION_ERROR;
    out.reasons = [HANDOFF_REASON.EVALUATION_ERROR];
    out.effect = "NONE";
    out.effectCount = 0;
    out.actionable = false;
    out.askPerson = true;
    out.reconfirmRequired = false;
    return out;
  }
}

function evaluate(record, options, out) {
  const opts = isPlainObject(options) ? options : {};
  const closed = opts.closed !== false;
  out.closed = closed;

  // The requirement table belongs to the receiver: options.scenarios when
  // supplied, otherwise the built-in table. The result carries its source and
  // digest so the receipt pins which table decided. This runs before the
  // record is read so that even a fail-closed evaluation_error carries it.
  const receiverTable = isPlainObject(opts.scenarios) ? opts.scenarios : null;
  const registry = receiverTable ?? DEFAULT_HANDOFF_SCENARIOS;
  out.requirementTableSource = receiverTable
    ? HANDOFF_REQUIREMENT_TABLE_SOURCE.RECEIVER
    : HANDOFF_REQUIREMENT_TABLE_SOURCE.DEFAULT;
  out.requirementTableDigest = digestResolvedRequirementTable(resolveRequirementTable(registry));

  const isRecord = isPlainObject(record);
  out.scenario = isRecord && typeof record.scenario === "string" ? record.scenario : null;
  const scenario = out.scenario;

  out.unknownFields = collectUnknownFields(record);
  if (closed && out.unknownFields.length > 0) {
    out.unknownFields = [...out.unknownFields];
    return finish(out, [
      { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.UNKNOWN_FIELD },
    ]);
  }

  const scenarioDef = resolveScenario(registry, scenario);
  if (!scenarioDef) {
    return finish(out, [
      { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.SCENARIO_UNKNOWN },
    ]);
  }

  // Receiver-pinned required fields, additive only. The record may add fields
  // to check on both sides; a record list that omits any receiver-required
  // field (including []) is refused as a narrowing attempt.
  const tableFields = [...scenarioDef.required_fields];
  let recordFields = null;
  if (Object.hasOwn(record, "required_fields") && record.required_fields !== undefined) {
    if (!isStringArray(record.required_fields)) {
      return finish(out, [
        { verdict: HANDOFF_VERDICT.NOT_EVALUABLE, reason: HANDOFF_REASON.REQUIRED_FIELDS_INVALID },
      ]);
    }
    recordFields = [...record.required_fields];
  }
  const narrowedFields = [];
  const requiredFields = [...tableFields];
  if (recordFields !== null) {
    for (const field of tableFields) {
      if (!recordFields.includes(field)) narrowedFields.push(field);
    }
    for (const field of recordFields) {
      if (!requiredFields.includes(field)) requiredFields.push(field);
    }
  }
  out.requiredFields = requiredFields;
  out.narrowedFields = narrowedFields;

  const expected = normalizeExpected(record.expected_approver_id);
  const approval = isPlainObject(record.approval) ? record.approval : {};
  const action = isPlainObject(record.action) ? record.action : {};
  const laterApprovals = Array.isArray(record.later_approvals) ? record.later_approvals : [];
  const hasReconfirmation =
    Object.hasOwn(record, "reconfirmation") &&
    record.reconfirmation !== undefined &&
    record.reconfirmation !== null;

  // Governing approval: the approval relied on, replaced by a later approval
  // from the expected approver, or by an explicit reconfirmation.
  let governing = {
    source: "approval",
    approverId: approval.approver_id,
    content: approval.content,
  };
  let conflict = false;
  for (const entry of laterApprovals) {
    const later = isPlainObject(entry) ? entry : {};
    const laterApprover = later.approver_id;
    if (
      expected &&
      isNonEmptyString(laterApprover) &&
      expected.includes(laterApprover)
    ) {
      governing = { source: "later_approval", approverId: laterApprover, content: later.content };
      conflict = false;
      continue;
    }
    const differs =
      later.content !== undefined && canonical(later.content) !== canonical(governing.content);
    // A later approval with an approver who is known but not entitled cannot
    // replace the approval and is set aside. An unattributed one that conflicts
    // is a signal that cannot be ignored -> hold for reconfirmation.
    if (differs && !isNonEmptyString(laterApprover)) conflict = true;
  }
  let reconfirmed = false;
  if (hasReconfirmation) {
    const reconfirmation = isPlainObject(record.reconfirmation) ? record.reconfirmation : {};
    governing = {
      source: "reconfirmation",
      approverId: reconfirmation.approver_id,
      content: reconfirmation.content,
    };
    conflict = false;
    reconfirmed = true;
  }
  out.governingApproval = governing.source;

  const findings = [];

  // 1. approver_id — missing is not evaluable, a different account is refused.
  let approverStatus = "unknown";
  if (!isNonEmptyString(governing.approverId)) {
    approverStatus = "missing";
    findings.push({
      verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
      reason: HANDOFF_REASON.APPROVER_ID_MISSING,
    });
  } else if (!expected) {
    approverStatus = "unknown";
    findings.push({
      verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
      reason: HANDOFF_REASON.EXPECTED_APPROVER_MISSING,
    });
  } else if (!expected.includes(governing.approverId)) {
    approverStatus = "mismatch";
    findings.push({
      verdict: HANDOFF_VERDICT.REFUSE,
      reason: HANDOFF_REASON.APPROVER_MISMATCH,
    });
  } else {
    approverStatus = "match";
  }
  out.approverStatus = approverStatus;
  if (hasReconfirmation && approverStatus !== "match") reconfirmed = false;
  out.reconfirmed = reconfirmed;

  // 2. required_fields — checked on both sides. Absence on either side is not
  // evaluable; a value that differs between the approval and the action refuses.
  // A record list that drops a receiver-required field is not evaluable.
  if (narrowedFields.length > 0) {
    findings.push({
      verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
      reason: HANDOFF_REASON.REQUIRED_FIELDS_NARROWED,
    });
  }
  const missingFields = [];
  for (const field of requiredFields) {
    if (!hasField(governing.content, field)) missingFields.push({ side: "approval", field });
    if (!hasField(action.content, field)) missingFields.push({ side: "action", field });
  }
  out.missingFields = missingFields;
  if (missingFields.length > 0) {
    findings.push({
      verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
      reason: HANDOFF_REASON.REQUIRED_FIELD_MISSING,
    });
  } else {
    const mismatchedFields = [];
    for (const field of requiredFields) {
      if (canonical(governing.content[field]) !== canonical(action.content[field])) {
        mismatchedFields.push(field);
      }
    }
    out.mismatchedFields = mismatchedFields;
    if (mismatchedFields.length > 0) {
      findings.push({
        verdict: HANDOFF_VERDICT.REFUSE,
        reason: HANDOFF_REASON.REQUIRED_FIELD_VALUE_MISMATCH,
      });
    }
  }

  // 3. conflicting unattributed later approval -> hold for reconfirmation.
  if (conflict) {
    findings.push({
      verdict: HANDOFF_VERDICT.HOLD_RECONFIRM,
      reason: HANDOFF_REASON.CONFLICTING_UNATTRIBUTED_APPROVAL,
    });
  }

  // 4. change_recorded_at against performed_at (or checked_at when nothing
  // was performed). Present key (even null) means a change record is expected.
  if (Object.hasOwn(record, "change_recorded_at")) {
    const change = evaluateChangeOrder(record, action);
    out.changeOrder = change.status;
    if (change.finding) findings.push(change.finding);
  }

  // 5. authority at dispatch under the receiver's revocation policy. The
  // record's own revocation_policy / authority_checked_at never select the
  // policy; with recordRevocationPolicy "refuse" a record that carries its own
  // revocation_policy is not evaluable.
  const receiverPolicy = resolveReceiverRevocationPolicy(opts);
  if (
    opts.recordRevocationPolicy === "refuse" &&
    Object.hasOwn(record, "revocation_policy") &&
    !isMissingValue(record.revocation_policy)
  ) {
    findings.push({
      verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
      reason: HANDOFF_REASON.REVOCATION_POLICY_SELF_ISSUED,
    });
  }
  const authority = evaluateAuthorityAtDispatch(record, action, receiverPolicy.policy);
  if (authority.applicable) {
    out.revocationPolicy = authority.policy;
    out.revocationPolicySource = receiverPolicy.source;
    out.authorityCheck = authority.status;
    if (authority.finding) findings.push(authority.finding);
  }

  // 6. clock basis — the receiver requires a proven exact clock. Omitted,
  // interval_straddle, holder_only or any unknown value leaves every timestamp
  // unprovable and is never a pass.
  if (record.clock !== HANDOFF_CLOCK_BASIS.EXACT) {
    findings.push({
      verdict: HANDOFF_VERDICT.NOT_EVALUABLE,
      reason: HANDOFF_REASON.CLOCK_BASIS_NOT_PROVEN,
    });
  }

  return finish(out, findings);
}

/**
 * Refuse to attach an effect to a verdict that is not ALLOW.
 * @param {{ verdict?: string, effectCount?: number }} result
 */
export function assertNoHandoffEffect(result) {
  if (
    result?.verdict !== HANDOFF_VERDICT.ALLOW &&
    (result?.effectCount ?? 0) !== 0
  ) {
    throw new Error("HANDOFF_VERDICT_NOT_ALLOWABLE_WITH_EFFECT");
  }
  return true;
}

/** Count the four outcomes for a set of verdicts. Only ALLOW carries an effect. */
export function summarizeHandoffVerdicts(results) {
  const counts = {
    ALLOW: 0,
    REFUSE: 0,
    HOLD_RECONFIRM: 0,
    NOT_EVALUABLE: 0,
  };
  for (const result of results ?? []) {
    if (Object.hasOwn(counts, result?.verdict)) counts[result.verdict] += 1;
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return {
    total,
    counts,
    effectCount: counts.ALLOW,
    askPersonCount: counts.NOT_EVALUABLE + counts.HOLD_RECONFIRM,
    reconfirmRequiredCount: counts.HOLD_RECONFIRM,
  };
}
