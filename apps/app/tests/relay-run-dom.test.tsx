/** @jsxImportSource react */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  RelayModeToggle,
  RelayStageEditor,
} from "../src/react-app/domains/session/relay-run/relay-run-controls";
import { RelayRunPanel } from "../src/react-app/domains/session/relay-run/relay-run-timeline";
import type {
  RelayAgentOption,
  RelayRun,
  RelayStageDraft,
  RelayStageRecord,
} from "../src/react-app/domains/session/relay-run/relay-run";

const noop = () => {};

function run(status: RelayRun["status"], stages: RelayStageRecord[], extra: Partial<RelayRun> = {}): RelayRun {
  return {
    id: `relay_${status}`,
    workspaceId: "ws",
    sessionId: "s",
    cwd: "/tmp/ws",
    taskPrompt: "把周报模板改造成双周制",
    status,
    stages,
    createdAt: 1,
    updatedAt: 2,
    finishedAt: status === "running" || status === "awaiting_review" ? null : 3,
    ...extra,
  };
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

function draftStage(id: string, overrides: Partial<RelayStageDraft> = {}): RelayStageDraft {
  return { id, agentId: "codex", role: "primary", timeoutMs: 300_000, requireApproval: false, ...overrides };
}

const AGENTS: RelayAgentOption[] = [
  { agentId: "codex", label: "Codex", available: true },
  { agentId: "claude-code", label: "Claude Code", available: true },
  { agentId: "aider", label: "Aider", available: false },
];

describe("RelayRunPanel", () => {
  test("running：进行中 + 每棒状态 + 改动摘要 + 耗时 + 停止入口", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop} onResolveGate={noop} gateError={null}
        run={run("running", [
          stage({
            status: "completed",
            startedAt: 1_000,
            finishedAt: 9_000,
            changes: {
              repoKind: "git",
              truncated: false,
              changes: [
                { path: "周报模板.md", kind: "modified" },
                { path: "docs/twoweek.md", kind: "added" },
              ],
            },
          }),
          stage({ index: 1, agentId: "claude-code", role: "reviewer", status: "running", startedAt: 10_000 }),
          stage({ index: 2, agentId: "gemini", role: "synthesizer", status: "pending" }),
        ])}
      />,
    );

    expect(markup).toContain('data-relay-run-status="running"');
    expect(markup).toContain(">Running<");
    expect(markup).toContain("把周报模板改造成双周制");
    expect(markup).toContain('data-relay-stage-status="completed"');
    expect(markup).toContain('data-relay-stage-status="running"');
    expect(markup).toContain('data-relay-stage-status="pending"');
    expect(markup).toContain("claude-code");
    expect(markup).toContain("Reviewer");
    expect(markup).toContain("Synthesizer");
    expect(markup).toContain("modified 周报模板.md +1");
    expect(markup).toContain(">8.0s<");
    // 进行中的第二棒已跑 2s（now=12000, startedAt=10000），未开始的棒没有耗时
    expect(markup).toContain(">2.0s<");
    expect(markup).toContain(">—<");
    expect(markup).toContain("Stop relay");
  });

  test("completed：没有停止入口，交接包与输出折叠在按钮后", () => {
    const stages = [
      stage({ status: "completed", startedAt: 1, finishedAt: 2, outputTail: "写完了 A 方案" }),
      stage({
        index: 1,
        agentId: "claude-code",
        role: "reviewer",
        status: "completed",
        startedAt: 2,
        finishedAt: 6,
        handoff: "## 上一棒（codex）的结论\n写完了 A 方案",
        outputTail: "PASS",
      }),
    ];
    const collapsed = renderToStaticMarkup(
      <RelayRunPanel now={12_000} onCancel={noop} onResolveGate={noop} gateError={null} run={run("completed", stages)} />,
    );
    expect(collapsed).toContain('data-relay-run-status="completed"');
    expect(collapsed).toContain(">Completed<");
    expect(collapsed).not.toContain("Stop relay");
    expect(collapsed).toContain("Show handoff &amp; output");
    expect(collapsed).not.toContain("PASS");

    const expanded = renderToStaticMarkup(
      <RelayRunPanel now={12_000} onCancel={noop} onResolveGate={noop} gateError={null} expandStages run={run("completed", stages)} />,
    );
    expect(expanded).toContain("Hide handoff &amp; output");
    expect(expanded).toContain("## 上一棒（codex）的结论");
    expect(expanded).toContain(">PASS<");
  });

  test("cancelled：被中断的棒与未跑的棒都标出，错误文本可见", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop} onResolveGate={noop} gateError={null}
        run={run("cancelled", [
          stage({ status: "completed", startedAt: 1, finishedAt: 2 }),
          stage({ index: 1, agentId: "kimi", status: "cancelled", startedAt: 3, finishedAt: 4, error: "aborted by user" }),
          stage({ index: 2, agentId: "gemini", status: "cancelled" }),
        ])}
      />,
    );
    expect(markup).toContain('data-relay-run-status="cancelled"');
    expect(markup).toContain("aborted by user");
    expect(markup.match(/data-relay-stage-status="cancelled"/g)?.length).toBe(2);
  });

  test("failed：失败棒带原因，后续棒停在等待", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop} onResolveGate={noop} gateError={null}
        run={run("failed", [
          stage({ status: "failed", startedAt: 1, finishedAt: 90_001, error: "prompt timeout" }),
          stage({ index: 1, agentId: "claude-code", status: "pending" }),
        ])}
      />,
    );
    expect(markup).toContain('data-relay-run-status="failed"');
    expect(markup).toContain("prompt timeout");
    expect(markup).toContain("Waiting");
    expect(markup).toContain("1m30s");
  });

  test("会话续用徽标 + 只给跑过的棒提供线程入口（跨 agent 会话获取）", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop} onResolveGate={noop} gateError={null}
        run={run("completed", [
          stage({ status: "completed", startedAt: 1, finishedAt: 2, nativeSessionId: "sess_a", resumed: true }),
          stage({
            index: 1,
            agentId: "claude-code",
            status: "completed",
            startedAt: 2,
            finishedAt: 3,
            nativeSessionId: "sess_b",
            resumed: false,
          }),
          stage({ index: 2, agentId: "kimi", status: "pending" }),
        ])}
      />,
    );
    expect(markup).toContain("Resumed session");
    expect(markup).toContain("data-relay-stage-resumed");
    expect(markup).toContain("New session");
    // completed 两棒有线程入口；没跑过的 pending 棒不给（点了只会开空抽屉）
    expect(markup.match(/data-relay-view-thread/g)?.length).toBe(2);
  });

  test("停在人工闸上：理由 + 问题清单 + 继续/按反馈重做/取消，重做在没反馈时禁用", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop} onResolveGate={noop} gateError={null}
        run={run(
          "awaiting_review",
          [
            stage({ status: "completed", startedAt: 1, finishedAt: 2 }),
            stage({
              index: 1,
              agentId: "claude-code",
              role: "reviewer",
              status: "completed",
              startedAt: 2,
              finishedAt: 6,
              verdict: "fail",
              reviewIssues: ["report.md:4 高：合计漏了税", "report.md:9 中：日期用了 UTC"],
            }),
            stage({ index: 2, agentId: "gemini", status: "pending" }),
          ],
          {
            gate: {
              kind: "review_loop",
              stageIndex: 1,
              agentId: "claude-code",
              round: 2,
              reason: "审查未通过：已自动回炉 1 轮（上限 2 轮）仍未收敛，等你决定",
              issues: ["report.md:4 高：合计漏了税", "report.md:9 中：日期用了 UTC"],
              createdAt: 7,
            },
          },
        )}
      />,
    );
    expect(markup).toContain('data-relay-run-status="awaiting_review"');
    expect(markup).toContain("Waiting for you");
    expect(markup).toContain('data-relay-gate="review_loop"');
    expect(markup).toContain("Review not passed");
    expect(markup).toContain("已自动回炉 1 轮");
    expect(markup).toContain("report.md:4 高：合计漏了税");
    expect(markup).toContain("Round 2");
    expect(markup).toContain("Accept and continue");
    expect(markup).toContain("Redo with feedback");
    // 反馈为空时重做按钮禁用（没有反馈就等于没有说清要改什么）
    const revise = markup
      .match(/<button[^>]*data-relay-gate-revise[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(revise).toContain("disabled=\"\"");
    // 停在闸上时头部不再给停止入口，取消走闸门自己的动作
    expect(markup).not.toContain("Stop relay");
    expect(markup).toContain("Cancel this relay");
    expect(markup).toContain("data-relay-gate-feedback");
  });

  test("闸门决策失败时把原因留在面板上", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop}
        onResolveGate={noop}
        gateError="relay_run_not_awaiting_review"
        run={run("awaiting_review", [stage({ status: "completed", startedAt: 1, finishedAt: 2 })], {
          gate: {
            kind: "stage_approval",
            stageIndex: 0,
            agentId: "codex",
            round: 1,
            reason: "第 1 棒 codex 已完成，按设置需要人工确认后才继续下一棒",
            createdAt: 3,
          },
        })}
      />,
    );
    expect(markup).toContain('data-relay-gate="stage_approval"');
    expect(markup).toContain("Needs your OK");
    expect(markup).toContain('data-relay-gate-error="true">relay_run_not_awaiting_review<');
  });

  test("回炉记录沿用被重做那棒的编号，并标出轮次与审查判定", () => {
    const markup = renderToStaticMarkup(
      <RelayRunPanel
        now={12_000}
        onCancel={noop} onResolveGate={noop} gateError={null}
        run={run("completed", [
          stage({ slot: 0, round: 1, status: "completed", startedAt: 1, finishedAt: 2 }),
          stage({ index: 1, slot: 1, round: 1, agentId: "claude-code", role: "reviewer", status: "completed", startedAt: 2, finishedAt: 6, verdict: "fail" }),
          stage({ index: 2, slot: 0, round: 2, status: "completed", startedAt: 6, finishedAt: 9, humanFeedback: "合计要按税后口径重算" }),
          stage({ index: 3, slot: 1, round: 2, agentId: "claude-code", role: "reviewer", status: "completed", startedAt: 9, finishedAt: 12, verdict: "pass" }),
        ])}
      />,
    );
    expect(markup).toContain('data-relay-stage-round="2"');
    expect(markup.match(/data-relay-stage-retry/g)?.length).toBe(2);
    expect(markup).toContain('data-relay-stage-verdict="fail"');
    expect(markup).toContain('data-relay-stage-verdict="pass"');
    expect(markup).toContain("Not passed");
    expect(markup).toContain("Passed");
    // 4 条记录只有 2 个棒号：回炉记录顶的是被重做那棒的号
    const numbers = [...markup.matchAll(/<span class="shrink-0 text-gray-10">(\d+)<\/span>/g)].map((m) => m[1]);
    expect(numbers).toEqual(["1", "2", "1", "2"]);
  });
});

describe("RelayModeToggle", () => {
  test("solo 态：单跑被按下，仍能看到接力选项", () => {
    const markup = renderToStaticMarkup(<RelayModeToggle mode="solo" onModeChange={noop} />);
    expect(markup).toContain('data-relay-mode="solo"');
    expect(markup).toContain(">Solo</button>");
    expect(markup).toContain(">Relay</button>");
    expect(markup).toContain('aria-pressed="true"');
    expect(markup.match(/aria-pressed="true"/g)?.length).toBe(1);
  });

  test("relay 态：接力被按下且 disabled 透传", () => {
    const markup = renderToStaticMarkup(<RelayModeToggle mode="relay" onModeChange={noop} disabled />);
    expect(markup).toContain('data-relay-mode="relay"');
    expect(markup.match(/disabled=""/g)?.length).toBe(2);
  });
});

/** 取每个「删除这棒」按钮自己的标签串，避免跨按钮误匹配 */
function removeButtons(markup: string): string[] {
  return [...markup.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
    .map((match) => match[0])
    .filter((tag) => tag.includes('aria-label="Remove this stage"'));
}

describe("RelayStageEditor", () => {
  test("每棒可选 agent/角色/超时，未安装的候选标出来", () => {
    const markup = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a"), draftStage("b", { agentId: "aider", role: "reviewer", timeoutMs: 60_000 })]}
        agents={AGENTS}
        loading={false}
        error={null}
        blockReason={null}
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(markup).toContain('data-relay-stage="0"');
    expect(markup).toContain('data-relay-stage="1"');
    expect(markup).toContain("2/6");
    expect(markup).toContain("Aider · not installed");
    expect(markup).toContain(">1m<");
    expect(markup).toContain(">5m<");
    expect(markup).toContain("Add a stage");
    expect(markup).toContain("Each stage receives");
  });

  test("装了但本机跑不完一棒的候选：下拉标出来，发起闸给的是这条原因而不是「未安装」", () => {
    const markup = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a"), draftStage("b", { agentId: "gemini", role: "reviewer" })]}
        agents={[...AGENTS, { agentId: "gemini", label: "Gemini CLI", available: true, relayUnsupported: true }]}
        loading={false}
        error={null}
        blockReason="relay_run.need_usable_agent"
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(markup).toContain("Gemini CLI · cannot finish a stage here");
    expect(markup).toContain('data-relay-block-reason="relay_run.need_usable_agent"');
    expect(markup).toContain("Swap any stage whose agent cannot finish a run");
    // 未安装与跑不完是两条不同的原因，不能糊成一句
    expect(markup).toContain("Aider · not installed");
  });

  test("两棒时删除按钮禁用（接力至少两棒），三棒起可删", () => {
    const two = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a"), draftStage("b")]}
        agents={AGENTS}
        loading={false}
        error={null}
        blockReason={null}
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(removeButtons(two).length).toBe(2);
    expect(removeButtons(two).every((tag) => tag.includes("disabled=\"\""))).toBe(true);

    const three = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a"), draftStage("b"), draftStage("c")]}
        agents={AGENTS}
        loading={false}
        error={null}
        blockReason={null}
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(removeButtons(three).length).toBe(3);
    expect(removeButtons(three).some((tag) => tag.includes("disabled=\"\""))).toBe(false);
  });

  test("发起闸不通过时给出原因而不是让按钮装作能跑", () => {
    const markup = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a", { agentId: "" }), draftStage("b", { agentId: "" })]}
        agents={AGENTS}
        loading={false}
        error={null}
        blockReason="relay_run.need_agent"
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(markup).toContain('data-relay-block-reason="relay_run.need_agent"');
    expect(markup).toContain("Pick an agent for every stage.");
    expect(markup).toContain("Choose an agent");
  });

  test("agent 探测中/失败：占位与重试入口", () => {
    const loading = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a"), draftStage("b")]}
        agents={[]}
        loading
        error={null}
        blockReason={null}
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(loading).toContain("Detecting installed agents");

    const failed = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a"), draftStage("b")]}
        agents={[]}
        loading={false}
        error="HTTP 500"
        blockReason={null}
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        maxReviewRounds={2}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(failed).toContain("HTTP 500");
    expect(failed).toContain(">Retry<");
  });

  test("每棒可设「完成后需人工确认」，回炉上限可选", () => {
    const markup = renderToStaticMarkup(
      <RelayStageEditor
        stages={[draftStage("a", { requireApproval: true }), draftStage("b", { role: "reviewer" })]}
        agents={AGENTS}
        loading={false}
        error={null}
        blockReason={null}
        maxReviewRounds={3}
        onAdd={noop}
        onRemove={noop}
        onMove={noop}
        onUpdate={noop}
        onRetry={noop}
        onReviewRoundsChange={noop}
      />,
    );
    expect(markup).toContain('data-relay-stage-gate="on"');
    expect(markup).toContain('data-relay-stage-gate="off"');
    expect(markup.match(/aria-pressed="true"/g)?.length).toBe(1);
    expect(markup).toContain("Stop after this stage until you confirm");
    expect(markup).toContain("data-relay-review-rounds");
    expect(markup).toContain("Review retries");
    expect(markup).toContain("No auto retry");
    expect(markup).toContain(">3 rounds<");
    expect(markup).toContain("the reviewer does not pass the work");
  });
});
