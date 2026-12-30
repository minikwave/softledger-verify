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
| MPP expected recipient binding | `@softledgers/verify/mpp-binding` | Whether the recipient a challenge presents is expected for a client with no person in the loop: records keyed by `(realm, paymentMethod, network)`, method-specific state comparison (a proxy implementation swap changes a storage slot, not the code), `NOT_EVALUABLE` for an uncompleted check, and first-payment policies that require a published record to **name** the recipient |
| NTI revocation promptness | `@softledgers/verify/nti-revocation-promptness` | `nti.revocation.promptness/1`: the verifier's `received_at` → `applied_at` delay against `delay_bound` (`delay_bound_source` profile-named / deployment-named / unnamed), evaluated only where ordering is established, with an explicit `clock_basis`; `promptness_verdict` sits beside `application_verdict`; missing times or a negative delay are `NOT_EVALUABLE` (never zero), at-bound is within, and an unnamed bound is at most `ALLOW_CONDITIONAL` |
| WIMSE attempt receipts | `@softledgers/verify/wimse-attempt` | `attemptId` idempotency, `unknown = HOLD_RECONCILE`, `withdrawn/expired = FINAL_DECLINE`, late re-presentation on the same record |
| W3C NOT_EVALUABLE | `@softledgers/verify/w3c-not-evaluable` | Whether an authority order can be evaluated at all; conflicts fail closed with **no** choice |
| CFRG ML-DSA context | `@softledgers/verify/cfrg-mldsa-context` | Omitted vs explicit-empty context as **different cases**; label vs implementation checks |
| SoftLedger finality | `@softledgers/verify/softledger-finality` | The finality state machine where `INDETERMINATE` is not `FAILED` |
| Block snapshot | `@softledgers/verify/block-snapshot` | One verdict reads one `{blockNumber, blockHash, stateTime}`: mixed state time or block identity is `STATE_TIME_MISMATCH`, an untagged read is `STATE_TIME_UNPINNED`; a reorg becomes a preserved amendment. An end-of-block storage anchor is block N+1 with `txIndex` 0 and fails closed (`NEXT_BLOCK_UNAVAILABLE`) when N+1 is not available |
| Settlement asset descriptor | `@softledgers/verify/settlement-asset` | Which asset settles a payment: only `officiality: "OFFICIAL"` can be settled; `TEST` and `UNOFFICIAL` are `SETTLEMENT_ASSET_UNAVAILABLE` (HOLD) |
| Cross-chain receipt | `@softledgers/verify/cross-chain-receipt` | One payment event across an execution leg, an optional settlement record and an optional anchor on an evidence chain: `SETTLED` only when an official asset leg is accepted and final and the optional anchor matches; `RECONCILED` without an anchor; everything else `HOLD`, never a bridge claim |
| Bounded wait | `@softledgers/verify/bounded-wait` | A counting permit pool whose waiters always carry a positive finite `timeoutMs`: a saturated pool answers `TIMEOUT` after the bound, a rejected precheck consumes no permit, and cleanup is awaited before the permit is released |

Every module ships with JSON test vectors under `vectors/` and a JSON Schema
under `schemas/` where a record shape is defined.

The last three modules were added in Step 2 (engine integration): a block
snapshot pins every state read to one block, the settlement asset descriptor
blocks test assets from being called settled, and `CrossChainReceiptV1` binds
the chain that executed a payment to the optional chain that records evidence
for it without claiming that an asset moved between chains.

Version 0.2.0 adds three modules and one guard. `mpp-binding` turns the
expected-recipient discussion in the MPP core draft into an offline decision.
`nti-revocation-promptness` implements the separate, versioned
`nti.revocation.promptness/1` profile with the ordering prerequisite.
`bounded-wait` makes the no-unbounded-wait and cleanup-before-release rules
explicit. `block-snapshot` gains the end-of-block N+1 anchor guard (block N's
end-of-block storage is anchored on block N+1 at `txIndex` 0, never on block N
at `txIndex` 0).

Version 0.2.1 adds three record fields to the `nti.revocation.promptness/1`
verdict: `delay_bound_source` (profile-named, deployment-named, or unnamed),
`clock_basis` (verifier_reported or independently_witnessed, with the
verifier-reported caveat kept in the record), and `promptness_verdict` beside
`application_verdict`. An unnamed bound is never applied and stays at most
`ALLOW_CONDITIONAL`; a bound supplied with no declared source is recorded as
deployment-named. At-bound is within (inclusive), and a negative delay is
`NOT_EVALUABLE`.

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

### MPP expected recipient binding

```js
import {
  evaluateExpectedRecipient,
  createRecipientRecord,
} from "@softledgers/verify/mpp-binding";

const record = createRecipientRecord({
  realm: "https://merchant.example",
  paymentMethod: "evm-charge",
  network: "eip155:8453",
  recipient: "0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a",
  methodSpecificState: { codeHash: "0xaaaa", implementation: "0x1111" },
  recordedAt: "2026-12-29T10:00:00Z",
});

const verdict = evaluateExpectedRecipient({
  realm: "https://merchant.example",
  paymentMethod: "evm-charge",
  network: "eip155:8453",
  recipient: "0x2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a",
  priorRecords: [record],
  methodState: {
    completed: true,
    value: { codeHash: "0xaaaa", implementation: "0x2222" },
  },
  publishedBindings: { completed: true, records: [] },
});
// verdict.decision === "NOT_EXPECTED"
// verdict.reason === "METHOD_SPECIFIC_STATE_CHANGED"
// verdict.credential === "NOT_PERMITTED"
```

The record key is the exact triple `(realm, paymentMethod, network)`. A record
made for another payment method, realm or network is a different key and
the payment is treated as a first payment for the key. For a later payment a
missing method-state observation or an incomplete published-record lookup is
`NOT_EVALUABLE`, never `EXPECTED`. At a first payment the caller states the
policy:

| `firstPaymentPolicy` | Decision |
|---|---|
| `require-published-binding` | `EXPECTED` only when a record published outside the challenge **names** this recipient and none names another; lookup incomplete → `NOT_EVALUABLE` |
| `record-within-limit` | `EXPECTED` when `amountMinor <= amountLimitMinor`; above the limit → `NOT_EXPECTED` |
| `ask-person` | `NOT_EVALUABLE` (hold, no credential) |

Only `EXPECTED` carries `credential: "PERMITTED"`; the check runs before a
credential is created, so a declined recipient produces no credential.

### NTI revocation promptness (`nti.revocation.promptness/1`)

```js
import { evaluateRevocationPromptness } from "@softledgers/verify/nti-revocation-promptness";

const verdict = evaluateRevocationPromptness({
  verifierIdentity: "verifier-a",
  receivedAt: "2026-12-30T10:00:00Z",
  appliedAt: "2026-12-30T10:00:05Z",
  position: { verifierIdentity: "verifier-a", epoch: "e1", sequence: 42 },
  ordering: { commit: true, quorum: true, positionAuthenticated: true },
  delayBoundSeconds: 60,
});
// verdict.verdict === "PASS", verdict.promptness_verdict === "PASS", verdict.delayMs === 5000
// verdict.application_verdict === "NOT_EVALUATED_HERE" (never rewritten by this layer)
// verdict.delay_bound_source === "deployment-named" (a supplied bound with no declared source)
// verdict.clock_basis === "verifier_reported"; clock_basis_caveat === "VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF"
// ordering missing or incomplete -> "NOT_EVALUABLE" (never a pass over unknown order)
// missing time -> NOT_EVALUABLE with delayMs === null (never zero delay)
// negative delay (applied_at before received_at) -> NOT_EVALUABLE (never a pass, never zero)
// delay exactly at the bound -> "PASS" (at-bound is within, inclusive)
// over the bound -> "FAIL" on this layer only; post-application correctness stays separate
// no bound named, or delay_bound_source "unnamed" -> at most "ALLOW_CONDITIONAL"
```

Ordering and post-application correctness are a separate profile; this layer
never changes their result. `promptness_verdict` is reported in the layer's
own field beside `application_verdict` (which is always
`"NOT_EVALUATED_HERE"` here), so an over-bound delay fails the promptness
layer only.

`delay_bound_source` names where the bound came from: `profile-named`,
`deployment-named`, or `unnamed`. Pass `delay_bound_source` (or
`delay_bound.source`) to declare it; a bound supplied without a declared
source is recorded as `deployment-named`. An `unnamed` bound is not applied
and the verdict stays at most `ALLOW_CONDITIONAL`. An unknown value is
`NOT_EVALUABLE` (`DELAY_BOUND_SOURCE_INVALID`).

`clock_basis` names what the times rest on: `verifier_reported` (the default)
or `independently_witnessed`. `receivedAt`/`appliedAt` are on the verifier's
own clock, and `appliedAt` is taken from the authenticated verifier position
(logical verifier identity, epoch, sequence). With the default basis the
record carries
`clock_basis_caveat: "VERIFIER_REPORTED_DELAY_NOT_INDEPENDENT_PROOF"`: it
measures the verifier-reported delay, not independent proof of it. An unknown
value is `NOT_EVALUABLE` (`CLOCK_BASIS_INVALID`).

A delay exactly equal to the bound is within it (`PASS`, inclusive). A
negative delay (`applied_at` earlier than `received_at`) is `NOT_EVALUABLE`
and is never turned into a pass or a zero delay.

### Block snapshot end-of-block anchor

```js
import {
  resolveEndOfBlockAnchor,
  assertEndOfBlockAnchor,
  createEndOfBlockAnchorResolver,
} from "@softledgers/verify/block-snapshot";

const anchor = await resolveEndOfBlockAnchor(reader, {
  network: "eip155:1",
  blockNumber: 25637319,
});
// anchor.anchorBlockNumber === 25637320, anchor.txIndex === 0, stateTime === "block_end"
assertEndOfBlockAnchor(anchor, { snapshotBlockNumber: 25637319 });

// Batch of account dumps at one height: one N+1 header lookup is shared.
const resolver = createEndOfBlockAnchorResolver(reader, { maxEntries: 64 });
```

A full storage dump taken at the end of block N is anchored on block N+1 with
`txIndex` 0 (the state before the first transaction of N+1 is the state N ended
in). The classic `(hash(N), txIndex 0)` anchor reads block-start storage and is
rejected with `STATE_TIME_MISMATCH`. When block N+1 does not exist yet the
lookup fails closed with `NEXT_BLOCK_UNAVAILABLE` and never falls back to
block N.

### Bounded wait

```js
import {
  createPermitPool,
  runWithHeldPermit,
  acquirePermitAfterCheck,
} from "@softledgers/verify/bounded-wait";

const pool = createPermitPool(1);
const got = await acquirePermitAfterCheck(
  pool,
  async () => ({ ok: true }), // validate before taking a permit
  { timeoutMs: 2000 },
);
const out = await runWithHeldPermit(
  pool,
  { timeoutMs: 2000 },
  async () => "work",
  async () => {
    await cancelUpstream(); // awaited while the permit is still held
  },
);
```

Every wait carries a positive finite `timeoutMs`; a missing or non-positive
timeout throws a `RangeError` instead of waiting without a bound. A saturated
pool answers `TIMEOUT` with the waited time, and a rejected precheck consumes
no permit. When work fails or is abandoned, cleanup is awaited before the
permit is released.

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
| `vectors/mpp-binding.v1.json` | 16 recipient-binding rows: prior-record match, payment-method key separation, proxy implementation swap, incomplete state observation, incomplete published lookup, conflicting published record, first-payment policies (`require-published-binding` names the recipient, `record-within-limit`, `ask-person`), prior-record conflict, split recipient, missing recorded state |
| `vectors/nti-revocation-promptness.v1.json` | 22 promptness rows: within / exactly at / over bound, ordering commit / quorum missing, unknown order with zero delay, missing position, position scope mismatch, missing or invalid times, applied before received, no bound named, invalid bound, unsupported profile, snake_case field names, delay_bound_source profile-named / deployment-named / unnamed / invalid, clock_basis independently_witnessed / invalid |
| `vectors/end-of-block-anchor.v1.json` | Synthetic block N and N+1 headers for the end-of-block anchor guard, with a wrong-number header, a wrong-network header and the classic block-start anchor |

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
- MPP core draft expected-recipient discussion (`tempoxyz/mpp-specs` PR #451,
  issue #432) — record key `(realm, paymentMethod, network)`, method-specific
  state comparison, uncompleted check is not a match, first payment requires a
  published record that names the recipient.
- WIMSE AIMS working-list discussion on human approval retries, unresolved
  outcomes and late presentations (issue #196, PO-84 issuer checks).
- W3C AI Agent Protocol Community Group conformance discussion on mid-task
  halts and authority order — including the separate, versioned
  `nti.revocation.promptness/1` profile.
- Block snapshot end-of-block anchor: the `tycho` state-time mismatch report
  (`propeller-heads/tycho` #1358) — end-of-block storage is anchored on block
  N+1 at `txIndex` 0.
- IRTF CFRG draft-irtf-cfrg-cryptography-specification-03 verification-vector
  selection, runner pin `59291f9cd8df8df3f476e75dbf7c31d865abaab0`.

## Naming and license

Apache-2.0. SoftLedger is not affiliated with SoftLedger Inc.
(softledger.com). The public npm scope is `@softledgers`.

Security reports: see [`SECURITY.md`](SECURITY.md).
