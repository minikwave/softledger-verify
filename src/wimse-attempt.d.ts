export const ATTEMPT_RECEIPT_SCHEMA: "softledger-verify.wimse-attempt-receipt.v1";

export const RESOLUTION: {
  readonly COMMITTED: "COMMITTED";
  readonly HOLD_RECONCILE: "HOLD_RECONCILE";
  readonly FINAL_DECLINE: "FINAL_DECLINE";
};

export type AttemptResolution = (typeof RESOLUTION)[keyof typeof RESOLUTION];

export const PRESENTATION_DISPOSITION: {
  readonly ACCEPTED: "accepted";
  readonly LATE: "late";
  readonly HELD: "held";
  readonly DUPLICATE: "duplicate";
  readonly DECLINED: "declined";
  readonly AFTER_FINAL: "after_final";
};

export type PresentationDisposition =
  (typeof PRESENTATION_DISPOSITION)[keyof typeof PRESENTATION_DISPOSITION];

export const AUTHORITY_STATE: {
  readonly CONFIRMED: "confirmed";
  readonly UNKNOWN: "unknown";
  readonly WITHDRAWN: "withdrawn";
  readonly EXPIRED: "expired";
};

export type AuthorityState = (typeof AUTHORITY_STATE)[keyof typeof AUTHORITY_STATE];

export type AttemptPresentation = {
  presentationId: string;
  nonce: string;
  receivedAt: string;
  disposition: PresentationDisposition;
};

export type AttemptReceipt = {
  schema: typeof ATTEMPT_RECEIPT_SCHEMA;
  attemptId: string;
  occurrenceId: string;
  termsHash: string | null;
  issuedAt: string;
  validUntil: string;
  resolution: AttemptResolution;
  reasonCode: string;
  useCount: number;
  effectCount: number;
  accepted: { presentationId: string; nonce: string } | null;
  acceptedAt: string | null;
  recordedOutcome: AttemptResolution | null;
  noBuyerReask: boolean;
  presentations: AttemptPresentation[];
};

export type AttemptPresentationResult = AttemptReceipt extends infer R
  ? Omit<AttemptReceipt, "presentations" | "noBuyerReask"> & {
      ok: true;
      hold: boolean;
      noBuyerReask: boolean;
      replay: boolean;
      late: boolean;
      disposition: PresentationDisposition | null;
      flags: { validityExtensionRejected: boolean; issuedAtChanged: boolean };
      attemptUnchanged?: boolean;
      receipt: AttemptReceipt;
    }
  : never;

export type AttemptPresentInput = {
  attemptId: string;
  presentationId: string;
  nonce: string;
  receivedAt?: string;
  authority: AuthorityState;
  approval: {
    occurrenceId: string;
    termsHash?: string;
    issuedAt: string;
    validUntil: string;
  };
};

export class AttemptLedger {
  constructor(options?: { now?: () => string });
  present(
    input: AttemptPresentInput,
  ): AttemptPresentationResult | { ok: false; attemptId: string | null; error: string };
  resolve(
    attemptId: string,
    resolution: {
      outcome: "COMMITTED" | "FINAL_DECLINE";
      at?: string;
      reasonCode?: string;
    },
  ): AttemptPresentationResult | { ok: false; attemptId: string | null; error: string };
  getReceipt(attemptId: string): AttemptReceipt | null;
  receipts(): AttemptReceipt[];
}

export function validateAttemptReceipt(receipt: unknown): string[];
