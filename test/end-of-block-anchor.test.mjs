import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  resolveEndOfBlockAnchor,
  isValidEndOfBlockAnchor,
  assertEndOfBlockAnchor,
  createEndOfBlockAnchorResolver,
  BlockSnapshotError,
  BLOCK_SNAPSHOT_ERROR,
  BLOCK_STATE_TIME,
  END_OF_BLOCK_ANCHOR_SCHEMA,
} from "../src/block-snapshot.js";

const vectors = JSON.parse(
  readFileSync(
    new URL("../vectors/end-of-block-anchor.v1.json", import.meta.url),
    "utf8",
  ),
);
const { snapshotBlock, nextBlock } = vectors;
const NETWORK = snapshotBlock.network;
const N = snapshotBlock.number;

function readerWith(overrides = {}) {
  const calls = [];
  return {
    calls,
    getBlock: async (ref) => {
      calls.push({ ...ref });
      if (overrides.getBlock) return overrides.getBlock(ref);
      if (ref.blockNumber === nextBlock.number) return { ...nextBlock };
      if (ref.blockNumber === snapshotBlock.number) return { ...snapshotBlock };
      return null;
    },
  };
}

test("the end-of-block anchor is block N+1 with txIndex 0 and is frozen", async () => {
  const reader = readerWith();
  const anchor = await resolveEndOfBlockAnchor(reader, { network: NETWORK, blockNumber: N });
  assert.equal(anchor.schema, END_OF_BLOCK_ANCHOR_SCHEMA);
  assert.equal(anchor.network, NETWORK);
  assert.equal(anchor.snapshotBlockNumber, N);
  assert.equal(anchor.anchorBlockNumber, N + 1);
  assert.equal(anchor.anchorBlockHash, nextBlock.hash);
  assert.equal(anchor.txIndex, 0);
  assert.equal(anchor.stateTime, BLOCK_STATE_TIME.BLOCK_END);
  assert.equal(Object.isFrozen(anchor), true);
  assert.deepEqual(reader.calls, [{ network: NETWORK, blockNumber: N + 1 }]);
  assert.equal(isValidEndOfBlockAnchor(anchor), true);
  assert.equal(assertEndOfBlockAnchor(anchor, { snapshotBlockNumber: N }), true);
});

test("the classic block-start anchor (hash(N), txIndex 0) is rejected", () => {
  const classic = vectors.classicBlockStartAnchor;
  assert.equal(isValidEndOfBlockAnchor(classic), false);
  assert.throws(
    () => assertEndOfBlockAnchor(classic, { snapshotBlockNumber: N }),
    (error) =>
      error instanceof BlockSnapshotError &&
      error.code === BLOCK_SNAPSHOT_ERROR.STATE_TIME_MISMATCH,
  );
  const wrongIndex = {
    schema: END_OF_BLOCK_ANCHOR_SCHEMA,
    network: NETWORK,
    snapshotBlockNumber: N,
    anchorBlockNumber: N + 1,
    anchorBlockHash: nextBlock.hash,
    txIndex: 1,
    stateTime: BLOCK_STATE_TIME.BLOCK_END,
  };
  assert.equal(isValidEndOfBlockAnchor(wrongIndex), false);
  assert.throws(
    () => assertEndOfBlockAnchor(wrongIndex),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.STATE_TIME_MISMATCH,
  );
});

test("assertEndOfBlockAnchor rejects an anchor resolved for another snapshot block", async () => {
  const anchor = await resolveEndOfBlockAnchor(readerWith(), {
    network: NETWORK,
    blockNumber: N,
  });
  assert.throws(
    () => assertEndOfBlockAnchor(anchor, { snapshotBlockNumber: N + 5 }),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.STATE_TIME_MISMATCH,
  );
});

test("a missing next block fails closed and never falls back to block N", async () => {
  const calls = [];
  const reader = {
    getBlock: async (ref) => {
      calls.push({ ...ref });
      return ref.blockNumber === N ? { ...snapshotBlock } : null;
    },
  };
  await assert.rejects(
    () => resolveEndOfBlockAnchor(reader, { network: NETWORK, blockNumber: N }),
    (error) =>
      error instanceof BlockSnapshotError &&
      error.code === BLOCK_SNAPSHOT_ERROR.NEXT_BLOCK_UNAVAILABLE,
  );
  assert.deepEqual(calls, [{ network: NETWORK, blockNumber: N + 1 }]);
});

test("a throwing reader, a wrong number and a wrong network are rejected", async () => {
  const throwing = {
    getBlock: async () => {
      throw new Error("head not ready");
    },
  };
  await assert.rejects(
    () => resolveEndOfBlockAnchor(throwing, { network: NETWORK, blockNumber: N }),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.NEXT_BLOCK_UNAVAILABLE,
  );

  const wrongNumber = readerWith({
    getBlock: (ref) =>
      ref.blockNumber === N + 1 ? { ...vectors.wrongNumberHeader } : null,
  });
  await assert.rejects(
    () => resolveEndOfBlockAnchor(wrongNumber, { network: NETWORK, blockNumber: N }),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.BLOCK_NUMBER_MISMATCH,
  );

  const wrongNetwork = readerWith({
    getBlock: (ref) =>
      ref.blockNumber === N + 1 ? { ...vectors.wrongNetworkHeader } : null,
  });
  await assert.rejects(
    () => resolveEndOfBlockAnchor(wrongNetwork, { network: NETWORK, blockNumber: N }),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.NETWORK_MISMATCH,
  );

  const calls = [];
  const notCalled = {
    getBlock: async (ref) => {
      calls.push(ref);
      return null;
    },
  };
  await assert.rejects(
    () =>
      resolveEndOfBlockAnchor(notCalled, {
        network: NETWORK,
        blockNumber: Number.MAX_SAFE_INTEGER,
      }),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.NEXT_BLOCK_UNAVAILABLE,
  );
  assert.equal(calls.length, 0);
});

test("the resolver shares one N+1 lookup per block across a batch and is bounded", async () => {
  const calls = [];
  const reader = {
    getBlock: async (ref) => {
      calls.push(ref.blockNumber);
      return { ...nextBlock, number: ref.blockNumber };
    },
  };
  const resolver = createEndOfBlockAnchorResolver(reader, { maxEntries: 2 });
  const [a, b, c] = await Promise.all([
    resolver.resolve({ network: NETWORK, blockNumber: 100 }),
    resolver.resolve({ network: NETWORK, blockNumber: 100 }),
    resolver.resolve({ network: NETWORK, blockNumber: 100 }),
  ]);
  assert.equal(a.anchorBlockNumber, 101);
  assert.equal(b.anchorBlockHash, a.anchorBlockHash);
  assert.equal(c.anchorBlockNumber, 101);
  assert.deepEqual(calls, [101]);
  assert.deepEqual(resolver.stats(), { size: 1, maxEntries: 2 });

  await resolver.resolve({ network: NETWORK, blockNumber: 101 });
  await resolver.resolve({ network: NETWORK, blockNumber: 102 });
  assert.equal(resolver.stats().size, 2);
  assert.deepEqual(calls, [101, 102, 103]);
  // Block 100 was evicted as the oldest entry, so it is looked up again.
  await resolver.resolve({ network: NETWORK, blockNumber: 100 });
  assert.deepEqual(calls, [101, 102, 103, 101]);
  resolver.clear();
  assert.equal(resolver.stats().size, 0);
});

test("a failed lookup is evicted so a later call can retry", async () => {
  let available = false;
  const calls = [];
  const reader = {
    getBlock: async (ref) => {
      calls.push(ref.blockNumber);
      return available ? { ...nextBlock, number: ref.blockNumber } : null;
    },
  };
  const resolver = createEndOfBlockAnchorResolver(reader);
  await assert.rejects(
    () => resolver.resolve({ network: NETWORK, blockNumber: 500 }),
    (error) => error.code === BLOCK_SNAPSHOT_ERROR.NEXT_BLOCK_UNAVAILABLE,
  );
  assert.equal(resolver.stats().size, 0);
  available = true;
  const anchor = await resolver.resolve({ network: NETWORK, blockNumber: 500 });
  assert.equal(anchor.anchorBlockNumber, 501);
  assert.deepEqual(calls, [501, 501]);
  assert.equal(resolver.stats().size, 1);
});
