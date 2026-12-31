/**
 * WIMSE receiver verdict — four states when a receiver holds a delegated
 * authorization (offline).
 *
 * An authenticated identity is not an authorization verdict. When a receiver
 * cannot evaluate the authorization it holds, the honest answer is neither
 * "allowed" nor "refused". This module makes the four outcomes explicit and
 * keeps each one distinct:
 *
 *   ALLOW           every prerequisite is proven and satisfied; the receiver
 *                   may take one effect.
 *   REFUSE          a proven mismatch (invalid signature, identity mismatch, a
 *                   delegation hop whose signature does not verify, a violated
 *                   scope, a denying policy). A refusal is a finding, not a
 *                   missing input.
 *   STALE           the evidence is proven to be past its validity instant. A
 *                   stale proof is neither accepted nor refused on its merits;
 *                   it must be re-obtained.
 *   NOT_EVALUABLE   a prerequisite is missing or unknown: security-context
 *                   provenance not confirmed, delegation chain incomplete, a
 *                   hop does not show its signature algorithm, or signature /
 *                   identity / scope / policy / freshness is unknown. Absence
 *                   of evidence proves neither the claim nor its negation.
 *
 * Precedence is fixed: a proven mismatch (REFUSE) first, then proven staleness
 * (STALE), then anything unknown (NOT_EVALUABLE), and only then ALLOW. A
 * NOT_EVALUABLE verdict never produces an effect and never calls the
 * presenter a failure; it asks a person. For an audit list that records
 * "authorized / denied", the audit outcome adds NOT_EVALUABLE and STALE as
 * first-class outcomes beside ALLOW and REFUSE (AUDIT_OUTCOMES).
 *
 * Determinism: the function reads only its argument. Missing fields are
 * UNKNOWN, never a pass.
 */

export const RECEIVER_VERDICT_SCHEMA =
  "softledger-verify.wimse-receiver-verdict.v1";

export const RECEIVER_VERDICT = Object.freeze({
  ALLOW: "ALLOW",
  REFUSE: "REFUSE",
  STALE: "STALE",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

/**
 * The audit outcome vocabulary. ALLOW and REFUSE are the two entries an
 * "authorized / denied" list already has; NOT_EVALUABLE and STALE are the two
 * that list was missing.
 */
export const AUDIT_OUTCOMES = Object.freeze([
  RECEIVER_VERDICT.ALLOW,
  RECEIVER_VERDICT.REFUSE,
  RECEIVER_VERDICT.STALE,
  RECEIVER_VERDICT.NOT_EVALUABLE,
]);

export const RECEIVER_REASON = Object.freeze({
  AUTHORIZED: "AUTHORIZED",
  // proven mismatch -> REFUSE
  SIGNATURE_INVALID: "SIGNATURE_INVALID",
  IDENTITY_MISMATCH: "IDENTITY_MISMATCH",
  DELEGATION_HOP_SIGNATURE_INVALID: "DELEGATION_HOP_SIGNATURE_INVALID",
  SCOPE_VIOLATION: "SCOPE_VIOLATION",
  POLICY_DENIED: "POLICY_DENIED",
  // proven stale -> STALE
  EVIDENCE_STALE: "EVIDENCE_STALE",
  // missing or unknown -> NOT_EVALUABLE
  PROVENANCE_UNCONFIRMED: "PROVENANCE_UNCONFIRMED",
  DELEGATION_CHAIN_INCOMPLETE: "DELEGATION_CHAIN_INCOMPLETE",
  ALGORITHM_NOT_VISIBLE: "ALGORITHM_NOT_VISIBLE",
  SIGNATURE_UNKNOWN: "SIGNATURE_UNKNOWN",
  IDENTITY_UNKNOWN: "IDENTITY_UNKNOWN",
  DELEGATION_HOP_SIGNATURE_UNKNOWN: "DELEGATION_HOP_SIGNATURE_UNKNOWN",
  SCOPE_UNKNOWN: "SCOPE_UNKNOWN",
  POLICY_UNKNOWN: "POLICY_UNKNOWN",
  FRESHNESS_UNKNOWN: "FRESHNESS_UNKNOWN",
});

export const FRESHNESS = Object.freeze({
  FRESH: "FRESH",
  STALE: "STALE",
  UNKNOWN: "UNKNOWN",
});

const PROVENANCE_VALUES = Object.freeze(["VERIFIED", "UNCONFIRMED", "ABSENT"]);
const SIGNATURE_VALUES = Object.freeze(["VALID", "INVALID", "UNKNOWN"]);
const IDENTITY_VALUES = Object.freeze(["MATCH", "MISMATCH", "UNKNOWN"]);
const SCOPE_VALUES = Object.freeze(["SATISFIED", "VIOLATED", "UNKNOWN"]);
const POLICY_VALUES = Object.freeze(["PERMITTED", "DENIED", "UNKNOWN"]);
const FRESHNESS_VALUES = Object.freeze(["FRESH", "STALE", "UNKNOWN"]);

function oneOf(value, allowed, fallback) {
  return typeof value === "string" && allowed.includes(value) ? value : fallback;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Freshness from two instants. A validity instant at or before the evaluation
 * instant is STALE (a proof valid "until 10:00" is not valid at 10:00). A
 * missing or unparsable instant is UNKNOWN, never FRESH.
 *
 * @param {{ evaluatedAt?: string, validUntil?: string }} input
 * @returns {"FRESH" | "STALE" | "UNKNOWN"}
 */
export function freshnessState(input) {
  const evaluatedAt = Date.parse(input?.evaluatedAt);
  const validUntil = Date.parse(input?.validUntil);
  if (!Number.isFinite(evaluatedAt) || !Number.isFinite(validUntil)) {
    return FRESHNESS.UNKNOWN;
  }
  if (validUntil <= evaluatedAt) return FRESHNESS.STALE;
  return FRESHNESS.FRESH;
}

function normalizeHop(hop) {
  if (typeof hop === "string") {
    return {
      algorithm: isNonEmptyString(hop) ? hop : null,
      signature: "UNKNOWN",
    };
  }
  const algorithm =
    hop && isNonEmptyString(hop.algorithm) ? hop.algorithm : null;
  let signature = "UNKNOWN";
  if (hop && hop.signatureValid === true) signature = "VALID";
  else if (hop && hop.signatureValid === false) signature = "INVALID";
  else if (hop && hop.signature === "VALID") signature = "VALID";
  else if (hop && hop.signature === "INVALID") signature = "INVALID";
  return { algorithm, signature };
}

function normalizeFreshness(value) {
  if (typeof value === "string") {
    return oneOf(value, FRESHNESS_VALUES, FRESHNESS.UNKNOWN);
  }
  if (value && typeof value === "object") {
    if (typeof value.evaluatedAt === "string" || typeof value.validUntil === "string") {
      return freshnessState(value);
    }
    return oneOf(value.state, FRESHNESS_VALUES, FRESHNESS.UNKNOWN);
  }
  return FRESHNESS.UNKNOWN;
}

/**
 * Evaluate a receiver verdict over the evidence the receiver holds.
 *
 * @param {{
 *   securityContext?: string | { provenance?: string },
 *   provenance?: string,
 *   delegation?: { chainComplete?: boolean, hops?: Array<string | { algorithm?: string, signatureValid?: boolean }> },
 *   signature?: "VALID" | "INVALID" | "UNKNOWN" | null,
 *   identity?: "MATCH" | "MISMATCH" | "UNKNOWN" | null,
 *   scope?: "SATISFIED" | "VIOLATED" | "UNKNOWN" | null,
 *   policy?: "PERMITTED" | "DENIED" | "UNKNOWN" | null,
 *   freshness?: "FRESH" | "STALE" | "UNKNOWN" | { evaluatedAt?: string, validUntil?: string } | null
 * }} input
 */
export function evaluateReceiverVerdict(input = {}) {
  const context = input?.securityContext;
  // Absent or unrecognized security context is UNCONFIRMED, not VERIFIED.
  const provenance = oneOf(
    context && typeof context === "object" ? context.provenance : (context ?? input?.provenance),
    PROVENANCE_VALUES,
    "UNCONFIRMED",
  );
  const signature = oneOf(input?.signature, SIGNATURE_VALUES, "UNKNOWN");
  const identity = oneOf(input?.identity, IDENTITY_VALUES, "UNKNOWN");
  const scope = oneOf(input?.scope, SCOPE_VALUES, "UNKNOWN");
  const policy = oneOf(input?.policy, POLICY_VALUES, "UNKNOWN");
  const freshness = normalizeFreshness(input?.freshness);

  const delegation = input?.delegation;
  const rawHops = Array.isArray(delegation?.hops) ? delegation.hops : [];
  const hops = rawHops.map(normalizeHop);
  const chainComplete = delegation?.chainComplete === true;
  const hopAlgorithms = hops.map((hop) => hop.algorithm);
  const algorithmsVisible =
    hops.length > 0 && hops.every((hop) => hop.algorithm !== null);
  const firstHopWithoutAlgorithm = hops.findIndex((hop) => hop.algorithm === null);
  const firstHopInvalidSignature = hops.findIndex((hop) => hop.signature === "INVALID");
  const firstHopUnknownSignature = hops.findIndex((hop) => hop.signature === "UNKNOWN");

  // Phase 1 — a proven mismatch refuses, whatever else is unknown.
  const refusals = [];
  if (signature === "INVALID") refusals.push(RECEIVER_REASON.SIGNATURE_INVALID);
  if (identity === "MISMATCH") refusals.push(RECEIVER_REASON.IDENTITY_MISMATCH);
  if (firstHopInvalidSignature >= 0) {
    refusals.push(RECEIVER_REASON.DELEGATION_HOP_SIGNATURE_INVALID);
  }
  if (scope === "VIOLATED") refusals.push(RECEIVER_REASON.SCOPE_VIOLATION);
  if (policy === "DENIED") refusals.push(RECEIVER_REASON.POLICY_DENIED);

  // Phase 2 — proven staleness is its own outcome, not a refusal.
  const staleness = freshness === "STALE" ? [RECEIVER_REASON.EVIDENCE_STALE] : [];

  // Phase 3 — anything unknown is NOT_EVALUABLE, never an allow.
  const unknown = [];
  if (provenance !== "VERIFIED") unknown.push(RECEIVER_REASON.PROVENANCE_UNCONFIRMED);
  if (!chainComplete) unknown.push(RECEIVER_REASON.DELEGATION_CHAIN_INCOMPLETE);
  if (firstHopWithoutAlgorithm >= 0) unknown.push(RECEIVER_REASON.ALGORITHM_NOT_VISIBLE);
  if (signature !== "VALID") unknown.push(RECEIVER_REASON.SIGNATURE_UNKNOWN);
  if (identity !== "MATCH") unknown.push(RECEIVER_REASON.IDENTITY_UNKNOWN);
  if (firstHopUnknownSignature >= 0) {
    unknown.push(RECEIVER_REASON.DELEGATION_HOP_SIGNATURE_UNKNOWN);
  }
  if (scope !== "SATISFIED") unknown.push(RECEIVER_REASON.SCOPE_UNKNOWN);
  if (policy !== "PERMITTED") unknown.push(RECEIVER_REASON.POLICY_UNKNOWN);
  if (freshness !== "FRESH") unknown.push(RECEIVER_REASON.FRESHNESS_UNKNOWN);

  let verdict;
  let reasons;
  if (refusals.length > 0) {
    verdict = RECEIVER_VERDICT.REFUSE;
    reasons = [...refusals, ...staleness, ...unknown];
  } else if (staleness.length > 0) {
    verdict = RECEIVER_VERDICT.STALE;
    reasons = [...staleness, ...unknown];
  } else if (unknown.length > 0) {
    verdict = RECEIVER_VERDICT.NOT_EVALUABLE;
    reasons = unknown;
  } else {
    verdict = RECEIVER_VERDICT.ALLOW;
    reasons = [RECEIVER_REASON.AUTHORIZED];
  }

  const allow = verdict === RECEIVER_VERDICT.ALLOW;
  return {
    schema: RECEIVER_VERDICT_SCHEMA,
    verdict,
    reason: reasons[0],
    reasons,
    auditOutcome: verdict,
    effect: allow ? "ONE" : "NONE",
    effectCount: allow ? 1 : 0,
    actionable: allow,
    askPerson: verdict === RECEIVER_VERDICT.NOT_EVALUABLE,
    authorizationEvaluable: verdict !== RECEIVER_VERDICT.NOT_EVALUABLE,
    provenance,
    chainComplete,
    algorithmsVisible,
    hopAlgorithms,
    signature,
    identity,
    scope,
    policy,
    freshness,
  };
}

/**
 * Refuse to attach an effect to a verdict that is not ALLOW.
 * @param {{ verdict?: string, effectCount?: number }} result
 */
export function assertNoEffect(result) {
  if (
    result?.verdict !== RECEIVER_VERDICT.ALLOW &&
    (result?.effectCount ?? 0) !== 0
  ) {
    throw new Error("VERDICT_NOT_ALLOWABLE_WITH_EFFECT");
  }
  return true;
}

/**
 * Count the four audit outcomes for a set of verdicts (for example one
 * synthetic grid). Only ALLOW carries an effect.
 * @param {Array<{ verdict: string }>} results
 */
export function summarizeReceiverVerdicts(results) {
  const counts = {
    ALLOW: 0,
    REFUSE: 0,
    STALE: 0,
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
    askPersonCount: counts.NOT_EVALUABLE,
  };
}
