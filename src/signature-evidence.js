/**
 * Signature evidence — grade a 65-byte secp256k1 ECDSA signature as evidence
 * (Verifiable Abstention receipt draft v3.1.0-draft: low-s rule, signer recovery, fixed error names).
 *
 * A signature is evidence about a digest and a signer address. "65 bytes,
 * looks fine" is a length check, not verification: Verifiable Abstention receipt draft v3.1.0 added the
 * rule after a checker accepted four negative inputs (V42 wrong signer, V43
 * high-s receipt, V44 wrong signer attestation, V45 high-s attestation). A
 * high-s form of a valid signature recovers to the same address (EIP-2), so
 * low-s is a rule of its own:
 *
 *   - the signature must be exactly 65 bytes (r || s || v)
 *   - r and s must be in [1, n - 1] (zero and out-of-range are rejected)
 *   - s must be low-s: s <= n / 2
 *   - v must be 0, 1, 27 or 28 (27/28 are the same values minus 27)
 *   - recovery must yield a curve point: Q = r^-1 (s R - z G)
 *   - address = keccak256(X || Y)[12..32) must equal the expected signer
 *     (case-insensitive, 20-byte hex)
 *
 * Status (precedence in this order):
 *
 *   UNKNOWN   input is not sufficient to evaluate: digest or expected signer
 *             missing or malformed, signature absent, role not receipt /
 *             attestation. Absence of evidence proves neither the claim nor
 *             its negation.
 *   INVALID   a supplied signature is proven not to be a valid low-s
 *             signature by the expected signer: SIGNATURE_LENGTH,
 *             SIGNATURE_ZERO_RS, SIGNATURE_HIGH_S, SIGNATURE_V_RANGE,
 *             SIGNATURE_RECOVERY_FAILED, SIGNATURE_SIGNER_MISMATCH.
 *   VALID     all rules hold and recovery yields the expected signer.
 *
 * Vocabulary (Verifiable Abstention receipt draft v3.1.0): a receipt signature failure is the consumer
 * rejection reason `InvalidSignature`; an attestation signature failure is
 * `ATTESTATION_SIGNATURE_INVALID` (attestationCheck.reason). The grade result
 * carries that label in `ercLabel` for INVALID results and `null` otherwise.
 * A not-yet-valid attestation window (`ATTESTATION_NOT_YET_VALID`) is a
 * freshness boundary in wimse-receiver-verdict (`NOT_YET_VALID`).
 *
 * Offline, pure and dependency-free: keccak-256 and secp256k1 recovery are
 * implemented in this file (node:crypto has no keccak-256; createHash("sha3-256")
 * pads differently and is not the same hash). Determinism: the function reads
 * only its argument. Only VALID is true.
 */

export const SIGNATURE_EVIDENCE_SCHEMA = "softledger-verify.signature-evidence.v1";

export const SIGNATURE_EVIDENCE_STATUS = Object.freeze({
  VALID: "VALID",
  INVALID: "INVALID",
  UNKNOWN: "UNKNOWN",
});

export const SIGNATURE_REASON = Object.freeze({
  // proven invalid -> INVALID
  SIGNATURE_LENGTH: "SIGNATURE_LENGTH",
  SIGNATURE_ZERO_RS: "SIGNATURE_ZERO_RS",
  SIGNATURE_HIGH_S: "SIGNATURE_HIGH_S",
  SIGNATURE_V_RANGE: "SIGNATURE_V_RANGE",
  SIGNATURE_RECOVERY_FAILED: "SIGNATURE_RECOVERY_FAILED",
  SIGNATURE_SIGNER_MISMATCH: "SIGNATURE_SIGNER_MISMATCH",
  // not sufficient to evaluate -> UNKNOWN
  INPUT_INVALID: "INPUT_INVALID",
  DIGEST_INVALID: "DIGEST_INVALID",
  SIGNER_INVALID: "SIGNER_INVALID",
  SIGNATURE_MISSING: "SIGNATURE_MISSING",
  ROLE_INVALID: "ROLE_INVALID",
});

export const SIGNATURE_ROLE = Object.freeze({
  RECEIPT: "receipt",
  ATTESTATION: "attestation",
});

/** Verifiable Abstention receipt draft v3.1.0 error names named by this module. */
export const SIGNATURE_ERROR_LABEL = Object.freeze({
  InvalidSignature: "InvalidSignature",
  ATTESTATION_SIGNATURE_INVALID: "ATTESTATION_SIGNATURE_INVALID",
});

/** secp256k1 domain parameters. */
export const SECP256K1_P =
  0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const SECP256K1_N =
  0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
export const SECP256K1_HALF_N =
  0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;
const SECP256K1_GX =
  0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const SECP256K1_GY =
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

// --- Keccak-256 (original Keccak padding, not SHA3-256) ---------------------

const MASK64 = (1n << 64n) - 1n;
const KECCAK_ROUND_CONSTANTS = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an,
  0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an,
  0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROTATIONS = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

function rotl64(value, shift) {
  const n = ((shift % 64) + 64) % 64;
  if (n === 0) return value & MASK64;
  return ((value << BigInt(n)) | (value >> BigInt(64 - n))) & MASK64;
}

function keccakF(state) {
  for (let round = 0; round < 24; round += 1) {
    const c = new Array(5);
    for (let x = 0; x < 5; x += 1) {
      c[x] =
        state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    for (let x = 0; x < 5; x += 1) {
      const d = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y += 1) {
        state[x + 5 * y] = (state[x + 5 * y] ^ d) & MASK64;
      }
    }
    const b = new Array(25).fill(0n);
    for (let x = 0; x < 5; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(
          state[x + 5 * y],
          KECCAK_ROTATIONS[x][y],
        );
      }
    }
    for (let x = 0; x < 5; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        state[x + 5 * y] =
          b[x + 5 * y] ^
          ((~b[((x + 1) % 5) + 5 * y]) & b[((x + 2) % 5) + 5 * y]);
      }
    }
    state[0] = (state[0] ^ KECCAK_ROUND_CONSTANTS[round]) & MASK64;
  }
  return state;
}

/**
 * Keccak-256 (the Ethereum hash; padding byte 0x01, not SHA3's 0x06).
 *
 * @param {string | Uint8Array} input UTF-8 text, or raw bytes
 * @returns {Uint8Array} 32 bytes
 */
export function keccak256(input) {
  let bytes;
  if (typeof input === "string") bytes = new TextEncoder().encode(input);
  else if (input instanceof Uint8Array) bytes = input;
  else throw new TypeError("keccak256 requires a string or Uint8Array");
  const rate = 136;
  const state = new Array(25).fill(0n);
  const padded = new Uint8Array(
    Math.floor(bytes.length / rate) * rate + rate,
  );
  padded.set(bytes);
  padded[bytes.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let lane = 0; lane < rate / 8; lane += 1) {
      let value = 0n;
      for (let i = 0; i < 8; i += 1) {
        value |= BigInt(padded[offset + lane * 8 + i]) << BigInt(8 * i);
      }
      state[lane] ^= value;
    }
    keccakF(state);
  }
  const out = new Uint8Array(32);
  for (let lane = 0; lane < 4; lane += 1) {
    for (let i = 0; i < 8; i += 1) {
      out[lane * 8 + i] = Number((state[lane] >> BigInt(8 * i)) & 0xffn);
    }
  }
  return out;
}

function bytesToHex(bytes) {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

// --- secp256k1 arithmetic (BigInt, Jacobian coordinates) --------------------

function mod(value, modulus) {
  const r = value % modulus;
  return r >= 0n ? r : r + modulus;
}

function modInverse(value, modulus) {
  let a = mod(value, modulus);
  let b = modulus;
  let x0 = 1n;
  let x1 = 0n;
  while (b !== 0n) {
    const q = a / b;
    const nextA = a - q * b;
    a = b;
    b = nextA;
    const nextX = x0 - q * x1;
    x0 = x1;
    x1 = nextX;
  }
  if (a !== 1n) return null;
  return mod(x0, modulus);
}

function modPow(base, exponent, modulus) {
  let result = 1n;
  let b = mod(base, modulus);
  let e = exponent;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % modulus;
    b = (b * b) % modulus;
    e >>= 1n;
  }
  return result;
}

const JACOBIAN_INFINITY = Object.freeze({ x: 0n, y: 1n, z: 0n });

function jacobianDouble(point) {
  if (point.z === 0n) return point;
  const P = SECP256K1_P;
  const { x: X, y: Y, z: Z } = point;
  if (Y === 0n) return JACOBIAN_INFINITY;
  const A = (X * X) % P;
  const B = (Y * Y) % P;
  const C = (B * B) % P;
  const xb = (X + B) % P;
  const D = mod(2n * (mod(xb * xb - A - C, P)), P);
  const E = (3n * A) % P;
  const F = (E * E) % P;
  const X3 = mod(F - 2n * D, P);
  const Y3 = mod(E * (D - X3) - 8n * C, P);
  const Z3 = (2n * Y * Z) % P;
  return { x: X3, y: Y3, z: Z3 };
}

function jacobianAdd(p, q) {
  if (p.z === 0n) return q;
  if (q.z === 0n) return p;
  const P = SECP256K1_P;
  const z1z1 = (p.z * p.z) % P;
  const z2z2 = (q.z * q.z) % P;
  const u1 = (p.x * z2z2) % P;
  const u2 = (q.x * z1z1) % P;
  const s1 = (p.y * ((z2z2 * q.z) % P)) % P;
  const s2 = (q.y * ((z1z1 * p.z) % P)) % P;
  if (u1 === u2) {
    if (s1 !== s2) return JACOBIAN_INFINITY;
    return jacobianDouble(p);
  }
  const h = mod(u2 - u1, P);
  const r = mod(s2 - s1, P);
  const h2 = (h * h) % P;
  const h3 = (h2 * h) % P;
  const u1h2 = (u1 * h2) % P;
  const X3 = mod(r * r - h3 - 2n * u1h2, P);
  const Y3 = mod(r * (u1h2 - X3) - s1 * h3, P);
  const Z3 = (h * p.z * q.z) % P;
  return { x: X3, y: Y3, z: Z3 };
}

function jacobianMul(scalar, point) {
  let result = JACOBIAN_INFINITY;
  let addend = point;
  let k = scalar;
  while (k > 0n) {
    if ((k & 1n) === 1n) result = jacobianAdd(result, addend);
    addend = jacobianDouble(addend);
    k >>= 1n;
  }
  return result;
}

function jacobianToAffine(point) {
  if (point.z === 0n) return null;
  const P = SECP256K1_P;
  const zInv = modInverse(point.z, P);
  if (zInv === null) return null;
  const zInv2 = (zInv * zInv) % P;
  return {
    x: (point.x * zInv2) % P,
    y: (point.y * zInv2 * zInv) % P,
  };
}

function pointToAddress(point) {
  const P = SECP256K1_P;
  const pub = new Uint8Array(64);
  for (let i = 0; i < 32; i += 1) {
    const shift = BigInt(8 * (31 - i));
    pub[i] = Number((point.x >> shift) & 0xffn);
    pub[32 + i] = Number((point.y >> shift) & 0xffn);
  }
  void P;
  const digest = keccak256(pub);
  return `0x${bytesToHex(digest.slice(12, 32))}`;
}

/**
 * recover secp256k1 address from an already range-checked (r, s, v).
 * Low-s is enforced by the caller before this point.
 */
function recoverAddressFromParts(digestBig, r, s, v) {
  const P = SECP256K1_P;
  const N = SECP256K1_N;
  const x = r;
  const y2 = mod((x * x % P) * x + 7n, P);
  let y = modPow(y2, (P + 1n) / 4n, P);
  if ((y * y) % P !== y2) return null;
  if ((y & 1n) !== BigInt(v)) y = P - y;
  const R = { x, y, z: 1n };
  const G = { x: SECP256K1_GX, y: SECP256K1_GY, z: 1n };
  const z = digestBig % N;
  const sR = jacobianMul(s, R);
  const zG = jacobianMul(z, G);
  const negZG =
    zG.z === 0n ? zG : { x: zG.x, y: mod(-zG.y, P), z: zG.z };
  const sum = jacobianAdd(sR, negZG);
  const rInv = modInverse(r, N);
  if (rInv === null) return null;
  const Q = jacobianToAffine(jacobianMul(rInv, sum));
  if (Q === null) return null;
  return pointToAddress(Q);
}

// --- Input normalization ----------------------------------------------------

const HEX_BODY = /^[0-9a-fA-F]*$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Strict: optional 0x prefix, no surrounding whitespace, exact byte length. */
function normalizeFixedHex(value, byteLength) {
  if (typeof value !== "string") return null;
  if (value !== value.trim()) return null;
  const body =
    value.startsWith("0x") || value.startsWith("0X")
      ? value.slice(2)
      : value;
  if (body.length !== byteLength * 2 || !HEX_BODY.test(body)) return null;
  return `0x${body.toLowerCase()}`;
}

function result(fields) {
  const reasons = Array.isArray(fields.reasons) ? [...fields.reasons] : [];
  return {
    schema: SIGNATURE_EVIDENCE_SCHEMA,
    status: fields.status,
    valid: fields.status === SIGNATURE_EVIDENCE_STATUS.VALID,
    reason: reasons[0] ?? null,
    reasons,
    ercLabel: fields.ercLabel ?? null,
    digestHex: fields.digestHex ?? null,
    signatureHex: fields.signatureHex ?? null,
    expectedSigner: fields.expectedSigner ?? null,
    recoveredAddress: fields.recoveredAddress ?? null,
    signerMatched: fields.signerMatched ?? null,
    lowS: fields.lowS ?? null,
    signatureBytes: fields.signatureBytes ?? null,
    role: fields.role ?? null,
  };
}

/**
 * Recover the address that signed `digestHex` with `signatureHex`, enforcing
 * the same rules as gradeSignatureEvidence up to signer comparison (65 bytes,
 * r/s range, low-s, v range, curve point). Returns `{ address, reason, lowS }`.
 *
 * @param {unknown} digestHex
 * @param {unknown} signatureHex
 */
export function recoverSignerAddress(digestHex, signatureHex) {
  const digest = normalizeFixedHex(digestHex, 32);
  if (digest === null) {
    return { address: null, reason: SIGNATURE_REASON.DIGEST_INVALID, lowS: null };
  }
  if (typeof signatureHex !== "string" || signatureHex.length === 0) {
    return { address: null, reason: SIGNATURE_REASON.SIGNATURE_MISSING, lowS: null };
  }
  const stripped =
    signatureHex.startsWith("0x") || signatureHex.startsWith("0X")
      ? signatureHex.slice(2)
      : signatureHex;
  if (stripped.length !== 130 || !HEX_BODY.test(stripped)) {
    return { address: null, reason: SIGNATURE_REASON.SIGNATURE_LENGTH, lowS: null };
  }
  const r = BigInt(`0x${stripped.slice(0, 64)}`);
  const s = BigInt(`0x${stripped.slice(64, 128)}`);
  const vByte = parseInt(stripped.slice(128, 130), 16);
  const lowS = s <= SECP256K1_HALF_N;
  if (r === 0n || s === 0n || r >= SECP256K1_N || s >= SECP256K1_N) {
    return { address: null, reason: SIGNATURE_REASON.SIGNATURE_ZERO_RS, lowS };
  }
  if (!lowS) {
    return { address: null, reason: SIGNATURE_REASON.SIGNATURE_HIGH_S, lowS };
  }
  if (vByte !== 0 && vByte !== 1 && vByte !== 27 && vByte !== 28) {
    return { address: null, reason: SIGNATURE_REASON.SIGNATURE_V_RANGE, lowS };
  }
  const v = vByte >= 27 ? vByte - 27 : vByte;
  const address = recoverAddressFromParts(BigInt(digest), r, s, v);
  if (address === null) {
    return { address: null, reason: SIGNATURE_REASON.SIGNATURE_RECOVERY_FAILED, lowS };
  }
  return { address, reason: null, lowS };
}

/**
 * Grade a 65-byte secp256k1 ECDSA signature as evidence.
 *
 * @param {{
 *   digestHex?: string,
 *   signatureHex?: string,
 *   expectedSigner?: string,
 *   role?: "receipt" | "attestation"
 * }} input
 * @returns {{
 *   schema: string, status: "VALID" | "INVALID" | "UNKNOWN", valid: boolean,
 *   reason: string | null, reasons: string[], ercLabel: string | null,
 *   digestHex: string | null, signatureHex: string | null,
 *   expectedSigner: string | null, recoveredAddress: string | null,
 *   signerMatched: boolean | null, lowS: boolean | null,
 *   signatureBytes: number | null, role: string | null
 * }}
 */
export function gradeSignatureEvidence(input = {}) {
  if (!isPlainObject(input)) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.UNKNOWN,
      reasons: [SIGNATURE_REASON.INPUT_INVALID],
    });
  }
  const digest = normalizeFixedHex(input.digestHex, 32);
  const signer = normalizeFixedHex(input.expectedSigner, 20);
  const roleRaw = input.role === undefined ? SIGNATURE_ROLE.RECEIPT : input.role;
  const roleValid =
    roleRaw === SIGNATURE_ROLE.RECEIPT || roleRaw === SIGNATURE_ROLE.ATTESTATION;
  const role = roleValid ? roleRaw : null;
  const ercLabelFor = () => {
    if (!roleValid) return null;
    return roleRaw === SIGNATURE_ROLE.ATTESTATION
      ? SIGNATURE_ERROR_LABEL.ATTESTATION_SIGNATURE_INVALID
      : SIGNATURE_ERROR_LABEL.InvalidSignature;
  };

  if (digest === null) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.UNKNOWN,
      reasons: [SIGNATURE_REASON.DIGEST_INVALID],
      expectedSigner: signer,
      role,
    });
  }
  if (signer === null) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.UNKNOWN,
      reasons: [SIGNATURE_REASON.SIGNER_INVALID],
      digestHex: digest,
      role,
    });
  }
  if (!roleValid) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.UNKNOWN,
      reasons: [SIGNATURE_REASON.ROLE_INVALID],
      digestHex: digest,
      expectedSigner: signer,
    });
  }
  const rawSignature = input.signatureHex;
  if (
    rawSignature === undefined ||
    rawSignature === null ||
    (typeof rawSignature === "string" && rawSignature.trim().length === 0)
  ) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.UNKNOWN,
      reasons: [SIGNATURE_REASON.SIGNATURE_MISSING],
      digestHex: digest,
      expectedSigner: signer,
      role,
    });
  }
  if (typeof rawSignature !== "string") {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_LENGTH],
      ercLabel: ercLabelFor(),
      digestHex: digest,
      expectedSigner: signer,
      role,
    });
  }
  if (rawSignature !== rawSignature.trim()) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_LENGTH],
      ercLabel: ercLabelFor(),
      digestHex: digest,
      expectedSigner: signer,
      role,
    });
  }
  const stripped =
    rawSignature.startsWith("0x") || rawSignature.startsWith("0X")
      ? rawSignature.slice(2)
      : rawSignature;
  const isHex = HEX_BODY.test(stripped);
  const signatureHex = isHex && stripped.length > 0 ? `0x${stripped.toLowerCase()}` : null;
  const signatureBytes =
    isHex && stripped.length % 2 === 0 ? stripped.length / 2 : null;
  if (!isHex || stripped.length !== 130) {
    return result({
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_LENGTH],
      ercLabel: ercLabelFor(),
      digestHex: digest,
      signatureHex,
      expectedSigner: signer,
      signatureBytes,
      role,
    });
  }

  const r = BigInt(`0x${stripped.slice(0, 64)}`);
  const s = BigInt(`0x${stripped.slice(64, 128)}`);
  const vByte = parseInt(stripped.slice(128, 130), 16);
  const lowS = s <= SECP256K1_HALF_N;
  const base = {
    digestHex: digest,
    signatureHex,
    expectedSigner: signer,
    signatureBytes,
    lowS,
    role,
  };

  if (r === 0n || s === 0n || r >= SECP256K1_N || s >= SECP256K1_N) {
    return result({
      ...base,
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_ZERO_RS],
      ercLabel: ercLabelFor(),
    });
  }
  if (!lowS) {
    return result({
      ...base,
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_HIGH_S],
      ercLabel: ercLabelFor(),
    });
  }
  if (vByte !== 0 && vByte !== 1 && vByte !== 27 && vByte !== 28) {
    return result({
      ...base,
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_V_RANGE],
      ercLabel: ercLabelFor(),
    });
  }
  const v = vByte >= 27 ? vByte - 27 : vByte;
  const recoveredAddress = recoverAddressFromParts(BigInt(digest), r, s, v);
  if (recoveredAddress === null) {
    return result({
      ...base,
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_RECOVERY_FAILED],
      ercLabel: ercLabelFor(),
    });
  }
  const signerMatched = recoveredAddress === signer;
  if (!signerMatched) {
    return result({
      ...base,
      status: SIGNATURE_EVIDENCE_STATUS.INVALID,
      reasons: [SIGNATURE_REASON.SIGNATURE_SIGNER_MISMATCH],
      ercLabel: ercLabelFor(),
      recoveredAddress,
      signerMatched: false,
    });
  }
  return result({
    ...base,
    status: SIGNATURE_EVIDENCE_STATUS.VALID,
    reasons: [],
    recoveredAddress,
    signerMatched: true,
  });
}
