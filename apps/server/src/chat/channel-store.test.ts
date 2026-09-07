/**
 * channel-store 测试 — sqlite 持久化 IM 通道配置
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerConfig } from "../types.js";
import { createChatChannelStore, normalizeAllowedConversations, type ChatChannelConfig } from "./channel-store.js";

const roots: string[] = [];
const previousRuntimeDb = process.env.OPENWORK_RUNTIME_DB;

afterEach(async () => {
  while (roots.length) {
    const root = roots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
  if (previousRuntimeDb === undefined) delete process.env.OPENWORK_RUNTIME_DB;
  else process.env.OPENWORK_RUNTIME_DB = previousRuntimeDb;
});

function serverConfig(root: string): ServerConfig {
  const config: ServerConfig = {
    host: "127.0.0.1",
    port: 0,
    token: "token",
    hostToken: "host-token",
    approval: { mode: "auto", timeoutMs: 0 },
    corsOrigins: [],
    workspaces: [{ id: "ws_store", name: "Test", path: root, preset: "starter", workspaceType: "local" }],
    authorizedRoots: [root],
    readOnly: false,
    startedAt: Date.now(),
    tokenSource: "generated",
    hostTokenSource: "generated",
    logFormat: "pretty",
    logRequests: false,
  };
  config.configPath = join(root, "server.json");
  return config;
}

async function tempConfig(): Promise<ServerConfig> {
  const root = await mkdtemp(join(tmpdir(), "openwork-channel-store-"));
  roots.push(root);
  process.env.OPENWORK_RUNTIME_DB = join(root, "runtime.sqlite");
  return serverConfig(root);
}

/** 直接改底层表用（验证迁移与坏数据），未走 tempConfig 时报错而不是静默断言 */
function runtimeDbFile(): string {
  const path = process.env.OPENWORK_RUNTIME_DB;
  if (!path) throw new Error("OPENWORK_RUNTIME_DB is not set — call tempConfig() first");
  return path;
}

const SAMPLE: ChatChannelConfig = {
  channelId: "wecom",
  webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc",
  token: "secret-token",
  enabled: true,
  updatedAt: 1_700_000_000_000,
};

describe("chat channel store", () => {
  test("starts empty", async () => {
    const store = createChatChannelStore(await tempConfig());
    expect(await store.list()).toEqual([]);
    expect(await store.get("wecom")).toBeUndefined();
  });

  test("saves and reads back a channel config", async () => {
    const store = createChatChannelStore(await tempConfig());
    await store.save({ ...SAMPLE, updatedAt: 0 });
    const saved = await store.get("wecom");
    expect(saved).toBeDefined();
    expect(saved!.channelId).toBe("wecom");
    expect(saved!.webhookUrl).toBe(SAMPLE.webhookUrl);
    expect(saved!.token).toBe(SAMPLE.token);
    expect(saved!.enabled).toBe(true);
    expect(typeof saved!.updatedAt).toBe("number");
  });

  test("upsert overwrites an existing channel", async () => {
    const store = createChatChannelStore(await tempConfig());
    await store.save({ ...SAMPLE, updatedAt: 0 });
    await store.save({ ...SAMPLE, webhookUrl: "https://new.example.com/hook", enabled: false, updatedAt: 0 });
    const saved = await store.get("wecom");
    expect(saved!.webhookUrl).toBe("https://new.example.com/hook");
    expect(saved!.enabled).toBe(false);
    expect((await store.list()).length).toBe(1);
  });

  test("saves multiple independent channels", async () => {
    const store = createChatChannelStore(await tempConfig());
    await store.save({ ...SAMPLE, channelId: "wecom", updatedAt: 0 });
    await store.save({ ...SAMPLE, channelId: "feishu", webhookUrl: "https://open.feishu.cn/hook", updatedAt: 0 });
    await store.save({ ...SAMPLE, channelId: "slack", webhookUrl: "https://hooks.slack.com/T", updatedAt: 0 });
    const all = await store.list();
    expect(all.map((c) => c.channelId).sort()).toEqual(["feishu", "slack", "wecom"]);
  });

  test("delete removes a channel and reports whether it existed", async () => {
    const store = createChatChannelStore(await tempConfig());
    await store.save({ ...SAMPLE, updatedAt: 0 });
    expect(await store.delete("wecom")).toBe(true);
    expect(await store.get("wecom")).toBeUndefined();
    expect(await store.delete("wecom")).toBe(false);
  });

  test("persists across store instances (same db file)", async () => {
    const config = await tempConfig();
    const storeA = createChatChannelStore(config);
    await storeA.save({ ...SAMPLE, updatedAt: 0 });

    const storeB = createChatChannelStore(config);
    const saved = await storeB.get("wecom");
    expect(saved?.webhookUrl).toBe(SAMPLE.webhookUrl);
    expect(saved?.enabled).toBe(true);
  });

  test("round-trips the inbound security columns", async () => {
    const store = createChatChannelStore(await tempConfig());
    await store.save({
      ...SAMPLE,
      inboundSecret: "signing-secret",
      allowedConversations: ["C1", "C1", " C2 "],
      workspaceId: "ws_main",
      updatedAt: 0,
    });
    const saved = await store.get("wecom");
    expect(saved?.inboundSecret).toBe("signing-secret");
    expect(saved?.allowedConversations).toEqual(["C1", "C2"]);
    expect(saved?.workspaceId).toBe("ws_main");
  });

  test("normalizeAllowedConversations keeps strings only, trimmed and deduped", () => {
    const input: unknown[] = ["C1", " C1 ", "", "C2", 7, null, { id: "C3" }];
    expect(normalizeAllowedConversations(input)).toEqual(["C1", "C2"]);
    expect(normalizeAllowedConversations("not-an-array")).toEqual([]);
  });

  test("omitted security columns read back as unset", async () => {
    const store = createChatChannelStore(await tempConfig());
    await store.save({ ...SAMPLE, updatedAt: 0 });
    const saved = await store.get("wecom");
    expect(saved?.inboundSecret).toBeUndefined();
    expect(saved?.allowedConversations).toBeUndefined();
    expect(saved?.workspaceId).toBeUndefined();
  });

  test("I4: an undecodable allowlist reads as empty instead of allowing everything", async () => {
    const config = await tempConfig();
    const store = createChatChannelStore(config);
    await store.save({ ...SAMPLE, allowedConversations: ["C1"], updatedAt: 0 });
    const { Database } = await import("bun:sqlite");
    const sqlite = new Database(runtimeDbFile(), { create: true });
    sqlite.run("UPDATE chat_channel_configs SET allowed_conversations = ?", ["not-json["]);
    sqlite.close();
    const reopened = createChatChannelStore(config);
    expect((await reopened.get("wecom"))?.allowedConversations).toBeUndefined();
  });

  test("I4: an old-schema database is migrated on first touch", async () => {
    const config = await tempConfig();
    const { Database } = await import("bun:sqlite");
    const sqlite = new Database(runtimeDbFile(), { create: true });
    sqlite.run(`
CREATE TABLE IF NOT EXISTS chat_channel_configs (
  channel_id TEXT PRIMARY KEY NOT NULL,
  webhook_url TEXT NOT NULL,
  token TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
)
`);
    sqlite.run(
      "INSERT INTO chat_channel_configs (channel_id, webhook_url, token, enabled, updated_at) VALUES (?, ?, ?, ?, ?)",
      ["slack", "https://hooks.slack.com/legacy", "legacy-token", 1, 1_700_000_000_000],
    );
    sqlite.close();

    const store = createChatChannelStore(config);
    const legacy = await store.get("slack");
    expect(legacy?.token).toBe("legacy-token");
    expect(legacy?.inboundSecret).toBeUndefined();

    await store.save({ ...legacy!, channelId: "slack", inboundSecret: "s2", workspaceId: "ws", updatedAt: 0 });
    const migrated = await store.get("slack");
    expect(migrated?.inboundSecret).toBe("s2");
    expect(migrated?.workspaceId).toBe("ws");
    expect(migrated?.webhookUrl).toBe("https://hooks.slack.com/legacy");
  });
});
