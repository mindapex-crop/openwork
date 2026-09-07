/**
 * chat-channels 路由测试
 *
 * 覆盖管理 API（GET/POST/PUT/DELETE /api/chat-channels、连通性测试）
 * 与入站回调 POST /chat/webhook/:channel —— 后者按 P0 安全闸门逐条验证：
 * 未配密钥 / 签名不合法 / 来源不在白名单 / 工作区未登记 都不允许驱动 agent。
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChatChannelStore } from "../chat/channel-store.js";
import type { ChatRelayService } from "../chat/chat-relay.js";
import type { ChatMessage } from "../chat/types.js";
import { createSlackChatChannel } from "../chat/channels/slack-chat-channel.js";
import { createWecomChatChannel } from "../chat/channels/wecom-chat-channel.js";
import { matchRoute, type RequestContext, type Route } from "./registry.js";
import { registerChatChannelsRoutes } from "./chat-channels.js";
import type { ServerConfig } from "../types.js";

const roots: string[] = [];
const previousRuntimeDb = process.env.OPENWORK_RUNTIME_DB;

/** 入站回调把 agent 驱动到这个已登记工作区；断言 relay 收到的 cwd 即此路径 */
const WORKSPACE_PATH = "/tmp/openwork-chat-channel-workspace";
const TEST_CONFIG = {
  workspaces: [{ id: "ws", name: "Test", path: WORKSPACE_PATH, preset: "starter", workspaceType: "local" }],
} as unknown as ServerConfig;

afterEach(async () => {
  while (roots.length) {
    const root = roots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
  if (previousRuntimeDb === undefined) delete process.env.OPENWORK_RUNTIME_DB;
  else process.env.OPENWORK_RUNTIME_DB = previousRuntimeDb;
});

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  return request.json() as Promise<Record<string, unknown>>;
}

type RelayCall = { channelId: string; text: string; cwd: string | undefined };

function fakeRelay(): Pick<ChatRelayService, "route"> & { calls: RelayCall[] } {
  const calls: RelayCall[] = [];
  return {
    calls,
    route: async (channel, message, options) => {
      calls.push({ channelId: channel.channelId, text: message.text, cwd: options?.cwd });
      return { agentId: "opencode", reply: "done", handedOff: false, eventCount: 1 };
    },
  };
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "openwork-chat-channels-route-"));
  roots.push(root);
  process.env.OPENWORK_RUNTIME_DB = join(root, "runtime.sqlite");
  const config: ServerConfig = {
    host: "127.0.0.1",
    port: 0,
    token: "token",
    hostToken: "host-token",
    approval: { mode: "auto", timeoutMs: 0 },
    corsOrigins: [],
    workspaces: [{ id: "ws", name: "Test", path: root, preset: "starter", workspaceType: "local" }],
    authorizedRoots: [root],
    readOnly: false,
    startedAt: Date.now(),
    tokenSource: "generated",
    hostTokenSource: "generated",
    logFormat: "pretty",
    logRequests: false,
  };
  config.configPath = join(root, "server.json");
  const store = createChatChannelStore(config);

  const routes: Route[] = [];
  const slack = createSlackChatChannel({ webhookUrl: "https://hooks.slack.com/T123", fetchImpl: (async () => new Response("ok", { status: 200 })) as unknown as typeof fetch });
  const wecom = createWecomChatChannel();
  const channels: Record<string, ReturnType<typeof createSlackChatChannel>> = { slack, wecom };
  const relay = fakeRelay();

  registerChatChannelsRoutes({
    routes,
    store,
    channels: channels as Record<string, import("../chat/types.js").ChatChannelAdapter>,
    relay,
    jsonResponse,
    readJsonBody,
  });
  return { routes, store, channels, relay };
}

function makeCtx(
  request: Request,
  params: Record<string, string>,
  url: URL,
  config: ServerConfig,
): RequestContext {
  return {
    request,
    url,
    params,
    config,
    approvals: {} as never,
    reloadEvents: {} as never,
    tokens: {} as never,
  };
}

interface CallOptions {
  /** 直接指定原始 body（验签场景必须与签名用的字节完全一致） */
  rawBody?: string;
  headers?: Record<string, string>;
  config?: ServerConfig;
}

async function call(
  routes: Route[],
  method: string,
  path: string,
  body?: unknown,
  options: CallOptions = {},
) {
  const route = matchRoute(routes, method, path);
  if (!route) throw new Error(`route ${method} ${path} not found`);
  const request = new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", ...(options.headers ?? {}) },
    ...(options.rawBody !== undefined
      ? { body: options.rawBody }
      : body === undefined
        ? {}
        : { body: JSON.stringify(body) }),
  });
  const response = await route.handler(
    makeCtx(request, route.params, new URL(request.url), options.config ?? TEST_CONFIG),
  );
  return { status: response.status, body: await response.json() };
}

const SLACK_SECRET = "slack_signing_secret";

/** 按 Slack 文档算法签一条回调：返回原始 body + 两个签名头 */
function signSlack(body: unknown, secret = SLACK_SECRET) {
  const rawBody = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`;
  return {
    rawBody,
    headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": signature },
  };
}

describe("GET /api/chat-channels", () => {
  test("returns an empty list initially", async () => {
    const { routes } = await setup();
    const { status, body } = await call(routes, "GET", "/api/chat-channels");
    expect(status).toBe(200);
    expect(body).toEqual({ channels: [] });
  });

  test("returns saved channel configs", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
    });
    const { body } = await call(routes, "GET", "/api/chat-channels");
    const channels = (body as { channels: Array<Record<string, unknown>> }).channels;
    expect(channels.length).toBe(1);
    expect(channels[0]!.channelId).toBe("slack");
    expect(channels[0]!.webhookUrl).toBe("https://hooks.slack.com/T123");
    expect(channels[0]!.enabled).toBe(true);
  });
});

describe("POST /api/chat-channels", () => {
  test("saves a config, enables it, and syncs the registered channel webhook", async () => {
    const { routes, channels } = await setup();
    const { status, body } = await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      token: "tok-1",
    });
    expect(status).toBe(201);
    expect((body as { channel: { channelId: string; enabled: boolean } }).channel.channelId).toBe("slack");
    expect((body as { channel: { enabled: boolean } }).channel.enabled).toBe(true);
    expect(channels.slack.getWebhookUrl()).toBe("https://hooks.slack.com/T123");
  });

  test("rejects missing or invalid webhookUrl", async () => {
    const { routes } = await setup();
    const missing = await call(routes, "POST", "/api/chat-channels", { channelId: "slack" });
    expect(missing.status).toBe(400);
    const invalid = await call(routes, "POST", "/api/chat-channels", { channelId: "slack", webhookUrl: "not-a-url" });
    expect(invalid.status).toBe(400);
  });

  test("stores the inbound security fields and never echoes the secret back", async () => {
    const { routes } = await setup();
    const { body } = await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      inboundSecret: SLACK_SECRET,
      allowedConversations: ["C1", " C2 ", "C1", ""],
      workspaceId: "ws",
    });
    const channel = (body as { channel: Record<string, unknown> }).channel;
    expect(channel.inboundSecretSet).toBe(true);
    expect(channel.inboundSecret).toBeUndefined();
    expect(channel.allowedConversations).toEqual(["C1", "C2"]);
    expect(channel.workspaceId).toBe("ws");
  });

  test("rejects a workspaceId that is not registered on this server", async () => {
    const { routes } = await setup();
    const { status, body } = await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      workspaceId: "ghost",
    });
    expect(status).toBe(400);
    expect((body as { error: string }).error).toContain("ghost");
  });

  test("re-saving without the secret keeps the stored secret", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      inboundSecret: SLACK_SECRET,
      allowedConversations: ["C1"],
    });
    const { body } = await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T456",
    });
    const channel = (body as { channel: Record<string, unknown> }).channel;
    expect(channel.inboundSecretSet).toBe(true);
    expect(channel.allowedConversations).toEqual(["C1"]);
    expect(channel.webhookUrl).toBe("https://hooks.slack.com/T456");
  });
});

describe("PUT /api/chat-channels/:channelId", () => {
  test("updates webhook and preserves enabled when omitted", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
    });
    const { status, body } = await call(routes, "PUT", "/api/chat-channels/slack", {
      webhookUrl: "https://hooks.slack.com/T456",
      token: "tok-2",
    });
    expect(status).toBe(200);
    const channel = (body as { channel: { webhookUrl: string; token: string; enabled: boolean } }).channel;
    expect(channel.webhookUrl).toBe("https://hooks.slack.com/T456");
    expect(channel.token).toBe("tok-2");
    expect(channel.enabled).toBe(true);
  });

  test("disables via enabled:false", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
    });
    const { body } = await call(routes, "PUT", "/api/chat-channels/slack", { enabled: false });
    expect((body as { channel: { enabled: boolean } }).channel.enabled).toBe(false);
  });

  test("adds the allowlist and workspace binding incrementally", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      inboundSecret: SLACK_SECRET,
    });
    const { body } = await call(routes, "PUT", "/api/chat-channels/slack", {
      allowedConversations: ["C1"],
      workspaceId: "ws",
    });
    const channel = (body as { channel: Record<string, unknown> }).channel;
    expect(channel.allowedConversations).toEqual(["C1"]);
    expect(channel.workspaceId).toBe("ws");
    expect(channel.inboundSecretSet).toBe(true);
  });

  test("an explicit empty allowlist clears the stored one", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      allowedConversations: ["C1"],
    });
    const { body } = await call(routes, "PUT", "/api/chat-channels/slack", { allowedConversations: [] });
    expect((body as { channel: Record<string, unknown> }).channel.allowedConversations).toBeUndefined();
  });

  test("returns 404 for an unknown channel", async () => {
    const { routes } = await setup();
    const { status } = await call(routes, "PUT", "/api/chat-channels/feishu", { webhookUrl: "https://x.com/h" });
    expect(status).toBe(404);
  });
});

describe("DELETE /api/chat-channels/:channelId", () => {
  test("removes the config and clears the registered channel webhook", async () => {
    const { routes, channels } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
    });
    const { status, body } = await call(routes, "DELETE", "/api/chat-channels/slack");
    expect(status).toBe(200);
    expect((body as { deleted: boolean }).deleted).toBe(true);
    expect(channels.slack.getWebhookUrl()).toBe("");
    const after = await call(routes, "GET", "/api/chat-channels");
    expect((after.body as { channels: unknown[] }).channels).toEqual([]);
  });
});

describe("POST /api/chat-channels/:channelId/test", () => {
  test("reports ok when the webhook answers 2xx", async () => {
    const { routes } = await setup();
    await call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
    });
    const { status, body } = await call(routes, "POST", "/api/chat-channels/slack/test");
    expect(status).toBe(200);
    expect((body as { ok: boolean }).ok).toBe(true);
  });

  test("returns 404 when the channel is not configured", async () => {
    const { routes } = await setup();
    const { status } = await call(routes, "POST", "/api/chat-channels/wecom/test");
    expect(status).toBe(404);
  });
});

describe("POST /chat/webhook/:channel (入站回调安全闸门)", () => {
  const SLACK_EVENT = {
    type: "event_callback",
    event: { type: "message", channel: "C1", user: "U1", text: "<@U0LAN0Z89> deploy", ts: "1358878755.000001" },
  };

  async function connectSlack(routes: Route[], overrides: Record<string, unknown> = {}) {
    return call(routes, "POST", "/api/chat-channels", {
      channelId: "slack",
      webhookUrl: "https://hooks.slack.com/T123",
      inboundSecret: SLACK_SECRET,
      allowedConversations: ["C1"],
      workspaceId: "ws",
      ...overrides,
    });
  }

  test("drives relay with the bound workspace cwd for a signed, allowlisted callback", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes);
    const signed = signSlack(SLACK_EVENT);
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(200);
    expect((body as { ok: boolean }).ok).toBe(true);
    expect((body as { result: { agentId: string } }).result.agentId).toBe("opencode");
    expect(relay.calls).toEqual([{ channelId: "slack", text: "<@U0LAN0Z89> deploy", cwd: WORKSPACE_PATH }]);
  });

  test("403 when the channel has no inbound secret configured (fail closed)", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes, { inboundSecret: "" });
    const signed = signSlack(SLACK_EVENT, "");
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(403);
    expect((body as { error: string }).error).toBe("inbound_secret_not_configured");
    expect(relay.calls).toEqual([]);
  });

  test("404 when the channel is not registered at all", async () => {
    const { routes } = await setup();
    const signed = signSlack(SLACK_EVENT);
    const { status } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(404);
  });

  test("404 when the channel is disabled", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes, { enabled: false });
    const signed = signSlack(SLACK_EVENT);
    const { status } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(404);
    expect(relay.calls).toEqual([]);
  });

  test("401 on an unsigned callback", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes);
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", SLACK_EVENT);
    expect(status).toBe(401);
    expect((body as { error: string }).error).toBe("invalid_signature");
    expect((body as { reason: string }).reason).toBe("missing_slack_signature_headers");
    expect(relay.calls).toEqual([]);
  });

  test("401 on a callback signed with the wrong secret", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes);
    const signed = signSlack(SLACK_EVENT, "attacker_secret");
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(401);
    expect((body as { reason: string }).reason).toBe("slack_signature_mismatch");
    expect(relay.calls).toEqual([]);
  });

  test("401 on a signed request whose body was tampered with afterwards", async () => {
    const { routes } = await setup();
    await connectSlack(routes);
    const signed = signSlack(SLACK_EVENT);
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, {
      rawBody: signed.rawBody.replace("deploy", "rm -rf"),
      headers: signed.headers,
    });
    expect(status).toBe(401);
    expect((body as { reason: string }).reason).toBe("slack_signature_mismatch");
  });

  test("401 on a replayed callback outside the slack time window", async () => {
    const { routes } = await setup();
    await connectSlack(routes);
    const staleSeconds = Math.floor(Date.now() / 1000) - 600;
    const rawBody = JSON.stringify(SLACK_EVENT);
    const signature = `v0=${createHmac("sha256", SLACK_SECRET).update(`v0:${staleSeconds}:${rawBody}`).digest("hex")}`;
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, {
      rawBody,
      headers: { "x-slack-request-timestamp": String(staleSeconds), "x-slack-signature": signature },
    });
    expect(status).toBe(401);
    expect((body as { reason: string }).reason).toBe("slack_timestamp_out_of_window");
  });

  test("403 for a conversation missing from the allowlist, and it never reaches the queue", async () => {
    const { routes, channels, relay } = await setup();
    await connectSlack(routes, { allowedConversations: ["C9"] });
    const signed = signSlack(SLACK_EVENT);
    const collected: ChatMessage[] = [];
    const drain = (async () => {
      for await (const message of channels.slack.receive()) {
        collected.push(message);
        break;
      }
    })();
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(403);
    expect((body as { conversationId: string }).conversationId).toBe("C1");
    expect(relay.calls).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(collected).toEqual([]);

    await call(routes, "PUT", "/api/chat-channels/slack", { allowedConversations: ["C1"] });
    const nowAllowed = signSlack({
      ...SLACK_EVENT,
      event: { ...SLACK_EVENT.event, ts: "1358878755.000003" },
    });
    await call(routes, "POST", "/chat/webhook/slack", undefined, nowAllowed);
    await drain;
    expect(collected.map((message) => message.conversationId)).toEqual(["C1"]);
    expect(relay.calls.length).toBe(1);
  });

  test("403 when the allowlist is empty (空白名单不放行任何来源)", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes, { allowedConversations: [] });
    const signed = signSlack(SLACK_EVENT);
    const { status } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(403);
    expect(relay.calls).toEqual([]);
  });

  test("403 when the bound workspace is no longer registered", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes);
    const signed = signSlack(SLACK_EVENT);
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, {
      ...signed,
      config: { workspaces: [] } as unknown as ServerConfig,
    });
    expect(status).toBe(403);
    expect((body as { error: string }).error).toBe("workspace_not_registered");
    expect(relay.calls).toEqual([]);
  });

  test("403 when the channel has no workspace binding at all", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes, { workspaceId: "" });
    const signed = signSlack(SLACK_EVENT);
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(403);
    expect((body as { error: string }).error).toBe("workspace_not_registered");
    expect(relay.calls).toEqual([]);
  });

  test("echoes url_verification challenge only after the signature checks out", async () => {
    const { routes } = await setup();
    await connectSlack(routes);
    const handshake = { type: "url_verification", challenge: "ch-abc" };
    const signed = signSlack(handshake);
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(200);
    expect(body).toEqual({ challenge: "ch-abc" });

    const forged = await call(routes, "POST", "/chat/webhook/slack", handshake);
    expect(forged.status).toBe(401);
  });

  test("ignored events answer ok but do not drive relay", async () => {
    const { routes, relay } = await setup();
    await connectSlack(routes);
    const signed = signSlack({ type: "event_callback", event: { type: "reaction_added" } });
    const { status, body } = await call(routes, "POST", "/chat/webhook/slack", undefined, signed);
    expect(status).toBe(200);
    expect((body as { ignored: boolean }).ignored).toBe(true);
    expect(relay.calls).toEqual([]);
  });

  test("unknown channel returns 404", async () => {
    const { routes } = await setup();
    const { status } = await call(routes, "POST", "/chat/webhook/discord", SLACK_EVENT);
    expect(status).toBe(404);
  });
});
