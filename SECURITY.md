# Security Policy

## Scope

`@softledgers/verify` is a set of pure, offline verification primitives. It has
no runtime dependencies, opens no network connections, reads no environment
variables, holds no keys and moves no funds. A bug that makes a verdict wrong
is a security issue because downstream callers rely on these verdicts before
authorizing agent payments.

## Reporting a vulnerability

Please report suspected vulnerabilities to **contact@blockwavelabs.io** with:

- the affected module and version,
- a minimal input that reproduces the issue,
- the observed verdict and the verdict you expected,
- any impact you believe it has on a caller.

Do not open a public issue for a security report before we have confirmed and
fixed it. We will acknowledge receipt and keep you updated on the fix and
disclosure timeline. We do not currently run a paid bounty program.

## What counts as a vulnerability

Examples of verdict-breaking behavior:

- a blank or whitespace-only value is trimmed, padded or re-encoded into an
  empty value, or an empty value is accepted as non-empty;
- a malformed settlement reference is graded `accepted`, or a response held as
  malformed is graded settled or failed on the strength of its reference;
- a non-canonical value is normalized before comparison or lookup;
- `evaluatePayToReadiness` returns `ready: true` for a missing observation, a
  frozen account, an account owned by another address, or a different mint;
- `classifyPayoutDestination` reports `reachesPayTo: true` when funds reached
  another account;
- `AttemptLedger` records more than one accepted presentation, one use or one
  effect for the same attempt, or commits a held attempt without reconciliation;
- a late presentation creates a second use or effect;
- re-signing extends `validUntil` or changes `issuedAt`;
- `evaluateAuthorityOrder` returns `EVALUATED` with a chosen decision for
  conflicting orders, the same sequence with different content, an epoch gap
  without a transition record, or missing authority evidence;
- `authorityEffectiveAt` changes a conformance verdict;
- omitted context and explicit empty context collapse into one case identity;
- `evaluateExpectedRecipient` returns `EXPECTED` or permits a credential for a
  recipient that differs from the record for the same key, a changed
  method-specific state (for example a proxy implementation swap), an
  incomplete state or published-record lookup, a published record naming
  another recipient, or a first payment without a published record that names
  the recipient;
- a record made under another realm, payment method or network vouches for
  the current payment;
- `evaluateRevocationPromptness` returns `PASS` over an unestablished order, a
  missing time becomes a zero delay, a negative delay is turned into a pass,
  an `unnamed` bound is applied or passes, a `verifier_reported` clock basis
  is recorded without its caveat, or a promptness `FAIL` changes
  post-application correctness or `application_verdict`;
- `resolveEndOfBlockAnchor` returns an anchor on block N at `txIndex` 0, or
  falls back to block N when block N+1 is unavailable;
- `createPermitPool` waits without a positive finite timeout, or
  `runWithHeldPermit` releases the permit before cleanup finishes.

## Supported versions

| Version | Supported |
|---|---|
| 0.2.x | Yes |
| 0.1.x | Yes |

## Disclosure

We aim to confirm a report, provide a fix or mitigation plan, and publish a
coordinated disclosure within 90 days of the report, sooner when a fix is
ready.
