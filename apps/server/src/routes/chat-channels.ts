/**
 * IM 通道管理 API + 入站回调路由（openspec-chat-bridge.md 阶段四 · P0 安全收口）
 *
 * 管理 API（auth=client，由前端设置页调用）：
 *   GET    /api/chat-channels                → 列出全部通道配置（inboundSecret 只回是否已设置）
 *   POST   /api/chat-channels                → 保存/连接（webhookUrl + inboundSecret + 允许来源 + 绑定工作区）
 *   PUT    /api/chat-channels/:channelId     → 更新配置（省略字段沿用已存值；显式给值才覆盖）
 *   DELETE /api/chat-channels/:channelId     → 断开并删除配置
 *   POST   /api/chat-channels/:channelId/test → 连通性测试（向 webhook 发探测消息）
 *
 * 入站回调（供 IM 平台 webhook 推送；平台无凭据，故路由自身必须逐条校验）：
 *   POST   /chat/webhook/:channel
 *     1. 通道已登记且 enabled
 *     2. 配了 inboundSecret（没配一律 403 —— 未验签的入站不允许驱动本机 agent）
 *     3. 平台签名校验通过（Slack HMAC / 钉钉 HMAC / 飞书 verification token / 企微 msg_signature）
 *     4. 会话 ID 在 allowedConversations 白名单内（空白名单 = 不放行任何来源）
 *     5. workspaceId 命中服务端已登记工作区 → 才用它作为 agent 的 cwd
 *   Slack / 飞书 url_verification：同样先验签，通过后才回显 challenge
 */

import type { ChatChannelAdapter } from "../chat/types.js";
import type { ChatRelayService } from "../chat/chat-relay.js";
import type { ChatChannelStore, ChatChannelConfig } from "../chat/channel-store.js";
import { normalizeAllowedConversations } from "../chat/channel-store.js";
import { HttpChatChannel, isHttpChatChannel } from "../chat/channels/http-chat-channel.js";
import { verifyInbound } from "../chat/inbound-verification.js";
import { addRoute, type Route } from "./registry.js";

export interface RegisterChatChannelsRoutesOptions {
  routes: Route[];
  store: ChatChannelStore;
  /** 已注册的通道实例（含 in-memory 与各平台 HttpChatChannel） */
  channels: Record<string, ChatChannelAdapter>;
  relay: Pick<ChatRelayService, "route">;
  jsonResponse: (data: unknown, status?: number) => Response;
  readJsonBody: (request: Request) => Promise<Record<string, unknown>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidWebhookUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value);
}

/** 省略 → undefined（沿用已存值）；给了字符串 → 以 trim 后的值为准（含清空） */
function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() : undefined;
}

function readOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

/** 管理 API 的通道配置 payload；channelId 与合法 webhookUrl 是硬性要求 */
function parseChannelConfigPayload(body: unknown): {
  channelId: string;
  webhookUrl: string;
  token?: string;
  inboundSecret?: string;
  allowedConversations?: string[];
  workspaceId?: string;
  enabled?: boolean;
} | null {
  if (!isRecord(body)) return null;
  const channelId = readOptionalString(body.channelId) ?? "";
  const webhookUrl = readOptionalString(body.webhookUrl) ?? "";
  if (!channelId || !webhookUrl || !isValidWebhookUrl(webhookUrl)) return null;
  const token = readOptionalString(body.token);
  const inboundSecret = readOptionalString(body.inboundSecret);
  const workspaceId = readOptionalString(body.workspaceId);
  const enabled = readOptionalBoolean(body.enabled);
  return {
    channelId,
    webhookUrl,
    ...(token !== undefined ? { token } : {}),
    ...(inboundSecret !== undefined ? { inboundSecret } : {}),
    ...(Array.isArray(body.allowedConversations)
      ? { allowedConversations: normalizeAllowedConversations(body.allowedConversations) }
      : {}),
    ...(workspaceId !== undefined ? { workspaceId } : {}),
    ...(enabled !== undefined ? { enabled } : {}),
  };
}

/** 响应体里的入站密钥只暴露「是否已配置」，不把签名密钥回传给前端 */
function toPublicConfig(config: ChatChannelConfig): Record<string, unknown> {
  const { inboundSecret, ...rest } = config;
  return { ...rest, inboundSecretSet: Boolean(inboundSecret) };
}

function headersLookup(request: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return headers;
}

/** 把已保存的配置同步到已注册的 HttpChatChannel 实例（出站/测试用同一 webhook） */
function syncChannelWebhook(channels: Record<string, ChatChannelAdapter>, config: ChatChannelConfig): void {
  const channel = channels[config.channelId];
  if (channel instanceof HttpChatChannel) {
    channel.setWebhook(config.webhookUrl, config.token);
  }
}

export function registerChatChannelsRoutes(options: RegisterChatChannelsRoutesOptions): void {
  const { routes, store, channels, relay, jsonResponse, readJsonBody } = options;

  // ---- 管理 API ----

  addRoute(routes, "GET", "/api/chat-channels", "client", async () => {
    return jsonResponse({ channels: (await store.list()).map(toPublicConfig) });
  });

  addRoute(routes, "POST", "/api/chat-channels", "client", async (ctx) => {
    const parsed = parseChannelConfigPayload(await readJsonBody(ctx.request));
    if (!parsed) {
      return jsonResponse({ error: "channelId and a valid http(s) webhookUrl are required" }, 400);
    }
    if (parsed.workspaceId && !ctx.config.workspaces.some((workspace) => workspace.id === parsed.workspaceId)) {
      return jsonResponse({ error: `workspace '${parsed.workspaceId}' is not registered on this server` }, 400);
    }
    const existing = await store.get(parsed.channelId);
    const config = await store.save({
      channelId: parsed.channelId,
      webhookUrl: parsed.webhookUrl,
      token: parsed.token ?? existing?.token,
      inboundSecret: parsed.inboundSecret ?? existing?.inboundSecret,
      allowedConversations: parsed.allowedConversations ?? existing?.allowedConversations,
      workspaceId: parsed.workspaceId ?? existing?.workspaceId,
      enabled: parsed.enabled ?? existing?.enabled ?? true,
      updatedAt: Date.now(),
    });
    syncChannelWebhook(channels, config);
    return jsonResponse({ channel: toPublicConfig(config) }, 201);
  });

  addRoute(routes, "PUT", "/api/chat-channels/:channelId", "client", async (ctx) => {
    const channelId = ctx.params.channelId ?? "";
    const existing = await store.get(channelId);
    if (!existing) {
      return jsonResponse({ error: `channel '${channelId}' is not configured` }, 404);
    }
    const body = await readJsonBody(ctx.request);
    if (!isRecord(body)) return jsonResponse({ error: "invalid_json" }, 400);

    const webhookUrl = readOptionalString(body.webhookUrl) ?? "";
    if (webhookUrl && !isValidWebhookUrl(webhookUrl)) {
      return jsonResponse({ error: "webhookUrl must be a valid http(s) url" }, 400);
    }
    const workspaceId = readOptionalString(body.workspaceId);
    if (workspaceId && !ctx.config.workspaces.some((workspace) => workspace.id === workspaceId)) {
      return jsonResponse({ error: `workspace '${workspaceId}' is not registered on this server` }, 400);
    }

    const config = await store.save({
      channelId,
      webhookUrl: webhookUrl || existing.webhookUrl,
      token: readOptionalString(body.token) ?? existing.token,
      inboundSecret: readOptionalString(body.inboundSecret) ?? existing.inboundSecret,
      allowedConversations: Array.isArray(body.allowedConversations)
        ? normalizeAllowedConversations(body.allowedConversations)
        : existing.allowedConversations,
      workspaceId: workspaceId ?? existing.workspaceId,
      enabled: readOptionalBoolean(body.enabled) ?? existing.enabled,
      updatedAt: Date.now(),
    });
    syncChannelWebhook(channels, config);
    return jsonResponse({ channel: toPublicConfig(config) });
  });

  addRoute(routes, "DELETE", "/api/chat-channels/:channelId", "client", async (ctx) => {
    const channelId = ctx.params.channelId ?? "";
    const deleted = await store.delete(channelId);
    const channel = channels[channelId];
    if (channel instanceof HttpChatChannel) {
      channel.setWebhook("");
    }
    return jsonResponse({ ok: true, channelId, deleted });
  });

  addRoute(routes, "POST", "/api/chat-channels/:channelId/test", "client", async (ctx) => {
    const channelId = ctx.params.channelId ?? "";
    const config = await store.get(channelId);
    if (!config || !config.webhookUrl) {
      return jsonResponse({ error: `channel '${channelId}' is not configured` }, 404);
    }
    const channel = channels[channelId];
    if (!(channel instanceof HttpChatChannel)) {
      return jsonResponse({ error: `channel '${channelId}' does not support connectivity test` }, 400);
    }
    return jsonResponse({ channelId, ...(await channel.testConnection()) });
  });

  // ---- 入站回调 ----

  addRoute(routes, "POST", "/chat/webhook/:channel", "none", async (ctx) => {
    const channelId = ctx.params.channel ?? "";
    const channel = channels[channelId];
    if (!isHttpChatChannel(channel)) {
      return jsonResponse({ error: `unknown channel '${channelId}'` }, 404);
    }

    // 验签要用平台发出的原始字节，所以先取 text 再尝试 JSON（企微回调是 XML）
    const rawBody = await ctx.request.text();
    let json: unknown;
    try {
      json = JSON.parse(rawBody) as unknown;
    } catch {
      json = undefined;
    }

    const config = await store.get(channelId);
    if (!config || !config.enabled) {
      return jsonResponse({ error: `channel '${channelId}' is not configured` }, 404);
    }
    if (!config.inboundSecret) {
      return jsonResponse(
        {
          error: "inbound_secret_not_configured",
          hint: `set inboundSecret on /api/chat-channels before '${channelId}' may drive agents`,
        },
        403,
      );
    }
    const verified = verifyInbound(channelId, {
      rawBody,
      headers: headersLookup(ctx.request),
      query: ctx.url.searchParams,
      json,
      secret: config.inboundSecret,
    });
    if (!verified.ok) {
      return jsonResponse({ error: "invalid_signature", reason: verified.reason }, 401);
    }

    // 验签通过后才回显 url_verification challenge，握手本身也不能由伪造者发起
    if (isRecord(json) && typeof json.challenge === "string") {
      return jsonResponse({ challenge: json.challenge });
    }

    const message = channel.parseInboundOnly(json ?? rawBody);
    if (!message) {
      // 事件被适配器忽略（非文本 / 未解密的企微正文 / 验证事件等）→ 应答但不驱动 agent
      return jsonResponse({ ok: true, ignored: true });
    }
    const allowed = config.allowedConversations ?? [];
    if (!allowed.includes(message.conversationId)) {
      return jsonResponse({ error: "conversation_not_allowed", conversationId: message.conversationId }, 403);
    }
    const workspace = ctx.config.workspaces.find((candidate) => candidate.id === config.workspaceId);
    if (!workspace) {
      return jsonResponse(
        { error: "workspace_not_registered", workspaceId: config.workspaceId ?? "" },
        403,
      );
    }
    // 校验全部通过才入队，被拒的来源不会进入 receive()/surface 消费链
    channel.enqueueInbound(message);
    const result = await relay.route(channel, message, { cwd: workspace.path });
    return jsonResponse({ ok: true, result: result ?? null });
  });
}
