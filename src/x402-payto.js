/**
 * x402 payTo readiness (offline evaluation of an observation).
 *
 * A payment must not be proposed, signed or accepted unless the payTo
 * recipient can actually receive the settlement asset. The most expensive
 * failure is a payment that returns HTTP 200 while the payTo account receives
 * nothing (an uninitialized token account, a frozen account, a mis-owned
 * associated token account, or a redirect to another destination).
 *
 * This module never talks to a chain. The caller supplies an observation
 * (account lookup / ATA lookup / account info) and receives a fail-closed
 * readiness verdict:
 *
 *   ready === false  ->  recommendation "ASK"
 *
 * An observation that is missing is NOT treated as ready. Only an explicit,
 * complete observation of a receivable account yields READY.
 */

export const PAY_TO_STATUS = Object.freeze({
  READY: "READY",
  NOT_CONFIGURED: "NOT_CONFIGURED",
  INVALID_ADDRESS: "INVALID_ADDRESS",
  UNSUPPORTED_CHAIN: "UNSUPPORTED_CHAIN",
  OBSERVATION_INCOMPLETE: "OBSERVATION_INCOMPLETE",
  ACCOUNT_NOT_FOUND: "ACCOUNT_NOT_FOUND",
  ACCOUNT_UNFUNDED: "ACCOUNT_UNFUNDED",
  MINT_NOT_OPTED_IN: "MINT_NOT_OPTED_IN",
  ACCOUNT_FROZEN: "ACCOUNT_FROZEN",
  OWNER_MISMATCH: "OWNER_MISMATCH",
  MINT_MISMATCH: "MINT_MISMATCH",
});

export const PAY_TO_DECISION = Object.freeze({
  PROCEED: "PROCEED",
  ASK: "ASK",
});

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ALGORAND_ADDRESS = /^[A-Z2-7]{58}$/;

function result(chain, address, configured, status, reasons, nextActions, evidence = null) {
  const ready = status === PAY_TO_STATUS.READY;
  return {
    object: "payto_readiness",
    chain,
    address,
    configured,
    status,
    ready,
    decision: ready ? PAY_TO_DECISION.PROCEED : PAY_TO_DECISION.ASK,
    reasons,
    nextActions,
    evidence,
  };
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Evaluate payTo readiness for one recipient.
 *
 * @param {{
 *   chain: "eip155" | "solana" | "algorand",
 *   address: string,
 *   configured: boolean,
 *   expectedMint?: string,
 *   observed?: {
 *     exists?: boolean,
 *     hasCode?: boolean,
 *     ata?: { address?: string, exists: boolean, owner?: string, mint?: string,
 *             frozen?: boolean, balanceAtomic?: string } | null,
 *     optedIn?: boolean,
 *     algoMicro?: number
 *   } | null
 * }} input
 */
export function evaluatePayToReadiness(input) {
  const chain = input?.chain;
  const address = typeof input?.address === "string" ? input.address : "";
  const configured = input?.configured === true;
  const observed = input?.observed ?? null;

  if (chain !== "eip155" && chain !== "solana" && chain !== "algorand") {
    return result(
      chain ?? "unknown",
      address,
      configured,
      PAY_TO_STATUS.UNSUPPORTED_CHAIN,
      ["unsupported_chain"],
      ["Use a supported chain family: eip155, solana, or algorand"],
    );
  }

  if (!configured || address.length === 0) {
    return result(chain, address, configured, PAY_TO_STATUS.NOT_CONFIGURED, [
      "payto_not_configured",
    ], [
      "Configure the payTo address before accepting a payment",
      "Observe the receiver state (ATA / opt-in / account)",
      "Re-run readiness before proposing payment",
    ]);
  }

  if (chain === "eip155") {
    if (!EVM_ADDRESS.test(address)) {
      return result(chain, address, configured, PAY_TO_STATUS.INVALID_ADDRESS, [
        "invalid_address",
      ], ["Provide a 0x-prefixed 20-byte address"]);
    }
    if (observed && observed.exists === false && observed.hasCode === false) {
      return result(chain, address, configured, PAY_TO_STATUS.ACCOUNT_NOT_FOUND, [
        "account_not_deployed",
      ], ["Confirm the recipient address with the payee before payment"]);
    }
    return result(
      chain,
      address,
      configured,
      PAY_TO_STATUS.READY,
      [],
      ["Ready to receive the settlement asset on eip155"],
      { address },
    );
  }

  if (chain === "solana" && !SOLANA_ADDRESS.test(address)) {
    return result(chain, address, configured, PAY_TO_STATUS.INVALID_ADDRESS, [
      "invalid_address",
    ], ["Provide a base58 Solana public key"]);
  }
  if (chain === "algorand" && !ALGORAND_ADDRESS.test(address)) {
    return result(chain, address, configured, PAY_TO_STATUS.INVALID_ADDRESS, [
      "invalid_address",
    ], ["Provide a 58-character base32 Algorand address"]);
  }

  if (!observed) {
    return result(chain, address, configured, PAY_TO_STATUS.OBSERVATION_INCOMPLETE, [
      "observation_missing",
    ], [
      "Observe the receiver account before proposing payment",
      "Do not treat a missing observation as ready",
    ]);
  }

  if (chain === "solana") {
    const ata = observed.ata;
    if (!ata || typeof ata !== "object") {
      return result(chain, address, configured, PAY_TO_STATUS.OBSERVATION_INCOMPLETE, [
        "ata_observation_missing",
      ], [
        "Look up the associated token account for payTo and the settlement mint",
        "Do not treat a missing ATA observation as ready",
      ]);
    }
    const evidence = {
      ataAddress: ata.address ?? null,
      exists: ata.exists === true,
      owner: ata.owner ?? null,
      mint: ata.mint ?? null,
      frozen: ata.frozen === true,
      balanceAtomic: typeof ata.balanceAtomic === "string" ? ata.balanceAtomic : null,
    };
    if (ata.exists !== true) {
      return result(chain, address, configured, PAY_TO_STATUS.ACCOUNT_NOT_FOUND, [
        "ata_missing",
      ], [
        "Create the associated token account for payTo (or have the payee opt in)",
        "Re-observe the ATA before proposing payment",
      ], evidence);
    }
    if (ata.owner !== address) {
      return result(chain, address, configured, PAY_TO_STATUS.OWNER_MISMATCH, [
        "ata_owner_mismatch",
      ], [
        "Stop: the token account is owned by another address",
        "Resolve the destination with the payee; do not send",
      ], evidence);
    }
    if (
      isNonEmptyString(input?.expectedMint) &&
      ata.mint !== input.expectedMint
    ) {
      return result(chain, address, configured, PAY_TO_STATUS.MINT_MISMATCH, [
        "ata_mint_mismatch",
      ], [
        "Stop: the token account holds a different mint than the settlement asset",
        "Do not substitute a test asset for the settlement asset",
      ], evidence);
    }
    if (ata.frozen === true) {
      return result(chain, address, configured, PAY_TO_STATUS.ACCOUNT_FROZEN, [
        "ata_frozen",
      ], [
        "Stop: the token account is frozen and cannot receive",
        "Ask the payee to resolve the freeze before payment",
      ], evidence);
    }
    return result(
      chain,
      address,
      configured,
      PAY_TO_STATUS.READY,
      [],
      ["Ready to receive the settlement asset on solana"],
      evidence,
    );
  }

  // algorand
  const evidence = {
    exists: observed.exists === true,
    optedIn: observed.optedIn === true,
    algoMicro: typeof observed.algoMicro === "number" ? observed.algoMicro : null,
  };
  if (observed.exists !== true) {
    return result(chain, address, configured, PAY_TO_STATUS.ACCOUNT_NOT_FOUND, [
      "account_not_found",
    ], [
      "Fund the address to create the account on first receive",
      "Then opt in to the settlement asset",
    ], evidence);
  }
  if (observed.optedIn !== true) {
    return result(chain, address, configured, PAY_TO_STATUS.MINT_NOT_OPTED_IN, [
      "asset_not_opted_in",
    ], [
      "Opt in to the settlement asset (ASA) from the payTo account",
      "Re-observe opt-in before proposing payment",
    ], evidence);
  }
  if (!(typeof observed.algoMicro === "number" && observed.algoMicro > 0)) {
    return result(chain, address, configured, PAY_TO_STATUS.ACCOUNT_UNFUNDED, [
      "algo_balance_zero",
    ], [
      "Fund the account with the network's fee asset (min balance)",
      "Re-observe the account before proposing payment",
    ], evidence);
  }
  return result(
    chain,
    address,
    configured,
    PAY_TO_STATUS.READY,
    [],
    ["Ready to receive the settlement asset on algorand"],
    evidence,
  );
}

/**
 * Compare the destination a settlement actually reached against the expected
 * payTo. A transfer to another destination (for example a treasury address) is
 * never "verified", even when a transfer of the right amount occurred.
 *
 * @param {{ expectedPayTo: string, destination: string, amountMinor?: string,
 *           expectedAmountMinor?: string }} input
 */
export function classifyPayoutDestination(input) {
  const expected = String(input?.expectedPayTo ?? "");
  const destination = String(input?.destination ?? "");
  if (expected.length === 0 || destination.length === 0) {
    return { verdict: "destination_unobserved", reachesPayTo: false };
  }
  if (expected !== destination) {
    return { verdict: "payout_redirected", reachesPayTo: false };
  }
  if (
    isNonEmptyString(input?.expectedAmountMinor) &&
    input.expectedAmountMinor !== input.amountMinor
  ) {
    return { verdict: "amount_mismatch", reachesPayTo: true };
  }
  return { verdict: "matches_payto", reachesPayTo: true };
}
