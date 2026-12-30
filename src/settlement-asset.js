/**
 * Settlement asset descriptor — which asset actually settles this payment.
 *
 * A chain can carry test tokens, bridged tokens and unofficial look-alikes
 * beside the official settlement asset. A test asset is not the settlement
 * asset: calling it "settled" would turn a demo token into money.
 *
 * The descriptor makes that distinction explicit:
 *
 *   { networkId, assetId, symbol, decimals, officiality, registrySource }
 *
 *   officiality: "OFFICIAL"    the issuing registry lists this asset
 *                "TEST"        a test faucet asset (not the real asset)
 *                "UNOFFICIAL"  anything else (bridged, wrapped, unknown)
 *
 * Only `officiality: "OFFICIAL"` can be settled. Every other descriptor
 * evaluates to SETTLEMENT_ASSET_UNAVAILABLE (HOLD), never to settled.
 *
 * The module is pure: it carries no registry entries of its own. The caller
 * supplies the descriptor from a registry it trusts.
 */

export const SETTLEMENT_ASSET_DESCRIPTOR_SCHEMA =
  "softledger.settlement-asset-descriptor.v1";

export const SETTLEMENT_ASSET_OFFICIALITY = Object.freeze({
  OFFICIAL: "OFFICIAL",
  TEST: "TEST",
  UNOFFICIAL: "UNOFFICIAL",
});

export const SETTLEMENT_ASSET_STATUS = Object.freeze({
  READY: "SETTLEMENT_ASSET_READY",
  UNAVAILABLE: "SETTLEMENT_ASSET_UNAVAILABLE",
});

const OFFICIALITIES = new Set(Object.values(SETTLEMENT_ASSET_OFFICIALITY));

const CAIP2 = /^([a-z0-9-]+):([^\s:]+)$/;
const CAIP19 = /^([a-z0-9-]+):([^\s:/]+)\/([a-z0-9-]+):([^\s]+)$/;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validate a SettlementAssetDescriptor. Returns a list of errors; an empty
 * list means the descriptor is structurally valid.
 *
 * @param {Record<string, any>} descriptor
 * @returns {string[]}
 */
export function validateSettlementAssetDescriptor(descriptor) {
  const errors = [];
  if (!descriptor || typeof descriptor !== "object" || Array.isArray(descriptor)) {
    return ["descriptor_not_object"];
  }
  if (!isNonEmptyString(descriptor.networkId)) {
    errors.push("networkId_required");
  } else if (!CAIP2.test(descriptor.networkId)) {
    errors.push("networkId_not_caip2");
  }
  if (!isNonEmptyString(descriptor.assetId)) {
    errors.push("assetId_required");
  } else {
    const match = CAIP19.exec(descriptor.assetId);
    if (!match) {
      errors.push("assetId_not_caip19");
    } else if (
      isNonEmptyString(descriptor.networkId) &&
      `${match[1]}:${match[2]}` !== descriptor.networkId
    ) {
      errors.push("assetId_network_mismatch");
    }
  }
  if (!isNonEmptyString(descriptor.symbol)) {
    errors.push("symbol_required");
  }
  if (
    !Number.isInteger(descriptor.decimals) ||
    descriptor.decimals < 0 ||
    descriptor.decimals > 36
  ) {
    errors.push("decimals_invalid");
  }
  if (!OFFICIALITIES.has(descriptor.officiality)) {
    errors.push("officiality_invalid");
  }
  if (!isNonEmptyString(descriptor.registrySource)) {
    errors.push("registrySource_required");
  }
  return errors;
}

/** True only when the descriptor is valid AND lists the asset as OFFICIAL. */
export function isOfficialSettlementAsset(descriptor) {
  return (
    validateSettlementAssetDescriptor(descriptor).length === 0 &&
    descriptor.officiality === SETTLEMENT_ASSET_OFFICIALITY.OFFICIAL
  );
}

/**
 * Evaluate whether this descriptor may be recorded as settled.
 *
 * @param {Record<string, any>} descriptor
 * @returns {{ schema: string, status: "SETTLEMENT_ASSET_READY" | "SETTLEMENT_ASSET_UNAVAILABLE",
 *             eligible: boolean, settledAllowed: boolean,
 *             officiality: string | null, reasons: string[] }}
 */
export function evaluateSettlementAsset(descriptor) {
  const errors = validateSettlementAssetDescriptor(descriptor);
  if (errors.length > 0) {
    return {
      schema: "softledger.settlement-asset-evaluation.v1",
      status: SETTLEMENT_ASSET_STATUS.UNAVAILABLE,
      eligible: false,
      settledAllowed: false,
      officiality:
        descriptor && typeof descriptor.officiality === "string"
          ? descriptor.officiality
          : null,
      reasons: ["invalid_descriptor", ...errors],
    };
  }
  if (descriptor.officiality !== SETTLEMENT_ASSET_OFFICIALITY.OFFICIAL) {
    return {
      schema: "softledger.settlement-asset-evaluation.v1",
      status: SETTLEMENT_ASSET_STATUS.UNAVAILABLE,
      eligible: false,
      settledAllowed: false,
      officiality: descriptor.officiality,
      reasons: [`asset_not_official:${descriptor.officiality}`],
    };
  }
  return {
    schema: "softledger.settlement-asset-evaluation.v1",
    status: SETTLEMENT_ASSET_STATUS.READY,
    eligible: true,
    settledAllowed: true,
    officiality: descriptor.officiality,
    reasons: [],
  };
}

/**
 * Same asset identity (network, assetId, symbol, decimals). EVM hex addresses
 * compare case-insensitively; other namespaces compare byte for byte.
 */
export function sameSettlementAsset(a, b) {
  if (validateSettlementAssetDescriptor(a).length > 0) return false;
  if (validateSettlementAssetDescriptor(b).length > 0) return false;
  if (a.networkId !== b.networkId) return false;
  if (a.decimals !== b.decimals) return false;
  if (a.symbol !== b.symbol) return false;
  const evm = a.networkId.startsWith("eip155:");
  return evm
    ? a.assetId.toLowerCase() === b.assetId.toLowerCase()
    : a.assetId === b.assetId;
}
