/**
 * NIST post-quantum transition guard — validation constants and pure checks
 * for the classical → post-quantum migration (offline).
 *
 * Authority: NIST CSRC "Cryptographic Algorithm Transitions" timelines page,
 * last updated 2026-12-30. That page supersedes the transition guidance in
 * SP 800-131A and NIST IR 8547:
 *
 *   now                  elliptic curves under 384 bits (P-224, P-256,
 *                        Ed25519, K-233, K-283, B-233, B-283) are deprecated
 *   after 2027-12-31     those curves are disallowed; verifying signatures and
 *                        recomputing keys for existing protection is legacy use
 *   after 2028-12-31     other quantum-vulnerable algorithms (RSA, P-384 and
 *                        larger curves, Ed448) are deprecated
 *   after 2032-12-31     quantum-vulnerable algorithms are generally disallowed
 *
 * Three version seams this guard pins so a receipt can state them:
 *
 *   1. ML-DSA parameter set. The published W3C VCWG Quantum-Resistant
 *      Cryptosuites v1.0 working draft names ML-DSA-44 only; the editor's
 *      draft adds ML-DSA-65 (as of 2026-12-31). Record the parameter set
 *      (ML_DSA_44 / ML_DSA_65 / ML_DSA_87) and the scope you verified against.
 *   2. JOSE composite signatures. draft-ietf-jose-pq-composite-sigs-07
 *      (2026-11-23) removed ML-DSA-65-Ed25519 and ML-DSA-87-Ed448 and keeps
 *      five algorithms: ML-DSA-44-ES256, ML-DSA-44-Ed25519, ML-DSA-65-ES256,
 *      ML-DSA-65-ES384, ML-DSA-87-ES384. A label from -06 or earlier is not a
 *      -07 algorithm. -07 also signs the raw M' message representative; the
 *      alg name does not change, so a -06 verifier fails only as an invalid
 *      signature.
 *   3. Algorithm visibility. Every hop of a delegation chain must show its
 *      signature algorithm to the verifier; a missing label is not a pass
 *      (evaluateAlgorithmVisibility).
 *
 * Nothing here signs or verifies cryptography. It classifies an algorithm
 * label and a date so the caller can fail closed.
 */

export const PQC_TRANSITION_SCHEMA =
  "softledger-verify.pqc-transition-guard.v1";

export const NIST_TRANSITION_TIMELINE = Object.freeze({
  source:
    "NIST CSRC Cryptographic Algorithm Transitions (timelines), last updated 2026-12-30",
  supersedes: "SP 800-131A transition guidance and NIST IR 8547",
  ecUnder384DeprecatedFrom: "2026-12-30",
  ecUnder384DisallowedAfter: "2027-12-31",
  otherQuantumVulnerableDeprecatedAfter: "2028-12-31",
  quantumVulnerableDisallowedAfter: "2032-12-31",
});

export const TRANSITION_STATUS = Object.freeze({
  ACCEPTABLE: "ACCEPTABLE",
  DEPRECATED: "DEPRECATED",
  DISALLOWED: "DISALLOWED",
  LEGACY_USE_ONLY: "LEGACY_USE_ONLY",
  POST_QUANTUM: "POST_QUANTUM",
  UNKNOWN: "UNKNOWN",
});

export const ALGORITHM_FAMILY = Object.freeze({
  POST_QUANTUM_ML_DSA: "POST_QUANTUM_ML_DSA",
  POST_QUANTUM_OTHER: "POST_QUANTUM_OTHER",
  COMPOSITE: "COMPOSITE",
  EC_UNDER_384: "EC_UNDER_384",
  EC_384_OR_LARGER: "EC_384_OR_LARGER",
  RSA_OR_DH: "RSA_OR_DH",
  UNKNOWN: "UNKNOWN",
});

export const USE = Object.freeze({
  SIGNING: "SIGNING",
  KEY_ESTABLISHMENT: "KEY_ESTABLISHMENT",
  VERIFYING: "VERIFYING",
  UNKNOWN: "UNKNOWN",
});

export const PQC_ALGORITHM_PINS = Object.freeze({
  "ML-DSA-44": Object.freeze({
    parameterSet: "ML_DSA_44",
    fips: "FIPS 204",
    cryptosuiteScope: "PUBLISHED_WD",
  }),
  "ML-DSA-65": Object.freeze({
    parameterSet: "ML_DSA_65",
    fips: "FIPS 204",
    cryptosuiteScope: "EDITORS_DRAFT_ONLY",
  }),
  "ML-DSA-87": Object.freeze({
    parameterSet: "ML_DSA_87",
    fips: "FIPS 204",
    cryptosuiteScope: "NOT_NAMED",
  }),
});

export const VCWG_QUANTUM_RESISTANT_CRYPTOSUITES = Object.freeze({
  deliverable: "W3C VCWG Quantum-Resistant Cryptosuites v1.0",
  asOf: "2026-12-31",
  publishedWorkingDraft: Object.freeze(["ML-DSA-44"]),
  editorsDraftOnly: Object.freeze(["ML-DSA-65"]),
});

export const JOSE_COMPOSITE_SIGS_DRAFT_07 = Object.freeze({
  draft: "draft-ietf-jose-pq-composite-sigs-07",
  dated: "2026-11-23",
  registered: Object.freeze([
    "ML-DSA-44-ES256",
    "ML-DSA-44-Ed25519",
    "ML-DSA-65-ES256",
    "ML-DSA-65-ES384",
    "ML-DSA-87-ES384",
  ]),
  removed: Object.freeze(["ML-DSA-65-Ed25519", "ML-DSA-87-Ed448"]),
  wireFormatNote:
    "draft-07 signs the raw M' message representative; the alg name is unchanged, so a verifier built on -06 or earlier reports an invalid signature rather than an unknown algorithm.",
});

const EC_UNDER_384 = new Set([
  "P-224",
  "P224",
  "P-256",
  "P256",
  "SECP256R1",
  "PRIME256V1",
  "ED25519",
  "K-233",
  "K233",
  "K-283",
  "K283",
  "B-233",
  "B233",
  "B-283",
  "B283",
]);

const EC_384_OR_LARGER = new Set([
  "P-384",
  "P384",
  "SECP384R1",
  "P-521",
  "P521",
  "SECP521R1",
  "ED448",
]);

const ML_DSA_LABELS = new Set(["ML-DSA-44", "ML-DSA-65", "ML-DSA-87"]);
const COMPOSITE_REGISTERED = new Set(JOSE_COMPOSITE_SIGS_DRAFT_07.registered);
const COMPOSITE_REMOVED = new Set(JOSE_COMPOSITE_SIGS_DRAFT_07.removed);

const T = Object.freeze({
  EC_DEPRECATED_FROM: Date.UTC(2026, 11, 30),
  EC_DISALLOWED_FROM: Date.UTC(2028, 0, 1),
  OTHER_DEPRECATED_FROM: Date.UTC(2029, 0, 1),
  OTHER_DISALLOWED_FROM: Date.UTC(2033, 0, 1),
});

function normalize(value) {
  return typeof value === "string" ? value.trim() : "";
}

function upper(value) {
  return normalize(value).toUpperCase();
}

function isoOrNull(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function normalizeUse(use) {
  const value = upper(use);
  if (value === "SIGNING" || value === "SIGNATURE") return USE.SIGNING;
  if (
    value === "KEY_ESTABLISHMENT" ||
    value === "KEY_GENERATION" ||
    value === "NEW_KEY_ESTABLISHMENT"
  ) {
    return USE.KEY_ESTABLISHMENT;
  }
  if (value === "VERIFYING" || value === "VERIFICATION") return USE.VERIFYING;
  return USE.UNKNOWN;
}

/**
 * Classify an algorithm label into a transition family.
 * @param {string} algorithm
 */
export function classifyAlgorithmFamily(algorithm) {
  const label = normalize(algorithm);
  if (!label) return ALGORITHM_FAMILY.UNKNOWN;
  const up = label.toUpperCase();
  if (COMPOSITE_REGISTERED.has(label) || COMPOSITE_REMOVED.has(label)) {
    return ALGORITHM_FAMILY.COMPOSITE;
  }
  if (ML_DSA_LABELS.has(up)) return ALGORITHM_FAMILY.POST_QUANTUM_ML_DSA;
  if (
    up === "ML-KEM-512" ||
    up === "ML-KEM-768" ||
    up === "ML-KEM-1024" ||
    up.startsWith("SLH-DSA")
  ) {
    return ALGORITHM_FAMILY.POST_QUANTUM_OTHER;
  }
  if (EC_UNDER_384.has(up)) return ALGORITHM_FAMILY.EC_UNDER_384;
  if (EC_384_OR_LARGER.has(up)) return ALGORITHM_FAMILY.EC_384_OR_LARGER;
  if (up.startsWith("RSA") || up === "FFDH" || up.startsWith("DH-") || up === "DH") {
    return ALGORITHM_FAMILY.RSA_OR_DH;
  }
  return ALGORITHM_FAMILY.UNKNOWN;
}

/**
 * Status of a classical (quantum-vulnerable) algorithm label at an instant,
 * per the NIST CSRC timelines page of 2026-12-30. A post-quantum label
 * answers POST_QUANTUM; a missing date or label is UNKNOWN.
 *
 * @param {{ algorithm?: string, use?: "SIGNING" | "KEY_ESTABLISHMENT" | "VERIFYING" | string, evaluatedAt?: string }} input
 */
export function classicalTransitionStatus(input = {}) {
  const label = normalize(input?.algorithm);
  const family = classifyAlgorithmFamily(label);
  const use = normalizeUse(input?.use);
  const at = Date.parse(input?.evaluatedAt);
  const base = {
    schema: PQC_TRANSITION_SCHEMA,
    algorithm: label || null,
    family,
    use,
    evaluatedAt: isoOrNull(at),
  };

  if (!label) return { ...base, status: TRANSITION_STATUS.UNKNOWN, reason: "ALGORITHM_MISSING", nextChange: null };
  if (family === ALGORITHM_FAMILY.POST_QUANTUM_ML_DSA) {
    return {
      ...base,
      status: TRANSITION_STATUS.POST_QUANTUM,
      reason: "FIPS_204_ML_DSA",
      pin: PQC_ALGORITHM_PINS[upper(label)] ?? null,
      nextChange: null,
    };
  }
  if (family === ALGORITHM_FAMILY.POST_QUANTUM_OTHER) {
    return { ...base, status: TRANSITION_STATUS.POST_QUANTUM, reason: "POST_QUANTUM_STANDARD", nextChange: null };
  }
  if (family === ALGORITHM_FAMILY.COMPOSITE) {
    return { ...base, status: TRANSITION_STATUS.UNKNOWN, reason: "CLASSIFY_COMPOSITE_ALGORITHM", nextChange: null };
  }
  if (family === ALGORITHM_FAMILY.UNKNOWN) {
    return { ...base, status: TRANSITION_STATUS.UNKNOWN, reason: "ALGORITHM_UNKNOWN", nextChange: null };
  }
  if (!Number.isFinite(at)) {
    return { ...base, status: TRANSITION_STATUS.UNKNOWN, reason: "EVALUATED_AT_INVALID", nextChange: null };
  }

  if (family === ALGORITHM_FAMILY.EC_UNDER_384) {
    if (at < T.EC_DEPRECATED_FROM) {
      return {
        ...base,
        status: TRANSITION_STATUS.ACCEPTABLE,
        reason: "BEFORE_EC_UNDER_384_DEPRECATION",
        nextChange: { after: NIST_TRANSITION_TIMELINE.ecUnder384DeprecatedFrom, status: TRANSITION_STATUS.DEPRECATED },
      };
    }
    if (at < T.EC_DISALLOWED_FROM) {
      return {
        ...base,
        status: TRANSITION_STATUS.DEPRECATED,
        reason: "EC_UNDER_384_DEPRECATED",
        nextChange: {
          after: NIST_TRANSITION_TIMELINE.ecUnder384DisallowedAfter,
          status: use === USE.VERIFYING ? TRANSITION_STATUS.LEGACY_USE_ONLY : TRANSITION_STATUS.DISALLOWED,
        },
      };
    }
    if (use === USE.VERIFYING) {
      return {
        ...base,
        status: TRANSITION_STATUS.LEGACY_USE_ONLY,
        reason: "LEGACY_VERIFICATION_ONLY_AFTER_2027_12_31",
        nextChange: null,
      };
    }
    return {
      ...base,
      status: TRANSITION_STATUS.DISALLOWED,
      reason: use === USE.UNKNOWN ? "USE_UNKNOWN_FAIL_CLOSED" : "EC_UNDER_384_DISALLOWED_AFTER_2027_12_31",
      nextChange: null,
    };
  }

  // EC_384_OR_LARGER and RSA_OR_DH share the 2028 / 2032 dates.
  if (at < T.OTHER_DEPRECATED_FROM) {
    return {
      ...base,
      status: TRANSITION_STATUS.ACCEPTABLE,
      reason: "BEFORE_QUANTUM_VULNERABLE_DEPRECATION",
      nextChange: {
        after: NIST_TRANSITION_TIMELINE.otherQuantumVulnerableDeprecatedAfter,
        status: TRANSITION_STATUS.DEPRECATED,
      },
    };
  }
  if (at < T.OTHER_DISALLOWED_FROM) {
    return {
      ...base,
      status: TRANSITION_STATUS.DEPRECATED,
      reason: "QUANTUM_VULNERABLE_DEPRECATED",
      nextChange: {
        after: NIST_TRANSITION_TIMELINE.quantumVulnerableDisallowedAfter,
        status: use === USE.VERIFYING ? TRANSITION_STATUS.LEGACY_USE_ONLY : TRANSITION_STATUS.DISALLOWED,
      },
    };
  }
  if (use === USE.VERIFYING) {
    return {
      ...base,
      status: TRANSITION_STATUS.LEGACY_USE_ONLY,
      reason: "LEGACY_VERIFICATION_ONLY_AFTER_2032_12_31",
      nextChange: null,
    };
  }
  return {
    ...base,
    status: TRANSITION_STATUS.DISALLOWED,
    reason: use === USE.UNKNOWN ? "USE_UNKNOWN_FAIL_CLOSED" : "QUANTUM_VULNERABLE_DISALLOWED_AFTER_2032_12_31",
    nextChange: null,
  };
}

/**
 * Where an ML-DSA parameter set appears in the W3C VCWG Quantum-Resistant
 * Cryptosuites v1.0 deliverable as of 2026-12-31.
 *
 * @param {string} algorithm
 * @returns {"PUBLISHED_WD" | "EDITORS_DRAFT_ONLY" | "NOT_NAMED" | "NOT_ML_DSA"}
 */
export function cryptosuiteParameterScope(algorithm) {
  const up = upper(algorithm);
  if (up === "ML-DSA-44") return "PUBLISHED_WD";
  if (up === "ML-DSA-65") return "EDITORS_DRAFT_ONLY";
  if (up === "ML-DSA-87") return "NOT_NAMED";
  return "NOT_ML_DSA";
}

/**
 * Classify a JOSE composite signature algorithm name against
 * draft-ietf-jose-pq-composite-sigs-07.
 *
 * @param {string} algorithm
 * @returns {{ status: "REGISTERED" | "REMOVED_IN_DRAFT_07" | "UNKNOWN" | "NOT_COMPOSITE", algorithm: string | null, draft: string }}
 */
export function classifyCompositeAlgorithm(algorithm) {
  const label = normalize(algorithm);
  const draft = JOSE_COMPOSITE_SIGS_DRAFT_07.draft;
  if (!label) return { status: "UNKNOWN", algorithm: null, draft };
  if (COMPOSITE_REGISTERED.has(label)) return { status: "REGISTERED", algorithm: label, draft };
  if (COMPOSITE_REMOVED.has(label)) return { status: "REMOVED_IN_DRAFT_07", algorithm: label, draft };
  if (label.toUpperCase().includes("ML-DSA")) return { status: "UNKNOWN", algorithm: label, draft };
  return { status: "NOT_COMPOSITE", algorithm: label, draft };
}

/**
 * Algorithm visibility across a delegation chain. Every hop must name the
 * signature algorithm it was signed with; a hop without a label is missing.
 * An empty chain has nothing to show and is not visible.
 *
 * @param {Array<string | { algorithm?: string }>} hops
 */
export function evaluateAlgorithmVisibility(hops) {
  const list = Array.isArray(hops) ? hops : [];
  const algorithms = list.map((hop) => {
    if (typeof hop === "string") return hop.trim().length > 0 ? hop.trim() : null;
    if (hop && typeof hop === "object" && typeof hop.algorithm === "string" && hop.algorithm.trim().length > 0) {
      return hop.algorithm.trim();
    }
    return null;
  });
  const missingHops = [];
  algorithms.forEach((algorithm, index) => {
    if (algorithm === null) missingHops.push(index);
  });
  return {
    visible: list.length > 0 && missingHops.length === 0,
    hopCount: list.length,
    algorithms,
    missingHops,
  };
}
