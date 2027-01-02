import { test } from "node:test";
import assert from "node:assert/strict";

import {
  X402_DISCOVERY_REASON,
  X402_RESOURCE_TYPE,
  cutResourceAtFirstHash,
  isRecognizedResourceType,
  mcpToolIdentity,
  sameMcpToolIdentity,
  evaluateDiscoveryRecord,
  evaluateDiscoveryResponse,
} from "../src/x402-discovery.js";

const LAST_UPDATED = "2027-01-02T00:00:00Z";

function mcpRecord(resource, toolName, extra = {}) {
  return {
    resource,
    type: "mcp",
    x402Version: 2,
    accepts: [{ scheme: "exact", network: "eip155:8453" }],
    lastUpdated: LAST_UPDATED,
    extensions: { bazaar: { info: { input: { toolName } } } },
    ...extra,
  };
}

function httpRecord(resource, extra = {}) {
  return {
    resource,
    type: "http",
    x402Version: 2,
    accepts: [{ scheme: "exact", network: "eip155:8453" }],
    lastUpdated: LAST_UPDATED,
    ...extra,
  };
}

test("PR #5011: the MCP identity cuts at the FIRST # and keeps the stored resource", () => {
  // A live record can look like url#tool#tool.
  const record = mcpRecord("https://x/y#search#search", "search");
  const identity = mcpToolIdentity(record);
  assert.equal(identity.ok, true);
  assert.equal(identity.resourceStored, "https://x/y#search#search");
  assert.equal(identity.resourceBase, "https://x/y");
  assert.equal(identity.toolName, "search");
  assert.deepEqual(identity.identity, ["https://x/y", "search"]);
  assert.equal(identity.fragmentPresent, true);

  // A trailing-fragment strip (rsplit('#', 1)) leaves url#tool as the base,
  // which would count the same tool twice. The first-# cut does not.
  const rsplitBase = "https://x/y#search#search"
    .split("#")
    .slice(0, -1)
    .join("#");
  assert.equal(rsplitBase, "https://x/y#search");
  assert.notEqual(identity.resourceBase, rsplitBase);
});

test("PR #5011: resource with and without a fragment identify the same MCP tool", () => {
  const withFragment = mcpRecord("https://x/y#tool", "tool");
  const withoutFragment = mcpRecord("https://x/y", "tool");
  assert.equal(sameMcpToolIdentity(withFragment, withoutFragment), true);
  assert.deepEqual(
    mcpToolIdentity(withFragment).identity,
    mcpToolIdentity(withoutFragment).identity,
  );
});

test("PR #5011: the fragment is not the tool name — the extension toolName is", () => {
  const record = mcpRecord("https://x/y#alpha", "beta");
  const identity = mcpToolIdentity(record);
  assert.equal(identity.ok, true);
  assert.equal(identity.toolName, "beta");
  assert.equal(identity.resourceBase, "https://x/y");
  // Changing only the fragment does not change the identity.
  assert.equal(
    sameMcpToolIdentity(record, mcpRecord("https://x/y#gamma", "beta")),
    true,
  );
  // A client that parsed the fragment would have called this a different tool.
  assert.equal(
    sameMcpToolIdentity(record, mcpRecord("https://x/y#alpha", "gamma")),
    false,
  );
});

test("PR #5011: no normalization of scheme, host, path, query or port", () => {
  const base = mcpToolIdentity(mcpRecord("https://x/y#tool", "tool"));
  // Trailing slash is a different resource.
  assert.equal(
    sameMcpToolIdentity(mcpRecord("https://x/y/#tool", "tool"), base),
    false,
  );
  // Case is not flattened.
  assert.equal(
    sameMcpToolIdentity(mcpRecord("https://X/y#tool", "tool"), base),
    false,
  );
  // Percent-encoding is not collapsed.
  assert.equal(
    sameMcpToolIdentity(mcpRecord("https://x/%79#tool", "tool"), base),
    false,
  );
  // Default port is not stripped.
  assert.equal(
    sameMcpToolIdentity(mcpRecord("https://x:443/y#tool", "tool"), base),
    false,
  );
  // Query order/spelling stays byte-for-byte.
  assert.equal(
    sameMcpToolIdentity(mcpRecord("https://x/y?a=1#tool", "tool"), base),
    false,
  );
});

test("PR #5011: missing toolName is not read from the fragment", () => {
  const record = mcpRecord("https://x/y#tool", "tool");
  delete record.extensions.bazaar.info.input.toolName;
  const identity = mcpToolIdentity(record);
  assert.equal(identity.ok, false);
  assert.equal(identity.reason, X402_DISCOVERY_REASON.TOOL_NAME_MISSING);
  assert.equal(sameMcpToolIdentity(record, mcpRecord("https://x/y", "tool")), false);
});

test("PR #5011: type is open-ended — an unknown type is not rejected", () => {
  assert.equal(isRecognizedResourceType("http"), true);
  assert.equal(isRecognizedResourceType("mcp"), true);
  assert.equal(isRecognizedResourceType("grpc"), false);
  assert.equal(isRecognizedResourceType(X402_RESOURCE_TYPE.MCP), true);

  const verdict = evaluateDiscoveryRecord(
    httpRecord("https://x/y", { type: "grpc" }),
  );
  assert.equal(verdict.ok, true);
  assert.equal(verdict.recognizedType, false);
  assert.deepEqual(verdict.reasons, []);
});

test("PR #5011: unknown members are ignored", () => {
  const record = httpRecord("https://x/y", {
    quality: { score: 0.9 },
    someFutureMember: { nested: true },
  });
  const verdict = evaluateDiscoveryRecord(record);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.reasons, []);
});

test("PR #5011: descriptive fields soft-drop at the ResourceInfo limits", () => {
  const ok = evaluateDiscoveryRecord(
    httpRecord("https://x/y", {
      serviceName: "a".repeat(32),
      tags: Array.from({ length: 5 }, () => "t".repeat(32)),
      iconUrl: "https://x/icon.png",
    }),
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.softDropped, []);

  const over = evaluateDiscoveryRecord(
    httpRecord("https://x/y", {
      serviceName: "a".repeat(33),
      tags: Array.from({ length: 6 }, () => "tag"),
      iconUrl: "ftp://x/icon.png",
    }),
  );
  assert.equal(over.ok, true, "a soft-dropped field does not reject the record");
  assert.deepEqual(over.softDropped.sort(), ["iconUrl", "serviceName", "tags"]);

  const nonAscii = evaluateDiscoveryRecord(
    httpRecord("https://x/y", {
      serviceName: "블록웨이브",
      tags: ["가".repeat(3)],
      iconUrl: `https://x/${"a".repeat(2048)}`,
    }),
  );
  assert.equal(nonAscii.ok, true);
  assert.deepEqual(nonAscii.softDropped.sort(), ["iconUrl", "serviceName", "tags"]);
});

test("PR #5011 §8.1 list: pagination limit 1–100, offset, total", () => {
  const items = [httpRecord("https://x/y"), httpRecord("https://x/z")];
  const good = evaluateDiscoveryResponse("list", {
    x402Version: 2,
    items,
    pagination: { limit: 20, offset: 0, total: 2 },
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.reasons, []);

  for (const limit of [0, 101, 1.5, "20", undefined]) {
    const bad = evaluateDiscoveryResponse("list", {
      items,
      pagination: { limit, offset: 0, total: 2 },
    });
    assert.equal(bad.ok, false, `limit ${String(limit)}`);
    assert.ok(bad.reasons.includes(X402_DISCOVERY_REASON.PAGINATION_LIMIT_OUT_OF_RANGE));
  }
  const badTotal = evaluateDiscoveryResponse("list", {
    items,
    pagination: { limit: 20, offset: 0, total: 1 },
  });
  assert.equal(badTotal.ok, false);
  assert.ok(badTotal.reasons.includes(X402_DISCOVERY_REASON.PAGINATION_TOTAL_INVALID));
});

test("PR #5011 §8.2 search: pagination.limit equals the entries in resources, or is absent/null", () => {
  const resources = [mcpRecord("https://x/y#a", "a"), mcpRecord("https://x/z", "b")];

  const absent = evaluateDiscoveryResponse("search", {
    x402Version: 2,
    resources,
  });
  assert.equal(absent.ok, true);

  const nullPagination = evaluateDiscoveryResponse("search", {
    x402Version: 2,
    resources,
    partialResults: true,
    pagination: null,
  });
  assert.equal(nullPagination.ok, true);

  const equal = evaluateDiscoveryResponse("search", {
    x402Version: 2,
    resources,
    pagination: { limit: 2, cursor: null },
  });
  assert.equal(equal.ok, true);
  assert.equal(equal.identities.length, 2);

  // pagination.limit is NOT the requested / echoed limit.
  const mismatch = evaluateDiscoveryResponse("search", {
    x402Version: 2,
    resources,
    pagination: { limit: 20, cursor: "next" },
  });
  assert.equal(mismatch.ok, false);
  assert.ok(mismatch.reasons.includes(X402_DISCOVERY_REASON.PAGINATION_LIMIT_MISMATCH));

  const badCursor = evaluateDiscoveryResponse("search", {
    x402Version: 2,
    resources,
    pagination: { limit: 2, cursor: 7 },
  });
  assert.equal(badCursor.ok, false);
  assert.ok(badCursor.reasons.includes(X402_DISCOVERY_REASON.PAGINATION_CURSOR_INVALID));
});

test("PR #5011: stored resource survives evaluation unchanged", () => {
  const stored = "https://x/y#tool#tool";
  const verdict = evaluateDiscoveryRecord(mcpRecord(stored, "tool"));
  assert.equal(verdict.ok, true);
  assert.equal(verdict.resourceStored, stored);
  assert.equal(verdict.mcpIdentity.resourceStored, stored);
  assert.equal(verdict.mcpIdentity.resourceBase, "https://x/y");
  assert.equal(cutResourceAtFirstHash(stored), "https://x/y");
  assert.equal(cutResourceAtFirstHash("https://x/y"), "https://x/y");
  assert.equal(cutResourceAtFirstHash(42), null);
});
