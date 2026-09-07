/**
 * CLI 会话持久化（sqlite）：原生会话注册表 + 消息日志的落盘/重开读取/删除语义。
 * 对应 DSH「model-visible means logged」的跨重启读回。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SqliteCliSessionPersistence } from "./cli-session-persistence.js";
import type { CliStoredMessage } from "./cli-agent-session.js";

let root = "";
let dbPath = "";

function message(id: string, agent: string, role: string, text: string, extra: Partial<CliStoredMessage["info"]> = {}): CliStoredMessage {
  return {
    info: {
      id,
      sessionID: "ses_p",
      role,
      parentID: null,
      agent,
      time: { created: 1000, completed: 2000 },
      ...extra,
    },
    parts: [{ id: `part_${id}`, messageID: id, sessionID: "ses_p", type: "text", text }],
  };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "openwork-cli-sessions-"));
  dbPath = join(root, "agent-sessions.sqlite");
});

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

describe("cli-session-persistence 原生会话注册表", () => {
  test("写入/读取/覆盖为最近一次 ID", async () => {
    const store = await SqliteCliSessionPersistence.open(dbPath);
    try {
      await store.setNativeSessionId("ws1", "ses_p", "kimi", "sess_fresh");
      expect(await store.getNativeSessionId("ws1", "ses_p", "kimi")).toBe("sess_fresh");
      await store.setNativeSessionId("ws1", "ses_p", "kimi", "sess_reused");
      expect(await store.getNativeSessionId("ws1", "ses_p", "kimi")).toBe("sess_reused");
      expect(await store.getNativeSessionId("ws1", "ses_p", "codex")).toBeNull();
    } finally {
      store.close();
    }
  });

  test("按 (workspace, session, agent) 隔离", async () => {
    const store = await SqliteCliSessionPersistence.open(dbPath);
    try {
      await store.setNativeSessionId("ws1", "ses_iso", "kimi", "k-1");
      await store.setNativeSessionId("ws2", "ses_iso", "kimi", "k-2");
      await store.setNativeSessionId("ws1", "ses_other", "kimi", "k-3");
      expect(await store.getNativeSessionId("ws1", "ses_iso", "kimi")).toBe("k-1");
      expect(await store.getNativeSessionId("ws2", "ses_iso", "kimi")).toBe("k-2");
      const entries = await store.listNativeSessions("ws1", "ses_iso");
      expect(entries.map((entry) => entry.nativeSessionId)).toEqual(["k-1"]);
    } finally {
      store.close();
    }
  });
});

describe("cli-session-persistence 消息日志", () => {
  test("消息按插入序读回；同一消息 upsert 只更新不重复", async () => {
    const store = await SqliteCliSessionPersistence.open(dbPath);
    try {
      await store.upsertSessionMeta({
        workspaceId: "ws1",
        sessionId: "ses_msg",
        agentId: "kimi",
        title: "消息测试",
        createdAt: 1,
        updatedAt: 2,
      });
      await store.upsertMessage("ws1", "ses_msg", message("m1", "kimi", "user", "第一问"));
      const streaming = message("m2", "kimi", "assistant", "半", );
      await store.upsertMessage("ws1", "ses_msg", streaming);
      streaming.parts[0]!.text = "完整回答";
      await store.upsertMessage("ws1", "ses_msg", streaming);
      await store.upsertMessage("ws1", "ses_msg", message("m3", "kimi", "user", "第二问"));

      const loaded = await store.loadMessages("ws1", "ses_msg");
      expect(loaded.map((m) => m.info.id)).toEqual(["m1", "m2", "m3"]);
      expect(loaded[1]?.parts[0]?.text).toBe("完整回答");
    } finally {
      store.close();
    }
  });

  test("关闭后重开：消息与注册表都还在（重启存活）", async () => {
    const first = await SqliteCliSessionPersistence.open(dbPath);
    try {
      await first.upsertSessionMeta({
        workspaceId: "ws1",
        sessionId: "ses_reopen",
        agentId: "codex",
        title: "重开测试",
        createdAt: 10,
        updatedAt: 11,
      });
      await first.upsertMessage("ws1", "ses_reopen", message("r1", "codex", "user", "hi"));
      await first.setNativeSessionId("ws1", "ses_reopen", "codex", "thread-9");
    } finally {
      first.close();
    }
    const second = await SqliteCliSessionPersistence.open(dbPath);
    try {
      const metas = await second.listSessionMetas("ws1");
      expect(metas.some((meta) => meta.sessionId === "ses_reopen")).toBe(true);
      expect(await second.getNativeSessionId("ws1", "ses_reopen", "codex")).toBe("thread-9");
      const messages = await second.loadMessages("ws1", "ses_reopen");
      expect(messages.map((m) => m.info.id)).toEqual(["r1"]);
    } finally {
      second.close();
    }
  });

  test("deleteSession 清掉消息、元数据与注册表", async () => {
    const store = await SqliteCliSessionPersistence.open(dbPath);
    try {
      await store.upsertSessionMeta({
        workspaceId: "ws1",
        sessionId: "ses_del",
        agentId: "kimi",
        title: "删除测试",
        createdAt: 1,
        updatedAt: 1,
      });
      await store.upsertMessage("ws1", "ses_del", message("d1", "kimi", "user", "x"));
      await store.setNativeSessionId("ws1", "ses_del", "kimi", "s-d");
      await store.deleteSession("ws1", "ses_del");
      expect(await store.loadMessages("ws1", "ses_del")).toEqual([]);
      expect(await store.getNativeSessionId("ws1", "ses_del", "kimi")).toBeNull();
      const metas = await store.listSessionMetas("ws1");
      expect(metas.some((meta) => meta.sessionId === "ses_del")).toBe(false);
    } finally {
      store.close();
    }
  });
});
