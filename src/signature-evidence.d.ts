export const SIGNATURE_EVIDENCE_SCHEMA: "softledger-verify.signature-evidence.v1";

export const SIGNATURE_EVIDENCE_STATUS: {
  readonly VALID: "VALID";
  readonly INVALID: "INVALID";
  readonly UNKNOWN: "UNKNOWN";
};

export type SignatureEvidenceStatus =
  (typeof SIGNATURE_EVIDENCE_STATUS)[keyof typeof SIGNATURE_EVIDENCE_STATUS];

export const SIGNATURE_REASON: {
  readonly SIGNATURE_LENGTH: "SIGNATURE_LENGTH";
  readonly SIGNATURE_ZERO_RS: "SIGNATURE_ZERO_RS";
  readonly SIGNATURE_HIGH_S: "SIGNATURE_HIGH_S";
  readonly SIGNATURE_V_RANGE: "SIGNATURE_V_RANGE";
  readonly SIGNATURE_RECOVERY_FAILED: "SIGNATURE_RECOVERY_FAILED";
  readonly SIGNATURE_SIGNER_MISMATCH: "SIGNATURE_SIGNER_MISMATCH";
  readonly INPUT_INVALID: "INPUT_INVALID";
  readonly DIGEST_INVALID: "DIGEST_INVALID";
  readonly SIGNER_INVALID: "SIGNER_INVALID";
  readonly SIGNATURE_MISSING: "SIGNATURE_MISSING";
  readonly ROLE_INVALID: "ROLE_INVALID";
};

export type SignatureReason =
  (typeof SIGNATURE_REASON)[keyof typeof SIGNATURE_REASON];

export const SIGNATURE_ROLE: {
  readonly RECEIPT: "receipt";
  readonly ATTESTATION: "attestation";
};

export type SignatureRole = (typeof SIGNATURE_ROLE)[keyof typeof SIGNATURE_ROLE];

export const SIGNATURE_ERROR_LABEL: {
  readonly InvalidSignature: "InvalidSignature";
  readonly ATTESTATION_SIGNATURE_INVALID: "ATTESTATION_SIGNATURE_INVALID";
};

export const SECP256K1_P: bigint;
export const SECP256K1_N: bigint;
export const SECP256K1_HALF_N: bigint;

export function keccak256(input: string | Uint8Array): Uint8Array;

export type SignatureEvidenceInput = {
  digestHex?: string | null;
  signatureHex?: string | null;
  expectedSigner?: string | null;
  role?: "receipt" | "attestation";
};

export type SignatureEvidenceResult = {
  schema: typeof SIGNATURE_EVIDENCE_SCHEMA;
  status: SignatureEvidenceStatus;
  valid: boolean;
  reason: SignatureReason | null;
  reasons: SignatureReason[];
  ercLabel: "InvalidSignature" | "ATTESTATION_SIGNATURE_INVALID" | null;
  digestHex: string | null;
  signatureHex: string | null;
  expectedSigner: string | null;
  recoveredAddress: string | null;
  signerMatched: boolean | null;
  lowS: boolean | null;
  signatureBytes: number | null;
  role: SignatureRole | null;
};

export function recoverSignerAddress(
  digestHex: unknown,
  signatureHex: unknown,
): {
  address: string | null;
  reason: SignatureReason | null;
  lowS: boolean | null;
};

export function gradeSignatureEvidence(
  input?: SignatureEvidenceInput | unknown,
): SignatureEvidenceResult;
