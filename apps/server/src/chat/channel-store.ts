/**
 * ChatChannelStore — IM 通道配置的 sqlite 持久化（openspec-chat-bridge.md 阶段四）
 *
 * 各 IM 平台（企微/飞书/钉钉/Slack/Discord）的 webhookUrl / token / inboundSecret /
 * allowedConversations / workspaceId / enabled 配置以 channelId 为键存储在 runtime DB 中
 * （复用 runtime-db.ts 的驱动选择，与 workspace-kv-store 同构但按通道而非 workspace 分桶）。
 *
 * 不变量：
 * I1: channelId 唯一（PRIMARY KEY），save 为 upsert
 * I2: 读取永不物化 runtime DB（空文件读作空列表，避免启动时创建空 sqlite）
 * I3: 所有写入返回的 updatedAt 为 number（由调用方或存储生成）
 * I4: 老库缺入站安全列时按 PRAGMA table_info 逐个 ALTER 补齐；allowed_conversations
 *     解不开一律读作空列表（宁可不放行）
 */

import { existsSync } from "node:fs";
import { openRuntimeSqliteDatabase, runtimeDbPath, type RuntimeSqliteDatabase } from "../runtime-db.js";
import type { ServerConfig } from "../types.js";

/** 内置 IM 通道 id（store 本身不做白名单，未来可扩展自定义 webhook） */
export type ImChannelId = "wecom" | "feishu" | "dingtalk" | "slack" | "discord";

export const IM_CHANNEL_IDS: readonly ImChannelId[] = ["wecom", "feishu", "dingtalk", "slack", "discord"];

export interface ChatChannelConfig {
  /** 通道 id（wecom / feishu / dingtalk / slack / discord） */
  channelId: string;
  /** 出站 webhook URL（平台机器人回调地址） */
  webhookUrl: string;
  /** 入站校验 token / secret（可选） */
  token?: string;
  /**
   * 入站验签密钥：Slack signing secret / 飞书 verification token /
   * 钉钉 app secret / 企微 callback token。为空时入站回调一律拒绝。
   */
  inboundSecret?: string;
  /** 允许驱动 agent 的会话/群 ID 白名单；为空表示不放行任何来源 */
  allowedConversations?: string[];
  /** 该通道被允许驱动的已登记工作区 id */
  workspaceId?: string;
  /** 是否启用（连接状态） */
  enabled: boolean;
  /** 最近保存时间戳 */
  updatedAt: number;
}

export interface ChatChannelStore {
  list(): Promise<ChatChannelConfig[]>;
  get(channelId: string): Promise<ChatChannelConfig | undefined>;
  save(config: ChatChannelConfig): Promise<ChatChannelConfig>;
  delete(channelId: string): Promise<boolean>;
}

type ChannelRow = {
  channelId: string;
  webhookUrl: string;
  token: string;
  inboundSecret: string;
  /** JSON 字符串数组；空串表示未配置（= 不放行任何来源） */
  allowedConversations: string;
  workspaceId: string;
  enabled: number;
  updatedAt: number;
};

type ChannelDb = {
  list: () => ChannelRow[];
  get: (channelId: string) => ChannelRow | undefined;
  upsert: (row: ChannelRow) => void;
  delete: (channelId: string) => boolean;
};

const COLUMN_INFO_SQL = "PRAGMA table_info(chat_channel_configs)";

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS chat_channel_configs (
  channel_id TEXT PRIMARY KEY NOT NULL,
  webhook_url TEXT NOT NULL,
  token TEXT NOT NULL DEFAULT '',
  inbound_secret TEXT NOT NULL DEFAULT '',
  allowed_conversations TEXT NOT NULL DEFAULT '',
  workspace_id TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
)
`;

/** 早期版本的表没有入站安全三列；sqlite 无 ADD COLUMN IF NOT EXISTS，按缺失逐个补齐 */
const MIGRATED_COLUMNS: ReadonlyArray<{ name: string; ddl: string }> = [
  { name: "inbound_secret", ddl: "ALTER TABLE chat_channel_configs ADD COLUMN inbound_secret TEXT NOT NULL DEFAULT ''" },
  {
    name: "allowed_conversations",
    ddl: "ALTER TABLE chat_channel_configs ADD COLUMN allowed_conversations TEXT NOT NULL DEFAULT ''",
  },
  { name: "workspace_id", ddl: "ALTER TABLE chat_channel_configs ADD COLUMN workspace_id TEXT NOT NULL DEFAULT ''" },
];

const SELECT_COLUMNS = `channel_id AS channelId, webhook_url AS webhookUrl, token,
  inbound_secret AS inboundSecret, allowed_conversations AS allowedConversations,
  workspace_id AS workspaceId, enabled, updated_at AS updatedAt`;

const UPSERT_SQL = `INSERT INTO chat_channel_configs
  (channel_id, webhook_url, token, inbound_secret, allowed_conversations, workspace_id, enabled, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(channel_id) DO UPDATE SET
    webhook_url = excluded.webhook_url,
    token = excluded.token,
    inbound_secret = excluded.inbound_secret,
    allowed_conversations = excluded.allowed_conversations,
    workspace_id = excluded.workspace_id,
    enabled = excluded.enabled,
    updated_at = excluded.updated_at`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function columnNames(rows: unknown[]): Set<string> {
  const names = new Set<string>();
  for (const row of rows) {
    if (isRecord(row) && typeof row.name === "string") names.add(row.name);
  }
  return names;
}

export function normalizeAllowedConversations(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed) seen.add(trimmed);
  }
  return [...seen];
}

/** 允许列表列的 JSON 解码：坏数据读作空（不放行），绝不放大成放行全部 */
function parseAllowedConversations(value: string): string[] {
  if (!value.trim()) return [];
  try {
    return normalizeAllowedConversations(JSON.parse(value) as unknown);
  } catch {
    return [];
  }
}

const dbByPath = new Map<string, Promise<RuntimeSqliteDatabase>>();
const channelDbByPath = new Map<string, Promise<ChannelDb>>();

async function runtimeDb(path: string): Promise<RuntimeSqliteDatabase> {
  const existing = dbByPath.get(path);
  if (existing) return existing;
  const db = openRuntimeSqliteDatabase(path);
  dbByPath.set(path, db);
  return db;
}

function rowFromUnknown(row: unknown): ChannelRow | undefined {
  if (typeof row !== "object" || row === null) return undefined;
  const record = row as Record<string, unknown>;
  if (typeof record.channelId !== "string") return undefined;
  return {
    channelId: record.channelId,
    webhookUrl: typeof record.webhookUrl === "string" ? record.webhookUrl : "",
    token: typeof record.token === "string" ? record.token : "",
    inboundSecret: typeof record.inboundSecret === "string" ? record.inboundSecret : "",
    allowedConversations: typeof record.allowedConversations === "string" ? record.allowedConversations : "",
    workspaceId: typeof record.workspaceId === "string" ? record.workspaceId : "",
    enabled: record.enabled === 1 || record.enabled === true ? 1 : 0,
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : 0,
  };
}

async function openChannelDb(path: string): Promise<ChannelDb> {
  const runtime = await runtimeDb(path);
  if (runtime.kind === "bun") {
    const sqlite = runtime.sqlite;
    sqlite.run(CREATE_TABLE_SQL);
    const present = columnNames(sqlite.query(COLUMN_INFO_SQL).all() as unknown[]);
    for (const column of MIGRATED_COLUMNS) {
      if (!present.has(column.name)) sqlite.run(column.ddl);
    }
    const selectAll = sqlite.query(`SELECT ${SELECT_COLUMNS} FROM chat_channel_configs ORDER BY channel_id`);
    const selectOne = sqlite.query(`SELECT ${SELECT_COLUMNS} FROM chat_channel_configs WHERE channel_id = ?`);
    const upsert = sqlite.query(UPSERT_SQL);
    const remove = sqlite.query("DELETE FROM chat_channel_configs WHERE channel_id = ?");
    return {
      list: () => (selectAll.all() as unknown[]).flatMap((row) => {
        const parsed = rowFromUnknown(row);
        return parsed ? [parsed] : [];
      }),
      get: (channelId) => rowFromUnknown(selectOne.get(channelId)),
      upsert: (row) => {
        upsert.run(
          row.channelId,
          row.webhookUrl,
          row.token,
          row.inboundSecret,
          row.allowedConversations,
          row.workspaceId,
          row.enabled,
          row.updatedAt,
        );
      },
      delete: (channelId) => {
        const result = remove.run(channelId);
        return result.changes > 0;
      },
    };
  }

  const sqlite = runtime.sqlite;
  sqlite.exec(CREATE_TABLE_SQL);
  const present = columnNames(sqlite.prepare(COLUMN_INFO_SQL).all() as unknown[]);
  for (const column of MIGRATED_COLUMNS) {
    if (!present.has(column.name)) sqlite.exec(column.ddl);
  }
  const selectAll = sqlite.prepare(`SELECT ${SELECT_COLUMNS} FROM chat_channel_configs ORDER BY channel_id`);
  const selectOne = sqlite.prepare(`SELECT ${SELECT_COLUMNS} FROM chat_channel_configs WHERE channel_id = ?`);
  const upsert = sqlite.prepare(UPSERT_SQL);
  const remove = sqlite.prepare("DELETE FROM chat_channel_configs WHERE channel_id = ?");
  return {
    list: () => (selectAll.all() as unknown[]).flatMap((row) => {
      const parsed = rowFromUnknown(row);
      return parsed ? [parsed] : [];
    }),
    get: (channelId) => rowFromUnknown(selectOne.get(channelId)),
    upsert: (row) => {
      upsert.run(
        row.channelId,
        row.webhookUrl,
        row.token,
        row.inboundSecret,
        row.allowedConversations,
        row.workspaceId,
        row.enabled,
        row.updatedAt,
      );
    },
    delete: (channelId) => {
      const result = remove.run(channelId);
      return result.changes > 0;
    },
  };
}

async function channelDb(path: string): Promise<ChannelDb | undefined> {
  const existing = channelDbByPath.get(path);
  if (existing) return existing;
  // I2: 文件不存在且未打开过 → 视为空，不创建 sqlite 文件
  if (!dbByPath.has(path) && !existsSync(path)) return undefined;
  return writableChannelDb(path);
}

async function writableChannelDb(path: string): Promise<ChannelDb> {
  const existing = channelDbByPath.get(path);
  if (existing) return existing;
  const db = openChannelDb(path);
  channelDbByPath.set(path, db);
  return db;
}

export function createChatChannelStore(config: ServerConfig): ChatChannelStore {
  const path = runtimeDbPath(config);

  return {
    async list() {
      const db = await channelDb(path);
      if (!db) return [];
      return db.list().map(rowToConfig);
    },

    async get(channelId) {
      const db = await channelDb(path);
      if (!db) return undefined;
      const row = db.get(channelId);
      return row ? rowToConfig(row) : undefined;
    },

    async save(input) {
      const db = await writableChannelDb(path);
      const allowedConversations = normalizeAllowedConversations(input.allowedConversations);
      const row: ChannelRow = {
        channelId: input.channelId.trim(),
        webhookUrl: input.webhookUrl.trim(),
        token: (input.token ?? "").trim(),
        inboundSecret: (input.inboundSecret ?? "").trim(),
        allowedConversations: JSON.stringify(allowedConversations),
        workspaceId: (input.workspaceId ?? "").trim(),
        enabled: input.enabled ? 1 : 0,
        updatedAt: typeof input.updatedAt === "number" ? input.updatedAt : Date.now(),
      };
      db.upsert(row);
      return rowToConfig(row);
    },

    async delete(channelId) {
      const db = await channelDb(path);
      if (!db) return false;
      return db.delete(channelId);
    },
  };
}

function rowToConfig(row: ChannelRow): ChatChannelConfig {
  const allowedConversations = parseAllowedConversations(row.allowedConversations);
  return {
    channelId: row.channelId,
    webhookUrl: row.webhookUrl,
    ...(row.token ? { token: row.token } : {}),
    ...(row.inboundSecret ? { inboundSecret: row.inboundSecret } : {}),
    ...(allowedConversations.length > 0 ? { allowedConversations } : {}),
    ...(row.workspaceId ? { workspaceId: row.workspaceId } : {}),
    enabled: row.enabled === 1,
    updatedAt: row.updatedAt,
  };
}
