export const SETTLEMENT_ASSET_DESCRIPTOR_SCHEMA: "softledger.settlement-asset-descriptor.v1";

export const SETTLEMENT_ASSET_OFFICIALITY: {
  readonly OFFICIAL: "OFFICIAL";
  readonly TEST: "TEST";
  readonly UNOFFICIAL: "UNOFFICIAL";
};

export type SettlementAssetOfficiality =
  (typeof SETTLEMENT_ASSET_OFFICIALITY)[keyof typeof SETTLEMENT_ASSET_OFFICIALITY];

export const SETTLEMENT_ASSET_STATUS: {
  readonly READY: "SETTLEMENT_ASSET_READY";
  readonly UNAVAILABLE: "SETTLEMENT_ASSET_UNAVAILABLE";
};

export type SettlementAssetStatus =
  (typeof SETTLEMENT_ASSET_STATUS)[keyof typeof SETTLEMENT_ASSET_STATUS];

export type SettlementAssetDescriptor = {
  networkId: string;
  assetId: string;
  symbol: string;
  decimals: number;
  officiality: SettlementAssetOfficiality;
  registrySource: string;
};

export function validateSettlementAssetDescriptor(
  descriptor: unknown,
): string[];

export function isOfficialSettlementAsset(
  descriptor: unknown,
): descriptor is SettlementAssetDescriptor;

export function evaluateSettlementAsset(descriptor: unknown): {
  schema: "softledger.settlement-asset-evaluation.v1";
  status: SettlementAssetStatus;
  eligible: boolean;
  settledAllowed: boolean;
  officiality: string | null;
  reasons: string[];
};

export function sameSettlementAsset(
  a: SettlementAssetDescriptor,
  b: SettlementAssetDescriptor,
): boolean;
