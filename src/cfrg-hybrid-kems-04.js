/**
 * CFRG concrete hybrid KEMs — revision pin and descriptor cross-check (offline).
 *
 * Authority: draft-irtf-cfrg-concrete-hybrid-kems-04
 * ("Concrete Hybrid PQ/T Key Encapsulation Mechanisms", Connolly & Barnes,
 * 2026-07-06, expires 2027-01-07), sections 3–4 and Appendix B, together
 * with the CG framework definitions in draft-irtf-cfrg-hybrid-kems-12
 * (sections 5.1.3 and 5.5).
 *
 *   MLKEM768-P256    ML-KEM-768 + P-256   label "MLKEM768-P256"
 *   MLKEM768-X25519  ML-KEM-768 + X25519  label "\\.//^\\" (hex 5c2e2f2f5e5c)
 *   MLKEM1024-P384   ML-KEM-1024 + P-384  label "MLKEM1024-P384"
 *
 * Every instance uses the CG framework and therefore the C2PRI combiner:
 *
 *   ss_H = KDF(concat(ss_PQ, ss_T, ct_T, ek_T, label))
 *   KDF = SHA3-256, PRG = SHAKE256, label is a byte string (utf8 of the name)
 *
 * The PQ ciphertext (ct_PQ) and the PQ encapsulation key (ek_PQ) are NOT
 * combiner inputs in this framework. Public values are concatenated in
 * (PQ, T) order: ek = ek_PQ || ek_T and ct = ct_PQ || ct_T. The hybrid
 * decapsulation key is the seed itself (Ndk = Nseed = 32). For the NIST
 * curves the T element is an uncompressed SEC1 point (0x04 || X || Y, 65 B
 * for P-256, 97 B for P-384); for X25519 it is 32 opaque bytes.
 *
 * Nothing here computes keys, hashes or points. It compares a claimed label,
 * combiner input order and key encoding against the pinned text so a
 * receipt can say which revision and which encoding it was checked against.
 *
 * Revision check (2027-01-02): datatracker document record rev=04
 * (time 2026-07-24, expires 2027-01-07T22:17:06Z); draft-...-05.txt returned
 * HTTP 404 on www.ietf.org. Re-check before the 2027-01-07 expiry.
 */

export const CFRG_HYBRID_KEMS_04_SCHEMA =
  "softledger-verify.cfrg-hybrid-kems-04.v1";

export const DRAFT_REVISION_PIN = Object.freeze({
  document: "draft-irtf-cfrg-concrete-hybrid-kems-04",
  shortName: "draft-irtf-cfrg-concrete-hybrid-kems",
  revision: "04",
  dated: "2026-07-06",
  expires: "2027-01-07",
  sourceUrl:
    "https://www.ietf.org/archive/id/draft-irtf-cfrg-concrete-hybrid-kems-04.txt",
  datatrackerUrl:
    "https://datatracker.ietf.org/doc/draft-irtf-cfrg-concrete-hybrid-kems/",
  framework: "draft-irtf-cfrg-hybrid-kems-12",
  combiner: "C2PRICombiner",
});

export const REVISION_PIN_STATUS = Object.freeze({
  PINNED: "PINNED",
  EXPIRED: "EXPIRED",
  REVISION_SUPERSEDED: "REVISION_SUPERSEDED",
  PIN_MISMATCH: "PIN_MISMATCH",
  NOT_EVALUABLE: "NOT_EVALUABLE",
});

export const LABEL_STATUS = Object.freeze({
  LABEL_MATCH: "LABEL_MATCH",
  LABEL_MISMATCH: "LABEL_MISMATCH",
  UNKNOWN_INSTANCE: "UNKNOWN_INSTANCE",
});

export const INPUT_ORDER_STATUS = Object.freeze({
  ORDER_MATCH: "ORDER_MATCH",
  ORDER_MISMATCH: "ORDER_MISMATCH",
  UNKNOWN_INSTANCE: "UNKNOWN_INSTANCE",
});

export const KEY_ENCODING_STATUS = Object.freeze({
  ENCODING_MATCH: "ENCODING_MATCH",
  ENCODING_MISMATCH: "ENCODING_MISMATCH",
  UNKNOWN_INSTANCE: "UNKNOWN_INSTANCE",
});

export const VECTOR_STATUS = Object.freeze({
  VECTOR_MATCH: "VECTOR_MATCH",
  VECTOR_MISMATCH: "VECTOR_MISMATCH",
  VECTOR_SET_MATCH: "VECTOR_SET_MATCH",
  VECTOR_SET_MISMATCH: "VECTOR_SET_MISMATCH",
});

/**
 * C2PRI combiner input order (draft-irtf-cfrg-hybrid-kems-12 §5.1.3):
 * the CG framework's C2PRICombiner(ss_PQ, ss_T, ct_T, ek_T, label) hashes
 * concat(ss_PQ, ss_T, ct_T, ek_T, label). ct_PQ and ek_PQ are not inputs.
 */
export const C2PRI_COMBINER_INPUT_ORDER = Object.freeze([
  "ss_PQ",
  "ss_T",
  "ct_T",
  "ek_T",
  "label",
]);

function freezeInstance(def) {
  return Object.freeze({
    ...def,
    components: Object.freeze(def.components),
    combinerInputOrder: C2PRI_COMBINER_INPUT_ORDER,
    combinerInputBytes: Object.freeze(def.combinerInputBytes),
  });
}

export const HYBRID_KEM_INSTANCES = Object.freeze({
  "MLKEM768-P256": freezeInstance({
    label: "MLKEM768-P256",
    labelHex: "4d4c4b454d3736382d50323536",
    framework: "CG",
    combiner: "C2PRICombiner",
    kdf: "SHA3-256",
    prg: "SHAKE256",
    kemPq: "ML-KEM-768",
    groupT: "P-256",
    groupEncoding: "SEC1_UNCOMPRESSED",
    groupPointPrefix: "04",
    nSeed: 32,
    nEk: 1249,
    nDk: 32,
    nCt: 1153,
    nSs: 32,
    components: {
      pqSeed: 64,
      pqEk: 1184,
      pqDk: 64,
      pqCt: 1088,
      pqSs: 32,
      tSeed: 128,
      tScalar: 32,
      tElem: 65,
      tSs: 32,
      pqRandomness: 32,
      tRandomness: 128,
    },
    combinerInputBytes: { ss_PQ: 32, ss_T: 32, ct_T: 65, ek_T: 65, label: 13 },
    combinerInputLength: 207,
  }),
  "MLKEM768-X25519": freezeInstance({
    label: "\\.//^\\",
    labelHex: "5c2e2f2f5e5c",
    framework: "CG",
    combiner: "C2PRICombiner",
    kdf: "SHA3-256",
    prg: "SHAKE256",
    kemPq: "ML-KEM-768",
    groupT: "Curve25519",
    groupEncoding: "X25519_32_BYTES",
    groupPointPrefix: null,
    nSeed: 32,
    nEk: 1216,
    nDk: 32,
    nCt: 1120,
    nSs: 32,
    components: {
      pqSeed: 64,
      pqEk: 1184,
      pqDk: 64,
      pqCt: 1088,
      pqSs: 32,
      tSeed: 32,
      tScalar: 32,
      tElem: 32,
      tSs: 32,
      pqRandomness: 32,
      tRandomness: 32,
    },
    combinerInputBytes: { ss_PQ: 32, ss_T: 32, ct_T: 32, ek_T: 32, label: 6 },
    combinerInputLength: 134,
  }),
  "MLKEM1024-P384": freezeInstance({
    label: "MLKEM1024-P384",
    labelHex: "4d4c4b454d313032342d50333834",
    framework: "CG",
    combiner: "C2PRICombiner",
    kdf: "SHA3-256",
    prg: "SHAKE256",
    kemPq: "ML-KEM-1024",
    groupT: "P-384",
    groupEncoding: "SEC1_UNCOMPRESSED",
    groupPointPrefix: "04",
    nSeed: 32,
    nEk: 1665,
    nDk: 32,
    nCt: 1665,
    nSs: 32,
    components: {
      pqSeed: 64,
      pqEk: 1568,
      pqDk: 64,
      pqCt: 1568,
      pqSs: 32,
      tSeed: 48,
      tScalar: 48,
      tElem: 97,
      tSs: 48,
      pqRandomness: 32,
      tRandomness: 48,
    },
    combinerInputBytes: { ss_PQ: 32, ss_T: 48, ct_T: 97, ek_T: 97, label: 14 },
    combinerInputLength: 288,
  }),
});

const HEX_ONLY = /^[0-9a-fA-F]*$/;

function byteLengthOfHex(value) {
  if (typeof value !== "string") return null;
  if (value.length % 2 !== 0 || !HEX_ONLY.test(value)) return null;
  return value.length / 2;
}

function utf8Hex(text) {
  let out = "";
  for (const byte of new TextEncoder().encode(text)) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function parseIsoDate(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const date = new Date(utc);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { ordinal: Math.floor(utc / 86_400_000) };
}

function normalizeRevision(value) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return String(value).padStart(2, "0");
  }
  if (typeof value === "string") {
    const match = /^(?:.*-)?(\d{2})$/.exec(value.trim());
    if (match) return match[1];
  }
  return null;
}

function unique(values) {
  return [...new Set(values)];
}

/**
 * Pinned instance metadata, or null for an unknown name.
 * @param {string} name
 */
export function getHybridKemInstance(name) {
  if (typeof name !== "string") return null;
  return Object.prototype.hasOwnProperty.call(HYBRID_KEM_INSTANCES, name)
    ? HYBRID_KEM_INSTANCES[name]
    : null;
}

/**
 * Check the revision pin against the pinned text identity and, when given,
 * an evaluation date and the latest revision seen on datatracker.
 *
 * Expiry is fail-closed at day granularity: an evaluatedAt on or after the
 * draft's expiry date (2027-01-07) reports EXPIRED.
 *
 * Precedence: PIN_MISMATCH > REVISION_SUPERSEDED > EXPIRED > NOT_EVALUABLE > PINNED.
 *
 * @param {Record<string, any>} [pin]
 * @param {{ evaluatedAt?: string, latestRevision?: string | number }} [options]
 */
export function verifyRevisionPin(pin = DRAFT_REVISION_PIN, options = {}) {
  const expected = DRAFT_REVISION_PIN;
  const opts = options && typeof options === "object" ? options : {};
  if (!pin || typeof pin !== "object") {
    return {
      status: REVISION_PIN_STATUS.PIN_MISMATCH,
      valid: false,
      document: null,
      revision: null,
      expires: expected.expires,
      evaluatedAt: opts.evaluatedAt ?? null,
      latestRevision: null,
      reasons: ["pin_missing"],
    };
  }

  const pinFields = [
    "document",
    "shortName",
    "revision",
    "dated",
    "expires",
    "sourceUrl",
    "datatrackerUrl",
    "framework",
    "combiner",
  ];
  const mismatch = pinFields
    .filter((key) => pin[key] !== expected[key])
    .map((key) => `pin_${key}_mismatch`);
  if (mismatch.length > 0) {
    return {
      status: REVISION_PIN_STATUS.PIN_MISMATCH,
      valid: false,
      document: pin.document ?? null,
      revision: pin.revision ?? null,
      expires: pin.expires ?? null,
      evaluatedAt: opts.evaluatedAt ?? null,
      latestRevision: null,
      reasons: mismatch,
    };
  }

  const reasons = [];
  let superseded = false;
  let latest = null;
  if (opts.latestRevision !== undefined && opts.latestRevision !== null) {
    latest = normalizeRevision(opts.latestRevision);
    if (latest === null) {
      reasons.push("latest_revision_unrecognized");
    } else if (latest !== expected.revision) {
      superseded = true;
      reasons.push("latest_revision_supersedes_pin");
    }
  }

  let expired = false;
  let evaluatedAtValid = true;
  if (opts.evaluatedAt !== undefined && opts.evaluatedAt !== null) {
    const evaluated = parseIsoDate(opts.evaluatedAt);
    const expires = parseIsoDate(expected.expires);
    if (evaluated === null) {
      evaluatedAtValid = false;
      reasons.push("evaluated_at_invalid");
    } else if (expires !== null && evaluated.ordinal >= expires.ordinal) {
      expired = true;
      reasons.push("evaluated_on_or_after_expiry");
    }
  }

  let status = REVISION_PIN_STATUS.PINNED;
  if (superseded) status = REVISION_PIN_STATUS.REVISION_SUPERSEDED;
  else if (expired) status = REVISION_PIN_STATUS.EXPIRED;
  else if (!evaluatedAtValid || reasons.length > 0) {
    status = REVISION_PIN_STATUS.NOT_EVALUABLE;
  }

  return {
    status,
    valid: status === REVISION_PIN_STATUS.PINNED,
    document: expected.document,
    revision: expected.revision,
    expires: expected.expires,
    evaluatedAt: opts.evaluatedAt ?? null,
    latestRevision: latest,
    reasons,
  };
}

/**
 * Cross-check a claimed combiner label (text and/or hex) for an instance.
 * @param {{ instance?: string, label?: string, labelHex?: string }} [input]
 */
export function checkCombinerLabel(input = {}) {
  const inst = getHybridKemInstance(input?.instance);
  if (!inst) {
    return {
      status: LABEL_STATUS.UNKNOWN_INSTANCE,
      valid: false,
      instance: input?.instance ?? null,
      expectedLabel: null,
      expectedLabelHex: null,
      reasons: ["unknown_instance"],
    };
  }

  const reasons = [];
  const hasLabel = input.label !== undefined && input.label !== null;
  const hasHex = input.labelHex !== undefined && input.labelHex !== null;
  if (!hasLabel && !hasHex) reasons.push("label_missing");

  if (hasLabel && input.label !== inst.label) {
    reasons.push("label_text_mismatch");
  }
  if (hasHex) {
    if (byteLengthOfHex(input.labelHex) === null) {
      reasons.push("label_hex_invalid");
    } else if (input.labelHex.toLowerCase() !== inst.labelHex) {
      reasons.push("label_hex_mismatch");
    }
    if (hasLabel && typeof input.label === "string") {
      const hexFromLabel = utf8Hex(input.label);
      if (
        byteLengthOfHex(input.labelHex) !== null &&
        hexFromLabel !== input.labelHex.toLowerCase()
      ) {
        reasons.push("label_and_hex_disagree");
      }
    }
  }

  const valid = reasons.length === 0;
  return {
    status: valid ? LABEL_STATUS.LABEL_MATCH : LABEL_STATUS.LABEL_MISMATCH,
    valid,
    instance: input.instance,
    expectedLabel: inst.label,
    expectedLabelHex: inst.labelHex,
    reasons: unique(reasons),
  };
}

/**
 * Cross-check a claimed combiner and input order. The three draft-04
 * instances use the CG framework's C2PRICombiner:
 * concat(ss_PQ, ss_T, ct_T, ek_T, label). ct_PQ and ek_PQ are not inputs.
 *
 * @param {{
 *   instance?: string,
 *   combiner?: string,
 *   order?: string[],
 *   totalBytes?: number
 * }} [input]
 */
export function checkCombinerInputOrder(input = {}) {
  const inst = getHybridKemInstance(input?.instance);
  if (!inst) {
    return {
      status: INPUT_ORDER_STATUS.UNKNOWN_INSTANCE,
      valid: false,
      instance: input?.instance ?? null,
      expectedCombiner: null,
      expectedOrder: null,
      observedOrder: null,
      reasons: ["unknown_instance"],
    };
  }

  const reasons = [];
  const expectedOrder = inst.combinerInputOrder;

  if (
    input.combiner !== undefined &&
    input.combiner !== null &&
    input.combiner !== inst.combiner
  ) {
    reasons.push(
      input.combiner === "UniversalCombiner"
        ? "universal_combiner_not_used_by_instance"
        : "combiner_mismatch",
    );
  }

  if (!Array.isArray(input.order)) {
    reasons.push("order_missing");
  } else {
    const order = input.order;
    if (order.includes("ct_PQ") || order.includes("ek_PQ")) {
      reasons.push("pq_public_values_in_combiner");
    }
    const pq = order.indexOf("ss_PQ");
    const t = order.indexOf("ss_T");
    if (pq !== -1 && t !== -1 && pq > t) reasons.push("pq_t_swapped");
    const labelIndex = order.indexOf("label");
    if (labelIndex !== -1 && labelIndex !== order.length - 1) {
      reasons.push("label_not_last");
    }
    if (
      order.length !== expectedOrder.length ||
      order.some((value, index) => value !== expectedOrder[index])
    ) {
      reasons.push("order_differs");
    }
  }

  if (
    input.totalBytes !== undefined &&
    input.totalBytes !== null &&
    input.totalBytes !== inst.combinerInputLength
  ) {
    reasons.push("input_length_mismatch");
  }

  const valid = reasons.length === 0;
  return {
    status: valid
      ? INPUT_ORDER_STATUS.ORDER_MATCH
      : INPUT_ORDER_STATUS.ORDER_MISMATCH,
    valid,
    instance: input.instance,
    expectedCombiner: inst.combiner,
    expectedOrder: [...expectedOrder],
    expectedTotalBytes: inst.combinerInputLength,
    observedOrder: Array.isArray(input.order) ? [...input.order] : null,
    reasons: unique(reasons),
  };
}

function checkTraditionalEncoding(inst, tHex, slot, reasons) {
  if (inst.groupEncoding === "SEC1_UNCOMPRESSED") {
    if (!tHex.toLowerCase().startsWith(inst.groupPointPrefix)) {
      reasons.push(`${slot}_t_not_uncompressed_sec1`);
    }
  } else if (inst.groupEncoding === "X25519_32_BYTES") {
    if (/^0+$/.test(tHex)) reasons.push(`${slot}_t_all_zero`);
  }
}

/**
 * Cross-check key encoding against the draft:
 *   encapsulation_key = ek_PQ || ek_T (PQ, T order), length Nek
 *   ciphertext (optional) = ct_PQ || ct_T (PQ, T order), length Nct
 *   decapsulation_key = seed (seed format), length Ndk = Nseed = 32
 *   T element: uncompressed SEC1 point starting 0x04 for P-256/P-384,
 *              32 opaque bytes for X25519 (all-zero rejected)
 * A declared part order other than PQ_T is rejected.
 *
 * @param {{
 *   instance?: string,
 *   encapsulationKeyHex?: string,
 *   decapsulationKeyHex?: string,
 *   seedHex?: string,
 *   ciphertextHex?: string,
 *   partOrder?: string
 * }} [input]
 */
export function checkKeyEncoding(input = {}) {
  const inst = getHybridKemInstance(input?.instance);
  if (!inst) {
    return {
      status: KEY_ENCODING_STATUS.UNKNOWN_INSTANCE,
      valid: false,
      instance: input?.instance ?? null,
      parts: null,
      reasons: ["unknown_instance"],
    };
  }

  const reasons = [];
  const c = inst.components;

  if (
    input.partOrder !== undefined &&
    input.partOrder !== null &&
    input.partOrder !== "PQ_T"
  ) {
    reasons.push("part_order_not_pq_t");
  }

  let ekBytes = null;
  let ekTBytes = null;
  const ekLen = byteLengthOfHex(input.encapsulationKeyHex);
  if (input.encapsulationKeyHex === undefined || input.encapsulationKeyHex === null) {
    reasons.push("encapsulation_key_missing");
  } else if (ekLen === null) {
    reasons.push("encapsulation_key_invalid_hex");
  } else if (ekLen !== inst.nEk) {
    reasons.push("encapsulation_key_length_mismatch");
  } else {
    ekBytes = ekLen;
    ekTBytes = c.tElem;
    const ekTHex = input.encapsulationKeyHex.slice((inst.nEk - c.tElem) * 2);
    checkTraditionalEncoding(inst, ekTHex, "ek", reasons);
  }

  const dkLen = byteLengthOfHex(input.decapsulationKeyHex);
  if (input.decapsulationKeyHex !== undefined && input.decapsulationKeyHex !== null) {
    if (dkLen === null) reasons.push("decapsulation_key_invalid_hex");
    else if (dkLen !== inst.nDk) reasons.push("decapsulation_key_length_mismatch");
  }

  const seedLen = byteLengthOfHex(input.seedHex);
  if (input.seedHex !== undefined && input.seedHex !== null) {
    if (seedLen === null) reasons.push("seed_invalid_hex");
    else if (seedLen !== inst.nSeed) reasons.push("seed_length_mismatch");
  }

  if (
    dkLen !== null &&
    seedLen !== null &&
    dkLen === inst.nDk &&
    seedLen === inst.nSeed &&
    input.decapsulationKeyHex.toLowerCase() !== input.seedHex.toLowerCase()
  ) {
    reasons.push("decapsulation_key_not_seed");
  }

  let ctTBytes = null;
  if (input.ciphertextHex !== undefined && input.ciphertextHex !== null) {
    const ctLen = byteLengthOfHex(input.ciphertextHex);
    if (ctLen === null) reasons.push("ciphertext_invalid_hex");
    else if (ctLen !== inst.nCt) reasons.push("ciphertext_length_mismatch");
    else {
      ctTBytes = c.tElem;
      const ctTHex = input.ciphertextHex.slice((inst.nCt - c.tElem) * 2);
      checkTraditionalEncoding(inst, ctTHex, "ct", reasons);
    }
  }

  const valid = reasons.length === 0;
  return {
    status: valid
      ? KEY_ENCODING_STATUS.ENCODING_MATCH
      : KEY_ENCODING_STATUS.ENCODING_MISMATCH,
    valid,
    instance: inst.label,
    parts: {
      encapsulationKeyBytes: ekBytes,
      ekPqBytes: ekBytes === null ? null : c.pqEk,
      ekTBytes,
      ciphertextBytes: ctTBytes === null ? null : inst.nCt,
      ctPqBytes: ctTBytes === null ? null : c.pqCt,
      ctTBytes,
      tEncoding: inst.groupEncoding,
    },
    reasons: unique(reasons),
  };
}

/**
 * Verify one Appendix B vector row (seed, decapsulation_key,
 * encapsulation_key) against an instance. When a descriptor is given, its
 * claimed label / combiner order / totalBytes are checked on the same row.
 *
 * @param {{ id?: string, instance?: string, seed?: string,
 *           decapsulation_key?: string, encapsulation_key?: string }} row
 * @param {{ label?: string, labelHex?: string, combiner?: string,
 *           order?: string[], totalBytes?: number, partOrder?: string,
 *           ciphertextHex?: string } | null} [descriptor]
 */
export function verifyVectorRow(row, descriptor = null) {
  if (!row || typeof row !== "object") {
    return {
      status: VECTOR_STATUS.VECTOR_MISMATCH,
      valid: false,
      id: null,
      instance: null,
      checks: {},
      reasons: ["row_missing"],
    };
  }
  const inst = getHybridKemInstance(row.instance);
  if (!inst) {
    return {
      status: VECTOR_STATUS.VECTOR_MISMATCH,
      valid: false,
      id: row.id ?? null,
      instance: row.instance ?? null,
      checks: {},
      reasons: ["unknown_instance"],
    };
  }

  const keyEncoding = checkKeyEncoding({
    instance: row.instance,
    encapsulationKeyHex: row.encapsulation_key,
    decapsulationKeyHex: row.decapsulation_key,
    seedHex: row.seed,
    partOrder: descriptor?.partOrder,
    ciphertextHex: descriptor?.ciphertextHex,
  });
  const checks = { keyEncoding };
  const reasons = [...keyEncoding.reasons];

  if (descriptor && typeof descriptor === "object") {
    if (descriptor.label !== undefined || descriptor.labelHex !== undefined) {
      const labelInput = { instance: row.instance };
      if (descriptor.label !== undefined) labelInput.label = descriptor.label;
      if (descriptor.labelHex !== undefined) labelInput.labelHex = descriptor.labelHex;
      checks.label = checkCombinerLabel(labelInput);
      reasons.push(...checks.label.reasons);
    }
    if (
      descriptor.order !== undefined ||
      descriptor.combiner !== undefined ||
      descriptor.totalBytes !== undefined
    ) {
      checks.inputOrder = checkCombinerInputOrder({
        instance: row.instance,
        order: descriptor.order ?? [...inst.combinerInputOrder],
        combiner: descriptor.combiner,
        totalBytes: descriptor.totalBytes,
      });
      reasons.push(...checks.inputOrder.reasons);
    }
  }

  const valid = reasons.length === 0;
  return {
    status: valid ? VECTOR_STATUS.VECTOR_MATCH : VECTOR_STATUS.VECTOR_MISMATCH,
    valid,
    id: row.id ?? null,
    instance: row.instance,
    checks,
    reasons: unique(reasons),
  };
}

/**
 * Verify a set of vector rows. Every row must pass for VECTOR_SET_MATCH.
 * @param {Array<Record<string, any>>} rows
 */
export function verifyVectorSet(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const results = list.map((row) => verifyVectorRow(row));
  const failures = results.filter((result) => !result.valid);
  const valid = list.length > 0 && failures.length === 0;
  return {
    status: valid
      ? VECTOR_STATUS.VECTOR_SET_MATCH
      : VECTOR_STATUS.VECTOR_SET_MISMATCH,
    valid,
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    failures: failures.map((failure) => ({
      id: failure.id,
      instance: failure.instance,
      reasons: failure.reasons,
    })),
    results,
  };
}
