export const PAY_TO_STATUS: {
  readonly READY: "READY";
  readonly NOT_CONFIGURED: "NOT_CONFIGURED";
  readonly INVALID_ADDRESS: "INVALID_ADDRESS";
  readonly UNSUPPORTED_CHAIN: "UNSUPPORTED_CHAIN";
  readonly OBSERVATION_INCOMPLETE: "OBSERVATION_INCOMPLETE";
  readonly ACCOUNT_NOT_FOUND: "ACCOUNT_NOT_FOUND";
  readonly ACCOUNT_UNFUNDED: "ACCOUNT_UNFUNDED";
  readonly MINT_NOT_OPTED_IN: "MINT_NOT_OPTED_IN";
  readonly ACCOUNT_FROZEN: "ACCOUNT_FROZEN";
  readonly OWNER_MISMATCH: "OWNER_MISMATCH";
  readonly MINT_MISMATCH: "MINT_MISMATCH";
};

export type PayToStatus = (typeof PAY_TO_STATUS)[keyof typeof PAY_TO_STATUS];

export const PAY_TO_DECISION: {
  readonly PROCEED: "PROCEED";
  readonly ASK: "ASK";
};

export type PayToDecision = (typeof PAY_TO_DECISION)[keyof typeof PAY_TO_DECISION];

export type PayToObservation = {
  chain: "eip155" | "solana" | "algorand" | string;
  address: string;
  configured: boolean;
  expectedMint?: string;
  observed?: {
    exists?: boolean;
    hasCode?: boolean;
    ata?: {
      address?: string;
      exists: boolean;
      owner?: string;
      mint?: string;
      frozen?: boolean;
      balanceAtomic?: string;
    } | null;
    optedIn?: boolean;
    algoMicro?: number;
  } | null;
};

export type PayToReadiness = {
  object: "payto_readiness";
  chain: string;
  address: string;
  configured: boolean;
  status: PayToStatus;
  ready: boolean;
  decision: PayToDecision;
  reasons: string[];
  nextActions: string[];
  evidence: Record<string, unknown> | null;
};

export function evaluatePayToReadiness(input: PayToObservation): PayToReadiness;

export function classifyPayoutDestination(input: {
  expectedPayTo: string;
  destination: string;
  amountMinor?: string;
  expectedAmountMinor?: string;
}): {
  verdict:
    | "destination_unobserved"
    | "payout_redirected"
    | "amount_mismatch"
    | "matches_payto";
  reachesPayTo: boolean;
};
