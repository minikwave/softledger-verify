export const HANDOFF_PROFILE_SCHEMA: "softledger-verify.handoff-profile.v1";

export const HANDOFF_VERDICT: {
  readonly ALLOW: "ALLOW";
  readonly REFUSE: "REFUSE";
  readonly HOLD_RECONFIRM: "HOLD_RECONFIRM";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export type HandoffVerdict = (typeof HANDOFF_VERDICT)[keyof typeof HANDOFF_VERDICT];

export const HANDOFF_VERDICTS: readonly HandoffVerdict[];

export const HANDOFF_REASON: {
  readonly APPROVED: "approved";
  readonly APPROVER_ID_MISSING: "approver_id_missing";
  readonly APPROVER_MISMATCH: "approver_mismatch";
  readonly EXPECTED_APPROVER_MISSING: "expected_approver_missing";
  readonly REQUIRED_FIELD_MISSING: "required_field_missing";
  readonly REQUIRED_FIELD_VALUE_MISMATCH: "required_field_value_mismatch";
  readonly REQUIRED_FIELDS_INVALID: "required_fields_invalid";
  readonly REQUIRED_FIELDS_NARROWED: "required_fields_narrowed";
  readonly SCENARIO_UNKNOWN: "scenario_unknown";
  readonly CHANGE_RECORD_MISSING: "change_record_missing";
  readonly CHANGE_RECORDED_AFTER_ACTION: "change_recorded_after_action";
  readonly CHANGE_ORDER_NOT_PROVEN: "change_order_not_proven";
  readonly AUTHORITY_REVOKED_BEFORE_DISPATCH: "authority_revoked_before_dispatch";
  readonly AUTHORITY_ORDER_NOT_PROVEN: "authority_order_not_proven";
  readonly DISPATCH_INSTANT_MISSING: "dispatch_instant_missing";
  readonly REVOCATION_POLICY_SELF_ISSUED: "revocation_policy_self_issued";
  readonly CLOCK_BASIS_NOT_PROVEN: "clock_basis_not_proven";
  readonly CONFLICTING_UNATTRIBUTED_APPROVAL: "conflicting_unattributed_approval";
  readonly UNKNOWN_FIELD: "unknown_field";
  readonly EVALUATION_ERROR: "evaluation_error";
};

export type HandoffReason = (typeof HANDOFF_REASON)[keyof typeof HANDOFF_REASON];

export const HANDOFF_REASON_VERDICT: Readonly<Record<HandoffReason, HandoffVerdict>>;

export const HANDOFF_CLOCK_BASIS: {
  readonly EXACT: "exact";
  readonly INTERVAL_STRADDLE: "interval_straddle";
  readonly HOLDER_ONLY: "holder_only";
};

export const HANDOFF_REVOCATION_POLICY: {
  readonly STRICT: "strict";
  readonly AT_DISPATCH: "at_dispatch";
  readonly AT_APPROVAL: "at_approval";
};

export const HANDOFF_REQUIREMENT_TABLE_SOURCE: {
  readonly DEFAULT: "default";
  readonly RECEIVER: "receiver";
};

export const HANDOFF_REVOCATION_POLICY_SOURCE: {
  readonly DEFAULT: "default";
  readonly RECEIVER: "receiver";
};

export type HandoffScenarioDefinition = {
  required_fields: string[];
};

export const DEFAULT_HANDOFF_SCENARIOS: Readonly<
  Record<string, { readonly required_fields: readonly string[] }>
>;

export type HandoffApproval = {
  approver_id?: string | null;
  given_at?: string | null;
  content?: Record<string, unknown>;
};

export type HandoffAction = {
  content?: Record<string, unknown>;
  performed_at?: string | null;
  sequence?: number | null;
};

export type HandoffLaterApproval = {
  approver_id?: string | null;
  given_at?: string | null;
  content?: Record<string, unknown>;
  sequence?: number | null;
};

export type HandoffReconfirmation = {
  approver_id?: string | null;
  at?: string | null;
  content?: Record<string, unknown>;
};

export type HandoffProfileRecord = {
  scenario?: string;
  /** Additive only: the receiver-pinned scenario list always applies; a record may add fields, never drop one. */
  required_fields?: string[];
  approval?: HandoffApproval;
  action?: HandoffAction;
  expected_approver_id?: string | string[];
  change_recorded_at?: string | null;
  change_sequence?: number | null;
  /** Ignored for policy selection: the receiver's options.revocationPolicy decides. */
  revocation_policy?: "at_dispatch" | "at_approval";
  /** Ignored for policy selection: the receiver's options.revocationPolicy decides. */
  authority_checked_at?: "dispatch" | "approval";
  revoked_at?: string | null;
  revoke_sequence?: number | null;
  later_approvals?: HandoffLaterApproval[];
  reconfirmation?: HandoffReconfirmation | null;
  /** Must be "exact"; omitted or any other value is NOT_EVALUABLE clock_basis_not_proven. */
  clock?: "exact" | "interval_straddle" | "holder_only" | string;
  checked_at?: string | null;
};

export type HandoffProfileOptions = {
  closed?: boolean;
  scenarios?: Record<string, HandoffScenarioDefinition | string[]>;
  revocationPolicy?: "strict" | "at_dispatch" | "at_approval";
  recordRevocationPolicy?: "ignore" | "refuse";
};

export type HandoffProfileResult = {
  schema: typeof HANDOFF_PROFILE_SCHEMA;
  verdict: HandoffVerdict;
  reason: HandoffReason;
  reasons: HandoffReason[];
  effect: "ONE" | "NONE";
  effectCount: 0 | 1;
  actionable: boolean;
  askPerson: boolean;
  reconfirmRequired: boolean;
  scenario: string | null;
  closed: boolean;
  unknownFields: string[];
  requirementTableSource: "default" | "receiver" | null;
  requirementTableDigest: string | null;
  requiredFields: string[];
  narrowedFields: string[];
  approverStatus: "match" | "missing" | "mismatch" | "unknown";
  governingApproval: "approval" | "later_approval" | "reconfirmation" | null;
  missingFields: Array<{ side: "approval" | "action"; field: string }>;
  mismatchedFields: string[];
  changeOrder: "not_applicable" | "before" | "after" | "not_proven" | "missing";
  revocationPolicy: "at_dispatch" | "at_approval" | null;
  revocationPolicySource: "default" | "receiver" | null;
  authorityCheck:
    | "not_applicable"
    | "checked_at_approval"
    | "no_revocation"
    | "present_at_dispatch"
    | "revoked_before_dispatch"
    | "order_not_proven"
    | "dispatch_instant_missing";
  reconfirmed: boolean;
};

export function digestHandoffRequirementTable(
  scenarios?: Record<string, HandoffScenarioDefinition | string[]>,
): string;

export function parseHandoffInstant(value: unknown): number | null;

export function evaluateHandoffProfile(
  record?: HandoffProfileRecord | unknown,
  options?: HandoffProfileOptions,
): HandoffProfileResult;

export function assertNoHandoffEffect(result: {
  verdict?: string;
  effectCount?: number;
}): true;

export function summarizeHandoffVerdicts(
  results: Array<{ verdict?: string }>,
): {
  total: number;
  counts: Record<HandoffVerdict, number>;
  effectCount: number;
  askPersonCount: number;
  reconfirmRequiredCount: number;
};
