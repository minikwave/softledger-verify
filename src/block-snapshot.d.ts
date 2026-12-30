export const BLOCK_STATE_TIME: {
  readonly BLOCK_START: "block_start";
  readonly BLOCK_END: "block_end";
};

export type BlockStateTime = (typeof BLOCK_STATE_TIME)[keyof typeof BLOCK_STATE_TIME];

export const BLOCK_SNAPSHOT_ERROR: {
  readonly STATE_TIME_MISMATCH: "STATE_TIME_MISMATCH";
  readonly STATE_TIME_UNPINNED: "STATE_TIME_UNPINNED";
  readonly BLOCK_HASH_MISMATCH: "BLOCK_HASH_MISMATCH";
  readonly BLOCK_NUMBER_MISMATCH: "BLOCK_NUMBER_MISMATCH";
  readonly NETWORK_MISMATCH: "NETWORK_MISMATCH";
  readonly BLOCK_HEADER_INVALID: "BLOCK_HEADER_INVALID";
  readonly SNAPSHOT_CLOSED: "SNAPSHOT_CLOSED";
  readonly NEXT_BLOCK_UNAVAILABLE: "NEXT_BLOCK_UNAVAILABLE";
};

export type BlockSnapshotErrorCode =
  (typeof BLOCK_SNAPSHOT_ERROR)[keyof typeof BLOCK_SNAPSHOT_ERROR];

export const BLOCK_SNAPSHOT_SCHEMA: "softledger.block-snapshot.v1";
export const END_OF_BLOCK_ANCHOR_SCHEMA: "softledger.end-of-block-anchor.v1";
export const END_OF_BLOCK_ANCHOR_TX_INDEX: 0;
export const BLOCK_SNAPSHOT_AMENDMENT_SCHEMA: "softledger.block-snapshot-amendment.v1";

export const BLOCK_SNAPSHOT_AMENDMENT_STATUS: {
  readonly UNCHANGED: "UNCHANGED";
  readonly AMENDED: "AMENDED";
  readonly UNKNOWN: "UNKNOWN";
};

export type BlockSnapshotAmendmentStatus =
  (typeof BLOCK_SNAPSHOT_AMENDMENT_STATUS)[keyof typeof BLOCK_SNAPSHOT_AMENDMENT_STATUS];

export const BLOCK_SNAPSHOT_AMENDMENT_REASON: {
  readonly REORG_DETECTED: "REORG_DETECTED";
  readonly BLOCK_NOT_CANONICAL: "BLOCK_NOT_CANONICAL";
  readonly LOOKUP_FAILED: "LOOKUP_FAILED";
};

export class BlockSnapshotError extends Error {
  readonly code: BlockSnapshotErrorCode;
  readonly detail: Record<string, unknown> | null;
  constructor(
    code: BlockSnapshotErrorCode,
    message: string,
    detail?: Record<string, unknown>,
  );
}

export type BlockHeader = {
  network: string;
  number: number;
  hash: string;
  parentHash?: string;
  canonical?: boolean;
  finalityDepth?: number;
};

export type BlockReader = {
  getBlock(ref: {
    network: string;
    blockNumber?: number;
    blockHash?: string;
  }): BlockHeader | Promise<BlockHeader>;
};

export type BlockPin = {
  readonly network: string;
  readonly blockNumber: number;
  readonly blockHash: string;
  readonly stateTime: BlockStateTime;
};

export type SourceView = {
  network: string;
  blockNumber: number;
  blockHash: string;
  finalityDepth: number;
  canonical: boolean;
};

export type BlockReadTag = {
  blockNumber: number;
  blockHash: string;
  stateTime: BlockStateTime;
};

export type BlockSnapshot = {
  readonly schema: typeof BLOCK_SNAPSHOT_SCHEMA;
  readonly snapshotId: string;
  readonly network: string;
  readonly blockNumber: number;
  readonly blockHash: string;
  readonly parentHash: string | null;
  readonly stateTime: BlockStateTime;
  readonly finalityDepth: number | null;
  readonly canonical: boolean | null;
  readonly pin: BlockPin;
  checkSame(observed: unknown): {
    ok: boolean;
    error: BlockSnapshotErrorCode | null;
    expected: BlockPin;
    observed: unknown;
  };
  assertSame(observed: unknown): true;
  read<T>(
    fn: (pin: BlockPin) => Promise<{ value: T; at: BlockReadTag }> | { value: T; at: BlockReadTag },
  ): Promise<{ ok: true; value: T; sourceView: SourceView }>;
  sourceView(): SourceView;
  close(): void;
};

export function openBlockSnapshot(
  reader: BlockReader,
  target: {
    network: string;
    blockNumber?: number | string;
    blockHash?: string;
  },
  options?: { stateTime?: BlockStateTime },
): Promise<BlockSnapshot>;

export type BlockSnapshotAmendment = {
  schema: typeof BLOCK_SNAPSHOT_AMENDMENT_SCHEMA;
  snapshotId: string;
  network: string;
  blockNumber: number;
  originalBlockHash: string;
  observedBlockHash: string | null;
  observedCanonical?: boolean;
  status: BlockSnapshotAmendmentStatus;
  reason: string | null;
};

export function amendBlockSnapshot(
  snapshot: BlockSnapshot,
  observation: Record<string, unknown>,
): BlockSnapshotAmendment;

export function recheckBlockSnapshot(
  snapshot: BlockSnapshot,
  reader: BlockReader,
): Promise<BlockSnapshotAmendment>;

export class BlockSnapshotLog {
  register(snapshot: BlockSnapshot): string;
  amend(amendment: BlockSnapshotAmendment): BlockSnapshotAmendmentStatus;
  history(snapshotId: string): {
    snapshot: BlockSnapshot;
    amendments: BlockSnapshotAmendment[];
    current: {
      blockNumber: number;
      blockHash: string;
      canonical: boolean | null;
      amended: boolean;
    };
  } | null;
  snapshotIds(): string[];
}

export function isCompleteSourceView(view: unknown): view is SourceView;

export type EndOfBlockAnchor = {
  readonly schema: typeof END_OF_BLOCK_ANCHOR_SCHEMA;
  readonly network: string;
  readonly snapshotBlockNumber: number;
  readonly anchorBlockNumber: number;
  readonly anchorBlockHash: string;
  readonly txIndex: typeof END_OF_BLOCK_ANCHOR_TX_INDEX;
  readonly stateTime: "block_end";
  readonly canonical: boolean | null;
  readonly finalityDepth: number | null;
};

export function resolveEndOfBlockAnchor(
  reader: BlockReader,
  target: { network: string; blockNumber: number | string },
): Promise<EndOfBlockAnchor>;

export function isValidEndOfBlockAnchor(anchor: unknown): anchor is EndOfBlockAnchor;

export function assertEndOfBlockAnchor(
  anchor: unknown,
  expected?: { snapshotBlockNumber?: number },
): true;

export function createEndOfBlockAnchorResolver(
  reader: BlockReader,
  options?: { maxEntries?: number },
): {
  resolve(target: { network: string; blockNumber: number | string }): Promise<EndOfBlockAnchor>;
  clear(): void;
  stats(): { size: number; maxEntries: number };
};
