export const PQC_TRANSITION_SCHEMA: "softledger-verify.pqc-transition-guard.v1";

export const NIST_TRANSITION_TIMELINE: {
  readonly source: string;
  readonly supersedes: string;
  readonly ecUnder384DeprecatedFrom: "2026-12-30";
  readonly ecUnder384DisallowedAfter: "2027-12-31";
  readonly otherQuantumVulnerableDeprecatedAfter: "2028-12-31";
  readonly quantumVulnerableDisallowedAfter: "2032-12-31";
};

export const TRANSITION_STATUS: {
  readonly ACCEPTABLE: "ACCEPTABLE";
  readonly DEPRECATED: "DEPRECATED";
  readonly DISALLOWED: "DISALLOWED";
  readonly LEGACY_USE_ONLY: "LEGACY_USE_ONLY";
  readonly POST_QUANTUM: "POST_QUANTUM";
  readonly UNKNOWN: "UNKNOWN";
};

export type TransitionStatus = (typeof TRANSITION_STATUS)[keyof typeof TRANSITION_STATUS];

export const ALGORITHM_FAMILY: {
  readonly POST_QUANTUM_ML_DSA: "POST_QUANTUM_ML_DSA";
  readonly POST_QUANTUM_OTHER: "POST_QUANTUM_OTHER";
  readonly COMPOSITE: "COMPOSITE";
  readonly EC_UNDER_384: "EC_UNDER_384";
  readonly EC_384_OR_LARGER: "EC_384_OR_LARGER";
  readonly RSA_OR_DH: "RSA_OR_DH";
  readonly UNKNOWN: "UNKNOWN";
};

export const USE: {
  readonly SIGNING: "SIGNING";
  readonly KEY_ESTABLISHMENT: "KEY_ESTABLISHMENT";
  readonly VERIFYING: "VERIFYING";
  readonly UNKNOWN: "UNKNOWN";
};

export const PQC_ALGORITHM_PINS: Readonly<
  Record<
    "ML-DSA-44" | "ML-DSA-65" | "ML-DSA-87",
    {
      readonly parameterSet: "ML_DSA_44" | "ML_DSA_65" | "ML_DSA_87";
      readonly fips: "FIPS 204";
      readonly cryptosuiteScope: "PUBLISHED_WD" | "EDITORS_DRAFT_ONLY" | "NOT_NAMED";
    }
  >
>;

export const VCWG_QUANTUM_RESISTANT_CRYPTOSUITES: {
  readonly deliverable: string;
  readonly asOf: "2026-12-31";
  readonly publishedWorkingDraft: readonly string[];
  readonly editorsDraftOnly: readonly string[];
};

export const JOSE_COMPOSITE_SIGS_DRAFT_07: {
  readonly draft: "draft-ietf-jose-pq-composite-sigs-07";
  readonly dated: "2026-11-23";
  readonly registered: readonly string[];
  readonly removed: readonly string[];
  readonly wireFormatNote: string;
};

export const PQC_REFERENCE_DOCS: {
  readonly rfc9964: {
    readonly id: "RFC 9964";
    readonly title: string;
    readonly published: "2026-05";
    readonly stream: string;
    readonly role: "FIXED_REFERENCE";
    readonly algorithms: readonly ["ML-DSA-44", "ML-DSA-65", "ML-DSA-87"];
    readonly privateKeyForm: string;
    readonly contextString: string;
    readonly url: string;
    readonly supersedesDraft: string;
  };
  readonly coseDilithiumWatch: {
    readonly document: "draft-ietf-cose-dilithium";
    readonly role: "WATCH_ONLY";
    readonly lastDraftRevision: "11";
    readonly lastDraftDated: "2026-05-20";
    readonly publishedAs: "RFC 9964";
    readonly expires: null;
    readonly note: string;
  };
  readonly joseCompositeSigs07: {
    readonly document: "draft-ietf-jose-pq-composite-sigs-07";
    readonly role: "WATCH_ONLY";
    readonly dated: "2026-11-23";
    readonly expires: "2027-05-27";
    readonly url: string;
  };
  readonly rfc10073: {
    readonly id: "RFC 10073";
    readonly title: string;
    readonly published: "2026-11";
    readonly role: "FIXED_REFERENCE";
    readonly profile: "X.509";
    readonly url: string;
  };
  readonly rfc10082: {
    readonly id: "RFC 10082";
    readonly title: string;
    readonly published: "2026-11";
    readonly role: "FIXED_REFERENCE";
    readonly profile: "CMS";
    readonly url: string;
  };
};

export const COMPOSITE_SIGNATURE_VERDICT: {
  readonly VALID: "VALID";
  readonly INVALID: "INVALID";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export function evaluateCompositeSignature(input?: {
  algorithm?: string;
  components?: Array<{ type?: string; status?: string }>;
}): {
  schema: typeof PQC_TRANSITION_SCHEMA;
  algorithm: string | null;
  algorithmStatus: "REGISTERED" | "REMOVED_IN_DRAFT_07" | "UNKNOWN" | "NOT_COMPOSITE";
  componentStatus: { PQ: string | null; TRADITIONAL: string | null };
  verdict: "VALID" | "INVALID" | "NOT_EVALUABLE";
  valid: boolean;
  reason: string;
  failedComponents: string[];
  missingComponents?: string[];
  unevaluatedComponents?: string[];
};

export function classifyAlgorithmFamily(algorithm: string): string;

export type ClassicalTransitionResult = {
  schema: typeof PQC_TRANSITION_SCHEMA;
  algorithm: string | null;
  family: string;
  use: "SIGNING" | "KEY_ESTABLISHMENT" | "VERIFYING" | "UNKNOWN";
  evaluatedAt: string | null;
  status: TransitionStatus;
  reason: string;
  pin?: { parameterSet: string; fips: string; cryptosuiteScope: string } | null;
  nextChange: { after: string; status: TransitionStatus } | null;
};

export function classicalTransitionStatus(input?: {
  algorithm?: string;
  use?: string;
  evaluatedAt?: string;
}): ClassicalTransitionResult;

export function cryptosuiteParameterScope(
  algorithm: string,
): "PUBLISHED_WD" | "EDITORS_DRAFT_ONLY" | "NOT_NAMED" | "NOT_ML_DSA";

export function classifyCompositeAlgorithm(algorithm: string): {
  status: "REGISTERED" | "REMOVED_IN_DRAFT_07" | "UNKNOWN" | "NOT_COMPOSITE";
  algorithm: string | null;
  draft: string;
};

export function evaluateAlgorithmVisibility(
  hops: Array<string | { algorithm?: string }>,
): {
  visible: boolean;
  hopCount: number;
  algorithms: Array<string | null>;
  missingHops: number[];
};
