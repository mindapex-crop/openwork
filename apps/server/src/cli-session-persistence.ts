/**
 * CLI 会话持久化（DSH「model-visible means logged」的 OpenWork 对应物）
 *
 * 两张表，一个文件（默认 ~/.config/openwork/agent-sessions.sqlite）：
 * - cli_native_sessions：每个 (workspace, 会话, agent) → 该 agent 的**原生**会话 ID
 *   （codex thread_id / claude & kimi session_id / ACP sessionId）。执行流捕获后写入，
 *   下一回合/下一棒据此以 preset 声明的 resume 模板续用它自己的会话——这是
 *   「不同 agent 间的会话获取」的地基：谁的会话、什么 ID、如何继续。
 * - cli_session_messages / cli_sessions：cli-agent-session 内存记录的落盘副本，
 *   server 重启后轨迹与会话仍可读（恢复源；运行中的内存 map 仍是实时真源）。
 *
 * 一致性边界（刻意不装的样子）：assistant 流式 parts 以 2s 节流 upsert，进程崩溃
 * 最多丢最后 ≤2s 的增量；已 finalize 的消息不会丢。
 */

import { dirname, join, resolve } from "node:path";
import { openworkConfigDir } from "@openwork/paths";
import { openRuntimeSqliteDatabase, type RuntimeSqliteDatabase } from "./runtime-db.js";
import type { ServerConfig } from "./types.js";
import type { CliStoredMessage } from "./cli-agent-session.js";

export interface CliSessionMeta {
  workspaceId: string;
  sessionId: string;
  agentId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface NativeSessionEntry {
  agentId: string;
  nativeSessionId: string;
  updatedAt: number;
}

export interface CliSessionPersistence {
  getNativeSessionId(workspaceId: string, sessionId: string, agentId: string): Promise<string | null>;
  setNativeSessionId(
    workspaceId: string,
    sessionId: string,
    agentId: string,
    nativeSessionId: string,
  ): Promise<void>;
  listNativeSessions(workspaceId: string, sessionId: string): Promise<NativeSessionEntry[]>;
  upsertSessionMeta(meta: CliSessionMeta): Promise<void>;
  upsertMessage(workspaceId: string, sessionId: string, message: CliStoredMessage): Promise<void>;
  /** 已落盘会话的元数据（按 updatedAt 升序，便于水合覆盖；缺省全部 workspace） */
  listSessionMetas(workspaceId?: string): Promise<CliSessionMeta[]>;
  loadMessages(workspaceId: string, sessionId: string): Promise<CliStoredMessage[]>;
  /** 会话被删除时同步清库，避免重启后又"复活" */
  deleteSession(workspaceId: string, sessionId: string): Promise<void>;
  close(): void;
}

// ============================================================
// 进程内注入点（测试注入假 store；server 启动时接 sqlite）
// ============================================================

let activePersistence: CliSessionPersistence | null = null;

export function configureCliSessionPersistence(store: CliSessionPersistence | null): void {
  activePersistence = store;
}

export function getCliSessionPersistence(): CliSessionPersistence | null {
  return activePersistence;
}

/**
 * 会话库路径：OPENWORK_AGENT_SESSIONS_DB 覆盖，否则与 runtime.sqlite 同目录
 * （configPath 所在目录）。刻意不默认写共享的 ~/.config/openwork：测试里 boot 的
 * server 用临时 configPath，落库必须跟着走，不能污染真实用户目录。
 */
export function cliSessionsDbPath(config: ServerConfig): string {
  const override = process.env.OPENWORK_AGENT_SESSIONS_DB?.trim();
  if (override) return resolve(override);
  const configPath = config.configPath?.trim();
  if (configPath) return join(dirname(configPath), "agent-sessions.sqlite");
  return join(openworkConfigDir(), "agent-sessions.sqlite");
}

// ============================================================
// sqlite 实现
// ============================================================

const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS cli_native_sessions (
     workspace_id TEXT NOT NULL,
     session_id TEXT NOT NULL,
     agent_id TEXT NOT NULL,
     native_session_id TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (workspace_id, session_id, agent_id)
   )`,
  `CREATE TABLE IF NOT EXISTS cli_sessions (
     workspace_id TEXT NOT NULL,
     session_id TEXT NOT NULL,
     agent_id TEXT NOT NULL,
     title TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (workspace_id, session_id)
   )`,
  `CREATE TABLE IF NOT EXISTS cli_session_messages (
     workspace_id TEXT NOT NULL,
     session_id TEXT NOT NULL,
     message_id TEXT NOT NULL,
     agent TEXT NOT NULL,
     role TEXT NOT NULL,
     seq INTEGER NOT NULL,
     message_json TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (workspace_id, session_id, message_id)
   )`,
  `CREATE INDEX IF NOT EXISTS cli_session_messages_session
     ON cli_session_messages (workspace_id, session_id, seq)`,
];

export class SqliteCliSessionPersistence implements CliSessionPersistence {
  private constructor(private readonly runtime: RuntimeSqliteDatabase) {
    for (const sql of SCHEMA_SQL) {
      if (this.runtime.kind === "bun") this.runtime.sqlite.run(sql);
      else this.runtime.sqlite.exec(sql);
    }
  }

  static async open(path: string): Promise<SqliteCliSessionPersistence> {
    const runtime = await openRuntimeSqliteDatabase(path);
    return new SqliteCliSessionPersistence(runtime);
  }

  async getNativeSessionId(
    workspaceId: string,
    sessionId: string,
    agentId: string,
  ): Promise<string | null> {
    const row = this.runtime.sqlite
      .prepare(
        `SELECT native_session_id AS nativeSessionId FROM cli_native_sessions
         WHERE workspace_id = ? AND session_id = ? AND agent_id = ?`,
      )
      .get(workspaceId, sessionId, agentId) as { nativeSessionId: string } | undefined;
    return row?.nativeSessionId ?? null;
  }

  async setNativeSessionId(
    workspaceId: string,
    sessionId: string,
    agentId: string,
    nativeSessionId: string,
  ): Promise<void> {
    this.runtime.sqlite
      .prepare(
        `INSERT INTO cli_native_sessions (workspace_id, session_id, agent_id, native_session_id, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, session_id, agent_id)
         DO UPDATE SET native_session_id = excluded.native_session_id, updated_at = excluded.updated_at`,
      )
      .run(workspaceId, sessionId, agentId, nativeSessionId, Date.now());
  }

  async listNativeSessions(workspaceId: string, sessionId: string): Promise<NativeSessionEntry[]> {
    const rows = this.runtime.sqlite
      .prepare(
        `SELECT agent_id AS agentId, native_session_id AS nativeSessionId, updated_at AS updatedAt
         FROM cli_native_sessions WHERE workspace_id = ? AND session_id = ? ORDER BY agent_id`,
      )
      .all(workspaceId, sessionId) as NativeSessionEntry[];
    return rows;
  }

  async upsertSessionMeta(meta: CliSessionMeta): Promise<void> {
    this.runtime.sqlite
      .prepare(
        `INSERT INTO cli_sessions (workspace_id, session_id, agent_id, title, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, session_id)
         DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at`,
      )
      .run(meta.workspaceId, meta.sessionId, meta.agentId, meta.title, meta.createdAt, meta.updatedAt);
  }

  async upsertMessage(
    workspaceId: string,
    sessionId: string,
    message: CliStoredMessage,
  ): Promise<void> {
    const now = Date.now();
    const existing = this.runtime.sqlite
      .prepare(
        `SELECT seq FROM cli_session_messages
         WHERE workspace_id = ? AND session_id = ? AND message_id = ?`,
      )
      .get(workspaceId, sessionId, message.info.id) as { seq: number } | undefined;
    if (existing) {
      this.runtime.sqlite
        .prepare(
          `UPDATE cli_session_messages
           SET message_json = ?, updated_at = ?
           WHERE workspace_id = ? AND session_id = ? AND message_id = ?`,
        )
        .run(JSON.stringify(message), now, workspaceId, sessionId, message.info.id);
      return;
    }
    const next = this.runtime.sqlite
      .prepare(
        `SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM cli_session_messages
         WHERE workspace_id = ? AND session_id = ?`,
      )
      .get(workspaceId, sessionId) as { seq: number };
    this.runtime.sqlite
      .prepare(
        `INSERT INTO cli_session_messages
           (workspace_id, session_id, message_id, agent, role, seq, message_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        workspaceId,
        sessionId,
        message.info.id,
        message.info.agent,
        message.info.role,
        next.seq,
        JSON.stringify(message),
        message.info.time.created,
        now,
      );
  }

  async listSessionMetas(workspaceId?: string): Promise<CliSessionMeta[]> {
    const base = `SELECT workspace_id AS workspaceId, session_id AS sessionId, agent_id AS agentId,
                    title, created_at AS createdAt, updated_at AS updatedAt
             FROM cli_sessions`;
    return (workspaceId
      ? this.runtime.sqlite.prepare(`${base} WHERE workspace_id = ? ORDER BY updated_at ASC`).all(workspaceId)
      : this.runtime.sqlite.prepare(`${base} ORDER BY updated_at ASC`).all()) as CliSessionMeta[];
  }

  async deleteSession(workspaceId: string, sessionId: string): Promise<void> {
    this.runtime.sqlite
      .prepare(`DELETE FROM cli_native_sessions WHERE workspace_id = ? AND session_id = ?`)
      .run(workspaceId, sessionId);
    this.runtime.sqlite
      .prepare(`DELETE FROM cli_sessions WHERE workspace_id = ? AND session_id = ?`)
      .run(workspaceId, sessionId);
    this.runtime.sqlite
      .prepare(`DELETE FROM cli_session_messages WHERE workspace_id = ? AND session_id = ?`)
      .run(workspaceId, sessionId);
  }

  async loadMessages(workspaceId: string, sessionId: string): Promise<CliStoredMessage[]> {
    const rows = this.runtime.sqlite
      .prepare(
        `SELECT message_json AS messageJson FROM cli_session_messages
         WHERE workspace_id = ? AND session_id = ? ORDER BY seq ASC`,
      )
      .all(workspaceId, sessionId) as Array<{ messageJson: string }>;
    const messages: CliStoredMessage[] = [];
    for (const row of rows) {
      try {
        messages.push(JSON.parse(row.messageJson) as CliStoredMessage);
      } catch {
        // 单行损坏不拖垮整段会话恢复；轨迹展示自然缺这条
      }
    }
    return messages;
  }

  close(): void {
    this.runtime.close();
  }
}
