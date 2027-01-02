/**
 * x402 v2 discovery records and MCP tool identity (§8.1–§8.3).
 *
 * Source: x402-foundation/x402 PR #5011, head 3b922d9 ("docs(specs): clarify
 * discovery type, identity cut, and field limits"), which brings
 * spec §8.1–§8.3 up to the TypeScript, Go and Python SDKs. The rules this
 * module pins, verbatim from the spec text:
 *
 *   - MCP tool identity. For `type: "mcp"` the tool is the tuple
 *       (`resource` without its fragment, `extensions.bazaar.info.input.toolName`).
 *     The stored `resource` string stays intact — the fragment drops out only
 *     when the identity tuple is built.
 *   - Cut at the FIRST `#`, if any, and compare the remainder verbatim. A
 *     stored record may look like `url#tool#tool`; a trailing-fragment strip
 *     (`rsplit('#', 1)`) would leave `url#tool` as the base and count one tool
 *     twice.
 *   - No normalization of scheme, host, path or query: no trailing-slash,
 *     case, percent-encoding or default-port normalization. `https://x/y#tool`
 *     and `https://x/y` are the same resource; `https://x/y/` is a different one.
 *   - Clients MUST take the tool name from `extensions.bazaar.info.input.toolName`
 *     and MUST NOT parse it from `resource`; a fragment is chosen by the
 *     facilitator and carries no meaning.
 *   - `type` is an open-ended string; `http` and `mcp` are the values currently
 *     in use. Readers MUST NOT reject a record because its `type` is unknown
 *     (the same posture as unknown members).
 *   - Unknown object members are ignored.
 *   - `serviceName`, `tags` and `iconUrl` are the same fields with the same
 *     limits as `ResourceInfo` in §5.1.2: `serviceName` printable ASCII of at
 *     most 32 characters; `tags` at most 5 entries of at most 32 printable
 *     ASCII characters; `iconUrl` at most 2048 characters, absolute http/https.
 *     These are soft-drop rules: a field that breaks a limit is dropped at
 *     extraction, the record is not rejected.
 *   - §8.1 list: `pagination.limit` accepts 1–100 (default 20), `offset`
 *     defaults to 0, `total` is the full count of matching resources.
 *   - §8.2 search: `pagination` may be absent or `null` (not an error); when
 *     it is an object, `pagination.limit` equals the number of entries in
 *     `resources` — not the requested or echoed `limit` — and `cursor` is a
 *     string or `null`.
 *
 * Offline, pure and dependency-free. No network, no clock, no key material.
 */

export const X402_DISCOVERY_RULESET =
  "x402-spec-v2-8.1-8.3-pr5011-3b922d9";

export const X402_RESOURCE_TYPE = Object.freeze({
  HTTP: "http",
  MCP: "mcp",
});

export const X402_DISCOVERY_REASON = Object.freeze({
  NOT_OBJECT: "not_object",
  RESOURCE_INVALID: "resource_invalid",
  TYPE_INVALID: "type_invalid",
  X402_VERSION_INVALID: "x402Version_invalid",
  ACCEPTS_INVALID: "accepts_invalid",
  LAST_UPDATED_INVALID: "lastUpdated_invalid",
  TOOL_NAME_MISSING: "tool_name_missing",
  NOT_MCP: "not_mcp",
  ITEMS_MISSING: "items_missing",
  RESOURCES_MISSING: "resources_missing",
  PAGINATION_INVALID: "pagination_invalid",
  PAGINATION_LIMIT_OUT_OF_RANGE: "pagination_limit_out_of_range",
  PAGINATION_LIMIT_MISMATCH: "pagination_limit_mismatch",
  PAGINATION_OFFSET_INVALID: "pagination_offset_invalid",
  PAGINATION_TOTAL_INVALID: "pagination_total_invalid",
  PAGINATION_CURSOR_INVALID: "pagination_cursor_invalid",
  PARTIAL_RESULTS_INVALID: "partialResults_invalid",
  UNKNOWN_KIND: "unknown_kind",
});

const MAX_SERVICE_NAME = 32;
const MAX_TAG_LENGTH = 32;
const MAX_TAGS = 5;
const MAX_ICON_URL = 2048;
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPrintableAsciiAtMost(value, max) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    PRINTABLE_ASCII.test(value)
  );
}

/**
 * Cut a resource string at its first `#` (if any). The stored string is never
 * changed; this is only the base used to build the MCP identity tuple.
 *
 * @param {unknown} resource
 * @returns {string | null} the base, or null when `resource` is not a string
 */
export function cutResourceAtFirstHash(resource) {
  if (typeof resource !== "string") return null;
  const hash = resource.indexOf("#");
  return hash === -1 ? resource : resource.slice(0, hash);
}

/** True for the two values currently in use. An unknown value is not a rejection. */
export function isRecognizedResourceType(type) {
  return type === X402_RESOURCE_TYPE.HTTP || type === X402_RESOURCE_TYPE.MCP;
}

/**
 * Build the MCP tool identity tuple for one discovery record.
 *
 * `resourceStored` is the record's `resource` byte-for-byte; `resourceBase` is
 * the stored string cut at the first `#`. `toolName` is read only from
 * `extensions.bazaar.info.input.toolName` — never from the fragment. No part
 * of the resource is normalized.
 *
 * @param {unknown} record
 * @returns {{
 *   ok: true,
 *   resourceStored: string,
 *   resourceBase: string,
 *   toolName: string,
 *   identity: [string, string],
 *   fragmentPresent: boolean
 * } | { ok: false, reason: string }}
 */
export function mcpToolIdentity(record) {
  if (!isPlainObject(record)) {
    return { ok: false, reason: X402_DISCOVERY_REASON.NOT_OBJECT };
  }
  if (record.type !== X402_RESOURCE_TYPE.MCP) {
    return { ok: false, reason: X402_DISCOVERY_REASON.NOT_MCP };
  }
  if (typeof record.resource !== "string" || record.resource.length === 0) {
    return { ok: false, reason: X402_DISCOVERY_REASON.RESOURCE_INVALID };
  }
  const toolName = record.extensions?.bazaar?.info?.input?.toolName;
  if (typeof toolName !== "string" || toolName.length === 0) {
    return { ok: false, reason: X402_DISCOVERY_REASON.TOOL_NAME_MISSING };
  }
  const resourceBase = cutResourceAtFirstHash(record.resource);
  const fragmentPresent = record.resource.includes("#");
  return {
    ok: true,
    resourceStored: record.resource,
    resourceBase,
    toolName,
    identity: [resourceBase, toolName],
    fragmentPresent,
  };
}

/**
 * True when two records (or two `mcpToolIdentity` results) name the same MCP
 * tool: the first-`#` base is compared verbatim together with the extension
 * `toolName`. Byte equality only — no case, slash or percent normalization.
 */
export function sameMcpToolIdentity(a, b) {
  const ia = isPlainObject(a) && a.identity ? a : mcpToolIdentity(a);
  const ib = isPlainObject(b) && b.identity ? b : mcpToolIdentity(b);
  if (!ia?.ok || !ib?.ok) return false;
  return ia.resourceBase === ib.resourceBase && ia.toolName === ib.toolName;
}

/**
 * Evaluate one §8.3 discovered resource record.
 *
 * Required-field violations reject the record (`ok: false`). An unrecognized
 * `type` never does. Unknown members are ignored. Descriptive fields outside
 * the §5.1.2 limits are listed in `softDropped` and do not reject the record.
 *
 * @param {unknown} record
 * @returns {{
 *   ok: boolean,
 *   reasons: string[],
 *   recognizedType: boolean | null,
 *   softDropped: string[],
 *   resourceStored: string | null,
 *   mcpIdentity: object | null
 * }}
 */
export function evaluateDiscoveryRecord(record) {
  if (!isPlainObject(record)) {
    return {
      ok: false,
      reasons: [X402_DISCOVERY_REASON.NOT_OBJECT],
      recognizedType: null,
      softDropped: [],
      resourceStored: null,
      mcpIdentity: null,
    };
  }
  const reasons = [];
  if (typeof record.resource !== "string" || record.resource.length === 0) {
    reasons.push(X402_DISCOVERY_REASON.RESOURCE_INVALID);
  }
  if (typeof record.type !== "string" || record.type.length === 0) {
    reasons.push(X402_DISCOVERY_REASON.TYPE_INVALID);
  }
  if (typeof record.x402Version !== "number") {
    reasons.push(X402_DISCOVERY_REASON.X402_VERSION_INVALID);
  }
  if (!Array.isArray(record.accepts)) {
    reasons.push(X402_DISCOVERY_REASON.ACCEPTS_INVALID);
  }
  if (typeof record.lastUpdated !== "string") {
    reasons.push(X402_DISCOVERY_REASON.LAST_UPDATED_INVALID);
  }

  const softDropped = [];
  if (
    record.serviceName !== undefined &&
    !isPrintableAsciiAtMost(record.serviceName, MAX_SERVICE_NAME)
  ) {
    softDropped.push("serviceName");
  }
  if (record.tags !== undefined) {
    const tagsOk =
      Array.isArray(record.tags) &&
      record.tags.length <= MAX_TAGS &&
      record.tags.every((tag) => isPrintableAsciiAtMost(tag, MAX_TAG_LENGTH));
    if (!tagsOk) softDropped.push("tags");
  }
  if (record.iconUrl !== undefined) {
    let iconOk = false;
    if (typeof record.iconUrl === "string" && record.iconUrl.length <= MAX_ICON_URL) {
      try {
        const url = new URL(record.iconUrl);
        iconOk = url.protocol === "http:" || url.protocol === "https:";
      } catch {
        iconOk = false;
      }
    }
    if (!iconOk) softDropped.push("iconUrl");
  }

  const recognizedType =
    typeof record.type === "string" && record.type.length > 0
      ? isRecognizedResourceType(record.type)
      : null;
  const mcpIdentity =
    record.type === X402_RESOURCE_TYPE.MCP ? mcpToolIdentity(record) : null;

  return {
    ok: reasons.length === 0,
    reasons,
    recognizedType,
    softDropped,
    resourceStored:
      typeof record.resource === "string" ? record.resource : null,
    mcpIdentity,
  };
}

/**
 * Evaluate a §8.1 list response or a §8.2 search response.
 *
 * kind: "list" expects `items` and pagination `{limit, offset, total}` with
 * limit 1–100. kind: "search" expects `resources`, optional `partialResults`,
 * and `pagination` that is absent/null or `{limit, cursor}` where `limit`
 * equals `resources.length`.
 *
 * @param {"list" | "search"} kind
 * @param {unknown} body
 */
export function evaluateDiscoveryResponse(kind, body) {
  if (kind !== "list" && kind !== "search") {
    return {
      ok: false,
      kind,
      reasons: [X402_DISCOVERY_REASON.UNKNOWN_KIND],
      records: [],
      identities: [],
      pagination: null,
    };
  }
  if (!isPlainObject(body)) {
    return {
      ok: false,
      kind,
      reasons: [X402_DISCOVERY_REASON.NOT_OBJECT],
      records: [],
      identities: [],
      pagination: null,
    };
  }
  const reasons = [];
  const arrayField = kind === "list" ? "items" : "resources";
  const list = body[arrayField];
  let records = [];
  if (!Array.isArray(list)) {
    reasons.push(
      kind === "list"
        ? X402_DISCOVERY_REASON.ITEMS_MISSING
        : X402_DISCOVERY_REASON.RESOURCES_MISSING,
    );
  } else {
    records = list.map((entry) => evaluateDiscoveryRecord(entry));
    for (const result of records) {
      if (!result.ok) reasons.push(...result.reasons);
    }
  }

  const identities = records
    .map((result, index) =>
      result.mcpIdentity?.ok ? { index, ...result.mcpIdentity } : null,
    )
    .filter(Boolean);

  let paginationOut = null;
  if (kind === "list") {
    const p = body.pagination;
    if (!isPlainObject(p)) {
      reasons.push(X402_DISCOVERY_REASON.PAGINATION_INVALID);
    } else {
      paginationOut = p;
      if (
        !Number.isInteger(p.limit) ||
        p.limit < 1 ||
        p.limit > 100
      ) {
        reasons.push(X402_DISCOVERY_REASON.PAGINATION_LIMIT_OUT_OF_RANGE);
      }
      if (!Number.isInteger(p.offset) || p.offset < 0) {
        reasons.push(X402_DISCOVERY_REASON.PAGINATION_OFFSET_INVALID);
      }
      if (
        !Number.isInteger(p.total) ||
        p.total < 0 ||
        (Array.isArray(list) && p.total < list.length)
      ) {
        reasons.push(X402_DISCOVERY_REASON.PAGINATION_TOTAL_INVALID);
      }
    }
  } else {
    if (body.partialResults !== undefined && typeof body.partialResults !== "boolean") {
      reasons.push(X402_DISCOVERY_REASON.PARTIAL_RESULTS_INVALID);
    }
    const p = body.pagination;
    if (p !== undefined && p !== null) {
      if (!isPlainObject(p)) {
        reasons.push(X402_DISCOVERY_REASON.PAGINATION_INVALID);
      } else {
        paginationOut = p;
        if (
          !Number.isInteger(p.limit) ||
          p.limit < 0 ||
          (Array.isArray(list) && p.limit !== list.length)
        ) {
          reasons.push(X402_DISCOVERY_REASON.PAGINATION_LIMIT_MISMATCH);
        }
        if (p.cursor !== null && typeof p.cursor !== "string") {
          reasons.push(X402_DISCOVERY_REASON.PAGINATION_CURSOR_INVALID);
        }
      }
    }
  }

  return {
    ok: reasons.length === 0,
    kind,
    reasons: [...new Set(reasons)],
    records,
    identities,
    pagination: paginationOut,
  };
}
