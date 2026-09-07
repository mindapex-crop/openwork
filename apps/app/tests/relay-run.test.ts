/**
 * 接力执行（relay run）前端逻辑测试。
 *
 * 重点是 R3 的发起闸：棒数不足 / 未选 agent / 无任务文本一律不允许发起，
 * 且这条判断在 store.start() 里真正生效（走到这里不发请求）。
 */
import { beforeEach, describe, expect, test } from "bun:test";

import {
  canStartRelay,
  formatRelayDuration,
  isRelayRunLive,
  isRelayRunParked,
  normalizeReviewRounds,
  pickRestorableRun,
  RELAY_DEFAULT_REVIEW_ROUNDS,
  RELAY_REVIEW_ROUND_OPTIONS,
  relayChangesSummary,
  relayStageDurationMs,
  relayStagePosition,
  relayStartBlockReason,
  toRelayStagePayload,
  type RelayAgentOption,
  type RelayRun,
  type RelayStageDraft,
  type RelayStageRecord,
} from "../src/react-app/domains/session/relay-run/relay-run";
import {
  defaultRelayStages,
  seedBlankDrafts,
  useRelayRunStore,
} from "../src/react-app/domains/session/relay-run/relay-run-store";

function draft(overrides: Partial<RelayStageDraft> & { id: string }): RelayStageDraft {
  return { agentId: "codex", role: "primary", timeoutMs: 300_000, requireApproval: false, ...overrides };
}

function stage(overrides: Partial<RelayStageRecord>): RelayStageRecord {
  return {
    index: 0,
    agentId: "codex",
    status: "pending",
    startedAt: null,
    finishedAt: null,
    handoff: "",
    outputTail: "",
    ...overrides,
  };
}

const SESSION = "session_relay_test";

/** 已到货的候选：两条都本机可用且实测跑得完一棒 */
const KNOWN_AGENTS: RelayAgentOption[] = [
  { agentId: "codex", label: "Codex", available: true },
  { agentId: "claude-code", label: "Claude Code", available: true },
];

beforeEach(() => {
  useRelayRunStore.setState({
    drafts: {},
    runs: {},
    activeRunId: {},
    startErrors: {},
    agents: [],
    agentsLoading: false,
    agentsError: null,
  });
});

describe("relayStartBlockReason", () => {
  test("空白任务不允许发起", () => {
    expect(
      relayStartBlockReason({
        text: "  ",
        stages: [draft({ id: "a" }), draft({ id: "b" })],
        agents: KNOWN_AGENTS,
      }),
    ).toBe("relay_run.need_task");
    expect(
      canStartRelay({ text: "", stages: [draft({ id: "a" }), draft({ id: "b" })], agents: KNOWN_AGENTS }),
    ).toBe(false);
  });

  test("单棒不允许发起接力：接力需要交接对象", () => {
    expect(relayStartBlockReason({ text: "写个脚本", stages: [draft({ id: "a" })], agents: KNOWN_AGENTS })).toBe(
      "relay_run.need_two_stages",
    );
  });

  test("零棒同样不允许", () => {
    expect(relayStartBlockReason({ text: "写个脚本", stages: [], agents: KNOWN_AGENTS })).toBe(
      "relay_run.need_two_stages",
    );
  });

  test("超过 6 棒不允许", () => {
    const stages = Array.from({ length: 7 }, (_, index) => draft({ id: `s${index}` }));
    expect(relayStartBlockReason({ text: "写个脚本", stages, agents: KNOWN_AGENTS })).toBe(
      "relay_run.too_many_stages",
    );
  });

  test("有棒次没选 agent 不允许", () => {
    const stages = [draft({ id: "a" }), draft({ id: "b", agentId: "" })];
    expect(relayStartBlockReason({ text: "写个脚本", stages, agents: KNOWN_AGENTS })).toBe("relay_run.need_agent");
  });

  test("两棒齐备即可发起", () => {
    const stages = [
      draft({ id: "a", agentId: "codex", role: "primary" }),
      draft({ id: "b", agentId: "claude-code", role: "reviewer" }),
    ];
    expect(relayStartBlockReason({ text: "写个脚本", stages, agents: KNOWN_AGENTS })).toBeNull();
    expect(canStartRelay({ text: "写个脚本", stages, agents: KNOWN_AGENTS })).toBe(true);
  });

  test("候选还没到货时不按可用性拦：探测中的空列表不该把用户挡在门外", () => {
    const stages = [draft({ id: "a", agentId: "codex" }), draft({ id: "b", agentId: "claude-code" })];
    expect(relayStartBlockReason({ text: "写个脚本", stages, agents: [] })).toBeNull();
  });

  test("某棒的 agent 本机没装不允许发起", () => {
    const stages = [draft({ id: "a", agentId: "codex" }), draft({ id: "b", agentId: "aider" })];
    const agents: RelayAgentOption[] = [
      ...KNOWN_AGENTS,
      { agentId: "aider", label: "Aider", available: false },
    ];
    expect(relayStartBlockReason({ text: "写个脚本", stages, agents })).toBe("relay_run.need_usable_agent");
  });

  test("某棒的 agent 被探测判成本机跑不完一棒时不允许发起", () => {
    const stages = [draft({ id: "a", agentId: "codex" }), draft({ id: "b", agentId: "gemini" })];
    const agents: RelayAgentOption[] = [
      ...KNOWN_AGENTS,
      { agentId: "gemini", label: "Gemini CLI", available: true, relayUnsupported: true },
    ];
    expect(relayStartBlockReason({ text: "写个脚本", stages, agents })).toBe("relay_run.need_usable_agent");
  });
});

describe("defaultRelayStages", () => {
  test("默认两棒取本机已装的候选，角色为执行 + 审查", () => {
    const stages = defaultRelayStages([
      { agentId: "aider", label: "Aider", available: false },
      { agentId: "codex", label: "Codex", available: true },
      { agentId: "claude-code", label: "Claude", available: true },
      { agentId: "gemini", label: "Gemini", available: true },
    ]);
    expect(stages.map((stage) => stage.agentId)).toEqual(["codex", "claude-code"]);
    expect(stages.map((stage) => stage.role)).toEqual(["primary", "reviewer"]);
    expect(stages[0]!.timeoutMs).toBe(300_000);
  });

  test("没有任何已装候选时留空，由发起闸挡住而不是塞一个跑不了的 agent", () => {
    const stages = defaultRelayStages([{ agentId: "aider", label: "Aider", available: false }]);
    expect(stages.map((stage) => stage.agentId)).toEqual(["", ""]);
    expect(relayStartBlockReason({ text: "任务", stages, agents: [] })).toBe("relay_run.need_agent");
  });

  test("被探测判成本机跑不完一棒的候选不会被预置成默认棒", () => {
    const stages = defaultRelayStages([
      { agentId: "gemini", label: "Gemini CLI", available: true, relayUnsupported: true },
      { agentId: "claude-code", label: "Claude Code", available: true, relayUnsupported: true },
    ]);
    expect(stages.map((stage) => stage.agentId)).toEqual(["", ""]);
    expect(
      relayStartBlockReason({
        text: "任务",
        stages: [draft({ id: "a", agentId: "gemini" }), draft({ id: "b", agentId: "claude-code" })],
        agents: [
          { agentId: "gemini", label: "Gemini CLI", available: true, relayUnsupported: true },
          { agentId: "claude-code", label: "Claude Code", available: true, relayUnsupported: true },
        ],
      }),
    ).toBe("relay_run.need_usable_agent");
  });
});

describe("toRelayStagePayload", () => {
  test("未开人工确认时不带 requireApproval（服务端只在 true 时读它）", () => {
    expect(toRelayStagePayload(draft({ id: "a", agentId: "kimi", role: "reviewer", timeoutMs: 60_000 }))).toEqual({
      agentId: "kimi",
      role: "reviewer",
      timeoutMs: 60_000,
    });
  });

  test("开了人工确认的棒把闸门标记一起提交", () => {
    expect(toRelayStagePayload(draft({ id: "a", requireApproval: true }))).toEqual({
      agentId: "codex",
      role: "primary",
      timeoutMs: 300_000,
      requireApproval: true,
    });
  });
});

describe("回炉与人工闸的客户端判据", () => {
  test("回炉轮数夹在合法区间，脏值回落到默认值", () => {
    expect(normalizeReviewRounds(undefined)).toBe(RELAY_DEFAULT_REVIEW_ROUNDS);
    expect(normalizeReviewRounds(1)).toBe(1);
    expect(normalizeReviewRounds(0)).toBe(RELAY_DEFAULT_REVIEW_ROUNDS);
    expect(normalizeReviewRounds(99)).toBe(RELAY_REVIEW_ROUND_OPTIONS[RELAY_REVIEW_ROUND_OPTIONS.length - 1]);
    expect(normalizeReviewRounds(2.5)).toBe(RELAY_DEFAULT_REVIEW_ROUNDS);
  });

  test("停在闸上不轮询但也不是终态", () => {
    expect(isRelayRunLive("running")).toBe(true);
    expect(isRelayRunLive("awaiting_review")).toBe(false);
    expect(isRelayRunParked("awaiting_review")).toBe(true);
    expect(isRelayRunParked("running")).toBe(false);
    expect(isRelayRunParked("completed")).toBe(false);
  });

  test("回炉记录顶的是被重做那棒的号", () => {
    expect(relayStagePosition(stage({ index: 4, slot: 0, round: 2 }))).toBe(1);
    // 老数据没有 slot 字段时仍按数组位置显示，不会全部塌成第 1 棒
    expect(relayStagePosition(stage({ index: 2 }))).toBe(3);
  });

  test("刷新后只找回还能有后续的那串", () => {
    const parked: RelayRun = {
      id: "relay_parked",
      workspaceId: "ws",
      sessionId: "s",
      cwd: "/tmp/ws",
      taskPrompt: "任务",
      status: "awaiting_review",
      stages: [],
      createdAt: 1,
      updatedAt: 30,
      finishedAt: null,
    };
    const older: RelayRun = { ...parked, id: "relay_old", status: "running", updatedAt: 10 };
    const done: RelayRun = { ...parked, id: "relay_done", status: "completed", updatedAt: 99, finishedAt: 99 };

    expect(pickRestorableRun([older, parked])?.id).toBe("relay_parked");
    expect(pickRestorableRun([done])?.id).toBeUndefined();
    expect(pickRestorableRun([done, older])?.id).toBe("relay_old");
    expect(pickRestorableRun([])).toBeNull();
  });
});

describe("timeline 计算", () => {
  test("未开始的棒没有耗时；进行中的棒按 now 端点算已跑时长", () => {
    expect(relayStageDurationMs(stage({ status: "pending" }))).toBeNull();
    expect(relayStageDurationMs(stage({ status: "running", startedAt: 1_000 }), 4_500)).toBe(3_500);
    expect(relayStageDurationMs(stage({ status: "completed", startedAt: 1_000, finishedAt: 9_000 }))).toBe(8_000);
  });

  test("时长格式化：秒保留一位、分钟补零、无数据用占位", () => {
    expect(formatRelayDuration(null)).toBe("—");
    expect(formatRelayDuration(3_500)).toBe("3.5s");
    expect(formatRelayDuration(45_000)).toBe("45s");
    expect(formatRelayDuration(125_000)).toBe("2m05s");
  });

  test("diff 摘要给首条改动 + 其余条数，截断时带省略号", () => {
    expect(relayChangesSummary(undefined)).toBe("");
    expect(relayChangesSummary({ repoKind: "git", changes: [], truncated: false })).toBe("");
    const changes = {
      repoKind: "git",
      truncated: false,
      changes: [
        { path: "a.md", kind: "added" as const },
        { path: "b.ts", kind: "modified" as const },
      ],
    };
    expect(relayChangesSummary(changes)).toBe("added a.md +1");
    expect(relayChangesSummary({ ...changes, truncated: true })).toBe("added a.md +1…");
  });

  test("只有 running 需要继续轮询", () => {
    expect(isRelayRunLive("running")).toBe(true);
    expect(isRelayRunLive("completed")).toBe(false);
    expect(isRelayRunLive("cancelled")).toBe(false);
  });
});

describe("relay run store", () => {
  test("默认运行方式是单跑", () => {
    expect(useRelayRunStore.getState().drafts[SESSION]).toBeUndefined();
  });

  test("切到接力时补出两棒草稿", () => {
    useRelayRunStore.setState({ agents: [{ agentId: "codex", label: "Codex", available: true }] });
    useRelayRunStore.getState().setMode(SESSION, "relay");
    const draftState = useRelayRunStore.getState().drafts[SESSION]!;
    expect(draftState.mode).toBe("relay");
    expect(draftState.stages.length).toBe(2);
    expect(draftState.maxReviewRounds).toBe(RELAY_DEFAULT_REVIEW_ROUNDS);
  });

  test("回炉上限是会话级草稿：改值夹到合法区间，切运行方式不丢", () => {
    useRelayRunStore.getState().setReviewRounds(SESSION, 4);
    expect(useRelayRunStore.getState().drafts[SESSION]!.maxReviewRounds).toBe(4);
    useRelayRunStore.getState().setReviewRounds(SESSION, 99);
    expect(useRelayRunStore.getState().drafts[SESSION]!.maxReviewRounds).toBe(
      RELAY_REVIEW_ROUND_OPTIONS[RELAY_REVIEW_ROUND_OPTIONS.length - 1],
    );
    useRelayRunStore.getState().setMode(SESSION, "solo");
    expect(useRelayRunStore.getState().drafts[SESSION]!.maxReviewRounds).toBe(
      RELAY_REVIEW_ROUND_OPTIONS[RELAY_REVIEW_ROUND_OPTIONS.length - 1],
    );
  });

  test("人工确认开关只动被点的那一棒", () => {
    useRelayRunStore.getState().setMode(SESSION, "relay");
    const stages = useRelayRunStore.getState().drafts[SESSION]!.stages;
    useRelayRunStore.getState().updateStage(SESSION, stages[0]!.id, { requireApproval: true });
    const after = useRelayRunStore.getState().drafts[SESSION]!.stages;
    expect(after[0]!.requireApproval).toBe(true);
    expect(after[1]!.requireApproval).toBe(false);
  });

  test("加棒到上限 6 后不再增加，删棒逐条生效", () => {
    useRelayRunStore.getState().setMode(SESSION, "relay");
    for (let index = 0; index < 10; index += 1) useRelayRunStore.getState().addStage(SESSION);
    const atMax = useRelayRunStore.getState().drafts[SESSION]!;
    expect(atMax.stages.length).toBe(6);

    for (const stageItem of [...atMax.stages].reverse()) {
      useRelayRunStore.getState().removeStage(SESSION, stageItem.id);
    }
    expect(useRelayRunStore.getState().drafts[SESSION]!.stages.length).toBe(0);
  });

  test("排序：往前/往后挪动越界时保持原样", () => {
    useRelayRunStore.getState().setMode(SESSION, "relay");
    const first = useRelayRunStore.getState().drafts[SESSION]!.stages[0]!;
    useRelayRunStore.getState().moveStage(SESSION, first.id, -1);
    expect(useRelayRunStore.getState().drafts[SESSION]!.stages[0]!.id).toBe(first.id);

    const second = useRelayRunStore.getState().drafts[SESSION]!.stages[1]!;
    useRelayRunStore.getState().moveStage(SESSION, second.id, -1);
    const order = useRelayRunStore.getState().drafts[SESSION]!.stages.map((item) => item.id);
    expect(order).toEqual([second.id, first.id]);
  });

  test("改 agent / 角色 / 超时只动被点的那一棒", () => {
    useRelayRunStore.getState().setMode(SESSION, "relay");
    const stages = useRelayRunStore.getState().drafts[SESSION]!.stages;
    useRelayRunStore.getState().updateStage(SESSION, stages[1]!.id, {
      agentId: "gemini",
      role: "synthesizer",
      timeoutMs: 60_000,
    });
    const after = useRelayRunStore.getState().drafts[SESSION]!.stages;
    expect(after[0]).toEqual(stages[0]);
    expect(after[1]!.agentId).toBe("gemini");
    expect(after[1]!.role).toBe("synthesizer");
    expect(after[1]!.timeoutMs).toBe(60_000);
  });

  test("agent 列表晚到时回填接力草稿，已编辑过的不动", () => {
    const agents: RelayAgentOption[] = [
      { agentId: "codex", label: "Codex", available: true },
      { agentId: "kimi", label: "Kimi", available: true },
    ];
    const drafts = {
      relayBlank: { mode: "relay" as const, maxReviewRounds: 2, stages: [draft({ id: "a", agentId: "" }), draft({ id: "b", agentId: "" })] },
      relayPicked: { mode: "relay" as const, maxReviewRounds: 2, stages: [draft({ id: "c", agentId: "gemini" }), draft({ id: "d", agentId: "" })] },
      solo: { mode: "solo" as const, maxReviewRounds: 2, stages: [draft({ id: "e", agentId: "" }), draft({ id: "f", agentId: "" })] },
    };
    const seeded = seedBlankDrafts(drafts, agents);
    expect(seeded.relayBlank.stages.map((stage) => stage.agentId)).toEqual(["codex", "kimi"]);
    expect(seeded.relayPicked).toBe(drafts.relayPicked);
    expect(seeded.solo).toBe(drafts.solo);
    expect(seedBlankDrafts(drafts, [])).toBe(drafts);
  });

  test("start：棒次不足时直接拒绝，不写 activeRunId", async () => {
    useRelayRunStore.getState().setMode(SESSION, "relay");
    const stages = useRelayRunStore.getState().drafts[SESSION]!.stages;
    useRelayRunStore.getState().removeStage(SESSION, stages[1]!.id);

    const started = await useRelayRunStore.getState().start(SESSION, "ws", "写一个脚本");
    expect(started).toBe(false);
    expect(useRelayRunStore.getState().startErrors[SESSION]).toBe("relay_run.need_two_stages");
    expect(useRelayRunStore.getState().activeRunId[SESSION]).toBeUndefined();
  });

  test("start：缺任务文本时给出对应原因", async () => {
    useRelayRunStore.getState().setMode(SESSION, "relay");
    const started = await useRelayRunStore.getState().start(SESSION, "ws", "   ");
    expect(started).toBe(false);
    expect(useRelayRunStore.getState().startErrors[SESSION]).toBe("relay_run.need_task");
  });

  test("refresh 拉到终态 run 后写入快照并可停止轮询", async () => {
    const run: RelayRun = {
      id: "relay_done",
      workspaceId: "ws",
      sessionId: SESSION,
      cwd: "/tmp/ws",
      taskPrompt: "写一个脚本",
      status: "completed",
      stages: [
        stage({ index: 0, status: "completed", startedAt: 1, finishedAt: 2, outputTail: "写好了" }),
        stage({ index: 1, agentId: "claude-code", status: "completed", startedAt: 2, finishedAt: 3 }),
      ],
      createdAt: 1,
      updatedAt: 3,
      finishedAt: 3,
    };
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ run }), { headers: { "Content-Type": "application/json" } })) as typeof fetch;
    try {
      await useRelayRunStore.getState().refresh(run.id);
    } finally {
      globalThis.fetch = previousFetch;
    }
    expect(useRelayRunStore.getState().runs[run.id]?.status).toBe("completed");
    expect(useRelayRunStore.getState().runs[run.id]?.stages.length).toBe(2);
  });
});
