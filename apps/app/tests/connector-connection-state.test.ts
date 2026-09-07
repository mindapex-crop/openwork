/**
 * 连接器状态投影：绿点只能来自本机 server 真回报的 managedOAuth / 后端真有的
 * chat-channel 配置。这里把每条接线在「有记录 / 没记录 / 停用 / 待授权」下的
 * 结论钉住，防止 UI 层再本地伪造一个「已连接」。
 */
import { describe, expect, test } from "bun:test";

import type { OpenworkManagedMcpConnection, OpenworkMcpItem } from "../src/app/lib/openwork-server";
import {
  CONNECTOR_CATALOG,
  type ConnectorCatalogEntry,
} from "../src/react-app/domains/connectors/connector-catalog";
import {
  connectorShowsAdd,
  connectorStatus,
  countConnected,
  filterConnectorCatalog,
  managedStatusToConnectionStatus,
} from "../src/react-app/domains/connectors/connector-connection-state";
import type { ImConnectorState } from "../src/react-app/domains/settings/im-connector-state";

function mcpItem(overrides: Partial<OpenworkMcpItem> & { name: string }): OpenworkMcpItem {
  return { config: {}, source: "config.project", ...overrides };
}

function managed(overrides: Partial<OpenworkManagedMcpConnection>): OpenworkManagedMcpConnection {
  return {
    name: "notion",
    serverUrl: "https://mcp.notion.com/mcp",
    enabled: true,
    status: "connected",
    lastError: null,
    hasCredential: true,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function entry(id: string): ConnectorCatalogEntry {
  const found = CONNECTOR_CATALOG.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`目录里没有 ${id}`);
  return found;
}

const noIm: ImConnectorState[] = [];

describe("managedStatusToConnectionStatus", () => {
  test("undefined 表示本机没有这条连接记录（区别于「未连接」的假绿点）", () => {
    expect(managedStatusToConnectionStatus(undefined)).toBeUndefined();
    expect(managedStatusToConnectionStatus(null)).toBeUndefined();
  });

  test("enabled=false 优先于 status：停用不算已连接", () => {
    expect(managedStatusToConnectionStatus(managed({ status: "connected", enabled: false }))).toBe("disabled");
  });

  test("四种 server 状态各有归属", () => {
    expect(managedStatusToConnectionStatus(managed({ status: "connected" }))).toBe("connected");
    expect(managedStatusToConnectionStatus(managed({ status: "connecting" }))).toBe("connecting");
    expect(managedStatusToConnectionStatus(managed({ status: "needs_auth" }))).toBe("needs_auth");
    expect(managedStatusToConnectionStatus(managed({ status: "reconnect_required" }))).toBe("needs_auth");
  });
});

describe("connectorStatus：mcp-oauth", () => {
  test("没有工作区记录 → disconnected", () => {
    expect(connectorStatus(entry("notion"), [], noIm)).toBe("disconnected");
  });

  test("有记录且 managed 已连接 → connected", () => {
    const items = [mcpItem({ name: "notion", managedOAuth: managed({ status: "connected" }) })];
    expect(connectorStatus(entry("notion"), items, noIm)).toBe("connected");
  });

  test("有记录但没有 managed 状态 → needs_auth（不假装连上）", () => {
    expect(connectorStatus(entry("notion"), [mcpItem({ name: "notion" })], noIm)).toBe("needs_auth");
  });

  test("managed 待授权 → needs_auth", () => {
    const items = [mcpItem({ name: "linear", managedOAuth: managed({ name: "linear", status: "needs_auth", hasCredential: false }) })];
    expect(connectorStatus(entry("linear"), items, noIm)).toBe("needs_auth");
  });
});

describe("connectorStatus：mcp-local", () => {
  test("写进工作区即视为可用；被工具关掉则显示已停用", () => {
    expect(connectorStatus(entry("context7"), [mcpItem({ name: "context7" })], noIm)).toBe("connected");
    expect(
      connectorStatus(entry("context7"), [mcpItem({ name: "context7", disabledByTools: true })], noIm),
    ).toBe("disabled");
    expect(connectorStatus(entry("context7"), [], noIm)).toBe("disconnected");
  });
});

describe("connectorStatus：im-webhook", () => {
  const states: ImConnectorState[] = [
    { id: "feishu", status: "connected", lastSyncAt: "8月31日 10:00" },
    { id: "dingtalk", status: "connecting" },
    { id: "wecom", status: "disconnected" },
  ];

  test("状态取自后端配置，未出现在配置里的平台保持未连接", () => {
    expect(connectorStatus(entry("feishu"), [], states)).toBe("connected");
    expect(connectorStatus(entry("dingtalk"), [], states)).toBe("connecting");
    expect(connectorStatus(entry("wecom"), [], states)).toBe("disconnected");
    expect(connectorStatus(entry("slack"), [], states)).toBe("disconnected");
  });

  test("unsupported 优先于一切：discord 只会显示暂不支持", () => {
    const withDiscord: ImConnectorState[] = [{ id: "discord", status: "connected" }];
    expect(connectorStatus(entry("discord"), [], withDiscord)).toBe("unsupported");
  });
});

describe("加号闸门与筛选", () => {
  test("已连接不再显示 +；unsupported 永远不给 +", () => {
    const connectedItem = mcpItem({ name: "notion", managedOAuth: managed({ status: "connected" }) });
    expect(connectorShowsAdd(entry("notion"), "connected", true)).toBe(false);
    expect(connectorShowsAdd(entry("notion"), "needs_auth", true)).toBe(true);
    expect(connectorShowsAdd(entry("notion"), "disconnected", false)).toBe(false);
    expect(connectorStatus(entry("discord"), [connectedItem], noIm)).toBe("unsupported");
  });

  test("filterConnectorCatalog 按接线收窄，并把 query 判定交给调用方", () => {
    const all = filterConnectorCatalog(CONNECTOR_CATALOG, { filter: "all", matches: () => true });
    const webhook = filterConnectorCatalog(CONNECTOR_CATALOG, { filter: "im-webhook", matches: () => true });
    expect(all.length).toBe(CONNECTOR_CATALOG.length);
    expect(webhook.length).toBeGreaterThan(0);
    expect(webhook.every((item) => item.wiring === "im-webhook")).toBe(true);
    const none = filterConnectorCatalog(CONNECTOR_CATALOG, { filter: "all", matches: () => false });
    expect(none.length).toBe(0);
  });

  test("countConnected 只数真实已连接的条目", () => {
    const items = [
      mcpItem({ name: "notion", managedOAuth: managed({ status: "connected" }) }),
      mcpItem({ name: "context7" }),
      mcpItem({ name: "stripe", managedOAuth: managed({ name: "stripe", status: "needs_auth" }) }),
    ];
    const states: ImConnectorState[] = [{ id: "slack", status: "connected" }];
    expect(countConnected(CONNECTOR_CATALOG, items, states)).toBe(3);
    expect(countConnected(CONNECTOR_CATALOG, [], [])).toBe(0);
  });
});
