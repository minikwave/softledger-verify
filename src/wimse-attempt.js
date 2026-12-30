/**
 * WIMSE attempt receipts (offline reference ledger).
 *
 * One attempt is the unit of use and effect. A presentation nonce binds a
 * request to an attempt; it does not start a new attempt. The rules encoded
 * here come from the WIMSE AIMS working-list discussion on retries and
 * unresolved outcomes:
 *
 *   committed           -> return the stored result (one attempt, one effect)
 *   pending / unknown   -> HOLD and reconcile; never ask the buyer again,
 *                          because a new approval does not tell us whether the
 *                          first attempt landed
 *   withdrawn / expired -> FINAL_DECLINE (no effect recorded, final)
 *
 * Additional invariants:
 *   - retry with the same attemptId returns the stored record (no new use)
 *   - the same attempt with two nonces is ONE attempt and TWO presentations;
 *     the first accepted, the later one recorded as "late" against the same
 *     record, never as a second effect
 *   - the original approval time (issuedAt) is immutable and validUntil cannot
 *     be extended by re-signing
 *   - an approval bound to a different occurrence (order) or different terms
 *     cannot be used for this attempt
 *
 * Everything is in-memory and deterministic. No network, no signing, no money.
 */

export const ATTEMPT_RECEIPT_SCHEMA =
  "softledger-verify.wimse-attempt-receipt.v1";

export const RESOLUTION = Object.freeze({
  COMMITTED: "COMMITTED",
  HOLD_RECONCILE: "HOLD_RECONCILE",
  FINAL_DECLINE: "FINAL_DECLINE",
});

export const PRESENTATION_DISPOSITION = Object.freeze({
  ACCEPTED: "accepted",
  LATE: "late",
  HELD: "held",
  DUPLICATE: "duplicate",
  DECLINED: "declined",
  AFTER_FINAL: "after_final",
});

export const AUTHORITY_STATE = Object.freeze({
  CONFIRMED: "confirmed",
  UNKNOWN: "unknown",
  WITHDRAWN: "withdrawn",
  EXPIRED: "expired",
});

const AUTHORITY_VALUES = new Set(Object.values(AUTHORITY_STATE));
const RESOLVE_OUTCOMES = new Set(["COMMITTED", "FINAL_DECLINE"]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function invalid(reason, attemptId) {
  return {
    ok: false,
    attemptId: attemptId ?? null,
    error: reason,
  };
}

/**
 * In-memory attempt ledger with attemptId idempotency and late-presentation
 * recording.
 */
export class AttemptLedger {
  /**
   * @param {{ now?: () => string }} [options]
   */
  constructor(options = {}) {
    this._now = options.now ?? (() => new Date().toISOString());
    this._attempts = new Map();
  }

  /**
   * Present a fresh proof for an attempt.
   *
   * @param {{
   *   attemptId: string,
   *   presentationId: string,
   *   nonce: string,
   *   receivedAt?: string,
   *   authority: "confirmed" | "unknown" | "withdrawn" | "expired",
   *   approval: { occurrenceId: string, termsHash?: string,
   *               issuedAt: string, validUntil: string }
   * }} input
   */
  present(input) {
    if (!input || typeof input !== "object") {
      return invalid("invalid_presentation");
    }
    if (
      !isNonEmptyString(input.attemptId) ||
      !isNonEmptyString(input.presentationId) ||
      !isNonEmptyString(input.nonce) ||
      !AUTHORITY_VALUES.has(input.authority) ||
      !input.approval ||
      !isNonEmptyString(input.approval.occurrenceId) ||
      !isNonEmptyString(input.approval.issuedAt) ||
      !isNonEmptyString(input.approval.validUntil)
    ) {
      return invalid("invalid_presentation", input.attemptId);
    }

    const receivedAt = input.receivedAt ?? this._now();
    const presentation = {
      presentationId: input.presentationId,
      nonce: input.nonce,
      receivedAt,
      disposition: null,
    };

    const existing = this._attempts.get(input.attemptId);
    if (!existing) {
      return this._firstPresentation(input, presentation);
    }

    // Occurrence / terms binding: a proof for a different occurrence or with
    // different terms cannot be applied to this attempt.
    if (input.approval.occurrenceId !== existing.occurrenceId) {
      return this._rejectedPresentation(existing, presentation, "occurrence_mismatch");
    }
    if (
      existing.termsHash !== null &&
      input.approval.termsHash !== undefined &&
      input.approval.termsHash !== existing.termsHash
    ) {
      return this._rejectedPresentation(existing, presentation, "terms_mismatch");
    }

    const flags = {
      validityExtensionRejected: false,
      issuedAtChanged: false,
    };
    // issuedAt is the original approval time and is immutable.
    if (input.approval.issuedAt !== existing.issuedAt) {
      flags.issuedAtChanged = true;
    }
    // Re-signing never extends the original validity.
    if (Date.parse(input.approval.validUntil) > Date.parse(existing.validUntil)) {
      flags.validityExtensionRejected = true;
    }

    if (existing.resolution === RESOLUTION.COMMITTED) {
      const duplicate =
        existing.accepted?.nonce === input.nonce &&
        existing.accepted?.presentationId === input.presentationId;
      const disposition = duplicate
        ? PRESENTATION_DISPOSITION.DUPLICATE
        : PRESENTATION_DISPOSITION.LATE;
      if (!duplicate) {
        existing.presentations.push({
          ...presentation,
          disposition: PRESENTATION_DISPOSITION.LATE,
        });
      }
      return {
        ...this._summary(existing),
        disposition,
        replay: true,
        late: !duplicate,
        flags,
      };
    }

    if (existing.resolution === RESOLUTION.FINAL_DECLINE) {
      existing.presentations.push({
        ...presentation,
        disposition: PRESENTATION_DISPOSITION.AFTER_FINAL,
      });
      return {
        ...this._summary(existing),
        disposition: PRESENTATION_DISPOSITION.AFTER_FINAL,
        replay: true,
        late: false,
        flags,
      };
    }

    // HOLD_RECONCILE: stay held. A new presentation is recorded but cannot
    // commit the attempt; only reconciliation resolves it.
    existing.presentations.push({
      ...presentation,
      disposition: PRESENTATION_DISPOSITION.HELD,
    });
    return {
      ...this._summary(existing),
      disposition: PRESENTATION_DISPOSITION.HELD,
      replay: true,
      late: false,
      flags,
    };
  }

  _firstPresentation(input, presentation) {
    const attempt = {
      attemptId: input.attemptId,
      occurrenceId: input.approval.occurrenceId,
      termsHash: input.approval.termsHash ?? null,
      issuedAt: input.approval.issuedAt,
      validUntil: input.approval.validUntil,
      resolution: RESOLUTION.HOLD_RECONCILE,
      reasonCode: "authority_unknown_hold",
      useCount: 0,
      effectCount: 0,
      accepted: null,
      acceptedAt: null,
      recordedOutcome: null,
      presentations: [],
    };
    this._attempts.set(attempt.attemptId, attempt);

    if (input.authority === AUTHORITY_STATE.UNKNOWN) {
      attempt.presentations.push({
        ...presentation,
        disposition: PRESENTATION_DISPOSITION.HELD,
      });
      return {
        ...this._summary(attempt),
        disposition: PRESENTATION_DISPOSITION.HELD,
        replay: false,
        late: false,
        flags: { validityExtensionRejected: false, issuedAtChanged: false },
      };
    }

    if (input.authority === AUTHORITY_STATE.WITHDRAWN) {
      attempt.resolution = RESOLUTION.FINAL_DECLINE;
      attempt.reasonCode = "authority_withdrawn_final";
      attempt.recordedOutcome = RESOLUTION.FINAL_DECLINE;
      attempt.presentations.push({
        ...presentation,
        disposition: PRESENTATION_DISPOSITION.DECLINED,
      });
      return {
        ...this._summary(attempt),
        disposition: PRESENTATION_DISPOSITION.DECLINED,
        replay: false,
        late: false,
        flags: { validityExtensionRejected: false, issuedAtChanged: false },
      };
    }

    if (input.authority === AUTHORITY_STATE.EXPIRED) {
      attempt.resolution = RESOLUTION.FINAL_DECLINE;
      attempt.reasonCode = "approval_expired_final";
      attempt.recordedOutcome = RESOLUTION.FINAL_DECLINE;
      attempt.presentations.push({
        ...presentation,
        disposition: PRESENTATION_DISPOSITION.DECLINED,
      });
      return {
        ...this._summary(attempt),
        disposition: PRESENTATION_DISPOSITION.DECLINED,
        replay: false,
        late: false,
        flags: { validityExtensionRejected: false, issuedAtChanged: false },
      };
    }

    // confirmed -> one accepted presentation, one use, one effect.
    attempt.resolution = RESOLUTION.COMMITTED;
    attempt.reasonCode = "ok";
    attempt.useCount = 1;
    attempt.effectCount = 1;
    attempt.accepted = {
      presentationId: presentation.presentationId,
      nonce: presentation.nonce,
    };
    attempt.acceptedAt = presentation.receivedAt;
    attempt.recordedOutcome = RESOLUTION.COMMITTED;
    attempt.presentations.push({
      ...presentation,
      disposition: PRESENTATION_DISPOSITION.ACCEPTED,
    });
    return {
      ...this._summary(attempt),
      disposition: PRESENTATION_DISPOSITION.ACCEPTED,
      replay: false,
      late: false,
      flags: { validityExtensionRejected: false, issuedAtChanged: false },
    };
  }

  _rejectedPresentation(attempt, presentation, reasonCode) {
    return {
      ok: true,
      attemptId: attempt.attemptId,
      resolution: RESOLUTION.FINAL_DECLINE,
      reasonCode,
      replay: false,
      late: false,
      disposition: PRESENTATION_DISPOSITION.DECLINED,
      hold: false,
      noBuyerReask: false,
      useCount: 0,
      effectCount: 0,
      validUntil: attempt.validUntil,
      flags: { validityExtensionRejected: false, issuedAtChanged: false },
      attemptUnchanged: true,
      receipt: this.getReceipt(attempt.attemptId),
    };
  }

  /**
   * Resolve a held attempt after reconciliation.
   *
   * @param {string} attemptId
   * @param {{ outcome: "COMMITTED" | "FINAL_DECLINE", at?: string, reasonCode?: string }} resolution
   */
  resolve(attemptId, resolution) {
    const attempt = this._attempts.get(attemptId);
    if (!attempt) return invalid("attempt_not_found", attemptId);
    if (!resolution || !RESOLVE_OUTCOMES.has(resolution.outcome)) {
      return invalid("invalid_resolution", attemptId);
    }
    const at = resolution.at ?? this._now();

    if (attempt.resolution !== RESOLUTION.HOLD_RECONCILE) {
      return {
        ...this._summary(attempt),
        disposition: null,
        replay: true,
        late: false,
        flags: { validityExtensionRejected: false, issuedAtChanged: false },
      };
    }

    if (resolution.outcome === "COMMITTED") {
      attempt.resolution = RESOLUTION.COMMITTED;
      attempt.reasonCode = resolution.reasonCode ?? "reconciled_committed";
      attempt.useCount = 1;
      attempt.effectCount = 1;
      attempt.recordedOutcome = RESOLUTION.COMMITTED;
      attempt.acceptedAt = at;
      const held = attempt.presentations.filter(
        (p) => p.disposition === PRESENTATION_DISPOSITION.HELD,
      );
      if (held.length > 0) {
        held[0].disposition = PRESENTATION_DISPOSITION.ACCEPTED;
        attempt.accepted = {
          presentationId: held[0].presentationId,
          nonce: held[0].nonce,
        };
        for (const extra of held.slice(1)) {
          extra.disposition = PRESENTATION_DISPOSITION.LATE;
        }
      }
      return {
        ...this._summary(attempt),
        disposition: null,
        replay: false,
        late: false,
        flags: { validityExtensionRejected: false, issuedAtChanged: false },
      };
    }

    attempt.resolution = RESOLUTION.FINAL_DECLINE;
    attempt.reasonCode = resolution.reasonCode ?? "reconciled_declined";
    attempt.recordedOutcome = RESOLUTION.FINAL_DECLINE;
    for (const held of attempt.presentations) {
      if (held.disposition === PRESENTATION_DISPOSITION.HELD) {
        held.disposition = PRESENTATION_DISPOSITION.DECLINED;
      }
    }
    return {
      ...this._summary(attempt),
      disposition: null,
      replay: false,
      late: false,
      flags: { validityExtensionRejected: false, issuedAtChanged: false },
    };
  }

  _summary(attempt) {
    return {
      ok: true,
      attemptId: attempt.attemptId,
      resolution: attempt.resolution,
      reasonCode: attempt.reasonCode,
      hold: attempt.resolution === RESOLUTION.HOLD_RECONCILE,
      noBuyerReask: attempt.resolution === RESOLUTION.HOLD_RECONCILE,
      useCount: attempt.useCount,
      effectCount: attempt.effectCount,
      accepted: attempt.accepted ? { ...attempt.accepted } : null,
      acceptedAt: attempt.acceptedAt,
      validUntil: attempt.validUntil,
      receipt: this.getReceipt(attempt.attemptId),
    };
  }

  /**
   * Immutable receipt snapshot for an attempt.
   * @param {string} attemptId
   */
  getReceipt(attemptId) {
    const attempt = this._attempts.get(attemptId);
    if (!attempt) return null;
    return clone({
      schema: ATTEMPT_RECEIPT_SCHEMA,
      attemptId: attempt.attemptId,
      occurrenceId: attempt.occurrenceId,
      termsHash: attempt.termsHash,
      issuedAt: attempt.issuedAt,
      validUntil: attempt.validUntil,
      resolution: attempt.resolution,
      reasonCode: attempt.reasonCode,
      useCount: attempt.useCount,
      effectCount: attempt.effectCount,
      accepted: attempt.accepted,
      acceptedAt: attempt.acceptedAt,
      recordedOutcome: attempt.recordedOutcome,
      noBuyerReask: attempt.resolution === RESOLUTION.HOLD_RECONCILE,
      presentations: attempt.presentations,
    });
  }

  /**
   * All receipt snapshots (for audit export).
   */
  receipts() {
    return [...this._attempts.keys()].map((id) => this.getReceipt(id));
  }
}

/**
 * Validate the structural invariants of a receipt snapshot produced by
 * AttemptLedger (or by another implementation). Returns an array of error
 * strings; an empty array means the receipt is internally consistent.
 *
 * @param {Record<string, any>} receipt
 */
export function validateAttemptReceipt(receipt) {
  const errors = [];
  if (!receipt || typeof receipt !== "object") return ["receipt_not_object"];
  if (receipt.schema !== ATTEMPT_RECEIPT_SCHEMA) errors.push("schema");
  if (!isNonEmptyString(receipt.attemptId)) errors.push("attemptId");
  if (!RESOLUTION[receipt.resolution]) errors.push("resolution");
  if (receipt.resolution === RESOLUTION.HOLD_RECONCILE) {
    if (receipt.useCount !== 0 || receipt.effectCount !== 0) {
      errors.push("hold_must_not_use");
    }
  }
  if (receipt.resolution === RESOLUTION.COMMITTED) {
    if (receipt.useCount !== 1 || receipt.effectCount !== 1) {
      errors.push("committed_must_use_once");
    }
    if (!receipt.accepted) errors.push("committed_needs_accepted_presentation");
  }
  if (receipt.resolution === RESOLUTION.FINAL_DECLINE) {
    if (receipt.useCount !== 0 || receipt.effectCount !== 0) {
      errors.push("final_decline_must_not_use");
    }
  }
  const accepted = (receipt.presentations ?? []).filter(
    (p) => p.disposition === PRESENTATION_DISPOSITION.ACCEPTED,
  );
  if (accepted.length > 1) errors.push("more_than_one_accepted_presentation");
  if (receipt.resolution === RESOLUTION.COMMITTED && accepted.length !== 1) {
    errors.push("committed_needs_one_accepted_presentation");
  }
  const validUntil = Date.parse(receipt.validUntil);
  const issuedAt = Date.parse(receipt.issuedAt);
  if (!Number.isFinite(validUntil) || !Number.isFinite(issuedAt)) {
    errors.push("invalid_timestamps");
  } else if (validUntil < issuedAt) {
    errors.push("validUntil_before_issuedAt");
  }
  return errors;
}
