/**
 * NTI revocation promptness profile — `nti.revocation.promptness/1`.
 *
 * Promptness and post-application correctness are different claims with
 * different failure modes. A verifier can satisfy every ordering and
 * post-application rule and still allow calls for an hour after receiving a
 * valid revocation. Keeping promptness in a separate, explicitly versioned
 * profile lets an ordering result stay independent of latency.
 *
 * Rules pinned by this profile:
 *
 *   - `received_at` and `applied_at` are on the verifier's own clock.
 *     `applied_at` comes from the authenticated verifier position that the
 *     application profile defines (logical verifier identity, epoch,
 *     sequence). This measures the verifier-reported delay; it is not
 *     independent proof of the delay.
 *   - Promptness is evaluated only where ordering is established. When the
 *     commit, quorum or authenticated position is unavailable, the verdict
 *     is NOT_EVALUABLE as well — never a pass over unknown order.
 *   - Within `delay_bound` → PASS. Over the bound → FAIL on this layer
 *     only; post-application correctness is left to its own profile.
 *   - If either time is missing → NOT_EVALUABLE for delay, never a zero
 *     delay. A missing or invalid time never becomes 0 ms.
 *   - With no bound named → at most ALLOW_CONDITIONAL, on a bound being
 *     supplied. `delay_bound_source` records where the bound came from:
 *     `profile-named`, `deployment-named`, or `unnamed`. An unnamed bound is
 *     never applied, so an unnamed source is at most ALLOW_CONDITIONAL.
 *   - `clock_basis` records what the times rest on: `verifier_reported`
 *     (the default) or `independently_witnessed`. A verifier-reported clock
 *     carries the caveat in the record: it measures the verifier-reported
 *     delay, not independent proof of it.
 *   - `promptness_verdict` sits beside `application_verdict`. This layer
 *     never computes or rewrites the application verdict; an over-bound
 *     delay fails the promptness layer only.
 *   - A delay exactly at the bound is within it: at-bound → PASS.
 *   - `applied_at` earlier than `received_at` (negative delay) is
 *     NOT_EVALUABLE: it cannot be turned into a pass, and never becomes a
 *     zero delay.
 *
 * Offline and side-effect free. The caller supplies the times, the
 * authenticated position and the ordering evidence observation.
 */

export const NTI_PROMPTNESS_PROFILE = "nti.revocation.promptness/1";
export const NTI_PROMPTNESS_SCHEMA =
  "softledger.nti-revocation-promptness-verdict.v1";
export const NTI_PROMPTNESS_LAYER = "promptness";

export const NTI_PROMPTNESS_DELAY_BOUND_SOURCE = Object.freeze({
  PROFILE_NAMED: "profile-named",
  DEPLOYMENT_NAMED: "deployment-named",
  UNNAMED: "unnamed",
});

export const NTI_PROMPTNESS_CLOCK_BASIS = Object.freeze({
  VERIFIER_REPORTED: "verifier_reported",
  INDEPENDENTLY_WITNESSED: "independently_witnessed",
});

export const NTI_PROMPTNESS_CLOCK_CAVEAT =
  "VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF";

export const NTI_PROMPTNESS_APPLICATION_VERDICT = "NOT_EVALUATED_HERE";

export const NTI_PROMPTNESS_VERDICT = Object.freeze({
  PASS: "PASS",
  FAIL: "FAIL",
  NOT_EVALUABLE: "NOT_EVALUABLE",
  ALLOW_CONDITIONAL: "ALLOW_CONDITIONAL",
});

export const NTI_PROMPTNESS_REASON = Object.freeze({
  WITHIN_DELAY_BOUND: "WITHIN_DELAY_BOUND",
  DELAY_EXCEEDS_BOUND: "DELAY_EXCEEDS_BOUND",
  DELAY_BOUND_NOT_NAMED: "DELAY_BOUND_NOT_NAMED",
  DELAY_BOUND_INVALID: "DELAY_BOUND_INVALID",
  DELAY_BOUND_SOURCE_INVALID: "DELAY_BOUND_SOURCE_INVALID",
  CLOCK_BASIS_INVALID: "CLOCK_BASIS_INVALID",
  ORDERING_NOT_ESTABLISHED: "ORDERING_NOT_ESTABLISHED",
  TIME_MISSING: "TIME_MISSING",
  TIME_INVALID: "TIME_INVALID",
  APPLIED_BEFORE_RECEIVED: "APPLIED_BEFORE_RECEIVED",
  PROFILE_UNSUPPORTED: "PROFILE_UNSUPPORTED",
  POSITION_INVALID: "POSITION_INVALID",
  POSITION_SCOPE_MISMATCH: "POSITION_SCOPE_MISMATCH",
});

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isEpoch(value) {
  return (
    (typeof value === "string" && value.length > 0) ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function normalizePosition(position) {
  if (!position || typeof position !== "object" || Array.isArray(position)) {
    return null;
  }
  if (
    !isNonEmptyString(position.verifierIdentity) ||
    !isEpoch(position.epoch) ||
    !Number.isInteger(position.sequence) ||
    position.sequence < 0
  ) {
    return null;
  }
  return {
    verifierIdentity: position.verifierIdentity,
    epoch: position.epoch,
    sequence: position.sequence,
    ...(isNonEmptyString(position.contentHash)
      ? { contentHash: position.contentHash }
      : {}),
  };
}

function orderingEstablishedFrom(input, position) {
  if (!position) return false;
  if (
    isNonEmptyString(input?.verifierIdentity) &&
    position.verifierIdentity !== input.verifierIdentity
  ) {
    return false;
  }
  const ordering = input?.ordering;
  if (!ordering || typeof ordering !== "object" || Array.isArray(ordering)) {
    return false;
  }
  if (ordering.established === false) return false;
  if (ordering.established === true) return true;
  return (
    ordering.commit === true &&
    ordering.quorum === true &&
    ordering.positionAuthenticated === true
  );
}

function parseTime(raw) {
  if (raw === undefined || raw === null) {
    return { status: "MISSING", ms: null };
  }
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { status: "MISSING", ms: null };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    return { status: "INVALID", ms: null };
  }
  return { status: "OK", ms };
}

const DELAY_BOUND_SOURCES = new Set(
  Object.values(NTI_PROMPTNESS_DELAY_BOUND_SOURCE),
);
const CLOCK_BASES = new Set(Object.values(NTI_PROMPTNESS_CLOCK_BASIS));

function normalizeClockBasis(input) {
  const raw = input?.clock_basis ?? input?.clockBasis;
  if (raw === undefined || raw === null) {
    return { status: "OK", basis: NTI_PROMPTNESS_CLOCK_BASIS.VERIFIER_REPORTED };
  }
  if (typeof raw !== "string" || !CLOCK_BASES.has(raw)) {
    return { status: "INVALID", basis: null };
  }
  return { status: "OK", basis: raw };
}

function declaredDelayBoundSource(input) {
  const candidates = [
    input?.delay_bound_source,
    input?.delayBoundSource,
    input?.delay_bound && typeof input.delay_bound === "object"
      ? input.delay_bound.source
      : undefined,
    input?.delayBound && typeof input.delayBound === "object"
      ? input.delayBound.source
      : undefined,
  ];
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== null) return candidate;
  }
  return undefined;
}

function normalizeDelayBound(input) {
  const candidates = [
    input?.delayBoundSeconds,
    input?.delay_bound?.seconds,
    typeof input?.delay_bound === "number" ? input.delay_bound : undefined,
    typeof input?.delayBound === "number" ? input.delayBound : undefined,
    input?.delayBound?.seconds,
  ];
  let raw;
  for (const candidate of candidates) {
    if (candidate !== undefined) {
      raw = candidate;
      break;
    }
  }

  const declared = declaredDelayBoundSource(input);
  if (
    declared !== undefined &&
    (typeof declared !== "string" || !DELAY_BOUND_SOURCES.has(declared))
  ) {
    return { status: "INVALID_SOURCE", seconds: null, ms: null, source: null };
  }

  if (raw === undefined || raw === null) {
    // No bound value in the record: whatever was declared, the bound is unnamed.
    return {
      status: "ABSENT",
      seconds: null,
      ms: null,
      source: NTI_PROMPTNESS_DELAY_BOUND_SOURCE.UNNAMED,
    };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    return {
      status: "INVALID",
      seconds: null,
      ms: null,
      source:
        declared ?? NTI_PROMPTNESS_DELAY_BOUND_SOURCE.DEPLOYMENT_NAMED,
    };
  }
  if (declared === NTI_PROMPTNESS_DELAY_BOUND_SOURCE.UNNAMED) {
    // A bound labelled unnamed is not applied: unnamed is at most
    // ALLOW_CONDITIONAL, never a PASS or FAIL against a value.
    return {
      status: "ABSENT",
      seconds: null,
      ms: null,
      source: NTI_PROMPTNESS_DELAY_BOUND_SOURCE.UNNAMED,
    };
  }
  return {
    status: "OK",
    seconds: raw,
    ms: raw * 1000,
    source: declared ?? NTI_PROMPTNESS_DELAY_BOUND_SOURCE.DEPLOYMENT_NAMED,
  };
}

function verdictResult({
  verdict,
  reason,
  orderingEstablished,
  receivedAt,
  appliedAt,
  delayMs,
  delayBound,
  position,
  profile,
  clockBasis,
}) {
  const delaySource =
    clockBasis === NTI_PROMPTNESS_CLOCK_BASIS.INDEPENDENTLY_WITNESSED
      ? "INDEPENDENTLY_WITNESSED"
      : clockBasis === NTI_PROMPTNESS_CLOCK_BASIS.VERIFIER_REPORTED
        ? "VERIFIER_REPORTED"
        : null;
  return {
    schema: NTI_PROMPTNESS_SCHEMA,
    profile,
    layer: NTI_PROMPTNESS_LAYER,
    verdict,
    promptness_verdict: verdict,
    application_verdict: NTI_PROMPTNESS_APPLICATION_VERDICT,
    pass: verdict === NTI_PROMPTNESS_VERDICT.PASS,
    fail: verdict === NTI_PROMPTNESS_VERDICT.FAIL,
    conditional: verdict === NTI_PROMPTNESS_VERDICT.ALLOW_CONDITIONAL,
    reason,
    orderingEstablished,
    receivedAt,
    appliedAt: orderingEstablished ? appliedAt : null,
    appliedAtSource: orderingEstablished
      ? "AUTHENTICATED_VERIFIER_POSITION"
      : null,
    delayMs,
    delayBoundSeconds: delayBound?.seconds ?? null,
    delayBoundMs: delayBound?.ms ?? null,
    delay_bound_source: delayBound?.source ?? null,
    clock_basis: clockBasis,
    clock_basis_caveat:
      clockBasis === NTI_PROMPTNESS_CLOCK_BASIS.VERIFIER_REPORTED
        ? NTI_PROMPTNESS_CLOCK_CAVEAT
        : null,
    position,
    delaySource,
    postApplicationCorrectness: "NOT_EVALUATED_HERE",
    independentOfApplicationRules: true,
    layerOnly: verdict === NTI_PROMPTNESS_VERDICT.FAIL,
    actionable: false,
  };
}

/**
 * Evaluate the promptness layer for one revocation.
 *
 * @param {{
 *   profile?: string,
 *   grantId?: string,
 *   verifierIdentity: string,
 *   receivedAt?: string,
 *   appliedAt?: string,
 *   received_at?: string,
 *   applied_at?: string,
 *   position?: { verifierIdentity: string, epoch: string | number,
 *                sequence: number, contentHash?: string },
 *   ordering?: { established?: boolean, commit?: boolean, quorum?: boolean,
 *                positionAuthenticated?: boolean },
 *   delayBoundSeconds?: number,
 *   delayBound?: { seconds?: number, source?: string } | number,
 *   delay_bound?: { seconds?: number, source?: string } | number,
 *   delay_bound_source?: "profile-named" | "deployment-named" | "unnamed",
 *   delayBoundSource?: "profile-named" | "deployment-named" | "unnamed",
 *   clock_basis?: "verifier_reported" | "independently_witnessed",
 *   clockBasis?: "verifier_reported" | "independently_witnessed"
 * }} input
 */
export function evaluateRevocationPromptness(input) {
  const profile = input?.profile ?? NTI_PROMPTNESS_PROFILE;
  const clock = normalizeClockBasis(input);
  const clockBasis = clock.basis;
  const receivedRaw = input?.receivedAt ?? input?.received_at ?? null;
  const appliedRaw = input?.appliedAt ?? input?.applied_at ?? null;
  const position = normalizePosition(input?.position);
  const delayBound = normalizeDelayBound(input);

  if (profile !== NTI_PROMPTNESS_PROFILE) {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.PROFILE_UNSUPPORTED,
      orderingEstablished: false,
      receivedAt: typeof receivedRaw === "string" ? receivedRaw : null,
      appliedAt: null,
      delayMs: null,
      delayBound,
      position: null,
      profile,
      clockBasis,
    });
  }
  if (clock.status === "INVALID") {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.CLOCK_BASIS_INVALID,
      orderingEstablished: false,
      receivedAt: typeof receivedRaw === "string" ? receivedRaw : null,
      appliedAt: null,
      delayMs: null,
      delayBound,
      position: null,
      profile,
      clockBasis: null,
    });
  }
  if (delayBound.status === "INVALID_SOURCE") {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.DELAY_BOUND_SOURCE_INVALID,
      orderingEstablished: false,
      receivedAt: typeof receivedRaw === "string" ? receivedRaw : null,
      appliedAt: null,
      delayMs: null,
      delayBound,
      position: null,
      profile,
      clockBasis,
    });
  }

  if (!position) {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.POSITION_INVALID,
      orderingEstablished: false,
      receivedAt: typeof receivedRaw === "string" ? receivedRaw : null,
      appliedAt: null,
      delayMs: null,
      delayBound,
      position: null,
      profile,
      clockBasis,
    });
  }
  if (
    !isNonEmptyString(input?.verifierIdentity) ||
    position.verifierIdentity !== input.verifierIdentity
  ) {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.POSITION_SCOPE_MISMATCH,
      orderingEstablished: false,
      receivedAt: typeof receivedRaw === "string" ? receivedRaw : null,
      appliedAt: null,
      delayMs: null,
      delayBound,
      position,
      profile,
      clockBasis,
    });
  }

  const orderingEstablished = orderingEstablishedFrom(input, position);
  if (!orderingEstablished) {
    // Never pass (or fail on latency) over an unknown order.
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.ORDERING_NOT_ESTABLISHED,
      orderingEstablished: false,
      receivedAt: typeof receivedRaw === "string" ? receivedRaw : null,
      appliedAt: null,
      delayMs: null,
      delayBound,
      position,
      profile,
      clockBasis,
    });
  }

  const received = parseTime(receivedRaw);
  const applied = parseTime(appliedRaw);
  if (received.status !== "OK" || applied.status !== "OK") {
    const invalid =
      received.status === "INVALID" || applied.status === "INVALID";
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: invalid
        ? NTI_PROMPTNESS_REASON.TIME_INVALID
        : NTI_PROMPTNESS_REASON.TIME_MISSING,
      orderingEstablished: true,
      receivedAt: received.status === "OK" ? receivedRaw : null,
      appliedAt: applied.status === "OK" ? appliedRaw : null,
      delayMs: null,
      delayBound,
      position,
      profile,
      clockBasis,
    });
  }

  const delayMs = applied.ms - received.ms;
  if (delayMs < 0) {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.APPLIED_BEFORE_RECEIVED,
      orderingEstablished: true,
      receivedAt: receivedRaw,
      appliedAt: appliedRaw,
      delayMs,
      delayBound,
      position,
      profile,
      clockBasis,
    });
  }

  if (delayBound.status === "ABSENT") {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.ALLOW_CONDITIONAL,
      reason: NTI_PROMPTNESS_REASON.DELAY_BOUND_NOT_NAMED,
      orderingEstablished: true,
      receivedAt: receivedRaw,
      appliedAt: appliedRaw,
      delayMs,
      delayBound,
      position,
      profile,
      clockBasis,
    });
  }
  if (delayBound.status === "INVALID") {
    return verdictResult({
      verdict: NTI_PROMPTNESS_VERDICT.NOT_EVALUABLE,
      reason: NTI_PROMPTNESS_REASON.DELAY_BOUND_INVALID,
      orderingEstablished: true,
      receivedAt: receivedRaw,
      appliedAt: appliedRaw,
      delayMs,
      delayBound,
      position,
      profile,
      clockBasis,
    });
  }

  const withinBound = delayMs <= delayBound.ms;
  return verdictResult({
    verdict: withinBound
      ? NTI_PROMPTNESS_VERDICT.PASS
      : NTI_PROMPTNESS_VERDICT.FAIL,
    reason: withinBound
      ? NTI_PROMPTNESS_REASON.WITHIN_DELAY_BOUND
      : NTI_PROMPTNESS_REASON.DELAY_EXCEEDS_BOUND,
    orderingEstablished: true,
    receivedAt: receivedRaw,
    appliedAt: appliedRaw,
    delayMs,
    delayBound,
    position,
    profile,
    clockBasis,
  });
}
