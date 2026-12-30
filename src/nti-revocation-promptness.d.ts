export type NtiPromptnessVerdict =
  | "PASS"
  | "FAIL"
  | "NOT_EVALUABLE"
  | "ALLOW_CONDITIONAL";

export type NtiPromptnessDelayBoundSource =
  | "profile-named"
  | "deployment-named"
  | "unnamed";

export type NtiPromptnessClockBasis =
  | "verifier_reported"
  | "independently_witnessed";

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

export interface DelayBoundObservation {
  seconds?: number;
  source?: NtiPromptnessDelayBoundSource;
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
  delayBound?: DelayBoundObservation | number;
  delay_bound?: DelayBoundObservation | number;
  delay_bound_source?: NtiPromptnessDelayBoundSource;
  delayBoundSource?: NtiPromptnessDelayBoundSource;
  clock_basis?: NtiPromptnessClockBasis;
  clockBasis?: NtiPromptnessClockBasis;
}

export interface RevocationPromptnessVerdict {
  schema: "softledger.nti-revocation-promptness-verdict.v1";
  profile: string;
  layer: "promptness";
  verdict: NtiPromptnessVerdict;
  promptness_verdict: NtiPromptnessVerdict;
  application_verdict: "NOT_EVALUATED_HERE";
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
  delay_bound_source: NtiPromptnessDelayBoundSource | null;
  clock_basis: NtiPromptnessClockBasis | null;
  clock_basis_caveat:
    | "VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF"
    | null;
  position: VerifierPosition | null;
  delaySource: "VERIFIER_REPORTED" | "INDEPENDENTLY_WITNESSED" | null;
  postApplicationCorrectness: "NOT_EVALUATED_HERE";
  independentOfApplicationRules: true;
  layerOnly: boolean;
  actionable: false;
}

export const NTI_PROMPTNESS_PROFILE: "nti.revocation.promptness/1";
export const NTI_PROMPTNESS_SCHEMA: "softledger.nti-revocation-promptness-verdict.v1";
export const NTI_PROMPTNESS_LAYER: "promptness";
export const NTI_PROMPTNESS_DELAY_BOUND_SOURCE: Readonly<
  Record<"PROFILE_NAMED" | "DEPLOYMENT_NAMED" | "UNNAMED", NtiPromptnessDelayBoundSource>
>;
export const NTI_PROMPTNESS_CLOCK_BASIS: Readonly<
  Record<"VERIFIER_REPORTED" | "INDEPENDENTLY_WITNESSED", NtiPromptnessClockBasis>
>;
export const NTI_PROMPTNESS_CLOCK_CAVEAT: "VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF";
export const NTI_PROMPTNESS_APPLICATION_VERDICT: "NOT_EVALUATED_HERE";
export const NTI_PROMPTNESS_VERDICT: Readonly<Record<string, NtiPromptnessVerdict>>;
export const NTI_PROMPTNESS_REASON: Readonly<Record<string, string>>;

export function evaluateRevocationPromptness(
  input: RevocationPromptnessInput,
): RevocationPromptnessVerdict;
