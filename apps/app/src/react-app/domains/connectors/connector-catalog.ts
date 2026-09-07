/**
 * 连接器 tab 的唯一真相源：列出「这里会出现哪些连接器」以及「点连接时走哪条
 * 已存在的引擎」。目录本身不实现任何连接逻辑，只做接线声明。
 *
 * 反造假约束（由 apps/app/tests/connector-catalog.test.ts 把关）：
 * - `mcp-*` 条目的 `serverName` 必须能在 `MCP_QUICK_CONNECT` 里解析出来；
 * - `im-webhook` 条目的 `platform` 必须能在 `IM_CONNECTOR_DEFINITIONS` 里解析出来；
 * - `oauth-hosted` 不允许预置在目录里 —— 它只在 `useOrgMcpConnections()` 真的
 *   返回连接时才渲染（OpenWork 自己尚未在 Den 控制面预注册这些平台）；
 * - 服务端没有适配器的平台（discord）标记 `unsupported`，卡片展示但没有 `+`。
 */

import { getMcpServerName, MCP_QUICK_CONNECT, type McpDirectoryInfo } from "@/app/constants";

import { IM_CONNECTOR_DEFINITIONS, type ImConnectorDefinition } from "../settings/im-connector-store";
import type { ImConnectorPlatform } from "../settings/im-connector-state";

import { connectorsExamples, connectorsText, pickConnectorsDict } from "../marketplace/connectors-labels";

export type ConnectorWiring = "mcp-oauth" | "mcp-local" | "im-webhook" | "oauth-hosted";

export type ConnectorCatalogEntry = {
  id: string;
  name: string;
  description: string;
  iconSrc?: string;
  wiring: ConnectorWiring;
  /** mcp-* 接线：必须能解析到一条真实的 MCP_QUICK_CONNECT。 */
  serverName?: string;
  /** im-webhook 接线：必须能解析到一条真实的 IM_CONNECTOR_DEFINITIONS。 */
  platform?: ImConnectorPlatform;
  /** 「试试这样用」：用户真的可以发出去的提示词（只预填，不自动发送）。 */
  examples: string[];
  requirement?: "cloud" | "platform-app";
  documentationUrl?: string;
  /**
   * 服务端没有对应适配器：卡片照常展示（诚实说明为什么装不了），
   * 但不出 `+`、也进不了任何连接流程。
   */
  unsupported?: boolean;
  /** 桌面端平台限制，用于在连接前给出明确提示而不是让引擎报错。 */
  platformOnly?: "darwin";
};

/** chip 轨的顺序：全部 + 三条真实可点的接线（oauth-hosted 只会出现运行时返回的连接）。 */
export const CONNECTOR_FILTERS: ReadonlyArray<"all" | ConnectorWiring> = [
  "all",
  "mcp-oauth",
  "mcp-local",
  "im-webhook",
];

/** 目录里 mcp-* 条目共享的图标来自 MCP_QUICK_CONNECT 本身，避免两处各写一份 URL。 */
function quickConnectIcon(serverName: string): string | undefined {
  return findQuickConnect(serverName)?.iconSrc;
}

function findQuickConnect(serverName: string): McpDirectoryInfo | undefined {
  return MCP_QUICK_CONNECT.find((entry) => getMcpServerName(entry) === serverName);
}

/** 解析目录条目背后的真实 MCP_QUICK_CONNECT 记录；解析不到说明目录写错了。 */
export function resolveConnectorMcpEntry(entry: ConnectorCatalogEntry): McpDirectoryInfo | undefined {
  if (!entry.serverName) return undefined;
  return findQuickConnect(entry.serverName);
}

/** 解析目录条目背后的真实 IM 平台定义（名称 / 图标 / 官方文档链接）。 */
export function resolveConnectorImDefinition(
  entry: ConnectorCatalogEntry,
): ImConnectorDefinition | undefined {
  if (!entry.platform) return undefined;
  return IM_CONNECTOR_DEFINITIONS.find((definition) => definition.id === entry.platform);
}

export const CONNECTOR_CATALOG: ConnectorCatalogEntry[] = [
  {
    id: "notion",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.notion.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.notion.description");
    },
    iconSrc: quickConnectIcon("notion"),
    wiring: "mcp-oauth",
    serverName: "notion",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "notion");
    },
  },
  {
    id: "linear",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.linear.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.linear.description");
    },
    iconSrc: quickConnectIcon("linear"),
    wiring: "mcp-oauth",
    serverName: "linear",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "linear");
    },
  },
  {
    id: "sentry",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.sentry.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.sentry.description");
    },
    iconSrc: quickConnectIcon("sentry"),
    wiring: "mcp-oauth",
    serverName: "sentry",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "sentry");
    },
  },
  {
    id: "stripe",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.stripe.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.stripe.description");
    },
    iconSrc: quickConnectIcon("stripe"),
    wiring: "mcp-oauth",
    serverName: "stripe",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "stripe");
    },
  },
  {
    id: "context7",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.context7.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.context7.description");
    },
    iconSrc: quickConnectIcon("context7"),
    wiring: "mcp-local",
    serverName: "context7",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "context7");
    },
  },
  {
    id: "computer-use",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.computer-use.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.computer-use.description");
    },
    iconSrc: quickConnectIcon("computer-use"),
    wiring: "mcp-local",
    serverName: "computer-use",
    platformOnly: "darwin",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "computer-use");
    },
  },
  {
    id: "feishu",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.feishu.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.feishu.description");
    },
    wiring: "im-webhook",
    platform: "feishu",
    requirement: "platform-app",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "feishu");
    },
  },
  {
    id: "dingtalk",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.dingtalk.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.dingtalk.description");
    },
    wiring: "im-webhook",
    platform: "dingtalk",
    requirement: "platform-app",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "dingtalk");
    },
  },
  {
    id: "wecom",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.wecom.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.wecom.description");
    },
    wiring: "im-webhook",
    platform: "wecom",
    requirement: "platform-app",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "wecom");
    },
  },
  {
    id: "slack",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.slack.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.slack.description");
    },
    wiring: "im-webhook",
    platform: "slack",
    requirement: "platform-app",
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "slack");
    },
  },
  {
    // IM_CONNECTOR_DEFINITIONS 里有这条，但 apps/server/src/chat/channels 没有对应
    // 适配器（feishu/dingtalk/wecom/slack 才有）—— 展示但不可安装。
    id: "discord",
    get name() {
      return connectorsText(pickConnectorsDict(), "connector.discord.name");
    },
    get description() {
      return connectorsText(pickConnectorsDict(), "connector.discord.description");
    },
    wiring: "im-webhook",
    platform: "discord",
    requirement: "platform-app",
    unsupported: true,
    get examples() {
      return connectorsExamples(pickConnectorsDict(), "discord");
    },
  },
];

/** `+` 与连接按钮的唯一闸门：不支持 / 缺解析目标 一律不可添加。 */
export function isConnectorAddable(entry: ConnectorCatalogEntry): boolean {
  if (entry.unsupported) return false;
  if (entry.wiring === "im-webhook") return Boolean(resolveConnectorImDefinition(entry));
  return Boolean(resolveConnectorMcpEntry(entry));
}

/** 目录条目是否已经解析到了真实的后端记录（防止目录与引擎脱钩）。 */
export function isConnectorResolved(entry: ConnectorCatalogEntry): boolean {
  if (entry.wiring === "im-webhook") return Boolean(resolveConnectorImDefinition(entry));
  if (entry.wiring === "oauth-hosted") return false;
  return Boolean(resolveConnectorMcpEntry(entry));
}

/** 卡片/详情标题里的接线方式说明，按当前 locale 取。 */
export function connectorWiringLabel(entry: ConnectorCatalogEntry): string {
  const dict = pickConnectorsDict();
  switch (entry.wiring) {
    case "mcp-oauth":
      return connectorsText(dict, "connectors.wiring.mcp-oauth");
    case "mcp-local":
      return connectorsText(dict, "connectors.wiring.mcp-local");
    case "im-webhook":
      return connectorsText(dict, "connectors.wiring.im-webhook");
    case "oauth-hosted":
      return connectorsText(dict, "connectors.wiring.oauth-hosted");
  }
}
