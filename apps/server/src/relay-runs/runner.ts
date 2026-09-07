/**
 * Relay Run 执行器：把一串串行接力跑在**一个真实会话**上，并在需要时停下等人。
 *
 * 为什么不走 agent-team 的 relayChain：那条路自己 spawn adapter，cwd 由 team/harness 决定；
 * 而会话里的 CLI agent 已经有 `cli-agent-session.ts` 这条完整通路（协议降级、真实 HOME 恢复、
 * abort、多 agent 同窗口的消息归属、前端快照轮询）。接力复用同一通路：每棒就是"对该会话
 * 发一次该 agent 的 prompt"，交接内容由 R1 的 buildRelayHandoff 装配。
 *
 * R4 在它上面加了两件事，共用同一个 `awaiting_review` 状态：
 * - review 回炉：审查者未通过 → 带着问题清单重做执行棒，再审查，最多 maxReviewRounds 轮；
 *   到顶仍不收敛就交给人，而不是悄悄把没审过的改动当完成。
 * - 人工闸：某棒标了 requireApproval，完成后停下等确认（plan → 确认 → act 就是这个）。
 *
 * 不变量：
 * I1: 任一棒失败即停链——后续棒的前提（上一棒的改动）不成立，继续跑只会污染工作区。
 * I2: 每棒状态变化立刻落盘，前端轮询能看到实时进度；进程重启后 run 仍可读。
 * I3: 取消在棒与棒之间生效（同时通知端口中断当前棒），已取消的 run 不会被改回 failed。
 * I4: 停在闸门时执行器**已经返回**——run 不再是 running，也不会再有进程在跑，
 *     因此 resolveRelayGate 之后重新起执行器不会有两个执行器抢同一串棒。
 */

import {
  buildRelayHandoff,
  diffWorkspaceSnapshots,
  snapshotWorkspace,
  type WorkspaceSnapshot,
} from "../agent-team/relay-execution.js";
import { parseReviewVerdict } from "./review.js";
import { effectiveReviewRounds } from "./review.js";
import type { RelayRun, RelayRunGate, RelayStageRecord } from "./types.js";
import { outputTail, RELAY_MAX_STAGE_RECORDS, RELAY_STAGE_DEFAULT_TIMEOUT_MS } from "./types.js";

/** 单棒执行端口：默认实现桥接 cli-agent-session + RuntimeRegistry，测试注入假实现 */
export interface RelayStagePort {
  /** 该 agent 本机是否可用（二进制已安装且已认证） */
  isAvailable(agentId: string): Promise<boolean>;
  /** 执行一棒：prompt 写入会话，输出作为该 agent 的 assistant 消息落进同一会话 */
  runStage(input: {
    workspaceId: string;
    sessionId: string;
    agentId: string;
    prompt: string;
    cwd: string;
    timeoutMs: number;
  }): Promise<{ ok: boolean; error?: string }>;
  /** 读取该 agent 在本会话最近一条 assistant 的正文（装配下一棒交接用） */
  readStageOutput(input: { workspaceId: string; sessionId: string; agentId: string }): string;
  /**
   * 读取该 agent 最近一条 assistant 消息上的原生会话标记（session-ref 捕获证据）。
   * 缺省实现可不提供 → 时间线只是少了「会话续用」标记，接力本身不受影响。
   */
  readStageSessionInfo?(input: {
    workspaceId: string;
    sessionId: string;
    agentId: string;
  }): { nativeSessionId?: string; resumed?: boolean };
  /** 中断当前棒（取消时用，尽快让出执行权） */
  abortStage?(input: { workspaceId: string; sessionId: string }): void;
  /**
   * 接力后追问：把新问题继续交给该 agent（同会话；实现侧自动 resume 其原生会话）。
   * 缺省时路由退回直接调用 cli-agent-session —— 测试通过注入端口覆盖这条路径。
   */
  followup?(input: {
    workspaceId: string;
    sessionId: string;
    agentId: string;
    prompt: string;
    cwd: string;
    timeoutMs: number;
  }): Promise<{ ok: boolean; error?: string }>;
}

export interface RelayRunnerDeps {
  store: {
    get(id: string): RelayRun | null;
    save(run: RelayRun): void;
  };
  port: RelayStagePort;
  /** 工作区快照，默认真实实现；测试可注入假实现以隔离文件系统 */
  snapshot?: (cwd: string) => WorkspaceSnapshot;
  now?: () => number;
}

/** 人工在闸门上的决策 */
export interface RelayGateResolution {
  action: "approve" | "revise";
  /** revise 必填：这段文字会作为独立段落进重做那一棒的 prompt */
  feedback?: string;
}

function stageLabel(stage: RelayStageRecord): string {
  return `第 ${(stage.slot ?? stage.index) + 1} 棒 ${stage.agentId}`;
}

/** 发起时的棒数：回炉记录复用同一 slot，所以按 slot 去重计数 */
function authoredStageCount(run: RelayRun): number {
  return new Set(run.stages.map((stage) => stage.slot ?? stage.index)).size;
}

function handoffFor(run: RelayRun, stage: RelayStageRecord): string {
  const slot = stage.slot ?? stage.index;
  // 上一棒按数组位置取：回炉记录插在审查者后面，它的前一棒就是那次失败的审查
  const previous = run.stages[stage.index - 1];
  const feedback = stage.humanFeedback?.trim();
  const feedbackSection = feedback ? `\n\n## 人工反馈（必须先处理）\n${feedback}` : "";
  // 整串的第一棒没有交接对象，只有原始任务；重做第一棒时 slot 仍是 0，
  // 但它有前一棒（失败的审查）要接，所以判据是数组位置而不是 slot。
  if (!previous) return `${run.taskPrompt}${feedbackSection}`;
  const base = buildRelayHandoff({
    taskPrompt: run.taskPrompt,
    stageIndex: slot,
    totalStages: authoredStageCount(run),
    agentId: stage.agentId,
    role: stage.role,
    previousAgentId: previous.agentId,
    previousOutput: previous.outputTail,
    changes: previous.changes ?? { repoKind: "unavailable", changes: [], truncated: false },
    ...(stage.round && stage.round > 1 ? { round: stage.round } : {}),
  });
  return `${base}${feedbackSection}`;
}

/** 插入记录后数组位置变了，但 slot 不变：index 只是数组下标，必须整体重排 */
function reindex(run: RelayRun): void {
  run.stages.forEach((stage, position) => {
    stage.index = position;
  });
}

/** 回炉与重做共用的记录克隆：只带发起时的规格，运行期字段一律清空 */
function cloneAsPending(source: RelayStageRecord, round: number, humanFeedback?: string): RelayStageRecord {
  const feedback = humanFeedback?.trim();
  return {
    agentId: source.agentId,
    ...(source.role ? { role: source.role } : {}),
    ...(source.timeoutMs ? { timeoutMs: source.timeoutMs } : {}),
    ...(source.requireApproval ? { requireApproval: true } : {}),
    slot: source.slot ?? source.index,
    round,
    index: 0,
    status: "pending",
    startedAt: null,
    finishedAt: null,
    handoff: "",
    outputTail: "",
    ...(feedback ? { humanFeedback: feedback } : {}),
  };
}

/** 审查棒之前最近的执行棒：回炉的对象。链首就是审查者时返回 null */
function executorFor(run: RelayRun, reviewerIndex: number): RelayStageRecord | null {
  for (let index = reviewerIndex - 1; index >= 0; index -= 1) {
    const stage = run.stages[index];
    if (stage && stage.role !== "reviewer") return stage;
  }
  return null;
}

/** 在 at 位置插入若干新棒记录并重排 index；超出记录数上限时不插并返回 false */
function insertStages(run: RelayRun, at: number, records: RelayStageRecord[]): boolean {
  if (run.stages.length + records.length > RELAY_MAX_STAGE_RECORDS) return false;
  run.stages.splice(at, 0, ...records);
  reindex(run);
  return true;
}

/** 审查未通过 → 自动追加「执行者带着清单重做 + 审查者再审」两棒；插不进去时返回 false */
function appendReviewRetry(run: RelayRun, reviewer: RelayStageRecord, round: number): boolean {
  const executor = executorFor(run, reviewer.index);
  const records = executor
    ? [cloneAsPending(executor, round), cloneAsPending(reviewer, round)]
    : [cloneAsPending(reviewer, round)];
  return insertStages(run, reviewer.index + 1, records);
}

function parkForGate(
  run: RelayRun,
  stage: RelayStageRecord,
  gate: Omit<RelayRunGate, "stageIndex" | "agentId" | "round" | "createdAt">,
  at: number,
): RelayRun {
  run.status = "awaiting_review";
  run.gate = {
    ...gate,
    stageIndex: stage.index,
    agentId: stage.agentId,
    round: stage.round ?? 1,
    createdAt: at,
  };
  run.finishedAt = null;
  run.updatedAt = at;
  return run;
}

/**
 * 顺序执行 run 的每一棒直到完成、失败、取消或停在人工闸上。
 * 调用前提：run 已落盘且 status=running。返回最终状态的 run 副本。
 *
 * 幂等：非 pending 的棒一律跳过，所以闸门放行后可以再次调用本函数续跑。
 */
export async function executeRelayRun(deps: RelayRunnerDeps, runId: string): Promise<RelayRun | null> {
  const { store, port } = deps;
  const now = deps.now ?? (() => Date.now());
  const snapshot = deps.snapshot ?? snapshotWorkspace;

  const run = store.get(runId);
  if (!run) return null;

  /** 任何状态推进都必须落盘：前端靠轮询看进度，进程重启后要能读到终态 */
  const persist = (candidate: RelayRun): RelayRun => {
    store.save(candidate);
    return candidate;
  };

  let cursor = 0;
  while (cursor < run.stages.length) {
    const stage = run.stages[cursor];
    if (!stage) break;
    if (stage.status !== "pending") {
      cursor += 1;
      continue;
    }

    const current = store.get(runId) ?? run;
    if (current.status === "cancelled") {
      markCancelled(current, now());
      store.save(current);
      return current;
    }

    stage.status = "running";
    stage.startedAt = now();
    stage.handoff = handoffFor(run, stage);
    run.updatedAt = stage.startedAt;
    store.save(run);

    if (!(await port.isAvailable(stage.agentId))) {
      closeStage(run, stage, "failed", now(), {
        error: `${stageLabel(stage)} 不可用：本机未安装或未认证该 CLI agent，接力已停止`,
      });
      return persist(closeRun(run, "failed", now()));
    }

    const before = snapshot(run.cwd);
    const result = await port.runStage({
      workspaceId: run.workspaceId,
      sessionId: run.sessionId,
      agentId: stage.agentId,
      prompt: stage.handoff,
      cwd: run.cwd,
      timeoutMs: stage.timeoutMs ?? RELAY_STAGE_DEFAULT_TIMEOUT_MS,
    });
    stage.changes = diffWorkspaceSnapshots(before, snapshot(run.cwd));

    // 取消可能发生在这一棒执行期间：以落盘状态为准，不把已取消的 run 改回 failed
    const persisted = store.get(runId);
    if (persisted?.status === "cancelled") {
      markCancelled(persisted, now());
      store.save(persisted);
      return persisted;
    }

    const output = port.readStageOutput({
      workspaceId: run.workspaceId,
      sessionId: run.sessionId,
      agentId: stage.agentId,
    });

    if (!result.ok) {
      closeStage(run, stage, "failed", now(), {
        error: result.error ?? `${stageLabel(stage)} 执行失败`,
        output,
      });
      return persist(closeRun(run, "failed", now()));
    }

    closeStage(run, stage, "completed", now(), {
      output,
      ...(port.readStageSessionInfo?.({
        workspaceId: run.workspaceId,
        sessionId: run.sessionId,
        agentId: stage.agentId,
      }) ?? {}),
    });
    if (stage.role === "reviewer") {
      const review = parseReviewVerdict(output);
      stage.verdict = review.verdict;
      stage.reviewIssues = review.issues;
    }
    persist(run);

    // 人工闸优先于自动回炉：用户显式要求"这棒完成后进来确认"，
    // 就不该先被机器消耗掉一轮重做。
    if (stage.requireApproval) {
      return persist(
        parkForGate(run, stage, {
          kind: "stage_approval",
          reason: `${stageLabel(stage)}（${stage.agentId}）已完成，按设置需要人工确认后才继续下一棒`,
        }, now()),
      );
    }

    if (stage.role === "reviewer" && stage.verdict === "fail") {
      const round = stage.round ?? 1;
      const maxRounds = effectiveReviewRounds(run.maxReviewRounds);
      if (round < maxRounds && appendReviewRetry(run, stage, round + 1)) {
        // 新棒次紧挨着审查者插进来，cursor += 1 正好落到重做的执行棒
        persist(run);
        cursor += 1;
        continue;
      }
      return persist(
        parkForGate(run, stage, {
          kind: "review_loop",
          reason:
            maxRounds > 1
              ? `审查未通过：已自动回炉 ${round - 1} 轮（上限 ${maxRounds} 轮）仍未收敛，等你决定`
              : `审查未通过，且已关闭自动回炉，等你决定`,
          ...(stage.reviewIssues && stage.reviewIssues.length > 0
            ? { issues: stage.reviewIssues }
            : {}),
        }, now()),
      );
    }

    cursor += 1;
  }

  return persist(closeRun(run, "completed", now()));
}

/**
 * 闸门上的一次人工决策就地改 run（不落盘、不起执行器，由调用方负责）。
 *
 * - approve：接受当前结果，从停下的地方继续跑剩余棒次
 * - revise：追加一棒（回炉闸门）或两棒（重做 + 再审）重做，反馈原文进该棒 prompt；
 *   人工发起的重做不受 maxReviewRounds 限制——那不是失控自动循环。
 *
 * 返回改后的 run；没有待决闸门时返回 null（路由据此报 409）。
 */
export function resolveRelayGate(run: RelayRun, resolution: RelayGateResolution): RelayRun | null {
  const gate = run.gate;
  const gated = gate ? run.stages[gate.stageIndex] : undefined;
  if (!gate || !gated) return null;

  const feedback = resolution.feedback?.trim() ?? "";
  if (resolution.action === "revise") {
    const round = gate.round + 1;
    const records =
      gate.kind === "review_loop"
        ? (() => {
            const executor = executorFor(run, gated.index);
            return executor
              ? [cloneAsPending(executor, round, feedback), cloneAsPending(gated, round)]
              : [cloneAsPending(gated, round, feedback)];
          })()
        : [cloneAsPending(gated, round, feedback)];
    if (!insertStages(run, gated.index + 1, records)) {
      run.gate = {
        ...gate,
        reason: `接力记录已达 ${RELAY_MAX_STAGE_RECORDS} 条上限，无法再回炉，请直接取消或接受当前结果`,
      };
      return run;
    }
  }

  run.gate = null;
  run.status = "running";
  run.finishedAt = null;
  run.updatedAt = Date.now();
  return run;
}

function closeStage(
  run: RelayRun,
  stage: RelayStageRecord,
  status: "completed" | "failed",
  at: number,
  detail: { error?: string; output?: string; nativeSessionId?: string; resumed?: boolean },
): void {
  stage.status = status;
  stage.finishedAt = at;
  if (detail.error) stage.error = detail.error;
  if (detail.output) stage.outputTail = outputTail(detail.output);
  if (detail.nativeSessionId) stage.nativeSessionId = detail.nativeSessionId;
  if (detail.resumed !== undefined) stage.resumed = detail.resumed;
  run.updatedAt = at;
}

function markCancelled(run: RelayRun, at: number): void {
  for (const stage of run.stages) {
    if (stage.status === "pending" || stage.status === "running") {
      stage.status = "cancelled";
      stage.finishedAt = at;
    }
  }
  run.gate = null;
  run.status = "cancelled";
  run.finishedAt = at;
  run.updatedAt = at;
}

function closeRun(run: RelayRun, status: "completed" | "failed", at: number): RelayRun {
  run.gate = null;
  run.status = status;
  run.finishedAt = at;
  run.updatedAt = at;
  return run;
}
