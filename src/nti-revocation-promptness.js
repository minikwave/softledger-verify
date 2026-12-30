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
 *     supplied.
 *   - `applied_at` earlier than `received_at` is NOT_EVALUABLE: it cannot
 *     be turned into a negative-delay pass.
 *
 * Offline and side-effect free. The caller supplies the times, the
 * authenticated position and the ordering evidence observation.
 */

export const NTI_PROMPTNESS_PROFILE = "nti.revocation.promptness/1";
export const NTI_PROMPTNESS_SCHEMA =
  "softledger.nti-revocation-promptness-verdict.v1";
export const NTI_PROMPTNESS_LAYER = "promptness";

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
  if (raw === undefined || raw === null) {
    return { status: "ABSENT", seconds: null, ms: null };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    return { status: "INVALID", seconds: null, ms: null };
  }
  return { status: "OK", seconds: raw, ms: raw * 1000 };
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
}) {
  return {
    schema: NTI_PROMPTNESS_SCHEMA,
    profile,
    layer: NTI_PROMPTNESS_LAYER,
    verdict,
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
    position,
    delaySource: "VERIFIER_REPORTED",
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
 *   delayBound?: { seconds?: number } | number,
 *   delay_bound?: { seconds?: number } | number
 * }} input
 */
export function evaluateRevocationPromptness(input) {
  const profile = input?.profile ?? NTI_PROMPTNESS_PROFILE;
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
  });
}
