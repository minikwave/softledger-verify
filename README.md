# softledger-verify

**Verification primitives for agent payments.** Dependency-free, offline, deterministic.

Part of Blockwave Labs' SoftLedger open-core — the verification layer behind
**The corporate card for AI agents**: spend limits, approvals, and stablecoin
settlement in one API.

> **AI-assisted:** This package was drafted with AI assistance and reviewed by a
> human maintainer before publication.

- **License:** Apache-2.0 (patent grant included)
- **Runtime:** Node.js 20+ (ESM), **zero dependencies**
- **No network, no chain client, no signer, no key material.** Every function is
  pure and takes an observation or a record as input.

## What is in this package

| Module | Import path | What it decides |
|---|---|---|
| x402 settlement reference | `@softledgers/verify/x402-settlement` | How a SettleResponse reference grades: `accepted` / `unknown` / `malformed` / `none`, with whitespace-only kept distinct from the empty string |
| x402 payTo readiness | `@softledgers/verify/x402-payto` | Whether the payTo recipient can actually receive the settlement asset, and whether a payout reached payTo instead of another account |
| WIMSE attempt receipts | `@softledgers/verify/wimse-attempt` | `attemptId` idempotency, `unknown = HOLD_RECONCILE`, `withdrawn/expired = FINAL_DECLINE`, late re-presentation on the same record |
| W3C NOT_EVALUABLE | `@softledgers/verify/w3c-not-evaluable` | Whether an authority order can be evaluated at all; conflicts fail closed with **no** choice |
| CFRG ML-DSA context | `@softledgers/verify/cfrg-mldsa-context` | Omitted vs explicit-empty context as **different cases**; label vs implementation checks |
| SoftLedger finality | `@softledgers/verify/softledger-finality` | The finality state machine where `INDETERMINATE` is not `FAILED` |
| Block snapshot | `@softledgers/verify/block-snapshot` | One verdict reads one `{blockNumber, blockHash, stateTime}`: mixed state time or block identity is `STATE_TIME_MISMATCH`, an untagged read is `STATE_TIME_UNPINNED`; a reorg becomes a preserved amendment |
| Settlement asset descriptor | `@softledgers/verify/settlement-asset` | Which asset settles a payment: only `officiality: "OFFICIAL"` can be settled; `TEST` and `UNOFFICIAL` are `SETTLEMENT_ASSET_UNAVAILABLE` (HOLD) |
| Cross-chain receipt | `@softledgers/verify/cross-chain-receipt` | One payment event across an execution leg, an optional settlement record and an optional anchor on an evidence chain: `SETTLED` only when an official asset leg is accepted and final and the optional anchor matches; `RECONCILED` without an anchor; everything else `HOLD`, never a bridge claim |

Every module ships with JSON test vectors under `vectors/` and a JSON Schema
under `schemas/` where a record shape is defined.

The last three modules were added in Step 2 (engine integration): a block
snapshot pins every state read to one block, the settlement asset descriptor
blocks test assets from being called settled, and `CrossChainReceiptV1` binds
the chain that executed a payment to the optional chain that records evidence
for it without claiming that an asset moved between chains.

Only the finality state machine is adapted from an existing SoftLedger Engine
module (`finality.ts`). The four verification modules are new reference
implementations written directly against the public standard texts, because
those checks did not exist in the engine yet. All of them are offline: the
caller supplies the observation or record, and the library returns a verdict.

## Quick check

No install, no account, no network:

```bash
node --test test/*.test.mjs
```

## Usage

### x402 settlement reference (section 5.3.3)

```js
import {
  evaluateSettlementReference,
  classifyTransaction,
} from "@softledgers/verify/x402-settlement";

// " " is blank, not empty. A pending response without a carried
// transaction is held malformed — it is never graded pending or settled.
const held = evaluateSettlementReference({
  response: {
    success: false,
    errorReason: "settlement_pending",
    transaction: " ",
    network: "solana:mainnet",
  },
});
// held.outcome === "pending"
// held.referenceGrade === "malformed"
// held.gradeReason === "settlement_pending_without_transaction"
// held.hold === true

classifyTransaction("");   // "EMPTY"
classifyTransaction(" ");  // "BLANK"
```

The grader follows section 5.3.3 rule by rule: outcome first, closed set of
reference types, no normalization (no trim, no lowercase, no padding), byte
equality between `reference.value` and `transaction`, and `hold` on every
malformed verdict.

Known canonical forms for `tx_hash`:

| Network family | Canonical form |
|---|---|
| `eip155` | `0x` followed by 64 hex characters, compared byte-for-byte |
| `solana` | 64-byte signature encoded in base58 |
| `hedera` | mirror-node transaction id `payer-seconds-nanos` |

Caller-defined bindings for `commitment` (`scheme`), `clearing_digest`
(`algorithm`) and `psp_reference` (`issuer`) are passed as `knownSchemes`,
`knownAlgorithms` and `knownIssuers` regex maps. An unrecognized or missing
qualifier grades `unknown`, never `accepted`.

### x402 payTo readiness

```js
import { evaluatePayToReadiness } from "@softledgers/verify/x402-payto";

const readiness = evaluatePayToReadiness({
  chain: "solana",
  address: "oDdwcvmGkByrnWcuDb7FNscvrfWPpiHNnUiKjWpuUPPx",
  configured: true,
  expectedMint: "Fcf1Edq7s9bkvVYFM1Yaq7omwhqd66qPkCD7DBXBmz3M",
  observed: {
    ata: {
      exists: true,
      owner: "oDdwcvmGkByrnWcuDb7FNscvrfWPpiHNnUiKjWpuUPPx",
      mint: "Fcf1Edq7s9bkvVYFM1Yaq7omwhqd66qPkCD7DBXBmz3M",
      frozen: false,
    },
  },
});
// readiness.ready === true -> readiness.decision === "PROCEED"
// any other state          -> readiness.decision === "ASK"
```

A missing observation is **not** ready. A frozen, mis-owned, mis-minted or
missing token account holds the decision at `ASK`. `classifyPayoutDestination`
reports `payout_redirected` when a transfer reached an account other than
payTo, even for the right amount.

### WIMSE attempt receipts

```js
import { AttemptLedger } from "@softledgers/verify/wimse-attempt";

const ledger = new AttemptLedger();
const held = ledger.present({
  attemptId: "att-1",
  presentationId: "pres-1",
  nonce: "nonce-1",
  authority: "unknown",
  approval: {
    occurrenceId: "order-42",
    termsHash: "sha256:5c1e0d8a7b6f4e2d9a3c",
    issuedAt: "2026-12-30T00:00:00Z",
    validUntil: "2026-12-31T00:00:00Z",
  },
});
// held.resolution === "HOLD_RECONCILE"
// held.hold === true, held.noBuyerReask === true, held.useCount === 0

// After reconciliation:
const committed = ledger.resolve("att-1", { outcome: "COMMITTED" });
// committed.resolution === "COMMITTED", useCount === 1, effectCount === 1

// A second nonce on the same attempt is one attempt, two presentations:
const late = ledger.present({ /* same attemptId, new nonce, authority: "confirmed" */ });
// late.disposition === "late", late.useCount === 1 — no second effect
```

Receipts follow `schemas/wimse-attempt-receipt.v1.schema.json`:
`COMMITTED` always carries exactly one use and one effect; `HOLD_RECONCILE`
and `FINAL_DECLINE` carry none; `validUntil` cannot be extended by re-signing;
`issuedAt` is immutable.

### W3C NOT_EVALUABLE

```js
import { evaluateAuthorityOrder } from "@softledgers/verify/w3c-not-evaluable";

const result = evaluateAuthorityOrder({
  grantId: "grant-1",
  verifierIdentity: "verifier-a",
  records: [
    { grantId: "grant-1", verifierIdentity: "verifier-a", epoch: "e1", sequence: 1,
      contentHash: "h1", decision: "ALLOW", appliedAt: "2026-12-30T00:00:01Z" },
    { grantId: "grant-1", verifierIdentity: "verifier-a", epoch: "e2", sequence: 1,
      contentHash: "h2", decision: "DENY", appliedAt: "2026-12-30T00:00:02Z" },
  ],
});
// No transition record between epochs e1 and e2:
// result.verdict === "NOT_EVALUABLE"
// result.reason === "EPOCH_GAP"
// result.choose === null, result.decision === null
```

Fail-closed cases: `ORDER_CONFLICT`, `SAME_SEQUENCE_DIFFERENT_CONTENT`,
`EPOCH_GAP`, `AUTHORITY_INSTANT_UNSPECIFIED` (reliance mode only),
`AUTHORITY_EVIDENCE_ABSENT`, `EVIDENCE_SCOPE_MISMATCH`,
`SEQUENCE_SCOPE_INVALID`. A `NOT_EVALUABLE` verdict never chooses a record and
never calls anyone a failure on the strength of the disagreement.

`authorityEffectiveAt` is never read in conformance mode: adding, changing or
removing it leaves the verdict identical (`vectors/w3c-not-evaluable.v1.json`,
`invariance`).

### CFRG ML-DSA context

```js
import {
  joinByInputId,
  joinByCase,
  buildRunReport,
  assessSignatureLabel,
} from "@softledgers/verify/cfrg-mldsa-context";

// Joining on inputId alone collapses omitted and explicit-empty rows.
const collapsed = joinByInputId(selectedRows, runnerRows); // 10 rows
const distinct = joinByCase(selectedRows, runnerRows);     // 7 rows
const report = buildRunReport(runnerRows);                 // pooled counts here only

assessSignatureLabel({
  label: "ML-DSA-65",
  parameterSet: "ML_DSA_65",
  implementationVersion: "UNKNOWN",
  contextMode: "OMITTED",
  verifiedByVector: false,
});
// status === "REPORTED_ONLY", verified === false
```

### SoftLedger finality

```js
import { canTransitionFinality, isIndeterminateFinality } from "@softledgers/verify/softledger-finality";

canTransitionFinality("INDETERMINATE", "CAPTURED"); // true — resolved by lookup
isIndeterminateFinality("INDETERMINATE");           // true — not a failure
canTransitionFinality("SETTLED", "FAILED");         // false
```

## Test vectors

| File | Contents |
|---|---|
| `vectors/x402-settlement-reference.v1.json` | 12 settlement reference rows: 6 grounded in the section 5.3.3 text and section 9 MUST, 6 marked `pending_clarification` for a network validity rule the spec does not yet state |
| `vectors/x402-payto-readiness.v1.json` | 17 readiness states (eip155, solana, algorand) + 4 payout destination classifications |
| `vectors/wimse-attempt-receipt.v1.json` | 9 attempt scripts, 23 steps: unknown-hold, withdrawn/expired final, retry-same, two-nonce-late, occurrence/terms mismatch, validity extension, hold-then-resolve |
| `vectors/w3c-not-evaluable.v1.json` | 11 NOT_EVALUABLE / EVALUATED verdicts + a 3-variant invariance group |
| `vectors/cfrg-ml-dsa-context.v1.json` | 51 selected rows and 16 restricted-runner rows (case metadata from the public verification-vector selection): 10 → 7 join difference, 3 collapsed pairs, label checks |
| `vectors/block-snapshot.v1.json` | A pinned block header, 6 state-read tags (mismatch, unpinned, matching) and 3 reorg amendments |
| `vectors/settlement-asset-descriptor.v1.json` | 5 descriptors: OFFICIAL ready, TEST and UNOFFICIAL unavailable, two invalid shapes |
| `vectors/cross-chain-receipt.v1.json` | Base receipt plus 14 variants: RECONCILED without anchor, SETTLED with a matching anchor, TEST asset / anchor mismatch / non-canonical / short depth / INDETERMINATE / pending settlement / not-accepted reference HOLD, FAILED finality fails, forbidden claims NOT_EVALUABLE |

Vector provenance notes are inside each file. No key material or signature
bytes are included.

## What stays closed

This package is the open-core **verification layer only**. The corporate card
and account orchestration, the limit and risk policy engine, the multi-tenant
settlement dashboard, tax and ERP connectors, customer data, environment
variables, internal URLs and keys are not part of this repository. See
[`docs/PRIVATE-RETAINED.md`](docs/PRIVATE-RETAINED.md).

## Standards mapping

The exact rule-to-code mapping is in
[`docs/STANDARDS-MAPPING.md`](docs/STANDARDS-MAPPING.md). In short:

- x402 specification v2 section 5.3.3 (Settlement Reference) and section 9
  (`settlement_pending`) — PR #4913 head `e3dc7aaa`; 12-row public hardening
  packet adapted to the section 5.3.3 vocabulary.
- WIMSE AIMS working-list discussion on human approval retries, unresolved
  outcomes and late presentations (issue #196, PO-84 issuer checks).
- W3C AI Agent Protocol Community Group conformance discussion on mid-task
  halts and authority order.
- IRTF CFRG draft-irtf-cfrg-cryptography-specification-03 verification-vector
  selection, runner pin `59291f9cd8df8df3f476e75dbf7c31d865abaab0`.

## Naming and license

Apache-2.0. SoftLedger is not affiliated with SoftLedger Inc.
(softledger.com). The public npm scope is `@softledgers`.

Security reports: see [`SECURITY.md`](SECURITY.md).
