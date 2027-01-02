/**
 * WIMSE `field_bindings` extraction — declarative bindings as RFC 6901 JSON
 * Pointers into a request's `arguments` document (offline reference).
 *
 * Source: the `field_bindings` note in
 * draft-ezell-wimse-delegation-interop-profile-03 §3.2.1, which leaves
 * declarative extraction semantics — closed argument surface, whitespace-only
 * handling and prototype-traversal rejection — out of the -03 scope and tracks
 * them for -04. This module implements the 31-case KAT proposal written for
 * that work.
 *
 * The point of pinning the order is that two implementations can both "fail
 * closed" for different reasons, or one can allow what the other denies. Each
 * phase completes before the next starts and the first match wins:
 *
 *   0. manifest shape (structural)          -> invalid_manifest
 *   1. pointer syntax (RFC 6901)            -> invalid_pointer
 *   2. pointer shape / array-index syntax   -> invalid_pointer
 *   3. traversal tokens (pointers + leaves) -> path_traversal_rejected
 *   4. closed argument surface              -> closed_surface_violation
 *   5. bound values, in manifest order:     -> missing_bound_value (pass A),
 *                                              whitespace_only_missing (pass B)
 *   6. otherwise                            -> ALLOW authorized (+ extracted)
 *
 * Phase 0 was added after ossf/ai-ml-security #61 (amep PR #335 / follow-up
 * 336bfd56): a malformed evidence object is a form failure, never counted as
 * a value and never allowed to fall through to a later rule. A manifest that
 * is not an object, a `field_bindings` that is present but not an array, or
 * a binding without a non-empty `constraint_key` is `invalid_manifest` —
 * checked before any pointer is decoded, so malformed structure cannot be
 * masked by a later pointer or surface rule (before this gate such a
 * manifest was read as zero bindings and could return ALLOW).
 *
 * Rulings fixed here:
 *   - decode once, RFC 6901 order (~1 -> "/", ~0 -> "~"); "~01" is the literal
 *     key "~1", never "/"; any other ~x, a trailing ~, or a non-empty pointer
 *     without a leading "/" is invalid_pointer
 *   - "" is the whole document; "/" is the member with the empty key ""
 *   - array index is 0 or [1-9][0-9]*; "-", leading zeros and non-numeric
 *     tokens are invalid_pointer, a well-formed index out of range is absent
 *     (missing_bound_value); a pointer to /items/0/amount covers that index
 *     only, so sibling elements are undeclared leaves
 *   - traversal tokens are an exact, case-sensitive match on __proto__,
 *     constructor or prototype after decoding, in pointers and leaf paths
 *   - every scalar leaf (string, number, boolean, null) must be covered; null
 *     is a present leaf, so an undeclared null is closed_surface_violation
 *   - a bound null or absent key is missing_bound_value; 0 and false are
 *     values; a string with content is kept byte-for-byte (never trimmed)
 *   - a bound string whose UTF-16 trim is empty — spaces, tabs, newlines,
 *     U+3000, U+00A0, the empty string — is whitespace_only_missing
 *
 * `uses_remaining`: when a binding is named `uses_remaining` the extracted
 * value is the approval's remaining-use counter. A new attemptId starts a new
 * attempt but does not create a new use; the supplier checks the approval's
 * remaining uses before accepting the new attempt (evaluateUsesRemaining). At
 * 0 a new attempt is refused and the buyer must approve again.
 */

export const FIELD_BINDING_REASON = Object.freeze({
  AUTHORIZED: "authorized",
  INVALID_MANIFEST: "invalid_manifest",
  INVALID_POINTER: "invalid_pointer",
  PATH_TRAVERSAL_REJECTED: "path_traversal_rejected",
  CLOSED_SURFACE_VIOLATION: "closed_surface_violation",
  MISSING_BOUND_VALUE: "missing_bound_value",
  WHITESPACE_ONLY_MISSING: "whitespace_only_missing",
});

export const FIELD_BINDING_PRECEDENCE = Object.freeze([
  FIELD_BINDING_REASON.INVALID_POINTER,
  FIELD_BINDING_REASON.PATH_TRAVERSAL_REJECTED,
  FIELD_BINDING_REASON.CLOSED_SURFACE_VIOLATION,
  FIELD_BINDING_REASON.MISSING_BOUND_VALUE,
  FIELD_BINDING_REASON.WHITESPACE_ONLY_MISSING,
]);

export const TRAVERSAL_TOKENS = Object.freeze([
  "__proto__",
  "constructor",
  "prototype",
]);

export const USES_REMAINING_BINDING = "uses_remaining";

const TRAVERSAL_SET = new Set(TRAVERSAL_TOKENS);
const ARRAY_INDEX = /^(0|[1-9][0-9]*)$/;

/**
 * Decode an RFC 6901 JSON Pointer into its reference tokens. Decoding is a
 * single pass in RFC 6901 order (~1 then ~0 are read left to right; "~01"
 * decodes to the literal token "~1").
 *
 * @param {unknown} pointer
 * @returns {{ ok: true, tokens: string[] } | { ok: false, error: string }}
 */
export function decodePointer(pointer) {
  if (typeof pointer !== "string") {
    return { ok: false, error: "pointer_must_be_a_string" };
  }
  if (pointer === "") return { ok: true, tokens: [] };
  if (!pointer.startsWith("/")) {
    return { ok: false, error: "non_empty_pointer_must_start_with_slash" };
  }
  const tokens = [];
  for (const raw of pointer.split("/").slice(1)) {
    let out = "";
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (ch === "~") {
        if (i + 1 >= raw.length) return { ok: false, error: "trailing_tilde" };
        const next = raw[i + 1];
        if (next === "0") out += "~";
        else if (next === "1") out += "/";
        else return { ok: false, error: "invalid_escape" };
        i += 1;
      } else {
        out += ch;
      }
    }
    tokens.push(out);
  }
  return { ok: true, tokens };
}

/**
 * Walk decoded tokens through a JSON document.
 *
 * @param {string[]} tokens
 * @param {unknown} document
 * @returns {{ status: "VALUE", value: unknown } | { status: "ABSENT" } | { status: "INVALID_INDEX" }}
 */
export function resolvePointer(tokens, document) {
  let current = document;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      if (!ARRAY_INDEX.test(token)) return { status: "INVALID_INDEX" };
      const index = Number(token);
      if (index >= current.length) return { status: "ABSENT" };
      current = current[index];
    } else if (current !== null && typeof current === "object") {
      if (!Object.hasOwn(current, token)) return { status: "ABSENT" };
      current = current[token];
    } else {
      // A scalar cannot be descended into; the value is absent.
      return { status: "ABSENT" };
    }
  }
  return { status: "VALUE", value: current };
}

/**
 * Token path of every scalar leaf (string, number, boolean, null). Containers
 * are not leaves; an empty object or array supplies no leaves. A scalar root
 * document is one leaf at the empty path.
 *
 * @param {unknown} value
 * @param {string[]} [prefix]
 * @returns {string[][]}
 */
export function iterLeafPaths(value, prefix = []) {
  if (Array.isArray(value)) {
    const leaves = [];
    for (let index = 0; index < value.length; index += 1) {
      leaves.push(...iterLeafPaths(value[index], [...prefix, String(index)]));
    }
    return leaves;
  }
  if (value !== null && typeof value === "object") {
    const leaves = [];
    for (const key of Object.keys(value)) {
      leaves.push(...iterLeafPaths(value[key], [...prefix, key]));
    }
    return leaves;
  }
  return [prefix];
}

/**
 * True when the string's Unicode-whitespace-stripped form is empty: the empty
 * string and strings made only of spaces, tabs, newlines, U+3000 and the rest
 * of Unicode White_Space.
 *
 * @param {string} value
 */
export function isWhitespaceOnly(value) {
  return typeof value === "string" && value.trim().length === 0;
}

function isCovered(leaf, pointerTokens) {
  if (leaf.length < pointerTokens.length) return false;
  for (let i = 0; i < pointerTokens.length; i += 1) {
    if (leaf[i] !== pointerTokens[i]) return false;
  }
  return true;
}

function deny(reasonCode) {
  return { decision: "DENY", reasonCode, extracted: null };
}

/**
 * Evaluate one manifest's `field_bindings` against an `arguments` document.
 * Never throws: an invalid manifest fails closed with invalid_pointer.
 *
 * @param {{ field_bindings?: Array<{ constraint_key?: string, pointer?: unknown }> }} manifest
 * @param {unknown} argumentsDocument
 * @returns {{ decision: "ALLOW" | "DENY", reasonCode: string, extracted: Record<string, unknown> | null }}
 */
export function evaluateFieldBindings(manifest, argumentsDocument) {
  // 0. Manifest shape: form checks before any rule reads the manifest. A
  // malformed manifest is never read as zero bindings.
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    return deny(FIELD_BINDING_REASON.INVALID_MANIFEST);
  }
  if (Object.hasOwn(manifest, "field_bindings") && !Array.isArray(manifest.field_bindings)) {
    return deny(FIELD_BINDING_REASON.INVALID_MANIFEST);
  }
  const bindings = Array.isArray(manifest.field_bindings)
    ? manifest.field_bindings
    : [];
  for (const binding of bindings) {
    if (
      binding === null ||
      typeof binding !== "object" ||
      Array.isArray(binding) ||
      typeof binding.constraint_key !== "string" ||
      binding.constraint_key.trim().length === 0
    ) {
      return deny(FIELD_BINDING_REASON.INVALID_MANIFEST);
    }
  }

  // 1. Pointer syntax.
  const pointerTokens = [];
  for (const binding of bindings) {
    const decoded = decodePointer(binding?.pointer);
    if (!decoded.ok) return deny(FIELD_BINDING_REASON.INVALID_POINTER);
    pointerTokens.push(decoded.tokens);
  }

  // 2. Pointer shape: array-index syntax, before traversal and the surface check.
  const resolved = [];
  for (const tokens of pointerTokens) {
    const outcome = resolvePointer(tokens, argumentsDocument);
    if (outcome.status === "INVALID_INDEX") {
      return deny(FIELD_BINDING_REASON.INVALID_POINTER);
    }
    resolved.push(outcome);
  }

  // 3. Traversal tokens in manifest pointers and in argument leaf paths.
  for (const tokens of pointerTokens) {
    if (tokens.some((token) => TRAVERSAL_SET.has(token))) {
      return deny(FIELD_BINDING_REASON.PATH_TRAVERSAL_REJECTED);
    }
  }
  const leafPaths = iterLeafPaths(argumentsDocument);
  for (const leaf of leafPaths) {
    if (leaf.some((token) => TRAVERSAL_SET.has(token))) {
      return deny(FIELD_BINDING_REASON.PATH_TRAVERSAL_REJECTED);
    }
  }

  // 4. Closed argument surface.
  for (const leaf of leafPaths) {
    if (!pointerTokens.some((tokens) => isCovered(leaf, tokens))) {
      return deny(FIELD_BINDING_REASON.CLOSED_SURFACE_VIOLATION);
    }
  }

  // 5a. Bound values: absence or null, in manifest order.
  for (const outcome of resolved) {
    if (outcome.status === "ABSENT" || outcome.value === null) {
      return deny(FIELD_BINDING_REASON.MISSING_BOUND_VALUE);
    }
  }

  // 5b. Bound values: whitespace-only strings, in manifest order.
  for (const outcome of resolved) {
    if (isWhitespaceOnly(outcome.value)) {
      return deny(FIELD_BINDING_REASON.WHITESPACE_ONLY_MISSING);
    }
  }

  // 6. ALLOW.
  const extracted = {};
  bindings.forEach((binding, index) => {
    extracted[binding?.constraint_key] = resolved[index].value;
  });
  return {
    decision: "ALLOW",
    reasonCode: FIELD_BINDING_REASON.AUTHORIZED,
    extracted,
  };
}

/**
 * Check an approval's remaining uses before accepting a new attempt.
 *
 * A new attemptId starts a new attempt but does not create a new use. The
 * caller passes only the approval's `uses_remaining`: a fresh attempt ID
 * changes nothing here. At 0 the new attempt is refused and the buyer must
 * approve again; a use exists only when the counter is a positive integer.
 *
 * @param {unknown} usesRemaining
 * @returns {{
 *   status: "ALLOW" | "REFUSE" | "NOT_EVALUABLE",
 *   reasonCode: "USES_AVAILABLE" | "USES_EXHAUSTED" | "USES_REMAINING_UNKNOWN",
 *   useGranted: boolean,
 *   buyerReapprovalRequired: boolean,
 *   remainingAfterUse: number | null
 * }}
 */
export function evaluateUsesRemaining(usesRemaining) {
  if (!Number.isInteger(usesRemaining) || usesRemaining < 0) {
    return {
      status: "NOT_EVALUABLE",
      reasonCode: "USES_REMAINING_UNKNOWN",
      useGranted: false,
      buyerReapprovalRequired: false,
      remainingAfterUse: null,
    };
  }
  if (usesRemaining === 0) {
    return {
      status: "REFUSE",
      reasonCode: "USES_EXHAUSTED",
      useGranted: false,
      buyerReapprovalRequired: true,
      remainingAfterUse: 0,
    };
  }
  return {
    status: "ALLOW",
    reasonCode: "USES_AVAILABLE",
    useGranted: true,
    buyerReapprovalRequired: false,
    remainingAfterUse: usesRemaining - 1,
  };
}
