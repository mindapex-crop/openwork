/**
 * 连接器卡片状态的纯投影：把「本机 server 真正 reported 的东西」映射成一张卡
 * 应该显示的状态，不做任何 IO，也不猜。
 *
 * 三个真相源，各自只服务于自己的接线：
 * - `GET /workspace/:id/mcp` 的 items（`managedOAuth` 由 server 合并进来）→ mcp-* 接线；
 * - `/api/chat-channels` 的 ImConnectorState → im-webhook 接线；
 * - Den 的 org connections → oauth-hosted（由 useOrgMcpConnections 自己渲染，不经过这里）。
 */

import type { OpenworkManagedMcpConnection, OpenworkMcpItem } from "@/app/lib/openwork-server";

import type { ConnectorCatalogEntry, ConnectorWiring } from "./connector-catalog";
import type { ImConnectorState } from "../settings/im-connector-state";

export type ConnectorConnectionStatus =
  | "connected"
  | "connecting"
  | "needs_auth"
  | "disabled"
  | "disconnected"
  | "unsupported";

function findMcpItem(items: OpenworkMcpItem[], serverName: string): OpenworkMcpItem | undefined {
  return items.find((item) => item.name === serverName);
}

/** managed OAuth 连接状态 → 卡片状态；`undefined` 表示本机还没有这条连接记录。 */
export function managedStatusToConnectionStatus(
  connection: OpenworkManagedMcpConnection | null | undefined,
): ConnectorConnectionStatus | undefined {
  if (!connection) return undefined;
  if (!connection.enabled) return "disabled";
  switch (connection.status) {
    case "connected":
      return "connected";
    case "connecting":
      return "connecting";
    case "needs_auth":
    case "reconnect_required":
      return "needs_auth";
  }
}

function mcpStatus(
  entry: ConnectorCatalogEntry,
  items: OpenworkMcpItem[],
): ConnectorConnectionStatus {
  const item = entry.serverName ? findMcpItem(items, entry.serverName) : undefined;
  if (!item) return "disconnected";
  if (entry.wiring === "mcp-oauth") {
    return managedStatusToConnectionStatus(item.managedOAuth) ?? "needs_auth";
  }
  return item.disabledByTools ? "disabled" : "connected";
}

function imStatus(
  entry: ConnectorCatalogEntry,
  states: ImConnectorState[],
): ConnectorConnectionStatus {
  const state = entry.platform ? states.find((candidate) => candidate.id === entry.platform) : undefined;
  if (!state) return "disconnected";
  if (state.status === "connected") return "connected";
  if (state.status === "connecting") return "connecting";
  return "disconnected";
}

/** 目录条目在当前环境下显示的状态。`unsupported` 优先，避免灰点被读成「还没连」。 */
export function connectorStatus(
  entry: ConnectorCatalogEntry,
  mcpItems: OpenworkMcpItem[],
  imStates: ImConnectorState[],
): ConnectorConnectionStatus {
  if (entry.unsupported) return "unsupported";
  if (entry.wiring === "im-webhook") return imStatus(entry, imStates);
  return mcpStatus(entry, mcpItems);
}

export function isConnectedStatus(status: ConnectorConnectionStatus): boolean {
  return status === "connected";
}

/**
 * 是否需要「+」：目录必须能解析到真实后端记录（由 connector-catalog 把关），
 * 且当前不是已连接状态。
 */
export function connectorShowsAdd(
  entry: ConnectorCatalogEntry,
  status: ConnectorConnectionStatus,
  addable: boolean,
): boolean {
  if (!addable) return false;
  return status !== "connected";
}

/** 搜索 + 接线筛选；query 命中名称、描述或接线方式说明。 */
export function filterConnectorCatalog(
  entries: ConnectorCatalogEntry[],
  options: { filter: "all" | ConnectorWiring; matches: (entry: ConnectorCatalogEntry) => boolean },
): ConnectorCatalogEntry[] {
  return entries.filter((entry) => {
    if (options.filter !== "all" && entry.wiring !== options.filter) return false;
    return options.matches(entry);
  });
}

/** 已连接数（用于「已连接 N」这类真实计数，不编造总数）。 */
export function countConnected(
  entries: ConnectorCatalogEntry[],
  mcpItems: OpenworkMcpItem[],
  imStates: ImConnectorState[],
): number {
  return entries.filter((entry) => isConnectedStatus(connectorStatus(entry, mcpItems, imStates))).length;
}
