/**
 * 轨迹路由（跨 agent 会话获取的读侧）：?agent= 线程过滤 + nativeSessions 上报。
 * 假 agent 脚本 + 假持久层，全部注入（见 bun-server-tests-no-mock-module 的约束）。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AGENT_PRESETS } from "../agent-sidecar/presets.js";
import type { AgentPreset } from "../agent-sidecar/presets.js";
import { deleteCliSession, runCliAgentPrompt } from "../cli-agent-session.js";
import { configureCliSessionPersistence } from "../cli-session-persistence.js";
import type { CliSessionMeta, CliSessionPersistence } from "../cli-session-persistence.js";
import type { CliStoredMessage } from "../cli-agent-session.js";
import { ApiError } from "../errors.js";
import type { Actor, ServerConfig, WorkspaceInfo } from "../types.js";
import { matchRoute, type Route } from "./registry.js";
import { registerTrajectoryRoutes } from "./trajectories.js";

const AGENT_ID = "fake-traj-agent";
const WS_ID = "ws_traj";
const SESSION_ID = "ses_traj";

let root = "";
let cwd = "";

function fakePreset(binaryPath: string): AgentPreset {
  return {
    agentId: AGENT_ID,
    label: "Fake Traj Agent",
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

function makeMemoryStore() {
  const native = new Map<string, string>();
  const metas = new Map<string, CliSessionMeta>();
  const messages = new Map<string, Map<string, CliStoredMessage>>();
  const store: CliSessionPersistence = {
    async getNativeSessionId(ws, sid, agent) {
      return native.get(`${ws}:${sid}:${agent}`) ?? null;
    },
    async setNativeSessionId(ws, sid, agent, id) {
      native.set(`${ws}:${sid}:${agent}`, id);
    },
    async listNativeSessions(ws, sid) {
      const prefix = `${ws}:${sid}:`;
      return [...native.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ agentId: key.slice(prefix.length), nativeSessionId: value, updatedAt: 0 }));
    },
    async upsertSessionMeta(meta) {
      metas.set(`${meta.workspaceId}:${meta.sessionId}`, meta);
    },
    async upsertMessage(ws, sid, message) {
      const key = `${ws}:${sid}`;
      let bucket = messages.get(key);
      if (!bucket) {
        bucket = new Map();
        messages.set(key, bucket);
      }
      bucket.set(message.info.id, message);
    },
    async listSessionMetas(ws) {
      return [...metas.values()].filter((meta) => !ws || meta.workspaceId === ws);
    },
    async loadMessages(ws, sid) {
      return [...(messages.get(`${ws}:${sid}`)?.values() ?? [])];
    },
    async deleteSession(ws, sid) {
      metas.delete(`${ws}:${sid}`);
      messages.delete(`${ws}:${sid}`);
      const prefix = `${ws}:${sid}:`;
      for (const key of [...native.keys()]) {
        if (key.startsWith(prefix)) native.delete(key);
      }
    },
    close() {},
  };
  return { store, native };
}

const mem = makeMemoryStore();

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "openwork-traj-routes-"));
  const script = join(root, "fake-traj.sh");
  await writeFile(
    script,
    [
      "#!/bin/bash",
      'if [[ "$*" == *"--version"* ]]; then echo "fake 0.0.1"; exit 0; fi',
      'printf \'{"role":"meta","type":"session.resume_hint","session_id":"sess_traj_1","content":"hint"}\\n{"role":"assistant","content":"轨迹回答"}\\n\'',
      "exit 0",
    ].join("\n"),
    "utf8",
  );
  await chmod(script, 0o755);
  cwd = root;
  AGENT_PRESETS[AGENT_ID] = fakePreset(script);
  configureCliSessionPersistence(mem.store);

  const result = await runCliAgentPrompt({
    workspaceId: WS_ID,
    sessionId: SESSION_ID,
    agentId: AGENT_ID,
    prompt: "第一问",
    cwd,
    timeoutMs: 20_000,
  });
  expect(result.ok).toBe(true);
});

afterAll(async () => {
  configureCliSessionPersistence(null);
  delete AGENT_PRESETS[AGENT_ID];
  deleteCliSession(WS_ID, SESSION_ID);
  if (root) await rm(root, { recursive: true, force: true });
});

function makeConfig(): ServerConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    token: "owt_test",
    hostToken: "owt_host",
    approval: { mode: "auto", timeoutMs: 0 },
    corsOrigins: ["*"],
    workspaces: [{ id: WS_ID, name: "T", path: cwd, preset: "starter", workspaceType: "local" }],
    authorizedRoots: [root],
    readOnly: false,
    startedAt: Date.now(),
    tokenSource: "cli",
    hostTokenSource: "cli",
    logFormat: "pretty",
    logRequests: false,
    configPath: join(root, "server.json"),
  };
}

function buildHarness() {
  const config = makeConfig();
  const routes: Route[] = [];
  registerTrajectoryRoutes({
    routes,
    config,
    jsonResponse: (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
    readJsonBody: async (request) => (await request.json()) as Record<string, unknown>,
    resolveWorkspace: async () =>
      ({ id: WS_ID, name: "T", path: cwd, preset: "starter", workspaceType: "local" }) as WorkspaceInfo,
  });
  return { routes, config };
}

async function get(harness: ReturnType<typeof buildHarness>, path: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = new URL(`http://127.0.0.1${path}`);
  const matched = matchRoute(harness.routes, "GET", url.pathname);
  if (!matched) throw new Error(`no route for ${path}`);
  const actor: Actor = { type: "remote", tokenHash: "h", scope: "collaborator" };
  let response: Response;
  try {
    response = await matched.handler({
      request: new Request(url),
      url,
      params: matched.params,
      config: harness.config,
      approvals: {} as never,
      reloadEvents: {} as never,
      tokens: {} as never,
      actor,
    });
  } catch (error) {
    if (error instanceof ApiError) return { status: error.status, body: { code: error.code } };
    throw error;
  }
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

describe("trajectories 路由（?agent 过滤 + nativeSessions）", () => {
  test("列表能看到会话", async () => {
    const harness = buildHarness();
    const res = await get(harness, `/workspace/${WS_ID}/trajectories`);
    expect(res.status).toBe(200);
    const ids = (res.body.items as Array<{ sessionId: string }>).map((item) => item.sessionId);
    expect(ids).toContain(SESSION_ID);
  });

  test("?agent= 只返回该 agent 的线程，并附可续用的原生会话 ID", async () => {
    const harness = buildHarness();
    const res = await get(harness, `/workspace/${WS_ID}/trajectories/${SESSION_ID}?agent=${AGENT_ID}`);
    expect(res.status).toBe(200);
    const trajectory = res.body.trajectory as { steps: Array<{ agent: string }> };
    expect(trajectory.steps.length).toBeGreaterThan(0);
    expect(trajectory.steps.every((step) => step.agent === AGENT_ID)).toBe(true);
    const snapshot = res.body.snapshot as { messages: Array<{ info: { agent: string } }> };
    expect(snapshot.messages.every((m) => m.info.agent === AGENT_ID)).toBe(true);
    const native = res.body.nativeSessions as Record<string, { nativeSessionId: string; resumable: boolean }>;
    expect(native[AGENT_ID]?.nativeSessionId).toBe("sess_traj_1");
    expect(native[AGENT_ID]?.resumable).toBe(true);
  });

  test("未知 agent 过滤返回空线程但仍 200", async () => {
    const harness = buildHarness();
    const res = await get(harness, `/workspace/${WS_ID}/trajectories/${SESSION_ID}?agent=nobody`);
    expect(res.status).toBe(200);
    const trajectory = res.body.trajectory as { steps: unknown[] };
    expect(trajectory.steps).toEqual([]);
  });

  test("未知会话 404", async () => {
    const harness = buildHarness();
    const res = await get(harness, `/workspace/${WS_ID}/trajectories/ses_nope`);
    expect(res.status).toBe(404);
  });
});
