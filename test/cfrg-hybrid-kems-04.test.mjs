import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CFRG_HYBRID_KEMS_04_SCHEMA,
  DRAFT_REVISION_PIN,
  HYBRID_KEM_INSTANCES,
  C2PRI_COMBINER_INPUT_ORDER,
  REVISION_PIN_STATUS,
  LABEL_STATUS,
  INPUT_ORDER_STATUS,
  KEY_ENCODING_STATUS,
  VECTOR_STATUS,
  getHybridKemInstance,
  verifyRevisionPin,
  checkCombinerLabel,
  checkCombinerInputOrder,
  checkKeyEncoding,
  verifyVectorRow,
  verifyVectorSet,
} from "../src/cfrg-hybrid-kems-04.js";

const data = JSON.parse(
  readFileSync(new URL("../vectors/cfrg-hybrid-kems-04.v1.json", import.meta.url)),
);

const rowsByInstance = (name) =>
  data.vectors.filter((row) => row.instance === name);

const conformingDescriptor = (instanceName) => {
  const inst = HYBRID_KEM_INSTANCES[instanceName];
  return {
    label: inst.label,
    labelHex: inst.labelHex,
    combiner: inst.combiner,
    order: [...inst.combinerInputOrder],
    totalBytes: inst.combinerInputLength,
    partOrder: "PQ_T",
  };
};

test("revision pin names draft-04, its 2027-01-07 expiry and the -12 CG framework, and matches the vector file", () => {
  assert.equal(CFRG_HYBRID_KEMS_04_SCHEMA, data.schema);
  assert.equal(CFRG_HYBRID_KEMS_04_SCHEMA, "softledger-verify.cfrg-hybrid-kems-04.v1");
  assert.equal(DRAFT_REVISION_PIN.document, "draft-irtf-cfrg-concrete-hybrid-kems-04");
  assert.equal(DRAFT_REVISION_PIN.revision, "04");
  assert.equal(DRAFT_REVISION_PIN.dated, "2026-07-06");
  assert.equal(DRAFT_REVISION_PIN.expires, "2027-01-07");
  assert.equal(DRAFT_REVISION_PIN.framework, "draft-irtf-cfrg-hybrid-kems-12");
  assert.equal(DRAFT_REVISION_PIN.combiner, "C2PRICombiner");
  assert.match(DRAFT_REVISION_PIN.sourceUrl, /draft-irtf-cfrg-concrete-hybrid-kems-04\.txt$/);
  assert.deepEqual(DRAFT_REVISION_PIN, data.revisionPin);
  assert.equal(data.source.retrievedAt, "2027-01-02");
  assert.equal(data.source.latestRevisionOnDatatracker, "04");
  assert.match(data.source.sourceSha256, /^[0-9a-f]{64}$/);
  assert.match(data.source.framework.sourceSha256, /^[0-9a-f]{64}$/);

  const result = verifyRevisionPin(DRAFT_REVISION_PIN, {
    evaluatedAt: "2027-01-02",
    latestRevision: "04",
  });
  assert.equal(result.status, REVISION_PIN_STATUS.PINNED);
  assert.equal(result.valid, true);
  assert.deepEqual(result.reasons, []);
  assert.equal(result.expires, "2027-01-07");

  // datatracker revision strings and bare numbers normalise to "04".
  for (const latest of ["04", "-04", "draft-irtf-cfrg-concrete-hybrid-kems-04", 4]) {
    assert.equal(
      verifyRevisionPin(DRAFT_REVISION_PIN, { evaluatedAt: "2027-01-02", latestRevision: latest }).status,
      REVISION_PIN_STATUS.PINNED,
      String(latest),
    );
  }
});

test("a newer revision supersedes the pin and expiry fails closed on the expiry date", () => {
  const superseded = verifyRevisionPin(DRAFT_REVISION_PIN, {
    evaluatedAt: "2027-01-02",
    latestRevision: "05",
  });
  assert.equal(superseded.status, REVISION_PIN_STATUS.REVISION_SUPERSEDED);
  assert.equal(superseded.valid, false);
  assert.deepEqual(superseded.reasons, ["latest_revision_supersedes_pin"]);

  const dayBefore = verifyRevisionPin(DRAFT_REVISION_PIN, { evaluatedAt: "2027-01-06" });
  assert.equal(dayBefore.status, REVISION_PIN_STATUS.PINNED);
  assert.equal(dayBefore.valid, true);

  for (const evaluatedAt of ["2027-01-07", "2027-01-08", "2027-01-07T00:00:00Z"]) {
    const expired = verifyRevisionPin(DRAFT_REVISION_PIN, { evaluatedAt });
    assert.equal(expired.status, REVISION_PIN_STATUS.EXPIRED, evaluatedAt);
    assert.equal(expired.valid, false);
    assert.deepEqual(expired.reasons, ["evaluated_on_or_after_expiry"]);
  }

  assert.equal(
    verifyRevisionPin(DRAFT_REVISION_PIN, { evaluatedAt: "2027-13-40" }).status,
    REVISION_PIN_STATUS.NOT_EVALUABLE,
  );
  assert.equal(
    verifyRevisionPin(DRAFT_REVISION_PIN, { evaluatedAt: "2027-01-02", latestRevision: "next" }).status,
    REVISION_PIN_STATUS.NOT_EVALUABLE,
  );
});

test("negative: a mutated pin is rejected as PIN_MISMATCH", () => {
  const mutations = [
    { revision: "03" },
    { document: "draft-irtf-cfrg-concrete-hybrid-kems-03" },
    { dated: "2026-01-06" },
    { expires: "2027-07-06" },
    { sourceUrl: "https://www.ietf.org/archive/id/draft-irtf-cfrg-concrete-hybrid-kems-03.txt" },
    { datatrackerUrl: "https://example.invalid/" },
    { framework: "draft-irtf-cfrg-hybrid-kems-11" },
    { combiner: "UniversalCombiner" },
    { shortName: "draft-other" },
  ];
  for (const mutation of mutations) {
    const [key] = Object.keys(mutation);
    const result = verifyRevisionPin({ ...DRAFT_REVISION_PIN, ...mutation });
    assert.equal(result.status, REVISION_PIN_STATUS.PIN_MISMATCH, key);
    assert.equal(result.valid, false, key);
    assert.ok(result.reasons.includes(`pin_${key}_mismatch`), key);
  }
  const missing = verifyRevisionPin(null);
  assert.equal(missing.status, REVISION_PIN_STATUS.PIN_MISMATCH);
  assert.deepEqual(missing.reasons, ["pin_missing"]);
});

test("vector file carries all 30 Appendix B rows verbatim: 3 instances x seeds 00..09", () => {
  assert.equal(data.expected.instanceCount, 3);
  assert.equal(data.expected.vectorsPerInstance, 10);
  assert.equal(data.expected.totalVectors, 30);
  assert.equal(data.vectors.length, 30);
  assert.deepEqual(data.expected.seedByteValues, ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09"]);
  assert.deepEqual(data.source.fieldsTranscribed, ["seed", "decapsulation_key", "encapsulation_key"]);
  for (const field of ["randomness", "decapsulation_key_pq", "decapsulation_key_t", "ciphertext", "shared_secret"]) {
    assert.ok(data.source.fieldsNotTranscribed.includes(field), field);
  }

  for (const name of Object.keys(HYBRID_KEM_INSTANCES)) {
    const inst = HYBRID_KEM_INSTANCES[name];
    const rows = rowsByInstance(name);
    assert.equal(rows.length, 10, name);
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      assert.equal(row.id, `${name}-${String(i).padStart(2, "0")}`);
      assert.equal(row.seedIndex, i);
      assert.equal(row.seed, String(i).padStart(2, "0").repeat(32), row.id);
      assert.equal(row.seed.length / 2, inst.nSeed, row.id);
      assert.equal(row.decapsulation_key, row.seed, row.id);
      assert.equal(row.decapsulation_key.length / 2, inst.nDk, row.id);
      assert.equal(row.encapsulation_key.length / 2, inst.nEk, row.id);
      assert.match(row.encapsulation_key, /^[0-9a-f]+$/, row.id);
    }
  }
});

test("instance tables match the draft: sizes, labels and combiner input byte lengths", () => {
  // Section 4 constants from draft-irtf-cfrg-concrete-hybrid-kems-04.
  const expected = {
    "MLKEM768-P256": { nSeed: 32, nEk: 1249, nDk: 32, nCt: 1153, nSs: 32, inputLength: 207, labelHex: "4d4c4b454d3736382d50323536" },
    "MLKEM768-X25519": { nSeed: 32, nEk: 1216, nDk: 32, nCt: 1120, nSs: 32, inputLength: 134, labelHex: "5c2e2f2f5e5c" },
    "MLKEM1024-P384": { nSeed: 32, nEk: 1665, nDk: 32, nCt: 1665, nSs: 32, inputLength: 288, labelHex: "4d4c4b454d313032342d50333834" },
  };
  assert.deepEqual(Object.keys(HYBRID_KEM_INSTANCES).sort(), Object.keys(expected).sort());
  assert.deepEqual(data.instances, HYBRID_KEM_INSTANCES);

  for (const [name, exp] of Object.entries(expected)) {
    const inst = getHybridKemInstance(name);
    assert.ok(inst, name);
    assert.equal(inst.nSeed, exp.nSeed, name);
    assert.equal(inst.nEk, exp.nEk, name);
    assert.equal(inst.nDk, exp.nDk, name);
    assert.equal(inst.nCt, exp.nCt, name);
    assert.equal(inst.nSs, exp.nSs, name);
    assert.equal(inst.labelHex, exp.labelHex, name);
    assert.equal(Buffer.from(inst.label, "utf8").toString("hex"), inst.labelHex, name);
    assert.equal(inst.labelHex.length / 2, inst.combinerInputBytes.label, name);
    assert.equal(inst.nEk, inst.components.pqEk + inst.components.tElem, name);
    assert.equal(inst.nCt, inst.components.pqCt + inst.components.tElem, name);
    assert.equal(inst.nDk, inst.nSeed, name);
    assert.equal(inst.combinerInputLength, exp.inputLength, name);
    assert.equal(
      inst.combinerInputLength,
      Object.values(inst.combinerInputBytes).reduce((a, b) => a + b, 0),
      name,
    );
    assert.equal(inst.combinerInputBytes.ss_PQ, inst.components.pqSs, name);
    assert.equal(inst.combinerInputBytes.ss_T, inst.components.tSs, name);
    assert.equal(inst.combinerInputBytes.ct_T, inst.components.tElem, name);
    assert.equal(inst.combinerInputBytes.ek_T, inst.components.tElem, name);
    assert.equal(inst.framework, "CG", name);
    assert.equal(inst.combiner, "C2PRICombiner", name);
    assert.deepEqual(inst.combinerInputOrder, C2PRI_COMBINER_INPUT_ORDER, name);
  }
  assert.equal(getHybridKemInstance("X-Wing"), null);
  assert.equal(getHybridKemInstance(undefined), null);
});

test("labels match the draft, including the X-Wing byte string for MLKEM768-X25519", () => {
  for (const [name, inst] of Object.entries(HYBRID_KEM_INSTANCES)) {
    const both = checkCombinerLabel({ instance: name, label: inst.label, labelHex: inst.labelHex });
    assert.equal(both.status, LABEL_STATUS.LABEL_MATCH, name);
    assert.equal(both.valid, true, name);

    const hexOnly = checkCombinerLabel({ instance: name, labelHex: inst.labelHex.toUpperCase() });
    assert.equal(hexOnly.status, LABEL_STATUS.LABEL_MATCH, name);

    const textOnly = checkCombinerLabel({ instance: name, label: inst.label });
    assert.equal(textOnly.status, LABEL_STATUS.LABEL_MATCH, name);
  }
  // §4.2: MLKEM768-X25519 is identical to X-Wing; its label is \.//^\ (hex 5c2e2f2f5e5c).
  const xwing = HYBRID_KEM_INSTANCES["MLKEM768-X25519"];
  assert.equal(xwing.label, "\\.//^\\");
  assert.equal(xwing.label.length, 6);
  assert.equal(xwing.labelHex, "5c2e2f2f5e5c");
});

test("negative: a wrong, missing or malformed label is rejected", () => {
  const p256 = HYBRID_KEM_INSTANCES["MLKEM768-P256"];
  const x25519 = HYBRID_KEM_INSTANCES["MLKEM768-X25519"];

  const wrongText = checkCombinerLabel({ instance: "MLKEM768-X25519", label: "MLKEM768-X25519" });
  assert.equal(wrongText.status, LABEL_STATUS.LABEL_MISMATCH);
  assert.ok(wrongText.reasons.includes("label_text_mismatch"));

  const wrongHex = checkCombinerLabel({ instance: "MLKEM768-P256", labelHex: "4d4c4b454d3736382d50323537" });
  assert.equal(wrongHex.status, LABEL_STATUS.LABEL_MISMATCH);
  assert.deepEqual(wrongHex.reasons, ["label_hex_mismatch"]);

  const lower = checkCombinerLabel({ instance: "MLKEM768-P256", label: "mlkem768-p256" });
  assert.equal(lower.status, LABEL_STATUS.LABEL_MISMATCH);

  const crossInstance = checkCombinerLabel({ instance: "MLKEM768-P256", label: x25519.label, labelHex: x25519.labelHex });
  assert.equal(crossInstance.status, LABEL_STATUS.LABEL_MISMATCH);
  assert.ok(crossInstance.reasons.includes("label_text_mismatch"));
  assert.ok(crossInstance.reasons.includes("label_hex_mismatch"));

  const disagree = checkCombinerLabel({ instance: "MLKEM768-P256", label: p256.label, labelHex: x25519.labelHex });
  assert.equal(disagree.status, LABEL_STATUS.LABEL_MISMATCH);
  assert.ok(disagree.reasons.includes("label_and_hex_disagree"));

  for (const labelHex of ["abc", "zz".repeat(13), "  " + p256.labelHex, ""]) {
    const bad = checkCombinerLabel({ instance: "MLKEM768-P256", labelHex });
    assert.equal(bad.status, LABEL_STATUS.LABEL_MISMATCH, JSON.stringify(labelHex));
  }
  const oddHex = checkCombinerLabel({ instance: "MLKEM768-P256", labelHex: "abc" });
  assert.ok(oddHex.reasons.includes("label_hex_invalid"));

  const missing = checkCombinerLabel({ instance: "MLKEM768-P256" });
  assert.equal(missing.status, LABEL_STATUS.LABEL_MISMATCH);
  assert.deepEqual(missing.reasons, ["label_missing"]);

  const unknown = checkCombinerLabel({ instance: "X-Wing", label: "\\.//^\\", labelHex: "5c2e2f2f5e5c" });
  assert.equal(unknown.status, LABEL_STATUS.UNKNOWN_INSTANCE);
  assert.equal(unknown.valid, false);
});

test("C2PRI combiner input order is ss_PQ, ss_T, ct_T, ek_T, label (ct_PQ and ek_PQ absent)", () => {
  assert.deepEqual([...C2PRI_COMBINER_INPUT_ORDER], ["ss_PQ", "ss_T", "ct_T", "ek_T", "label"]);
  for (const [name, inst] of Object.entries(HYBRID_KEM_INSTANCES)) {
    const result = checkCombinerInputOrder({
      instance: name,
      combiner: inst.combiner,
      order: [...inst.combinerInputOrder],
      totalBytes: inst.combinerInputLength,
    });
    assert.equal(result.status, INPUT_ORDER_STATUS.ORDER_MATCH, name);
    assert.equal(result.valid, true, name);
    assert.equal(result.expectedCombiner, "C2PRICombiner", name);
  }
  const totals = Object.fromEntries(
    Object.entries(HYBRID_KEM_INSTANCES).map(([name, inst]) => [name, inst.combinerInputLength]),
  );
  assert.deepEqual(totals, { "MLKEM768-P256": 207, "MLKEM768-X25519": 134, "MLKEM1024-P384": 288 });
});

test("negative: a UniversalCombiner order, PQ public inputs or a misplaced label is rejected", () => {
  const name = "MLKEM768-P256";
  const expected = ["ss_PQ", "ss_T", "ct_T", "ek_T", "label"];

  const universal = checkCombinerInputOrder({
    instance: name,
    combiner: "UniversalCombiner",
    order: ["ss_PQ", "ss_T", "ct_PQ", "ct_T", "ek_PQ", "ek_T", "label"],
  });
  assert.equal(universal.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.equal(universal.valid, false);
  assert.ok(universal.reasons.includes("universal_combiner_not_used_by_instance"));
  assert.ok(universal.reasons.includes("pq_public_values_in_combiner"));

  const withPqPublic = checkCombinerInputOrder({
    instance: name,
    combiner: "C2PRICombiner",
    order: ["ss_PQ", "ss_T", "ct_PQ", "ct_T", "ek_T", "label"],
  });
  assert.equal(withPqPublic.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.ok(withPqPublic.reasons.includes("pq_public_values_in_combiner"));

  for (const key of ["ct_PQ", "ek_PQ"]) {
    const withOne = checkCombinerInputOrder({
      instance: name,
      combiner: "C2PRICombiner",
      order: ["ss_PQ", "ss_T", "ct_T", "ek_T", key, "label"],
    });
    assert.equal(withOne.status, INPUT_ORDER_STATUS.ORDER_MISMATCH, key);
    assert.ok(withOne.reasons.includes("pq_public_values_in_combiner"), key);
  }

  const swapped = checkCombinerInputOrder({ instance: name, order: ["ss_T", "ss_PQ", "ct_T", "ek_T", "label"] });
  assert.equal(swapped.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.ok(swapped.reasons.includes("pq_t_swapped"));
  assert.ok(swapped.reasons.includes("order_differs"));

  const labelFirst = checkCombinerInputOrder({ instance: name, order: ["label", "ss_PQ", "ss_T", "ct_T", "ek_T"] });
  assert.equal(labelFirst.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.ok(labelFirst.reasons.includes("label_not_last"));

  const shortened = checkCombinerInputOrder({ instance: name, order: expected.slice(0, 4) });
  assert.equal(shortened.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.ok(shortened.reasons.includes("order_differs"));

  const wrongBytes = checkCombinerInputOrder({ instance: name, order: expected, totalBytes: 208 });
  assert.equal(wrongBytes.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.deepEqual(wrongBytes.reasons, ["input_length_mismatch"]);

  const wrongCombiner = checkCombinerInputOrder({ instance: name, combiner: "UniversalCombiner", order: expected });
  assert.equal(wrongCombiner.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.deepEqual(wrongCombiner.reasons, ["universal_combiner_not_used_by_instance"]);

  const missingOrder = checkCombinerInputOrder({ instance: name });
  assert.equal(missingOrder.status, INPUT_ORDER_STATUS.ORDER_MISMATCH);
  assert.deepEqual(missingOrder.reasons, ["order_missing"]);

  assert.equal(
    checkCombinerInputOrder({ instance: "X-Wing", order: expected }).status,
    INPUT_ORDER_STATUS.UNKNOWN_INSTANCE,
  );
});

test("all 30 Appendix B rows pass label, input order and (PQ, T) key encoding checks", () => {
  const set = verifyVectorSet(data.vectors);
  assert.equal(set.status, VECTOR_STATUS.VECTOR_SET_MATCH);
  assert.equal(set.valid, true);
  assert.equal(set.total, 30);
  assert.equal(set.passed, 30);
  assert.equal(set.failed, 0);
  assert.deepEqual(set.failures, []);

  for (const row of data.vectors) {
    const result = verifyVectorRow(row, conformingDescriptor(row.instance));
    assert.equal(result.status, VECTOR_STATUS.VECTOR_MATCH, row.id);
    assert.equal(result.valid, true, row.id);
    assert.deepEqual(result.reasons, [], row.id);
    assert.equal(result.checks.label.status, LABEL_STATUS.LABEL_MATCH, row.id);
    assert.equal(result.checks.inputOrder.status, INPUT_ORDER_STATUS.ORDER_MATCH, row.id);
    assert.equal(result.checks.keyEncoding.status, KEY_ENCODING_STATUS.ENCODING_MATCH, row.id);
    const inst = HYBRID_KEM_INSTANCES[row.instance];
    assert.equal(result.checks.keyEncoding.parts.ekPqBytes, inst.components.pqEk, row.id);
    assert.equal(result.checks.keyEncoding.parts.ekTBytes, inst.components.tElem, row.id);
  }

  // Same seed -> same PRG(seed)[0:64] -> the two ML-KEM-768 instances share
  // the 1184-byte ek_PQ prefix; ML-KEM-1024 (P-384) differs.
  for (let i = 0; i < 10; i += 1) {
    const p256 = rowsByInstance("MLKEM768-P256")[i];
    const x25519 = rowsByInstance("MLKEM768-X25519")[i];
    const p384 = rowsByInstance("MLKEM1024-P384")[i];
    assert.equal(p256.encapsulation_key.slice(0, 1184 * 2), x25519.encapsulation_key.slice(0, 1184 * 2), p256.id);
    assert.notEqual(p256.encapsulation_key.slice(0, 1184 * 2), p384.encapsulation_key.slice(0, 1184 * 2), p256.id);
  }

  const empty = verifyVectorSet([]);
  assert.equal(empty.status, VECTOR_STATUS.VECTOR_SET_MISMATCH);
  assert.equal(empty.valid, false);
});

test("negative: wrong key encoding, part order, decapsulation key and ciphertext are rejected", () => {
  const p256 = rowsByInstance("MLKEM768-P256")[0];
  const p384 = rowsByInstance("MLKEM1024-P384")[0];
  const x25519 = rowsByInstance("MLKEM768-X25519")[0];
  const p256Inst = HYBRID_KEM_INSTANCES["MLKEM768-P256"];

  const check = (row, extra = {}) =>
    checkKeyEncoding({
      instance: row.instance,
      encapsulationKeyHex: row.encapsulation_key,
      decapsulationKeyHex: row.decapsulation_key,
      seedHex: row.seed,
      ...extra,
    });

  // Compressed SEC1 prefix (0x02) instead of uncompressed 0x04 on the T element.
  for (const row of [p256, p384]) {
    const inst = HYBRID_KEM_INSTANCES[row.instance];
    const tStart = (inst.nEk - inst.components.tElem) * 2;
    const compressed = row.encapsulation_key.slice(0, tStart) + "02" + row.encapsulation_key.slice(tStart + 2);
    const result = check(row, { encapsulationKeyHex: compressed });
    assert.equal(result.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH, row.id);
    assert.ok(result.reasons.includes("ek_t_not_uncompressed_sec1"), row.id);
  }

  // Reversed (T, PQ) concatenation for a NIST curve breaks the 0x04 prefix check.
  const revT = p256.encapsulation_key.slice((p256Inst.nEk - p256Inst.components.tElem) * 2);
  const revPq = p256.encapsulation_key.slice(0, p256Inst.components.pqEk * 2);
  const reversed = check(p256, { encapsulationKeyHex: revT + revPq });
  assert.equal(reversed.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH);
  assert.ok(reversed.reasons.includes("ek_t_not_uncompressed_sec1"));

  // A declared reversed part order is rejected even when the bytes look fine.
  const declaredReversed = check(p256, { partOrder: "T_PQ" });
  assert.equal(declaredReversed.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH);
  assert.deepEqual(declaredReversed.reasons, ["part_order_not_pq_t"]);

  // X25519 T element all zero (low-order public key) is rejected.
  const zeroT = x25519.encapsulation_key.slice(0, 1184 * 2) + "00".repeat(32);
  const zeroResult = check(x25519, { encapsulationKeyHex: zeroT });
  assert.equal(zeroResult.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH);
  assert.ok(zeroResult.reasons.includes("ek_t_all_zero"));

  // Truncated / extended / malformed encapsulation key.
  for (const bad of [
    p256.encapsulation_key.slice(0, -2),
    p256.encapsulation_key + "00",
    "zz" + p256.encapsulation_key.slice(2),
    p256.encapsulation_key.slice(0, -1),
    undefined,
  ]) {
    const result = check(p256, { encapsulationKeyHex: bad });
    assert.equal(result.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH, String(bad).slice(0, 12));
  }
  assert.ok(check(p256, { encapsulationKeyHex: undefined }).reasons.includes("encapsulation_key_missing"));
  assert.ok(check(p256, { encapsulationKeyHex: p256.encapsulation_key + "00" }).reasons.includes("encapsulation_key_length_mismatch"));

  // decapsulation_key must be the seed (seed format, 32 bytes) and equal it.
  const wrongDk = "ff" + p256.seed.slice(2);
  const dkMismatch = check(p256, { decapsulationKeyHex: wrongDk });
  assert.equal(dkMismatch.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH);
  assert.deepEqual(dkMismatch.reasons, ["decapsulation_key_not_seed"]);

  const shortDk = check(p256, { decapsulationKeyHex: p256.seed.slice(0, -2) });
  assert.ok(shortDk.reasons.includes("decapsulation_key_length_mismatch"));

  const shortSeed = check(p256, { seedHex: p256.seed.slice(0, -2) });
  assert.ok(shortSeed.reasons.includes("seed_length_mismatch"));

  // Synthetic ciphertext shapes: ct = ct_PQ (1088 B) || ct_T (65 B, 0x04 prefix).
  const goodCt = "aa".repeat(1088) + "04" + "bb".repeat(64);
  const ctOk = check(p256, { ciphertextHex: goodCt });
  assert.equal(ctOk.status, KEY_ENCODING_STATUS.ENCODING_MATCH);
  assert.equal(ctOk.parts.ctPqBytes, 1088);
  assert.equal(ctOk.parts.ctTBytes, 65);

  const badCtPrefix = "aa".repeat(1088) + "02" + "bb".repeat(64);
  const ctBad = check(p256, { ciphertextHex: badCtPrefix });
  assert.equal(ctBad.status, KEY_ENCODING_STATUS.ENCODING_MISMATCH);
  assert.ok(ctBad.reasons.includes("ct_t_not_uncompressed_sec1"));

  const ctShort = check(p256, { ciphertextHex: goodCt.slice(0, -2) });
  assert.ok(ctShort.reasons.includes("ciphertext_length_mismatch"));

  assert.equal(
    checkKeyEncoding({ instance: "X-Wing", encapsulationKeyHex: p256.encapsulation_key }).status,
    KEY_ENCODING_STATUS.UNKNOWN_INSTANCE,
  );
});

test("negative: a mutated vector row or a mismatched descriptor fails the set", () => {
  const rows = data.vectors.map((row) => ({ ...row }));
  rows[7] = { ...rows[7], encapsulation_key: rows[7].encapsulation_key.slice(0, -2) };

  const single = verifyVectorRow(rows[7], conformingDescriptor(rows[7].instance));
  assert.equal(single.status, VECTOR_STATUS.VECTOR_MISMATCH);
  assert.equal(single.valid, false);
  assert.ok(single.reasons.includes("encapsulation_key_length_mismatch"));

  const set = verifyVectorSet(rows);
  assert.equal(set.status, VECTOR_STATUS.VECTOR_SET_MISMATCH);
  assert.equal(set.valid, false);
  assert.equal(set.passed, 29);
  assert.equal(set.failed, 1);
  assert.equal(set.failures[0].id, "MLKEM768-P256-07");

  // A label from another instance on an otherwise valid X25519 row is rejected.
  const xrow = rowsByInstance("MLKEM768-X25519")[0];
  const wrongLabel = verifyVectorRow(xrow, {
    ...conformingDescriptor("MLKEM768-X25519"),
    label: "MLKEM768-P256",
  });
  assert.equal(wrongLabel.status, VECTOR_STATUS.VECTOR_MISMATCH);
  assert.ok(wrongLabel.reasons.includes("label_text_mismatch"));

  // A UniversalCombiner descriptor on a valid row is rejected.
  const universalDescriptor = verifyVectorRow(xrow, {
    ...conformingDescriptor("MLKEM768-X25519"),
    combiner: "UniversalCombiner",
    order: ["ss_PQ", "ss_T", "ct_PQ", "ct_T", "ek_PQ", "ek_T", "label"],
  });
  assert.equal(universalDescriptor.status, VECTOR_STATUS.VECTOR_MISMATCH);
  assert.ok(universalDescriptor.reasons.includes("pq_public_values_in_combiner"));

  assert.equal(verifyVectorRow(null).status, VECTOR_STATUS.VECTOR_MISMATCH);
  assert.equal(
    verifyVectorRow({ ...xrow, instance: "X-Wing" }).status,
    VECTOR_STATUS.VECTOR_MISMATCH,
  );
});
