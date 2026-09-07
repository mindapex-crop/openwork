/**
 * Pure state-transition logic for the IM connectors panel.
 * Kept separate from the React component so it can be unit-tested without a
 * browser/DOM environment.
 */

export type ImConnectorPlatform = "feishu" | "wecom" | "dingtalk" | "slack" | "discord";
export type ImConnectorStatus = "disconnected" | "connecting" | "connected";

export interface ImConnectorState {
  id: ImConnectorPlatform;
  status: ImConnectorStatus;
  workspace?: string;
  botName?: string;
  lastSyncAt?: string;
}

export const INITIAL_STATES: ImConnectorState[] = [
  { id: "feishu", status: "disconnected" },
  { id: "wecom", status: "disconnected" },
  { id: "dingtalk", status: "disconnected" },
  { id: "slack", status: "disconnected" },
  { id: "discord", status: "disconnected" },
];

/** Requested a connection — transition to `connecting`. */
export function requestConnect(state: ImConnectorState, id: ImConnectorPlatform): ImConnectorState {
  if (state.id !== id) return state;
  if (state.status === "connecting") return state; // idempotent while in-flight
  return { ...state, status: "connecting" };
}

/**
 * Connection completed — transition from `connecting` to `connected`.
 *
 * 这里只记「什么时候变成 connected 的」：后端配置里没有机器人名和工作区名，
 * 以前硬编码的 "OpenWork Bot" / "Demo Team" 是假数据，已删除。
 */
export function completeConnect(state: ImConnectorState, id: ImConnectorPlatform): ImConnectorState {
  if (state.id !== id) return state;
  if (state.status !== "connecting") return state; // cannot complete a non-in-flight connection
  return {
    ...state,
    status: "connected",
    lastSyncAt: formatSyncTime(Date.now()),
  };
}

/** Requested a disconnect — reset to `disconnected`. */
export function requestDisconnect(state: ImConnectorState, id: ImConnectorPlatform): ImConnectorState {
  if (state.id !== id) return state;
  return { id, status: "disconnected" };
}

/** Apply a transition across a full state list. */
export function applyTransition(
  states: ImConnectorState[],
  id: ImConnectorPlatform,
  transition: "connect" | "complete" | "disconnect",
): ImConnectorState[] {
  return states.map((s) => {
    if (transition === "connect") return requestConnect(s, id);
    if (transition === "complete") return completeConnect(s, id);
    if (transition === "disconnect") return requestDisconnect(s, id);
    return s;
  });
}

/** Count connected connectors. */
export function connectedCount(states: ImConnectorState[]): number {
  return states.filter((s) => s.status === "connected").length;
}

// ============================================================
// 服务端对接（阶段四：真实连接）
// 后端 /api/chat-channels 返回的通道配置 → UI 状态映射
// ============================================================

/** 后端 /api/chat-channels 返回的通道配置结构 */
export interface ServerChatChannelConfig {
  channelId: ImConnectorPlatform;
  webhookUrl: string;
  token?: string;
  enabled: boolean;
  updatedAt: number;
}

/** 时间戳 → 本地化短格式（用于展示后端配置的 updatedAt） */
export function formatSyncTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * 从后端配置列表构建 UI 状态（保持五平台顺序；未配置/未启用的平台保持 disconnected）。
 */
export function statesFromServerConfigs(configs: ServerChatChannelConfig[]): ImConnectorState[] {
  const byId = new Map(configs.map((c) => [c.channelId, c]));
  return INITIAL_STATES.map((base) => {
    const config = byId.get(base.id);
    if (!config?.enabled) return { ...base };
    return {
      ...base,
      status: "connected",
      lastSyncAt: formatSyncTime(config.updatedAt),
    };
  });
}

/**
 * 连接成功（后端已保存配置）后，把目标平台 connecting → connected。
 * 仅允许 connecting → connected；其余平台保持不变。
 */
export function completeConnectFromConfig(
  states: ImConnectorState[],
  id: ImConnectorPlatform,
  config: ServerChatChannelConfig,
): ImConnectorState[] {
  return states.map((s) => {
    if (s.id !== id || s.status !== "connecting") return s;
    return {
      ...s,
      status: "connected",
      lastSyncAt: formatSyncTime(config.updatedAt),
    };
  });
}

import { t } from "@/i18n";

/** Human-readable status label. */
export function formatStatusLabel(status: ImConnectorStatus): string {
  switch (status) {
    case "connected": return t("im_connectors.status_connected");
    case "connecting": return t("im_connectors.status_connecting");
    case "disconnected": return t("im_connectors.status_disconnected");
  }
}

/** Badge tone for status. */
export function formatStatusTone(status: ImConnectorStatus): "default" | "outline" | "secondary" {
  switch (status) {
    case "connected": return "default";
    case "connecting": return "outline";
    case "disconnected": return "secondary";
  }
}