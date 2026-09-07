/**
 * Managed MCP OAuth 编排（能力页连接器 tab 与设置页共用的唯一引擎）。
 *
 * 这里钉住两件事：
 * 1. planManagedConnect 的每个「不能连」都是真实环境缺件，不是 UI 自己决定；
 * 2. runManagedOAuthConnect 只在 server 真的回报 connected 时才返回成功 ——
 *    它绝不把「已打开浏览器」当成「已连接」。
 */
import { describe, expect, test } from "bun:test";

import type { OpenworkManagedMcpConnection, OpenworkManagedMcpStartResult } from "../src/app/lib/openwork-server";
import {
  MANAGED_CONNECT_PENDING_MESSAGE,
  MANAGED_CONNECT_RECONNECT_REQUIRED_FALLBACK,
  openManagedAuthorizeUrl,
  planManagedConnect,
  runManagedOAuthConnect,
  type ManagedConnectDependencies,
  type ManagedConnectPlanInput,
} from "../src/react-app/domains/connections/managed-oauth-connect";

function connection(overrides: Partial<OpenworkManagedMcpConnection> = {}): OpenworkManagedMcpConnection {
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

const baseInput: ManagedConnectPlanInput = {
  mode: "add",
  serverName: "notion",
  url: "https://mcp.notion.com/mcp",
  entryType: "remote",
  isRemoteWorkspace: false,
  hasWritableServer: true,
  desktopRuntime: true,
};

describe("planManagedConnect：能不能连", () => {
  test("远端工作区不放行首次授权（凭据只写本机工作区）", () => {
    const plan = planManagedConnect({ ...baseInput, isRemoteWorkspace: true });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reason).toBe("not-local-desktop");
  });

  test("非桌面运行时不放行首次授权", () => {
    const plan = planManagedConnect({ ...baseInput, desktopRuntime: false });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reason).toBe("not-local-desktop");
  });

  test("本机 command 型条目没有远端 URL，走不了 OAuth", () => {
    const plan = planManagedConnect({ ...baseInput, entryType: "local" });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reason).toBe("missing-url");
  });

  test("缺 URL 或缺安全名都不放行", () => {
    for (const input of [{ ...baseInput, url: "  " }, { ...baseInput, serverName: "  " }]) {
      const plan = planManagedConnect(input);
      expect(plan.ok).toBe(false);
      if (!plan.ok) expect(plan.reason).toBe("missing-url");
    }
  });

  test("没有可写的本机 server 时不放行（凭据无处可存）", () => {
    const plan = planManagedConnect({ ...baseInput, hasWritableServer: false });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reason).toBe("no-server");
  });

  test("放行的首次连接：native 应用类型 + 拆好的 scope，URL 去空白", () => {
    const plan = planManagedConnect({
      ...baseInput,
      url: "  https://mcp.notion.com/mcp  ",
      oauth: { scope: "  offline_access read write ", clientId: "cid", clientSecret: "sec" },
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.payload).toEqual({
      name: "notion",
      url: "https://mcp.notion.com/mcp",
      oauth: { applicationType: "native", requestedScopes: ["offline_access", "read", "write"], clientId: "cid", clientSecret: "sec" },
    });
  });

  test("未配置 scope 时不产出 scope 列表", () => {
    const plan = planManagedConnect({ ...baseInput });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.payload.oauth?.requestedScopes).toBeUndefined();
    expect(plan.payload.oauth?.applicationType).toBe("native");
  });

  test("重连只需名字：不再带 oauth 载荷，也不要求 URL", () => {
    const plan = planManagedConnect({ ...baseInput, mode: "reconnect", url: undefined });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.mode).toBe("reconnect");
    expect(plan.payload).toEqual({ name: "notion", url: "" });
  });
});

describe("runManagedOAuthConnect：只认 server 回报的状态", () => {
  function recorder(overrides: {
    start?: OpenworkManagedMcpStartResult;
    polls?: Array<OpenworkManagedMcpConnection["status"]>;
    lastError?: string | null;
  }) {
    const opened: string[] = [];
    const statuses = [...(overrides.polls ?? [])];
    const deps = {
      start: async (): Promise<OpenworkManagedMcpStartResult> => overrides.start ?? { status: "needs_auth", authorizeUrl: "https://mcp.notion.com/authorize" },
      poll: async (): Promise<Pick<OpenworkManagedMcpConnection, "status" | "lastError">> => {
        const status = statuses.shift() ?? "needs_auth";
        return { status, lastError: status === "reconnect_required" ? overrides.lastError ?? null : null };
      },
      openAuthorizeUrl: async (url: string): Promise<void> => {
        opened.push(url);
      },
      wait: async (): Promise<void> => undefined,
    } satisfies ManagedConnectDependencies;
    return { deps, opened };
  }

  const plan = planManagedConnect(baseInput);

  test("计划未放行时不发任何请求，直接失败", async () => {
    const blocked = planManagedConnect({ ...baseInput, hasWritableServer: false });
    let started = 0;
    const outcome = await runManagedOAuthConnect(blocked, {
      start: async () => {
        started += 1;
        return { status: "connected" };
      },
      poll: async () => connection(),
      openAuthorizeUrl: async () => undefined,
    });
    expect(outcome.ok).toBe(false);
    expect(started).toBe(0);
  });

  test("server 直接回报 connected：不打开浏览器、不轮询", async () => {
    let polls = 0;
    const outcome = await runManagedOAuthConnect(plan, {
      start: async () => ({ status: "connected" }),
      poll: async () => {
        polls += 1;
        return connection();
      },
      openAuthorizeUrl: async () => undefined,
    });
    expect(outcome).toEqual({ ok: true });
    expect(polls).toBe(0);
  });

  test("需要授权：打开链接后轮询到 connected 才算成功", async () => {
    const { deps, opened } = recorder({ polls: ["needs_auth", "connecting", "connected"] });
    const outcome = await runManagedOAuthConnect(plan, deps);
    expect(outcome).toEqual({ ok: true });
    expect(opened).toEqual(["https://mcp.notion.com/authorize"]);
  });

  test("reconnect_required 立即失败并带上 server 的原因", async () => {
    const { deps } = recorder({ polls: ["reconnect_required"], lastError: "token revoked" });
    const outcome = await runManagedOAuthConnect(plan, deps);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.phase).toBe("failed");
    expect(outcome.error).toBe("token revoked");
  });

  test("reconnect_required 没有原因时用兜底文案，不静默", async () => {
    const { deps } = recorder({ polls: ["reconnect_required"], lastError: null });
    const outcome = await runManagedOAuthConnect(plan, deps);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toBe(MANAGED_CONNECT_RECONNECT_REQUIRED_FALLBACK);
  });

  test("轮询耗尽只报 pending，绝不报成功", async () => {
    const { deps } = recorder({ polls: [] });
    const outcome = await runManagedOAuthConnect(plan, { ...deps, attempts: 3 });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.phase).toBe("pending");
    expect(outcome.error).toBe(MANAGED_CONNECT_PENDING_MESSAGE);
  });

  test("发起阶段抛错时向上冒泡（由调用方展示，不吞掉）", async () => {
    await expect(runManagedOAuthConnect(plan, {
      start: async () => {
        throw new Error("server unreachable");
      },
      poll: async () => connection(),
      openAuthorizeUrl: async () => undefined,
    })).rejects.toThrow("server unreachable");
  });
});

describe("openManagedAuthorizeUrl", () => {
  test("非 http(s) 链接不会交给浏览器", async () => {
    await expect(openManagedAuthorizeUrl("javascript:alert(1)")).rejects.toThrow();
  });
});
