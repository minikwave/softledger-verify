/**
 * SoftLedger block snapshot — one verdict reads one {blockNumber, blockHash}.
 *
 * A state read must be pinned to exactly one block and one state time. Two
 * reads at "the same block number" can still disagree when one reflects
 * block-start state (for example a contract storage slot) and the other
 * block-end state (for example code or balance), or when a reorg replaced the
 * block at that height. This module makes the disagreement explicit instead of
 * averaging it into one number:
 *
 *   STATE_TIME_MISMATCH  a read does not share the snapshot's block identity
 *                        or state time
 *   STATE_TIME_UNPINNED  a read carries no block identity or state time
 *                        (an unpinned "latest" read)
 *   BLOCK_HASH_MISMATCH  the header at the requested height carries another hash
 *   BLOCK_NUMBER_MISMATCH the header carries another height
 *   NETWORK_MISMATCH     the header belongs to another network
 *   BLOCK_HEADER_INVALID the reader returned no usable header
 *   SNAPSHOT_CLOSED      the snapshot was closed and cannot be read again
 *
 * A reorg never rewrites evidence: `amendBlockSnapshot` returns an amendment
 * record and the original snapshot stays frozen.
 *
 * The module never talks to a network. The caller injects a block reader:
 *
 *   reader.getBlock({ network, blockNumber?, blockHash? })
 *     -> { network, number, hash, parentHash?, canonical?, finalityDepth? }
 */
import { createHash } from "node:crypto";

/** State time a read reflects inside one block. */
export const BLOCK_STATE_TIME = Object.freeze({
  BLOCK_START: "block_start",
  BLOCK_END: "block_end",
});

const STATE_TIMES = new Set(Object.values(BLOCK_STATE_TIME));

/** Error codes thrown by BlockSnapshotError. */
export const BLOCK_SNAPSHOT_ERROR = Object.freeze({
  STATE_TIME_MISMATCH: "STATE_TIME_MISMATCH",
  STATE_TIME_UNPINNED: "STATE_TIME_UNPINNED",
  BLOCK_HASH_MISMATCH: "BLOCK_HASH_MISMATCH",
  BLOCK_NUMBER_MISMATCH: "BLOCK_NUMBER_MISMATCH",
  NETWORK_MISMATCH: "NETWORK_MISMATCH",
  BLOCK_HEADER_INVALID: "BLOCK_HEADER_INVALID",
  SNAPSHOT_CLOSED: "SNAPSHOT_CLOSED",
});

export const BLOCK_SNAPSHOT_SCHEMA = "softledger.block-snapshot.v1";
export const BLOCK_SNAPSHOT_AMENDMENT_SCHEMA =
  "softledger.block-snapshot-amendment.v1";

export const BLOCK_SNAPSHOT_AMENDMENT_STATUS = Object.freeze({
  UNCHANGED: "UNCHANGED",
  AMENDED: "AMENDED",
  UNKNOWN: "UNKNOWN",
});

export const BLOCK_SNAPSHOT_AMENDMENT_REASON = Object.freeze({
  REORG_DETECTED: "REORG_DETECTED",
  BLOCK_NOT_CANONICAL: "BLOCK_NOT_CANONICAL",
  LOOKUP_FAILED: "LOOKUP_FAILED",
});

export class BlockSnapshotError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [detail]
   */
  constructor(code, message, detail) {
    super(message);
    this.name = "BlockSnapshotError";
    this.code = code;
    this.detail = detail ?? null;
  }
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizeBlockNumber(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]{0,15})$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  return null;
}

function sameHash(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    a.length > 0 &&
    a.toLowerCase() === b.toLowerCase()
  );
}

function normalizeFinalityDepth(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function snapshotIdOf(network, blockNumber, blockHash, stateTime) {
  return createHash("sha256")
    .update(
      `${BLOCK_SNAPSHOT_SCHEMA}:${network}:${blockNumber}:${blockHash.toLowerCase()}:${stateTime}`,
      "utf8",
    )
    .digest("hex");
}

/**
 * Open a block snapshot pinned to exactly one block.
 *
 * @param {{ getBlock: (ref: { network: string, blockNumber?: number,
 *                              blockHash?: string }) => any }} reader
 * @param {{ network: string, blockNumber?: number | string, blockHash?: string }} target
 * @param {{ stateTime?: "block_start" | "block_end" }} [options]
 * @returns {Promise<any>} frozen snapshot
 */
export async function openBlockSnapshot(reader, target, options = {}) {
  if (!reader || typeof reader.getBlock !== "function") {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "block reader with getBlock() is required",
    );
  }
  if (!target || !isNonEmptyString(target.network)) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.NETWORK_MISMATCH,
      "target.network is required",
    );
  }
  const requestedNumber =
    target.blockNumber === undefined ? null : normalizeBlockNumber(target.blockNumber);
  if (target.blockNumber !== undefined && requestedNumber === null) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "target.blockNumber must be a non-negative integer",
    );
  }
  const requestedHash =
    target.blockHash === undefined ? null : target.blockHash;
  if (target.blockHash !== undefined && !isNonEmptyString(requestedHash)) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "target.blockHash must be a non-empty string",
    );
  }
  if (requestedNumber === null && requestedHash === null) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "target needs blockNumber or blockHash",
    );
  }
  const stateTime = options.stateTime ?? BLOCK_STATE_TIME.BLOCK_END;
  if (!STATE_TIMES.has(stateTime)) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "stateTime must be block_start or block_end",
    );
  }

  const header = await reader.getBlock({
    network: target.network,
    ...(requestedNumber !== null ? { blockNumber: requestedNumber } : {}),
    ...(requestedHash !== null ? { blockHash: requestedHash } : {}),
  });

  if (!header || typeof header !== "object") {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "block reader returned no header",
    );
  }
  if (header.network !== target.network) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.NETWORK_MISMATCH,
      `header network ${String(header.network)} != requested ${target.network}`,
      { expected: target.network, observed: header.network ?? null },
    );
  }
  const blockNumber = normalizeBlockNumber(header.number);
  if (blockNumber === null) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "block header needs an integer number",
    );
  }
  if (!isNonEmptyString(header.hash)) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "block header needs a hash",
    );
  }
  if (requestedNumber !== null && blockNumber !== requestedNumber) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_NUMBER_MISMATCH,
      `header number ${blockNumber} != requested ${requestedNumber}`,
      { expected: requestedNumber, observed: blockNumber },
    );
  }
  if (requestedHash !== null && !sameHash(header.hash, requestedHash)) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HASH_MISMATCH,
      "header hash != requested blockHash",
      { expected: requestedHash, observed: header.hash },
    );
  }

  const blockHash = header.hash;
  const canonical =
    header.canonical === true ? true : header.canonical === false ? false : null;
  const finalityDepth = normalizeFinalityDepth(header.finalityDepth);
  const parentHash = isNonEmptyString(header.parentHash) ? header.parentHash : null;
  const snapshotId = snapshotIdOf(
    target.network,
    blockNumber,
    blockHash,
    stateTime,
  );

  const pin = Object.freeze({
    network: target.network,
    blockNumber,
    blockHash,
    stateTime,
  });

  let closed = false;

  function checkSame(observed) {
    if (
      !observed ||
      typeof observed !== "object" ||
      (observed.blockNumber === undefined &&
        observed.blockHash === undefined &&
        observed.stateTime === undefined)
    ) {
      return {
        ok: false,
        error: BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        expected: pin,
        observed: observed ?? null,
      };
    }
    const obsNumber =
      observed.blockNumber === undefined
        ? null
        : normalizeBlockNumber(observed.blockNumber);
    const obsHash =
      observed.blockHash === undefined ? null : observed.blockHash;
    const obsStateTime = observed.stateTime ?? null;
    if (obsNumber === null && !isNonEmptyString(obsHash)) {
      return {
        ok: false,
        error: BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        expected: pin,
        observed,
      };
    }
    if (obsNumber === null || !isNonEmptyString(obsHash) || obsStateTime === null) {
      return {
        ok: false,
        error: BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        expected: pin,
        observed,
      };
    }
    if (
      obsNumber !== blockNumber ||
      !sameHash(obsHash, blockHash) ||
      obsStateTime !== stateTime
    ) {
      return {
        ok: false,
        error: BLOCK_SNAPSHOT_ERROR.STATE_TIME_MISMATCH,
        expected: pin,
        observed: {
          blockNumber: obsNumber,
          blockHash: obsHash,
          stateTime: obsStateTime,
        },
      };
    }
    return { ok: true, error: null, expected: pin, observed: pin };
  }

  function assertSame(observed) {
    const result = checkSame(observed);
    if (!result.ok) {
      throw new BlockSnapshotError(
        result.error,
        `${result.error}: read at ${JSON.stringify(result.observed)} does not match snapshot ${snapshotId}`,
        { expected: pin, observed: result.observed },
      );
    }
    return true;
  }

  /**
   * Run one state read inside this snapshot.
   *
   * `fn(pin)` receives the frozen pin and must return
   * `{ value, at: { blockNumber, blockHash, stateTime } }`.
   * An untagged result is STATE_TIME_UNPINNED; a mismatched tag is
   * STATE_TIME_MISMATCH.
   */
  async function read(fn) {
    if (closed) {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.SNAPSHOT_CLOSED,
        "block snapshot is closed",
      );
    }
    if (typeof fn !== "function") {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        "read() needs a function that receives the pin",
      );
    }
    const result = await fn(pin);
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        "read() must return { value, at }",
      );
    }
    if (!result.at || typeof result.at !== "object") {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.STATE_TIME_UNPINNED,
        "read() result carries no block tag (at)",
        { observed: null, expected: pin },
      );
    }
    assertSame(result.at);
    return { ok: true, value: result.value, sourceView: sourceView() };
  }

  function sourceView() {
    return Object.freeze({
      network: target.network,
      blockNumber,
      blockHash,
      finalityDepth,
      canonical,
    });
  }

  function close() {
    closed = true;
  }

  return Object.freeze({
    schema: BLOCK_SNAPSHOT_SCHEMA,
    snapshotId,
    network: target.network,
    blockNumber,
    blockHash,
    parentHash,
    stateTime,
    finalityDepth,
    canonical,
    pin,
    checkSame,
    assertSame,
    read,
    sourceView,
    close,
  });
}

/**
 * Compare a re-read of the block against the snapshot and return an amendment.
 * The original snapshot is not modified.
 *
 * @param {any} snapshot
 * @param {{ network: string, number?: number | string, blockNumber?: number | string,
 *           hash?: string, blockHash?: string, canonical?: boolean | null }} observation
 */
export function amendBlockSnapshot(snapshot, observation) {
  if (!snapshot || typeof snapshot !== "object" || !snapshot.snapshotId) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
      "snapshot is required",
    );
  }
  if (!observation || typeof observation !== "object") {
    return {
      schema: BLOCK_SNAPSHOT_AMENDMENT_SCHEMA,
      snapshotId: snapshot.snapshotId,
      network: snapshot.network,
      blockNumber: snapshot.blockNumber,
      originalBlockHash: snapshot.blockHash,
      observedBlockHash: null,
      status: BLOCK_SNAPSHOT_AMENDMENT_STATUS.UNKNOWN,
      reason: BLOCK_SNAPSHOT_AMENDMENT_REASON.LOOKUP_FAILED,
    };
  }
  if (observation.network !== snapshot.network) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.NETWORK_MISMATCH,
      `observation network ${String(observation.network)} != snapshot ${snapshot.network}`,
    );
  }
  const observedNumber = normalizeBlockNumber(
    observation.number ?? observation.blockNumber,
  );
  if (observedNumber !== snapshot.blockNumber) {
    throw new BlockSnapshotError(
      BLOCK_SNAPSHOT_ERROR.BLOCK_NUMBER_MISMATCH,
      `observation number ${String(observedNumber)} != snapshot ${snapshot.blockNumber}`,
    );
  }
  const observedHash = observation.hash ?? observation.blockHash ?? null;
  if (!isNonEmptyString(observedHash)) {
    return {
      schema: BLOCK_SNAPSHOT_AMENDMENT_SCHEMA,
      snapshotId: snapshot.snapshotId,
      network: snapshot.network,
      blockNumber: snapshot.blockNumber,
      originalBlockHash: snapshot.blockHash,
      observedBlockHash: null,
      status: BLOCK_SNAPSHOT_AMENDMENT_STATUS.UNKNOWN,
      reason: BLOCK_SNAPSHOT_AMENDMENT_REASON.LOOKUP_FAILED,
    };
  }
  const same = sameHash(observedHash, snapshot.blockHash);
  const canonical =
    observation.canonical === true
      ? true
      : observation.canonical === false
        ? false
        : same;

  if (same && canonical === true) {
    return {
      schema: BLOCK_SNAPSHOT_AMENDMENT_SCHEMA,
      snapshotId: snapshot.snapshotId,
      network: snapshot.network,
      blockNumber: snapshot.blockNumber,
      originalBlockHash: snapshot.blockHash,
      observedBlockHash: observedHash,
      status: BLOCK_SNAPSHOT_AMENDMENT_STATUS.UNCHANGED,
      reason: null,
    };
  }
  const reason =
    canonical === false
      ? BLOCK_SNAPSHOT_AMENDMENT_REASON.BLOCK_NOT_CANONICAL
      : BLOCK_SNAPSHOT_AMENDMENT_REASON.REORG_DETECTED;
  return {
    schema: BLOCK_SNAPSHOT_AMENDMENT_SCHEMA,
    snapshotId: snapshot.snapshotId,
    network: snapshot.network,
    blockNumber: snapshot.blockNumber,
    originalBlockHash: snapshot.blockHash,
    observedBlockHash: observedHash,
    observedCanonical: canonical,
    status: BLOCK_SNAPSHOT_AMENDMENT_STATUS.AMENDED,
    reason,
  };
}

/**
 * Re-read the block height through the reader and return an amendment.
 * A failed lookup is UNKNOWN, never AMENDED and never an exception.
 */
export async function recheckBlockSnapshot(snapshot, reader) {
  if (!reader || typeof reader.getBlock !== "function") {
    return {
      schema: BLOCK_SNAPSHOT_AMENDMENT_SCHEMA,
      snapshotId: snapshot?.snapshotId ?? null,
      network: snapshot?.network ?? null,
      blockNumber: snapshot?.blockNumber ?? null,
      originalBlockHash: snapshot?.blockHash ?? null,
      observedBlockHash: null,
      status: BLOCK_SNAPSHOT_AMENDMENT_STATUS.UNKNOWN,
      reason: BLOCK_SNAPSHOT_AMENDMENT_REASON.LOOKUP_FAILED,
    };
  }
  let header;
  try {
    header = await reader.getBlock({
      network: snapshot.network,
      blockNumber: snapshot.blockNumber,
    });
  } catch {
    return {
      schema: BLOCK_SNAPSHOT_AMENDMENT_SCHEMA,
      snapshotId: snapshot.snapshotId,
      network: snapshot.network,
      blockNumber: snapshot.blockNumber,
      originalBlockHash: snapshot.blockHash,
      observedBlockHash: null,
      status: BLOCK_SNAPSHOT_AMENDMENT_STATUS.UNKNOWN,
      reason: BLOCK_SNAPSHOT_AMENDMENT_REASON.LOOKUP_FAILED,
    };
  }
  return amendBlockSnapshot(snapshot, header);
}

/**
 * Amendment history for block snapshots. The original snapshot and every
 * amendment are kept; nothing is overwritten.
 */
export class BlockSnapshotLog {
  constructor() {
    this._snapshots = new Map();
    this._amendments = new Map();
  }

  /** Register a snapshot. Returns the snapshotId. */
  register(snapshot) {
    if (!snapshot || typeof snapshot !== "object" || !snapshot.snapshotId) {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
        "snapshot is required",
      );
    }
    if (!this._snapshots.has(snapshot.snapshotId)) {
      this._snapshots.set(snapshot.snapshotId, snapshot);
      this._amendments.set(snapshot.snapshotId, []);
    }
    return snapshot.snapshotId;
  }

  /** Append an amendment for a registered snapshot. */
  amend(amendment) {
    if (!amendment || typeof amendment !== "object" || !amendment.snapshotId) {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.BLOCK_HEADER_INVALID,
        "amendment is required",
      );
    }
    if (!this._snapshots.has(amendment.snapshotId)) {
      throw new BlockSnapshotError(
        BLOCK_SNAPSHOT_ERROR.SNAPSHOT_CLOSED,
        "unknown snapshotId for amendment",
      );
    }
    this._amendments.get(amendment.snapshotId).push(Object.freeze({ ...amendment }));
    return amendment.status;
  }

  /** Snapshot plus every amendment observed for it, in arrival order. */
  history(snapshotId) {
    const snapshot = this._snapshots.get(snapshotId);
    if (!snapshot) return null;
    const amendments = [...this._amendments.get(snapshotId)];
    const last = amendments.at(-1) ?? null;
    return {
      snapshot,
      amendments,
      current: {
        blockNumber: snapshot.blockNumber,
        blockHash: last?.observedBlockHash ?? snapshot.blockHash,
        canonical:
          last && last.status === BLOCK_SNAPSHOT_AMENDMENT_STATUS.AMENDED
            ? false
            : snapshot.canonical,
        amended: amendments.some(
          (a) => a.status === BLOCK_SNAPSHOT_AMENDMENT_STATUS.AMENDED,
        ),
      },
    };
  }

  snapshotIds() {
    return [...this._snapshots.keys()];
  }
}

/**
 * A complete source view carries all five fields a receipt envelope requires.
 * @param {{ network?: unknown, blockNumber?: unknown, blockHash?: unknown,
 *           finalityDepth?: unknown, canonical?: unknown }} view
 */
export function isCompleteSourceView(view) {
  return Boolean(
    view &&
      typeof view === "object" &&
      isNonEmptyString(view.network) &&
      Number.isSafeInteger(view.blockNumber) &&
      view.blockNumber >= 0 &&
      isNonEmptyString(view.blockHash) &&
      Number.isSafeInteger(view.finalityDepth) &&
      view.finalityDepth >= 0 &&
      typeof view.canonical === "boolean",
  );
}
