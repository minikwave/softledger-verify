export const FIELD_BINDING_REASON: {
  readonly AUTHORIZED: "authorized";
  readonly INVALID_POINTER: "invalid_pointer";
  readonly PATH_TRAVERSAL_REJECTED: "path_traversal_rejected";
  readonly CLOSED_SURFACE_VIOLATION: "closed_surface_violation";
  readonly MISSING_BOUND_VALUE: "missing_bound_value";
  readonly WHITESPACE_ONLY_MISSING: "whitespace_only_missing";
};

export type FieldBindingReason =
  (typeof FIELD_BINDING_REASON)[keyof typeof FIELD_BINDING_REASON];

export const FIELD_BINDING_PRECEDENCE: readonly FieldBindingReason[];

export const TRAVERSAL_TOKENS: readonly string[];

export const USES_REMAINING_BINDING: "uses_remaining";

export type DecodedPointer =
  | { ok: true; tokens: string[] }
  | { ok: false; error: string };

export type PointerOutcome =
  | { status: "VALUE"; value: unknown }
  | { status: "ABSENT" }
  | { status: "INVALID_INDEX" };

export type FieldBinding = {
  constraint_key?: string;
  pointer?: unknown;
  evaluator?: string;
};

export type FieldBindingManifest = {
  field_bindings?: FieldBinding[];
};

export type FieldBindingResult = {
  decision: "ALLOW" | "DENY";
  reasonCode: FieldBindingReason;
  extracted: Record<string, unknown> | null;
};

export function decodePointer(pointer: unknown): DecodedPointer;
export function resolvePointer(tokens: string[], document: unknown): PointerOutcome;
export function iterLeafPaths(value: unknown, prefix?: string[]): string[][];
export function isWhitespaceOnly(value: string): boolean;
export function evaluateFieldBindings(
  manifest: FieldBindingManifest | null | undefined,
  argumentsDocument: unknown,
): FieldBindingResult;

export function evaluateUsesRemaining(usesRemaining: unknown): {
  status: "ALLOW" | "REFUSE" | "NOT_EVALUABLE";
  reasonCode: "USES_AVAILABLE" | "USES_EXHAUSTED" | "USES_REMAINING_UNKNOWN";
  useGranted: boolean;
  buyerReapprovalRequired: boolean;
  remainingAfterUse: number | null;
};
