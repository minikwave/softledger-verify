export const CONTEXT_MODE: {
  readonly OMITTED: "OMITTED";
  readonly EXPLICIT_EMPTY: "EXPLICIT_EMPTY";
  readonly EXPLICIT_NONEMPTY: "EXPLICIT_NONEMPTY";
  readonly UNKNOWN: "UNKNOWN";
};

export type ContextMode = (typeof CONTEXT_MODE)[keyof typeof CONTEXT_MODE];

export const PARAMETER_SETS: readonly [
  "ML_DSA_44",
  "ML_DSA_65",
  "ML_DSA_87",
  "SLH_DSA_SHA2_128S",
];

export const IMPLEMENTATION_VERSION: {
  readonly FIPS_204_FINAL: "FIPS_204_FINAL";
  readonly DRAFT_ROUND3: "DRAFT_ROUND3";
  readonly UNKNOWN: "UNKNOWN";
};

export type ImplementationVersion =
  (typeof IMPLEMENTATION_VERSION)[keyof typeof IMPLEMENTATION_VERSION];

export type VectorRow = {
  id: string;
  alg: string;
  form?: string;
  ctxBytes?: number | string;
  inputId?: string;
  expected?: string;
  result?: string;
};

export function contextModeOf(row: Partial<VectorRow>): ContextMode;
export function caseKey(row: VectorRow): string;
export function collapsedInputIdGroups(
  runnerRows: VectorRow[],
): Array<{ inputId: string; ids: string[]; modes: ContextMode[] }>;
export function joinByInputId(
  selectedRows: VectorRow[],
  runnerRows: VectorRow[],
): Array<{
  selectedId: string;
  runnerId: string;
  inputId: string;
  selectedForm?: string;
  runnerForm?: string;
  collapsed: boolean;
}>;
export function joinByCase(
  selectedRows: VectorRow[],
  runnerRows: VectorRow[],
): Array<{
  id: string;
  inputId: string;
  alg: string;
  form?: string;
  contextMode: ContextMode;
  expected?: string;
  result?: string;
}>;

export type CfrgRunReport = {
  reportKind: "run-report";
  countsPlacement: "run-report-only";
  distinctCases: number;
  distinctCaseKeys: number;
  inputIds: number;
  omittedCases: number;
  explicitEmptyCases: number;
  byParameterSet: Record<string, { accept: number; reject: number; unsupported: number }>;
  collapsedInputIds: Array<{ inputId: string; ids: string[] }>;
  cases: Array<{
    caseKey: string;
    id: string;
    alg: string;
    contextMode: ContextMode;
    expected: string | null;
    result: string | null;
  }>;
};

export function buildRunReport(runnerRows: VectorRow[]): CfrgRunReport;

export function assessSignatureLabel(input: {
  label: string;
  parameterSet?: string;
  implementationVersion?: ImplementationVersion;
  contextMode?: ContextMode;
  verifiedByVector?: boolean;
}): {
  status: "VERIFIED" | "REPORTED_ONLY" | "REJECTED" | "UNKNOWN";
  label: string | null;
  parameterSet?: string;
  implementationVersion?: ImplementationVersion;
  contextMode?: ContextMode;
  reasons: string[];
  verified: boolean;
};
