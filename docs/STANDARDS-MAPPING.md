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
