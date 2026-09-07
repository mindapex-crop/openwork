/**
 * 接力执行（relay run）客户端契约与纯逻辑。
 *
 * 形状与 server 端 `routes/relay-runs.ts` + `relay-runs/types.ts` 同源。
 * 注意与「接力同步」区分：那边（`domains/relay/`、`/api/relay-sync/*`）是端云会话同步，
 * 这里是多个 CLI agent 之间的执行交接。两者共用「relay」这个词，所以这里的
 * 类型、store 与 i18n key 一律带 run 前缀。
 */

export type RelayRunMode = "solo" | "relay";

export type RelayRunStatus = "running" | "awaiting_review" | "completed" | "failed" | "cancelled";

export type RelayStageStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

/** 审查者那一棒的判定；服务端只在棒次角色为 reviewer 时写入 */
export type RelayReviewVerdict = "pass" | "fail";

/** 可手工指派的棒次角色（fallback/observer 是运行期语义，不作为编辑项开放） */
export type RelayStageRole = "primary" | "reviewer" | "specialist" | "synthesizer";

export const RELAY_STAGE_ROLES: readonly RelayStageRole[] = ["primary", "reviewer", "specialist", "synthesizer"];

/** 与 server 端 RELAY_MAX_STAGES 一致 */
export const RELAY_MAX_STAGES = 6;

/** 与 server 端 RELAY_STAGE_DEFAULT_TIMEOUT_MS 一致 */
export const RELAY_DEFAULT_TIMEOUT_MS = 300_000;

/** 与 server 端 RELAY_REVIEW_DEFAULT_MAX_ROUNDS / _MAX_ROUNDS_CAP 一致 */
export const RELAY_DEFAULT_REVIEW_ROUNDS = 2;
export const RELAY_REVIEW_ROUND_OPTIONS: readonly number[] = [1, 2, 3, 5];

export type RelayWorkspaceChange = { path: string; kind: "added" | "modified" | "deleted" };

export type RelayStageChanges = {
  repoKind: string;
  changes: RelayWorkspaceChange[];
  truncated: boolean;
};

/** 停在哪个人工闸上等决策（review_loop = 回炉到顶；stage_approval = 这棒要求确认后继续） */
export type RelayRunGate = {
  kind: "review_loop" | "stage_approval";
  stageIndex: number;
  agentId: string;
  round: number;
  reason: string;
  issues?: string[];
  createdAt: number;
};

/** 草稿棒 → POST body 的一棒 */
export type RelayStageDraft = {
  id: string;
  agentId: string;
  role: RelayStageRole;
  timeoutMs: number;
  /** 完成后停下等人工确认（plan → 确认 → act） */
  requireApproval: boolean;
};

/** 落盘后的一棒 */
export type RelayStageRecord = {
  index: number;
  /** 发起时第几棒；回炉记录复用同一 slot（老数据缺省 = 与 index 同值） */
  slot?: number;
  /** 第几轮：>1 表示审查未通过后的回炉重做 */
  round?: number;
  agentId: string;
  role?: RelayStageRole;
  timeoutMs?: number;
  requireApproval?: boolean;
  status: RelayStageStatus;
  startedAt: number | null;
  finishedAt: number | null;
  handoff: string;
  outputTail: string;
  error?: string;
  changes?: RelayStageChanges;
  /** 该棒捕获到的 agent 原生会话 ID（服务端 session-ref；未捕获则缺省） */
  nativeSessionId?: string;
  /** 该棒是否续用了同一 agent 在本会话的上一次原生会话（缺省 = 冷启动） */
  resumed?: boolean;
  /** 审查棒的判定 */
  verdict?: RelayReviewVerdict;
  /** 审查棒列出的问题清单 */
  reviewIssues?: string[];
  /** 人在闸门上给的反馈（会进这一棒的 prompt） */
  humanFeedback?: string;
};

export type RelayRun = {
  id: string;
  workspaceId: string;
  sessionId: string;
  cwd: string;
  taskPrompt: string;
  status: RelayRunStatus;
  stages: RelayStageRecord[];
  maxReviewRounds?: number;
  /** 非空 = 这串接力停在人工闸上 */
  gate?: RelayRunGate | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
};

/** /agent-runtimes 里可用于棒次选择的一行 */
export type RelayAgentOption = {
  agentId: string;
  label: string;
  available: boolean;
  version?: string;
  /**
   * 声明可接力但本机实测跑不完一棒（preset 说 headless，探测判成 pty/unsupported）。
   * 服务端闸门以同一判据 400 掉，选择器提前标出来免得点了才知道。
   */
  relayUnsupported?: boolean;
};

/** 草稿棒 → POST body 的 stages（与 server 端 normalizeRelayStages 的字段一致） */
export type RelayStagePayload = {
  agentId: string;
  role: RelayStageRole;
  timeoutMs: number;
  requireApproval?: boolean;
};

export function toRelayStagePayload(stage: RelayStageDraft): RelayStagePayload {
  return {
    agentId: stage.agentId,
    role: stage.role,
    timeoutMs: stage.timeoutMs,
    ...(stage.requireApproval ? { requireApproval: true } : {}),
  };
}

/** 回炉轮数：编辑器只给出合法值，仍夹一次以防草稿被持久化成别的数 */
export function normalizeReviewRounds(rounds: number | undefined): number {
  if (!rounds || !Number.isInteger(rounds)) return RELAY_DEFAULT_REVIEW_ROUNDS;
  const cap = RELAY_REVIEW_ROUND_OPTIONS[RELAY_REVIEW_ROUND_OPTIONS.length - 1] ?? RELAY_DEFAULT_REVIEW_ROUNDS;
  return Math.min(Math.max(1, rounds), cap);
}

/**
 * 这一棒的 agent 在本机是不是跑不动。
 * 候选列表还没到货时判不出来（find 返回 undefined）→ 不判，否则探测中的空列表会把用户全拦住。
 */
export function isStageAgentUnusable(agentId: string, agents: readonly RelayAgentOption[]): boolean {
  const option = agents.find((agent) => agent.agentId === agentId);
  if (!option) return false;
  return !option.available || option.relayUnsupported === true;
}

/**
 * 发起闸：接力至少两棒才有交接对象，最多 6 棒（与 server 同口径，避免点了才 400）；
 * 每棒必须选定一个本机跑得完的 agent；任务文本不能为空。
 */
export function relayStartBlockReason(input: {
  text: string;
  stages: RelayStageDraft[];
  agents: readonly RelayAgentOption[];
}): string | null {
  if (!input.text.trim()) return "relay_run.need_task";
  if (input.stages.length < 2) return "relay_run.need_two_stages";
  if (input.stages.length > RELAY_MAX_STAGES) return "relay_run.too_many_stages";
  if (input.stages.some((stage) => !stage.agentId)) return "relay_run.need_agent";
  if (input.stages.some((stage) => isStageAgentUnusable(stage.agentId, input.agents))) {
    return "relay_run.need_usable_agent";
  }
  return null;
}

export function canStartRelay(input: {
  text: string;
  stages: RelayStageDraft[];
  agents: readonly RelayAgentOption[];
}): boolean {
  return relayStartBlockReason(input) === null;
}

/** 单棒耗时；未结束或数据不全返回 null（running 棒用 now 端点算已跑时长） */
export function relayStageDurationMs(stage: RelayStageRecord, now: number = Date.now()): number | null {
  if (!stage.startedAt) return null;
  const end = stage.finishedAt ?? now;
  return end > stage.startedAt ? end - stage.startedAt : null;
}

export function formatRelayDuration(ms: number | null): string {
  if (ms === null) return "—";
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}m${rest.toString().padStart(2, "0")}s`;
}

/** diff 摘要：改动条数 + 首个文件，避免把整张清单塞进一行 */
export function relayChangesSummary(changes: RelayStageChanges | undefined): string {
  if (!changes || changes.changes.length === 0) return "";
  const first = changes.changes[0]!;
  const more = changes.changes.length > 1 ? ` +${changes.changes.length - 1}` : "";
  const truncated = changes.truncated ? "…" : "";
  return `${first.kind} ${first.path}${more}${truncated}`;
}

/** 已结束的 run 不再需要轮询 */
export function isRelayRunLive(status: RelayRunStatus): boolean {
  return status === "running";
}

/**
 * 停在人工闸上：既不用轮询（服务端没有进程在跑），也不是终态。
 * 轮询在这里停下，界面上留给人的三个按钮才有意义。
 */
export function isRelayRunParked(status: RelayRunStatus): boolean {
  return status === "awaiting_review";
}

/**
 * 刷新后找回还能有后续的那串接力：进行中或停在闸上的最新 run。
 * 终态 run 是历史，重新占住面板会把用户的下一条消息挡住视线。
 */
export function pickRestorableRun(runs: readonly RelayRun[]): RelayRun | null {
  const candidates = runs
    .filter((run) => isRelayRunLive(run.status) || isRelayRunParked(run.status))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return candidates[0] ?? null;
}

/** 这一棒显示成"第几棒"：回炉记录沿用被重做那棒的编号，而不是数组位置 */
export function relayStagePosition(stage: RelayStageRecord): number {
  return (stage.slot ?? stage.index) + 1;
}
