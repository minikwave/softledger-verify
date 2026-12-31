# Handoff profile — `src/handoff-profile.js`

The **profile layer** over the receiver-verdict core.

`wimse-receiver-verdict` decides `ALLOW` / `REFUSE` / `STALE` / `NOT_EVALUABLE`
over a delegated authorization. On the W3C Agent Protocol Community Group
thread "Worked example of approval during an agent handoff"
(`public-agentprotocol`, 2026-12-31) and the 15-case approver-authority
candidate (`Agent-Authority-Conformance/aps-conformance-suite` PR #318,
`candidates/aeoess-approver-authority`), four gaps were named in that core:

1. A stranger approving an order gave the same result as the customer
   approving it (no `approver_id` check).
2. Deleting a field from both the approval and the action still applied (no
   two-sided `required_fields` check).
3. An undeclared scenario raised instead of holding (no `scenario` check).
4. A change record stamped after the action still named the actor (no
   `change_recorded_at` vs `performed_at` order check).

The handoff profile answers those rows, and the two open questions asked on the
thread (authority at dispatch, and a conflicting unattributed later approval).

**Version:** `v0.4.0` (receiver-pinned requirements). It is a new file and a new
import path; no v0.3.0 module changes behaviour.

Breaking-clean from `v0.4.0-draft`: the record can no longer weaken its own
requirements. A record's `required_fields` is additive only, `revocation_policy`
is a receiver option (never a record field), and the clock basis must be proven
`exact`. These are the fixes for the "the requirement is self-issued" reading
raised against `c2e84fc`.

- Import: `@softledgers/verify/handoff-profile` (also re-exported from the root)
- Schema: `schemas/handoff-profile-verdict.v1.schema.json`
- Vectors: `vectors/handoff-profile.v1.json` (64 rows)

## Outcomes and precedence

| Verdict | Meaning | Effect |
|---|---|---|
| `ALLOW` | every profile check is proven and satisfied | one (only HERE) |
| `REFUSE` | a proven mismatch or prohibited act | none |
| `HOLD_RECONFIRM` | a conflicting unattributed later approval: hold dispatch and ask the principal to reconfirm | none |
| `NOT_EVALUABLE` | missing or unproven evidence, unknown scenario, unknown field, narrowed required_fields, clock basis not proven | none |

Fixed precedence: **REFUSE > HOLD_RECONFIRM > NOT_EVALUABLE > ALLOW**.

`HOLD_RECONFIRM` is deliberately a separate state from `NOT_EVALUABLE`: the
record is not short of evidence — it carries a conflicting signal that no
machine can resolve. `askPerson` is true for both; `reconfirmRequired` is true
only for `HOLD_RECONFIRM`. Once the principal reconfirms (the `reconfirmation`
field), the record becomes evaluable again.

## Receiver options (`options`)

Options are the **receiver's** pin: they are never read from the record.

| Option | Values | Default | Meaning |
|---|---|---|---|
| `closed` | boolean | `true` | closed record shape (unknown field → `unknown_field`) |
| `scenarios` | table | `DEFAULT_HANDOFF_SCENARIOS` | the receiver-pinned requirement table; replaces the built-in table. Result: `requirementTableSource: "receiver"` |
| `revocationPolicy` | `strict` \| `at_dispatch` \| `at_approval` | `strict` | authority policy at dispatch. `strict` and `at_dispatch` are the same policy (`at_dispatch`); an unknown value fails closed to strict |
| `recordRevocationPolicy` | `ignore` \| `refuse` | `ignore` | what to do with a record that carries its own `revocation_policy`: ignore it, or refuse (`NOT_EVALUABLE` `revocation_policy_self_issued`) |

## Record shape (`HandoffRecord`)

| Field | Meaning |
|---|---|
| `scenario` | required; must be declared in the receiver-pinned table (`scenario_unknown` otherwise, never a throw) |
| `required_fields` | optional **additions** to the receiver-pinned scenario list; the effective list is the pinned list UNION the record's entries. A record list that omits any pinned field (including `[]`) is `NOT_EVALUABLE` `required_fields_narrowed` |
| `approval` | `{ approver_id, given_at?, content }` — the approval relied on |
| `action` | `{ content, performed_at?, sequence? }` — what is about to be done, or was done |
| `expected_approver_id` | the principal whose authority is relied on: one account or a list |
| `change_recorded_at` | when the field change was recorded; the key's presence (even `null`) means a change record is expected |
| `change_sequence` | sequence number of the change record; compares against `action.sequence` |
| `revocation_policy` | ignored for policy selection (the receiver's `revocationPolicy` decides); refused under `recordRevocationPolicy: "refuse"` |
| `authority_checked_at` | ignored for policy selection; the receiver's `revocationPolicy` decides |
| `revoked_at` | when the approver's authority was revoked; `null`/blank = no revocation recorded |
| `revoke_sequence` | sequence number of the revocation record |
| `later_approvals` | subsequent approval records `{ approver_id?, given_at?, content?, sequence? }` |
| `reconfirmation` | `{ approver_id?, at?, content? }` — explicit reconfirmation by the principal |
| `clock` | must be `exact`. Omitted, `interval_straddle`, `holder_only` or any other value is `NOT_EVALUABLE` `clock_basis_not_proven` |
| `checked_at` | evaluation instant, used as the dispatch instant when nothing was performed |

The record is a **closed shape** by default: an unknown field at top level or
inside `approval`, `action`, `reconfirmation` or a `later_approvals[i]` entry is
`NOT_EVALUABLE` `unknown_field` with the paths in `unknownFields`. With
`{ closed: false }` the unknown fields are still listed in `unknownFields` and
evaluation continues.

## Reason codes

| Reason | Verdict | Rule |
|---|---|---|
| `approved` | ALLOW | every check proven and satisfied |
| `approver_id_missing` | NOT_EVALUABLE | `approver_id` absent, `null` or whitespace-only; the approver is not established |
| `approver_mismatch` | REFUSE | `approver_id` is an account other than the expected approver (not expected / not entitled) |
| `expected_approver_missing` | NOT_EVALUABLE | no `expected_approver_id` to compare against |
| `required_field_missing` | NOT_EVALUABLE | a required field is absent (or `null` / whitespace-only) in the approval content or the action content — either or both sides |
| `required_field_value_mismatch` | REFUSE | a required field is present on both sides but the values differ |
| `required_fields_invalid` | NOT_EVALUABLE | `required_fields` is not a list of non-empty strings |
| `required_fields_narrowed` | NOT_EVALUABLE | the record's `required_fields` omits one or more receiver-pinned fields (including `[]`); `narrowedFields` lists them. The pinned list still applies |
| `scenario_unknown` | NOT_EVALUABLE | scenario absent or not in the receiver-pinned scenario table |
| `change_record_missing` | NOT_EVALUABLE | `change_recorded_at` is `null` or blank |
| `change_recorded_after_action` | REFUSE | on an exact clock, the change was recorded after `performed_at` (or `checked_at`), or its sequence is after `action.sequence` |
| `change_order_not_proven` | NOT_EVALUABLE | same-second record with no sequence, an unparsable time, or no dispatch instant |
| `authority_revoked_before_dispatch` | REFUSE | under `at_dispatch`, authority was revoked before dispatch (`revoked_at` before `performed_at` / `checked_at`, or `revoke_sequence` before `action.sequence` in a same-second pair) |
| `authority_order_not_proven` | NOT_EVALUABLE | same-second revocation with no sequence, a clock that is not proven exact without a sequence, or an unparsable `revoked_at` |
| `dispatch_instant_missing` | NOT_EVALUABLE | a revocation is recorded but neither `performed_at` nor `checked_at` exists |
| `revocation_policy_self_issued` | NOT_EVALUABLE | `recordRevocationPolicy: "refuse"` and the record carries its own `revocation_policy` |
| `clock_basis_not_proven` | NOT_EVALUABLE | `clock` is omitted or is not `"exact"` (`interval_straddle`, `holder_only`, unknown); timestamps are unprovable and the record is never a pass |
| `conflicting_unattributed_approval` | HOLD_RECONFIRM | a later approval with no `approver_id` names different content from the approval relied on |
| `unknown_field` | NOT_EVALUABLE | closed shape: a field outside the profile shape |
| `evaluation_error` | NOT_EVALUABLE | the fail-closed catch: evaluation itself threw (never propagates) |

## Rules in detail

### 1. `approver_id` — missing is not evaluable, a different account is refused

- `approver_id` absent, `null`, or whitespace-only → `NOT_EVALUABLE`
  `approver_id_missing` (`approverStatus: "missing"`).
- `approver_id` present but not in `expected_approver_id` → `REFUSE`
  `approver_mismatch` (`approverStatus: "mismatch"`).
- No `expected_approver_id` → `NOT_EVALUABLE` `expected_approver_missing`.
- Matching is exact string equality on the account identifier (no name
  matching; the account decides, not the name).

### 2. `required_fields` — two-sided, pinned by the receiver, additive only

- The requirement list is the receiver-pinned scenario list
  (`requiredFields`). A record's `required_fields` may **add** fields to check;
  it can never remove a pinned field. The effective list is the pinned list
  union the record's entries (pinned order first, then the record's additions).
- A record list that omits any pinned field — including `[]`, and including a
  shorter list such as `["amount"]` for `order_handoff` — is `NOT_EVALUABLE`
  `required_fields_narrowed`, with the dropped pinned fields in
  `narrowedFields`. The pinned fields are still checked and reported.
- Each required field is looked up in the approval content and in the action
  content. `undefined`, `null` and whitespace-only strings are missing; `0` and
  `false` are values.
- Missing on either side (or both) → `NOT_EVALUABLE` `required_field_missing`,
  with every missing side in `missingFields`. Absence agreeing with absence is
  not evidence.
- Present on both sides but different → `REFUSE`
  `required_field_value_mismatch`, with the fields in `mismatchedFields`.

### 3. Scenarios — receiver-pinned table, unknown is not a throw

The scenario table is `DEFAULT_HANDOFF_SCENARIOS` (`order_handoff`:
`amount`, `delivery_address`; `payment_handoff`: `amount`, `recipient`) unless
the receiver supplies `options.scenarios`, which replaces it (it is not merged
with the defaults). An entry is `{ required_fields: [...] }` or a bare list. A
scenario that is absent, empty or malformed is `NOT_EVALUABLE`
`scenario_unknown`. `evaluateHandoffProfile` never throws, including for
`null`, arrays, primitives, or a record whose getter throws
(`evaluation_error`).

Provenance: every result records which table decided —
`requirementTableSource` (`"default"` or `"receiver"`) and
`requirementTableDigest` (sha256 hex over the canonical resolved table: own
keys sorted, each entry `{ required_fields: [...] }`, or `null` for an invalid
entry). `digestHandoffRequirementTable(scenarios)` computes the same digest so
a receiver can pin it before adjudication and compare it in the receipt. Both
fields are written before the record is read, so even an early
`scenario_unknown`, `unknown_field` or fail-closed `evaluation_error` carries
the table it evaluated against.

### 4. `change_recorded_at` against `performed_at`

Reference instant: `action.performed_at`, or `checked_at` when nothing was
performed.

- Instants must be ISO 8601 date-times with an explicit offset (`Z` or
  `±hh:mm`). Anything else is not a time.
- Only an `exact` clock lets the second decide: a different second, earlier →
  proven before (fine); later → `REFUSE` `change_recorded_after_action`.
- A same-second pair proves no order. A sequence number decides:
  `change_sequence < action.sequence` → before (fine);
  `change_sequence > action.sequence` → `REFUSE` `change_recorded_after_action`;
  equal or missing → `NOT_EVALUABLE` `change_order_not_proven`.
- A clock that is not proven exact never decides by timestamp; only the
  sequence numbers can order the pair, and the clock finding below still makes
  the record `NOT_EVALUABLE` (a sequence that proves "after" still refuses).

### 5. Authority at dispatch — receiver `revocationPolicy`

- `options.revocationPolicy` decides: `strict` (the default) and `at_dispatch`
  are the policy `at_dispatch`; `at_approval` is the only way to check
  authority at approval only. An unknown option value fails closed to strict.
- The record's `revocation_policy` and `authority_checked_at` never select the
  policy. With `options.recordRevocationPolicy: "refuse"` a record that carries
  its own `revocation_policy` is `NOT_EVALUABLE` `revocation_policy_self_issued`
  (a stronger finding, such as a revocation before dispatch, still takes
  precedence under REFUSE > NOT_EVALUABLE).
- Under `at_dispatch`: `revoked_at` at or before the dispatch instant on an
  exact clock → `REFUSE` `authority_revoked_before_dispatch`; after → authority
  present at dispatch (fine); same second → sequence decides, otherwise
  `NOT_EVALUABLE` `authority_order_not_proven`.
- Under `at_approval`: authority was checked at approval (`authorityCheck:
  "checked_at_approval"`); a later revocation does not refuse.
- A revocation is recorded but neither `performed_at` nor `checked_at` exists →
  `NOT_EVALUABLE` `dispatch_instant_missing`.

### 6. Clock basis — must be proven exact

- `record.clock` must be `"exact"`. Omitted (no `clock` key), `null`,
  `interval_straddle`, `holder_only` or any other value → `NOT_EVALUABLE`
  `clock_basis_not_proven`. There is no implicit default clock: an undeclared
  clock is unproven, not exact.
- The check is a finding like any other: REFUSE and HOLD_RECONFIRM findings
  still take precedence, and `reasons` carries `clock_basis_not_proven` beside
  them. A record with only this finding is never a pass and carries no effect.

### 7. Conflicting unattributed later approval

- A later approval from the expected approver supersedes the approval relied
  on (and becomes the content the action must match).
- A later approval from a known account that is not entitled cannot replace
  the approval and is set aside (the original approval still applies).
- A later approval that names different content and has **no** `approver_id`
  is a conflicting signal: `HOLD_RECONFIRM`
  `conflicting_unattributed_approval`. It is not a silent pass and not a
  refusal.
- A `reconfirmation` by the expected approver resolves the hold: its content
  becomes the governing approval (and must match the action like any approval).
  A reconfirmation with no approver → `approver_id_missing`; by a stranger →
  `approver_mismatch`.

## Result

Fixed shape (see the schema):

- `verdict`, `reason`, `reasons` (primary first, then other findings in check order)
- `effect` (`ONE`/`NONE`), `effectCount` (`1`/`0`), `actionable`, `askPerson`,
  `reconfirmRequired`
- `scenario`, `closed`, `unknownFields`
- `requirementTableSource` (`default`/`receiver`/`null`),
  `requirementTableDigest` (sha256 hex / `null`)
- `requiredFields` (effective list), `narrowedFields` (pinned fields the
  record's list omitted)
- `approverStatus` (`match`/`missing`/`mismatch`/`unknown`),
  `governingApproval` (`approval`/`later_approval`/`reconfirmation`/`null`)
- `missingFields` (`[{ side, field }]`), `mismatchedFields`
- `changeOrder` (`not_applicable`/`before`/`after`/`not_proven`/`missing`)
- `revocationPolicy` (`at_dispatch`/`at_approval`/`null`),
  `revocationPolicySource` (`default`/`receiver`/`null`), `authorityCheck`
- `reconfirmed`

Helpers: `assertNoHandoffEffect(result)` throws if a non-ALLOW verdict carries
an effect; `summarizeHandoffVerdicts(results)` counts the four outcomes
(`effectCount` = ALLOW, `askPersonCount` = NOT_EVALUABLE + HOLD_RECONFIRM,
`reconfirmRequiredCount` = HOLD_RECONFIRM); `parseHandoffInstant(value)` parses an
instant with an explicit offset or returns `null`;
`digestHandoffRequirementTable(scenarios)` returns the sha256 hex digest of a
requirement table (default table when omitted).

## Out of scope (stays in the core)

`approval_binding`, `receipt_scope`, `nonce`, signature / identity / scope /
policy / freshness enforcement of the receiver verdict belong to the core
(`wimse-receiver-verdict`) and the UIBC receiver-verdict pin pack, not to this
profile layer. Approval rights lists (which accounts may approve which kind and
amount) are reduced here to `expected_approver_id`; a full rights-list
evaluation is left to the caller.
