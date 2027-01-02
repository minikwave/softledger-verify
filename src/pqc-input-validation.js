/**
 * FIPS 203 / FIPS 204 mandatory input checks — negative vectors and pure
 * judgments (offline).
 *
 * ACVP vectors show that a module answers well-formed inputs correctly. They
 * do not show that it rejects malformed inputs: ePrint 2026/3388 ("Which
 * Required Checks Can ACVP Detect?", Yuxiang Ji) shows that several required
 * checks are masked by other checks and can be skipped without a published
 * vector noticing. This module keeps a negative suite beside the ACVP
 * vectors and returns a reason per failed check so a receipt can record
 * `input_check_failed` next to the ACVP result.
 *
 * Sources (checked 2027-01-02):
 *
 *   FIPS 203 §7.2  encapsulation key check
 *                  - type check: ek length 384k + 32
 *                  - modulus check: every 12-bit coefficient < q (3329)
 *   FIPS 203 §7.3  decapsulation input check
 *                  - ciphertext type check: length 32(du*k + dv)
 *                  - decapsulation key type check: length 768k + 96
 *                  - hash check: H(dk[384k : 768k+32]) == dk[768k+32 : 768k+64]
 *                    (the embedded ek is hashed with SHA3-256)
 *   FIPS 204 §3.6.2 signature length is exact for the parameter set
 *   FIPS 204 Alg. 8 / 19 / 21
 *                  - norm bound: |z_i| < gamma1 - beta (strict)
 *                  - hint weight: cumulative counts never decrease and never
 *                    exceed omega (Algorithm 21 line 4)
 *                  - hint ordering: indices strictly increase within a
 *                    polynomial (Algorithm 21 line 9; the repeated-index case
 *                    of CVE-2026-24850)
 *                  - hint padding: unused hint slots are zero (line 17)
 *
 *   ACVP draft-celi-acvp-ml-kem-01 / draft-celi-acvp-ml-dsa-01 (2026-12-16)
 *   add FIPS203-tr1 / FIPS204-tr1 test revisions with encapsulationKeyCheck,
 *   decapsulationKeyCheck and key formats. §6.2.2 notes that ACVP does not
 *   test incorrect lengths; that is why the length checks are here.
 *
 * Nothing here generates keys, encrypts, signs or verifies a signature. It
 * reads the bytes and says which mandatory input check fails.
 */

import { createHash } from "node:crypto";

export const PQC_INPUT_VALIDATION_SCHEMA =
  "softledger-verify.pqc-input-validation.v1";

export const ML_KEM_PARAMETER_SETS = Object.freeze({
  "ML-KEM-512": Object.freeze({
    k: 2,
    q: 3329,
    ekLength: 800,
    dkLength: 1632,
    ctLength: 768,
  }),
  "ML-KEM-768": Object.freeze({
    k: 3,
    q: 3329,
    ekLength: 1184,
    dkLength: 2400,
    ctLength: 1088,
  }),
  "ML-KEM-1024": Object.freeze({
    k: 4,
    q: 3329,
    ekLength: 1568,
    dkLength: 3168,
    ctLength: 1568,
  }),
});

export const ML_DSA_PARAMETER_SETS = Object.freeze({
  "ML-DSA-44": Object.freeze({
    k: 4,
    l: 4,
    omega: 80,
    gamma1: 131072,
    beta: 78,
    cTildeLength: 32,
    zBitLength: 18,
    zBytesPerPoly: 576,
    zBytes: 2304,
    hintLength: 84,
    signatureLength: 2420,
  }),
  "ML-DSA-65": Object.freeze({
    k: 6,
    l: 5,
    omega: 55,
    gamma1: 524288,
    beta: 196,
    cTildeLength: 48,
    zBitLength: 20,
    zBytesPerPoly: 640,
    zBytes: 3200,
    hintLength: 61,
    signatureLength: 3309,
  }),
  "ML-DSA-87": Object.freeze({
    k: 8,
    l: 7,
    omega: 75,
    gamma1: 524288,
    beta: 120,
    cTildeLength: 64,
    zBitLength: 20,
    zBytesPerPoly: 640,
    zBytes: 4480,
    hintLength: 83,
    signatureLength: 4627,
  }),
});

export const INPUT_CHECK_REASONS = Object.freeze({
  EK_LENGTH: "EK_LENGTH",
  EK_MODULUS_RANGE: "EK_MODULUS_RANGE",
  DK_LENGTH: "DK_LENGTH",
  DK_HASH: "DK_HASH",
  CIPHERTEXT_LENGTH: "CIPHERTEXT_LENGTH",
  SIGNATURE_LENGTH: "SIGNATURE_LENGTH",
  NORM_BOUND: "NORM_BOUND",
  HINT_WEIGHT: "HINT_WEIGHT",
  HINT_ORDERING: "HINT_ORDERING",
  HINT_PADDING: "HINT_PADDING",
  PARAMETER_SET_UNKNOWN: "PARAMETER_SET_UNKNOWN",
  INPUT_INVALID: "INPUT_INVALID",
});

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") {
    const hex = value.startsWith("0x") || value.startsWith("0X") ? value.slice(2) : value;
    if (hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) return null;
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return null;
}

/**
 * ML-KEM encapsulation key check (FIPS 203 §7.2).
 *
 * @param {string} parameterSet "ML-KEM-512" | "ML-KEM-768" | "ML-KEM-1024"
 * @param {string | Uint8Array} ek hex string or bytes
 */
export function validateMlKemEncapsulationKey(parameterSet, ek) {
  const params = ML_KEM_PARAMETER_SETS[parameterSet];
  const base = {
    schema: PQC_INPUT_VALIDATION_SCHEMA,
    parameterSet: parameterSet ?? null,
    check: "encapsulationKeyCheck",
  };
  if (!params) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.PARAMETER_SET_UNKNOWN], checks: {} };
  }
  const bytes = toBytes(ek);
  if (!bytes) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.INPUT_INVALID], checks: {} };
  }
  const reasons = [];
  const lengthOk = bytes.length === params.ekLength;
  const length = { expected: params.ekLength, actual: bytes.length, ok: lengthOk };
  if (!lengthOk) {
    return {
      ...base,
      valid: false,
      reasons: [INPUT_CHECK_REASONS.EK_LENGTH],
      checks: { length, modulus: { evaluated: false, ok: null } },
    };
  }
  // Modulus check: every 12-bit little-endian coefficient must be < q.
  // Equivalent to FIPS 203 formula (7.1): ByteEncode12(ByteDecode12(ek)) === ek[:384k].
  let firstBadIndex = null;
  let firstBadValue = null;
  let checkedCoefficients = 0;
  for (let offset = 0; offset < 384 * params.k; offset += 3) {
    const b0 = bytes[offset];
    const b1 = bytes[offset + 1];
    const b2 = bytes[offset + 2];
    const values = [b0 + (b1 & 0x0f) * 256, (b1 >> 4) + b2 * 16];
    for (let j = 0; j < 2; j += 1) {
      if (values[j] >= params.q) {
        if (firstBadIndex === null) {
          firstBadIndex = checkedCoefficients;
          firstBadValue = values[j];
        }
      }
      checkedCoefficients += 1;
    }
  }
  const modulusOk = firstBadIndex === null;
  if (!modulusOk) reasons.push(INPUT_CHECK_REASONS.EK_MODULUS_RANGE);
  return {
    ...base,
    valid: reasons.length === 0,
    reasons,
    checks: {
      length,
      modulus: {
        evaluated: true,
        ok: modulusOk,
        q: params.q,
        checkedCoefficients,
        firstBadIndex,
        firstBadValue,
      },
    },
  };
}

/**
 * ML-KEM decapsulation key check (FIPS 203 §7.3): type (length) and hash check.
 *
 * @param {string} parameterSet
 * @param {string | Uint8Array} dk
 */
export function validateMlKemDecapsulationKey(parameterSet, dk) {
  const params = ML_KEM_PARAMETER_SETS[parameterSet];
  const base = {
    schema: PQC_INPUT_VALIDATION_SCHEMA,
    parameterSet: parameterSet ?? null,
    check: "decapsulationKeyCheck",
  };
  if (!params) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.PARAMETER_SET_UNKNOWN], checks: {} };
  }
  const bytes = toBytes(dk);
  if (!bytes) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.INPUT_INVALID], checks: {} };
  }
  const lengthOk = bytes.length === params.dkLength;
  const length = { expected: params.dkLength, actual: bytes.length, ok: lengthOk };
  if (!lengthOk) {
    return {
      ...base,
      valid: false,
      reasons: [INPUT_CHECK_REASONS.DK_LENGTH],
      checks: { length, hash: { evaluated: false, ok: null } },
    };
  }
  const ekStart = 384 * params.k;
  const ekEnd = 768 * params.k + 32;
  const embeddedEk = bytes.slice(ekStart, ekEnd);
  const storedHash = bytes.slice(768 * params.k + 32, 768 * params.k + 64);
  const computedHash = createHash("sha3-256").update(embeddedEk).digest();
  let hashOk = computedHash.length === storedHash.length;
  if (hashOk) {
    for (let i = 0; i < storedHash.length; i += 1) {
      if (storedHash[i] !== computedHash[i]) {
        hashOk = false;
        break;
      }
    }
  }
  const reasons = hashOk ? [] : [INPUT_CHECK_REASONS.DK_HASH];
  return {
    ...base,
    valid: reasons.length === 0,
    reasons,
    checks: {
      length,
      hash: {
        evaluated: true,
        ok: hashOk,
        hashAlgorithm: "SHA3-256",
        ekRange: [ekStart, ekEnd],
        storedRange: [768 * params.k + 32, 768 * params.k + 64],
      },
    },
  };
}

/**
 * ML-KEM ciphertext type check (FIPS 203 §7.3).
 *
 * @param {string} parameterSet
 * @param {string | Uint8Array} ciphertext
 */
export function validateMlKemCiphertext(parameterSet, ciphertext) {
  const params = ML_KEM_PARAMETER_SETS[parameterSet];
  const base = {
    schema: PQC_INPUT_VALIDATION_SCHEMA,
    parameterSet: parameterSet ?? null,
    check: "ciphertextLengthCheck",
  };
  if (!params) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.PARAMETER_SET_UNKNOWN], checks: {} };
  }
  const bytes = toBytes(ciphertext);
  if (!bytes) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.INPUT_INVALID], checks: {} };
  }
  const lengthOk = bytes.length === params.ctLength;
  const reasons = lengthOk ? [] : [INPUT_CHECK_REASONS.CIPHERTEXT_LENGTH];
  return {
    ...base,
    valid: lengthOk,
    reasons,
    checks: {
      length: { expected: params.ctLength, actual: bytes.length, ok: lengthOk },
    },
  };
}

/**
 * Combined ML-KEM.Decaps input check (FIPS 203 §7.3): ciphertext length, then
 * decapsulation key length and hash.
 *
 * @param {string} parameterSet
 * @param {{ decapsulationKey: string | Uint8Array, ciphertext: string | Uint8Array }} input
 */
export function validateMlKemDecapsulationInput(parameterSet, input = {}) {
  const ct = validateMlKemCiphertext(parameterSet, input?.ciphertext);
  const dk = validateMlKemDecapsulationKey(parameterSet, input?.decapsulationKey);
  const reasons = [];
  for (const result of [ct, dk]) {
    for (const reason of result.reasons) {
      if (!reasons.includes(reason)) reasons.push(reason);
    }
  }
  return {
    schema: PQC_INPUT_VALIDATION_SCHEMA,
    parameterSet: parameterSet ?? null,
    check: "decapsulationInputCheck",
    valid: reasons.length === 0 && ct.valid && dk.valid,
    reasons,
    checks: { ciphertext: ct.checks, decapsulationKey: dk.checks },
  };
}

/**
 * FIPS 204 Algorithm 21 HintBitUnpack with its three malformed-input checks.
 * Returns null when the hint does not decode (standard behavior: ⊥), and the
 * reason list separately so a receipt can record which condition failed.
 *
 * @param {Uint8Array} y length omega + k
 * @param {number} omega
 * @param {number} k
 */
export function unpackMlDsaHint(y, omega, k) {
  const reasons = [];
  if (!(y instanceof Uint8Array) || y.length !== omega + k) {
    return { decoded: false, reasons: [INPUT_CHECK_REASONS.HINT_WEIGHT], hint: null };
  }
  let index = 0;
  for (let i = 0; i < k; i += 1) {
    const limit = y[omega + i];
    if (limit < index || limit > omega) {
      reasons.push(INPUT_CHECK_REASONS.HINT_WEIGHT);
      return { decoded: false, reasons, hint: null };
    }
    const first = index;
    while (index < limit) {
      if (index > first && y[index - 1] >= y[index]) {
        reasons.push(INPUT_CHECK_REASONS.HINT_ORDERING);
        return { decoded: false, reasons, hint: null };
      }
      index += 1;
    }
  }
  for (let i = index; i < omega; i += 1) {
    if (y[i] !== 0) {
      reasons.push(INPUT_CHECK_REASONS.HINT_PADDING);
      return { decoded: false, reasons, hint: null };
    }
  }
  return { decoded: true, reasons: [], hint: { weight: index, polynomials: k } };
}

/**
 * ML-DSA signature input checks (FIPS 204 §3.6.2, Algorithm 8, 19, 21):
 * exact length, norm bound on z, hint decoding (weight, ordering, padding).
 *
 * @param {string} parameterSet "ML-DSA-44" | "ML-DSA-65" | "ML-DSA-87"
 * @param {string | Uint8Array} signature hex string or bytes
 */
export function validateMlDsaSignature(parameterSet, signature) {
  const params = ML_DSA_PARAMETER_SETS[parameterSet];
  const base = {
    schema: PQC_INPUT_VALIDATION_SCHEMA,
    parameterSet: parameterSet ?? null,
    check: "mlDsaSignatureInputCheck",
  };
  if (!params) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.PARAMETER_SET_UNKNOWN], checks: {} };
  }
  const bytes = toBytes(signature);
  if (!bytes) {
    return { ...base, valid: false, reasons: [INPUT_CHECK_REASONS.INPUT_INVALID], checks: {} };
  }
  const lengthOk = bytes.length === params.signatureLength;
  const length = { expected: params.signatureLength, actual: bytes.length, ok: lengthOk };
  if (!lengthOk) {
    return {
      ...base,
      valid: false,
      reasons: [INPUT_CHECK_REASONS.SIGNATURE_LENGTH],
      checks: {
        length,
        normBound: { evaluated: false, ok: null },
        hint: { evaluated: false, ok: null },
      },
    };
  }

  // z starts after c_tilde (lambda/4 bytes); each coefficient is packed as
  // c bits little-endian, c = bitlen(2*gamma1 - 1), and decodes to
  // w = gamma1 - value (FIPS 204 Algorithm 19 with a = gamma1 - 1, b = gamma1).
  const reasons = [];
  const zStart = params.cTildeLength;
  const zEnd = zStart + params.zBytes;
  const c = params.zBitLength;
  const limit = params.gamma1 - params.beta; // strict: |z| < limit
  let maxAbs = 0;
  let firstBadIndex = null;
  let firstBadValue = null;
  let coefficientIndex = 0;
  for (let poly = 0; poly < params.l; poly += 1) {
    const polyStart = zStart + poly * params.zBytesPerPoly;
    for (let i = 0; i < 256; i += 1) {
      const bitOffset = i * c;
      const byteOffset = polyStart + (bitOffset >> 3);
      const shift = bitOffset & 7;
      // Read up to 3 bytes (c <= 20 bits) little-endian and shift.
      const chunk =
        bytes[byteOffset] |
        (bytes[byteOffset + 1] << 8) |
        (bytes[byteOffset + 2] << 16) |
        (bytes[byteOffset + 3] << 24);
      const value = (chunk >>> shift) & ((1 << c) - 1);
      const w = params.gamma1 - value;
      const abs = Math.abs(w);
      if (abs > maxAbs) maxAbs = abs;
      if (abs >= limit && firstBadIndex === null) {
        firstBadIndex = coefficientIndex;
        firstBadValue = w;
      }
      coefficientIndex += 1;
    }
  }
  const normBoundOk = firstBadIndex === null;
  if (!normBoundOk) reasons.push(INPUT_CHECK_REASONS.NORM_BOUND);

  const hintBytes = bytes.slice(zEnd, zEnd + params.hintLength);
  const hint = unpackMlDsaHint(hintBytes, params.omega, params.k);
  for (const reason of hint.reasons) {
    if (!reasons.includes(reason)) reasons.push(reason);
  }
  // Alignment check: the parsed regions must cover the whole signature.
  const covered = zEnd + params.hintLength === bytes.length;

  return {
    ...base,
    valid: reasons.length === 0 && covered,
    reasons,
    checks: {
      length,
      cTilde: { ok: true, length: params.cTildeLength },
      normBound: {
        evaluated: true,
        ok: normBoundOk,
        limit,
        gamma1: params.gamma1,
        beta: params.beta,
        maxAbs,
        firstBadIndex,
        firstBadValue,
        coefficientCount: coefficientIndex,
      },
      hint: {
        evaluated: true,
        ok: hint.decoded,
        omega: params.omega,
        k: params.k,
        weight: hint.hint ? hint.hint.weight : null,
      },
    },
  };
}
