import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const read = (name) => readFileSync(new URL(name, root), "utf8");

test("package metadata declares Apache-2.0 and zero runtime dependencies", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.license, "Apache-2.0");
  assert.equal(pkg.type, "module");
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.name, "@softledgers/verify");
});

test("LICENSE is the Apache License 2.0", () => {
  const license = read("LICENSE");
  assert.match(license, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(license, /Copyright 2026 Blockwave Labs/);
});

test("README carries the AI-assistance disclosure and product line", () => {
  const readme = read("README.md");
  assert.match(readme, /AI-assisted/i);
  assert.match(readme, /The corporate card for AI agents/);
  assert.match(readme, /Apache-2\.0/);
});

test("SECURITY.md exists and names a reporting contact", () => {
  const security = read("SECURITY.md");
  assert.match(security, /Reporting a vulnerability/i);
  assert.match(security, /contact@blockwavelabs\.io/);
});

test("no placeholder tokens remain in public package files", () => {
  // Tokens are assembled from fragments so this test file itself stays clean
  // under the same scan.
  const placeholder = new RegExp(
    [
      "TO" + "DO",
      "T" + "BD",
      "FIX" + "ME",
      "XX" + "X",
      "PLACE" + "HOLDER",
      "\\[" + "FILL",
      "<" + "your[-_ ]",
      "your" + "-org",
    ].join("|"),
    "i",
  );
  const files = [
    "README.md",
    "SECURITY.md",
    "package.json",
    "src/index.js",
    "src/x402-settlement.js",
    "src/x402-payto.js",
    "src/mpp-binding.js",
    "src/wimse-attempt.js",
    "src/w3c-not-evaluable.js",
    "src/nti-revocation-promptness.js",
    "src/cfrg-mldsa-context.js",
    "src/cfrg-hybrid-kems-04.js",
    "src/softledger-finality.js",
    "src/block-snapshot.js",
    "src/settlement-asset.js",
    "src/cross-chain-receipt.js",
    "src/bounded-wait.js",
    "src/wimse-receiver-verdict.js",
    "src/wimse-field-bindings.js",
    "src/pqc-transition-guard.js",
    "src/handoff-profile.js",
    "src/two-level-verdict.js",
    "src/evidence-binding.js",
    "src/signature-evidence.js",
    "docs/PRIVATE-RETAINED.md",
    "docs/STANDARDS-MAPPING.md",
    "docs/PQC-TRANSITION-GUARD.md",
    "docs/HANDOFF-PROFILE.md",
    "docs/TWO-LEVEL-VERDICT.md",
    "docs/EVIDENCE-BINDING.md",
    "docs/SIGNATURE-EVIDENCE.md",
    "vectors/x402-settlement-reference.v1.json",
    "vectors/x402-payto-readiness.v1.json",
    "vectors/mpp-binding.v1.json",
    "vectors/wimse-attempt-receipt.v1.json",
    "vectors/w3c-not-evaluable.v1.json",
    "vectors/nti-revocation-promptness.v1.json",
    "vectors/cfrg-ml-dsa-context.v1.json",
    "vectors/cfrg-hybrid-kems-04.v1.json",
    "vectors/block-snapshot.v1.json",
    "vectors/end-of-block-anchor.v1.json",
    "vectors/settlement-asset-descriptor.v1.json",
    "vectors/cross-chain-receipt.v1.json",
    "vectors/wimse-receiver-verdict.v1.json",
    "vectors/wimse-field-bindings.v1.json",
    "vectors/pqc-transition-guard.v1.json",
    "vectors/handoff-profile.v1.json",
    "vectors/two-level-verdict.v1.json",
    "vectors/evidence-binding.v1.json",
    "vectors/signature-evidence.v1.json",
    "vectors/wimse-receiver-verdict-v05.v1.json",
    "schemas/wimse-attempt-receipt.v1.schema.json",
    "schemas/x402-settlement-verdict.v1.schema.json",
    "schemas/mpp-binding-verdict.v1.schema.json",
    "schemas/nti-revocation-promptness-verdict.v1.schema.json",
    "schemas/settlement-asset-descriptor.v1.schema.json",
    "schemas/cross-chain-receipt.v1.schema.json",
    "schemas/wimse-receiver-verdict.v1.schema.json",
    "schemas/handoff-profile-verdict.v1.schema.json",
    "schemas/two-level-verdict.v1.schema.json",
    "schemas/evidence-binding.v1.schema.json",
    "schemas/signature-evidence.v1.schema.json",
  ];
  for (const file of files) {
    assert.equal(placeholder.test(read(file)), false, file);
  }
});

const scanPath = fileURLToPath(new URL("../verification/scan.mjs", import.meta.url));
test(
  "the secret / partner-name / internal-domain scan reports zero hits",
  { skip: !existsSync(scanPath) && "local verification folder not present" },
  () => {
    const output = execFileSync(process.execPath, [scanPath], { encoding: "utf8" });
    const report = JSON.parse(output);
    assert.equal(report.hits.length, 0, JSON.stringify(report.hits, null, 2));
    assert.ok(report.filesScanned >= 19);
  },
);
