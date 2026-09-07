import { describe, expect, test } from "bun:test";

import type { WorkspaceSnapshot } from "../agent-team/relay-execution.js";
import {
  executeRelayRun,
  resolveRelayGate,
  type RelayStagePort,
} from "./runner.js";
import { RELAY_MAX_STAGE_RECORDS, type RelayRun, type RelayStageRecord } from "./types.js";

class MemoryStore {
  readonly runs = new Map<string, RelayRun>();

  get(id: string): RelayRun | null {
    const run = this.runs.get(id);
    return run ? structuredClone(run) : null;
  }

  save(run: RelayRun): void {
    this.runs.set(run.id, structuredClone(run));
  }
}

/** 发起时的一棒规格（与路由落盘形状一致：index/slot 同值、round 从 1 起） */
type StageSeed = {
  agentId: string;
  role?: RelayStageRecord["role"];
  requireApproval?: boolean;
};

function makeStages(seeds: StageSeed[]): RelayStageRecord[] {
  return seeds.map((seed, index) => ({
    agentId: seed.agentId,
    ...(seed.role ? { role: seed.role } : {}),
    ...(seed.requireApproval ? { requireApproval: true } : {}),
    index,
    slot: index,
    round: 1,
    status: "pending",
    startedAt: null,
    finishedAt: null,
    handoff: "",
    outputTail: "",
  }));
}

function makeRun(overrides: Partial<RelayRun> = {}): RelayRun {
  const stages = makeStages([
    { agentId: "writer" },
    { agentId: "checker" },
    { agentId: "finisher" },
  ]);
  return {
    id: "relay_test",
    workspaceId: "ws1",
    sessionId: "ses_1",
    cwd: "/tmp/workspace",
    taskPrompt: "把数据整理成周报",
    status: "running",
    stages,
    createdAt: 1,
    updatedAt: 1,
    finishedAt: null,
    ...overrides,
  };
}

/** 可控的工作区：端口执行时把"该棒新建的文件"标脏，快照据此返回 */
function makeWorkspace() {
  let dirty: WorkspaceSnapshot["entries"] = {};
  const snapshot = (): WorkspaceSnapshot => ({ repoKind: "git", entries: dirty, truncated: false });
  const addFile = (path: string) => {
    dirty = { ...dirty, [path]: { status: "??", size: 12, mtimeMs: 1 } };
  };
  return { snapshot, addFile };
}

interface PortOptions {
  available?: (agentId: string) => boolean;
  onStage?: (agentId: string, prompt: string) => void;
  failOn?: (agentId: string) => boolean;
  cancelDuring?: (agentId: string) => void;
  /** 该 agent 第 n 次被调用时交出什么正文（回炉测试靠它让审查者第一轮不通过、第二轮通过） */
  output?: (agentId: string, call: number) => string;
}

function makePort(options: PortOptions = {}) {
  const prompts: Array<{ agentId: string; prompt: string }> = [];
  const calls: string[] = [];
  const callCount = new Map<string, number>();
  const port: RelayStagePort = {
    async isAvailable(agentId) {
      return options.available?.(agentId) ?? true;
    },
    async runStage({ agentId, prompt, workspaceId, sessionId }) {
      calls.push(agentId);
      prompts.push({ agentId, prompt });
      callCount.set(agentId, (callCount.get(agentId) ?? 0) + 1);
      options.onStage?.(agentId, prompt);
      options.cancelDuring?.(agentId);
      if (options.failOn?.(agentId)) return { ok: false, error: `${agentId} 跑挂了` };
      void workspaceId;
      void sessionId;
      return { ok: true };
    },
    readStageOutput({ agentId }) {
      const call = callCount.get(agentId) ?? 1;
      return options.output?.(agentId, call) ?? `${agentId} 的结论`;
    },
  };
  return { port, prompts, calls };
}

describe("relay-runs.runner", () => {
  test("三棒顺序接力：每棒拿到上一棒的实际改动，全链完成后落盘", async () => {
    const store = new MemoryStore();
    const workspace = makeWorkspace();
    const run = makeRun();
    store.save(run);
    const { port, prompts, calls } = makePort({
      onStage: (agentId) => workspace.addFile(`note-${agentId}.md`),
    });

    const final = await executeRelayRun({ store, port, snapshot: workspace.snapshot, now: () => 100 }, run.id);

    expect(calls).toEqual(["writer", "checker", "finisher"]);
    expect(final?.status).toBe("completed");
    expect(final?.finishedAt).toBe(100);
    expect(final?.stages.map((s) => s.status)).toEqual(["completed", "completed", "completed"]);
    expect(final?.stages.every((s) => s.outputTail.includes("的结论"))).toBe(true);

    // 首棒只拿到原始任务
    expect(prompts[0]?.prompt).toBe("把数据整理成周报");
    // 第二棒必须看到第一棒新建的文件，而不是只看到它说了什么
    expect(prompts[1]?.prompt).toContain("- [added] note-writer.md");
    expect(prompts[1]?.prompt).toContain("writer 的结论");
    expect(prompts[1]?.prompt).toContain("第 2/3 棒");
    expect(prompts[2]?.prompt).toContain("- [added] note-checker.md");
    // 未指定角色时按执行者要求，不给审查指令
    expect(prompts[2]?.prompt).toContain("继续完成任务");

    const persisted = store.get(run.id);
    expect(persisted?.status).toBe("completed");
    // 每棒只记自己造成的改动；下一棒的交接引用它（已由 prompts 断言）
    expect(persisted?.stages[0]?.changes?.changes.map((c) => c.path)).toContain("note-writer.md");
    expect(persisted?.stages[1]?.changes?.changes.map((c) => c.path)).toContain("note-checker.md");
    expect(persisted?.stages[2]?.handoff).toContain("note-checker.md");
  });

  test("审查角色拿到「只审查不改文件」的交接指令", async () => {
    const store = new MemoryStore();
    const workspace = makeWorkspace();
    const run = makeRun();
    run.stages[1]!.role = "reviewer";
    store.save(run);
    const { port, prompts } = makePort({
      onStage: (agentId) => workspace.addFile(`${agentId}.out`),
    });

    await executeRelayRun({ store, port, snapshot: workspace.snapshot }, run.id);

    expect(prompts[1]?.prompt).toContain("角色=审查者");
    expect(prompts[1]?.prompt).toContain("只审查，不修改任何文件");
  });

  test("某一棒不可用：立即停链，后续棒保持 pending", async () => {
    const store = new MemoryStore();
    const workspace = makeWorkspace();
    const run = makeRun();
    store.save(run);
    const { port, calls } = makePort({ available: (id) => id !== "checker" });

    const final = await executeRelayRun({ store, port, snapshot: workspace.snapshot }, run.id);

    expect(calls).toEqual(["writer"]);
    expect(final?.status).toBe("failed");
    expect(final?.stages.map((s) => s.status)).toEqual(["completed", "failed", "pending"]);
    expect(final?.stages[1]?.error).toContain("不可用");
  });

  test("某一棒执行失败：停链且不把后续棒拖进执行", async () => {
    const store = new MemoryStore();
    const workspace = makeWorkspace();
    const run = makeRun();
    store.save(run);
    const { port, calls } = makePort({
      failOn: (id) => id === "checker",
      onStage: (agentId) => workspace.addFile(`${agentId}.out`),
    });

    const final = await executeRelayRun({ store, port, snapshot: workspace.snapshot }, run.id);

    expect(calls).toEqual(["writer", "checker"]);
    expect(final?.status).toBe("failed");
    expect(final?.stages.map((s) => s.status)).toEqual(["completed", "failed", "pending"]);
    expect(final?.stages[1]?.error).toBe("checker 跑挂了");
    expect(store.get(run.id)?.status).toBe("failed");
  });

  test("取消落在某一棒执行期间：该棒标记 cancelled，剩余棒不再执行", async () => {
    const store = new MemoryStore();
    const workspace = makeWorkspace();
    const run = makeRun();
    store.save(run);
    const { port, calls } = makePort({
      onStage: (agentId) => workspace.addFile(`${agentId}.out`),
      // 模拟取消接口在第一棒执行期间把状态写成 cancelled
      cancelDuring: (agentId) => {
        if (agentId !== "writer") return;
        const current = store.get(run.id);
        if (!current) return;
        current.status = "cancelled";
        store.save(current);
      },
    });

    const final = await executeRelayRun({ store, port, snapshot: workspace.snapshot }, run.id);

    expect(calls).toEqual(["writer"]);
    expect(final?.status).toBe("cancelled");
    expect(final?.stages.map((s) => s.status)).toEqual(["cancelled", "cancelled", "cancelled"]);
  });

  test("run 不存在时返回 null，不抛", async () => {
    const store = new MemoryStore();
    const { port } = makePort();
    expect(await executeRelayRun({ store, port }, "missing")).toBeNull();
  });

  test("端口回报的原生会话信息落进完成的棒次（时间线证据链）", async () => {
    const store = new MemoryStore();
    const run = makeRun();
    store.save(run);
    const port: RelayStagePort = {
      async isAvailable() {
        return true;
      },
      async runStage() {
        return { ok: true };
      },
      readStageOutput({ agentId }) {
        return `${agentId} 的结论`;
      },
      readStageSessionInfo({ agentId }) {
        return agentId === "checker"
          ? { nativeSessionId: "sess_checker", resumed: true }
          : { nativeSessionId: "sess_first", resumed: false };
      },
    };
    const final = await executeRelayRun(
      { store, port, snapshot: () => ({ repoKind: "unavailable", entries: {}, truncated: false }) },
      run.id,
    );
    expect(final?.status).toBe("completed");
    const writer = final?.stages[0];
    expect(writer?.nativeSessionId).toBe("sess_first");
    expect(writer?.resumed).toBe(false);
    const checker = final?.stages[1];
    expect(checker?.nativeSessionId).toBe("sess_checker");
    expect(checker?.resumed).toBe(true);
  });
});

const REVIEW_FAIL = "改动方向对，但有必须修的问题：\n- report.md:4 高：合计漏了税\n- report.md:9 中：日期用了 UTC";
const REVIEW_PASS = "改动符合任务，口径与来源都对。\nPASS";
const CLEAN_SNAPSHOT = () => ({ repoKind: "git" as const, entries: {}, truncated: false });

/** 审查者第 failCalls 轮起改为通过（回炉测试用） */
function reviewOutput(failCalls: number) {
  return (agentId: string, call: number) =>
    agentId === "checker" ? (call > failCalls ? REVIEW_PASS : REVIEW_FAIL) : `${agentId} 的结论`;
}

function reviewRun(extra: Partial<RelayRun> = {}): RelayRun {
  return makeRun({
    stages: makeStages([{ agentId: "writer" }, { agentId: "checker", role: "reviewer" }]),
    maxReviewRounds: 2,
    ...extra,
  });
}

describe("relay-runs.runner review 回炉", () => {
  test("审查未通过 → 自动回炉：第 2 轮执行棒的 prompt 带第 1 轮的问题清单", async () => {
    const store = new MemoryStore();
    const workspace = makeWorkspace();
    const run = reviewRun();
    store.save(run);
    const { port, prompts, calls } = makePort({
      output: reviewOutput(1),
      onStage: (agentId) => workspace.addFile(`${agentId}.out`),
    });

    const final = await executeRelayRun({ store, port, snapshot: workspace.snapshot }, run.id);

    expect(calls).toEqual(["writer", "checker", "writer", "checker"]);
    expect(final?.status).toBe("completed");
    // 回炉记录复用同一 slot，轮次记在 round 上；index 只是重排后的数组下标
    expect(final?.stages.map((s) => s.slot)).toEqual([0, 1, 0, 1]);
    expect(final?.stages.map((s) => s.round)).toEqual([1, 1, 2, 2]);
    expect(final?.stages.map((s) => s.status)).toEqual(["completed", "completed", "completed", "completed"]);

    const retry = final?.stages[2];
    expect(retry?.handoff).toContain("report.md:4 高：合计漏了税");
    expect(retry?.handoff).toContain("report.md:9 中：日期用了 UTC");
    expect(retry?.handoff).toContain("第 1/2 棒，agent=writer，角色=执行者，第 2 轮重做");
    // 棒号仍按发起时的棒数算，回炉不能把"第 2 棒"变成"第 4 棒"
    expect(retry?.handoff).not.toContain("第 3/4 棒");

    expect(final?.stages[1]?.verdict).toBe("fail");
    expect(final?.stages[1]?.reviewIssues?.[0]).toContain("合计漏了税");
    expect(final?.stages[3]?.verdict).toBe("pass");
    expect(final?.stages[3]?.reviewIssues).toEqual([]);
    expect(prompts[3]?.prompt).toContain("第 2/2 棒，agent=checker，角色=审查者，第 2 轮重做");
  });

  test("审查通过时不产生任何回炉记录", async () => {
    const store = new MemoryStore();
    const run = reviewRun();
    store.save(run);
    const { port, calls } = makePort({ output: reviewOutput(0) });

    const final = await executeRelayRun({ store, port, snapshot: CLEAN_SNAPSHOT }, run.id);

    expect(calls).toEqual(["writer", "checker"]);
    expect(final?.stages.length).toBe(2);
    expect(final?.status).toBe("completed");
    expect(final?.gate ?? null).toBeNull();
  });

  test("回炉到上限仍不通过：收敛为 awaiting_review，不判失败也不拖后续棒下水", async () => {
    const store = new MemoryStore();
    const run = reviewRun({
      stages: makeStages([
        { agentId: "writer" },
        { agentId: "checker", role: "reviewer" },
        { agentId: "finisher" },
      ]),
      maxReviewRounds: 2,
    });
    store.save(run);
    const { port, calls } = makePort({ output: () => REVIEW_FAIL });

    const final = await executeRelayRun({ store, port, snapshot: CLEAN_SNAPSHOT }, run.id);

    expect(calls).toEqual(["writer", "checker", "writer", "checker"]);
    expect(final?.status).toBe("awaiting_review");
    expect(final?.finishedAt).toBeNull();
    expect(final?.stages[4]?.status).toBe("pending");
    expect(final?.gate).toMatchObject({
      kind: "review_loop",
      stageIndex: 3,
      agentId: "checker",
      round: 2,
    });
    expect(final?.gate?.reason).toContain("上限 2 轮");
    expect(final?.gate?.issues?.[0]).toContain("合计漏了税");
    expect(store.get(run.id)?.status).toBe("awaiting_review");
  });

  test("maxReviewRounds=1：不回炉，第一次未通过就交人工", async () => {
    const store = new MemoryStore();
    const run = reviewRun({ maxReviewRounds: 1 });
    store.save(run);
    const { port, calls } = makePort({ output: () => REVIEW_FAIL });

    const final = await executeRelayRun({ store, port, snapshot: CLEAN_SNAPSHOT }, run.id);

    expect(calls).toEqual(["writer", "checker"]);
    expect(final?.status).toBe("awaiting_review");
    expect(final?.gate?.round).toBe(1);
    expect(final?.gate?.reason).toContain("已关闭自动回炉");
  });

  test("闸门上 approve：接受当前结果，从停下的地方跑完剩余棒次", async () => {
    const store = new MemoryStore();
    const run = reviewRun({
      stages: makeStages([
        { agentId: "writer" },
        { agentId: "checker", role: "reviewer" },
        { agentId: "finisher" },
      ]),
    });
    store.save(run);
    const { port, calls } = makePort({ output: () => REVIEW_FAIL });
    const deps = { store, port, snapshot: CLEAN_SNAPSHOT };

    await executeRelayRun(deps, run.id);
    expect(calls).toEqual(["writer", "checker", "writer", "checker"]);

    const parked = store.get(run.id);
    expect(parked?.status).toBe("awaiting_review");
    const approved = resolveRelayGate(parked!, { action: "approve" });
    expect(approved?.gate).toBeNull();
    expect(approved?.status).toBe("running");
    store.save(approved!);

    const final = await executeRelayRun(deps, run.id);
    // approve 不重跑任何已完成的棒，只是放行
    expect(calls).toEqual(["writer", "checker", "writer", "checker", "finisher"]);
    expect(final?.status).toBe("completed");
    expect(final?.stages[4]?.status).toBe("completed");
  });

  test("闸门上 revise：追加一轮回炉并把人工反馈原样写进重做那棒的 prompt", async () => {
    const store = new MemoryStore();
    const run = reviewRun();
    store.save(run);
    const { port, calls } = makePort({ output: () => REVIEW_FAIL });
    const deps = { store, port, snapshot: CLEAN_SNAPSHOT };

    await executeRelayRun(deps, run.id);
    expect(store.get(run.id)?.stages.length).toBe(4);
    const revised = resolveRelayGate(store.get(run.id)!, { action: "revise", feedback: "合计要按税后口径重算" });
    expect(revised?.status).toBe("running");
    store.save(revised!);

    const final = await executeRelayRun(deps, run.id);
    expect(calls).toEqual(["writer", "checker", "writer", "checker", "writer", "checker"]);
    const redo = final?.stages[4];
    expect(redo?.slot).toBe(0);
    expect(redo?.round).toBe(3);
    expect(redo?.humanFeedback).toBe("合计要按税后口径重算");
    expect(redo?.handoff).toContain("## 人工反馈（必须先处理）\n合计要按税后口径重算");
    // 人工发起的重做不受 maxReviewRounds 限制；它不通过时仍回到同一个闸上
    expect(final?.status).toBe("awaiting_review");
    expect(final?.gate?.round).toBe(3);
  });

  test("记录数到上限时不再插回炉棒，改由人工决定", () => {
    const filler = Array.from({ length: RELAY_MAX_STAGE_RECORDS - 2 }, (_, i) => ({
      ...makeStages([{ agentId: `filler${i}` }])[0]!,
      index: i + 2,
      slot: i + 2,
      status: "completed" as const,
    }));
    const run = reviewRun({ stages: [...makeStages([{ agentId: "writer" }, { agentId: "checker", role: "reviewer" }]), ...filler] });
    run.status = "awaiting_review";
    run.gate = {
      kind: "review_loop",
      stageIndex: 1,
      agentId: "checker",
      round: 2,
      reason: "审查未通过",
      issues: ["- a.ts:1 高：缺断言"],
      createdAt: 10,
    };
    expect(run.stages.length).toBe(RELAY_MAX_STAGE_RECORDS);

    const resolved = resolveRelayGate(run, { action: "revise", feedback: "再试一次" });
    expect(resolved?.status).toBe("awaiting_review");
    expect(resolved?.stages.length).toBe(RELAY_MAX_STAGE_RECORDS);
    expect(resolved?.gate?.reason).toContain(`${RELAY_MAX_STAGE_RECORDS} 条上限`);
  });

  test("没有待决闸门时 resolve 返回 null", () => {
    expect(resolveRelayGate(reviewRun(), { action: "approve" })).toBeNull();
  });
});

describe("relay-runs.runner 人工闸（plan → 确认 → act）", () => {
  function gatedRun(): RelayRun {
    return makeRun({
      stages: makeStages([
        { agentId: "planner", requireApproval: true },
        { agentId: "worker" },
      ]),
    });
  }

  test("标了 requireApproval 的棒完成后停下，下一棒绝不开跑", async () => {
    const store = new MemoryStore();
    const run = gatedRun();
    store.save(run);
    const { port, prompts, calls } = makePort();

    const final = await executeRelayRun({ store, port, snapshot: CLEAN_SNAPSHOT }, run.id);

    expect(calls).toEqual(["planner"]);
    expect(prompts[0]?.prompt).toBe("把数据整理成周报");
    expect(final?.status).toBe("awaiting_review");
    expect(final?.stages[0]?.status).toBe("completed");
    expect(final?.stages[1]?.status).toBe("pending");
    expect(final?.gate).toMatchObject({ kind: "stage_approval", stageIndex: 0, agentId: "planner", round: 1 });
    expect(final?.gate?.reason).toContain("需要人工确认");
  });

  test("确认通过后 act 才跑，整串接力完成", async () => {
    const store = new MemoryStore();
    const run = gatedRun();
    store.save(run);
    const { port, prompts, calls } = makePort();
    const deps = { store, port, snapshot: CLEAN_SNAPSHOT };

    await executeRelayRun(deps, run.id);
    const approved = resolveRelayGate(store.get(run.id)!, { action: "approve" });
    store.save(approved!);
    const final = await executeRelayRun(deps, run.id);

    expect(calls).toEqual(["planner", "worker"]);
    expect(final?.status).toBe("completed");
    // act 拿到 plan 那一棒的结论作为上一棒输出（交接契约不变）
    expect(prompts[1]?.prompt).toContain("planner 的结论");
    expect(prompts[1]?.prompt).toContain("第 2/2 棒");
  });

  test("确认被驳回（revise + 反馈）：重做的是被闸住那一棒本身", async () => {
    const store = new MemoryStore();
    const run = gatedRun();
    store.save(run);
    const { port, prompts, calls } = makePort();
    const deps = { store, port, snapshot: CLEAN_SNAPSHOT };

    await executeRelayRun(deps, run.id);
    const revised = resolveRelayGate(store.get(run.id)!, { action: "revise", feedback: "计划里缺了回滚步骤" });
    store.save(revised!);
    const final = await executeRelayRun(deps, run.id);

    expect(calls).toEqual(["planner", "planner"]);
    expect(prompts[1]?.prompt).toContain("## 人工反馈（必须先处理）\n计划里缺了回滚步骤");
    expect(final?.status).toBe("awaiting_review");
    expect(final?.stages[1]?.slot).toBe(0);
    expect(final?.stages[1]?.round).toBe(2);
    expect(final?.stages[2]?.status).toBe("pending");
    expect(final?.gate?.round).toBe(2);
  });
});
