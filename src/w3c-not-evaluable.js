/**
 * W3C Agent Trust Protocol CG — conservative NOT_EVALUABLE helper.
 *
 * When the evidence the receiver holds did not come from one agreed order,
 * the honest verdict is NOT_EVALUABLE:
 *
 *   - two signed records for the same grant and the same verifier identity
 *     disagree on order
 *   - the same sequence number appears with different content
 *   - a verifier epoch change makes sequences incomparable without a
 *     transition record
 *   - a governing rule says the authority's instant governs but does not say
 *     which instant governs
 *   - authority evidence is absent
 *
 * NOT_EVALUABLE fails closed: it chooses neither record and calls no one a
 * failure on the strength of the disagreement. A sequence number is scoped by
 * verifier identity AND epoch, so a key rotation or log reset cannot make
 * incomparable records look consecutive.
 *
 * Conformance invariance: `authorityEffectiveAt` is never read in the default
 * CONFORMANCE mode. Adding, changing or removing that field cannot alter the
 * verdict or the output.
 */

export const VERDICT = Object.freeze({
  EVALUATED: "EVALUATED",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

export const NOT_EVALUABLE_REASON = Object.freeze({
  ORDER_CONFLICT: "ORDER_CONFLICT",
  SAME_SEQUENCE_DIFFERENT_CONTENT: "SAME_SEQUENCE_DIFFERENT_CONTENT",
  EPOCH_GAP: "EPOCH_GAP",
  AUTHORITY_INSTANT_UNSPECIFIED: "AUTHORITY_INSTANT_UNSPECIFIED",
  AUTHORITY_EVIDENCE_ABSENT: "AUTHORITY_EVIDENCE_ABSENT",
  EVIDENCE_SCOPE_MISMATCH: "EVIDENCE_SCOPE_MISMATCH",
  SEQUENCE_SCOPE_INVALID: "SEQUENCE_SCOPE_INVALID",
});

function notEvaluable(reason) {
  return {
    verdict: VERDICT.NOT_EVALUABLE,
    reason,
    choose: null,
    decision: null,
    governing: null,
    recordsConsidered: 0,
    authorityEffectiveAtRead: false,
    callAnyoneFailure: false,
  };
}

function recordKey(record) {
  return `${record.epoch}:${record.sequence}:${record.contentHash}`;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isRecordComparable(record) {
  return (
    isNonEmptyString(record.verifierIdentity) &&
    (typeof record.epoch === "string" && record.epoch.length > 0 ||
      typeof record.epoch === "number") &&
    Number.isInteger(record.sequence) &&
    isNonEmptyString(record.contentHash) &&
    (record.decision === "ALLOW" || record.decision === "DENY")
  );
}

function epochId(record) {
  return String(record.epoch);
}

/**
 * Compare two verifier-sequence records scoped by verifier identity and epoch.
 *
 * @param {{ verifierIdentity: string, epoch: string | number, sequence: number,
 *           contentHash: string }} a
 * @param {{ verifierIdentity: string, epoch: string | number, sequence: number,
 *           contentHash: string }} b
 * @param {Array<{ verifierIdentity: string, fromEpoch: string | number,
 *                 toEpoch: string | number }>} [transitions]
 * @returns {{ relation: "SAME" | "BEFORE" | "AFTER" | "INCOMPARABLE" | "CONFLICT",
 *             reason: string | null }}
 */
export function compareSequence(a, b, transitions = []) {
  if (a.verifierIdentity !== b.verifierIdentity) {
    return { relation: "INCOMPARABLE", reason: "VERIFIER_IDENTITY_MISMATCH" };
  }
  if (String(a.epoch) === String(b.epoch)) {
    if (a.sequence === b.sequence) {
      if (a.contentHash !== b.contentHash) {
        return {
          relation: "CONFLICT",
          reason: NOT_EVALUABLE_REASON.SAME_SEQUENCE_DIFFERENT_CONTENT,
        };
      }
      return { relation: "SAME", reason: null };
    }
    return a.sequence < b.sequence
      ? { relation: "BEFORE", reason: null }
      : { relation: "AFTER", reason: null };
  }
  // Different epochs: comparable only through a recorded transition chain.
  const path = epochPath(a.verifierIdentity, String(a.epoch), String(b.epoch), transitions);
  if (!path) {
    return { relation: "INCOMPARABLE", reason: NOT_EVALUABLE_REASON.EPOCH_GAP };
  }
  return path === "a-before-b"
    ? { relation: "BEFORE", reason: null }
    : { relation: "AFTER", reason: null };
}

function buildEpochGraph(verifierIdentity, transitions) {
  const graph = new Map();
  const add = (from, to) => {
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from).add(to);
  };
  for (const t of transitions ?? []) {
    if (!t || t.verifierIdentity !== verifierIdentity) continue;
    const from = String(t.fromEpoch);
    const to = String(t.toEpoch);
    if (from === to) continue;
    // A transition record makes the two epochs comparable. Direction is kept
    // for ordering; reachability is treated as a comparable component.
    add(from, to);
    add(to, from);
  }
  return graph;
}

function epochPath(verifierIdentity, fromEpoch, toEpoch, transitions) {
  const graph = buildEpochGraph(verifierIdentity, transitions);
  // Breadth-first reachability: if they connect, order epochs by the directed
  // transition (fromEpoch -> toEpoch is newer).
  const seen = new Set([fromEpoch]);
  const queue = [fromEpoch];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur === toEpoch) {
      // Determine direction using the original directed edges.
      const directed = (transitions ?? []).filter(
        (t) => t && t.verifierIdentity === verifierIdentity,
      );
      return reaches(directed, fromEpoch, toEpoch)
        ? "a-before-b"
        : reaches(directed, toEpoch, fromEpoch)
          ? "b-before-a"
          : "a-before-b";
    }
    for (const next of graph.get(cur) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return null;
}

function reaches(directed, from, to) {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const t of directed) {
      if (String(t.fromEpoch) !== cur) continue;
      const next = String(t.toEpoch);
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Evaluate authority order for a grant from the records a receiver holds.
 *
 * @param {{
 *   grantId: string,
 *   verifierIdentity: string,
 *   records: Array<{
 *     grantId: string,
 *     verifierIdentity: string,
 *     epoch: string | number,
 *     sequence: number,
 *     contentHash: string,
 *     decision: "ALLOW" | "DENY",
 *     appliedAt?: string,
 *     authorityEffectiveAt?: string
 *   }>,
 *   transitions?: Array<{ verifierIdentity: string, fromEpoch: string | number,
 *                         toEpoch: string | number }>,
 *   replicaOrders?: Array<Array<string>>,
 *   governingRule?: { dependsOnAuthorityInstant?: boolean,
 *                     instant?: "specified" | "unspecified" | string },
 *   mode?: "CONFORMANCE" | "RELIANCE"
 * }} input
 */
export function evaluateAuthorityOrder(input) {
  const mode = input?.mode ?? "CONFORMANCE";
  const records = Array.isArray(input?.records) ? input.records : [];
  if (records.length === 0) {
    return notEvaluable(NOT_EVALUABLE_REASON.AUTHORITY_EVIDENCE_ABSENT);
  }

  if (!isNonEmptyString(input?.grantId) || !isNonEmptyString(input?.verifierIdentity)) {
    return notEvaluable(NOT_EVALUABLE_REASON.SEQUENCE_SCOPE_INVALID);
  }

  // Every record must belong to this grant and verifier identity, and carry a
  // sequence scoped by (verifierIdentity, epoch).
  for (const record of records) {
    if (
      !record ||
      record.grantId !== input.grantId ||
      record.verifierIdentity !== input.verifierIdentity
    ) {
      return notEvaluable(NOT_EVALUABLE_REASON.EVIDENCE_SCOPE_MISMATCH);
    }
    if (!isRecordComparable(record)) {
      return notEvaluable(NOT_EVALUABLE_REASON.SEQUENCE_SCOPE_INVALID);
    }
  }

  // Same sequence number with different content is a conflict.
  const bySlot = new Map();
  for (const record of records) {
    const slot = `${epochId(record)}:${record.sequence}`;
    const prior = bySlot.get(slot);
    if (prior) {
      if (
        prior.contentHash !== record.contentHash ||
        prior.decision !== record.decision
      ) {
        return notEvaluable(
          NOT_EVALUABLE_REASON.SAME_SEQUENCE_DIFFERENT_CONTENT,
        );
      }
    } else {
      bySlot.set(slot, record);
    }
  }
  const unique = [...bySlot.values()];

  // Epoch gap: every pair of record epochs must be connected by transition
  // records for this verifier identity.
  const epochs = [...new Set(unique.map((r) => epochId(r)))];
  if (epochs.length > 1) {
    for (let i = 0; i < epochs.length; i += 1) {
      for (let j = i + 1; j < epochs.length; j += 1) {
        const path = epochPath(
          input.verifierIdentity,
          epochs[i],
          epochs[j],
          input.transitions ?? [],
        );
        if (!path) {
          return notEvaluable(NOT_EVALUABLE_REASON.EPOCH_GAP);
        }
      }
    }
  }

  // Order conflict (1): two replicas report different orders of the same
  // records.
  if (Array.isArray(input.replicaOrders) && input.replicaOrders.length > 1) {
    const canonical = input.replicaOrders.map((order) =>
      Array.isArray(order) ? order.join(">") : String(order),
    );
    if (new Set(canonical).size > 1) {
      return notEvaluable(NOT_EVALUABLE_REASON.ORDER_CONFLICT);
    }
  }

  // Order conflict (2): verifier sequence order and appliedAt order disagree.
  for (let i = 0; i < unique.length; i += 1) {
    for (let j = i + 1; j < unique.length; j += 1) {
      const a = unique[i];
      const b = unique[j];
      const cmp = compareSequence(a, b, input.transitions ?? []);
      if (cmp.relation === "CONFLICT") {
        return notEvaluable(
          NOT_EVALUABLE_REASON.SAME_SEQUENCE_DIFFERENT_CONTENT,
        );
      }
      if (cmp.relation === "INCOMPARABLE") {
        return notEvaluable(
          cmp.reason === "VERIFIER_IDENTITY_MISMATCH"
            ? NOT_EVALUABLE_REASON.EVIDENCE_SCOPE_MISMATCH
            : NOT_EVALUABLE_REASON.EPOCH_GAP,
        );
      }
      if (
        (cmp.relation === "BEFORE" || cmp.relation === "AFTER") &&
        isNonEmptyString(a.appliedAt) &&
        isNonEmptyString(b.appliedAt)
      ) {
        const aTime = Date.parse(a.appliedAt);
        const bTime = Date.parse(b.appliedAt);
        if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
          const appliedSaysABeforeB = aTime < bTime;
          const sequenceSaysABeforeB = cmp.relation === "BEFORE";
          if (appliedSaysABeforeB !== sequenceSaysABeforeB) {
            return notEvaluable(NOT_EVALUABLE_REASON.ORDER_CONFLICT);
          }
        }
      }
    }
  }

  // Reliance question: a governing rule that depends on the authority instant
  // but leaves the instant unspecified is NOT_EVALUABLE rather than a guess.
  // CONFORMANCE mode never reads authorityEffectiveAt.
  if (
    mode === "RELIANCE" &&
    input.governingRule?.dependsOnAuthorityInstant === true &&
    (input.governingRule.instant === undefined ||
      input.governingRule.instant === "unspecified")
  ) {
    return notEvaluable(NOT_EVALUABLE_REASON.AUTHORITY_INSTANT_UNSPECIFIED);
  }

  // Pick the governing record: the latest comparable record.
  let governing = unique[0];
  for (const candidate of unique.slice(1)) {
    const cmp = compareSequence(candidate, governing, input.transitions ?? []);
    if (cmp.relation === "AFTER") governing = candidate;
  }

  return {
    verdict: VERDICT.EVALUATED,
    reason: null,
    choose: {
      epoch: governing.epoch,
      sequence: governing.sequence,
      contentHash: governing.contentHash,
    },
    decision: governing.decision,
    governing: {
      epoch: governing.epoch,
      sequence: governing.sequence,
      contentHash: governing.contentHash,
    },
    recordsConsidered: unique.length,
    authorityEffectiveAtRead: false,
    callAnyoneFailure: false,
  };
}

/**
 * True when the result refuses to choose (fail-closed).
 * @param {{ verdict: string }} result
 */
export function isNotEvaluable(result) {
  return result?.verdict === VERDICT.NOT_EVALUABLE;
}

/**
 * Guard for callers: a NOT_EVALUABLE result must never carry a decision.
 * Throws when a supposedly NOT_EVALUABLE result chose an effect.
 * @param {{ verdict: string, choose?: unknown, decision?: unknown }} result
 */
export function assertNoChoice(result) {
  if (
    isNotEvaluable(result) &&
    (result.choose !== null || result.decision !== null)
  ) {
    throw new Error("NOT_EVALUABLE result must not choose a record or decision");
  }
  return true;
}

/**
 * Canonical JSON of the verdict for invariance comparison. The field
 * `authorityEffectiveAt` is never represented because it is never read.
 * @param {ReturnType<typeof evaluateAuthorityOrder>} result
 */
export function verdictDigestInput(result) {
  return JSON.stringify({
    verdict: result.verdict,
    reason: result.reason,
    choose: result.choose,
    decision: result.decision,
    governing: result.governing,
    recordsConsidered: result.recordsConsidered,
  });
}
