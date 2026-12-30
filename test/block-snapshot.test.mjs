import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  openBlockSnapshot,
  amendBlockSnapshot,
  recheckBlockSnapshot,
  BlockSnapshotLog,
  BlockSnapshotError,
  BLOCK_SNAPSHOT_ERROR,
  BLOCK_STATE_TIME,
  BLOCK_SNAPSHOT_AMENDMENT_STATUS,
  isCompleteSourceView,
} from "../src/block-snapshot.js";

const vectors = JSON.parse(
  readFileSync(new URL("../vectors/block-snapshot.v1.json", import.meta.url)),
);
const header = vectors.header;
const NETWORK = header.network;

function readerFor(h) {
  return {
    getBlock: async (ref) => {
      if (ref.blockNumber !== undefined) {
        return ref.blockNumber === h.number ? { ...h } : null;
      }
      if (ref.blockHash !== undefined) {
        return ref.blockHash.toLowerCase() === h.hash ? { ...h } : null;
      }
      return null;
    },
  };
}

async function snapshotOf(extra = {}, options = {}) {
  return openBlockSnapshot(readerFor(header), { network: NETWORK, blockNumber: header.number, ...extra }, options);
}

test("openBlockSnapshot pins one block and exposes a complete source view", async () => {
  const snap = await snapshotOf();
  assert.equal(snap.network, NETWORK);
  assert.equal(snap.blockNumber, header.number);
  assert.equal(snap.blockHash, header.hash);
  assert.equal(snap.stateTime, BLOCK_STATE_TIME.BLOCK_END);
  assert.equal(snap.finalityDepth, 12);
  assert.equal(snap.canonical, true);
  const view = snap.sourceView();
  assert.deepEqual(view, {
    network: NETWORK,
    blockNumber: header.number,
    blockHash: header.hash,
    finalityDepth: 12,
    canonical: true,
  });
  assert.equal(isCompleteSourceView(view), true);
  assert.equal(Object.isFrozen(snap), true);
});

test("vector reads: mismatched block, hash or state time are STATE_TIME_MISMATCH; untagged reads are STATE_TIME_UNPINNED", async () => {
  const snap = await snapshotOf();
  for (const vector of vectors.reads) {
    if (vector.at === null) {
      await assert.rejects(
        () => snap.read(async () => ({ value: 1 })),
        (err) =>
          err instanceof BlockSnapshotError &&
          err.code === BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        vector.id,
      );
      continue;
    }
    if (vector.expect === "OK") {
      const out = await snap.read(async () => ({ value: "slot-value", at: vector.at }));
      assert.equal(out.ok, true, vector.id);
      assert.equal(out.value, "slot-value");
      assert.deepEqual(out.sourceView, snap.sourceView());
      assert.equal(snap.assertSame(vector.at), true);
      continue;
    }
    await assert.rejects(
      () => snap.read(async () => ({ value: 1, at: vector.at })),
      (err) =>
        err instanceof BlockSnapshotError && err.code === vector.expect,
      vector.id,
    );
  }
});

test("block-start slot read mixed with a block-end snapshot is STATE_TIME_MISMATCH", async () => {
  // Block N storage is read at block start; the snapshot is pinned to block end.
  const snap = await snapshotOf({}, { stateTime: BLOCK_STATE_TIME.BLOCK_END });
  await assert.rejects(
    () =>
      snap.read(async () => ({
        value: "slot",
        at: { blockNumber: header.number, blockHash: header.hash, stateTime: BLOCK_STATE_TIME.BLOCK_START },
      })),
    (err) => err.code === BLOCK_SNAPSHOT_ERROR.STATE_TIME_MISMATCH,
  );
  const check = snap.checkSame({
    blockNumber: header.number,
    blockHash: header.hash,
    stateTime: BLOCK_STATE_TIME.BLOCK_START,
  });
  assert.equal(check.ok, false);
  assert.equal(check.error, BLOCK_SNAPSHOT_ERROR.STATE_TIME_MISMATCH);
});

test("block-start snapshot accepts only block-start reads", async () => {
  const snap = await snapshotOf({}, { stateTime: BLOCK_STATE_TIME.BLOCK_START });
  const ok = await snap.read(async () => ({
    value: "slot",
    at: { blockNumber: header.number, blockHash: header.hash, stateTime: BLOCK_STATE_TIME.BLOCK_START },
  }));
  assert.equal(ok.value, "slot");
  assert.equal(snap.stateTime, BLOCK_STATE_TIME.BLOCK_START);
});

test("requesting a height with another block hash or another network is rejected at open", async () => {
  await assert.rejects(
    () =>
      openBlockSnapshot(readerFor(header), {
        network: NETWORK,
        blockNumber: header.number,
        blockHash: "0x" + "b".repeat(64),
      }),
    (err) => err.code === BLOCK_SNAPSHOT_ERROR.BLOCK_HASH_MISMATCH,
  );
  await assert.rejects(
    () => openBlockSnapshot(readerFor(header), { network: "eip155:1", blockNumber: header.number }),
    (err) => err.code === BLOCK_SNAPSHOT_ERROR.NETWORK_MISMATCH,
  );
  await assert.rejects(
    () => openBlockSnapshot({}, { network: NETWORK, blockNumber: 1 }),
    (err) => err.code === BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
  );
});

test("reorg amendments are recorded without rewriting the original snapshot", async () => {
  const snap = await snapshotOf();
  for (const vector of vectors.reorg) {
    const amendment = amendBlockSnapshot(snap, vector.observation);
    assert.equal(amendment.status, vector.expect.status, vector.id);
    assert.equal(amendment.reason, vector.expect.reason, vector.id);
    assert.equal(amendment.snapshotId, snap.snapshotId);
    assert.equal(amendment.originalBlockHash, header.hash);
  }
  assert.equal(snap.blockHash, header.hash);

  const log = new BlockSnapshotLog();
  assert.equal(log.register(snap), snap.snapshotId);
  const reorg = amendBlockSnapshot(snap, vectors.reorg[0].observation);
  assert.equal(log.amend(reorg), BLOCK_SNAPSHOT_AMENDMENT_STATUS.AMENDED);
  const history = log.history(snap.snapshotId);
  assert.equal(history.snapshot.blockHash, header.hash);
  assert.equal(history.amendments.length, 1);
  assert.equal(history.amendments[0].originalBlockHash, header.hash);
  assert.equal(history.amendments[0].observedBlockHash, vectors.reorg[0].observation.hash);
  assert.equal(history.current.amended, true);
  assert.equal(history.current.blockHash, vectors.reorg[0].observation.hash);
});

test("recheckBlockSnapshot reads the height again and never throws on lookup failure", async () => {
  const snap = await snapshotOf();
  const reorgReader = {
    getBlock: async () => ({
      network: NETWORK,
      number: header.number,
      hash: "0x" + "e".repeat(64),
      canonical: true,
    }),
  };
  const amendment = await recheckBlockSnapshot(snap, reorgReader);
  assert.equal(amendment.status, BLOCK_SNAPSHOT_AMENDMENT_STATUS.AMENDED);
  assert.equal(amendment.reason, "REORG_DETECTED");

  const failing = {
    getBlock: async () => {
      throw new Error("lookup unavailable");
    },
  };
  const unknown = await recheckBlockSnapshot(snap, failing);
  assert.equal(unknown.status, BLOCK_SNAPSHOT_AMENDMENT_STATUS.UNKNOWN);
  assert.equal(unknown.reason, "LOOKUP_FAILED");
});

test("a closed snapshot refuses further reads", async () => {
  const snap = await snapshotOf();
  snap.close();
  await assert.rejects(
    () =>
      snap.read(async () => ({
        value: 1,
        at: { blockNumber: header.number, blockHash: header.hash, stateTime: BLOCK_STATE_TIME.BLOCK_END },
      })),
    (err) => err.code === BLOCK_SNAPSHOT_ERROR.SNAPSHOT_CLOSED,
  );
});
