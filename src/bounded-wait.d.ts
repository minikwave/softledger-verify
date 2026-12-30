export type BoundedWaitReason =
  | "ACQUIRED"
  | "TIMEOUT"
  | "CLOSED"
  | "ABORTED"
  | "PRECHECK_FAILED"
  | "PRECHECK_THREW";

export interface Permit {
  readonly released: boolean;
  release(): boolean;
}

export interface PermitPool {
  acquire(options: { timeoutMs: number; signal?: AbortSignal }): Promise<
    | { ok: true; reason: "ACQUIRED"; permit: Permit; waitedMs: number }
    | { ok: false; reason: BoundedWaitReason; waitedMs: number }
  >;
  close(): void;
  stats(): {
    maxConcurrent: number;
    inFlight: number;
    free: number;
    waiting: number;
    closed: boolean;
  };
}

export const BOUNDED_WAIT_REASON: Readonly<Record<string, BoundedWaitReason>>;

export function assertBoundedTimeoutMs(timeoutMs: number): number;
export function createPermitPool(maxConcurrent: number): PermitPool;
export function acquirePermitAfterCheck(
  pool: PermitPool,
  check: () => unknown | Promise<unknown>,
  options?: { timeoutMs: number; signal?: AbortSignal },
): Promise<Record<string, unknown>>;
export function runWithHeldPermit<T>(
  pool: PermitPool,
  options: { timeoutMs: number; signal?: AbortSignal },
  work: (permit: Permit) => T | Promise<T>,
  cleanup?: (context: { permit: Permit; error: unknown; value: T | undefined }) =>
    | unknown
    | Promise<unknown>,
): Promise<Record<string, unknown>>;
