/**
 * Managed MCP OAuth 的连接编排（唯一引擎）。
 *
 * 引擎本身早就存在 —— `apps/server/src/local-managed-mcp.ts` 负责 PKCE、
 * Dynamic Client Registration、HMAC 签名的 state 和 AES-256-GCM 凭据库，并在
 * `/mcp/managed/:workspaceId/:name` 挂一个仅本机可达的 MCP 代理。这里只把
 * `connections/store.ts` 内联的那段「决定能不能连 → 发起 → 开浏览器 → 轮询」
 * 抽出来，让设置页和能力页跑同一份逻辑（原 store.ts 已改为调用本文件）。
 *
 * 抽出后仍然只有两件事发生：调用本机 server 的真实端点，以及轮询它的真实状态。
 * 没有任何本地伪造的「已连接」。
 */

import {
  createOpenworkServerClient,
  type OpenworkManagedMcpConnection,
  type OpenworkManagedMcpStartResult,
  type OpenworkServerClient,
} from "@/app/lib/openwork-server";
import { assertDesktopWebUrl, openDesktopUrl } from "@/app/lib/desktop";
import { isDesktopRuntime } from "@/app/utils";

import { resolveOpenworkConnection } from "../../shell/openwork-connection";

/** 发起方式：`add` = 首次写入并授权；`reconnect` = 已配置，重新走一次授权。 */
export type ManagedConnectMode = "add" | "reconnect";

/** 阻断原因码 —— UI 用它在自己的字典里取本地化文案，不直接展示英文句子。 */
export type ManagedConnectBlockedReason = "not-local-desktop" | "missing-url" | "no-server";

export type ManagedConnectOauthOverrides = {
  clientId?: string;
  clientSecret?: string;
  scope?: string;
};

export type ManagedConnectPlanInput = {
  mode: ManagedConnectMode;
  /** 写入工作区配置用的安全名（`getMcpServerName(entry)` 的结果）。 */
  serverName: string;
  url?: string;
  entryType?: "remote" | "local";
  isRemoteWorkspace: boolean;
  hasWritableServer: boolean;
  desktopRuntime?: boolean;
  oauth?: ManagedConnectOauthOverrides;
};

export type ManagedConnectPlan =
  | {
      ok: true;
      mode: ManagedConnectMode;
      serverName: string;
      url: string;
      payload: {
        name: string;
        url: string;
        oauth?: {
          applicationType: "native";
          requestedScopes?: string[];
          clientId?: string;
          clientSecret?: string;
        };
      };
    }
  | { ok: false; reason: ManagedConnectBlockedReason; message: string };

/** server 端英文提示（设置页历史上直接展示这些串，保持不变以免行为漂移）。 */
export const MANAGED_CONNECT_BLOCKED_MESSAGE: Record<ManagedConnectBlockedReason, string> = {
  "not-local-desktop": "OpenWork-managed MCP OAuth is currently available for local desktop workspaces only.",
  "missing-url": "OpenWork-managed OAuth requires a remote MCP URL.",
  "no-server": "The local OpenWork server is required for managed MCP sign-in.",
};

export const MANAGED_CONNECT_PENDING_MESSAGE =
  "MCP sign-in is still pending. Finish it in your browser, then refresh connections.";

export const MANAGED_CONNECT_RECONNECT_REQUIRED_FALLBACK = "MCP sign-in needs to be restarted.";

/** 轮询间隔与次数与抽取前一致（120 × 1s）。 */
export const MANAGED_CONNECT_POLL_ATTEMPTS = 120;
export const MANAGED_CONNECT_POLL_INTERVAL_MS = 1_000;

/**
 * 纯决策：给定目录条目 + 环境，这次 managed 连接能不能发起、以什么参数发起。
 * 不做任何 IO，所以两条链路（设置页 / 能力页）拿到的结论一定一致。
 */
export function planManagedConnect(input: ManagedConnectPlanInput): ManagedConnectPlan {
  const desktopRuntime = input.desktopRuntime ?? isDesktopRuntime();
  const serverName = input.serverName.trim();

  if (!serverName) return blocked("missing-url");

  if (input.mode === "add" && (input.isRemoteWorkspace || !desktopRuntime)) {
    return blocked("not-local-desktop");
  }

  const url = input.url?.trim() ?? "";
  if (input.mode === "add" && (input.entryType === "local" || !url)) {
    return blocked("missing-url");
  }

  if (!input.hasWritableServer) return blocked("no-server");

  if (input.mode === "reconnect") {
    return { ok: true, mode: "reconnect", serverName, url, payload: { name: serverName, url } };
  }

  const requestedScopes = input.oauth?.scope
    ?.split(/\s+/)
    .filter((scope) => scope.length > 0);

  return {
    ok: true,
    mode: "add",
    serverName,
    url,
    payload: {
      name: serverName,
      url,
      oauth: {
        applicationType: "native",
        requestedScopes,
        clientId: input.oauth?.clientId,
        clientSecret: input.oauth?.clientSecret,
      },
    },
  };
}

function blocked(reason: ManagedConnectBlockedReason): ManagedConnectPlan {
  return { ok: false, reason, message: MANAGED_CONNECT_BLOCKED_MESSAGE[reason] };
}

export type ManagedConnectOutcome =
  | { ok: true }
  | { ok: false; phase: "pending"; error: string }
  | { ok: false; phase: "failed"; error: string };

export type ManagedConnectDependencies = {
  /** POST /workspace/:id/mcp/managed（首次）或 …/managed/connect（重连）。 */
  start: () => Promise<OpenworkManagedMcpStartResult>;
  /** GET …/mcp/:name/managed —— server 里的真实连接状态，唯一的状态来源。 */
  poll: () => Promise<Pick<OpenworkManagedMcpConnection, "status" | "lastError">>;
  /** 打开授权链接；抽取前是 `openDesktopUrl(assertDesktopWebUrl(...))`。 */
  openAuthorizeUrl: (url: string) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
  attempts?: number;
};

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 打开授权链接：抽取前是 store 里内联的
 * `openDesktopUrl(assertDesktopWebUrl(result.authorizeUrl))`。放在引擎这边，
 * 两条调用链就不会各自实现一遍（也保证不会打开任意外部 URL）。
 */
export async function openManagedAuthorizeUrl(url: string): Promise<void> {
  await openDesktopUrl(assertDesktopWebUrl(url));
}

/**
 * 执行一个已放行的计划：发起授权 → 打开浏览器 → 轮询本机 server 直到
 * connected / reconnect_required / 超时。返回结果，不碰任何 UI 状态。
 */
export async function runManagedOAuthConnect(
  plan: ManagedConnectPlan,
  deps: ManagedConnectDependencies,
): Promise<ManagedConnectOutcome> {
  if (!plan.ok) return { ok: false, phase: "failed", error: plan.message };

  const result = await deps.start();
  if (result.status === "connected") return { ok: true };

  await deps.openAuthorizeUrl(result.authorizeUrl);

  const attempts = deps.attempts ?? MANAGED_CONNECT_POLL_ATTEMPTS;
  const wait = deps.wait ?? defaultWait;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await wait(MANAGED_CONNECT_POLL_INTERVAL_MS);
    const connection = await deps.poll();
    if (connection.status === "connected") return { ok: true };
    if (connection.status === "reconnect_required") {
      return {
        ok: false,
        phase: "failed",
        error: connection.lastError || MANAGED_CONNECT_RECONNECT_REQUIRED_FALLBACK,
      };
    }
  }

  return { ok: false, phase: "pending", error: MANAGED_CONNECT_PENDING_MESSAGE };
}

export type ManagedConnectionTarget =
  | { ok: true; client: OpenworkServerClient; workspaceId: string }
  | { ok: false; reason: ManagedConnectBlockedReason };

/**
 * 为没有 connections store 上下文的面（能力页的连接器 tab）解析同一台本机
 * OpenWork server。workspaceId 只取 server 自己报告的 active workspace；
 * 拿不到就报 blocked，绝不猜一个 —— 写错工作区比连不上更糟。
 */
export async function resolveManagedConnection(): Promise<ManagedConnectionTarget> {
  if (!isDesktopRuntime()) return { ok: false, reason: "not-local-desktop" };
  const connection = await resolveOpenworkConnection().catch(() => null);
  const baseUrl = connection?.normalizedBaseUrl.trim() ?? "";
  const token = connection?.resolvedToken.trim() ?? "";
  if (!baseUrl || !token) return { ok: false, reason: "no-server" };

  const client = createOpenworkServerClient({ baseUrl, token, hostToken: connection?.resolvedHostToken });
  const workspaces = await client.listWorkspaces().catch(() => null);
  const activeId = workspaces?.activeId?.trim() ?? "";
  if (activeId) return { ok: true, client, workspaceId: activeId };

  const items = workspaces?.items ?? [];
  const [onlyWorkspace] = items;
  if (items.length === 1 && onlyWorkspace) return { ok: true, client, workspaceId: onlyWorkspace.id };
  return { ok: false, reason: "no-server" };
}
