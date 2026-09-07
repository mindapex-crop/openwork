/**
 * Connectors 视图投影（纯逻辑）：把「已连接的 org 连接 + 可连接的快捷目录 + 模型
 * Provider」映射为市场卡片分组。独立成模块以便直接单测（见
 * apps/app/tests/connector-view.test.ts）。
 */

export type ConnectorKind = "mcp" | "provider";
export type ConnectorStatus = "connected" | "needs_reconnect" | "available";
export type ConnectorSource = "org" | "catalog" | "builtin";

export type ConnectorItem = {
  id: string;
  name: string;
  description: string;
  kind: ConnectorKind;
  status: ConnectorStatus;
  source: ConnectorSource;
  iconSrc?: string;
};

export type ConnectorView = {
  mcpConnected: ConnectorItem[];
  mcpNeedsReconnect: ConnectorItem[];
  mcpAvailable: ConnectorItem[];
  providers: ConnectorItem[];
};

export type BuildConnectorViewInput = {
  orgConnections: Array<{
    id: string;
    name: string;
    description?: string;
    connected: boolean;
    needsReconnect?: boolean;
  }>;
  catalog: Array<{ id: string; name: string; description: string; iconSrc?: string }>;
  providers: Array<{ id: string; name: string }>;
};

/** 把"已连接的 org 连接 + 可连接的快捷目录 + 模型 Provider"投影为市场视图。 */
export function buildConnectorView(input: BuildConnectorViewInput): ConnectorView {
  const mcpConnected: ConnectorItem[] = [];
  const mcpNeedsReconnect: ConnectorItem[] = [];
  const mcpAvailable: ConnectorItem[] = [];
  const providers: ConnectorItem[] = [];

  const claimedByOrg = new Set<string>();

  for (const connection of input.orgConnections) {
    const base = {
      id: connection.id,
      name: connection.name,
      description: connection.description ?? "",
      kind: "mcp" as const,
      source: "org" as const,
    };
    if (connection.needsReconnect) {
      mcpNeedsReconnect.push({ ...base, status: "needs_reconnect" });
    } else if (connection.connected) {
      mcpConnected.push({ ...base, status: "connected" });
    } else {
      mcpAvailable.push({ ...base, status: "available" });
    }
    claimedByOrg.add(connection.id);
  }

  for (const entry of input.catalog) {
    if (claimedByOrg.has(entry.id)) continue;
    mcpAvailable.push({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      kind: "mcp",
      status: "available",
      source: "catalog",
      iconSrc: entry.iconSrc,
    });
  }

  for (const provider of input.providers) {
    providers.push({
      id: provider.id,
      name: provider.name,
      description: provider.id,
      kind: "provider",
      status: "available",
      source: "builtin",
    });
  }

  return { mcpConnected, mcpNeedsReconnect, mcpAvailable, providers };
}
