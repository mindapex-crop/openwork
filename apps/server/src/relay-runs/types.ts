/**
 * Relay Run（接力执行）数据模型。
 *
 * 一次 relay run = 一个会话里按顺序交接的若干棒。每棒的 prompt、输出尾、
 * 实际工作区改动都留档，供前端时间线展示与事后追溯"这条结论是谁做的"。
 */

import type { MemberRole } from "../agent-team/types.js";
import type { WorkspaceChanges } from "../agent-team/relay-execution.js";

export type RelayRunStatus = "running" | "awaiting_review" | "completed" | "failed" | "cancelled";

export type RelayStageStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

/** 审查者一棒的结论判定：PASS 标记缺失即未通过 */
export type RelayReviewVerdict = "pass" | "fail";

/** 发起时提交的一棒定义 */
export interface RelayStageSpec {
  agentId: string;
  role?: MemberRole;
  /** 该棒超时（毫秒），缺省用默认值 */
  timeoutMs?: number;
  /**
   * 人工闸：这一棒完成后停下等确认，通过才继续下一棒。
   * plan → 确认 → act 就是「首棒标这个 + 次棒执行」，没有第二套机制。
   */
  requireApproval?: boolean;
}

/** 落盘后的一棒：同一棒次在回炉时会派生新记录，因此记录数可以多于发起时的棒数 */
export interface RelayStageRecord extends RelayStageSpec {
  /** 在 run.stages 中的数组位置；插入回炉记录后会整体重排 */
  index: number;
  /** 发起时第几棒（0 基，插入回炉记录后保持不变）；缺省 = 与 index 同值的首轮记录 */
  slot?: number;
  /** 第几轮：缺省/1 = 首次执行，>1 = 审查未通过后的回炉重做 */
  round?: number;
  status: RelayStageStatus;
  startedAt: number | null;
  finishedAt: number | null;
  /** 该棒实际收到的完整 prompt（首棒为原始任务，后续棒为交接包） */
  handoff: string;
  outputTail: string;
  error?: string;
  changes?: WorkspaceChanges;
  /** 该棒执行期间捕获到的 agent 原生会话 ID（session-ref；未捕获则缺省） */
  nativeSessionId?: string;
  /** 该棒是否续用了同一 agent 在本会话的上一次原生会话（缺省 = 冷启动） */
  resumed?: boolean;
  /** 审查棒的判定；非审查棒缺省 */
  verdict?: RelayReviewVerdict;
  /** 审查棒列出的问题清单（verdict=fail 时是回炉与人工决策的依据） */
  reviewIssues?: string[];
  /** 人在闸门上给的反馈意见，会作为独立段落进该棒 prompt */
  humanFeedback?: string;
}

/** 停在人工闸上的原因与依据 */
export interface RelayRunGate {
  /** review_loop = 审查未通过且回炉到顶；stage_approval = 该棒标了「完成后需人工确认」 */
  kind: "review_loop" | "stage_approval";
  /** 触发闸门的记录在 run.stages 中的位置 */
  stageIndex: number;
  agentId: string;
  round: number;
  /** 给人看的理由，不依赖前端拼文案 */
  reason: string;
  issues?: string[];
  createdAt: number;
}

export interface RelayRun {
  id: string;
  workspaceId: string;
  /** 承载本次接力的会话：每棒的输出作为该会话的消息呈现 */
  sessionId: string;
  /** 执行目录（会话工作区绝对路径） */
  cwd: string;
  taskPrompt: string;
  status: RelayRunStatus;
  stages: RelayStageRecord[];
  /** 审查未通过时最多自动回炉几轮（缺省 RELAY_REVIEW_DEFAULT_MAX_ROUNDS；1 = 不回炉直接问人） */
  maxReviewRounds?: number;
  /** 非空表示 run 停在这里等人工决策 */
  gate?: RelayRunGate | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

export const RELAY_STAGE_DEFAULT_TIMEOUT_MS = 300_000;
/** 默认允许一次自动回炉：审查者给清单 → 执行者改 → 再审查 */
export const RELAY_REVIEW_DEFAULT_MAX_ROUNDS = 2;
/** 上限存在的理由是真金白银：每轮多两棒 CLI 调用，成本由模型按棒计 */
export const RELAY_REVIEW_MAX_ROUNDS_CAP = 5;
/** 回炉记录总数上限，保护单条 run 的 JSON 体积与时间线可读性 */
export const RELAY_MAX_STAGE_RECORDS = 24;
/**
 * 留档 8000 字符与 buildRelayHandoff 的上一棒结论上限一致：若这里更短，交接内容会先被
 * 持久层截一刀，下一棒拿到的结论少于契约承诺的量。时间线展示由 UI 自行裁剪。
 */
export const RELAY_OUTPUT_TAIL_CHARS = 8000;

/** 输出尾部截断，避免整篇 transcript 进时间线 */
export function outputTail(text: string): string {
  return text.length > RELAY_OUTPUT_TAIL_CHARS ? text.slice(-RELAY_OUTPUT_TAIL_CHARS) : text;
}
