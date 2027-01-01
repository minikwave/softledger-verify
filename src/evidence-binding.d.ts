export const EVIDENCE_BINDING_SCHEMA: "softledger-verify.evidence-binding.v1";

export const EVIDENCE_BINDING_STATUS: {
  readonly BOUND: "BOUND";
  readonly DIGEST_MISMATCH: "DIGEST_MISMATCH";
  readonly RANGE_OUT_OF_BOUNDS: "RANGE_OUT_OF_BOUNDS";
  readonly RULE_REVISION_UNPINNED: "RULE_REVISION_UNPINNED";
  readonly NOT_EVALUABLE: "NOT_EVALUABLE";
};

export type EvidenceBindingStatus =
  (typeof EVIDENCE_BINDING_STATUS)[keyof typeof EVIDENCE_BINDING_STATUS];

export type EvidenceOccurrence = {
  path: string;
  lineStart: number;
  lineEnd: number;
  sha256: string;
  ruleSetDigest: string;
  toolRevision: string;
};

export type EvidencePin = {
  ruleSetDigest: string;
  toolRevision: string;
};

export type EvidenceBindingResult = {
  schema: "softledger-verify.evidence-binding.v1";
  status: EvidenceBindingStatus;
  bound: boolean;
  path: string | null;
  lineStart: number | null;
  lineEnd: number | null;
  computedSha256: string | null;
  claimedSha256: string | null;
  ruleSetDigest: string | null;
  toolRevision: string | null;
  pinned: EvidencePin | null;
  reasons: string[];
};

export function digestRuleSet(ruleSet: object | unknown[]): string;

export function lineRangeDigest(
  source: unknown,
  lineStart: unknown,
  lineEnd: unknown,
): {
  ok: boolean;
  sha256: string | null;
  lineCount: number;
  reason: string | null;
};

export function gradeEvidenceOccurrence(
  occurrence: Partial<EvidenceOccurrence> & { source?: string },
  context?: { source?: string; sourcePath?: string; pinned?: Partial<EvidencePin> },
): EvidenceBindingResult;

export function createEvidenceOccurrence(input: {
  path: string;
  lineStart: number;
  lineEnd: number;
  source: string;
  ruleSet?: unknown;
  ruleSetDigest?: string;
  toolRevision: string;
}): EvidenceOccurrence;
