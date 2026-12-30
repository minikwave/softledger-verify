/**
 * x402 v2 settlement reference grader (offline).
 *
 * Implements the decision vocabulary of x402-specification-v2 section 5.3.3
 * ("Settlement Reference") and the section 9 `settlement_pending` MUST:
 *
 *   - outcome comes first, from `success` and `errorReason` (rule 1)
 *   - a blank string is NOT an empty string: `""` is the only empty value,
 *     `" "` / `"\t"` / `"\n"` are blank and are never trimmed into `""`
 *   - acceptance is accept-or-hold: a value is accepted only when it is
 *     already in its canonical form; nothing is lowercased, padded, stripped
 *     or re-encoded before comparing (rule 6)
 *   - a response held as malformed is never graded settled or failed on the
 *     strength of its reference
 *
 * The grader is pure: no network, no chain client, no signer, no settlement.
 * A reference names what to look up; it is never a claim that settlement
 * happened. "actionable" is always false for that reason.
 */

/** Closed set of `reference.type` values (x402 section 5.3.3). */
export const SETTLEMENT_REFERENCE_TYPES = Object.freeze([
  "tx_hash",
  "commitment",
  "clearing_digest",
  "psp_reference",
  "none",
]);

const CLOSED_TYPES = new Set(SETTLEMENT_REFERENCE_TYPES);

/** Lexical class of a `transaction` field. `""` is the only EMPTY value. */
export const TRANSACTION_CLASS = Object.freeze({
  EMPTY: "EMPTY",
  BLANK: "BLANK",
  NONCANONICAL: "NONCANONICAL",
  PRESENT: "PRESENT",
});

/** Reference grades in the section 5.3.3 vocabulary. */
export const REFERENCE_GRADE = Object.freeze({
  ACCEPTED: "accepted",
  UNKNOWN: "unknown",
  MALFORMED: "malformed",
  NONE: "none",
});

/** Settlement outcome vocabulary. */
export const SETTLEMENT_OUTCOME = Object.freeze({
  SETTLED: "settled",
  FAILED: "failed",
  PENDING: "pending",
});

const KNOWN_FAMILIES = new Set(["eip155", "solana", "hedera"]);
const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_INDEX = new Map([...BASE58_ALPHABET].map((ch, i) => [ch, i]));

/**
 * Decode a base58 string to bytes. Returns null when the input is not base58.
 * @param {string} value
 * @returns {Uint8Array | null}
 */
export function decodeBase58(value) {
  if (typeof value !== "string" || value.length === 0) return null;
  let n = 0n;
  for (const ch of value) {
    const digit = BASE58_INDEX.get(ch);
    if (digit === undefined) return null;
    n = n * 58n + BigInt(digit);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  let leadingZeros = 0;
  for (const ch of value) {
    if (ch === "1") leadingZeros += 1;
    else break;
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  out.set(bytes, leadingZeros);
  return out;
}

/**
 * A Solana transaction signature: the 64-byte signature encoded in base58,
 * as carried by Solana's `signature` field.
 * @param {unknown} value
 */
export function isSolanaSignature(value) {
  if (typeof value !== "string" || value.length < 80 || value.length > 90) {
    return false;
  }
  const decoded = decodeBase58(value);
  return decoded !== null && decoded.length === 64;
}

/**
 * An eip155 transaction hash: literal `0x` followed by 64 hex characters.
 * The value is never lowercased or padded before this check.
 * @param {unknown} value
 */
export function isEvmTransactionHash(value) {
  return typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value);
}

/**
 * A Hedera mirror-node transaction id (`payer-seconds-nanos`).
 * @param {unknown} value
 */
export function isHederaTransactionId(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+-\d+-\d{9}$/.test(value);
}

/**
 * Classify a `transaction` value without normalizing it.
 *
 *   EMPTY        exactly "" (zero length)
 *   BLANK        non-empty and whitespace-only (" ", "\t", "\n  ")
 *   PRESENT      a canonical transaction identifier (eip155 hash or Solana signature)
 *   NONCANONICAL anything else, including null/undefined and non-strings
 *
 * @param {unknown} raw
 * @returns {"EMPTY" | "BLANK" | "NONCANONICAL" | "PRESENT"}
 */
export function classifyTransaction(raw) {
  if (raw === "") return TRANSACTION_CLASS.EMPTY;
  if (typeof raw === "string" && raw.length > 0 && raw.trim() === "") {
    return TRANSACTION_CLASS.BLANK;
  }
  if (isEvmTransactionHash(raw) || isSolanaSignature(raw)) {
    return TRANSACTION_CLASS.PRESENT;
  }
  return TRANSACTION_CLASS.NONCANONICAL;
}

/**
 * Parse a CAIP-2 network identifier. A known family must carry exactly one
 * non-empty reference segment: no bare prefix (`solana:`), no whitespace, no
 * second colon.
 *
 * @param {unknown} network
 * @returns {{ ok: true, namespace: string, reference: string, knownFamily: boolean }
 *          | { ok: false, reason: "network_reference_invalid" }}
 */
export function parseCaip2(network) {
  if (typeof network !== "string") {
    return { ok: false, reason: "network_reference_invalid" };
  }
  const match = /^([a-z0-9-]+):([^\s:]+)$/.exec(network);
  if (!match) {
    return { ok: false, reason: "network_reference_invalid" };
  }
  const namespace = match[1];
  const reference = match[2];
  return {
    ok: true,
    namespace,
    reference,
    knownFamily: KNOWN_FAMILIES.has(namespace),
  };
}

function compilePattern(pattern) {
  if (pattern instanceof RegExp) return pattern;
  if (typeof pattern !== "string") return null;
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

/**
 * Canonical form descriptor for a network-scoped `tx_hash` on the families
 * this grader knows. Returns null when the network defines no canonical form
 * (rule 7: grade unknown, not malformed).
 */
function txHashCanonicalForm(network) {
  if (!network.knownFamily) return null;
  const networkId = `${network.namespace}:${network.reference}`;
  if (network.namespace === "eip155") {
    return {
      rule: "eip155-tx-hash",
      test: isEvmTransactionHash,
      fields: () => ({ network: networkId, bytes: 32 }),
    };
  }
  if (network.namespace === "solana") {
    return {
      rule: "solana-signature-base58-64bytes",
      test: isSolanaSignature,
      fields: () => ({ network: networkId, decodedBytes: 64 }),
    };
  }
  if (network.namespace === "hedera") {
    return {
      rule: "hedera-transaction-id",
      test: isHederaTransactionId,
      fields: () => ({ network: networkId }),
    };
  }
  return null;
}

function baseResult(outcome, errorReason, nonTerminal) {
  return {
    outcome,
    errorReason,
    nonTerminal,
    referenceGrade: REFERENCE_GRADE.UNKNOWN,
    gradeReason: "reference_omitted",
    checkable: false,
    canonicalRule: null,
    checkableFields: null,
    actionable: false,
    hold: false,
    disagreement: null,
  };
}

function holdMalformed(result, gradeReason, extra = {}) {
  return {
    ...result,
    ...extra,
    referenceGrade: REFERENCE_GRADE.MALFORMED,
    gradeReason,
    checkable: false,
    actionable: false,
    hold: true,
  };
}

function gradeUnknown(result, gradeReason) {
  return {
    ...result,
    referenceGrade: REFERENCE_GRADE.UNKNOWN,
    gradeReason,
    checkable: false,
    actionable: false,
    hold: false,
  };
}

function gradeAccepted(result, canonicalRule, checkableFields) {
  return {
    ...result,
    referenceGrade: REFERENCE_GRADE.ACCEPTED,
    gradeReason: "ok",
    checkable: true,
    canonicalRule,
    checkableFields,
    actionable: false,
    hold: false,
  };
}

/**
 * Grade one SettleResponse's settlement reference.
 *
 * @param {{
 *   response: {
 *     success: boolean,
 *     errorReason?: string | null,
 *     transaction?: unknown,
 *     network: string,
 *     reference?: { type?: string, value?: string, scheme?: string,
 *                   algorithm?: string, issuer?: string } | null
 *   },
 *   request?: { network?: string },
 *   knownSchemes?: Record<string, string | RegExp>,
 *   knownAlgorithms?: Record<string, string | RegExp>,
 *   knownIssuers?: Record<string, string | RegExp>
 * }} input
 * @returns {{
 *   outcome: "settled" | "failed" | "pending",
 *   errorReason: string | null,
 *   nonTerminal: boolean,
 *   referenceGrade: "accepted" | "unknown" | "malformed" | "none",
 *   gradeReason: string,
 *   checkable: boolean,
 *   canonicalRule: string | null,
 *   checkableFields: Record<string, unknown> | null,
 *   actionable: false,
 *   hold: boolean,
 *   disagreement: { reference: string, transaction: string } | null
 * }}
 */
export function evaluateSettlementReference(input, options = {}) {
  const knownSchemes = options.knownSchemes ?? input?.knownSchemes ?? {};
  const knownAlgorithms =
    options.knownAlgorithms ?? input?.knownAlgorithms ?? {};
  const knownIssuers = options.knownIssuers ?? input?.knownIssuers ?? {};

  const response = input?.response;
  if (!response || typeof response !== "object" || Array.isArray(response)) {
    return holdMalformed(baseResult(SETTLEMENT_OUTCOME.FAILED, null, false), "invalid_response");
  }

  // Rule 1 — outcome first. The presence of a reference or of a non-empty
  // transaction is never a claim that settlement succeeded.
  if (typeof response.success !== "boolean") {
    return holdMalformed(baseResult(SETTLEMENT_OUTCOME.FAILED, null, false), "invalid_response");
  }
  const settled = response.success === true;
  const errorReason = settled
    ? null
    : typeof response.errorReason === "string"
      ? response.errorReason
      : null;
  const pending = !settled && errorReason === "settlement_pending";
  const outcome = settled
    ? SETTLEMENT_OUTCOME.SETTLED
    : pending
      ? SETTLEMENT_OUTCOME.PENDING
      : SETTLEMENT_OUTCOME.FAILED;
  const base = baseResult(outcome, errorReason, pending);

  // CAIP-2 network (rule 6). A malformed network never reaches a canonical-form
  // branch: it holds malformed for every reference type.
  const network = parseCaip2(response.network);
  if (!network.ok) {
    return holdMalformed(base, "network_reference_invalid");
  }
  if (
    input?.request &&
    typeof input.request.network === "string" &&
    input.request.network !== response.network
  ) {
    return holdMalformed(base, "network_mismatch");
  }

  const tx = response.transaction;
  const exactEmpty = tx === "";
  // "carried" means non-blank. A whitespace-only transaction is not carried,
  // but it is also never repaired into "".
  const carried =
    typeof tx === "string" && tx.length > 0 && tx.trim() !== "";

  // Section 9 — a settlement_pending response MUST carry a non-empty
  // (non-blank) transaction. Empty or blank holds malformed, never pending.
  if (pending && !carried) {
    return holdMalformed(base, "settlement_pending_without_transaction");
  }

  const reference = response.reference;
  if (reference === undefined || reference === null) {
    // Rule 2 — an omitted reference grades unknown. The reason distinguishes
    // "nothing was carried" from "a reference was simply not emitted".
    return gradeUnknown(
      base,
      carried ? "reference_omitted" : "reference_omitted_on_empty_transaction",
    );
  }
  if (typeof reference !== "object" || Array.isArray(reference)) {
    return holdMalformed(base, "invalid_reference");
  }

  const type = reference.type;
  // Rule 2 — missing or unlisted type grades unknown; never assume tx_hash.
  if (typeof type !== "string" || !CLOSED_TYPES.has(type)) {
    return gradeUnknown(base, "unknown_reference_type");
  }

  // Rule 4 — `none` is a declared absence, valid only beside success: true,
  // an exactly empty transaction, no value and no qualifier.
  if (type === "none") {
    if (!settled) return holdMalformed(base, "none_beside_non_settled");
    if (reference.value !== undefined) return holdMalformed(base, "none_with_value");
    if (
      reference.scheme !== undefined ||
      reference.algorithm !== undefined ||
      reference.issuer !== undefined
    ) {
      return holdMalformed(base, "none_with_qualifier");
    }
    if (!exactEmpty) return holdMalformed(base, "none_beside_nonempty_transaction");
    return {
      ...base,
      referenceGrade: REFERENCE_GRADE.NONE,
      gradeReason: "ok",
      checkable: false,
      actionable: false,
      hold: false,
    };
  }

  // Rule 6 — value is required and non-empty for every type except `none`.
  if (typeof reference.value !== "string" || reference.value.length === 0) {
    return holdMalformed(base, "reference_value_missing");
  }

  if (type === "tx_hash") {
    const canon = txHashCanonicalForm(network);
    if (!canon) return gradeUnknown(base, "canonical_form_undefined");
    // Rule 5 — tx_hash, clearing_digest and psp_reference MUST sit beside a
    // non-empty transaction.
    if (exactEmpty) return holdMalformed(base, "reference_beside_empty_transaction");
    // Rule 5 + 6 — each field checked on its own, then byte-equal. No trimming.
    if (!canon.test(reference.value)) {
      return holdMalformed(base, "noncanonical_reference_value");
    }
    if (!carried || !canon.test(tx)) {
      return holdMalformed(base, "noncanonical_transaction");
    }
    if (reference.value !== tx) {
      return holdMalformed(base, "reference_transaction_disagreement", {
        disagreement: { reference: reference.value, transaction: tx },
      });
    }
    return gradeAccepted(base, canon.rule, canon.fields());
  }

  if (type === "commitment") {
    if (typeof reference.scheme !== "string" || reference.scheme.length === 0) {
      return gradeUnknown(base, "missing_qualifier");
    }
    const pattern = compilePattern(knownSchemes[reference.scheme]);
    if (!pattern) return gradeUnknown(base, "unrecognized_scheme");
    const canonicalRule = `commitment-scheme:${reference.scheme}`;
    const fields = { scheme: reference.scheme };
    if (!pattern.test(reference.value)) {
      return holdMalformed(base, "noncanonical_reference_value", {
        canonicalRule,
        checkableFields: fields,
      });
    }
    // Rule 5 — a commitment MAY sit beside an exactly empty transaction.
    if (exactEmpty) {
      return gradeAccepted(base, canonicalRule, fields);
    }
    // A non-empty transaction is checked against the same canonical form.
    // A blank (" ") transaction is not canonical and is never trimmed to "".
    if (!carried || !pattern.test(tx)) {
      return holdMalformed(base, "noncanonical_transaction", {
        canonicalRule,
        checkableFields: fields,
      });
    }
    if (reference.value !== tx) {
      return holdMalformed(base, "reference_transaction_disagreement", {
        canonicalRule,
        checkableFields: fields,
        disagreement: { reference: reference.value, transaction: tx },
      });
    }
    return gradeAccepted(base, canonicalRule, fields);
  }

  if (type === "clearing_digest") {
    if (
      typeof reference.algorithm !== "string" ||
      reference.algorithm.length === 0
    ) {
      return gradeUnknown(base, "missing_qualifier");
    }
    const pattern = compilePattern(knownAlgorithms[reference.algorithm]);
    if (!pattern) return gradeUnknown(base, "unrecognized_algorithm");
    const canonicalRule = `clearing-digest:${reference.algorithm}`;
    const fields = { algorithm: reference.algorithm };
    if (!pattern.test(reference.value)) {
      return holdMalformed(base, "noncanonical_reference_value", {
        canonicalRule,
        checkableFields: fields,
      });
    }
    if (exactEmpty) {
      return holdMalformed(base, "reference_beside_empty_transaction", {
        canonicalRule,
        checkableFields: fields,
      });
    }
    if (!carried || !pattern.test(tx)) {
      return holdMalformed(base, "noncanonical_transaction", {
        canonicalRule,
        checkableFields: fields,
      });
    }
    if (reference.value !== tx) {
      return holdMalformed(base, "reference_transaction_disagreement", {
        canonicalRule,
        checkableFields: fields,
        disagreement: { reference: reference.value, transaction: tx },
      });
    }
    return gradeAccepted(base, canonicalRule, fields);
  }

  // type === "psp_reference"
  if (typeof reference.issuer !== "string" || reference.issuer.length === 0) {
    return gradeUnknown(base, "missing_qualifier");
  }
  const pattern = compilePattern(knownIssuers[reference.issuer]);
  if (!pattern) return gradeUnknown(base, "unrecognized_issuer");
  const canonicalRule = `psp-reference:${reference.issuer}`;
  const fields = { issuer: reference.issuer };
  if (!pattern.test(reference.value)) {
    return holdMalformed(base, "noncanonical_reference_value", {
      canonicalRule,
      checkableFields: fields,
    });
  }
  if (exactEmpty) {
    return holdMalformed(base, "reference_beside_empty_transaction", {
      canonicalRule,
      checkableFields: fields,
    });
  }
  if (!carried || !pattern.test(tx)) {
    return holdMalformed(base, "noncanonical_transaction", {
      canonicalRule,
      checkableFields: fields,
    });
  }
  if (reference.value !== tx) {
    return holdMalformed(base, "reference_transaction_disagreement", {
      canonicalRule,
      checkableFields: fields,
      disagreement: { reference: reference.value, transaction: tx },
    });
  }
  return gradeAccepted(base, canonicalRule, fields);
}
