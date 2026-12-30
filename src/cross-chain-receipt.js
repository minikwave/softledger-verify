/**
 * CrossChainReceiptV1 — one payment event, several independent pieces of
 * evidence, each on its own network.
 *
 * The chain that executes a payment and the chain that records evidence for it
 * do not have to be the same chain. This receipt binds them without claiming
 * that an asset moved between chains:
 *
 *   execution   the transfer that moved the settlement asset (required)
 *   settlement  the merchant / provider settlement record (optional)
 *   anchor      an optional anchor of this receipt on an evidence chain
 *
 * Every chain leg carries one `sourceView`
 * `{ network, blockNumber, blockHash, finalityDepth, canonical }` and one
 * `finalityState`. The receipt never claims a cross-chain asset transfer and
 * never claims that the evidence chain moved funds:
 *
 *   fundMovementByEvidenceChain: 0
 *   crossChainAssetTransferClaimed: false
 *
 * Verdict ladder (fail-closed):
 *
 *   SETTLED         execution evidence accepted and final on an OFFICIAL
 *                   asset, and the optional anchor matches this receipt
 *   RECONCILED      the same, with no anchor (an anchor is optional)
 *   HOLD            evidence exists but something is not settled yet:
 *                   non-official asset, reference not accepted, block not
 *                   canonical, finality depth short, INDETERMINATE finality,
 *                   settlement leg pending, anchor mismatch
 *   FAILED          the execution leg finality state is FAILED or CANCELLED
 *   NOT_EVALUABLE   the receipt shape is invalid or makes a forbidden claim
 *
 * INDETERMINATE is never FAILED. `actionable` is always false: this module
 * returns a verdict on evidence and never moves funds.
 */
import { createHash } from "node:crypto";
import {
  SETTLEMENT_ASSET_STATUS,
  evaluateSettlementAsset,
  validateSettlementAssetDescriptor,
} from "./settlement-asset.js";
import {
  REFERENCE_GRADE,
  SETTLEMENT_REFERENCE_TYPES,
} from "./x402-settlement.js";

export const CROSS_CHAIN_RECEIPT_SCHEMA = "softledger.cross-chain-receipt.v1";
export const CROSS_CHAIN_RECEIPT_HASH_DOMAIN =
  "softledger:cross-chain-receipt:v1";
export const CROSS_CHAIN_RECEIPT_VERDICT_SCHEMA =
  "softledger.cross-chain-receipt-verdict.v1";

export const LEG_KIND = Object.freeze({
  EXECUTION: "EXECUTION",
  SETTLEMENT: "SETTLEMENT",
  ANCHOR: "ANCHOR",
});

export const CROSS_CHAIN_VERDICT = Object.freeze({
  SETTLED: "SETTLED",
  RECONCILED: "RECONCILED",
  HOLD: "HOLD",
  FAILED: "FAILED",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

export const CROSS_CHAIN_REASON = Object.freeze({
  SETTLEMENT_ASSET_UNAVAILABLE: "SETTLEMENT_ASSET_UNAVAILABLE",
  REFERENCE_NOT_ACCEPTED: "REFERENCE_NOT_ACCEPTED",
  EXECUTION_REFERENCE_NOT_TX_HASH: "EXECUTION_REFERENCE_NOT_TX_HASH",
  SOURCE_VIEW_NOT_CANONICAL: "SOURCE_VIEW_NOT_CANONICAL",
  INSUFFICIENT_FINALITY_DEPTH: "INSUFFICIENT_FINALITY_DEPTH",
  FINALITY_INDETERMINATE: "FINALITY_INDETERMINATE",
  FINALITY_NOT_SETTLED: "FINALITY_NOT_SETTLED",
  FINALITY_REFUNDED: "FINALITY_REFUNDED",
  FINALITY_FAILED: "FINALITY_FAILED",
  FINALITY_CANCELLED: "FINALITY_CANCELLED",
  SETTLEMENT_LEG_NOT_SETTLED: "SETTLEMENT_LEG_NOT_SETTLED",
  ANCHOR_MISMATCH: "ANCHOR_MISMATCH",
  ANCHOR_NOT_CANONICAL: "ANCHOR_NOT_CANONICAL",
  ANCHOR_NOT_FINAL: "ANCHOR_NOT_FINAL",
  ANCHOR_FINALITY_INDETERMINATE: "ANCHOR_FINALITY_INDETERMINATE",
});

export const ANCHOR_AGREEMENT = Object.freeze({
  ABSENT: "ABSENT",
  MATCH: "MATCH",
  MISMATCH: "MISMATCH",
  NOT_FINAL: "NOT_FINAL",
});

const FINALITY_STATES = new Set([
  "AUTHORIZED",
  "CAPTURED",
  "SETTLED",
  "FAILED",
  "REFUNDED",
  "CANCELLED",
  "INDETERMINATE",
]);

const SETTLEMENT_LEG_STATUSES = new Set([
  "REQUESTED",
  "PROCESSING",
  "SETTLED",
  "FAILED",
  "RETURNED",
  "UNKNOWN",
]);

const REFERENCE_GRADES = new Set(Object.values(REFERENCE_GRADE));
const REFERENCE_TYPES = new Set(SETTLEMENT_REFERENCE_TYPES);

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isTrimmedRef(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 160 &&
    value.trim() === value
  );
}

function isHex64(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}

function isIso8601(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function canonicalize(value) {
  if (value === null) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("canonicalJSON: non-finite number is not representable");
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue;
      out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

/**
 * The exact payload the receipt hash commits to: everything except the
 * optional anchor leg and any self-referential hash field.
 */
export function crossChainReceiptPayloadForHash(receipt) {
  return canonicalize({
    schema: CROSS_CHAIN_RECEIPT_SCHEMA,
    receiptId: receipt?.receiptId,
    intentId: receipt?.intentId,
    execution: receipt?.execution,
    settlement: receipt?.settlement ?? null,
    fundMovementByEvidenceChain: receipt?.fundMovementByEvidenceChain,
    crossChainAssetTransferClaimed: receipt?.crossChainAssetTransferClaimed,
  });
}

/**
 * sha256(`${domain}:${canonicalJSON(payload)}`) — the same domain-separated
 * commitment the SoftLedger engine uses for payload hashes.
 */
export function crossChainReceiptPayloadHash(receipt) {
  return createHash("sha256")
    .update(
      `${CROSS_CHAIN_RECEIPT_HASH_DOMAIN}:${JSON.stringify(
        crossChainReceiptPayloadForHash(receipt),
      )}`,
      "utf8",
    )
    .digest("hex");
}

function sourceViewErrors(view, prefix) {
  const errors = [];
  if (!view || typeof view !== "object" || Array.isArray(view)) {
    return [`${prefix}_sourceView_required`];
  }
  if (!isNonEmptyString(view.network)) {
    errors.push(`${prefix}_sourceView_network_required`);
  }
  if (!Number.isSafeInteger(view.blockNumber) || view.blockNumber < 0) {
    errors.push(`${prefix}_sourceView_blockNumber_invalid`);
  }
  if (!isNonEmptyString(view.blockHash)) {
    errors.push(`${prefix}_sourceView_blockHash_required`);
  }
  if (!Number.isSafeInteger(view.finalityDepth) || view.finalityDepth < 0) {
    errors.push(`${prefix}_sourceView_finalityDepth_invalid`);
  }
  if (typeof view.canonical !== "boolean") {
    errors.push(`${prefix}_sourceView_canonical_required`);
  }
  return errors;
}

function referenceErrors(reference, prefix) {
  const errors = [];
  if (!reference || typeof reference !== "object" || Array.isArray(reference)) {
    return [`${prefix}_reference_required`];
  }
  if (!REFERENCE_TYPES.has(reference.type)) {
    errors.push(`${prefix}_reference_type_invalid`);
  }
  if (!REFERENCE_GRADES.has(reference.grade)) {
    errors.push(`${prefix}_reference_grade_invalid`);
  }
  if (reference.type !== "none") {
    if (!isNonEmptyString(reference.value)) {
      errors.push(`${prefix}_reference_value_required`);
    }
    if (reference.grade === REFERENCE_GRADE.NONE) {
      errors.push(`${prefix}_reference_grade_none_with_type`);
    }
  } else {
    if (reference.value !== undefined) {
      errors.push(`${prefix}_reference_none_with_value`);
    }
    if (reference.grade !== REFERENCE_GRADE.NONE) {
      errors.push(`${prefix}_reference_none_grade_required`);
    }
  }
  return errors;
}

/**
 * Structural validation of a CrossChainReceiptV1. Returns a list of errors;
 * an empty list means the receipt has the required shape. Semantic agreement
 * (asset officiality, anchor match, finality) is decided by
 * `evaluateCrossChainReceipt`.
 *
 * @param {Record<string, any>} receipt
 * @returns {string[]}
 */
export function validateCrossChainReceipt(receipt) {
  const errors = [];
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    return ["receipt_not_object"];
  }
  if (receipt.schema !== CROSS_CHAIN_RECEIPT_SCHEMA) {
    errors.push("invalid_schema");
  }
  if (!isTrimmedRef(receipt.receiptId)) errors.push("receiptId_invalid");
  if (!isTrimmedRef(receipt.intentId)) errors.push("intentId_invalid");
  if (receipt.fundMovementByEvidenceChain !== 0) {
    errors.push("fund_movement_by_evidence_chain_must_be_zero");
  }
  if (receipt.crossChainAssetTransferClaimed !== false) {
    errors.push("cross_chain_asset_transfer_claim_forbidden");
  }

  const execution = receipt.execution;
  if (!execution || typeof execution !== "object" || Array.isArray(execution)) {
    errors.push("execution_leg_required");
  } else {
    if (execution.kind !== undefined && execution.kind !== LEG_KIND.EXECUTION) {
      errors.push("execution_leg_kind_invalid");
    }
    if (!isNonEmptyString(execution.network)) {
      errors.push("execution_network_required");
    }
    errors.push(
      ...validateSettlementAssetDescriptor(execution.asset).map(
        (e) => `execution_asset_${e}`,
      ),
    );
    errors.push(...sourceViewErrors(execution.sourceView, "execution"));
    if (
      execution.sourceView &&
      isNonEmptyString(execution.network) &&
      execution.sourceView.network !== execution.network
    ) {
      errors.push("execution_source_view_network_mismatch");
    }
    if (!FINALITY_STATES.has(execution.finalityState)) {
      errors.push("execution_finalityState_invalid");
    }
    errors.push(...referenceErrors(execution.reference, "execution"));
    if (
      !Number.isSafeInteger(execution.requiredFinalityDepth) ||
      execution.requiredFinalityDepth < 0
    ) {
      errors.push("execution_requiredFinalityDepth_invalid");
    }
    const transfer = execution.transfer;
    if (!transfer || typeof transfer !== "object" || Array.isArray(transfer)) {
      errors.push("execution_transfer_required");
    } else {
      if (!isNonEmptyString(transfer.from)) errors.push("transfer_from_required");
      if (!isNonEmptyString(transfer.to)) errors.push("transfer_to_required");
      if (
        typeof transfer.amountMinor !== "string" ||
        !/^[1-9][0-9]{0,77}$/.test(transfer.amountMinor)
      ) {
        errors.push("transfer_amountMinor_invalid");
      }
      if (
        !Number.isInteger(transfer.decimals) ||
        transfer.decimals < 0 ||
        transfer.decimals > 36
      ) {
        errors.push("transfer_decimals_invalid");
      } else if (
        execution.asset &&
        Number.isInteger(execution.asset.decimals) &&
        transfer.decimals !== execution.asset.decimals
      ) {
        errors.push("transfer_decimals_mismatch");
      }
    }
    if (
      execution.adapterId !== undefined &&
      !isNonEmptyString(execution.adapterId)
    ) {
      errors.push("execution_adapterId_invalid");
    }
  }

  if (receipt.settlement !== undefined && receipt.settlement !== null) {
    const s = receipt.settlement;
    if (typeof s !== "object" || Array.isArray(s)) {
      errors.push("settlement_leg_invalid");
    } else {
      if (!isNonEmptyString(s.network)) errors.push("settlement_network_required");
      if (!isNonEmptyString(s.provider)) errors.push("settlement_provider_required");
      if (!isNonEmptyString(s.settlementId)) {
        errors.push("settlement_settlementId_required");
      }
      if (!SETTLEMENT_LEG_STATUSES.has(s.status)) {
        errors.push("settlement_status_invalid");
      }
      if (!isTrimmedRef(s.correlationId)) {
        errors.push("settlement_correlationId_invalid");
      } else if (isTrimmedRef(receipt.intentId) && s.correlationId !== receipt.intentId) {
        errors.push("settlement_correlation_mismatch");
      }
      if (!isHex64(s.recordFingerprint)) {
        errors.push("settlement_recordFingerprint_invalid");
      }
      if (!isIso8601(s.occurredAt)) {
        errors.push("settlement_occurredAt_invalid");
      }
      if (s.reference !== undefined && s.reference !== null) {
        errors.push(...referenceErrors(s.reference, "settlement"));
      }
    }
  }

  if (receipt.anchor !== undefined && receipt.anchor !== null) {
    const a = receipt.anchor;
    if (typeof a !== "object" || Array.isArray(a)) {
      errors.push("anchor_leg_invalid");
    } else {
      if (!isNonEmptyString(a.network)) errors.push("anchor_network_required");
      errors.push(...sourceViewErrors(a.sourceView, "anchor"));
      if (
        a.sourceView &&
        isNonEmptyString(a.network) &&
        a.sourceView.network !== a.network
      ) {
        errors.push("anchor_source_view_network_mismatch");
      }
      if (!FINALITY_STATES.has(a.finalityState)) {
        errors.push("anchor_finalityState_invalid");
      }
      if (!isNonEmptyString(a.anchorRef)) errors.push("anchor_anchorRef_required");
      if (!isHex64(a.anchoredPayloadHash)) {
        errors.push("anchor_anchoredPayloadHash_invalid");
      }
    }
  }

  return errors;
}

function verdictBase(verdict, reasons) {
  return {
    schema: CROSS_CHAIN_RECEIPT_VERDICT_SCHEMA,
    verdict,
    settled: verdict === CROSS_CHAIN_VERDICT.SETTLED,
    hold: verdict === CROSS_CHAIN_VERDICT.HOLD,
    reasons,
    legs: { execution: null, settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    evidenceAgreement: { anchor: ANCHOR_AGREEMENT.ABSENT },
    receiptPayloadHash: null,
    fundMovementByEvidenceChain: 0,
    crossChainAssetTransferClaimed: false,
    actionable: false,
  };
}

/**
 * Evaluate a CrossChainReceiptV1.
 *
 * @param {Record<string, any>} receipt
 * @returns {Record<string, any>} verdict
 */
export function evaluateCrossChainReceipt(receipt) {
  const shapeErrors = validateCrossChainReceipt(receipt);
  if (shapeErrors.length > 0) {
    return {
      ...verdictBase(CROSS_CHAIN_VERDICT.NOT_EVALUABLE, shapeErrors),
    };
  }

  const execution = receipt.execution;
  const payloadHash = crossChainReceiptPayloadHash(receipt);
  const base = {
    ...verdictBase(CROSS_CHAIN_VERDICT.RECONCILED, []),
    receiptPayloadHash: payloadHash,
  };

  // 1. Only an OFFICIAL settlement asset can be settled.
  const assetEval = evaluateSettlementAsset(execution.asset);
  if (assetEval.status !== SETTLEMENT_ASSET_STATUS.READY) {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.SETTLEMENT_ASSET_UNAVAILABLE, ...assetEval.reasons],
      legs: { execution: "ASSET_UNAVAILABLE", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }

  // 2. The execution reference must be an accepted tx_hash.
  if (execution.reference.type !== "tx_hash") {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.EXECUTION_REFERENCE_NOT_TX_HASH],
      legs: { execution: "REFERENCE_NOT_ACCEPTED", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }
  if (execution.reference.grade !== REFERENCE_GRADE.ACCEPTED) {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [
        CROSS_CHAIN_REASON.REFERENCE_NOT_ACCEPTED,
        `reference_grade:${execution.reference.grade}`,
      ],
      legs: { execution: "REFERENCE_NOT_ACCEPTED", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }

  // 3. The block must still be canonical.
  if (execution.sourceView.canonical !== true) {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.SOURCE_VIEW_NOT_CANONICAL],
      legs: { execution: "NOT_CANONICAL", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }

  // 4. Finality depth must reach the policy depth.
  if (execution.sourceView.finalityDepth < execution.requiredFinalityDepth) {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.INSUFFICIENT_FINALITY_DEPTH],
      legs: { execution: "INSUFFICIENT_FINALITY", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }

  // 5. Finality state — INDETERMINATE stays open and is never FAILED.
  const fs = execution.finalityState;
  if (fs === "INDETERMINATE") {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.FINALITY_INDETERMINATE],
      legs: { execution: "INDETERMINATE", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }
  if (fs === "FAILED" || fs === "CANCELLED") {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.FAILED,
      settled: false,
      hold: false,
      reasons: [
        fs === "FAILED"
          ? CROSS_CHAIN_REASON.FINALITY_FAILED
          : CROSS_CHAIN_REASON.FINALITY_CANCELLED,
      ],
      legs: { execution: fs, settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }
  if (fs === "REFUNDED") {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.FINALITY_REFUNDED],
      legs: { execution: "REFUNDED", settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }
  if (fs !== "SETTLED") {
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.HOLD,
      settled: false,
      hold: true,
      reasons: [CROSS_CHAIN_REASON.FINALITY_NOT_SETTLED],
      legs: { execution: fs, settlement: "ABSENT", anchor: ANCHOR_AGREEMENT.ABSENT },
    };
  }

  // 6. Optional settlement leg must itself be SETTLED.
  let settlementStatus = "ABSENT";
  if (receipt.settlement) {
    settlementStatus = receipt.settlement.status;
    if (receipt.settlement.status !== "SETTLED") {
      return {
        ...base,
        verdict: CROSS_CHAIN_VERDICT.HOLD,
        settled: false,
        hold: true,
        reasons: [
          CROSS_CHAIN_REASON.SETTLEMENT_LEG_NOT_SETTLED,
          `settlement_status:${receipt.settlement.status}`,
        ],
        legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.ABSENT },
      };
    }
  }

  // 7. Optional anchor leg: when present it must match this exact receipt.
  if (receipt.anchor) {
    const anchor = receipt.anchor;
    const agreement = { ...base.evidenceAgreement };
    if (anchor.anchoredPayloadHash.toLowerCase() !== payloadHash) {
      agreement.anchor = ANCHOR_AGREEMENT.MISMATCH;
      return {
        ...base,
        verdict: CROSS_CHAIN_VERDICT.HOLD,
        settled: false,
        hold: true,
        reasons: [CROSS_CHAIN_REASON.ANCHOR_MISMATCH],
        legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.MISMATCH },
        evidenceAgreement: agreement,
      };
    }
    if (anchor.sourceView.canonical !== true) {
      agreement.anchor = ANCHOR_AGREEMENT.NOT_FINAL;
      return {
        ...base,
        verdict: CROSS_CHAIN_VERDICT.HOLD,
        settled: false,
        hold: true,
        reasons: [CROSS_CHAIN_REASON.ANCHOR_NOT_CANONICAL],
        legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.NOT_FINAL },
        evidenceAgreement: agreement,
      };
    }
    if (anchor.finalityState === "INDETERMINATE") {
      agreement.anchor = ANCHOR_AGREEMENT.NOT_FINAL;
      return {
        ...base,
        verdict: CROSS_CHAIN_VERDICT.HOLD,
        settled: false,
        hold: true,
        reasons: [CROSS_CHAIN_REASON.ANCHOR_FINALITY_INDETERMINATE],
        legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.NOT_FINAL },
        evidenceAgreement: agreement,
      };
    }
    if (anchor.finalityState !== "SETTLED") {
      agreement.anchor = ANCHOR_AGREEMENT.NOT_FINAL;
      return {
        ...base,
        verdict: CROSS_CHAIN_VERDICT.HOLD,
        settled: false,
        hold: true,
        reasons: [CROSS_CHAIN_REASON.ANCHOR_NOT_FINAL],
        legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.NOT_FINAL },
        evidenceAgreement: agreement,
      };
    }
    agreement.anchor = ANCHOR_AGREEMENT.MATCH;
    return {
      ...base,
      verdict: CROSS_CHAIN_VERDICT.SETTLED,
      settled: true,
      hold: false,
      reasons: [],
      legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.MATCH },
      evidenceAgreement: agreement,
    };
  }

  // 8. No anchor: an anchor is optional.
  return {
    ...base,
    verdict: CROSS_CHAIN_VERDICT.RECONCILED,
    settled: false,
    hold: false,
    reasons: [],
    legs: { execution: "ACCEPTED", settlement: settlementStatus, anchor: ANCHOR_AGREEMENT.ABSENT },
  };
}
