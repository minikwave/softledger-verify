export const CFRG_HYBRID_KEMS_04_SCHEMA: "softledger-verify.cfrg-hybrid-kems-04.v1";

export const DRAFT_REVISION_PIN: {
  readonly document: "draft-irtf-cfrg-concrete-hybrid-kems-04";
  readonly shortName: "draft-irtf-cfrg-concrete-hybrid-kems";
  readonly revision: "04";
  readonly dated: "2026-07-06";
  readonly expires: "2027-01-07";
  readonly sourceUrl: string;
  readonly datatrackerUrl: string;
  readonly framework: "draft-irtf-cfrg-hybrid-kems-12";
  readonly combiner: "C2PRICombiner";
};

export const REVISION_PIN_STATUS: {
  readonly PINNED: "PINNED";
  readonly EXPIRED: "EXPIRED";
  readonly REVISION_SUPERSEDED: "REVISION_SUPERSEDED";
  readonly PIN_MISMATCH: "PIN_MISMATCH";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export const LABEL_STATUS: {
  readonly LABEL_MATCH: "LABEL_MATCH";
  readonly LABEL_MISMATCH: "LABEL_MISMATCH";
  readonly UNKNOWN_INSTANCE: "UNKNOWN_INSTANCE";
};

export const INPUT_ORDER_STATUS: {
  readonly ORDER_MATCH: "ORDER_MATCH";
  readonly ORDER_MISMATCH: "ORDER_MISMATCH";
  readonly UNKNOWN_INSTANCE: "UNKNOWN_INSTANCE";
};

export const KEY_ENCODING_STATUS: {
  readonly ENCODING_MATCH: "ENCODING_MATCH";
  readonly ENCODING_MISMATCH: "ENCODING_MISMATCH";
  readonly UNKNOWN_INSTANCE: "UNKNOWN_INSTANCE";
};

export const VECTOR_STATUS: {
  readonly VECTOR_MATCH: "VECTOR_MATCH";
  readonly VECTOR_MISMATCH: "VECTOR_MISMATCH";
  readonly VECTOR_SET_MATCH: "VECTOR_SET_MATCH";
  readonly VECTOR_SET_MISMATCH: "VECTOR_SET_MISMATCH";
};

export const C2PRI_COMBINER_INPUT_ORDER: readonly [
  "ss_PQ",
  "ss_T",
  "ct_T",
  "ek_T",
  "label",
];

export type HybridKemInstanceName =
  | "MLKEM768-P256"
  | "MLKEM768-X25519"
  | "MLKEM1024-P384";

export type HybridKemComponents = {
  readonly pqSeed: number;
  readonly pqEk: number;
  readonly pqDk: number;
  readonly pqCt: number;
  readonly pqSs: number;
  readonly tSeed: number;
  readonly tScalar: number;
  readonly tElem: number;
  readonly tSs: number;
  readonly pqRandomness: number;
  readonly tRandomness: number;
};

export type HybridKemInstance = {
  readonly label: string;
  readonly labelHex: string;
  readonly framework: "CG";
  readonly combiner: "C2PRICombiner";
  readonly kdf: "SHA3-256";
  readonly prg: "SHAKE256";
  readonly kemPq: string;
  readonly groupT: string;
  readonly groupEncoding: "SEC1_UNCOMPRESSED" | "X25519_32_BYTES";
  readonly groupPointPrefix: "04" | null;
  readonly nSeed: number;
  readonly nEk: number;
  readonly nDk: number;
  readonly nCt: number;
  readonly nSs: number;
  readonly components: HybridKemComponents;
  readonly combinerInputOrder: typeof C2PRI_COMBINER_INPUT_ORDER;
  readonly combinerInputBytes: {
    readonly ss_PQ: number;
    readonly ss_T: number;
    readonly ct_T: number;
    readonly ek_T: number;
    readonly label: number;
  };
  readonly combinerInputLength: number;
};

export const HYBRID_KEM_INSTANCES: Readonly<Record<HybridKemInstanceName, HybridKemInstance>>;

export function getHybridKemInstance(name: string): HybridKemInstance | null;

export function verifyRevisionPin(
  pin?: Record<string, any>,
  options?: { evaluatedAt?: string; latestRevision?: string | number },
): {
  status: (typeof REVISION_PIN_STATUS)[keyof typeof REVISION_PIN_STATUS];
  valid: boolean;
  document: string | null;
  revision: string | null;
  expires: string | null;
  evaluatedAt: string | null;
  latestRevision: string | null;
  reasons: string[];
};

export function checkCombinerLabel(input?: {
  instance?: string;
  label?: string;
  labelHex?: string;
}): {
  status: (typeof LABEL_STATUS)[keyof typeof LABEL_STATUS];
  valid: boolean;
  instance: string | null;
  expectedLabel: string | null;
  expectedLabelHex: string | null;
  reasons: string[];
};

export function checkCombinerInputOrder(input?: {
  instance?: string;
  combiner?: string;
  order?: string[];
  totalBytes?: number;
}): {
  status: (typeof INPUT_ORDER_STATUS)[keyof typeof INPUT_ORDER_STATUS];
  valid: boolean;
  instance: string | null;
  expectedCombiner: string | null;
  expectedOrder: string[] | null;
  expectedTotalBytes?: number;
  observedOrder: string[] | null;
  reasons: string[];
};

export function checkKeyEncoding(input?: {
  instance?: string;
  encapsulationKeyHex?: string;
  decapsulationKeyHex?: string;
  seedHex?: string;
  ciphertextHex?: string;
  partOrder?: string;
}): {
  status: (typeof KEY_ENCODING_STATUS)[keyof typeof KEY_ENCODING_STATUS];
  valid: boolean;
  instance: string | null;
  parts: {
    encapsulationKeyBytes: number | null;
    ekPqBytes: number | null;
    ekTBytes: number | null;
    ciphertextBytes: number | null;
    ctPqBytes: number | null;
    ctTBytes: number | null;
    tEncoding: string | null;
  } | null;
  reasons: string[];
};

export type HybridKemVectorRow = {
  id?: string;
  instance?: string;
  seed?: string;
  decapsulation_key?: string;
  encapsulation_key?: string;
};

export type HybridKemDescriptor = {
  label?: string;
  labelHex?: string;
  combiner?: string;
  order?: string[];
  totalBytes?: number;
  partOrder?: string;
  ciphertextHex?: string;
};

export function verifyVectorRow(
  row: HybridKemVectorRow,
  descriptor?: HybridKemDescriptor | null,
): {
  status: (typeof VECTOR_STATUS)[keyof typeof VECTOR_STATUS];
  valid: boolean;
  id: string | null;
  instance: string | null;
  checks: Record<string, any>;
  reasons: string[];
};

export function verifyVectorSet(rows: HybridKemVectorRow[]): {
  status: (typeof VECTOR_STATUS)[keyof typeof VECTOR_STATUS];
  valid: boolean;
  total: number;
  passed: number;
  failed: number;
  failures: Array<{ id: string | null; instance: string | null; reasons: string[] }>;
  results: Array<ReturnType<typeof verifyVectorRow>>;
};
