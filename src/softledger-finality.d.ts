export type SoftLedgerFinalityState =
  | "AUTHORIZED"
  | "CAPTURED"
  | "SETTLED"
  | "FAILED"
  | "REFUNDED"
  | "CANCELLED"
  | "INDETERMINATE";

export const SOFTLEDGER_FINALITY_STATES: readonly SoftLedgerFinalityState[];

export function canTransitionFinality(from: string, to: string): boolean;
export function assertFinalityTransition(from: string, to: string): void;
export function isReceiptHandoffReady(state: string): boolean;
export function isIndeterminateFinality(state: string): boolean;

export function summarizeFinalityStates(states: readonly string[]): {
  counts: Record<SoftLedgerFinalityState, number>;
  total: number;
  invalid: number;
  failed: number;
  indeterminate: number;
  indeterminateCountedAsFailed: false;
  open: SoftLedgerFinalityState[];
};

export function finalityCapabilities(): {
  plane: "finality";
  states: SoftLedgerFinalityState[];
  note: string;
  timeoutNeqFailed: true;
};
