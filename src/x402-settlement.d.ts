export const SETTLEMENT_REFERENCE_TYPES: readonly [
  "tx_hash",
  "commitment",
  "clearing_digest",
  "psp_reference",
  "none",
];

export type SettlementReferenceType =
  (typeof SETTLEMENT_REFERENCE_TYPES)[number];

export const TRANSACTION_CLASS: {
  readonly EMPTY: "EMPTY";
  readonly BLANK: "BLANK";
  readonly NONCANONICAL: "NONCANONICAL";
  readonly PRESENT: "PRESENT";
};

export type TransactionClass =
  (typeof TRANSACTION_CLASS)[keyof typeof TRANSACTION_CLASS];

export const REFERENCE_GRADE: {
  readonly ACCEPTED: "accepted";
  readonly UNKNOWN: "unknown";
  readonly MALFORMED: "malformed";
  readonly NONE: "none";
};

export type ReferenceGrade = (typeof REFERENCE_GRADE)[keyof typeof REFERENCE_GRADE];

export const SETTLEMENT_OUTCOME: {
  readonly SETTLED: "settled";
  readonly FAILED: "failed";
  readonly PENDING: "pending";
};

export type SettlementOutcome =
  (typeof SETTLEMENT_OUTCOME)[keyof typeof SETTLEMENT_OUTCOME];

export function decodeBase58(value: string): Uint8Array | null;
export function isSolanaSignature(value: unknown): value is string;
export function isEvmTransactionHash(value: unknown): value is string;
export function isHederaTransactionId(value: unknown): value is string;
export function classifyTransaction(raw: unknown): TransactionClass;

export function parseCaip2(
  network: unknown,
):
  | { ok: true; namespace: string; reference: string; knownFamily: boolean }
  | { ok: false; reason: "network_reference_invalid" };

export type SettlementReferenceVerdict = {
  outcome: SettlementOutcome;
  errorReason: string | null;
  nonTerminal: boolean;
  referenceGrade: ReferenceGrade;
  gradeReason: string;
  checkable: boolean;
  canonicalRule: string | null;
  checkableFields: Record<string, unknown> | null;
  actionable: false;
  hold: boolean;
  disagreement: { reference: string; transaction: string } | null;
};

export type SettleResponseInput = {
  success: boolean;
  errorReason?: string | null;
  transaction?: unknown;
  network: string;
  reference?: {
    type?: string;
    value?: string;
    scheme?: string;
    algorithm?: string;
    issuer?: string;
  } | null;
};

export type SettlementReferenceInput = {
  response: SettleResponseInput;
  request?: { network?: string };
  knownSchemes?: Record<string, string | RegExp>;
  knownAlgorithms?: Record<string, string | RegExp>;
  knownIssuers?: Record<string, string | RegExp>;
};

export type SettlementReferenceOptions = {
  knownSchemes?: Record<string, string | RegExp>;
  knownAlgorithms?: Record<string, string | RegExp>;
  knownIssuers?: Record<string, string | RegExp>;
};

export function evaluateSettlementReference(
  input: SettlementReferenceInput,
  options?: SettlementReferenceOptions,
): SettlementReferenceVerdict;
