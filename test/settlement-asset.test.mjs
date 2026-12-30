import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  evaluateSettlementAsset,
  validateSettlementAssetDescriptor,
  isOfficialSettlementAsset,
  sameSettlementAsset,
  SETTLEMENT_ASSET_OFFICIALITY,
  SETTLEMENT_ASSET_STATUS,
} from "../src/settlement-asset.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/settlement-asset-descriptor.v1.json", import.meta.url)),
);

test("settlement asset vectors: only OFFICIAL can be settled", () => {
  for (const vector of vectors.vectors) {
    const result = evaluateSettlementAsset(vector.descriptor);
    assert.equal(result.status, vector.expect.status, vector.id);
    assert.equal(result.eligible, vector.expect.eligible, vector.id);
    assert.equal(result.settledAllowed, vector.expect.settledAllowed, vector.id);
    assert.deepEqual(result.reasons, vector.expect.reasons, vector.id);
    if (vector.descriptor.officiality !== SETTLEMENT_ASSET_OFFICIALITY.OFFICIAL) {
      assert.notEqual(result.status, SETTLEMENT_ASSET_STATUS.READY, vector.id);
    }
  }
});

test("a TEST asset is never official and never settled", () => {
  const testAsset = vectors.vectors.find((v) => v.id === "test-faucet-asset-is-not-settleable").descriptor;
  assert.equal(validateSettlementAssetDescriptor(testAsset).length, 0);
  assert.equal(isOfficialSettlementAsset(testAsset), false);
  const result = evaluateSettlementAsset(testAsset);
  assert.equal(result.status, SETTLEMENT_ASSET_STATUS.UNAVAILABLE);
  assert.equal(result.settledAllowed, false);
  assert.equal(result.reasons[0], "asset_not_official:TEST");
});

test("sameSettlementAsset compares identity, not case of EVM hex", () => {
  const official = vectors.vectors[0].descriptor;
  assert.equal(sameSettlementAsset(official, { ...official, assetId: official.assetId.toUpperCase().replace("EIP155", "eip155").replace("ERC20", "erc20") }), true);
  assert.equal(sameSettlementAsset(official, { ...official, officiality: "TEST" }), true);
  assert.equal(sameSettlementAsset(official, { ...official, decimals: 18 }), false);
  assert.equal(sameSettlementAsset(official, { ...official, networkId: "eip155:1" }), false);
  assert.equal(sameSettlementAsset(official, { ...official, symbol: "USDT" }), false);
});
