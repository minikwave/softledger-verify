# NIST PQC transition guard — checklist and version pins

The verification layer must be able to say *which* algorithm signed each leg
of a delegated authorization, and whether that algorithm is still approved on
the day the receiver evaluates it. This document is the operator checklist
behind `src/pqc-transition-guard.js`. Nothing here signs or verifies
cryptography; it classifies an algorithm label and a date so a caller can fail
closed.

## 1. Transition dates (NIST, last updated 2026-12-30)

Source: NIST CSRC *Cryptographic Algorithm Transitions — timelines*, last
updated **2026-12-30**. That page supersedes the transition guidance in
SP 800-131A and NIST IR 8547. Dates are UTC instants; "after December 31,
2027" means disallowed from 2028-01-01T00:00:00Z.

| When | What | Status |
|---|---|---|
| Now (from 2026-12-30) | elliptic curves under 384 bits: P-224, P-256, Ed25519, K-233, K-283, B-233, B-283 | **deprecated** — may be used with a risk assessment |
| After 2027-12-31 | those curves | **disallowed** for signing and new key establishment; **legacy use only** for verifying existing signatures and recomputing keys |
| After 2028-12-31 | other quantum-vulnerable algorithms: RSA, P-384 and larger curves (P-521, Ed448) | **deprecated** |
| After 2032-12-31 | all quantum-vulnerable public-key algorithms | **generally disallowed**; verifying existing protection is legacy use |

Code: `NIST_TRANSITION_TIMELINE`, `classicalTransitionStatus({ algorithm, use, evaluatedAt })`.

- `use` is `SIGNING`, `KEY_ESTABLISHMENT` or `VERIFYING`. An unknown or missing
  use on a disallowed date fails closed as `DISALLOWED`
  (`USE_UNKNOWN_FAIL_CLOSED`).
- A missing or unparsable `evaluatedAt` returns `UNKNOWN`
  (`EVALUATED_AT_INVALID`), never `ACCEPTABLE`.
- A post-quantum label returns `POST_QUANTUM`; a JOSE composite label is
  deferred to `classifyCompositeAlgorithm` (`CLASSIFY_COMPOSITE_ALGORITHM`);
  an unrecognized label is `UNKNOWN` (`ALGORITHM_UNKNOWN`).

## 2. ML-DSA parameter-set pins (W3C VCWG cryptosuites, as of 2026-12-31)

The published W3C VCWG *Quantum-Resistant Cryptosuites v1.0* working draft
names **ML-DSA-44 only**; the editor's draft adds **ML-DSA-65**. A receipt
that says only "ML-DSA" does not say which parameter set was verified, and a
verifier built on the published working draft cannot assume ML-DSA-65.

| Label | Parameter set | FIPS | Cryptosuite scope (as of 2026-12-31) |
|---|---|---|---|
| `ML-DSA-44` | `ML_DSA_44` | FIPS 204 | `PUBLISHED_WD` |
| `ML-DSA-65` | `ML_DSA_65` | FIPS 204 | `EDITORS_DRAFT_ONLY` |
| `ML-DSA-87` | `ML_DSA_87` | FIPS 204 | `NOT_NAMED` |

Code: `PQC_ALGORITHM_PINS`, `cryptosuiteParameterScope(algorithm)`.

- Pin the parameter set, not the family name: write `ML_DSA_44` or
  `ML_DSA_65` in the receipt beside the algorithm label.
- When a verifier claims a cryptosuite, state the document it was verified
  against (`PUBLISHED_WD` vs `EDITORS_DRAFT_ONLY`). A label whose scope is
  `EDITORS_DRAFT_ONLY` is not an error — it is a scope statement the reviewer
  can check.
- `assessSignatureLabel` in `cfrg-mldsa-context` answers the companion
  question (reported-only until implementation version, parameter set, context
  mode and vector agree).

## 3. JOSE composite signatures: `draft-ietf-jose-pq-composite-sigs-07`

`-07` (2026-11-23) removed two combinations after IETF 127 and keeps five
algorithms:

| Registered in -07 | Removed in -07 |
|---|---|
| `ML-DSA-44-ES256` | `ML-DSA-65-Ed25519` |
| `ML-DSA-44-Ed25519` | `ML-DSA-87-Ed448` |
| `ML-DSA-65-ES256` | |
| `ML-DSA-65-ES384` | |
| `ML-DSA-87-ES384` | |

Code: `JOSE_COMPOSITE_SIGS_DRAFT_07`, `classifyCompositeAlgorithm(algorithm)`
→ `REGISTERED` / `REMOVED_IN_DRAFT_07` / `UNKNOWN` / `NOT_COMPOSITE`.

- Do not accept `ML-DSA-65-Ed25519` or `ML-DSA-87-Ed448` as `-07` algorithms.
  A verifier that pinned `-06` or earlier still accepts a label the current
  draft dropped — check the label, not just the signature.
- `-07` signs the raw `M'` message representative; the `alg` name does not
  change, so a `-06` verifier reports an invalid signature rather than an
  unknown algorithm. Re-run vectors after updating.

## 3a. Reference documents: RFC 9964 is the fixed JOSE/COSE reference

Checked 2027-01-02 (`PQC_REFERENCE_DOCS`):

| Document | Status | Role |
|---|---|---|
| **RFC 9964** — ML-DSA for JOSE and COSE (May 2026) | published RFC, Standards Track | **fixed reference**: `ML-DSA-44/65/87`, AKP key type, 32-byte seed private key, empty `ctx` |
| `draft-ietf-cose-dilithium` | rev 11 (2026-05-20) became RFC 9964; datatracker page resolves to the RFC; no post-RFC revision found on 2027-01-02 | watch only — not a second reference |
| `draft-ietf-jose-pq-composite-sigs-07` | Internet-Draft, 2026-11-23, expires 2027-05-27 | watch only |
| **RFC 10073** / **RFC 10082** | published RFCs, November 2026 | fixed references for Composite ML-DSA in X.509 / CMS |

- Cite **RFC 9964** for ML-DSA in JOSE and COSE; do not cite the draft name
  beside it as if it were a separate current specification.
- Composite signatures: **valid only when both component signatures are
  VALID**. One INVALID component makes the composite INVALID; an UNKNOWN or
  missing component, or a label not registered in `-07`, is NOT_EVALUABLE and
  never VALID. Code: `evaluateCompositeSignature({ algorithm, components })`
  → `verdict` (`VALID` / `INVALID` / `NOT_EVALUABLE`), `reason`,
  `failedComponents`. Vectors `CV-01` … `CV-06`.

## 4. Algorithm visibility along a delegation chain

Each hop of a delegation chain must show the verifier which signature
algorithm it was signed with. A hop without a label makes the chain
incomplete for the receiver: the verdict is `NOT_EVALUABLE`
(`ALGORITHM_NOT_VISIBLE`), never `ALLOW`. One weak hop weakens the whole
chain.

Code: `evaluateAlgorithmVisibility(hops)` → `{ visible, hopCount, algorithms, missingHops }`,
consumed by `evaluateReceiverVerdict` in `wimse-receiver-verdict`.

- Record the algorithm label on the receipt for every hop, not only the leaf.
- A hop whose label is an unknown string is visible but unclassified: the
  label is recorded as-is; classification is a separate, explicit step.

## 5. Checklist before a release or a customer onboarding

1. [ ] Inventory every signature / key-establishment algorithm in the active
       flow (`classicalTransitionStatus` with today's date).
2. [ ] No new signing or key establishment on EC curves under 384 bits after
       2027-12-31; plan the move off P-256 / Ed25519 now that they are
       deprecated.
3. [ ] Verify existing signatures on those curves marked `LEGACY_USE_ONLY`
       after 2027-12-31, never as new signatures.
4. [ ] RSA / P-384+ paths scheduled before the 2028-12-31 (deprecated) and
       2032-12-31 (disallowed) dates.
5. [ ] Receipts carry the ML-DSA parameter set (`ML_DSA_44` / `ML_DSA_65` /
       `ML_DSA_87`) and the cryptosuite scope they were verified against.
6. [ ] JOSE composite labels checked against the `-07` registered list;
       `ML-DSA-65-Ed25519` and `ML-DSA-87-Ed448` rejected.
7. [ ] Composite verdict requires both legs VALID; one invalid leg rejects
       the whole signature and an unevaluated leg is never a pass.
8. [ ] JOSE/COSE ML-DSA receipts cite RFC 9964, not the draft name; the
       composite draft is watched, not cited as the fixed reference.
9. [ ] Vector run re-executed after a composite draft change (the `-07` wire
       format changed under the same `alg` name).
10. [ ] Every delegation hop exposes its signature algorithm; a missing label
        yields `NOT_EVALUABLE` → ask a person, not an allow.
11. [ ] A node runtime that ships ML-DSA / ML-KEM states its OpenSSL and
        runtime version (native PQC in Node.js needs OpenSSL 3.5; PKCS#8 key
        export changed in a later major line).
12. [ ] Dates re-checked against the NIST CSRC page before each release — the
        page supersedes SP 800-131A and IR 8547 and is revised as research
        advances.

## 6. What this guard does not do

- It does not verify signatures, hold keys or call a cryptographic library.
- It does not decide a compliance finding; it returns the status of a label
  at an instant so the caller can record or refuse it.
- It does not treat a deprecated algorithm as refused: deprecated may be used
  with a risk assessment; only a disallowed date fails closed.

Vectors: `vectors/pqc-transition-guard.v1.json`. Tests:
`test/pqc-transition-guard.test.mjs`.
