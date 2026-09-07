/**
 * 接力执行的前端状态：每个会话一份「运行方式 + 棒次草稿」，加上按 runId 轮询到的 run 快照。
 *
 * 进度取数用轮询（与 /teams、relay-sync、CLI 会话快照同一方式）：
 * POST 只 202 返回初始 run，之后 GET /api/relay-runs/:id 拉每棒状态。
 * 轮询器在 run 进入终态后自行停止，不需要组件卸载时清理。
 */

import { create } from "zustand";

import {
  cancelRelayRun as requestCancelRelayRun,
  fetchRelayAgents,
  fetchRelayRun,
  fetchRelayRunsForSession,
  resolveRelayGate as requestResolveGate,
  startRelayRun,
} from "./relay-run-api";
import {
  isRelayRunLive,
  normalizeReviewRounds,
  pickRestorableRun,
  RELAY_DEFAULT_REVIEW_ROUNDS,
  RELAY_DEFAULT_TIMEOUT_MS,
  RELAY_MAX_STAGES,
  relayStartBlockReason,
  type RelayAgentOption,
  type RelayRun,
  type RelayRunMode,
  type RelayStageDraft,
} from "./relay-run";

export const RELAY_RUN_POLL_INTERVAL_MS = 1_500;

export type RelaySessionDraft = {
  mode: RelayRunMode;
  stages: RelayStageDraft[];
  /** 审查未通过时最多自动回炉几轮（1 = 不回炉，直接停下来问人） */
  maxReviewRounds: number;
};

type RelayRunStore = {
  /** sessionId → 运行方式与棒次草稿 */
  drafts: Record<string, RelaySessionDraft>;
  /** runId → 最近一次读到的 run 快照 */
  runs: Record<string, RelayRun>;
  /** sessionId → 当前展示的 run（发起时写入） */
  activeRunId: Record<string, string | null>;
  /** sessionId → 最近一次发起失败原因（i18n key 或错误文本） */
  startErrors: Record<string, string | null>;
  /** runId → 最近一次闸门决策失败原因 */
  gateErrors: Record<string, string | null>;
  agents: RelayAgentOption[];
  agentsLoading: boolean;
  agentsError: string | null;

  loadAgents: (force?: boolean) => Promise<void>;
  setMode: (sessionId: string, mode: RelayRunMode) => void;
  setReviewRounds: (sessionId: string, rounds: number) => void;
  addStage: (sessionId: string) => void;
  removeStage: (sessionId: string, stageId: string) => void;
  moveStage: (sessionId: string, stageId: string, offset: number) => void;
  updateStage: (sessionId: string, stageId: string, patch: Partial<Omit<RelayStageDraft, "id">>) => void;
  start: (sessionId: string, workspaceId: string, prompt: string) => Promise<boolean>;
  cancel: (sessionId: string, runId: string) => Promise<void>;
  resolveGate: (runId: string, action: "approve" | "revise", feedback?: string) => Promise<boolean>;
  restore: (sessionId: string, workspaceId: string) => Promise<void>;
  refresh: (runId: string) => Promise<void>;
  watch: (runId: string) => void;
  stopWatch: (runId: string) => void;
};

let stageSeq = 0;
function nextStageId(): string {
  stageSeq += 1;
  return `stage_${Date.now().toString(36)}_${stageSeq}`;
}

/** 新会话的默认棒次：本机跑得完的可接力 agent 做「执行 → 审查」两棒 */
export function defaultRelayStages(agents: RelayAgentOption[]): RelayStageDraft[] {
  const usable = agents.filter((agent) => agent.available && !agent.relayUnsupported);
  const pick = (index: number, role: RelayStageDraft["role"]): RelayStageDraft => ({
    id: nextStageId(),
    agentId: usable[index]?.agentId ?? "",
    role,
    timeoutMs: RELAY_DEFAULT_TIMEOUT_MS,
    requireApproval: false,
  });
  return [pick(0, "primary"), pick(1, "reviewer")];
}

function emptyDraft(agents: RelayAgentOption[]): RelaySessionDraft {
  return {
    mode: "solo",
    stages: defaultRelayStages(agents),
    maxReviewRounds: RELAY_DEFAULT_REVIEW_ROUNDS,
  };
}

/**
 * agent 列表晚于「切到接力」这个动作到达时回填默认棒次。
 * 没有这一步，先点接力再等探测完成的用户会看到两个永远空着的下拉框。
 */
export function seedBlankDrafts(
  drafts: Record<string, RelaySessionDraft>,
  agents: RelayAgentOption[],
): Record<string, RelaySessionDraft> {
  if (agents.length === 0) return drafts;
  let changed = false;
  const next: Record<string, RelaySessionDraft> = {};
  for (const [sessionId, draft] of Object.entries(drafts)) {
    if (draft.mode === "relay" && draft.stages.every((stage) => !stage.agentId)) {
      next[sessionId] = { ...draft, stages: defaultRelayStages(agents) };
      changed = true;
    } else {
      next[sessionId] = draft;
    }
  }
  return changed ? next : drafts;
}

const pollTimers = new Map<string, ReturnType<typeof setInterval>>();
/** 每个会话只在首次挂载时找回一次，避免每次切会话都打一次列表 */
const restoreAttempted = new Set<string>();

function stopPolling(runId: string): void {
  const timer = pollTimers.get(runId);
  if (!timer) return;
  clearInterval(timer);
  pollTimers.delete(runId);
}

export const useRelayRunStore = create<RelayRunStore>((set, get) => ({
  drafts: {},
  runs: {},
  activeRunId: {},
  startErrors: {},
  gateErrors: {},
  agents: [],
  agentsLoading: false,
  agentsError: null,

  loadAgents: async (force = false) => {
    const { agents, agentsLoading } = get();
    if (agentsLoading || (agents.length > 0 && !force)) return;
    set({ agentsLoading: true, agentsError: null });
    try {
      const fetched = await fetchRelayAgents();
      set((state) => ({
        agents: fetched,
        agentsLoading: false,
        drafts: seedBlankDrafts(state.drafts, fetched),
      }));
    } catch (error) {
      set({
        agentsLoading: false,
        agentsError: error instanceof Error ? error.message : String(error),
      });
    }
  },

  setMode: (sessionId, mode) =>
    set((state) => {
      const draft = state.drafts[sessionId] ?? emptyDraft(state.agents);
      if (draft.mode === mode) return state;
      // 首次切到接力而候选还没落到草稿里（agent 列表晚于草稿到达）→ 用当前候选补一次
      const needsSeed =
        mode === "relay" && draft.stages.every((stage) => !stage.agentId) && state.agents.length > 0;
      return {
        drafts: {
          ...state.drafts,
          [sessionId]: {
            ...draft,
            mode,
            stages: needsSeed ? defaultRelayStages(state.agents) : draft.stages,
          },
        },
      };
    }),

  setReviewRounds: (sessionId, rounds) =>
    set((state) => {
      const draft = state.drafts[sessionId] ?? emptyDraft(state.agents);
      const next = normalizeReviewRounds(rounds);
      if (draft.maxReviewRounds === next) return state;
      return { drafts: { ...state.drafts, [sessionId]: { ...draft, maxReviewRounds: next } } };
    }),

  addStage: (sessionId) =>
    set((state) => {
      const draft = state.drafts[sessionId] ?? emptyDraft(state.agents);
      if (draft.stages.length >= RELAY_MAX_STAGES) return state;
      const last = draft.stages[draft.stages.length - 1];
      return {
        drafts: {
          ...state.drafts,
          [sessionId]: {
            ...draft,
            stages: [
              ...draft.stages,
              {
                id: nextStageId(),
                agentId: last?.agentId ?? "",
                role: "primary",
                timeoutMs: last?.timeoutMs ?? RELAY_DEFAULT_TIMEOUT_MS,
                requireApproval: false,
              },
            ],
          },
        },
      };
    }),

  removeStage: (sessionId, stageId) =>
    set((state) => {
      const draft = state.drafts[sessionId];
      if (!draft) return state;
      return {
        drafts: {
          ...state.drafts,
          [sessionId]: { ...draft, stages: draft.stages.filter((stage) => stage.id !== stageId) },
        },
      };
    }),

  moveStage: (sessionId, stageId, offset) =>
    set((state) => {
      const draft = state.drafts[sessionId];
      if (!draft) return state;
      const from = draft.stages.findIndex((stage) => stage.id === stageId);
      const to = from + offset;
      if (from < 0 || to < 0 || to >= draft.stages.length) return state;
      const stages = [...draft.stages];
      const [moved] = stages.splice(from, 1);
      if (!moved) return state;
      stages.splice(to, 0, moved);
      return { drafts: { ...state.drafts, [sessionId]: { ...draft, stages } } };
    }),

  updateStage: (sessionId, stageId, patch) =>
    set((state) => {
      const draft = state.drafts[sessionId];
      if (!draft) return state;
      return {
        drafts: {
          ...state.drafts,
          [sessionId]: {
            ...draft,
            stages: draft.stages.map((stage) => (stage.id === stageId ? { ...stage, ...patch } : stage)),
          },
        },
      };
    }),

  start: async (sessionId, workspaceId, prompt) => {
    const state = get();
    const draft = state.drafts[sessionId] ?? emptyDraft(state.agents);
    const blockReason = relayStartBlockReason({ text: prompt, stages: draft.stages, agents: state.agents });
    if (blockReason) {
      set({ startErrors: { ...state.startErrors, [sessionId]: blockReason } });
      return false;
    }
    try {
      const run = await startRelayRun({
        sessionId,
        workspaceId,
        prompt,
        stages: draft.stages,
        maxReviewRounds: draft.maxReviewRounds,
      });
      set({
        runs: { ...state.runs, [run.id]: run },
        activeRunId: { ...state.activeRunId, [sessionId]: run.id },
        startErrors: { ...state.startErrors, [sessionId]: null },
      });
      get().watch(run.id);
      return true;
    } catch (error) {
      set({
        startErrors: {
          ...state.startErrors,
          [sessionId]: error instanceof Error ? error.message : String(error),
        },
      });
      return false;
    }
  },

  cancel: async (sessionId, runId) => {
    const run = await requestCancelRelayRun(runId);
    set((state) => ({
      runs: { ...state.runs, [run.id]: run },
      activeRunId: { ...state.activeRunId, [sessionId]: runId },
    }));
    stopPolling(runId);
  },

  resolveGate: async (runId, action, feedback) => {
    set((state) => ({ gateErrors: { ...state.gateErrors, [runId]: null } }));
    const input =
      action === "revise" ? { action, feedback: feedback?.trim() ?? "" } : { action };
    try {
      const run = await requestResolveGate(runId, input);
      set((state) => ({ runs: { ...state.runs, [run.id]: run } }));
      // 服务端已把 run 改回 running 并在后台续跑，这里必须重新起轮询
      get().watch(run.id);
      return true;
    } catch (error) {
      set((state) => ({
        gateErrors: {
          ...state.gateErrors,
          [runId]: error instanceof Error ? error.message : String(error),
        },
      }));
      return false;
    }
  },

  restore: async (sessionId, workspaceId) => {
    if (restoreAttempted.has(sessionId)) return;
    restoreAttempted.add(sessionId);
    try {
      const runs = await fetchRelayRunsForSession(workspaceId, sessionId);
      const restorable = pickRestorableRun(runs);
      if (!restorable) return;
      const state = get();
      // 用户在这一页里已经发起/查看另一串时不抢占
      if (state.activeRunId[sessionId]) return;
      set({
        runs: { ...state.runs, [restorable.id]: restorable },
        activeRunId: { ...state.activeRunId, [sessionId]: restorable.id },
      });
      get().watch(restorable.id);
    } catch {
      // 找回失败就留在空面板：接力没丢，只是这次刷新没连上服务端
      restoreAttempted.delete(sessionId);
    }
  },

  refresh: async (runId) => {
    try {
      const run = await fetchRelayRun(runId);
      set((state) => ({ runs: { ...state.runs, [runId]: run } }));
      if (!isRelayRunLive(run.status)) stopPolling(runId);
    } catch {
      // 拉不到就停轮询：run 已被删或 server 已重启，继续打只会刷错误
      stopPolling(runId);
    }
  },

  watch: (runId) => {
    if (pollTimers.has(runId)) return;
    void get().refresh(runId);
    pollTimers.set(
      runId,
      setInterval(() => {
        void get().refresh(runId);
      }, RELAY_RUN_POLL_INTERVAL_MS),
    );
  },

  stopWatch: (runId) => stopPolling(runId),
}));

/** 该会话当前的运行方式（默认单跑）。供发送路径等非组件上下文读取。 */
export function relayModeFor(sessionId: string): RelayRunMode {
  return useRelayRunStore.getState().drafts[sessionId]?.mode ?? "solo";
}

/** 该会话当前展示的 run 快照。 */
export function activeRelayRun(sessionId: string): RelayRun | null {
  const state = useRelayRunStore.getState();
  const runId = state.activeRunId[sessionId];
  return runId ? state.runs[runId] ?? null : null;
}
