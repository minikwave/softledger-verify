import { test } from "node:test";
import assert from "node:assert/strict";

import {
  assertBoundedTimeoutMs,
  createPermitPool,
  acquirePermitAfterCheck,
  runWithHeldPermit,
  BOUNDED_WAIT_REASON,
} from "../src/bounded-wait.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("an unbounded or invalid timeout is rejected before any wait starts", () => {
  assert.equal(assertBoundedTimeoutMs(25), 25);
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, undefined, null, "25"]) {
    assert.throws(() => assertBoundedTimeoutMs(bad), RangeError);
  }
  assert.throws(() => createPermitPool(0), RangeError);
  assert.throws(() => createPermitPool(1.5), RangeError);
  const pool = createPermitPool(1);
  assert.throws(() => pool.acquire({}), RangeError);
  assert.throws(() => pool.acquire({ timeoutMs: 0 }), RangeError);
});

test("a saturated pool answers TIMEOUT after the bound instead of hanging", async () => {
  const pool = createPermitPool(1);
  const first = await pool.acquire({ timeoutMs: 50 });
  assert.equal(first.ok, true);
  assert.equal(pool.stats().inFlight, 1);

  const started = Date.now();
  const second = await pool.acquire({ timeoutMs: 20 });
  const elapsed = Date.now() - started;
  assert.equal(second.ok, false);
  assert.equal(second.reason, BOUNDED_WAIT_REASON.TIMEOUT);
  assert.ok(elapsed >= 10, `waited ${elapsed} ms`);
  assert.ok(second.waitedMs >= 10);
  assert.equal(pool.stats().waiting, 0);
  assert.equal(pool.stats().inFlight, 1);

  assert.equal(first.permit.release(), true);
  assert.equal(first.permit.release(), false);
  assert.equal(pool.stats().inFlight, 0);
});

test("a waiting caller receives the released permit within its bound", async () => {
  const pool = createPermitPool(1);
  const first = await pool.acquire({ timeoutMs: 50 });
  const waiting = pool.acquire({ timeoutMs: 1000 });
  await sleep(5);
  assert.equal(pool.stats().waiting, 1);
  first.permit.release();
  const second = await waiting;
  assert.equal(second.ok, true);
  assert.equal(second.reason, BOUNDED_WAIT_REASON.ACQUIRED);
  assert.ok(second.waitedMs >= 1);
  assert.equal(pool.stats().inFlight, 1);
  second.permit.release();
  assert.equal(pool.stats().inFlight, 0);
});

test("abort and close wake waiters with their own reason", async () => {
  const pool = createPermitPool(1);
  const held = await pool.acquire({ timeoutMs: 50 });

  const controller = new AbortController();
  const aborted = pool.acquire({ timeoutMs: 1000, signal: controller.signal });
  await sleep(5);
  controller.abort();
  const abortedResult = await aborted;
  assert.equal(abortedResult.ok, false);
  assert.equal(abortedResult.reason, BOUNDED_WAIT_REASON.ABORTED);

  const preAborted = await pool.acquire({
    timeoutMs: 1000,
    signal: AbortSignal.abort(),
  });
  assert.equal(preAborted.reason, BOUNDED_WAIT_REASON.ABORTED);

  const closedWaiter = pool.acquire({ timeoutMs: 1000 });
  await sleep(5);
  pool.close();
  const closedResult = await closedWaiter;
  assert.equal(closedResult.ok, false);
  assert.equal(closedResult.reason, BOUNDED_WAIT_REASON.CLOSED);
  const afterClose = await pool.acquire({ timeoutMs: 10 });
  assert.equal(afterClose.reason, BOUNDED_WAIT_REASON.CLOSED);
  held.permit.release();
});

test("validate first: a rejected precheck consumes no permit and does not wait", async () => {
  const pool = createPermitPool(1);
  const rejected = await acquirePermitAfterCheck(
    pool,
    async () => ({ ok: false, reason: "bad_chain" }),
    { timeoutMs: 20 },
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.stage, "precheck");
  assert.equal(rejected.reason, "bad_chain");
  assert.equal(pool.stats().inFlight, 0);

  const threw = await acquirePermitAfterCheck(
    pool,
    async () => {
      throw new Error("check failed");
    },
    { timeoutMs: 20 },
  );
  assert.equal(threw.ok, false);
  assert.equal(threw.reason, BOUNDED_WAIT_REASON.PRECHECK_THREW);

  const held = await pool.acquire({ timeoutMs: 20 });
  const saturated = await acquirePermitAfterCheck(
    pool,
    async () => ({ ok: true }),
    { timeoutMs: 15 },
  );
  assert.equal(saturated.ok, false);
  assert.equal(saturated.stage, "acquire");
  assert.equal(saturated.reason, BOUNDED_WAIT_REASON.TIMEOUT);
  held.permit.release();

  const acquired = await acquirePermitAfterCheck(
    pool,
    async () => ({ ok: true, checkedId: "q-1" }),
    { timeoutMs: 20 },
  );
  assert.equal(acquired.ok, true);
  assert.equal(acquired.stage, "acquired");
  assert.equal(acquired.checked.checkedId, "q-1");
  acquired.permit.release();
});

test("cleanup is awaited before the permit is released", async () => {
  const pool = createPermitPool(1);
  const order = [];
  const result = await runWithHeldPermit(
    pool,
    { timeoutMs: 20 },
    async (permit) => {
      order.push(`work:released=${permit.released}`);
      throw new Error("caller disconnected");
    },
    async ({ permit, error }) => {
      order.push(`cleanup-start:released=${permit.released}:inFlight=${pool.stats().inFlight}`);
      await sleep(25);
      order.push(`cleanup-end:error=${error.message}`);
    },
  );
  order.push(`after:inFlight=${pool.stats().inFlight}`);
  assert.equal(result.ok, false);
  assert.equal(result.stage, "work");
  assert.equal(result.error.message, "caller disconnected");
  assert.equal(result.cleanupError, null);
  assert.deepEqual(order, [
    "work:released=false",
    "cleanup-start:released=false:inFlight=1",
    "cleanup-end:error=caller disconnected",
    "after:inFlight=0",
  ]);
  assert.equal(pool.stats().inFlight, 0);
});

test("runWithHeldPermit reports success and cleanup failures", async () => {
  const pool = createPermitPool(1);
  const ok = await runWithHeldPermit(
    pool,
    { timeoutMs: 20 },
    async () => "value-1",
    async () => {},
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.value, "value-1");
  assert.equal(pool.stats().inFlight, 0);

  const cleanupFailed = await runWithHeldPermit(
    pool,
    { timeoutMs: 20 },
    async () => "value-2",
    async () => {
      throw new Error("cleanup broke");
    },
  );
  assert.equal(cleanupFailed.ok, false);
  assert.equal(cleanupFailed.stage, "cleanup");
  assert.equal(cleanupFailed.error.message, "cleanup broke");
  assert.equal(pool.stats().inFlight, 0);

  const held = await pool.acquire({ timeoutMs: 20 });
  const timedOut = await runWithHeldPermit(
    pool,
    { timeoutMs: 15 },
    async () => "never",
  );
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.stage, "acquire");
  assert.equal(timedOut.reason, BOUNDED_WAIT_REASON.TIMEOUT);
  held.permit.release();
});
