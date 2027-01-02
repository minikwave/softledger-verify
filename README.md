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

## Where this fits: SoftAgent · SoftLedger · PayChain v2 · SoftCard · SoftAccess

| Layer | What it decides | Public artifact |
|---|---|---|
| 1 · **SoftAgent** | intent → policy → approval → execution → verification; `UNKNOWN` / `HOLD` goes to a person, only a pass runs once | `softagent-examples`, `softagent-report-recovery` |
| 2 · **SoftLedger** | limits, budget reservation, idempotent kill switch, ledger, reconciliation — and the verification primitives in this package | `softledger-verify` (this repository) |
| 3 · **PayChain v2** | the settlement rail and the shared receipt envelope (`x402 · MPP · A2A · UCP`) | `paychain-receipt-adapter` |

**SoftCard** is the corporate card for AI agents on top of the third layer:
every payment is checked against policy, approved, and receipted before it
runs. **SoftAccess** is the browser review surface that picks which
verification a developer session may run and blocks paid fallback. The
chain-agnostic rules live here; nothing in this package holds a key, a wallet,
an RPC URL or customer data.

## What is in this package

| Module | Import path | What it decides |
|---|---|---|
| x402 settlement reference | `@softledgers/verify/x402-settlement` | How a SettleResponse reference grades: `accepted` / `unknown` / `malformed` / `none`, with whitespace-only kept distinct from the empty string |
| x402 payTo readiness | `@softledgers/verify/x402-payto` | Whether the payTo recipient can actually receive the settlement asset, and whether a payout reached payTo instead of another account |
| x402 discovery records | `@softledgers/verify/x402-discovery` | x402 v2 §8.1–§8.3 discovery records and MCP tool identity (PR #5011): the tool is (`resource` cut at the first `#`, `extensions.bazaar.info.input.toolName`); the stored `resource` stays intact; no scheme/host/path/query/trailing-slash/case/percent/default-port normalization; `type` is open-ended (`http`, `mcp`) and an unknown type is never a rejection; unknown members ignored; descriptive fields soft-drop at the §5.1.2 limits; list limit 1–100; search `pagination.limit` equals the entries in `resources`, or pagination is absent/null |
| Retry safety | `@softledgers/verify/retry-safety` | `INDETERMINATE ≠ FAILED`: a timeout, 5xx or rate-race holds for reconciliation and never permits a retry or a route to the next account/PSP; a retry needs the same idempotency key; a duplicate reference gets `REUSE_RESULT` 409 (not 500); only an explicit decline with nothing charged is `ALLOW_RETRY` |
| Reservation settlement | `@softledgers/verify/reservation-settlement` | Partial capture and release of only the unspent remainder: a captured amount stays spent after a failure, a second release is `DOUBLE_RELEASE`, a capture naming another interval is `INTERVAL_CROSS` and the grant is not reset at an interval boundary, a capture after expiry is `HOLD_RECONCILE`, a reserve above the remaining grant is `OVER_LIMIT` |
| MPP expected recipient binding | `@softledgers/verify/mpp-binding` | Whether the recipient a challenge presents is expected for a client with no person in the loop: records keyed by `(realm, paymentMethod, network)`, method-specific state comparison (a proxy implementation swap changes a storage slot, not the code), `NOT_EVALUABLE` for an uncompleted check, and first-payment policies that require a published record to **name** the recipient |
| NTI revocation promptness | `@softledgers/verify/nti-revocation-promptness` | `nti.revocation.promptness/1`: the verifier's `received_at` → `applied_at` delay against `delay_bound` (`delay_bound_source` profile-named / deployment-named / unnamed), evaluated only where ordering is established, with an explicit `clock_basis`; `promptness_verdict` sits beside `application_verdict`; missing times or a negative delay are `NOT_EVALUABLE` (never zero), at-bound is within, and an unnamed bound is at most `ALLOW_CONDITIONAL` |
| WIMSE attempt receipts | `@softledgers/verify/wimse-attempt` | `attemptId` idempotency, `unknown = HOLD_RECONCILE`, `withdrawn/expired = FINAL_DECLINE`, late re-presentation on the same record |
| W3C NOT_EVALUABLE | `@softledgers/verify/w3c-not-evaluable` | Whether an authority order can be evaluated at all; conflicts fail closed with **no** choice |
| CFRG ML-DSA context | `@softledgers/verify/cfrg-mldsa-context` | Omitted vs explicit-empty context as **different cases**; label vs implementation checks |
| CFRG hybrid KEMs (-04) | `@softledgers/verify/cfrg-hybrid-kems-04` | Revision pin for `draft-irtf-cfrg-concrete-hybrid-kems-04` (expires 2027-01-07) and pure cross-checks of the three CG instances: combiner label (text/hex), `C2PRICombiner` input order `ss_PQ ‖ ss_T ‖ ct_T ‖ ek_T ‖ label`, and `(PQ, T)` key encoding (`ek = ek_PQ ‖ ek_T`, `dk = seed`, uncompressed SEC1 T element) over 30 Appendix B vectors |
| SoftLedger finality | `@softledgers/verify/softledger-finality` | The finality state machine where `INDETERMINATE` is not `FAILED` |
| Block snapshot | `@softledgers/verify/block-snapshot` | One verdict reads one `{blockNumber, blockHash, stateTime}`: mixed state time or block identity is `STATE_TIME_MISMATCH`, an untagged read is `STATE_TIME_UNPINNED`; a reorg becomes a preserved amendment. An end-of-block storage anchor is block N+1 with `txIndex` 0 and fails closed (`NEXT_BLOCK_UNAVAILABLE`) when N+1 is not available |
| Settlement asset descriptor | `@softledgers/verify/settlement-asset` | Which asset settles a payment: only `officiality: "OFFICIAL"` can be settled; `TEST` and `UNOFFICIAL` are `SETTLEMENT_ASSET_UNAVAILABLE` (HOLD) |
| Cross-chain receipt | `@softledgers/verify/cross-chain-receipt` | One payment event across an execution leg, an optional settlement record and an optional anchor on an evidence chain: `SETTLED` only when an official asset leg is accepted and final and the optional anchor matches; `RECONCILED` without an anchor; everything else `HOLD`, never a bridge claim |
| Bounded wait | `@softledgers/verify/bounded-wait` | A counting permit pool whose waiters always carry a positive finite `timeoutMs`: a saturated pool answers `TIMEOUT` after the bound, a rejected precheck consumes no permit, and cleanup is awaited before the permit is released |
| WIMSE receiver verdict | `@softledgers/verify/wimse-receiver-verdict` | Four states for a delegated authorization: `ALLOW` / `REFUSE` / `STALE` / `NOT_EVALUABLE`, precedence proven mismatch → stale → unknown → allow; only `ALLOW` carries an effect, `NOT_EVALUABLE` asks a person, and `STALE` + `NOT_EVALUABLE` join the audit outcome list beside `ALLOW` / `REFUSE`. v0.5.0-draft adds the `validFrom` / `notBefore` freshness boundary (`NOT_YET_VALID` → `NOT_EVALUABLE`, no effect) and optional `signatureEvidence` grading (a conflict between `signature` and the graded evidence fails closed) |
| WIMSE field_bindings | `@softledgers/verify/wimse-field-bindings` | Declarative `field_bindings` as RFC 6901 JSON Pointers: closed argument surface, `null` vs absent, whitespace-only strings, prototype traversal, fixed reason precedence, and `uses_remaining` (a new attempt does not create a new use). A malformed manifest (not an object, `field_bindings` present but not an array, a binding without a non-empty `constraint_key`) is `invalid_manifest` before any pointer is decoded — never read as zero bindings and never ALLOW |
| NIST PQC transition guard | `@softledgers/verify/pqc-transition-guard` | Transition dates from NIST CSRC (EC under 384 bits deprecated 2026-12-30, disallowed after 2027-12-31), ML-DSA parameter-set pins (`ML-DSA-44` published WD vs `ML-DSA-65` editor's draft), JOSE composite `-07` removed algorithms, and per-hop algorithm visibility |
| Handoff profile (v0.4.0) | `@softledgers/verify/handoff-profile` | The profile layer over the receiver verdict: `approver_id` missing (NOT_EVALUABLE) vs a different account (REFUSE), two-sided `required_fields` from a receiver-pinned table (record additions only; a narrowed list is `required_fields_narrowed`, provenance in `requirementTableSource` / `requirementTableDigest`), unknown `scenario` never throws, `change_recorded_at` vs `performed_at` order (same second needs a sequence), authority at dispatch under the receiver's `revocationPolicy` (default `strict` = `at_dispatch`; a record's own `revocation_policy` is ignored or refused), a proven `exact` clock required (`clock_basis_not_proven`), a conflicting unattributed later approval → `HOLD_RECONFIRM` (`conflicting_unattributed_approval`), and a closed shape reporting `unknown_field` |
| Two-level verdict (v0.5.0-draft) | `@softledgers/verify/two-level-verdict` | Separates the bare conformance verdict (`final_verdict`: `PASS` / `FAIL` / `INCONCLUSIVE`, no parenthesised gloss) from the enforcement decision (`permit` / `remediate` / `block` / `escalate` / `indeterminate`): `INCONCLUSIVE` → `indeterminate` and nothing else, `indeterminate` is not `permit` (only `permit` carries an effect), a record cannot select its own decision, and `checkReasonSupport` rejects a recorded reason the record's evidence contradicts (the WG2 negative control) |
| Evidence binding (v0.5.0-draft) | `@softledgers/verify/evidence-binding` | Binds a finding to the exact bytes of its line range (sha256 over lines joined with `\n` plus one trailing `\n`) and to the pinned rule-set digest and tool revision: `BOUND` / `DIGEST_MISMATCH` / `RANGE_OUT_OF_BOUNDS` / `RULE_REVISION_UNPINNED` / `NOT_EVALUABLE`; only `BOUND` is true |
| Signature evidence (v0.5.0-draft) | `@softledgers/verify/signature-evidence` | Grades a 65-byte secp256k1 ECDSA signature: `VALID` only when `r`,`s` are in `[1, n − 1]`, `s <= n / 2` (low-s), `v` is 0/1/27/28, recovery yields a curve point and the recovered address equals the expected signer; `INVALID` reasons `SIGNATURE_LENGTH`, `SIGNATURE_ZERO_RS`, `SIGNATURE_HIGH_S`, `SIGNATURE_V_RANGE`, `SIGNATURE_RECOVERY_FAILED`, `SIGNATURE_SIGNER_MISMATCH` with the draft error label (`InvalidSignature` / `ATTESTATION_SIGNATURE_INVALID`); `UNKNOWN` for insufficient input. Pure JS keccak-256 + secp256k1 recovery, zero dependencies |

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

Version 0.3.0 adds three modules. `wimse-receiver-verdict` turns the WIMSE
WGLC comment on `draft-ietf-wimse-arch-09` into a deterministic four-state
receiver verdict (`ALLOW`, `REFUSE`, `STALE`, `NOT_EVALUABLE`): an
authenticated identity is not an authorization verdict, a proven mismatch
refuses, staleness is its own state, and absent or unknown evidence is
`NOT_EVALUABLE` — no effect, ask a person. `wimse-field-bindings` implements
the 31-case `field_bindings` KAT proposal for
`draft-ezell-wimse-delegation-interop-profile-04` and the `uses_remaining`
check. `pqc-transition-guard` pins the NIST CSRC transition dates of
2026-12-30, the ML-DSA parameter sets, the JOSE composite `-07` algorithm set
and algorithm visibility across a delegation chain.

Version 0.4.0 adds one module: `handoff-profile`, the profile
layer over the receiver-verdict core, following the W3C Agent Protocol
Community Group thread "Worked example of approval during an agent handoff"
(`public-agentprotocol`, 2026-12-31). It carries the handoff fields the core
does not: `approver_id` (missing → `NOT_EVALUABLE` `approver_id_missing`, a
different account → `REFUSE` `approver_mismatch`), `required_fields` checked on
both the approval and the action, an unknown `scenario` that returns
`NOT_EVALUABLE` `scenario_unknown` instead of throwing, `change_recorded_at`
against `performed_at` (a late record refuses, a same-second record without a
sequence is `NOT_EVALUABLE`), authority at dispatch, a conflicting
unattributed later approval (`HOLD_RECONFIRM`
`conflicting_unattributed_approval`, a state of its own beside
`NOT_EVALUABLE`), and a closed shape that reports `unknown_field`.

0.4.0 makes the requirements receiver-pinned (breaking-clean from
`0.4.0-draft`): the requirement table is the receiver's (`options.scenarios` or
the built-in table) and every result records `requirementTableSource` and
`requirementTableDigest`; a record's `required_fields` is additive only (a
list that narrows the pinned table, including `[]`, is `NOT_EVALUABLE`
`required_fields_narrowed`); `revocationPolicy` is a receiver option (default
`strict` = `at_dispatch`) and a record's own `revocation_policy` never selects
the policy; and the clock basis must be proven `exact` (omitted,
`interval_straddle`, `holder_only` → `NOT_EVALUABLE` `clock_basis_not_proven`).
Precedence `REFUSE` > `HOLD_RECONFIRM` > `NOT_EVALUABLE` > `ALLOW`; only
`ALLOW` carries an effect. No v0.3.0 module changes behaviour; see
[`docs/HANDOFF-PROFILE.md`](docs/HANDOFF-PROFILE.md).

Version 0.5.0-draft adds three modules. `two-level-verdict` separates the bare
conformance verdict (`final_verdict`: `PASS` / `FAIL` / `INCONCLUSIVE`) from
the enforcement decision (`permit` / `remediate` / `block` / `escalate` /
`indeterminate`): `INCONCLUSIVE` maps to `indeterminate` and nothing else, an
`indeterminate` decision is not `permit`, and a recorded reason must be backed
by the record's own evidence (`checkReasonSupport`). `evidence-binding` ties a
finding to the exact bytes of its line range (sha256) and to the rule-set
digest and tool revision that produced it (`BOUND`, `DIGEST_MISMATCH`,
`RANGE_OUT_OF_BOUNDS`, `RULE_REVISION_UNPINNED`, `NOT_EVALUABLE`).
`signature-evidence` grades a 65-byte secp256k1 signature — length is not
verification: low-s (`s <= n / 2`), `r`/`s` range, `v` range, signer recovery
and the expected signer are checked in a fixed order (`VALID`, `INVALID`,
`UNKNOWN`; `InvalidSignature` / `ATTESTATION_SIGNATURE_INVALID` labels), with
pure-JS keccak-256 and secp256k1 recovery. Additively, the receiver verdict
gains the `validFrom` / `notBefore` boundary (`NOT_YET_VALID` →
`NOT_EVALUABLE`) and the optional `signatureEvidence` input. No earlier module
changes behaviour; see [`docs/TWO-LEVEL-VERDICT.md`](docs/TWO-LEVEL-VERDICT.md),
[`docs/EVIDENCE-BINDING.md`](docs/EVIDENCE-BINDING.md) and
[`docs/SIGNATURE-EVIDENCE.md`](docs/SIGNATURE-EVIDENCE.md).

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

### WIMSE receiver verdict

```js
import { evaluateReceiverVerdict } from "@softledgers/verify/wimse-receiver-verdict";

const result = evaluateReceiverVerdict({
  securityContext: { provenance: "VERIFIED" },
  delegation: {
    chainComplete: true,
    hops: [{ algorithm: "ML-DSA-65", signatureValid: true }],
  },
  signature: "VALID",
  identity: "MATCH",
  scope: "SATISFIED",
  policy: "PERMITTED",
  freshness: {
    evaluatedAt: "2026-12-31T10:00:00Z",
    validUntil: "2026-12-31T10:05:00Z",
  },
});
// result.verdict === "ALLOW", result.reason === "AUTHORIZED", result.effectCount === 1
// validity instant at or before evaluatedAt -> "STALE" (EVIDENCE_STALE), effectCount 0
// invalid signature, identity mismatch, failed hop signature, violated scope,
//   denied policy -> "REFUSE"
// unknown provenance, incomplete chain, a hop without an algorithm, or unknown
//   signature / identity / scope / policy / freshness -> "NOT_EVALUABLE"
//   (for example ALGORITHM_NOT_VISIBLE), effectCount 0, askPerson true
// freshness.validFrom (alias notBefore): evaluatedAt before the start -> "NOT_EVALUABLE" NOT_YET_VALID
// signatureEvidence: { digestHex, signatureHex, expectedSigner, role } or a gradeSignatureEvidence
//   result -> VALID / INVALID / UNKNOWN; conflicts with signature fail closed
```

Precedence is fixed: a proven mismatch (REFUSE) first, then proven staleness
(STALE), then anything unknown (NOT_EVALUABLE), and only then ALLOW. An
authenticated identity is not an authorization verdict: absence of evidence
proves neither the claim nor its negation, so a `NOT_EVALUABLE` row never
produces an effect and never calls the presenter a failure. `auditOutcome` is
the verdict itself, so an audit list that recorded "authorized / denied"
carries `STALE` and `NOT_EVALUABLE` as outcomes too; `summarizeReceiverVerdicts`
counts the four outcomes.

### Handoff profile (v0.4.0)

```js
import { evaluateHandoffProfile } from "@softledgers/verify/handoff-profile";

const order = {
  approval: {
    approver_id: "acct:customer-1",
    content: { amount: 49, delivery_address: "12 Elm Street" },
  },
  action: {
    content: { amount: 49, delivery_address: "12 Elm Street" },
    performed_at: "2026-12-30T12:08:00Z",
    sequence: 12,
  },
  clock: "exact",
};

const ok = evaluateHandoffProfile(
  { ...order, scenario: "order_handoff", expected_approver_id: "acct:customer-1" },
);
// ok.verdict === "ALLOW", ok.reason === "approved", ok.effectCount === 1
// ok.requirementTableSource === "default", ok.requirementTableDigest === <sha256 hex>

// approver_id missing -> NOT_EVALUABLE (approver_id_missing); a stranger -> REFUSE (approver_mismatch)
// unknown scenario -> NOT_EVALUABLE (scenario_unknown), never throws
// a record required_fields list that narrows the pinned table (including []) -> NOT_EVALUABLE (required_fields_narrowed)
// change_recorded_at after performed_at -> REFUSE (change_recorded_after_action)
// same-second change with no sequence -> NOT_EVALUABLE (change_order_not_proven)
// revoked_at before performed_at (default strict policy) -> REFUSE (authority_revoked_before_dispatch)
// a record revocation_policy at_approval is ignored; pass { revocationPolicy: "at_approval" } as receiver
// clock omitted / interval_straddle / holder_only -> NOT_EVALUABLE (clock_basis_not_proven)
// later approval with no approver_id naming another address -> HOLD_RECONFIRM (conflicting_unattributed_approval)
```

Precedence is fixed: `REFUSE` > `HOLD_RECONFIRM` > `NOT_EVALUABLE` > `ALLOW`.
`HOLD_RECONFIRM` is its own state beside `NOT_EVALUABLE`: a later approval
naming different content with no approver cannot override the principal's
approval, but it is a conflicting signal, so dispatch is held until the
principal reconfirms (`reconfirmation`). The record shape is closed by default:
an unknown field at any level → `NOT_EVALUABLE` `unknown_field` with the paths
in `unknownFields` (`{ closed: false }` reports them and continues).

The requirement table, the revocation policy and the clock requirement are the
receiver's (`options.scenarios`, `options.revocationPolicy`,
`options.recordRevocationPolicy`); the record cannot weaken them. See
[`docs/HANDOFF-PROFILE.md`](docs/HANDOFF-PROFILE.md).

### Two-level verdict (v0.5.0-draft)

```js
import {
  toEnforcementDecision,
  checkReasonSupport,
  assertNotPermit,
} from "@softledgers/verify/two-level-verdict";

const decision = toEnforcementDecision({
  final_verdict: "INCONCLUSIVE",
  reason: "NOT_EVALUABLE",
  order: "order_indeterminate",
});
// decision.final_verdict === "INCONCLUSIVE"   (bare token, no "(indeterminate)")
// decision.enforcement_decision === "indeterminate"
// decision.carries_effect === false
// decision.indeterminate === true

assertNotPermit(decision.enforcement_decision); // true — indeterminate is not permit
// assertPermit("indeterminate") throws "indeterminate is not permit"
// "INCONCLUSIVE (indeterminate)" is not a verdict: bare_final_verdict === false, decision indeterminate
// a record requested_decision: "permit" is rejected (requested_decision_rejected)
// PASS → permit; FAIL → block (or remediate / escalate by receiver failDecisionByReason)

const support = checkReasonSupport({
  recorded_reason: "SAME_DELIVERY_READ_TWICE",
  evidence: { reads_of_delivery: 2, deliveries_of_report: 1 },
  reason_rules: {
    SAME_DELIVERY_READ_TWICE: {
      all: [
        { field: "reads_of_delivery", op: "gte", value: 2 },
        { field: "deliveries_of_report", op: "eq", value: 1 },
      ],
    },
  },
});
// support.status === "REASON_SUPPORTED"
// swapping F's and T-A's no_reliance_reason keeps both decisions indeterminate
// but both records become REASON_NOT_SUPPORTED and record_valid === false
```

`evaluateTwoLevelVerdict(record, { reason_rules, failDecisionByReason })` runs
both levels: the decision plus `reason_check` and `record_valid`. See
[`docs/TWO-LEVEL-VERDICT.md`](docs/TWO-LEVEL-VERDICT.md).

### Evidence binding (v0.5.0-draft)

```js
import {
  createEvidenceOccurrence,
  gradeEvidenceOccurrence,
  digestRuleSet,
} from "@softledgers/verify/evidence-binding";

const ruleSet = { family: "pq-hash", version: "2026.12", rules: [/* … */] };
const source = "line one: alpha\nline two: beta\nline three: gamma\n";
const occurrence = createEvidenceOccurrence({
  path: "src/config/sample.txt",
  lineStart: 1,
  lineEnd: 2,
  source,
  ruleSet,
  toolRevision: "pqaudit/1.1.0+3c39749",
});

const graded = gradeEvidenceOccurrence(occurrence, {
  source,
  pinned: { ruleSetDigest: digestRuleSet(ruleSet), toolRevision: "pqaudit/1.1.0+3c39749" },
});
// graded.status === "BOUND", graded.bound === true
// one byte changed in the covered lines -> DIGEST_MISMATCH
// lineEnd past the last line -> RANGE_OUT_OF_BOUNDS
// ruleSetDigest / toolRevision missing or unequal to the pin -> RULE_REVISION_UNPINNED
// malformed input -> NOT_EVALUABLE
```

Covered bytes are the covered lines joined with `\n` plus one trailing `\n`;
`path` is a POSIX relative path. Only `BOUND` is true. See
[`docs/EVIDENCE-BINDING.md`](docs/EVIDENCE-BINDING.md).

### Signature evidence (v0.5.0-draft)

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
  role: "receipt",                  // "receipt" (default) | "attestation"
});
// graded.status === "VALID", graded.valid === true, graded.lowS === true
// high-s (s > n / 2) -> INVALID SIGNATURE_HIGH_S, ercLabel "InvalidSignature"
// another key -> INVALID SIGNATURE_SIGNER_MISMATCH (recoveredAddress names it)
// not 65 bytes -> INVALID SIGNATURE_LENGTH; v not 0/1/27/28 -> SIGNATURE_V_RANGE
// r or s outside [1, n - 1] -> SIGNATURE_ZERO_RS; r not on curve -> SIGNATURE_RECOVERY_FAILED
// missing/malformed digest or signer -> UNKNOWN (never VALID, never a verdict on the signature)
// role "attestation" -> ercLabel "ATTESTATION_SIGNATURE_INVALID"

recoverSignerAddress(digestHex, signatureHex);
// { address: "0x…", reason: null, lowS: true }
```

Only `VALID` is true. `INVALID` is a proven signature failure; `UNKNOWN` is not
enough input to evaluate. `keccak256` is Ethereum Keccak-256 (not SHA3-256),
implemented with BigInt and zero dependencies. See
[`docs/SIGNATURE-EVIDENCE.md`](docs/SIGNATURE-EVIDENCE.md).

### WIMSE field_bindings and uses_remaining

```js
import {
  evaluateFieldBindings,
  evaluateUsesRemaining,
} from "@softledgers/verify/wimse-field-bindings";

const out = evaluateFieldBindings(
  {
    field_bindings: [
      { constraint_key: "path_prefix", pointer: "/destination/path" },
      { constraint_key: "max_amount", pointer: "/amount" },
    ],
  },
  { destination: { path: "/org/a/report.md" }, amount: 0 },
);
// out.decision === "ALLOW", out.reasonCode === "authorized"
// out.extracted === { path_prefix: "/org/a/report.md", max_amount: 0 }

evaluateFieldBindings(
  { field_bindings: [{ constraint_key: "allowed_resources", pointer: "/a~01b" }] },
  { "a~1b": "acct-1" },
).extracted; // { allowed_resources: "acct-1" } — ~01 is the literal key ~1

evaluateUsesRemaining(0); // REFUSE USES_EXHAUSTED — a new attemptId creates no new use
```

The deterministic order is `invalid_pointer` → `path_traversal_rejected` →
`closed_surface_violation` → `missing_bound_value` →
`whitespace_only_missing` → `authorized`. `null` and an absent key are both
`missing_bound_value`; `0` and `false` are values; a bound string is kept
byte-for-byte (never trimmed); a whitespace-only or empty string is
`whitespace_only_missing`. `evaluateUsesRemaining` reads only the approval's
`uses_remaining`: a positive integer grants one use, `0` refuses and asks the
buyer to approve again, anything else is `NOT_EVALUABLE`.

### NIST PQC transition guard

```js
import {
  classicalTransitionStatus,
  classifyCompositeAlgorithm,
  cryptosuiteParameterScope,
  evaluateAlgorithmVisibility,
} from "@softledgers/verify/pqc-transition-guard";

classicalTransitionStatus({
  algorithm: "Ed25519",
  use: "SIGNING",
  evaluatedAt: "2026-12-31T00:00:00Z",
}); // status "DEPRECATED"; disallowed after 2027-12-31, verifying then is LEGACY_USE_ONLY
classifyCompositeAlgorithm("ML-DSA-65-Ed25519"); // "REMOVED_IN_DRAFT_07"
cryptosuiteParameterScope("ML-DSA-65");           // "EDITORS_DRAFT_ONLY"
evaluateAlgorithmVisibility([{ algorithm: "ML-DSA-44-ES256" }, {}]);
// visible false, missingHops [1]
```

See [`docs/PQC-TRANSITION-GUARD.md`](docs/PQC-TRANSITION-GUARD.md) for the
dates, version pins and checklist.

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

### CFRG hybrid KEMs (draft-04)

```js
import {
  DRAFT_REVISION_PIN,
  verifyRevisionPin,
  checkCombinerLabel,
  checkCombinerInputOrder,
  checkKeyEncoding,
  verifyVectorSet,
} from "@softledgers/verify/cfrg-hybrid-kems-04";

DRAFT_REVISION_PIN.document;  // "draft-irtf-cfrg-concrete-hybrid-kems-04"
DRAFT_REVISION_PIN.expires;   // "2027-01-07"
verifyRevisionPin(DRAFT_REVISION_PIN, { evaluatedAt: "2027-01-02", latestRevision: "04" });
// status === "PINNED" (EXPIRED on or after 2027-01-07; REVISION_SUPERSEDED if a newer revision exists)

checkCombinerLabel({ instance: "MLKEM768-X25519", labelHex: "5c2e2f2f5e5c" });
// LABEL_MATCH — the X25519 instance label is the X-Wing label "\\.//^\\" (6 bytes)

checkCombinerInputOrder({ instance: "MLKEM768-P256", order: ["ss_PQ", "ss_T", "ct_T", "ek_T", "label"], totalBytes: 207 });
// ORDER_MATCH — C2PRICombiner; ct_PQ / ek_PQ are not inputs
```

`vectors/cfrg-hybrid-kems-04.v1.json` carries seed, decapsulation_key and
encapsulation_key for all 30 Appendix B rows (10 per instance); `checkKeyEncoding`
and `verifyVectorSet` check them without any cryptographic operation.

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
| `vectors/cfrg-hybrid-kems-04.v1.json` | `draft-irtf-cfrg-concrete-hybrid-kems-04` Appendix B: 30 rows (10 seeds 00–09 × 3 CG instances) carrying seed, decapsulation_key and encapsulation_key verbatim, with instance tables (label hex, combiner input order and byte lengths, `(PQ, T)` key encoding) and the revision pin; other Appendix B fields are marked not transcribed |
| `vectors/block-snapshot.v1.json` | A pinned block header, 6 state-read tags (mismatch, unpinned, matching) and 3 reorg amendments |
| `vectors/settlement-asset-descriptor.v1.json` | 5 descriptors: OFFICIAL ready, TEST and UNOFFICIAL unavailable, two invalid shapes |
| `vectors/cross-chain-receipt.v1.json` | Base receipt plus 14 variants: RECONCILED without anchor, SETTLED with a matching anchor, TEST asset / anchor mismatch / non-canonical / short depth / INDETERMINATE / pending settlement / not-accepted reference HOLD, FAILED finality fails, forbidden claims NOT_EVALUABLE |
| `vectors/mpp-binding.v1.json` | 16 recipient-binding rows: prior-record match, payment-method key separation, proxy implementation swap, incomplete state observation, incomplete published lookup, conflicting published record, first-payment policies (`require-published-binding` names the recipient, `record-within-limit`, `ask-person`), prior-record conflict, split recipient, missing recorded state |
| `vectors/nti-revocation-promptness.v1.json` | 22 promptness rows: within / exactly at / over bound, ordering commit / quorum missing, unknown order with zero delay, missing position, position scope mismatch, missing or invalid times, applied before received, no bound named, invalid bound, unsupported profile, snake_case field names, delay_bound_source profile-named / deployment-named / unnamed / invalid, clock_basis independently_witnessed / invalid |
| `vectors/end-of-block-anchor.v1.json` | Synthetic block N and N+1 headers for the end-of-block anchor guard, with a wrong-number header, a wrong-network header and the classic block-start anchor |
| `vectors/wimse-receiver-verdict.v1.json` | 24 receiver verdict rows: ALLOW, at-bound STALE, REFUSE for each proven mismatch, NOT_EVALUABLE for each unknown prerequisite, precedence collisions, algorithm visibility |
| `vectors/wimse-field-bindings.v1.json` | 31 field_bindings KAT cases (proposal for draft-ezell-wimse-delegation-interop-profile-04) across 10 groups + 7 uses_remaining rows |
| `vectors/pqc-transition-guard.v1.json` | 16 transition-date rows, 8 JOSE composite labels against -07, 3 algorithm-visibility chains |
| `vectors/handoff-profile.v1.json` | 64 handoff profile rows: clean baseline (clock exact), approver_id missing / mismatch, required_fields on either or both sides, a narrowed record required_fields list, value mismatch, unknown scenario, closed shape and closed:false, change_recorded_at before / after / same-second without a sequence, authority at dispatch / at approval (receiver option) / same-second, conflicting unattributed approval and reconfirmation, precedence, malformed records |
| `vectors/two-level-verdict.v1.json` | 14 verdict rows (AO-1 FAIL→block, AO-2 PASS→permit, AO-3 INCONCLUSIVE→indeterminate, annotated and padded verdicts rejected, record-requested decisions rejected, FAIL receiver mapping to remediate / escalate and invalid mappings to block, unknown/missing verdicts fail closed) + 7 reason-support rows including the Lei negative control (F / T-A originals supported, both swapped reasons `REASON_NOT_SUPPORTED` with the decision unchanged, incomplete evidence, undefined reason, missing recorded reason) |
| `vectors/evidence-binding.v1.json` | 19 binding rows: BOUND for a line range and a single line, one-byte tamper → DIGEST_MISMATCH, range past EOF → RANGE_OUT_OF_BOUNDS, missing rule-set digest / tool revision / pin or unequal pin → RULE_REVISION_UNPINNED, incomplete pin / invalid path / range / sha / missing source / source path mismatch → NOT_EVALUABLE, CRLF and no-trailing-newline normalization |
| `vectors/signature-evidence.v1.json` | 27 signature grading rows: VALID for a receipt and an attestation signature, v 27/28 and uppercase/no-prefix forms, wrong signer and high-s (receipt and attestation) → INVALID with `InvalidSignature` / `ATTESTATION_SIGNATURE_INVALID`, tampered digest, 64/66 bytes, non-hex, r/s zero and out of range, v out of range, r not on curve, malformed/missing digest, signer, signature and role → UNKNOWN |
| `vectors/wimse-receiver-verdict-v05.v1.json` | 21 additive receiver rows: `validFrom` / `notBefore` boundary (before → `NOT_YET_VALID`, at start inclusive, at end exclusive, malformed/inverted/empty/conflicting window → `FRESHNESS_UNKNOWN`), `signatureEvidence` goldens (valid, high-s, wrong signer, unknown, conflicts with `signature`, re-graded result, forged claimed status, attestation label) |

New modules (post-v0.5.0 local patch) carry their scenarios in their test
files: `test/x402-discovery.test.mjs` (PR #5011 cases), `test/retry-safety.test.mjs`
(hyperswitch #15878, blnk #569, stripe/ai #402), `test/reservation-settlement.test.mjs`
(Rafiki #4041 partial capture and interval boundary, double release, TTL late post).

Vector provenance notes are inside each file. No private key material is
included: the signature vectors use synthetic signatures over public labels.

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
- x402 specification v2 §8.1–§8.3 (Discovered Resource Fields) — PR #5011 head
  `3b922d9`: MCP tool identity cuts `resource` at the first `#` and reads the
  tool name only from `extensions.bazaar.info.input.toolName`; stored
  `resource` stays intact; no normalization; `type` is open-ended; descriptive
  fields soft-drop at the §5.1.2 limits; search `pagination.limit` equals the
  entries in `resources`.
- Retry / idempotency guard (hyperswitch #15878, blnk #569, stripe/ai #402,
  Formance #2542, Rafiki #4041) and reservation settlement (Rafiki #4041,
  TigerBeetle two-phase transfers) — `retry-safety` and `reservation-settlement`.
- ossf/ai-ml-security #61 (amep PR #335 `4d157fa`, follow-up `336bfd56`) — a
  malformed evidence object is a form failure with the malformed item named,
  checked before any rule reads it; in `wimse-field-bindings` this is the
  phase-0 `invalid_manifest` gate.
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
- IRTF CFRG `draft-irtf-cfrg-concrete-hybrid-kems-04` (2026-07-06, expires
  2027-01-07) with `draft-irtf-cfrg-hybrid-kems-12` §5.1.3/§5.5 — concrete CG
  hybrid KEM instances (`MLKEM768-P256`, `MLKEM768-X25519`, `MLKEM1024-P384`):
  revision pin, `C2PRICombiner` label and input order, `(PQ, T)` key encoding,
  and the 30 Appendix B seed / decapsulation_key / encapsulation_key rows.
- WIMSE WGLC comment on `draft-ietf-wimse-arch-09` §3.4.4·§3.4.5·§3.4.7 — receiver
  verdict when authorization cannot be evaluated: `ALLOW` / `REFUSE` / `STALE` /
  `NOT_EVALUABLE`, with `NOT_EVALUABLE` and `STALE` added to the audit outcome
  list beside authorized / denied.
- `draft-ezell-wimse-delegation-interop-profile-03` §3.2.1 `field_bindings` (the
  -03 note tracks extraction semantics for -04), the field_bindings KAT
  proposal, and the AIMS use-bound discussion (`uses_remaining`).
- NIST CSRC *Cryptographic Algorithm Transitions* timelines (last updated
  2026-12-30; supersedes SP 800-131A and IR 8547); W3C VCWG *Quantum-Resistant
  Cryptosuites v1.0* (published WD: ML-DSA-44; editor's draft: ML-DSA-65);
  `draft-ietf-jose-pq-composite-sigs-07` (2026-11-23).
- W3C Agent Protocol Community Group thread "Worked example of approval during
  an agent handoff" (`public-agentprotocol`, 2026-12-31) and the 15-case
  approver-authority candidate (`aps-conformance-suite` PR #318) — the handoff
  profile layer: `approver_id`, receiver-pinned `required_fields` with table
  provenance, `scenario`, `change_recorded_at`, an exact `clock` and authority
  at dispatch.
- ITU-T FG-TIDA WG2 D3/D5 discussion (2026-12-31 23:21–23:55 KST; answered
  2027-01-02) — the two-level verdict: a bare `final_verdict` (`PASS` / `FAIL` /
  `INCONCLUSIVE`) beside the five enforcement decisions (`permit`, `remediate`,
  `block`, `escalate`, `indeterminate`), `indeterminate` is not `permit`, and a
  recorded reason must be backed by the record's own evidence.
- pqaudit CBOM / SARIF comparison (`techwithshadab/pqaudit` PR #70, pqaudit
  1.1.0, 2027-01-01/02) — evidence binding: line-range sha256 over the covered
  bytes plus rule-set digest and tool revision, so an occurrence can be
  replayed against the same bytes under the same rules.
- Verifiable Abstention receipt draft `v3.1.0-draft` (2027-01-01) — signature
  evidence: low-s ECDSA (s ≤ n/2), signer recovery, fixed error names
  (`InvalidSignature`, `ATTESTATION_SIGNATURE_INVALID`) and the
  `ATTESTATION_NOT_YET_VALID` window as the receiver `NOT_YET_VALID` boundary.

## Naming and license

Apache-2.0. SoftLedger is not affiliated with SoftLedger Inc.
(softledger.com). The public npm scope is `@softledgers`.

Security reports: see [`SECURITY.md`](SECURITY.md).
