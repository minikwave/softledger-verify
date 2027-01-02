import type {
  SignatureEvidenceInput,
  SignatureEvidenceResult,
} from "./signature-evidence.js";

export const RECEIVER_VERDICT_SCHEMA: "softledger-verify.wimse-receiver-verdict.v1";

export const RECEIVER_VERDICT: {
  readonly ALLOW: "ALLOW";
  readonly REFUSE: "REFUSE";
  readonly STALE: "STALE";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export type ReceiverVerdict = (typeof RECEIVER_VERDICT)[keyof typeof RECEIVER_VERDICT];

export const AUDIT_OUTCOMES: readonly ReceiverVerdict[];

export const RECEIVER_REASON: {
  readonly AUTHORIZED: "AUTHORIZED";
  readonly SIGNATURE_INVALID: "SIGNATURE_INVALID";
  readonly IDENTITY_MISMATCH: "IDENTITY_MISMATCH";
  readonly DELEGATION_HOP_SIGNATURE_INVALID: "DELEGATION_HOP_SIGNATURE_INVALID";
  readonly SCOPE_VIOLATION: "SCOPE_VIOLATION";
  readonly POLICY_DENIED: "POLICY_DENIED";
  readonly EVIDENCE_STALE: "EVIDENCE_STALE";
  readonly NOT_YET_VALID: "NOT_YET_VALID";
  readonly PROVENANCE_UNCONFIRMED: "PROVENANCE_UNCONFIRMED";
  readonly DELEGATION_CHAIN_INCOMPLETE: "DELEGATION_CHAIN_INCOMPLETE";
  readonly ALGORITHM_NOT_VISIBLE: "ALGORITHM_NOT_VISIBLE";
  readonly SIGNATURE_UNKNOWN: "SIGNATURE_UNKNOWN";
  readonly IDENTITY_UNKNOWN: "IDENTITY_UNKNOWN";
  readonly DELEGATION_HOP_SIGNATURE_UNKNOWN: "DELEGATION_HOP_SIGNATURE_UNKNOWN";
  readonly SCOPE_UNKNOWN: "SCOPE_UNKNOWN";
  readonly POLICY_UNKNOWN: "POLICY_UNKNOWN";
  readonly FRESHNESS_UNKNOWN: "FRESHNESS_UNKNOWN";
};

export type ReceiverReason = (typeof RECEIVER_REASON)[keyof typeof RECEIVER_REASON];

export const FRESHNESS: {
  readonly FRESH: "FRESH";
  readonly STALE: "STALE";
  readonly NOT_YET_VALID: "NOT_YET_VALID";
  readonly UNKNOWN: "UNKNOWN";
};

export type Freshness = (typeof FRESHNESS)[keyof typeof FRESHNESS];

export type DelegationHop =
  | string
  | {
      algorithm?: string;
      signatureValid?: boolean;
      signature?: "VALID" | "INVALID" | "UNKNOWN";
    };

export type ReceiverVerdictInput = {
  securityContext?: string | { provenance?: string };
  provenance?: string;
  delegation?: { chainComplete?: boolean; hops?: DelegationHop[] };
  signature?: "VALID" | "INVALID" | "UNKNOWN" | null;
  signatureEvidence?: SignatureEvidenceInput | SignatureEvidenceResult | null;
  identity?: "MATCH" | "MISMATCH" | "UNKNOWN" | null;
  scope?: "SATISFIED" | "VIOLATED" | "UNKNOWN" | null;
  policy?: "PERMITTED" | "DENIED" | "UNKNOWN" | null;
  freshness?:
    | "FRESH"
    | "STALE"
    | "NOT_YET_VALID"
    | "UNKNOWN"
    | {
        evaluatedAt?: string;
        validUntil?: string;
        validFrom?: string;
        notBefore?: string;
        state?: string;
      }
    | null;
};

export type ReceiverVerdictResult = {
  schema: typeof RECEIVER_VERDICT_SCHEMA;
  verdict: ReceiverVerdict;
  reason: ReceiverReason;
  reasons: ReceiverReason[];
  auditOutcome: ReceiverVerdict;
  effect: "ONE" | "NONE";
  effectCount: 0 | 1;
  actionable: boolean;
  askPerson: boolean;
  authorizationEvaluable: boolean;
  provenance: "VERIFIED" | "UNCONFIRMED" | "ABSENT";
  chainComplete: boolean;
  algorithmsVisible: boolean;
  hopAlgorithms: Array<string | null>;
  signature: "VALID" | "INVALID" | "UNKNOWN";
  signatureEvidence: SignatureEvidenceResult | null;
  identity: "MATCH" | "MISMATCH" | "UNKNOWN";
  scope: "SATISFIED" | "VIOLATED" | "UNKNOWN";
  policy: "PERMITTED" | "DENIED" | "UNKNOWN";
  freshness: Freshness;
};

export function freshnessState(input: {
  evaluatedAt?: string;
  validUntil?: string;
  validFrom?: string;
  notBefore?: string;
}): Freshness;

export function evaluateReceiverVerdict(input?: ReceiverVerdictInput): ReceiverVerdictResult;

export function assertNoEffect(result: { verdict?: string; effectCount?: number }): true;

export function summarizeReceiverVerdicts(
  results: Array<{ verdict?: string }>,
): {
  total: number;
  counts: Record<ReceiverVerdict, number>;
  effectCount: number;
  askPersonCount: number;
};
