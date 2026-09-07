/**
 * Relay Runs（接力执行）REST API。
 *
 * - POST /api/relay-runs               发起一次接力（至少两棒），202 返回 run，前端轮询进度
 * - GET  /api/relay-runs?sessionId=     该会话近期的 run（刷新后找回停在闸上的那串）
 * - GET  /api/relay-runs/:id           读取 run（含每棒状态、交接 prompt、工作区改动）
 * - POST /api/relay-runs/:id/cancel    取消（中断当前棒，剩余棒标记为 cancelled）
 * - POST /api/relay-runs/:id/review    人工闸决策：approve 继续 / revise 带反馈重做
 * - POST /api/relay-runs/:id/followup  接力后追问某一棒的 agent（续用其原生会话）
 *
 * 与「接力同步」(`/api/relay-sync/*`) 是两件事：那边是云上/云下的会话同步接力，
 * 这里是多个 CLI agent 之间的执行交接。命名刻意分开，避免产品与代码两边混淆。
 */

import { detectAgent } from "../agent-sidecar/detect.js";
import { getPreset, listRelayCapableAgents } from "../agent-sidecar/presets.js";
import {
  abortCliSession,
  getCliSessionRecord,
  runCliAgentPrompt,
} from "../cli-agent-session.js";
import { ApiError } from "../errors.js";
import { openRuntimeSqliteDatabase, runtimeDbPath } from "../runtime-db.js";
import { executeRelayRun, resolveRelayGate, type RelayRunnerDeps, type RelayStagePort } from "../relay-runs/runner.js";
import { parseReviewRoundsInput } from "../relay-runs/review.js";
import { SqliteRelayRunStore, type RelayRunStore } from "../relay-runs/store.js";
import type { RelayRun, RelayStageSpec } from "../relay-runs/types.js";
import {
  RELAY_REVIEW_MAX_ROUNDS_CAP,
  RELAY_STAGE_DEFAULT_TIMEOUT_MS,
} from "../relay-runs/types.js";
import type { RuntimeAgentCapability } from "../runtime-registry.js";
import type { ServerConfig, TokenScope, WorkspaceInfo } from "../types.js";
import type { RequestContext, Route } from "./registry.js";
import { addRoute } from "./registry.js";

/** 一次接力的棒数上限：再多就变成没有反馈的长链，成本与失控风险都不可控 */
export const RELAY_MAX_STAGES = 6;

/**
 * 外层 abort 的宽限期：棒级 timeoutMs 已经透传进执行层（headless/pty/acp 各自 kill 自己的
 * 进程），这里只兜底"执行层卡住不返回"。留几秒让内层先结束，终态才是真实错误而不是
 * 一句 "aborted by user"。
 */
export const RELAY_STAGE_ABORT_GRACE_MS = 5_000;

/** 单个 agent 的运行时探测（默认取 RuntimeRegistry；测试注入假探测，避免真 spawn） */
export type RelayStageProbe = (agentId: string) => Promise<RuntimeAgentCapability | null>;

/**
 * 运行时探测是否否定「这棒能跑完」：preset.relay 只是声明，本机实测才决定一棒能不能收尾。
 * claude-code 就是典型——声明 headless，但本机探测 mode='pty'，闸门放行后必然被执行层的
 * CliAgentUnsupportedError 拒绝，整串接力白起一次。
 *
 * 探测拿不到时不拦：闸门不比执行层更严，isAvailable 仍会在真正开跑前判一次。
 */
export function relayStageRuntimeBlocker(
  agentId: string,
  capability: RuntimeAgentCapability | null,
): string | null {
  if (!capability) return null;
  if (!capability.available) {
    return `${agentId} 不能当接力的一棒：本机未安装或未认证该 CLI agent`;
  }
  const mode = capability.detected?.mode;
  if (mode === "pty" || mode === "unsupported") {
    return `${agentId} 不能当接力的一棒：声明可 headless 但本机实测 mode='${mode}'`;
  }
  return null;
}

export interface RegisterRelayRunsRoutesOptions {
  routes: Route[];
  config: ServerConfig;
  jsonResponse: (data: unknown, status?: number) => Response;
  readJsonBody: (request: Request) => Promise<Record<string, unknown>>;
  ensureWritable: (config: ServerConfig) => void;
  requireClientScope: (ctx: RequestContext, required: TokenScope) => void;
  resolveWorkspace: (config: ServerConfig, id: string) => Promise<WorkspaceInfo>;
  /** 测试注入：假执行端口与临时库路径，避免真实 spawn CLI agent */
  createPort?: () => RelayStagePort;
  /** 棒次校验时的运行时探测数据源（server 传 RuntimeRegistry.get；测试传假探测）。必填：闸门不接受"没接就等于不判" */
  probeStage: RelayStageProbe;
  storePath?: string;
  executeRun?: (deps: RelayRunnerDeps, runId: string) => Promise<RelayRun | null>;
}

/** 校验并归一化棒次定义；返回带 index 的落盘形状 */
export function normalizeRelayStages(input: unknown): RelayStageSpec[] {
  if (!Array.isArray(input) || input.length < 2) {
    throw new ApiError(400, "invalid_payload", "stages 至少两棒：接力需要交接对象");
  }
  if (input.length > RELAY_MAX_STAGES) {
    throw new ApiError(400, "invalid_payload", `stages 最多 ${RELAY_MAX_STAGES} 棒`);
  }
  const capable = new Set(listRelayCapableAgents());
  return input.map((raw) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new ApiError(400, "invalid_payload", "stages 每一项必须是对象");
    }
    const item = raw as Record<string, unknown>;
    const agentId = typeof item.agentId === "string" ? item.agentId.trim() : "";
    if (!agentId) throw new ApiError(400, "invalid_payload", "stages[].agentId 必填");
    if (!capable.has(agentId)) {
      throw new ApiError(
        400,
        "agent_not_relay_capable",
        `${agentId} 不能当接力的一棒：它无法 headless 一次性跑完并交出可解析输出`,
      );
    }
    const role = typeof item.role === "string" && item.role.trim() ? item.role.trim() : undefined;
    const timeoutMs =
      typeof item.timeoutMs === "number" && Number.isInteger(item.timeoutMs) && item.timeoutMs > 0
        ? item.timeoutMs
        : undefined;
    return {
      agentId,
      ...(role ? { role: role as RelayStageSpec["role"] } : {}),
      ...(timeoutMs ? { timeoutMs } : {}),
      ...(item.requireApproval === true ? { requireApproval: true } : {}),
    };
  });
}

/**
 * 结构校验之外的第二道闸门：棒次 agent 在本机到底跑不跑得完一棒。
 * 探测放在创建 run 之前——闸门放行后被执行层拒绝，等于让用户等一次必然失败的接力。
 */
export async function assertStagesRuntimeCapable(
  stages: RelayStageSpec[],
  probeStage: RelayStageProbe,
): Promise<void> {
  const agentIds = [...new Set(stages.map((stage) => stage.agentId))];
  const probed = await Promise.all(
    agentIds.map(async (agentId) => ({ agentId, capability: await probeStage(agentId) })),
  );
  const blockers = probed
    .map(({ agentId, capability }) => relayStageRuntimeBlocker(agentId, capability))
    .filter((reason): reason is string => reason !== null);
  if (blockers.length === 0) return;
  throw new ApiError(400, "agent_not_relay_capable", blockers.join("；"));
}

/** 默认端口：每一棒走会话里既有的 CLI agent 通路，超时靠执行层 kill 进程 + 会话级 abort 兜底 */
function createCliSessionPort(): RelayStagePort {
  return {
    async isAvailable(agentId) {
      const result = await detectAgent(getPreset(agentId));
      return result.available;
    },
    async runStage({ workspaceId, sessionId, agentId, prompt, cwd, timeoutMs }) {
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        abortCliSession(workspaceId, sessionId);
      }, timeoutMs + RELAY_STAGE_ABORT_GRACE_MS);
      try {
        const result = await runCliAgentPrompt({ workspaceId, sessionId, agentId, prompt, cwd, timeoutMs });
        if (result.ok) return { ok: true };
        // 内层超时（adapter 自己的 prompt timeout）会带真实原因；只有外层兜底抢先中断时
        // 会话层才回报 "aborted by user"——那是用户点了停止的措辞，别让时间线说谎。
        return { ok: false, error: timedOut ? `${agentId} 这一棒超过 ${timeoutMs}ms 未完成，已中断` : result.error };
      } finally {
        clearTimeout(timer);
      }
    },
    readStageOutput({ workspaceId, sessionId, agentId }) {
      const record = getCliSessionRecord(workspaceId, sessionId);
      if (!record) return "";
      for (let index = record.messages.length - 1; index >= 0; index -= 1) {
        const message = record.messages[index];
        if (!message || message.info.role !== "assistant" || message.info.agent !== agentId) continue;
        return message.parts
          .filter((part) => part.type === "text")
          .map((part) => part.text ?? "")
          .join("");
      }
      return "";
    },
    readStageSessionInfo({ workspaceId, sessionId, agentId }) {
      const record = getCliSessionRecord(workspaceId, sessionId);
      if (!record) return {};
      for (let index = record.messages.length - 1; index >= 0; index -= 1) {
        const message = record.messages[index];
        if (!message || message.info.role !== "assistant" || message.info.agent !== agentId) continue;
        return {
          ...(message.info.nativeSessionId ? { nativeSessionId: message.info.nativeSessionId } : {}),
          ...(message.info.resumed !== undefined ? { resumed: message.info.resumed } : {}),
        };
      }
      return {};
    },
    abortStage({ workspaceId, sessionId }) {
      abortCliSession(workspaceId, sessionId);
    },
    async followup({ workspaceId, sessionId, agentId, prompt, cwd, timeoutMs }) {
      const result = await runCliAgentPrompt({ workspaceId, sessionId, agentId, prompt, cwd, timeoutMs });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
  };
}

export function registerRelayRunsRoutes(options: RegisterRelayRunsRoutesOptions): void {
  const {
    routes,
    config,
    jsonResponse,
    readJsonBody,
    ensureWritable,
    requireClientScope,
    resolveWorkspace,
    probeStage,
  } = options;

  let storePromise: Promise<RelayRunStore> | null = null;
  async function getStore(): Promise<RelayRunStore> {
    if (!storePromise) {
      storePromise = openRuntimeSqliteDatabase(options.storePath ?? runtimeDbPath(config)).then(
        (runtime) => new SqliteRelayRunStore(runtime),
      );
    }
    return storePromise;
  }

  const makePort = options.createPort ?? createCliSessionPort;
  const runExecutor = options.executeRun ?? executeRelayRun;

  /** 不阻塞响应：接力可能跑几分钟，前端按 GET /api/relay-runs/:id 轮询 */
  function launchExecutor(store: RelayRunStore, runId: string): void {
    const deps: RelayRunnerDeps = { store, port: makePort() };
    void runExecutor(deps, runId).catch((err: unknown) => {
      const failed = store.get(runId);
      if (!failed || failed.status !== "running") return;
      failed.status = "failed";
      failed.updatedAt = Date.now();
      failed.finishedAt = failed.updatedAt;
      const open = failed.stages.find((stage) => stage.status === "running" || stage.status === "pending");
      if (open) {
        open.status = "failed";
        open.error = err instanceof Error ? err.message : String(err);
      }
      store.save(failed);
    });
  }

  addRoute(routes, "POST", "/api/relay-runs", "client", async (ctx) => {
    ensureWritable(config);
    requireClientScope(ctx, "collaborator");
    const body = await readJsonBody(ctx.request);

    const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    if (!sessionId) throw new ApiError(400, "invalid_payload", "sessionId 必填");
    const taskPrompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!taskPrompt) throw new ApiError(400, "invalid_payload", "prompt 不能为空");
    const maxReviewRounds = parseReviewRoundsInput(body.maxReviewRounds);
    if (maxReviewRounds === null) {
      throw new ApiError(
        400,
        "invalid_payload",
        `maxReviewRounds 必须是 1..${RELAY_REVIEW_MAX_ROUNDS_CAP} 的整数（1 = 审查不通过时不回炉，直接交人工）`,
      );
    }
    const stages = normalizeRelayStages(body.stages);
    await assertStagesRuntimeCapable(stages, probeStage);

    const workspaceId = typeof body.workspaceId === "string" && body.workspaceId.trim()
      ? body.workspaceId.trim()
      : config.workspaces[0]?.id ?? "default";
    const workspace = await resolveWorkspace(config, workspaceId);
    const cwd = workspace.path?.trim();
    if (!cwd) throw new ApiError(400, "invalid_payload", "工作区没有可执行目录");

    const store = await getStore();
    const occupying = store.findOccupying(workspaceId, sessionId);
    if (occupying) {
      throw new ApiError(
        409,
        "relay_run_running",
        occupying.status === "awaiting_review"
          ? "该会话有一串接力停在人工确认上，先处理它（继续/重做/取消）再发起新的接力"
          : "该会话已有正在进行的接力，先取消或等待它结束",
      );
    }

    const now = Date.now();
    const run: RelayRun = {
      id: `relay_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      workspaceId,
      sessionId,
      cwd,
      taskPrompt,
      status: "running",
      maxReviewRounds,
      gate: null,
      stages: stages.map((spec, index) => ({
        ...spec,
        index,
        slot: index,
        round: 1,
        status: "pending" as const,
        startedAt: null,
        finishedAt: null,
        handoff: "",
        outputTail: "",
      })),
      createdAt: now,
      updatedAt: now,
      finishedAt: null,
    };
    store.save(run);
    launchExecutor(store, run.id);

    return jsonResponse({ run }, 202);
  });

  addRoute(routes, "GET", "/api/relay-runs", "client", async (ctx) => {
    const sessionId = ctx.url.searchParams.get("sessionId")?.trim() ?? "";
    if (!sessionId) throw new ApiError(400, "invalid_payload", "sessionId 必填");
    const workspaceId = ctx.url.searchParams.get("workspaceId")?.trim() || config.workspaces[0]?.id || "default";
    const store = await getStore();
    return jsonResponse({ runs: store.listBySession(workspaceId, sessionId) });
  });

  addRoute(routes, "GET", "/api/relay-runs/:id", "client", async (ctx) => {
    const store = await getStore();
    const run = store.get(ctx.params.id ?? "");
    if (!run) throw new ApiError(404, "relay_run_not_found", "找不到这次接力");
    return jsonResponse({ run });
  });

  addRoute(routes, "POST", "/api/relay-runs/:id/cancel", "client", async (ctx) => {
    ensureWritable(config);
    requireClientScope(ctx, "collaborator");
    const store = await getStore();
    const run = store.get(ctx.params.id ?? "");
    if (!run) throw new ApiError(404, "relay_run_not_found", "找不到这次接力");
    if (run.status !== "running" && run.status !== "awaiting_review") return jsonResponse({ run });

    const at = Date.now();
    run.status = "cancelled";
    run.gate = null;
    run.updatedAt = at;
    for (const stage of run.stages) {
      if (stage.status === "pending" || stage.status === "running") {
        stage.status = "cancelled";
        stage.finishedAt = at;
      }
    }
    store.save(run);
    makePort().abortStage?.({ workspaceId: run.workspaceId, sessionId: run.sessionId });
    return jsonResponse({ run });
  });

  /**
   * 人工闸决策。停下时执行器已经返回（I4），所以这里改完状态直接重新起一个执行器续跑，
   * 不会有两个执行器抢同一串棒。
   */
  addRoute(routes, "POST", "/api/relay-runs/:id/review", "client", async (ctx) => {
    ensureWritable(config);
    requireClientScope(ctx, "collaborator");
    // 先读完 body 再取 run：读到"停在闸上"到写回 running 之间不能再有 await，
    // 否则两次并发决策都会看到同一个闸门，各起一个执行器把同一串棒跑两遍。
    const body = await readJsonBody(ctx.request);
    const action = body.action === "approve" || body.action === "revise" ? body.action : null;
    if (!action) throw new ApiError(400, "invalid_payload", "action 必须是 approve 或 revise");
    const feedback = typeof body.feedback === "string" ? body.feedback.trim() : "";
    if (action === "revise" && !feedback) {
      throw new ApiError(400, "invalid_payload", "revise 需要 feedback：要重做这一棒的什么，得写给 agent 看");
    }

    const store = await getStore();
    const run = store.get(ctx.params.id ?? "");
    if (!run) throw new ApiError(404, "relay_run_not_found", "找不到这次接力");
    if (run.status !== "awaiting_review" || !run.gate) {
      throw new ApiError(409, "relay_run_not_awaiting_review", "这次接力没有停在人工确认上");
    }
    const resolved = resolveRelayGate(run, { action, ...(feedback ? { feedback } : {}) });
    if (!resolved) throw new ApiError(409, "relay_run_not_awaiting_review", "这次接力没有停在人工确认上");
    store.save(resolved);
    launchExecutor(store, resolved.id);
    return jsonResponse({ run: resolved }, 202);
  });

  // 接力后追问：把问题继续交给某一棒的 agent（同会话、走原生会话续用）。
  addRoute(routes, "POST", "/api/relay-runs/:id/followup", "client", async (ctx) => {
    ensureWritable(config);
    requireClientScope(ctx, "collaborator");
    const store = await getStore();
    const run = store.get(ctx.params.id ?? "");
    if (!run) throw new ApiError(404, "relay_run_not_found", "找不到这次接力");
    const body = await readJsonBody(ctx.request);
    const agentId = typeof body.agentId === "string" ? body.agentId.trim() : "";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!agentId) throw new ApiError(400, "invalid_payload", "agentId 必填");
    if (!prompt) throw new ApiError(400, "invalid_payload", "prompt 不能为空");
    // 追问的入口语义就是"继续交给这棒的 agent"：它必须是本次接力的某一棒
    if (!run.stages.some((stage) => stage.agentId === agentId)) {
      throw new ApiError(400, "agent_not_in_run", `${agentId} 不是这次接力的任何一棒，不能以接力身份追问`);
    }
    // 接力进行中禁止追问：同 agent 并行会让"该棒输出"与追问回答串位
    if (run.status === "running") {
      throw new ApiError(409, "relay_run_running", "接力仍在进行，先结束或取消这次接力再追问");
    }
    const capability = await probeStage(agentId);
    const blocker = relayStageRuntimeBlocker(agentId, capability);
    if (blocker) throw new ApiError(400, "agent_not_relay_capable", blocker);

    // 不阻塞响应：回答作为该会话的消息落进 cli-agent-session，前端沿用 snapshot 轮询读取。
    // 执行失败同样以错误消息落进会话记录（runCliAgentPrompt 的既有语义），这里不重复播报。
    const port = makePort();
    const followupInput = {
      workspaceId: run.workspaceId,
      sessionId: run.sessionId,
      agentId,
      prompt,
      cwd: run.cwd,
      timeoutMs: RELAY_STAGE_DEFAULT_TIMEOUT_MS,
    };
    const accepted = port.followup
      ? port.followup(followupInput)
      : runCliAgentPrompt(followupInput).then((result) => (result.ok ? { ok: true } : { ok: false, error: result.error }));
    void accepted.catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.warn(`[relay-followup] failed: ${err instanceof Error ? err.message : String(err)}`);
    });
    return jsonResponse({ accepted: true, sessionId: run.sessionId, agentId }, 202);
  });
}
