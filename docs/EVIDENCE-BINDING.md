# Evidence binding — `src/evidence-binding.js`

Tie a scanner finding to the exact bytes it was found in and to the rule set
and tool revision that produced it.

Source: comparison with the pqaudit CBOM / SARIF output (pqaudit 1.1.0,
`techwithshadab/pqaudit` PR #70, 2027-01-01/02), which records occurrence
`location / line / source` but not the digest of the scanned bytes, the rule
set digest, the tool revision or the scanned revision. The proposed addition
(sent to pqc-forum 2027-01-02) is a reference implementation here.

**Version:** `v0.5.0-draft`. New file and new import path; no earlier module
changes behaviour.

- Import: `@softledgers/verify/evidence-binding` (also re-exported from the root)
- Schema: `schemas/evidence-binding.v1.schema.json`
- Vectors: `vectors/evidence-binding.v1.json`

## Occurrence

```js
{
  path: "src/config/sample.txt",   // POSIX relative path
  lineStart: 1,                    // 1-based, inclusive
  lineEnd: 2,
  sha256: "f36e7a84…",             // digest of the covered bytes
  ruleSetDigest: "0bc867bd…",      // digestRuleSet(ruleSet) or a pinned digest
  toolRevision: "pqaudit/1.1.0+3c39749"
}
```

## Normalization (fixed)

- `path` is a POSIX relative path: no leading `/`, no `..` or `.` segment, no
  backslash, no drive letter, no trailing `/`.
- `lineStart`..`lineEnd` are 1-based and inclusive.
- Source newlines are normalized to `\n` (`\r\n` and `\r` become `\n`); one
  trailing newline at end of file does not add a line.
- The covered bytes are the covered lines joined with `\n` **plus exactly one
  trailing `\n`**.

Example:

```
source:        "line one: alpha\nline two: beta\nline three: gamma\n"
lineStart: 1, lineEnd: 2
covered bytes: "line one: alpha\nline two: beta\n"
sha256:        f36e7a84bf30f80aa5ab0c351808af9ee3bb012a963cb02306e3ac5106f9a215
```

## Status

Precedence in this order:

| Status | Meaning | `bound` |
|---|---|---|
| `NOT_EVALUABLE` | input is insufficient: occurrence or source missing, malformed path, range or digest, source path mismatch, incomplete pin | false |
| `RANGE_OUT_OF_BOUNDS` | the line range falls outside the source | false |
| `RULE_REVISION_UNPINNED` | `ruleSetDigest` or `toolRevision` missing, no `pinned` supplied, or unequal to the receiver's pinned values | false |
| `DIGEST_MISMATCH` | the sha256 of the covered bytes differs — one byte is enough | false |
| `BOUND` | exact bytes and pinned rule-set digest and tool revision agree | true |

`ruleSetDigest` and `toolRevision` are fail-closed: if either is missing, or no
receiver pin is supplied, the occurrence is `RULE_REVISION_UNPINNED` — never
`BOUND`. `pin_incomplete` (a malformed pin) is `NOT_EVALUABLE`.

## API

```js
import {
  digestRuleSet,
  lineRangeDigest,
  createEvidenceOccurrence,
  gradeEvidenceOccurrence,
} from "@softledgers/verify/evidence-binding";

const ruleSet = { family: "pq-hash", version: "2026.12", rules: [/* … */] };
const ruleSetDigest = digestRuleSet(ruleSet); // sha256 of canonical JSON (sorted keys)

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
  sourcePath: "src/config/sample.txt",              // optional path check
  pinned: { ruleSetDigest, toolRevision: "pqaudit/1.1.0+3c39749" },
});
// graded.status === "BOUND", graded.bound === true, graded.reasons === []
```

`lineRangeDigest(source, lineStart, lineEnd)` returns
`{ ok, sha256, lineCount, reason }` for producers.

Reproducibility is not attestation: `BOUND` says the finding can be replayed
against these bytes under this rule set and tool revision — not that anyone
signed it.
