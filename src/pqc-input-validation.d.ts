export const PQC_INPUT_VALIDATION_SCHEMA: "softledger-verify.pqc-input-validation.v1";

export const ML_KEM_PARAMETER_SETS: Readonly<
  Record<
    "ML-KEM-512" | "ML-KEM-768" | "ML-KEM-1024",
    { readonly k: number; readonly q: number; readonly ekLength: number; readonly dkLength: number; readonly ctLength: number }
  >
>;

export const ML_DSA_PARAMETER_SETS: Readonly<
  Record<
    "ML-DSA-44" | "ML-DSA-65" | "ML-DSA-87",
    {
      readonly k: number;
      readonly l: number;
      readonly omega: number;
      readonly gamma1: number;
      readonly beta: number;
      readonly cTildeLength: number;
      readonly zBitLength: number;
      readonly zBytesPerPoly: number;
      readonly zBytes: number;
      readonly hintLength: number;
      readonly signatureLength: number;
    }
  >
>;

export const INPUT_CHECK_REASONS: Readonly<Record<string, string>>;

export type InputCheckResult = {
  schema: typeof PQC_INPUT_VALIDATION_SCHEMA;
  parameterSet: string | null;
  check: string;
  valid: boolean;
  reasons: string[];
  checks: Record<string, unknown>;
};

export function validateMlKemEncapsulationKey(parameterSet: string, ek: string | Uint8Array): InputCheckResult;
export function validateMlKemDecapsulationKey(parameterSet: string, dk: string | Uint8Array): InputCheckResult;
export function validateMlKemCiphertext(parameterSet: string, ciphertext: string | Uint8Array): InputCheckResult;
export function validateMlKemDecapsulationInput(
  parameterSet: string,
  input: { decapsulationKey: string | Uint8Array; ciphertext: string | Uint8Array },
): InputCheckResult;
export function unpackMlDsaHint(
  y: Uint8Array,
  omega: number,
  k: number,
): { decoded: boolean; reasons: string[]; hint: { weight: number; polynomials: number } | null };
export function validateMlDsaSignature(parameterSet: string, signature: string | Uint8Array): InputCheckResult;
