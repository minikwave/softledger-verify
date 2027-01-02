# Standards mapping

Each module maps a specific public rule set to code, a schema and a vector
file. The mapping is listed here so a reviewer can check the text against the
implementation.

## x402 settlement reference — `src/x402-settlement.js`

Source text: `x402-foundation/x402` specification v2, section 5.3.3
("Settlement Reference") and section 9 (`settlement_pending`), PR #4913 head
`e3dc7aaa`. The 12-row hardening packet is adapted to the section 5.3.3
vocabulary (`typed` → `accepted`).

| Rule | Code | Vector |
|---|---|---|
| Rule 1 — outcome from `success` + `errorReason` first | `evaluateSettlementReference` outcome block | all rows |
| Rule 2 — omitted / unlisted type grades `unknown` | `reference === undefined`, `unknown_reference_type` | `settled-whitespace-transaction-omitted-reference-unknown` |
| Rule 4 — `none` valid only beside `success: true`, exactly empty `transaction`, no value, no qualifier | `type === "none"` branch | `none-beside-whitespace-transaction-malformed` |
| Rule 5 — `tx_hash` / `clearing_digest` / `psp_reference` need a non-empty transaction; `commitment` may sit beside empty; byte equality, no normalization | `type === "tx_hash"`, `commitment`, `clearing_digest`, `psp_reference` branches | `commitment-beside-whitespace-transaction-malformed`, `reference_transaction_disagreement` tests |
| Rule 6 — required value, canonical form, accept-or-hold, no lowercase / pad / strip / re-encode, network agreement | `parseCaip2`, `txHashCanonicalForm`, `classifyTransaction` | network rows, `solana-caip2…`, `commitment-empty-caip2…` |
| Rule 7 — missing or unrecognized qualifier, or no canonical form for the network → `unknown` | `missing_qualifier`, `unrecognized_scheme`, `canonical_form_undefined` | `canonical_form_undefined` test |
| Section 9 — `settlement_pending` MUST carry non-blank `transaction` | pending MUST block | `settlement-pending-empty-transaction-malformed`, `settlement-pending-whitespace-transaction-malformed`, control row `settlement-pending-with-transaction-stays-pending` |

Blank vs empty is the seam this package makes explicit: `""` is the only
`EMPTY` value; `" "`, `"\t"`, `"\n  "` are `BLANK`; blank counts as "no carried
transaction" for the pending MUST and the omitted-reference diagnostic, but it
never satisfies rule 4 or the rule 5 commitment allowance.

Rows marked `pending_clarification` (the first six network rows) test a
network-validity rule that the specification text does not yet state. They are
kept separate from grounded rows so a reviewer can adopt or drop them without
touching the rest.

## x402 payTo readiness — `src/x402-payto.js`

| Decision | Code | Vector |
|---|---|---|
| Receiver can accept the settlement asset | `evaluatePayToReadiness` | `solana-ready`, `algorand-ready`, `eip155-ready` |
| Missing observation is not ready | `OBSERVATION_INCOMPLETE` | `solana-observation-missing`, `solana-ata-observation-missing` |
| Missing account / not opted in / unfunded | `ACCOUNT_NOT_FOUND`, `MINT_NOT_OPTED_IN`, `ACCOUNT_UNFUNDED` | `algorand-*`, `solana-ata-missing` |
| Wrong owner / wrong mint / frozen | `OWNER_MISMATCH`, `MINT_MISMATCH`, `ACCOUNT_FROZEN` | `solana-*` rows |
| Payout reached another account | `classifyPayoutDestination` → `payout_redirected` | `payout-redirected` |

`ready === false` always yields `decision: "ASK"`. The library never treats a
simulation or a missing lookup as ready.

## WIMSE attempt receipts — `src/wimse-attempt.js`, `schemas/wimse-attempt-receipt.v1.schema.json`

Source: WIMSE AIMS working-list discussion on human approval retries,
unresolved outcomes and late presentations (issue #196, PO-84 issuer checks).

| Case | Code | Vector |
|---|---|---|
| Fresh proof, authority unknown → no effect, hold | `AUTHORITY_STATE.UNKNOWN` → `HOLD_RECONCILE` | `unknown-hold-then-reconcile-committed` |
| Fresh proof, authority withdrawn / expired → final decline | `WITHDRAWN`, `EXPIRED` → `FINAL_DECLINE` | `withdrawn-final-decline`, `expired-final-decline` |
| Fresh proof, authority confirmed → one record | `CONFIRMED` → `COMMITTED`, one use, one effect | `confirmed-one-record-and-retry-same` |
| Retry after recording → same record | duplicate presentation returns stored record | `confirmed-one-record-and-retry-same` |
| Same attempt, two nonces → one attempt, two presentations | accepted + `late` on the same receipt | `two-nonces-second-arrives-first-then-late` |
| Prior attempt pending or unknown → hold and reconcile; do not ask the buyer again | `noBuyerReask: true`, `resolve()` | `unknown-hold-then-reconcile-committed`, `hold-then-reconciled-final-decline` |
| Approval for another occurrence or other terms | `occurrence_mismatch`, `terms_mismatch` | `occurrence-and-terms-mismatch-decline-old-approval` |
| Original approval time and expiry | `issuedAt` immutable, `validUntil` not extendable | `validity-extension-and-issued-at-immutable` |

## W3C NOT_EVALUABLE — `src/w3c-not-evaluable.js`

Source: W3C AI Agent Protocol Community Group conformance discussion on
mid-task halts and authority order.

| Case | Reason | Vector |
|---|---|---|
| Replicas disagree on order / appliedAt disagrees with sequence | `ORDER_CONFLICT` | `order-conflict-applied-at`, `order-conflict-replicas` |
| Same sequence number, different content | `SAME_SEQUENCE_DIFFERENT_CONTENT` | `same-sequence-different-content` |
| Epoch change without a transition record | `EPOCH_GAP` | `epoch-gap` |
| Governing rule depends on the authority instant but names none (reliance) | `AUTHORITY_INSTANT_UNSPECIFIED` | `authority-instant-unspecified-reliance` |
| No authority evidence | `AUTHORITY_EVIDENCE_ABSENT` | `authority-evidence-absent` |
| Record outside the grant or verifier identity | `EVIDENCE_SCOPE_MISMATCH` | `evidence-scope-mismatch` |
| Record without an epoch | `SEQUENCE_SCOPE_INVALID` | `sequence-scope-invalid` |
| `authorityEffectiveAt` added / changed / removed | conformance verdict unchanged | `authority-effective-at-invariance` |

A NOT_EVALUABLE result carries `choose: null`, `decision: null` and
`callAnyoneFailure: false`. `assertNoChoice` throws if a caller tries to attach
a decision to it.

## CFRG ML-DSA context — `src/cfrg-mldsa-context.js`

Source: `draft-irtf-cfrg-cryptography-specification-03` verification-vector
selection; runner pin `59291f9cd8df8df3f476e75dbf7c31d865abaab0`. The vector
file carries case metadata from the public selected and restricted-runner TSV
sets (no key or signature bytes).

| Rule | Code | Vector check |
|---|---|---|
| Omitted context and explicit empty context are different cases | `contextModeOf`, `caseKey` | 3 omitted rows and 13 explicit-empty rows from 16 runner rows |
| `inputId` alone collapses the pair | `joinByInputId` vs `joinByCase`, `collapsedInputIdGroups` | 10 rows vs 7 rows; pairs `wy44.1/2`, `wy65.1/2`, `wy87.1/2` |
| Pooled counts belong in the run report only | `buildRunReport` | `countsPlacement: "run-report-only"` |
| A label is reported only until version, parameter set, context mode and vector agree | `assessSignatureLabel` | 5 label cases |

## SoftLedger finality — `src/softledger-finality.js`

Adapted from the SoftLedger Engine finality module (`finality.ts`). The rules
kept as-is: `INDETERMINATE` may resolve later and is never `FAILED`; receipt
handoff is ready only at `CAPTURED` or `REFUNDED`. `summarizeFinalityStates`
counts `INDETERMINATE` beside `FAILED` and never adds it to `failed`.

## Block snapshot — `src/block-snapshot.js`

Design input: the block state-time mismatch failure mode where a storage read
reflects block-start state while a code/balance read reflects block-end state
at the same height. No external standard text is quoted.

| Rule | Code | Vector |
|---|---|---|
| One verdict reads one `{blockNumber, blockHash, stateTime}` | `openBlockSnapshot`, `pin` | `matching-read` |
| A read with another block, hash or state time | `STATE_TIME_MISMATCH` | `slot-read-block-start-mismatch`, `hash-mismatch`, `number-mismatch` |
| An untagged read is not pinned | `STATE_TIME_UNPINNED` | `untagged-latest-read`, `missing-state-time` |
| A reorg keeps the original evidence | `amendBlockSnapshot`, `BlockSnapshotLog` | `same-block-hash-reorg-detected`, `canonical-false-amends`, `unchanged-still-canonical` |
| Source view fields `{network, blockNumber, blockHash, finalityDepth, canonical}` | `sourceView()`, `isCompleteSourceView` | `matching-read` |

## Settlement asset descriptor — `src/settlement-asset.js`

| Rule | Code | Vector |
|---|---|---|
| Descriptor `{networkId, assetId, symbol, decimals, officiality, registrySource}` | `validateSettlementAssetDescriptor` | all rows |
| Only `OFFICIAL` can be settled | `evaluateSettlementAsset`, `isOfficialSettlementAsset` | `official-usdc-on-base` |
| `TEST` / `UNOFFICIAL` are `SETTLEMENT_ASSET_UNAVAILABLE` (HOLD) | `evaluateSettlementAsset` | `test-faucet-asset-is-not-settleable`, `unofficial-bridged-lookalike` |
| Invalid descriptor fails closed | `validateSettlementAssetDescriptor` | `asset-id-network-mismatch`, `negative-decimals-invalid` |

## Cross-chain receipt — `src/cross-chain-receipt.js`

| Rule | Code | Vector |
|---|---|---|
| One payment event, execution leg + optional settlement record + optional anchor | `validateCrossChainReceipt` | all rows |
| No bridge claim, evidence chain never moves funds | `fundMovementByEvidenceChain: 0`, `crossChainAssetTransferClaimed: false` | `bridge-claim-not-evaluable`, `fund-movement-claim-not-evaluable` |
| Official asset + accepted `tx_hash` + canonical block + finality depth + `SETTLED` finality | `evaluateCrossChainReceipt` | `official-usdc-no-anchor-reconciles` |
| Anchor optional: no anchor → `RECONCILED`; matching anchor → `SETTLED`; mismatch → `HOLD` | `crossChainReceiptPayloadHash`, `ANCHOR_AGREEMENT` | `official-usdc-matching-anchor-settles`, `anchor-mismatch-holds`, `anchor-not-final-holds` |
| `INDETERMINATE` is `HOLD`, never `FAILED` | finality branch | `indeterminate-finality-holds-not-failed` |
| Forbidden claims / bad shape → `NOT_EVALUABLE` | `validateCrossChainReceipt` | `bridge-claim-not-evaluable`, `fund-movement-claim-not-evaluable`, `settlement-correlation-mismatch-not-evaluable` |

## MPP expected recipient binding — `src/mpp-binding.js`

Source: `tempoxyz/mpp-specs` PR #451 (expected recipient for an automated
client), which built on issue #432 and the per-payment-method record key.

| Rule | Code | Vector |
|---|---|---|
| Record key is the exact triple `(realm, paymentMethod, network)` | `bindingKeyOf`, `selectPriorRecord` | `key-separated-payment-method-is-first-payment` |
| Recipient recorded at an earlier payment to the same key must be unchanged | `sameRecipient` (EVM case-insensitive; otherwise exact) | `later-payment-matches-record`, `recipient-differs-from-record` |
| Split recipients must match each recorded split recipient | `splitRecipientsMatch` | `split-recipient-mismatch` |
| Method-specific state at the address must be unchanged; for an upgradeable proxy the implementation sits in a storage slot, so the state comparison catches a swap the bytecode comparison would miss | `assessMethodSpecificState` | `proxy-implementation-swap` |
| A check that could not be completed is not a match | `STATE_OBSERVATION_INCOMPLETE`, `PUBLISHED_BINDING_LOOKUP_INCOMPLETE`, `METHOD_STATE_NOT_RECORDED` | `state-observation-incomplete`, `published-lookup-incomplete`, `method-state-missing-at-record` |
| A record published outside the challenge naming another recipient is not expected | `assessPublishedBindings` | `published-names-other-recipient` |
| First payment: a published record must **name** the recipient (existence alone is not enough) | `require-published-binding` branch | `first-payment-binding-names-recipient`, `first-payment-binding-names-different-recipient`, `first-payment-no-binding` |
| First payment: pay within the amount limit and record, or ask a person | `record-within-limit`, `ask-person` branches | `first-payment-within-limit`, `first-payment-over-limit`, `first-payment-ask-person` |
| A declined recipient produces no credential | `credential: "NOT_PERMITTED"` unless `EXPECTED` | all non-`EXPECTED` rows |

## NTI revocation promptness — `src/nti-revocation-promptness.js`

Source: the W3C AI Agent Protocol Community Group thread on mid-task halts —
the proposal to keep promptness as a separate, explicitly versioned profile
(`nti.revocation.promptness/1`) while ordering and post-application rules stay
independent.

| Rule | Code | Vector |
|---|---|---|
| Profile identifier is exactly `nti.revocation.promptness/1` | `NTI_PROMPTNESS_PROFILE` | `unsupported-profile` |
| Ordering prerequisite: commit, quorum and authenticated verifier position (identity, epoch, sequence); unknown order → `NOT_EVALUABLE` | `orderingEstablishedFrom`, `normalizePosition` | `ordering-commit-missing`, `ordering-quorum-missing`, `unknown-order-with-zero-delay`, `position-missing`, `position-scope-mismatch` |
| `received_at` / `applied_at` missing → `NOT_EVALUABLE`, `delayMs: null`, never zero delay | `parseTime`, `TIME_MISSING` | `received-at-missing`, `applied-at-missing` |
| Invalid time or `applied_at` before `received_at` (negative delay) → `NOT_EVALUABLE`, never a pass and never zero | `TIME_INVALID`, `APPLIED_BEFORE_RECEIVED` | `time-invalid`, `applied-before-received` |
| Within bound (inclusive; at-bound is within) → `PASS`; over bound → `FAIL` on this layer only | `evaluateRevocationPromptness` | `within-delay-bound`, `exactly-at-bound`, `over-bound` |
| `delay_bound_source` is `profile-named`, `deployment-named` or `unnamed`; an unnamed bound is not applied and is at most `ALLOW_CONDITIONAL`; an unknown value is `NOT_EVALUABLE`; a supplied bound with no declared source is recorded as `deployment-named` | `normalizeDelayBound`, `declaredDelayBoundSource` | `delay-bound-source-profile-named`, `delay-bound-source-deployment-named`, `delay-bound-source-unnamed-with-value`, `delay-bound-source-invalid`, `no-bound-named`, `invalid-bound` |
| `clock_basis` is `verifier_reported` (default; carries `clock_basis_caveat: VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF`) or `independently_witnessed`; an unknown value is `NOT_EVALUABLE` | `normalizeClockBasis`, `NTI_PROMPTNESS_CLOCK_CAVEAT`, `delaySource` | `clock-basis-independently-witnessed`, `clock-basis-invalid`, all other rows |
| `promptness_verdict` sits beside `application_verdict` (`NOT_EVALUATED_HERE`); a promptness `FAIL` never rewrites post-application correctness | `promptness_verdict`, `application_verdict`, `postApplicationCorrectness` | `over-bound`, `clock-basis-invalid` |
| `applied_at` source is the authenticated verifier position; delay is verifier-reported | `appliedAtSource`, `delaySource` | all rows |

## End-of-block anchor — `src/block-snapshot.js`

Source: `propeller-heads/tycho` #1358 — full storage snapshots read
`debug_storageRangeAt(hash(N), txIndex = 0)` (block-start state) while code
and balance were read at the end of block N.

| Rule | Code | Vector |
|---|---|---|
| End-of-block storage anchor is `(hash(N+1), txIndex 0)` | `resolveEndOfBlockAnchor` | `end-of-block-anchor.v1.json` snapshotBlock / nextBlock |
| Block N+1 unavailable (chain head, reader failure) → `NEXT_BLOCK_UNAVAILABLE`, never fall back to block N | `resolveEndOfBlockAnchor` | test `a missing next block fails closed` |
| Classic `(hash(N), txIndex 0)` anchor is `STATE_TIME_MISMATCH` | `isValidEndOfBlockAnchor`, `assertEndOfBlockAnchor` | `classicBlockStartAnchor` |
| One N+1 lookup per `(network, blockNumber)` across a batch, bounded cache, failed lookup evicted | `createEndOfBlockAnchorResolver` | test `the resolver shares one N+1 lookup` |

## Bounded wait — `src/bounded-wait.js`

Design input: a `/query` endpoint that waited for a concurrency permit without
a bound and abandoned queries that kept holding permits until timeout
(`tempoxyz/tidx` #500).

| Rule | Code |
|---|---|
| Every permit wait needs a positive finite `timeoutMs`; unbounded waits throw | `assertBoundedTimeoutMs` |
| Check the request before taking a permit | `acquirePermitAfterCheck` |
| A saturated pool answers `TIMEOUT` after the bound | `createPermitPool` |
| Cleanup is awaited while the permit is still held, then the permit is released | `runWithHeldPermit` |
| Close wakes waiting callers with `CLOSED`; abort wakes them with `ABORTED` | `pool.close`, `AbortSignal` |

## WIMSE receiver verdict — `src/wimse-receiver-verdict.js`, `schemas/wimse-receiver-verdict.v1.schema.json`

Source: the WIMSE WGLC comment on `draft-ietf-wimse-arch-09` §3.4.4·§3.4.5·§3.4.7
— "authenticated identity is not an authorization verdict": the architecture
separates authentication from authorization but does not state the receiver
verdict when the authorization cannot be evaluated. The comment proposes
`NOT_EVALUABLE` (security-context provenance unconfirmed, delegation chain
incomplete, scope or policy unknown), `REFUSE` for a proven mismatch, `STALE`
as a separate state, and adding not-evaluable / stale to the §3.4.5 audit list.

| Rule | Code | Vector |
|---|---|---|
| All prerequisites proven and satisfied → `ALLOW`, one effect | `evaluateReceiverVerdict` ALLOW branch | `RV-01`, `RV-02` |
| A validity instant at or before `evaluatedAt` → `STALE` (`EVIDENCE_STALE`), not a refusal | `freshnessState`, `EVIDENCE_STALE` | `RV-03`, `RV-04` |
| A proven mismatch → `REFUSE`: invalid signature, identity mismatch, failed delegation-hop signature, violated scope, denied policy | REFUSE branches | `RV-05`, `RV-06`, `RV-07`, `RV-08`, `RV-09` |
| Missing or unknown prerequisite → `NOT_EVALUABLE`, no effect, ask a person: unconfirmed provenance, incomplete chain, hop without an algorithm, unknown signature / identity / hop signature / scope / policy / freshness | NOT_EVALUABLE branches | `RV-10` … `RV-20`, `RV-23`, `RV-24` |
| Precedence: REFUSE → STALE → NOT_EVALUABLE → ALLOW | phase order | `RV-21`, `RV-22`, `RV-23` |
| The audit outcome vocabulary adds `STALE` and `NOT_EVALUABLE` beside `ALLOW` / `REFUSE` | `AUDIT_OUTCOMES`, `auditOutcome` | `test/wimse-receiver-verdict.test.mjs` |
| Only `ALLOW` carries an effect; `assertNoEffect` refuses an effect on any other state | `effectCount`, `assertNoEffect` | `RV-01` … `RV-24` |
| v0.5.0-draft: freshness window `[validFrom, validUntil)` (alias `notBefore`); `evaluatedAt < validFrom` → `NOT_YET_VALID` → `NOT_EVALUABLE` reason `NOT_YET_VALID`, no effect; start inclusive, end stays exclusive; malformed / inverted / empty / conflicting start → `FRESHNESS_UNKNOWN` | `freshnessState`, `normalizeFreshness` | `NB-01` … `NB-11` (receiver-v05) |
| v0.5.0-draft: optional `signatureEvidence` (raw or graded result, re-graded from its fields) sets `signature`; when both `signature` and `signatureEvidence` are given and disagree, an invalid signature refuses and any other conflict is `SIGNATURE_UNKNOWN` | `resolveSignatureEvidence`, `evaluateReceiverVerdict` | `SB-01` … `SB-10` (receiver-v05) |

## WIMSE `field_bindings` and `uses_remaining` — `src/wimse-field-bindings.js`

Source: `draft-ezell-wimse-delegation-interop-profile-03` §3.2.1 note (declarative
`field_bindings` extraction is tracked for -04) and the 31-case field_bindings
KAT proposal for `-04`; the AIMS use-bound discussion for `uses_remaining` (a
new attemptId starts a new attempt but does not create a new use).

| Rule | Code | Vector |
|---|---|---|
| RFC 6901 decode once in order; `~01` is the literal key `~1`; `~2`, trailing `~`, missing leading `/` → `invalid_pointer` | `decodePointer` | `FB-KAT-04`, `05`, `09`, `10`, `11` |
| Array index `0` or `[1-9][0-9]*`; `01`, `-`, non-numeric → `invalid_pointer`; out-of-range → absent | `resolvePointer` | `FB-KAT-08`, `12`, `13`, `14`, `15` |
| `""` is the whole document; `"/"` is the empty-key member | `decodePointer`, `resolvePointer` | `FB-KAT-06`, `07` |
| Traversal tokens `__proto__`, `constructor`, `prototype` after decoding, in pointers and leaf paths → `path_traversal_rejected` | traversal phase | `FB-KAT-16` … `18`, `29` |
| Every scalar leaf (including `null`) must be covered; `/items/0/amount` covers that index only | `iterLeafPaths`, closed-surface phase | `FB-KAT-19` … `23` |
| Bound `null` or absent key → `missing_bound_value`; `0` and `false` are values; a bound string is never trimmed | bound-value phase | `FB-KAT-02`, `03`, `27`, `28` |
| Whitespace-only (U+3000, U+00A0, tabs, newlines, empty) → `whitespace_only_missing` | `isWhitespaceOnly` | `FB-KAT-24` … `26`, `30` |
| Precedence `invalid_pointer` → `path_traversal_rejected` → `closed_surface_violation` → `missing_bound_value` → `whitespace_only_missing` → `authorized` | phase order | `FB-KAT-29` … `31` |
| Phase 0 (ossf/ai-ml-security #61, amep PR #335 / `336bfd56`): a manifest that is not an object, a `field_bindings` that is present but not an array, or a binding without a non-empty `constraint_key` → `invalid_manifest` before any pointer is decoded (never read as zero bindings) | phase 0 | `test/wimse-field-bindings.test.mjs` AMEP-equivalent order |
| `uses_remaining`: positive integer grants one use (returns the remainder); `0` → `REFUSE USES_EXHAUSTED` with re-approval required; anything else → `NOT_EVALUABLE` | `evaluateUsesRemaining` | `UR-01` … `UR-07` |

## NIST PQC transition guard — `src/pqc-transition-guard.js`

Source: NIST CSRC *Cryptographic Algorithm Transitions* timelines, last
updated 2026-12-30 (supersedes SP 800-131A transition guidance and IR 8547);
W3C VCWG *Quantum-Resistant Cryptosuites v1.0* (as of 2026-12-31: published WD
names ML-DSA-44 only, editor's draft adds ML-DSA-65);
`draft-ietf-jose-pq-composite-sigs-07` (2026-11-23). The operator checklist is
in [`PQC-TRANSITION-GUARD.md`](PQC-TRANSITION-GUARD.md).

| Rule | Code | Vector |
|---|---|---|
| EC under 384 bits (P-224, P-256, Ed25519, K-233, K-283, B-233, B-283) deprecated from 2026-12-30 | `classicalTransitionStatus` | `PQ-01`, `PQ-02` |
| After 2027-12-31 those curves are disallowed for signing / new key establishment; verifying is `LEGACY_USE_ONLY` | `classicalTransitionStatus` | `PQ-03`, `PQ-04`, `PQ-05` |
| Unknown use on a disallowed date fails closed | `USE_UNKNOWN_FAIL_CLOSED` | `PQ-06` |
| RSA and P-384+ deprecated after 2028-12-31, disallowed after 2032-12-31 | `classicalTransitionStatus` | `PQ-07` … `PQ-10` |
| Missing or unparsable evaluation instant → `UNKNOWN`; unknown label → `UNKNOWN` | `EVALUATED_AT_INVALID`, `ALGORITHM_UNKNOWN` | `PQ-11`, `PQ-12` |
| ML-DSA parameter-set pins: `ML_DSA_44` published WD, `ML_DSA_65` editor's draft only, `ML_DSA_87` not named | `PQC_ALGORITHM_PINS`, `cryptosuiteParameterScope` | `PQ-13`, `PQ-14` |
| JOSE composite `-07` keeps five algorithms; `ML-DSA-65-Ed25519` and `ML-DSA-87-Ed448` are `REMOVED_IN_DRAFT_07` | `classifyCompositeAlgorithm` | `CMP-01` … `CMP-08` |
| Composite signature is valid only when **both** component signatures are VALID; one INVALID leg makes it INVALID, an UNKNOWN or missing leg or unregistered label is NOT_EVALUABLE | `evaluateCompositeSignature` | `CV-01` … `CV-06` |
| Every delegation hop must show its signature algorithm; a missing label is not visible | `evaluateAlgorithmVisibility` | `VIS-01` … `VIS-03` |

### Reference documents — fixed references vs watched drafts (checked 2027-01-02)

| Document | Status | Dated / expires | Role | Code |
|---|---|---|---|---|
| **RFC 9964** — ML-DSA for JOSE and COSE (Standards Track) | published RFC | 2026-05 | **fixed reference**: alg names `ML-DSA-44/65/87`, AKP key type, 32-byte seed private key, empty `ctx` | `PQC_REFERENCE_DOCS.rfc9964` |
| `draft-ietf-cose-dilithium` | became RFC 9964 (rev 11, 2026-05-20); datatracker page resolves to RFC 9964; no post-RFC revision found on 2027-01-02 | — | watch only; not a second reference beside RFC 9964 | `PQC_REFERENCE_DOCS.coseDilithiumWatch` |
| `draft-ietf-jose-pq-composite-sigs-07` | Internet-Draft | 2026-11-23 / expires 2027-05-27 | watch only (JOSE/COSE composite) | `PQC_REFERENCE_DOCS.joseCompositeSigs07` |
| **RFC 10073** — Composite ML-DSA for X.509 | published RFC | 2026-11 | fixed reference (LAMPS profile) | `PQC_REFERENCE_DOCS.rfc10073` |
| **RFC 10082** — Composite ML-DSA for CMS | published RFC | 2026-11 | fixed reference (LAMPS profile) | `PQC_REFERENCE_DOCS.rfc10082` |

A deployment cites RFC 9964 for ML-DSA in JOSE/COSE, not the draft name. The
composite draft is tracked, not pinned as the reference: its labels and wire
format changed between `-06` and `-07` under unchanged `alg` names.

## ACVP / FIPS 203-tr1 / FIPS 204 input validation — `src/pqc-input-validation.js`

Source: FIPS 203 §7.2 (encapsulation key check), §7.3 (decapsulation input
check); FIPS 204 §3.6.2 (signature length) and Algorithm 8 / Algorithm 21
(hint decoding); ACVP `draft-celi-acvp-ml-kem-01` and
`draft-celi-acvp-ml-dsa-01` (2026-12-16; `FIPS203-tr1` / `FIPS204-tr1` test
revisions add key-check functions); ePrint 2026/3388 (Yuxiang Ji, 2026-12-15,
"Which Required Checks Can ACVP Detect?" — ACVP vector coverage can miss a
required check, so a negative input suite is kept beside the ACVP vectors).

| Check (standard text) | Code | Vector |
|---|---|---|
| ML-KEM encapsulation key length `384k + 32` | `validateMlKemEncapsulationKey` → `EK_LENGTH` | `MK-04`, `MK-05` |
| ML-KEM encapsulation key modulus check: every 12-bit value `< q` (3329) | `EK_MODULUS_RANGE` | `MK-02`, `MK-03`, boundary accept `MK-06` |
| ML-KEM decapsulation key length `768k + 96` and hash check `H(dk[384k : 768k+32]) == dk[768k+32 : 768k+64]` | `validateMlKemDecapsulationKey` → `DK_LENGTH`, `DK_HASH` | `MK-07`, `MK-08`, `MK-09` |
| ML-KEM ciphertext length `32(du·k + dv)` on every decapsulation | `validateMlKemCiphertext` → `CIPHERTEXT_LENGTH` | `MK-10`, `MK-11`, `MK-12` |
| ML-DSA signature length `λ/4 + ℓ·32·(1+bitlen(γ1−1)) + ω + k` | `validateMlDsaSignature` → `SIGNATURE_LENGTH` | `DS-04`, `DS-10` |
| ML-DSA norm bound `‖z‖∞ < γ1 − β` (strict; equality fails) | `NORM_BOUND` | `DS-02`, boundary accept `DS-03` |
| ML-DSA hint weight: cumulative hint counts never decrease and never exceed `ω` (Algorithm 21 line 4) | `HINT_WEIGHT` | `DS-06`, `DS-07` |
| ML-DSA hint ordering: indices strictly increase within a polynomial (Algorithm 21 line 9; CVE-2026-24850 repeated index) | `HINT_ORDERING` | `DS-05`, `DS-12` |
| ML-DSA hint padding: unused hint slots are zero (Algorithm 21 line 17) | `HINT_PADDING` | `DS-08` |
| Valid controls pass | all checks | `MK-01`, `MK-07`, `MK-12`, `DS-01`, `DS-03`, `DS-09`, `DS-11` |

These validators are input judgments only (no key generation, hashing of
messages or signature verification). A receipt can record `input_check_failed`
with the reason beside the ACVP result: a vector pass is not a complete
verification.

## W3C Agentproto handoff profile — `src/handoff-profile.js`, `schemas/handoff-profile-verdict.v1.schema.json`

Source: the W3C Agent Protocol Community Group thread "Worked example of
approval during an agent handoff" (`public-agentprotocol`, 2026-12-31) and the
15-case approver-authority candidate (`Agent-Authority-Conformance/
aps-conformance-suite` PR #318, `candidates/aeoess-approver-authority`). The
profile layer sits over the receiver-verdict core; v0.3.0 modules are
unchanged (v0.4.0, receiver-pinned requirements). Detail: [`HANDOFF-PROFILE.md`](HANDOFF-PROFILE.md).

| Rule | Code | Vector |
|---|---|---|
| `approver_id` missing / blank → `NOT_EVALUABLE` `approver_id_missing` | approver check | `HP-10`, `HP-11` |
| `approver_id` is an account other than the expected approver → `REFUSE` `approver_mismatch` | approver check | `HP-12` |
| `expected_approver_id` absent or empty → `NOT_EVALUABLE` `expected_approver_missing` | `normalizeExpected` | `HP-13`, `HP-14` |
| Required field missing on the approval side, the action side, or both → `NOT_EVALUABLE` `required_field_missing` | required-fields phase | `HP-15` … `HP-19` |
| Required field present on both sides but different → `REFUSE` `required_field_value_mismatch` | required-fields phase | `HP-20` |
| Receiver-pinned requirement table: `options.scenarios` (source `receiver`) or the built-in table (source `default`); every result carries `requirementTableSource` and `requirementTableDigest` (sha256 of the canonical resolved table) | `resolveRequirementTable`, `digestHandoffRequirementTable` | regression `next-pin` tests |
| Record `required_fields` is additive only: the effective list is the pinned list union record additions; a list that omits a pinned field (including `[]`) → `NOT_EVALUABLE` `required_fields_narrowed` (`narrowedFields`); `0` is a value | required-fields phase | `HP-21`, `HP-23`, `HP-24` |
| Unknown or absent scenario → `NOT_EVALUABLE` `scenario_unknown`, never a throw | `resolveScenario` | `HP-25`, `HP-26`, `HP-30` |
| Closed shape: unknown field at any level → `NOT_EVALUABLE` `unknown_field` with paths; `closed:false` reports and continues | `collectUnknownFields` | `HP-27` … `HP-29`, `HP-64` |
| `change_recorded_at` after `performed_at` on an exact clock → `REFUSE` `change_recorded_after_action` | `evaluateChangeOrder` | `HP-31` |
| Same-second change with no sequence, an unparsable time, or no dispatch instant → `NOT_EVALUABLE` `change_order_not_proven` | `orderInstants` | `HP-32`, `HP-34`, `HP-37`, `HP-39`, `HP-40` |
| Same-second change ordered by `change_sequence` vs `action.sequence` | `orderInstants` | `HP-03`, `HP-33`, `HP-36` |
| Clock basis must be proven `exact`; omitted / `interval_straddle` / `holder_only` / unknown → `NOT_EVALUABLE` `clock_basis_not_proven` | clock-basis phase | `HP-36`, regression `next-pin` tests |
| `change_recorded_at` null/blank → `NOT_EVALUABLE` `change_record_missing`; nothing performed falls back to `checked_at` | `evaluateChangeOrder` | `HP-35`, `HP-38` |
| `options.revocationPolicy` (default `strict` = `at_dispatch`), revoked before dispatch → `REFUSE` `authority_revoked_before_dispatch` | `evaluateAuthorityAtDispatch` | `HP-41`, `HP-44` |
| `options.revocationPolicy: at_approval` → checked at approval only; record `revocation_policy` / `authority_checked_at` never select the policy | `resolveReceiverRevocationPolicy` | `HP-05`, `HP-06` |
| `options.recordRevocationPolicy: refuse` and a record carrying its own `revocation_policy` → `NOT_EVALUABLE` `revocation_policy_self_issued` | `evaluate` | regression `next-pin` tests |
| Same-second revocation without a sequence → `NOT_EVALUABLE` `authority_order_not_proven`; dispatch instant missing → `dispatch_instant_missing` | `evaluateAuthorityAtDispatch` | `HP-42`, `HP-46`, `HP-48` |
| Unattributed later approval with different content → `HOLD_RECONFIRM` `conflicting_unattributed_approval`; reconfirmation resolves it | governing-approval selection | `HP-49` … `HP-51`, `HP-55` … `HP-57` |
| Later approval from the expected approver supersedes; a known non-expected approver cannot replace | governing-approval selection | `HP-52` … `HP-54` |
| Precedence `REFUSE` > `HOLD_RECONFIRM` > `NOT_EVALUABLE` > `ALLOW`; only `ALLOW` carries an effect | `finish`, `assertNoHandoffEffect` | `HP-58` … `HP-60` |
| Malformed records never throw: `scenario_unknown`, and `evaluation_error` on a throwing getter | `evaluateHandoffProfile` catch | `HP-61` … `HP-63` |

## ITU-T FG-TIDA WG2 two-level verdict — `src/two-level-verdict.js`, `schemas/two-level-verdict.v1.schema.json`

Source: ITU-T FG-TIDA WG2 D3/D5 discussion (Ren Min, Lei Gao, Siefollah
AslanI; 2026-12-31 23:21–23:55 KST), answered 2027-01-02. One label such as
"INCONCLUSIVE (indeterminate)" mixes two questions; the conformance verdict and
the enforcement decision are reported apart. Detail: [`TWO-LEVEL-VERDICT.md`](TWO-LEVEL-VERDICT.md).

| Rule | Code | Vector |
|---|---|---|
| `final_verdict` is a bare token: `PASS` / `FAIL` / `INCONCLUSIVE`; a parenthesised or padded value is not a verdict (`final_verdict: null`, `bare_final_verdict: false`) | `classifyFinalVerdict` | `annotated-verdict-rejected`, `padded-verdict-rejected` |
| `FAIL` → `block` (default) | `toEnforcementDecision` | `AO-1-fail-blocks` |
| `PASS` → `permit` (only `permit` carries an effect) | `toEnforcementDecision` | `AO-2-pass-permits` |
| `INCONCLUSIVE` → `indeterminate` and nothing else | `toEnforcementDecision` (`inconclusive_fixed_indeterminate`) | `AO-3-inconclusive-indeterminate` |
| `indeterminate` is not `permit`: `assertNotPermit` refuses `permit`, `assertPermit` refuses `indeterminate`; only the five exact decisions are accepted | `isPermit`, `assertPermit`, `assertNotPermit` | guards test |
| A record's `requested_decision` / `enforcement_decision` never selects the decision; a differing request is rejected | `toEnforcementDecision` | `inconclusive-record-cannot-request-permit`, `pass-record-cannot-request-block` |
| Receiver `failDecisionByReason`: `FAIL` maps to `remediate` / `escalate` / `block`; a mapping to `permit`, `indeterminate` or an unknown value fails closed to `block` | `toEnforcementDecision` | `fail-remediable-by-receiver-map`, `fail-escalate-by-receiver-map`, `fail-mapping-to-permit-rejected`, `fail-mapping-to-indeterminate-rejected`, `fail-mapping-to-unknown-rejected` |
| Unknown or missing `final_verdict` fails closed to `indeterminate` | `classifyFinalVerdict` | `unknown-verdict-fails-closed`, `missing-verdict-fails-closed` |
| A recorded reason is a claim the evidence can contradict: `checkReasonSupport` → `REASON_SUPPORTED` / `REASON_NOT_SUPPORTED` / `REASON_NOT_EVALUABLE`; `reason_rules` is the fixture's own reason list (`all` / `any` claims over evidence fields) | `checkReasonSupport` | reason-support rows, incl. `F-original-reason-supported`, `TA-original-reason-supported` |
| Lei negative control: `F` and `T-A` are both `indeterminate`; swapping their `no_reliance_reason` values keeps the decision `indeterminate` and fails both records (`REASON_NOT_SUPPORTED`, `record_valid: false`) | `evaluateTwoLevelVerdict` | `F-swapped-reason-not-supported`, `TA-swapped-reason-not-supported` |
| `record_valid` requires a bare verdict and a supported recorded reason; the decision is unaffected by reason support | `evaluateTwoLevelVerdict` | reason-support rows |

## pqaudit evidence binding — `src/evidence-binding.js`, `schemas/evidence-binding.v1.schema.json`

Source: comparison with pqaudit 1.1.0 CBOM / SARIF output (`techwithshadab/pqaudit`
PR #70, 2027-01-01/02). CBOM `evidence.occurrences` names location / line /
source but not the digest of the scanned bytes, the rule set digest, the tool
revision or the scanned revision; this module is the reference implementation
of that proposed addition. Detail: [`EVIDENCE-BINDING.md`](EVIDENCE-BINDING.md).

| Rule | Code | Vector |
|---|---|---|
| Covered bytes: lines `lineStart`..`lineEnd` (1-based inclusive) joined with `\n` plus one trailing `\n`; CRLF normalized to LF; a trailing newline at EOF adds no line | `lineRangeDigest` | normalization example, `crlf-source-normalizes-to-lf`, `no-trailing-newline-source` |
| `path` is a POSIX relative path (no leading `/`, no `.` / `..` segment, no backslash, no drive letter) | `isPosixRelativePath` | `input-path-absolute`, `input-path-traversal` |
| Exact bytes and pinned rule-set digest and tool revision → `BOUND` | `gradeEvidenceOccurrence` | `bound-lines-1-2`, `bound-single-line-3-3` |
| One byte changed in the covered range → `DIGEST_MISMATCH` (`range_digest_mismatch`) | `gradeEvidenceOccurrence` | `one-byte-tamper-line-2` |
| Line range outside the source → `RANGE_OUT_OF_BOUNDS` (`line_start_past_eof` / `line_end_past_eof`) | `gradeEvidenceOccurrence` | `range-end-past-eof`, `range-start-past-eof` |
| `ruleSetDigest` or `toolRevision` missing, no pin supplied, or unequal to the pin → `RULE_REVISION_UNPINNED` | `gradeEvidenceOccurrence` | `rule-set-digest-missing`, `tool-revision-missing`, `rule-set-digest-not-pinned`, `tool-revision-not-pinned`, `no-pin-supplied` |
| Insufficient or malformed input → `NOT_EVALUABLE`; only `BOUND` has `bound: true` | `gradeEvidenceOccurrence` | `pin-incomplete`, `input-range-zero-start`, `input-sha-malformed`, `input-source-unavailable`, `input-source-path-mismatch` |
| Rule set digest = sha256 of the canonical rule-set JSON (sorted keys, `undefined` dropped) | `digestRuleSet` | `digestRuleSet` test |

## Verifiable Abstention receipt draft v3.1.0 — `src/signature-evidence.js`, `schemas/signature-evidence.v1.schema.json`

Source: the Verifiable Abstention and Evidence Binding receipt draft,
`v3.1.0-draft` (2027-01-01). v3.1.0 added the signature rules and the error
names `InvalidSignature`, `ATTESTATION_SIGNATURE_INVALID` and
`ATTESTATION_NOT_YET_VALID` after four negative inputs (V42 wrong signer
receipt, V43 high-s receipt, V44 wrong signer attestation, V45 high-s
attestation) were accepted by a checker that looked only at signature length.
"Length is not verification": low-s is a separate rule because the high-s form
of a valid signature recovers to the same address (EIP-2). Detail:
[`SIGNATURE-EVIDENCE.md`](SIGNATURE-EVIDENCE.md).

| Rule | Code | Vector |
|---|---|---|
| 65-byte signature body (130 hex digits, optional `0x`, no whitespace); any other length or non-hex → `INVALID` `SIGNATURE_LENGTH` | `gradeSignatureEvidence` | `SE-10` … `SE-12` |
| `r`, `s` in `[1, n - 1]`; zero or `>= n` → `INVALID` `SIGNATURE_ZERO_RS` | `gradeSignatureEvidence` | `SE-13` … `SE-16` |
| Low-s (`s <= n / 2`); `s > n / 2` → `INVALID` `SIGNATURE_HIGH_S` (before recovery) | `gradeSignatureEvidence` | `SE-06`, `SE-08` |
| `v` in `{0, 1, 27, 28}` (27/28 are the same id minus 27); otherwise `INVALID` `SIGNATURE_V_RANGE` | `gradeSignatureEvidence` | `SE-17`, `SE-18` |
| Recovery `Q = r^-1 (s R − z G)`, `address = keccak256(X ‖ Y)[12..32)`; `r` not a curve x coordinate → `INVALID` `SIGNATURE_RECOVERY_FAILED` | `recoverAddressFromParts`, `keccak256` | `SE-19` |
| Recovered address ≠ expected signer → `INVALID` `SIGNATURE_SIGNER_MISMATCH` (V42 / V44 shape) | `gradeSignatureEvidence` | `SE-05`, `SE-07`, `SE-09` |
| Insufficient input (digest not 32 bytes, signer not 20 bytes, signature absent, unknown role, non-object) → `UNKNOWN`; only `VALID` has `valid: true` | `gradeSignatureEvidence` | `SE-20` … `SE-27` |
| Error names: receipt `InvalidSignature`, attestation `ATTESTATION_SIGNATURE_INVALID` in `ercLabel` (INVALID only) | `SIGNATURE_ERROR_LABEL`, `ercLabel` | `SE-05` … `SE-19` |
| `ATTESTATION_NOT_YET_VALID` window → receiver freshness `NOT_YET_VALID` → `NOT_EVALUABLE` | `freshnessState` (wimse-receiver-verdict) | `NB-01`, `NB-04` |

## x402 discovery records and MCP tool identity — `src/x402-discovery.js`

Source: x402 specification v2 §8.1–§8.3 after `x402-foundation/x402` PR #5011
head `3b922d9` ("docs(specs): clarify discovery type, identity cut, and field
limits"), which brings the sections up to the TypeScript, Go and Python SDKs.

| Rule | Code | Test (`test/x402-discovery.test.mjs`) |
|---|---|---|
| MCP identity = (`resource` cut at the FIRST `#`, `extensions.bazaar.info.input.toolName`); the stored `resource` stays intact | `mcpToolIdentity`, `cutResourceAtFirstHash` | the MCP identity cuts at the FIRST # — `url#tool#tool` → `url` (not `url#tool`) |
| No normalization (trailing slash, case, percent-encoding, default port, query) | `mcpToolIdentity`, `sameMcpToolIdentity` | no normalization of scheme, host, path, query or port |
| Tool name only from the extension; the fragment carries no meaning | `mcpToolIdentity` | the fragment is not the tool name; missing toolName is not read from the fragment |
| `type` is open-ended (`http`, `mcp`); an unknown type is never a rejection | `isRecognizedResourceType`, `evaluateDiscoveryRecord` | type is open-ended — an unknown type is not rejected |
| Unknown members ignored | `evaluateDiscoveryRecord` | unknown members are ignored |
| `serviceName` ≤32 printable ASCII, `tags` ≤5 × ≤32, `iconUrl` ≤2048 absolute http/https — soft-drop, not reject | `evaluateDiscoveryRecord` | descriptive fields soft-drop at the ResourceInfo limits |
| §8.1 list: `pagination.limit` 1–100, `offset` ≥0, `total` ≥ entries | `evaluateDiscoveryResponse` | §8.1 list: pagination limit 1–100, offset, total |
| §8.2 search: pagination absent/null is fine; when an object `pagination.limit` equals the entries in `resources`, `cursor` string or null | `evaluateDiscoveryResponse` | §8.2 search: pagination.limit equals the entries in resources, or is absent/null |

## Retry safety — `src/retry-safety.js`

Source issues: hyperswitch #15878, blnkfinance/blnk #569, stripe/ai #402,
Formance #2542, Rafiki #4041.

| Rule | Code | Test (`test/retry-safety.test.mjs`) |
|---|---|---|
| Timeout / 5xx / rate-race → INDETERMINATE → `HOLD_RECONCILE`, never `ALLOW_RETRY` and never `FAILED` | `evaluateRetrySafety`, `isProvenFailure` | HS #15878; INDETERMINATE is never FAILED |
| A held outcome never routes to the next account or PSP | `REROUTE_AFTER_HOLD_DENIED` | rule 3 |
| Same idempotency key required; missing or mismatched → `DENY` | `IDEMPOTENCY_KEY_MISSING`, `IDEMPOTENCY_KEY_MISMATCH` | a different or missing idempotency key is denied |
| Duplicate reference → `REUSE_RESULT`, 409 (not 500) | `DUPLICATE_REFERENCE_REUSE` | blnk #569 |
| Duplicate success response or stored result → `REUSE_RESULT` | `PRIOR_RESULT_REUSED` | a duplicate success response returns the stored result |
| Only an explicit decline with nothing possibly charged → `ALLOW_RETRY` | `EXPLICIT_DECLINE_RETRYABLE` | only an explicit decline … permits a retry |

## Reservation settlement — `src/reservation-settlement.js`

Source issues: Interledger Rafiki #4041 (partial send, grant rollover) and
TigerBeetle two-phase transfers (pending → post partial / void / timeout).

| Rule | Code | Test (`test/reservation-settlement.test.mjs`) |
|---|---|---|
| Partial capture stays spent after a failure; a new reserve sees the reduced grant | `CAPTURE`, `FAIL` | Rafiki #4041 (a) |
| A capture naming another interval is `INTERVAL_CROSS`; spend is never re-attributed | `INTERVAL_MISMATCH` | Rafiki #4041 (b) |
| The grant is not reset at an interval boundary | `GRANT_EXCEEDED` | a failure in the previous interval does not reset the next interval's start value |
| A second release or a release above the remainder → `DOUBLE_RELEASE` | `RELEASE_EXCEEDS_RESERVED` | double release is rejected |
| A capture after expiry → `HOLD_RECONCILE` | `LATE_POST_AFTER_EXPIRY` | a capture after TTL expiry is HOLD_RECONCILE |
| A capture above the reserved amount or a reserve above the grant → `OVER_LIMIT` | `CAPTURE_EXCEEDS_RESERVED`, `GRANT_EXCEEDED` | a capture above the reserved amount is OVER_LIMIT |

## CFRG concrete hybrid KEMs — `src/cfrg-hybrid-kems-04.js`

Source: `draft-irtf-cfrg-concrete-hybrid-kems-04` (2026-07-06, expires
2027-01-07), sections 3–4 and Appendix B, with the CG framework and
`C2PRICombiner` definitions in `draft-irtf-cfrg-hybrid-kems-12` §5.1.3 and
§5.5. Datatracker revision check on 2027-01-02: rev=04, expiry
2027-01-07T22:17:06Z, no -05 in the archive (HTTP 404).

| Rule | Code | Vector / Test |
|---|---|---|
| Revision pin names draft-04, dated 2026-07-06, expires 2027-01-07, framework -12, `C2PRICombiner` | `DRAFT_REVISION_PIN`, `verifyRevisionPin` | `PINNED` at 2027-01-02; `EXPIRED` from 2027-01-07 (fail-closed at day granularity); `REVISION_SUPERSEDED` when datatracker shows another revision; mutated pin → `PIN_MISMATCH` |
| Label is the byte string of the name: `MLKEM768-P256`, `MLKEM768-X25519` = `\.//^\` (hex `5c2e2f2f5e5c`), `MLKEM1024-P384` | `HYBRID_KEM_INSTANCES`, `checkCombinerLabel` | `vectors/cfrg-hybrid-kems-04.v1.json` instances; wrong text, wrong hex, odd/non-hex, label≠hex → `LABEL_MISMATCH` |
| CG framework uses `C2PRICombiner`: `ss_PQ ‖ ss_T ‖ ct_T ‖ ek_T ‖ label`; `ct_PQ` and `ek_PQ` are not inputs; label is last | `C2PRI_COMBINER_INPUT_ORDER`, `checkCombinerInputOrder` | 207 / 134 / 288 input bytes; swapped PQ/T, PQ public values present, label not last, `UniversalCombiner` → `ORDER_MISMATCH` |
| Public values are `(PQ, T)` concatenations: `ek = ek_PQ ‖ ek_T`, `ct = ct_PQ ‖ ct_T`; T is uncompressed SEC1 `0x04‖X‖Y` (P-256 65 B, P-384 97 B) or 32 opaque bytes (X25519); `dk = seed` (Ndk = Nseed = 32) | `checkKeyEncoding`, `verifyVectorRow` | all 30 Appendix B rows → `ENCODING_MATCH`; reversed claim, baseline/compressed point, truncation, all-zero X25519 key, dk ≠ seed → `ENCODING_MISMATCH` |
