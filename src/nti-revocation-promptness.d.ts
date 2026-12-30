export type NtiPromptnessVerdict =
  | "PASS"
  | "FAIL"
  | "NOT_EVALUABLE"
  | "ALLOW_CONDITIONAL";

export interface VerifierPosition {
  verifierIdentity: string;
  epoch: string | number;
  sequence: number;
  contentHash?: string;
}

export interface OrderingObservation {
  established?: boolean;
  commit?: boolean;
  quorum?: boolean;
  positionAuthenticated?: boolean;
}

export interface RevocationPromptnessInput {
  profile?: string;
  grantId?: string;
  verifierIdentity: string;
  receivedAt?: string;
  appliedAt?: string;
  received_at?: string;
  applied_at?: string;
  position?: VerifierPosition;
  ordering?: OrderingObservation;
  delayBoundSeconds?: number;
  delayBound?: { seconds?: number } | number;
  delay_bound?: { seconds?: number } | number;
}

export interface RevocationPromptnessVerdict {
  schema: "softledger.nti-revocation-promptness-verdict.v1";
  profile: string;
  layer: "promptness";
  verdict: NtiPromptnessVerdict;
  pass: boolean;
  fail: boolean;
  conditional: boolean;
  reason: string;
  orderingEstablished: boolean;
  receivedAt: string | null;
  appliedAt: string | null;
  appliedAtSource: "AUTHENTICATED_VERIFIER_POSITION" | null;
  delayMs: number | null;
  delayBoundSeconds: number | null;
  delayBoundMs: number | null;
  position: VerifierPosition | null;
  delaySource: "VERIFIER_REPORTED";
  postApplicationCorrectness: "NOT_EVALUATED_HERE";
  independentOfApplicationRules: true;
  layerOnly: boolean;
  actionable: false;
}

export const NTI_PROMPTNESS_PROFILE: "nti.revocation.promptness/1";
export const NTI_PROMPTNESS_SCHEMA: "softledger.nti-revocation-promptness-verdict.v1";
export const NTI_PROMPTNESS_LAYER: "promptness";
export const NTI_PROMPTNESS_VERDICT: Readonly<Record<string, NtiPromptnessVerdict>>;
export const NTI_PROMPTNESS_REASON: Readonly<Record<string, string>>;

export function evaluateRevocationPromptness(
  input: RevocationPromptnessInput,
): RevocationPromptnessVerdict;
