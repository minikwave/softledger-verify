export const TWO_LEVEL_VERDICT_SCHEMA: "softledger-verify.two-level-verdict.v1";

export const FINAL_VERDICT: {
  readonly PASS: "PASS";
  readonly FAIL: "FAIL";
  readonly INCONCLUSIVE: "INCONCLUSIVE";
};

export type FinalVerdict = (typeof FINAL_VERDICT)[keyof typeof FINAL_VERDICT];

export const FINAL_VERDICTS: readonly FinalVerdict[];

export const ENFORCEMENT_DECISION: {
  readonly PERMIT: "permit";
  readonly REMEDIATE: "remediate";
  readonly BLOCK: "block";
  readonly ESCALATE: "escalate";
  readonly INDETERMINATE: "indeterminate";
};

export type EnforcementDecision =
  (typeof ENFORCEMENT_DECISION)[keyof typeof ENFORCEMENT_DECISION];

export const ENFORCEMENT_DECISIONS: readonly EnforcementDecision[];

export const REASON_SUPPORT: {
  readonly SUPPORTED: "REASON_SUPPORTED";
  readonly NOT_SUPPORTED: "REASON_NOT_SUPPORTED";
  readonly NOT_EVALUABLE: "REASON_NOT_EVALUABLE";
};

export type ReasonSupportStatus =
  (typeof REASON_SUPPORT)[keyof typeof REASON_SUPPORT];

export const REASON_SUPPORT_STATUS: readonly ReasonSupportStatus[];

export const DECISION_RULE: {
  readonly PASS_PERMITS: "pass_permits";
  readonly FAIL_BLOCKS: "fail_blocks";
  readonly FAIL_DECISION_BY_REASON: "fail_decision_by_reason";
  readonly FAIL_MAPPING_NOT_ALLOWED: "fail_mapping_not_allowed";
  readonly INCONCLUSIVE_FIXED_INDETERMINATE: "inconclusive_fixed_indeterminate";
  readonly FINAL_VERDICT_ANNOTATED: "final_verdict_annotated";
  readonly FINAL_VERDICT_UNKNOWN: "final_verdict_unknown";
  readonly FINAL_VERDICT_MISSING: "final_verdict_missing";
};

export type DecisionRule = (typeof DECISION_RULE)[keyof typeof DECISION_RULE];

export type FinalVerdictClassification = {
  final_verdict: FinalVerdict | null;
  bare: boolean;
  annotation: { raw: string; derived: string | null } | null;
  reason: string | null;
};

export type TwoLevelRecord = {
  final_verdict?: unknown;
  reason?: unknown;
  order?: unknown;
  enforcement_decision?: unknown;
  requested_decision?: unknown;
  no_reliance_reason?: unknown;
  evidence?: Record<string, unknown>;
};

export type TwoLevelOptions = {
  failDecisionByReason?: Record<string, string>;
  reason_rules?: ReasonRuleTable | ((reason: string) => ReasonRule | undefined);
};

export type TwoLevelVerdictResult = {
  schema: "softledger-verify.two-level-verdict.v1";
  final_verdict: FinalVerdict | null;
  bare_final_verdict: boolean;
  annotation: { raw: string; derived: string | null } | null;
  reason: string | null;
  order: string | null;
  enforcement_decision: EnforcementDecision;
  decision_rule: DecisionRule | string;
  carries_effect: boolean;
  indeterminate: boolean;
  requested_decision_rejected: string | null;
};

export type ReasonClaim = {
  field: string;
  op?:
    | "eq"
    | "ne"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "in"
    | "not_in"
    | "includes"
    | "exists"
    | "absent";
  value?: unknown;
};

export type ReasonRule =
  | { all: ReasonClaim[] }
  | { any: ReasonClaim[] }
  | ReasonClaim[]
  | ((evidence: Record<string, unknown>) => boolean | "unknown");

export type ReasonRuleTable = Record<string, ReasonRule>;

export type ReasonSupportResult = {
  schema: "softledger-verify.two-level-verdict.v1";
  status: ReasonSupportStatus;
  supported: boolean;
  recorded_reason: string | null;
  reason: string;
  failed_claims: string[];
  incomplete_claims: string[];
};

export type TwoLevelEvaluation = TwoLevelVerdictResult & {
  reason_check: ReasonSupportResult | null;
  record_valid: boolean;
};

export function classifyFinalVerdict(value: unknown): FinalVerdictClassification;

export function toEnforcementDecision(
  input: TwoLevelRecord,
  options?: TwoLevelOptions,
): TwoLevelVerdictResult;

export function isPermit(decision: unknown): boolean;

export function assertPermit(decision: unknown): true;

export function assertNotPermit(decision: unknown): true;

export function checkReasonSupport(input: {
  recorded_reason?: unknown;
  evidence?: unknown;
  reason_rules?: ReasonRuleTable | ((reason: string) => ReasonRule | undefined);
}): ReasonSupportResult;

export function evaluateTwoLevelVerdict(
  record: TwoLevelRecord,
  options?: TwoLevelOptions,
): TwoLevelEvaluation;
