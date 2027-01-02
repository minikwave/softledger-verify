# Signature evidence — `src/signature-evidence.js`

Grade a 65-byte secp256k1 ECDSA signature as evidence: low-s, signer
recovery, fixed error names. "65 bytes, looks fine" is a length check, not
verification.

Source: the Verifiable Abstention receipt draft, `v3.1.0-draft` (2027-01-01).
v3.1.0 added the signature rules after an independent checker accepted four
negative inputs: V42 (receipt signed by another key), V43 (receipt signature
in its high-s form), V44 (attestation signed by another key) and V45
(attestation signature in its high-s form). A high-s form of a valid
signature recovers to the same address (EIP-2), so low-s is a rule of its own.

**Version:** `v0.5.0-draft`. New file and new import path. Additive changes to
`wimse-receiver-verdict`: the `validFrom` / `notBefore` freshness boundary
(`NOT_YET_VALID`) and the optional `signatureEvidence` input. The 24 original
receiver-verdict rows and every earlier input keep their result.

- Import: `@softledgers/verify/signature-evidence` (also re-exported from the root)
- Schema: `schemas/signature-evidence.v1.schema.json`
- Vectors: `vectors/signature-evidence.v1.json` (27 rows)
- Receiver rows: `vectors/wimse-receiver-verdict-v05.v1.json` (21 rows)

## Rules (precedence in this order)

| Order | Rule | Reason / result | Vector |
|---|---|---|---|
| 0 | Input is not an object | `UNKNOWN` `INPUT_INVALID` | `SE-27` |
| 0 | `digestHex` is not a 32-byte hex value (optional `0x`, no whitespace) | `UNKNOWN` `DIGEST_INVALID` | `SE-20` … `SE-22` |
| 0 | `expectedSigner` is not a 20-byte hex address | `UNKNOWN` `SIGNER_INVALID` | `SE-23` |
| 0 | `role` is neither `receipt` nor `attestation` | `UNKNOWN` `ROLE_INVALID` | `SE-26` |
| 0 | `signatureHex` is missing, null or empty | `UNKNOWN` `SIGNATURE_MISSING` | `SE-24`, `SE-25` |
| 1 | The signature body is not exactly 130 hex digits (65 bytes) | `INVALID` `SIGNATURE_LENGTH` | `SE-10` … `SE-12` |
| 2 | `r` or `s` is outside `[1, n - 1]` (zero, or `>= n`) | `INVALID` `SIGNATURE_ZERO_RS` | `SE-13` … `SE-16` |
| 3 | `s > n / 2` (high-s) | `INVALID` `SIGNATURE_HIGH_S` | `SE-06`, `SE-08` |
| 4 | `v` is not 0, 1, 27 or 28 | `INVALID` `SIGNATURE_V_RANGE` | `SE-17`, `SE-18` |
| 5 | `r` is not a curve x coordinate, or recovery yields infinity | `INVALID` `SIGNATURE_RECOVERY_FAILED` | `SE-19` |
| 6 | Recovered address differs from `expectedSigner` | `INVALID` `SIGNATURE_SIGNER_MISMATCH` | `SE-05`, `SE-07`, `SE-09` |
| 7 | All rules hold | `VALID` | `SE-01` … `SE-04` |

Hex normalization is strict: an optional `0x` / `0X` prefix and upper or lower
case are accepted, surrounding whitespace is never trimmed, and a value of the
wrong length is rejected. `v = 27` / `28` is the same recovery id as `0` / `1`.

Only `VALID` has `valid: true`. `INVALID` is a proven signature failure;
`UNKNOWN` is not enough input to evaluate, which proves neither the claim nor
its negation. Both fail closed.

## Result

```js
{
  schema: "softledger-verify.signature-evidence.v1",
  status: "VALID" | "INVALID" | "UNKNOWN",
  valid: true | false,
  reason: null | "SIGNATURE_LENGTH" | "SIGNATURE_ZERO_RS" | … ,
  reasons: [reason],
  ercLabel: null | "InvalidSignature" | "ATTESTATION_SIGNATURE_INVALID",
  digestHex: "0x…",            // normalized, or null
  signatureHex: "0x…",         // normalized, or null
  expectedSigner: "0x…",
  recoveredAddress: "0x…" | null,
  signerMatched: true | false | null,
  lowS: true | false | null,
  signatureBytes: 65 | … | null,
  role: "receipt" | "attestation" | null
}
```

`ercLabel` is set only for `INVALID`: a receipt signature failure is the
consumer rejection reason `InvalidSignature`; an attestation signature failure
is `ATTESTATION_SIGNATURE_INVALID` (`attestationCheck.reason`).

## API

```js
import {
  gradeSignatureEvidence,
  recoverSignerAddress,
  keccak256,
} from "@softledgers/verify/signature-evidence";

const graded = gradeSignatureEvidence({
  digestHex: "0x00cd06bad63fbdb75d6e93240b4761ba119f8f864c0a805bce45f7a468812193",
  signatureHex: "0x74efb9dd…6a01",   // 65 bytes: r || s || v
  expectedSigner: "0x9ff572c18c5206ed6505f2f2de22b2316f2b1723",
  role: "receipt",                  // optional, default "receipt"
});
// graded.status === "VALID", graded.valid === true, graded.lowS === true
// high-s form -> INVALID SIGNATURE_HIGH_S, ercLabel "InvalidSignature"
// another key -> INVALID SIGNATURE_SIGNER_MISMATCH, recoveredAddress names it
// attestation role -> ercLabel "ATTESTATION_SIGNATURE_INVALID"

const recovered = recoverSignerAddress(digestHex, signatureHex);
// { address: "0x…", reason: null, lowS: true } — same rules up to signer compare
```

`keccak256(text | Uint8Array)` returns the 32-byte Ethereum Keccak-256 digest.
`node:crypto` has no keccak-256 (`createHash("sha3-256")` pads differently and
is a different hash), so both keccak-256 and secp256k1 recovery are implemented
in this file with BigInt and no dependency.

## Receiver verdict wiring (additive)

`evaluateReceiverVerdict` accepts `signatureEvidence` — either the raw
`{ digestHex, signatureHex, expectedSigner, role }` object or a
`gradeSignatureEvidence` result. A graded result is re-graded from its recorded
fields; a claimed `status` is never trusted on its own (a forged `VALID` over
high-s fields becomes `INVALID`). If the recorded outcome is stricter than the
re-grade (for example a non-hex signature recorded as `INVALID` re-grades from
its null normalized field as `UNKNOWN`), the stricter outcome is kept, so a
failure is never softened by the round trip.

| Input | `signature` used | Verdict |
|---|---|---|
| `signatureEvidence` VALID, no `signature` | `VALID` | continues to ALLOW (or other checks) |
| `signatureEvidence` INVALID (high-s, wrong signer, …) | `INVALID` | `REFUSE` `SIGNATURE_INVALID` |
| `signatureEvidence` UNKNOWN (malformed digest, …) | `UNKNOWN` | `NOT_EVALUABLE` `SIGNATURE_UNKNOWN` |
| `signature: "VALID"` + evidence INVALID | `INVALID` | `REFUSE` — conflict fails closed |
| `signature: "INVALID"` + evidence VALID | `INVALID` | `REFUSE` — conflict fails closed |
| `signature: "VALID"` + evidence UNKNOWN | `UNKNOWN` | `NOT_EVALUABLE` — conflict fails closed |

## Not-yet-valid freshness boundary (additive)

`freshnessState` and `evaluateReceiverVerdict` accept an optional start
boundary `validFrom` (alias `notBefore`). The window is half-open
`[validFrom, validUntil)`:

| Case | `freshnessState` | Receiver verdict |
|---|---|---|
| `evaluatedAt < validFrom` | `NOT_YET_VALID` | `NOT_EVALUABLE`, reason `NOT_YET_VALID`, no effect |
| `evaluatedAt == validFrom` | `FRESH` (start inclusive) | continues |
| `validFrom <= evaluatedAt < validUntil` | `FRESH` | continues |
| `evaluatedAt >= validUntil` | `STALE` | `STALE` `EVIDENCE_STALE` |
| malformed boundary, start `>=` end, or `validFrom` ≠ `notBefore` | `UNKNOWN` | `NOT_EVALUABLE` `FRESHNESS_UNKNOWN` |

This is the receiver-verdict counterpart of the draft's
`ATTESTATION_NOT_YET_VALID` boundary: evidence that is not valid yet is
neither accepted nor refused on its merits. A proven mismatch still refuses
first (`REFUSE` > `STALE` > `NOT_EVALUABLE` > `ALLOW`).

## Vocabulary alignment

| Draft name (v3.1.0) | This package |
|---|---|
| `InvalidSignature` (receipt rejection reason, registry error) | `ercLabel: "InvalidSignature"` on an `INVALID` receipt-role grade |
| `ATTESTATION_SIGNATURE_INVALID` | `ercLabel: "ATTESTATION_SIGNATURE_INVALID"` on an `INVALID` attestation-role grade |
| `ATTESTATION_NOT_YET_VALID` | receiver freshness `NOT_YET_VALID` → `NOT_EVALUABLE` |

## What this module does not do

- ERC-1271 contract signers are out of scope of this off-chain check: it
  grades EOA secp256k1 signatures only.
- It does not rebuild an EIP-712 struct hash or domain separator; the caller
  supplies the 32-byte digest that was signed.
- It proves nothing about key custody or freshness: a `VALID` grade says this
  digest was signed by this address, not that the signer was authorized, nor
  when. Pair it with `wimse-receiver-verdict` for the full verdict.
