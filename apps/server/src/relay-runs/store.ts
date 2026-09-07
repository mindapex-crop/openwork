/**
 * Relay Run 持久化（runtime sqlite，整条记录 JSON 落 value_json）。
 *
 * 连接与建表方式照 relay-sync/store.ts 与 routes/team-store.ts：
 * 同一 runtime db 复用，重启后 run 仍可读——接力跑一次很贵，不能因为进程重启就丢失记录。
 */

import type { RuntimeSqliteDatabase } from "../runtime-db.js";
import type { RelayRun } from "./types.js";

const CREATE_TABLE_SQL =
  "CREATE TABLE IF NOT EXISTS relay_runs (" +
  "id TEXT PRIMARY KEY NOT NULL, " +
  "workspace_id TEXT NOT NULL, " +
  "session_id TEXT NOT NULL, " +
  "status TEXT NOT NULL, " +
  "updated_at INTEGER NOT NULL, " +
  "value_json TEXT NOT NULL)";

const CREATE_INDEX_SQL =
  "CREATE INDEX IF NOT EXISTS idx_relay_runs_session " +
  "ON relay_runs(workspace_id, session_id, updated_at)";

interface RelayRunRow {
  value_json: string;
}

export interface RelayRunStore {
  save(run: RelayRun): void;
  get(id: string): RelayRun | null;
  listBySession(workspaceId: string, sessionId: string, limit?: number): RelayRun[];
  /**
   * 该会话是否已被一串接力占用：正在跑，或停在人工闸上等决策。
   * 停下的那串仍然占着执行链（人一走就 approve/revise/cancel），放它过去会让两串接力
   * 往同一个会话里交错写消息，时间线就分不清谁交接给谁了。
   */
  findOccupying(workspaceId: string, sessionId: string): RelayRun | null;
}

export class SqliteRelayRunStore implements RelayRunStore {
  private readonly runtime: RuntimeSqliteDatabase;

  constructor(runtime: RuntimeSqliteDatabase) {
    this.runtime = runtime;
    if (runtime.kind === "bun") {
      runtime.sqlite.run(CREATE_TABLE_SQL);
      runtime.sqlite.run(CREATE_INDEX_SQL);
    } else {
      runtime.sqlite.exec(CREATE_TABLE_SQL);
      runtime.sqlite.exec(CREATE_INDEX_SQL);
    }
  }

  save(run: RelayRun): void {
    this.runtime.sqlite.prepare(
      "INSERT INTO relay_runs (id, workspace_id, session_id, status, updated_at, value_json) " +
        "VALUES (?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id, " +
        "session_id = excluded.session_id, status = excluded.status, " +
        "updated_at = excluded.updated_at, value_json = excluded.value_json",
    ).run(run.id, run.workspaceId, run.sessionId, run.status, run.updatedAt, JSON.stringify(run));
  }

  get(id: string): RelayRun | null {
    const row = this.runtime.sqlite
      .prepare("SELECT value_json FROM relay_runs WHERE id = ?")
      .get(id) as RelayRunRow | undefined;
    return row ? (JSON.parse(row.value_json) as RelayRun) : null;
  }

  listBySession(workspaceId: string, sessionId: string, limit = 20): RelayRun[] {
    const rows = this.runtime.sqlite
      .prepare(
        "SELECT value_json FROM relay_runs WHERE workspace_id = ? AND session_id = ? " +
          "ORDER BY updated_at DESC LIMIT ?",
      )
      .all(workspaceId, sessionId, limit) as RelayRunRow[];
    return rows.map((row) => JSON.parse(row.value_json) as RelayRun);
  }

  findOccupying(workspaceId: string, sessionId: string): RelayRun | null {
    const row = this.runtime.sqlite
      .prepare(
        "SELECT value_json FROM relay_runs WHERE workspace_id = ? AND session_id = ? " +
          "AND status IN ('running', 'awaiting_review') " +
          "ORDER BY updated_at DESC LIMIT 1",
      )
      .get(workspaceId, sessionId) as RelayRunRow | undefined;
    return row ? (JSON.parse(row.value_json) as RelayRun) : null;
  }
}
