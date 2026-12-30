import type { SourceView } from "./block-snapshot.js";
import type { SoftLedgerFinalityState } from "./softledger-finality.js";
import type { ReferenceGrade, SettlementReferenceType } from "./x402-settlement.js";
import type { SettlementAssetDescriptor } from "./settlement-asset.js";

export const CROSS_CHAIN_RECEIPT_SCHEMA: "softledger.cross-chain-receipt.v1";
export const CROSS_CHAIN_RECEIPT_HASH_DOMAIN: "softledger:cross-chain-receipt:v1";
export const CROSS_CHAIN_RECEIPT_VERDICT_SCHEMA: "softledger.cross-chain-receipt-verdict.v1";

export const LEG_KIND: {
  readonly EXECUTION: "EXECUTION";
  readonly SETTLEMENT: "SETTLEMENT";
  readonly ANCHOR: "ANCHOR";
};

export const CROSS_CHAIN_VERDICT: {
  readonly SETTLED: "SETTLED";
  readonly RECONCILED: "RECONCILED";
  readonly HOLD: "HOLD";
  readonly FAILED: "FAILED";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export type CrossChainVerdictValue =
  (typeof CROSS_CHAIN_VERDICT)[keyof typeof CROSS_CHAIN_VERDICT];

export const CROSS_CHAIN_REASON: Record<string, string>;

export const ANCHOR_AGREEMENT: {
  readonly ABSENT: "ABSENT";
  readonly MATCH: "MATCH";
  readonly MISMATCH: "MISMATCH";
  readonly NOT_FINAL: "NOT_FINAL";
};

export type CrossChainReference = {
  type: SettlementReferenceType;
  value?: string;
  grade: ReferenceGrade;
  gradeReason?: string;
  canonicalRule?: string | null;
};

export type ExecutionLeg = {
  kind?: "EXECUTION";
  network: string;
  asset: SettlementAssetDescriptor;
  sourceView: SourceView;
  finalityState: SoftLedgerFinalityState;
  reference: CrossChainReference;
  requiredFinalityDepth: number;
  transfer: {
    from: string;
    to: string;
    amountMinor: string;
    decimals: number;
  };
  adapterId?: string;
};

export type SettlementLeg = {
  network: string;
  provider: string;
  settlementId: string;
  status: "REQUESTED" | "PROCESSING" | "SETTLED" | "FAILED" | "RETURNED" | "UNKNOWN";
  correlationId: string;
  recordFingerprint: string;
  occurredAt: string;
  reference?: CrossChainReference | null;
};

export type AnchorLeg = {
  network: string;
  sourceView: SourceView;
  finalityState: SoftLedgerFinalityState;
  anchorRef: string;
  anchoredPayloadHash: string;
  anchoredAt?: string;
};

export type CrossChainReceiptV1 = {
  schema: typeof CROSS_CHAIN_RECEIPT_SCHEMA;
  receiptId: string;
  intentId: string;
  execution: ExecutionLeg;
  settlement?: SettlementLeg | null;
  anchor?: AnchorLeg | null;
  fundMovementByEvidenceChain: 0;
  crossChainAssetTransferClaimed: false;
  createdAt?: string;
};

export type CrossChainReceiptVerdict = {
  schema: typeof CROSS_CHAIN_RECEIPT_VERDICT_SCHEMA;
  verdict: CrossChainVerdictValue;
  settled: boolean;
  hold: boolean;
  reasons: string[];
  legs: {
    execution: string | null;
    settlement: string;
    anchor: string;
  };
  evidenceAgreement: { anchor: string };
  receiptPayloadHash: string | null;
  fundMovementByEvidenceChain: 0;
  crossChainAssetTransferClaimed: false;
  actionable: false;
};

export function crossChainReceiptPayloadForHash(
  receipt: Partial<CrossChainReceiptV1> & Record<string, unknown>,
): unknown;
export function crossChainReceiptPayloadHash(
  receipt: Partial<CrossChainReceiptV1> & Record<string, unknown>,
): string;
export function validateCrossChainReceipt(receipt: unknown): string[];
export function evaluateCrossChainReceipt(receipt: unknown): CrossChainReceiptVerdict;
