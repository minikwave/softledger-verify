# Two-level verdict — `src/two-level-verdict.js`

Keep the **conformance verdict** apart from the **enforcement decision**.

Source: ITU-T FG-TIDA WG2 discussion on the D3/D5 verdict wording (Ren Min,
Lei Gao, Siefollah AslanI; 2026-12-31 23:21–23:55 KST, answered 2027-01-02
00:52 KST). A single label such as "INCONCLUSIVE (indeterminate)" mixes two
questions:

| Level | Field | Values |
|---|---|---|
| What does the evidence say? | `final_verdict` | `PASS` · `FAIL` · `INCONCLUSIVE` (bare tokens, no parenthesised gloss) |
| What may be done about it? | `enforcement_decision` | `permit` · `remediate` · `block` · `escalate` · `indeterminate` |

**Version:** `v0.5.0-draft`. New file and new import path; no earlier module
changes behaviour.

- Import: `@softledgers/verify/two-level-verdict` (also re-exported from the root)
- Schema: `schemas/two-level-verdict.v1.schema.json`
- Vectors: `vectors/two-level-verdict.v1.json`

## Fixed rules

| Rule | Code | Vector |
|---|---|---|
| `final_verdict` is a bare token: `PASS`, `FAIL` or `INCONCLUSIVE`. A parenthesised or padded value (`"INCONCLUSIVE (indeterminate)"`, `" PASS "`) is not a verdict — `bare_final_verdict: false`, `final_verdict: null`, and the decision fails closed to `indeterminate` | `classifyFinalVerdict`, `toEnforcementDecision` | `annotated-verdict-rejected`, `padded-verdict-rejected` |
| `INCONCLUSIVE` → `indeterminate` and nothing else | `toEnforcementDecision` (`inconclusive_fixed_indeterminate`) | `AO-3-inconclusive-indeterminate` |
| `indeterminate` is not `permit`; only `permit` carries an effect | `isPermit`, `assertPermit`, `assertNotPermit`, `carries_effect` | guards test |
| `PASS` → `permit` | `toEnforcementDecision` (`pass_permits`) | `AO-2-pass-permits` |
| `FAIL` → `block` by default; a receiver `failDecisionByReason` mapping may select `remediate` or `escalate`; a mapping to `permit`, `indeterminate` or anything unknown fails closed to `block` | `toEnforcementDecision` | `AO-1-fail-blocks`, `fail-remediable-by-receiver-map`, `fail-mapping-to-permit-rejected` |
| A record cannot select its own decision: `requested_decision` / `enforcement_decision` on the record is rejected and named in `requested_decision_rejected` | `toEnforcementDecision` | `inconclusive-record-cannot-request-permit`, `pass-record-cannot-request-block` |
| An unknown or missing `final_verdict` fails closed to `indeterminate` | `classifyFinalVerdict` | `unknown-verdict-fails-closed`, `missing-verdict-fails-closed` |
| A recorded reason is a claim the evidence can contradict: `checkReasonSupport` returns `REASON_SUPPORTED` / `REASON_NOT_SUPPORTED` / `REASON_NOT_EVALUABLE`. A record is valid only when its verdict is bare and its recorded reason is supported — the decision is unaffected by reason support | `checkReasonSupport`, `evaluateTwoLevelVerdict` | Lei negative control (`F` / `T-A`), reason support rows |
| `reason_rules` is the fixture's own reason list: `{ all: [claim…] }` or `{ any: [claim…] }`; a claim is `{ field, op, value }` with `op` in `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `not_in`, `includes`, `exists`, `absent`; a predicate function is accepted for JS callers | `checkReasonSupport` | `checkReasonSupport handles missing rules, predicates and any-claims` |

## The Lei negative control

Two records from the §#34 replay both end at `indeterminate`:

| Record | Evidence | `no_reliance_reason` |
|---|---|---|
| `F` | same delivery read twice: `reads_of_delivery: 2`, `deliveries_of_report: 1`, `report_stale: false` | `SAME_DELIVERY_READ_TWICE` |
| `T-A` | same stale report delivered twice: `reads_of_delivery: 1`, `deliveries_of_report: 2`, `report_stale: true` | `STALE_REPORT_DELIVERED_TWICE` |

Swap the two `no_reliance_reason` values. The enforcement decision is identical
(`indeterminate` before and after), but each reason is now contradicted by its
own record's evidence — and the checker rejects both records
(`REASON_NOT_SUPPORTED`, `record_valid: false`). A reason is not a label
attached to a result; it is a claim the evidence can contradict.

## API

```js
import {
  toEnforcementDecision,
  checkReasonSupport,
  evaluateTwoLevelVerdict,
  assertNotPermit,
} from "@softledgers/verify/two-level-verdict";

const decision = toEnforcementDecision({
  final_verdict: "INCONCLUSIVE",
  reason: "NOT_EVALUABLE",
  order: "order_indeterminate",
});
// decision.final_verdict === "INCONCLUSIVE"
// decision.enforcement_decision === "indeterminate"
// decision.carries_effect === false
// decision.indeterminate === true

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

assertNotPermit(decision.enforcement_decision); // true — indeterminate is not permit
```

`evaluateTwoLevelVerdict(record, { reason_rules, failDecisionByReason })` runs
both levels: it returns the `toEnforcementDecision` result plus `reason_check`
and `record_valid`. The recorded reason checked is `no_reliance_reason` when
the record carries that field, otherwise `reason`. Without `reason_rules` the
reason check is skipped (`reason_check: null`) and `record_valid` is the bare
verdict check.
