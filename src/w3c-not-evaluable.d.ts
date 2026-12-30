export const VERDICT: {
  readonly EVALUATED: "EVALUATED";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export type AuthorityVerdict = (typeof VERDICT)[keyof typeof VERDICT];

export const NOT_EVALUABLE_REASON: {
  readonly ORDER_CONFLICT: "ORDER_CONFLICT";
  readonly SAME_SEQUENCE_DIFFERENT_CONTENT: "SAME_SEQUENCE_DIFFERENT_CONTENT";
  readonly EPOCH_GAP: "EPOCH_GAP";
  readonly AUTHORITY_INSTANT_UNSPECIFIED: "AUTHORITY_INSTANT_UNSPECIFIED";
  readonly AUTHORITY_EVIDENCE_ABSENT: "AUTHORITY_EVIDENCE_ABSENT";
  readonly EVIDENCE_SCOPE_MISMATCH: "EVIDENCE_SCOPE_MISMATCH";
  readonly SEQUENCE_SCOPE_INVALID: "SEQUENCE_SCOPE_INVALID";
};

export type NotEvaluableReason =
  (typeof NOT_EVALUABLE_REASON)[keyof typeof NOT_EVALUABLE_REASON];

export type AuthorityRecord = {
  grantId: string;
  verifierIdentity: string;
  epoch: string | number;
  sequence: number;
  contentHash: string;
  decision: "ALLOW" | "DENY";
  appliedAt?: string;
  authorityEffectiveAt?: string;
};

export type EpochTransition = {
  verifierIdentity: string;
  fromEpoch: string | number;
  toEpoch: string | number;
};

export type AuthorityOrderInput = {
  grantId: string;
  verifierIdentity: string;
  records: AuthorityRecord[];
  transitions?: EpochTransition[];
  replicaOrders?: Array<Array<string>>;
  governingRule?: {
    dependsOnAuthorityInstant?: boolean;
    instant?: "specified" | "unspecified" | string;
  };
  mode?: "CONFORMANCE" | "RELIANCE";
};

export type AuthorityOrderVerdict = {
  verdict: AuthorityVerdict;
  reason: NotEvaluableReason | null;
  choose: { epoch: string | number; sequence: number; contentHash: string } | null;
  decision: "ALLOW" | "DENY" | null;
  governing: { epoch: string | number; sequence: number; contentHash: string } | null;
  recordsConsidered: number;
  authorityEffectiveAtRead: false;
  callAnyoneFailure: false;
};

export function compareSequence(
  a: Pick<AuthorityRecord, "verifierIdentity" | "epoch" | "sequence" | "contentHash">,
  b: Pick<AuthorityRecord, "verifierIdentity" | "epoch" | "sequence" | "contentHash">,
  transitions?: EpochTransition[],
): {
  relation: "SAME" | "BEFORE" | "AFTER" | "INCOMPARABLE" | "CONFLICT";
  reason: string | null;
};

export function evaluateAuthorityOrder(input: AuthorityOrderInput): AuthorityOrderVerdict;
export function isNotEvaluable(result: { verdict?: string }): boolean;
export function assertNoChoice(result: Partial<AuthorityOrderVerdict>): true;
export function verdictDigestInput(result: AuthorityOrderVerdict): string;
