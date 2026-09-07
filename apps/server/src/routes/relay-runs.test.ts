import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RelayStagePort } from "../relay-runs/runner.js";
import { SqliteRelayRunStore } from "../relay-runs/store.js";
import type { RelayRun, RelayRunGate } from "../relay-runs/types.js";
import {
  RELAY_REVIEW_DEFAULT_MAX_ROUNDS,
  RELAY_REVIEW_MAX_ROUNDS_CAP,
} from "../relay-runs/types.js";
import type { CliAutomationMode } from "../agent-sidecar/cli-adapter/generic-cli.js";
import type { RuntimeAgentCapability } from "../runtime-registry.js";
import { openRuntimeSqliteDatabase } from "../runtime-db.js";
import { ApiError } from "../errors.js";
import type { Actor, ServerConfig, WorkspaceInfo } from "../types.js";
import { matchRoute, type Route } from "./registry.js";
import {
  normalizeRelayStages,
  registerRelayRunsRoutes,
  relayStageRuntimeBlocker,
  RELAY_MAX_STAGES,
  type RelayStageProbe,
} from "./relay-runs.js";

const ROOTS: string[] = [];

afterEach(async () => {
  while (ROOTS.length) {
    const root = ROOTS.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

const WORKSPACE_ID = "ws_relay_runs";
const WORKSPACE_PATH = "/tmp/openwork-relay-workspace";

/** 闸门只读 available / detected.mode，其余字段给最小必填值 */
function capability(
  agentId: string,
  detail: { available: boolean; mode?: CliAutomationMode },
): RuntimeAgentCapability {
  return {
    agentId,
    label: agentId,
    available: detail.available,
    protocol: "pty",
    engine: "cli",
    declaredHeadless: true,
    relay: true,
    ...(detail.mode ? { detected: { mode: detail.mode } } : {}),
  };
}

function makeConfig(root: string): ServerConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    token: "owt_test_token",
    hostToken: "owt_host_token",
    approval: { mode: "auto", timeoutMs: 0 },
    corsOrigins: ["*"],
    workspaces: [
      { id: WORKSPACE_ID, name: "Workspace", path: WORKSPACE_PATH, preset: "starter", workspaceType: "local" },
    ],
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

/** 端口只记账，不 spawn 真实 CLI；abortStage 记录取消是否传导到执行层；followup 记录追问交接 */
function makePortSpy() {
  const aborted: Array<{ workspaceId: string; sessionId: string }> = [];
  const calls: string[] = [];
  const followups: Array<{ workspaceId: string; sessionId: string; agentId: string; prompt: string; cwd: string; timeoutMs: number }> = [];
  const port: RelayStagePort = {
    async isAvailable() {
      return true;
    },
    async runStage({ agentId }) {
      calls.push(agentId);
      return { ok: true };
    },
    readStageOutput() {
      return "";
    },
    abortStage(input) {
      aborted.push(input);
    },
    async followup(input) {
      followups.push(input);
      return { ok: true };
    },
  };
  return { port, aborted, calls, followups };
}

async function buildHarness(options?: {
  executeRun?: (deps: unknown, runId: string) => Promise<RelayRun | null>;
  probeStage?: RelayStageProbe;
}) {
  const root = await mkdtemp(join(tmpdir(), "openwork-relay-runs-"));
  ROOTS.push(root);
  const config = makeConfig(root);
  const storePath = join(root, "runtime.sqlite");
  const { port, aborted, calls, followups } = makePortSpy();
  const routes: Route[] = [];
  registerRelayRunsRoutes({
    routes,
    config,
    jsonResponse: (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
    readJsonBody: async (request) => (await request.json()) as Record<string, unknown>,
    ensureWritable: (serverConfig) => {
      if (serverConfig.readOnly) throw new Error("read-only");
    },
    requireClientScope: () => {},
    resolveWorkspace: async () =>
      ({ id: WORKSPACE_ID, name: "Workspace", path: WORKSPACE_PATH, preset: "starter", workspaceType: "local" }) as WorkspaceInfo,
    createPort: () => port,
    probeStage:
      options?.probeStage ??
      (async (agentId) => capability(agentId, { available: true, mode: "headless" })),
    storePath,
    ...(options?.executeRun ? { executeRun: options.executeRun } : {}),
  });
  return {
    routes,
    storePath,
    aborted,
    calls,
    followups,
    config,
    openStore: () => openRuntimeSqliteDatabase(storePath).then((runtime) => new SqliteRelayRunStore(runtime)),
  };
}

async function call(
  harness: { routes: Route[]; config: ServerConfig },
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = new URL(`http://127.0.0.1${path}`);
  const matched = matchRoute(harness.routes, method, url.pathname);
  if (!matched) throw new Error(`No route for ${method} ${path}`);
  const actor: Actor = { type: "remote", tokenHash: "hash", scope: "collaborator" };
  const request = new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // 与 server.ts 的 fetch 层一致：handler 抛出的 ApiError 转成 JSON 错误响应
  let response: Response;
  try {
    response = await matched.handler({
      request,
      url,
      params: matched.params,
      config: harness.config,
      approvals: {} as never,
      reloadEvents: {} as never,
      tokens: {} as never,
      actor,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        status: error.status,
        body: { code: error.code, message: error.message },
      };
    }
    throw error;
  }
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

function readRun(body: Record<string, unknown>): RelayRun {
  return body.run as RelayRun;
}

describe("relay-runs.normalizeRelayStages", () => {
  test("单棒不构成接力，直接拒绝", () => {
    expect(() => normalizeRelayStages([{ agentId: "codex" }])).toThrow(/至少两棒/);
  });

  test("棒数有上限", () => {
    const tooMany = Array.from({ length: RELAY_MAX_STAGES + 1 }, () => ({ agentId: "codex" }));
    expect(() => normalizeRelayStages(tooMany)).toThrow(new RegExp(`最多 ${RELAY_MAX_STAGES}`));
  });

  test("不可接力的 agent 被拒绝并说明原因", () => {
    let error: unknown = null;
    try {
      normalizeRelayStages([{ agentId: "codex" }, { agentId: "cursor-agent" }]);
    } catch (err) {
      error = err;
    }
    const thrown = error as { status?: number; code?: string; message?: string };
    expect(thrown?.status).toBe(400);
    expect(thrown?.code).toBe("agent_not_relay_capable");
    expect(thrown?.message).toContain("cursor-agent");
  });

  test("合法两棒被归一化并保留角色与超时", () => {
    const stages = normalizeRelayStages([
      { agentId: "claude-code" },
      { agentId: "codex", role: "reviewer", timeoutMs: 30000 },
    ]);
    expect(stages).toEqual([
      { agentId: "claude-code" },
      { agentId: "codex", role: "reviewer", timeoutMs: 30000 },
    ]);
  });
});

describe("relay-runs 运行时探测闸门", () => {
  test("探测缺失时不拦：闸门不比执行层更严", () => {
    expect(relayStageRuntimeBlocker("codex", null)).toBeNull();
  });

  test("本机未装/未认证被拦下", () => {
    const reason = relayStageRuntimeBlocker("codex", capability("codex", { available: false }));
    expect(reason).toContain("codex");
    expect(reason).toContain("未安装或未认证");
  });

  test("声明 headless 但实测 pty 被拦，理由带上实测 mode", () => {
    const reason = relayStageRuntimeBlocker("claude-code", capability("claude-code", { available: true, mode: "pty" }));
    expect(reason).toContain("mode='pty'");
    expect(relayStageRuntimeBlocker("kimi", capability("kimi", { available: true, mode: "headless" }))).toBeNull();
    expect(relayStageRuntimeBlocker("kimi", capability("kimi", { available: true, mode: "structured" }))).toBeNull();
  });

  test("探测否定 headless 的棒次：400 且不落盘", async () => {
    const harness = await buildHarness({
      executeRun: async () => null,
      probeStage: async (agentId) =>
        agentId === "claude-code"
          ? capability(agentId, { available: true, mode: "pty" })
          : capability(agentId, { available: true, mode: "headless" }),
    });
    const rejected = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_probe",
      prompt: "任务",
      stages: [{ agentId: "claude-code" }, { agentId: "codex" }],
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe("agent_not_relay_capable");
    expect(rejected.body.message).toContain("claude-code");

    // 没有创建 run：同一会话换个合法棒次不会被"已有进行中的接力"挡住
    const next = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_probe",
      prompt: "任务",
      stages: [{ agentId: "codex" }, { agentId: "gemini" }],
    });
    expect(next.status).toBe(202);
  });

  test("同一 agent 跑多棒只探测一次", async () => {
    const probed: string[] = [];
    const harness = await buildHarness({
      executeRun: async () => null,
      probeStage: async (agentId) => {
        probed.push(agentId);
        return capability(agentId, { available: true, mode: "headless" });
      },
    });
    const created = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_dedupe",
      prompt: "任务",
      stages: [{ agentId: "kimi" }, { agentId: "kimi" }, { agentId: "codex" }],
    });
    expect(created.status).toBe(202);
    expect(probed).toEqual(["kimi", "codex"]);
  });

  test("探测未命中该 agent 时仍按声明放行", async () => {
    const harness = await buildHarness({
      executeRun: async () => null,
      probeStage: async () => null,
    });
    const created = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_unknown",
      prompt: "任务",
      stages: [{ agentId: "codex" }, { agentId: "gemini" }],
    });
    expect(created.status).toBe(202);
  });
});

describe("relay-runs routes", () => {
  test("POST 创建 run 并落盘，棒次初始为 pending", async () => {
    const harness = await buildHarness({
      executeRun: async () => null,
    });
    const created = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_1",
      prompt: "把数据整理成周报",
      stages: [{ agentId: "codex" }, { agentId: "gemini", role: "reviewer" }],
    });
    expect(created.status).toBe(202);
    const run = readRun(created.body);
    expect(run.status).toBe("running");
    expect(run.cwd).toBe(WORKSPACE_PATH);
    expect(run.stages.map((s) => s.status)).toEqual(["pending", "pending"]);
    expect(run.stages[1]?.role).toBe("reviewer");

    // 换一个 store 实例读同一份库：证明真的持久化了，不是进程内缓存
    const reopened = new SqliteRelayRunStore(await openRuntimeSqliteDatabase(harness.storePath));
    const stored = reopened.get(run.id);
    expect(stored?.taskPrompt).toBe("把数据整理成周报");
    expect(reopened.findOccupying(WORKSPACE_ID, "ses_1")?.id).toBe(run.id);
  });

  test("缺少 sessionId 或 prompt 时拒绝", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const noSession = await call(harness, "POST", "/api/relay-runs", {
      prompt: "x",
      stages: [{ agentId: "codex" }, { agentId: "codex" }],
    });
    expect(noSession.status).toBe(400);
    const noPrompt = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_1",
      stages: [{ agentId: "codex" }, { agentId: "codex" }],
    });
    expect(noPrompt.status).toBe(400);
  });

  test("同一会话已有进行中的接力时拒绝并发发起", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const first = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_busy",
      prompt: "任务",
      stages: [{ agentId: "codex" }, { agentId: "codex" }],
    });
    expect(first.status).toBe(202);
    const second = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_busy",
      prompt: "另一个任务",
      stages: [{ agentId: "codex" }, { agentId: "codex" }],
    });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("relay_run_running");
  });

  test("cancel 把未完成棒次标记为 cancelled 并中断执行层", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const created = readRun(
      (
        await call(harness, "POST", "/api/relay-runs", {
          sessionId: "ses_cancel",
          prompt: "任务",
          stages: [{ agentId: "codex" }, { agentId: "gemini" }],
        })
      ).body,
    );
    const cancelled = readRun((await call(harness, "POST", `/api/relay-runs/${created.id}/cancel`)).body);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.stages.map((s) => s.status)).toEqual(["cancelled", "cancelled"]);
    expect(harness.aborted).toEqual([{ workspaceId: WORKSPACE_ID, sessionId: "ses_cancel" }]);

    // 取消后再取消一次是幂等的，不会覆盖终态
    const again = readRun((await call(harness, "POST", `/api/relay-runs/${created.id}/cancel`)).body);
    expect(again.status).toBe("cancelled");

    // 已结束的 run 不再阻塞同会话的新接力
    const next = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_cancel",
      prompt: "重来",
      stages: [{ agentId: "codex" }, { agentId: "gemini" }],
    });
    expect(next.status).toBe(202);
  });

  test("读取不存在的 run 返回 404", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const missing = await call(harness, "GET", "/api/relay-runs/relay_nope");
    expect(missing.status).toBe(404);
  });
});

describe("relay-runs followup（跨 agent 会话追问）", () => {
  /** 创建一个已结束的接力（创建后取消 → status=cancelled，允许追问） */
  async function finishedRun(harness: Awaited<ReturnType<typeof buildHarness>>, sessionId: string) {
    const created = readRun(
      (
        await call(harness, "POST", "/api/relay-runs", {
          sessionId,
          prompt: "任务",
          stages: [{ agentId: "kimi" }, { agentId: "codex", role: "reviewer" }],
        })
      ).body,
    );
    await call(harness, "POST", `/api/relay-runs/${created.id}/cancel`);
    return created;
  }

  test("结束的接力把追问交给对应端口并带全上下文", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = await finishedRun(harness, "ses_follow");
    const res = await call(harness, "POST", `/api/relay-runs/${run.id}/followup`, {
      agentId: "codex",
      prompt: "刚才的改动里哪处风险最高？",
    });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: true, sessionId: "ses_follow", agentId: "codex" });
    expect(harness.followups).toEqual([
      {
        workspaceId: WORKSPACE_ID,
        sessionId: "ses_follow",
        agentId: "codex",
        prompt: "刚才的改动里哪处风险最高？",
        cwd: WORKSPACE_PATH,
        timeoutMs: 300_000,
      },
    ]);
  });

  test("run 不存在 → 404", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const res = await call(harness, "POST", "/api/relay-runs/relay_nope/followup", {
      agentId: "codex",
      prompt: "x",
    });
    expect(res.status).toBe(404);
  });

  test("agent 不是这次接力的任何一棒 → 400", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = await finishedRun(harness, "ses_follow_out");
    const res = await call(harness, "POST", `/api/relay-runs/${run.id}/followup`, {
      agentId: "gemini",
      prompt: "x",
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("agent_not_in_run");
    expect(harness.followups).toEqual([]);
  });

  test("接力进行中禁止追问 → 409", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const created = readRun(
      (
        await call(harness, "POST", "/api/relay-runs", {
          sessionId: "ses_follow_busy",
          prompt: "任务",
          stages: [{ agentId: "kimi" }, { agentId: "codex" }],
        })
      ).body,
    );
    const res = await call(harness, "POST", `/api/relay-runs/${created.id}/followup`, {
      agentId: "kimi",
      prompt: "x",
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("relay_run_running");
  });

  test("追问同样过运行时闸门：探测否定该棒 agent → 400", async () => {
    // 创建闸与追问闸同判据：先放行创建（run 存在且已结束），再让探测转负
    let blockFollowupAgent = false;
    const harness = await buildHarness({
      executeRun: async () => null,
      probeStage: async (agentId) =>
        blockFollowupAgent && agentId === "codex"
          ? capability(agentId, { available: true, mode: "pty" })
          : capability(agentId, { available: true, mode: "headless" }),
    });
    const run = await finishedRun(harness, "ses_follow_gate");
    blockFollowupAgent = true;
    const res = await call(harness, "POST", `/api/relay-runs/${run.id}/followup`, {
      agentId: "codex",
      prompt: "x",
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("agent_not_relay_capable");
    expect(harness.followups).toEqual([]);
  });

  test("缺 prompt 或 agentId → 400", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = await finishedRun(harness, "ses_follow_args");
    const noPrompt = await call(harness, "POST", `/api/relay-runs/${run.id}/followup`, { agentId: "kimi" });
    expect(noPrompt.status).toBe(400);
    const noAgent = await call(harness, "POST", `/api/relay-runs/${run.id}/followup`, { prompt: "x" });
    expect(noAgent.status).toBe(400);
  });
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 轮询到 run 进入预期状态：假端口不 spawn 进程，正常应在几十毫秒内落定 */
async function pollRun(
  harness: { routes: Route[]; config: ServerConfig },
  id: string,
  until: (run: RelayRun) => boolean,
): Promise<RelayRun> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const res = await call(harness, "GET", `/api/relay-runs/${id}`);
    const run = res.body.run as RelayRun | undefined;
    if (run && until(run)) return run;
    await sleep(10);
  }
  throw new Error(`relay run ${id} 未在 2s 内到达预期状态`);
}

/** 直接落一个停在人工闸上的 run（路由分支测试不必和真实执行器抢时序） */
async function parkedRun(
  harness: Awaited<ReturnType<typeof buildHarness>>,
  sessionId: string,
  stages: Array<Record<string, unknown>>,
  gate: Partial<RelayRunGate> = {},
): Promise<RelayRun> {
  const created = readRun((await call(harness, "POST", "/api/relay-runs", { sessionId, prompt: "任务", stages })).body);
  const store = await harness.openStore();
  const run = store.get(created.id);
  if (!run) throw new Error("planted run missing");
  run.status = "awaiting_review";
  run.gate = {
    kind: "review_loop",
    stageIndex: 1,
    agentId: run.stages[1]?.agentId ?? "codex",
    round: 2,
    reason: "审查未通过",
    createdAt: 1,
    ...gate,
  };
  store.save(run);
  return run;
}

const REVIEW_CHAIN = [{ agentId: "codex" }, { agentId: "codex", role: "reviewer" }, { agentId: "gemini" }];

describe("relay-runs R4：回炉上限与人工闸（HTTP）", () => {
  test("maxReviewRounds 只接受 1..上限的整数", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const invalid = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_rounds",
      prompt: "任务",
      maxReviewRounds: 0,
      stages: REVIEW_CHAIN,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.message).toContain("maxReviewRounds");
    const tooMany = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_rounds",
      prompt: "任务",
      maxReviewRounds: RELAY_REVIEW_MAX_ROUNDS_CAP + 1,
      stages: REVIEW_CHAIN,
    });
    expect(tooMany.status).toBe(400);
    const notNumber = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_rounds",
      prompt: "任务",
      maxReviewRounds: "2",
      stages: REVIEW_CHAIN,
    });
    expect(notNumber.status).toBe(400);

    const defaulted = readRun(
      (
        await call(harness, "POST", "/api/relay-runs", {
          sessionId: "ses_rounds_default",
          prompt: "任务",
          stages: REVIEW_CHAIN,
        })
      ).body,
    );
    expect(defaulted.maxReviewRounds).toBe(RELAY_REVIEW_DEFAULT_MAX_ROUNDS);
  });

  test("requireApproval 与棒次规格一起落盘；没标时不带该字段", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = readRun(
      (
        await call(harness, "POST", "/api/relay-runs", {
          sessionId: "ses_gate_spec",
          prompt: "任务",
          stages: [{ agentId: "codex", requireApproval: true }, { agentId: "gemini" }],
        })
      ).body,
    );
    expect(run.stages[0]?.requireApproval).toBe(true);
    expect(run.stages[1]?.requireApproval).toBeUndefined();
    expect(run.stages.map((stage) => stage.round)).toEqual([1, 1]);
    expect(run.stages.map((stage) => stage.slot)).toEqual([0, 1]);
    expect(run.gate).toBeNull();
  });

  test("审查不通过：自动回炉到上限后停在闸上，后续棒不下水", async () => {
    // 假端口的棒次正文是空串 → 判未通过（没有 PASS 标记就不算通过）
    const harness = await buildHarness();
    const created = readRun(
      (await call(harness, "POST", "/api/relay-runs", { sessionId: "ses_loop", prompt: "任务", stages: REVIEW_CHAIN })).body,
    );
    const parked = await pollRun(harness, created.id, (run) => run.status === "awaiting_review");

    expect(harness.calls).toEqual(["codex", "codex", "codex", "codex"]);
    expect(parked.stages.length).toBe(5);
    expect(parked.stages.map((stage) => stage.round)).toEqual([1, 1, 2, 2, 1]);
    expect(parked.stages[3]?.role).toBe("reviewer");
    expect(parked.stages[3]?.verdict).toBe("fail");
    expect(parked.stages[4]?.agentId).toBe("gemini");
    expect(parked.stages[4]?.status).toBe("pending");
    expect(parked.finishedAt).toBeNull();
    expect(parked.gate?.kind).toBe("review_loop");
    expect(parked.gate?.round).toBe(2);
  });

  test("闸门 approve：放行后跑完剩余棒次并完成", async () => {
    const harness = await buildHarness();
    const created = readRun(
      (await call(harness, "POST", "/api/relay-runs", { sessionId: "ses_approve", prompt: "任务", stages: REVIEW_CHAIN })).body,
    );
    await pollRun(harness, created.id, (run) => run.status === "awaiting_review");

    const resumed = await call(harness, "POST", `/api/relay-runs/${created.id}/review`, { action: "approve" });
    expect(resumed.status).toBe(202);
    expect(readRun(resumed.body).status).toBe("running");
    expect(readRun(resumed.body).gate).toBeNull();

    const done = await pollRun(harness, created.id, (run) => run.status === "completed");
    expect(harness.calls).toEqual(["codex", "codex", "codex", "codex", "gemini"]);
    expect(done.stages.at(-1)?.status).toBe("completed");
  });

  test("闸门 revise：反馈为空被拒，带上反馈时重做那一棒并把反馈交给它", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = await parkedRun(harness, "ses_revise", REVIEW_CHAIN, { issues: ["- a.ts:1 高：缺断言"] });

    const missing = await call(harness, "POST", `/api/relay-runs/${run.id}/review`, { action: "revise" });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toContain("feedback");

    const accepted = await call(harness, "POST", `/api/relay-runs/${run.id}/review`, {
      action: "revise",
      feedback: "合计要按税后口径重算",
    });
    expect(accepted.status).toBe(202);
    const updated = readRun(accepted.body);
    expect(updated.status).toBe("running");
    expect(updated.gate).toBeNull();
    // 回炉闸门上的重做 = 执行棒 + 再审棒两记，插在失败的审查之后（原第三棒被顶到末尾）
    expect(updated.stages.map((stage) => [stage.slot, stage.round])).toEqual([
      [0, 1],
      [1, 1],
      [0, 3],
      [1, 3],
      [2, 1],
    ]);
    expect(updated.stages[2]?.humanFeedback).toBe("合计要按税后口径重算");
    expect(updated.stages[2]?.agentId).toBe("codex");
    expect(updated.stages[3]?.role).toBe("reviewer");
    expect(updated.stages[4]?.agentId).toBe("gemini");
  });

  test("requireApproval 的棒完成即停：act 那一棒在确认前绝不开跑", async () => {
    const harness = await buildHarness();
    const created = readRun(
      (
        await call(harness, "POST", "/api/relay-runs", {
          sessionId: "ses_plan_gate",
          prompt: "先给方案再动手",
          stages: [{ agentId: "codex", requireApproval: true }, { agentId: "gemini" }],
        })
      ).body,
    );
    const parked = await pollRun(harness, created.id, (run) => run.status === "awaiting_review");

    expect(harness.calls).toEqual(["codex"]);
    expect(parked.gate?.kind).toBe("stage_approval");
    expect(parked.stages[1]?.status).toBe("pending");

    const resumed = await call(harness, "POST", `/api/relay-runs/${created.id}/review`, { action: "approve" });
    expect(resumed.status).toBe(202);
    await pollRun(harness, created.id, (run) => run.status === "completed");
    expect(harness.calls).toEqual(["codex", "gemini"]);
  });

  test("停在闸上的接力仍占着会话，但取消能立刻放行", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = await parkedRun(harness, "ses_parked_busy", REVIEW_CHAIN);

    const blocked = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_parked_busy",
      prompt: "另一个任务",
      stages: REVIEW_CHAIN,
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain("人工确认");

    const cancelled = readRun((await call(harness, "POST", `/api/relay-runs/${run.id}/cancel`)).body);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.gate).toBeNull();
    expect(cancelled.stages.map((stage) => stage.status)).toEqual(["cancelled", "cancelled", "cancelled"]);

    const next = await call(harness, "POST", "/api/relay-runs", {
      sessionId: "ses_parked_busy",
      prompt: "另一个任务",
      stages: REVIEW_CHAIN,
    });
    expect(next.status).toBe(202);
  });

  test("按会话列出 run：刷新后能找回停在闸上的那串", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const missing = await call(harness, "GET", "/api/relay-runs");
    expect(missing.status).toBe(400);

    const first = readRun(
      (await call(harness, "POST", "/api/relay-runs", { sessionId: "ses_list_a", prompt: "任务", stages: REVIEW_CHAIN })).body,
    );
    await call(harness, "POST", "/api/relay-runs", { sessionId: "ses_list_b", prompt: "任务", stages: REVIEW_CHAIN });

    const listed = await call(
      harness,
      "GET",
      `/api/relay-runs?workspaceId=${WORKSPACE_ID}&sessionId=ses_list_a`,
    );
    expect(listed.status).toBe(200);
    const runs = listed.body.runs as RelayRun[];
    expect(runs.map((run) => run.id)).toEqual([first.id]);
    expect(runs[0]?.stages.length).toBe(3);
  });

  test("同一个闸门上并发两次决策：只放行一次，另一次看到已经不待决", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const run = await parkedRun(harness, "ses_gate_race", REVIEW_CHAIN);

    const [first, second] = await Promise.all([
      call(harness, "POST", `/api/relay-runs/${run.id}/review`, { action: "approve" }),
      call(harness, "POST", `/api/relay-runs/${run.id}/review`, { action: "approve" }),
    ]);
    const statuses = [first.status, second.status];
    expect(statuses.filter((status) => status === 202).length).toBe(1);
    const rejected = first.status === 409 ? first : second;
    expect(rejected.body.code).toBe("relay_run_not_awaiting_review");

    const store = await harness.openStore();
    const resumed = store.get(run.id);
    expect(resumed?.status).toBe("running");
    expect(resumed?.gate).toBeNull();
    // 并发放行不会多插记录
    expect(resumed?.stages.length).toBe(3);
  });

  test("闸门决策的前置校验：run 不存在 404、没停在闸上 409、action 非法 400", async () => {
    const harness = await buildHarness({ executeRun: async () => null });
    const missing = await call(harness, "POST", "/api/relay-runs/relay_nope/review", { action: "approve" });
    expect(missing.status).toBe(404);

    const created = readRun(
      (await call(harness, "POST", "/api/relay-runs", { sessionId: "ses_gate_idle", prompt: "任务", stages: REVIEW_CHAIN })).body,
    );
    const notParked = await call(harness, "POST", `/api/relay-runs/${created.id}/review`, { action: "approve" });
    expect(notParked.status).toBe(409);
    expect(notParked.body.code).toBe("relay_run_not_awaiting_review");

    const run = await parkedRun(harness, "ses_gate_action", REVIEW_CHAIN);
    const badAction = await call(harness, "POST", `/api/relay-runs/${run.id}/review`, { action: "reject" });
    expect(badAction.status).toBe(400);
    expect(harness.calls).toEqual([]);
  });
});
