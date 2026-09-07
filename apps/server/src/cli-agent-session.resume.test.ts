/**
 * cli-agent-session × 持久化/续用 集成（假 agent 脚本 + 假 store，全部注入，不 mock.module）。
 *
 * 证明 DSH 式「不同 agent 间的会话获取」核心闭环：
 * 回合1 冷启动 → 捕获并落库原生会话 ID → 回合2 自动带 -S 续用 → 标记 resumed；
 * resume 失败退回冷启动但 resumed=false（不撒谎）；重启水合恢复历史会话。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { AGENT_PRESETS } from "./agent-sidecar/presets.js";
import type { AgentPreset } from "./agent-sidecar/presets.js";
import {
  deleteCliSession,
  getCliSessionRecord,
  hydrateCliSessionsFromPersistence,
  listCliSessions,
  runCliAgentPrompt,
} from "./cli-agent-session.js";
import type { CliStoredMessage } from "./cli-agent-session.js";
import { configureCliSessionPersistence } from "./cli-session-persistence.js";
import type { CliSessionMeta, CliSessionPersistence } from "./cli-session-persistence.js";

const AGENT_ID = "fake-resume-agent";
const WORKSPACE_ID = "ws_fake_resume";
const roots: string[] = [];
let cwd = "";

function makeFakeStore() {
  const native = new Map<string, string>();
  const metas = new Map<string, CliSessionMeta>();
  const messages = new Map<string, Map<string, CliStoredMessage>>();
  let upsertMessageCalls = 0;
  const store: CliSessionPersistence = {
    async getNativeSessionId(workspaceId, sessionId, agentId) {
      return native.get(`${workspaceId}:${sessionId}:${agentId}`) ?? null;
    },
    async setNativeSessionId(workspaceId, sessionId, agentId, nativeSessionId) {
      native.set(`${workspaceId}:${sessionId}:${agentId}`, nativeSessionId);
    },
    async listNativeSessions(workspaceId, sessionId) {
      const prefix = `${workspaceId}:${sessionId}:`;
      return [...native.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({
          agentId: key.slice(prefix.length),
          nativeSessionId: value,
          updatedAt: 0,
        }));
    },
    async upsertSessionMeta(meta) {
      metas.set(`${meta.workspaceId}:${meta.sessionId}`, meta);
    },
    async upsertMessage(workspaceId, sessionId, message) {
      upsertMessageCalls += 1;
      const key = `${workspaceId}:${sessionId}`;
      let bucket = messages.get(key);
      if (!bucket) {
        bucket = new Map();
        messages.set(key, bucket);
      }
      bucket.set(message.info.id, message);
    },
    async listSessionMetas(workspaceId) {
      return [...metas.values()]
        .filter((meta) => !workspaceId || meta.workspaceId === workspaceId)
        .sort((a, b) => a.updatedAt - b.updatedAt);
    },
    async loadMessages(workspaceId, sessionId) {
      return [...(messages.get(`${workspaceId}:${sessionId}`)?.values() ?? [])];
    },
    async deleteSession(workspaceId, sessionId) {
      metas.delete(`${workspaceId}:${sessionId}`);
      messages.delete(`${workspaceId}:${sessionId}`);
      const prefix = `${workspaceId}:${sessionId}:`;
      for (const key of [...native.keys()]) {
        if (key.startsWith(prefix)) native.delete(key);
      }
    },
    close() {},
  };
  return { store, native, metas, messages, upsertCalls: () => upsertMessageCalls };
}

/** 假 kimi：带 -S 输出 reused 会话 ID 与 REUSED 文本（failResume 变体则 resume 直接失败） */
async function makeFakeScript(opts: { failResume?: boolean } = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "openwork-resume-it-"));
  roots.push(root);
  const script = join(root, "fake-kimi.sh");
  const resumeBranch = opts.failResume
    ? '  echo "resume not supported here" >&2; exit 4; fi'
    : '  printf \'{"role":"meta","type":"session.resume_hint","session_id":"sess_reused","content":"hint"}\\n{"role":"assistant","content":"REUSED %s"}\\n\' "$*"; exit 0; fi';
  const lines = [
    "#!/bin/bash",
    'if [[ "$*" == *"--version"* ]]; then echo "fake 0.0.1"; exit 0; fi',
    'HAS_RESUME=0',
    'for a in "$@"; do if [[ "$a" == "-S" ]]; then HAS_RESUME=1; fi; done',
    'if [[ $HAS_RESUME -eq 1 ]]; then',
    resumeBranch,
    'printf \'{"role":"meta","type":"session.resume_hint","session_id":"sess_fresh","content":"hint"}\\n{"role":"assistant","content":"FRESH %s"}\\n\' "$*"',
    "exit 0",
  ];
  await writeFile(script, lines.join("\n"), "utf8");
  await chmod(script, 0o755);
  return script;
}

function fakePreset(binaryPath: string): AgentPreset {
  return {
    agentId: AGENT_ID,
    label: "Fake Resume Agent",
    protocol: "pty",
    binary: AGENT_ID,
    binaryPath,
    executionMode: "headless-oneshot",
    preferProtocolOrder: ["headless-oneshot"],
    capabilities: { streaming: true },
    cliProfile: {
      headless: true,
      headlessArgs: ["--output-format", "stream-json", "-p"],
      outputFormats: ["stream-json"],
      resume: { args: ["--output-format", "stream-json", "-S", "{sessionId}", "-p"] },
    },
  };
}

const fake = makeFakeStore();

beforeAll(async () => {
  cwd = dirname(await makeFakeScript());
  configureCliSessionPersistence(fake.store);
});

afterAll(async () => {
  configureCliSessionPersistence(null);
  delete AGENT_PRESETS[AGENT_ID];
  deleteCliSession(WORKSPACE_ID, "ses_it_turns");
  deleteCliSession(WORKSPACE_ID, "ses_it_failresume");
  while (roots.length) {
    const root = roots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

function lastAssistant(sessionId: string, agentId = AGENT_ID): CliStoredMessage | undefined {
  const record = getCliSessionRecord(WORKSPACE_ID, sessionId);
  const messages = record?.messages.filter((m) => m.info.role === "assistant" && m.info.agent === agentId) ?? [];
  return messages[messages.length - 1];
}

describe("cli-agent-session 会话续用 + 落库（假 agent）", () => {
  test("回合1 冷启动捕获原生 ID；回合2 自动 -S 续用并标记 resumed", async () => {
    AGENT_PRESETS[AGENT_ID] = fakePreset(await makeFakeScript());

    const turn1 = await runCliAgentPrompt({
      workspaceId: WORKSPACE_ID,
      sessionId: "ses_it_turns",
      agentId: AGENT_ID,
      prompt: "第一问",
      cwd,
      timeoutMs: 20_000,
    });
    expect(turn1.ok).toBe(true);
    const a1 = lastAssistant("ses_it_turns");
    expect(a1?.parts.some((part) => part.type === "text" && (part.text ?? "").startsWith("FRESH"))).toBe(true);
    expect(a1?.info.resumed).toBe(false);
    expect(a1?.info.nativeSessionId).toBe("sess_fresh");
    expect(fake.native.get(`${WORKSPACE_ID}:ses_it_turns:${AGENT_ID}`)).toBe("sess_fresh");

    const turn2 = await runCliAgentPrompt({
      workspaceId: WORKSPACE_ID,
      sessionId: "ses_it_turns",
      agentId: AGENT_ID,
      prompt: "第二问",
      cwd,
      timeoutMs: 20_000,
    });
    expect(turn2.ok).toBe(true);
    const a2 = lastAssistant("ses_it_turns");
    // REUSED argv= 里必须能看到 -S sess_fresh —— 证明真的带着上一次的 ID 去续用
    const text = a2?.parts.filter((part) => part.type === "text").map((part) => part.text ?? "").join("");
    expect(text).toContain("REUSED");
    expect(text).toContain("-S sess_fresh");
    expect(a2?.info.resumed).toBe(true);
    expect(fake.native.get(`${WORKSPACE_ID}:ses_it_turns:${AGENT_ID}`)).toBe("sess_reused");

    // 写穿：user/assistant 都在持久层（按消息 id 幂等）
    const persisted = fake.messages.get(`${WORKSPACE_ID}:ses_it_turns`);
    expect(persisted?.size).toBe(4);
    expect(fake.metas.has(`${WORKSPACE_ID}:ses_it_turns`)).toBe(true);
  });

  test("resume 失败退回冷启动成功，且 resumed=false（时间线不撒谎）", async () => {
    const failScript = await makeFakeScript({ failResume: true });
    AGENT_PRESETS[AGENT_ID] = fakePreset(failScript);

    const turn1 = await runCliAgentPrompt({
      workspaceId: WORKSPACE_ID,
      sessionId: "ses_it_failresume",
      agentId: AGENT_ID,
      prompt: "冷启动",
      cwd,
      timeoutMs: 20_000,
    });
    expect(turn1.ok).toBe(true);
    expect(fake.native.get(`${WORKSPACE_ID}:ses_it_failresume:${AGENT_ID}`)).toBe("sess_fresh");

    const turn2 = await runCliAgentPrompt({
      workspaceId: WORKSPACE_ID,
      sessionId: "ses_it_failresume",
      agentId: AGENT_ID,
      prompt: "尝试续用但会失败",
      cwd,
      timeoutMs: 20_000,
    });
    expect(turn2.ok).toBe(true);
    const a2 = lastAssistant("ses_it_failresume");
    const text = a2?.parts.filter((part) => part.type === "text").map((part) => part.text ?? "").join("");
    expect(text).toContain("FRESH");
    expect(a2?.info.resumed).toBe(false);
  });

  test("水合：内存清空后从持久层恢复会话（重启存活）", async () => {
    // 用独立 workspace 避免与其他用例的内存记录相互干扰
    const hydrated = makeFakeStore();
    await hydrated.store.upsertSessionMeta({
      workspaceId: "ws_hydrate",
      sessionId: "ses_hydrate",
      agentId: AGENT_ID,
      title: "重启前会话",
      createdAt: 5,
      updatedAt: 6,
    });
    await hydrated.store.upsertMessage("ws_hydrate", "ses_hydrate", {
      info: {
        id: "m_h1",
        sessionID: "ses_hydrate",
        role: "assistant",
        parentID: null,
        agent: AGENT_ID,
        time: { created: 5, completed: 6 },
        nativeSessionId: "sess_h",
        resumed: true,
      },
      parts: [{ id: "p1", messageID: "m_h1", sessionID: "ses_hydrate", type: "text", text: "重启前回答" }],
    });
    configureCliSessionPersistence(hydrated.store);

    const count = await hydrateCliSessionsFromPersistence("ws_hydrate");
    expect(count).toBe(1);
    const record = getCliSessionRecord("ws_hydrate", "ses_hydrate");
    expect(record?.title).toBe("重启前会话");
    expect(record?.messages.map((m) => m.info.id)).toEqual(["m_h1"]);
    expect(record?.messages[0]?.info.resumed).toBe(true);
    expect(listCliSessions("ws_hydrate").map((r) => r.sessionId)).toContain("ses_hydrate");

    configureCliSessionPersistence(fake.store);
    deleteCliSession("ws_hydrate", "ses_hydrate");
  });
});
