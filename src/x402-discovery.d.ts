export const X402_DISCOVERY_RULESET: string;

export const X402_RESOURCE_TYPE: {
  readonly HTTP: "http";
  readonly MCP: "mcp";
};

export const X402_DISCOVERY_REASON: Record<string, string>;

export type McpToolIdentity =
  | {
      ok: true;
      resourceStored: string;
      resourceBase: string;
      toolName: string;
      identity: [string, string];
      fragmentPresent: boolean;
    }
  | { ok: false; reason: string };

export type DiscoveryRecordVerdict = {
  ok: boolean;
  reasons: string[];
  recognizedType: boolean | null;
  softDropped: string[];
  resourceStored: string | null;
  mcpIdentity: McpToolIdentity | null;
};

export type DiscoveryResponseVerdict = {
  ok: boolean;
  kind: "list" | "search" | string;
  reasons: string[];
  records: DiscoveryRecordVerdict[];
  identities: Array<{ index: number } & Extract<McpToolIdentity, { ok: true }>>;
  pagination: Record<string, unknown> | null;
};

export function cutResourceAtFirstHash(resource: unknown): string | null;
export function isRecognizedResourceType(type: unknown): boolean;
export function mcpToolIdentity(record: unknown): McpToolIdentity;
export function sameMcpToolIdentity(a: unknown, b: unknown): boolean;
export function evaluateDiscoveryRecord(record: unknown): DiscoveryRecordVerdict;
export function evaluateDiscoveryResponse(
  kind: "list" | "search",
  body: unknown,
): DiscoveryResponseVerdict;
