import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PtySidecarAdapter } from "../agent-sidecar/adapters/pty.js";
import type { AgentSidecarConfig } from "../agent-sidecar/types.js";
import { createAgentTeam, relayPipeline } from "./team.js";
import type { AgentTeamConfig, RelayInput, RelayStageEvent } from "./types.js";
import {
  buildRelayHandoff,
  diffWorkspaceSnapshots,
  hasChanges,
  snapshotWorkspace,
  type RelayHandoffContext,
} from "./relay-execution.js";

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `relay-exec-${prefix}-`));
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

describe("relay-execution.workspace-snapshot", () => {
  test("文件系统回退：识别新增/修改/删除", () => {
    const dir = tempDir("fs");
    try {
      writeFileSync(join(dir, "keep.txt"), "one");
      writeFileSync(join(dir, "gone.txt"), "bye");
      const before = snapshotWorkspace(dir);
      expect(before.repoKind).toBe("filesystem");

      writeFileSync(join(dir, "keep.txt"), "one and then some more text");
      writeFileSync(join(dir, "fresh.txt"), "new");
      rmSync(join(dir, "gone.txt"));

      const changes = diffWorkspaceSnapshots(before, snapshotWorkspace(dir));
      const byPath = new Map(changes.changes.map((c) => [c.path, c.kind]));
      expect(byPath.get("keep.txt")).toBe("modified");
      expect(byPath.get("fresh.txt")).toBe("added");
      expect(byPath.get("gone.txt")).toBe("deleted");
      expect(hasChanges(changes)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("git 仓库：未跟踪文件被重写时靠内容指纹识别为修改", () => {
    const dir = tempDir("git");
    try {
      git(dir, "init", "-q");
      git(dir, "config", "user.email", "test@openwork.local");
      git(dir, "config", "user.name", "OpenWork Test");
      writeFileSync(join(dir, "tracked.md"), "baseline\n");
      git(dir, "add", "tracked.md");
      git(dir, "commit", "-q", "-m", "base");

      const base = snapshotWorkspace(dir);
      expect(base.repoKind).toBe("git");
      expect(Object.keys(base.entries)).toEqual([]);

      writeFileSync(join(dir, "scratch.md"), "v1\n");
      const mid = snapshotWorkspace(dir);
      expect(diffWorkspaceSnapshots(base, mid).changes).toEqual([
        { path: "scratch.md", kind: "added" },
      ]);

      // git status 两次都只报 "?? scratch.md"——状态码不变，必须靠 size/mtime 指纹识别
      writeFileSync(join(dir, "scratch.md"), "v1 plus substantially more content\n");
      const after = snapshotWorkspace(dir);
      expect(diffWorkspaceSnapshots(mid, after).changes).toEqual([
        { path: "scratch.md", kind: "modified" },
      ]);

      writeFileSync(join(dir, "tracked.md"), "baseline\nchanged by the previous stage\n");
      expect(diffWorkspaceSnapshots(after, snapshotWorkspace(dir)).changes).toEqual([
        { path: "tracked.md", kind: "modified" },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("工作区不存在 → repoKind=unavailable 且不抛", () => {
    const snapshot = snapshotWorkspace(join(tmpdir(), "relay-exec-does-not-exist"));
    expect(snapshot.repoKind).toBe("unavailable");
    expect(hasChanges(diffWorkspaceSnapshots(snapshot, snapshot))).toBe(false);
  });
});

function handoffCtx(overrides: Partial<RelayHandoffContext> = {}): RelayHandoffContext {
  return {
    taskPrompt: "把销售数据整理成周报",
    stageIndex: 1,
    totalStages: 2,
    agentId: "codex",
    role: "reviewer",
    previousAgentId: "claude-code",
    previousOutput: "我已经生成了 report.md",
    changes: {
      repoKind: "git",
      changes: [{ path: "report.md", kind: "added" }],
      truncated: false,
    },
    ...overrides,
  };
}

describe("relay-execution.buildRelayHandoff", () => {
  test("四件套齐备：任务 / 棒次与角色 / 上一棒结论 / 实际改动", () => {
    const prompt = buildRelayHandoff(handoffCtx());
    expect(prompt).toContain("把销售数据整理成周报");
    expect(prompt).toContain("第 2/2 棒");
    expect(prompt).toContain("agent=codex");
    expect(prompt).toContain("角色=审查者");
    expect(prompt).toContain("我已经生成了 report.md");
    expect(prompt).toContain("- [added] report.md");
    expect(prompt).toContain("只审查，不修改任何文件");
  });

  test("重做轮只报轮次，不替人判断原因", () => {
    const prompt = buildRelayHandoff(handoffCtx({ round: 2 }));
    expect(prompt).toContain("第 2/2 棒，agent=codex，角色=审查者，第 2 轮重做。");
    // 触发原因由"上一棒结论"或"人工反馈"段自己讲；写死"未通过审查"会在人工驳回的重做上撒谎
    expect(prompt).not.toContain("未通过审查");
    expect(buildRelayHandoff(handoffCtx({ round: 1 }))).not.toContain("轮重做");
  });

  test("上一棒没改文件时明确说明，不留空段", () => {
    const prompt = buildRelayHandoff(
      handoffCtx({
        role: "primary",
        changes: { repoKind: "git", changes: [], truncated: false },
      }),
    );
    expect(prompt).toContain("上一棒未改动任何工作区文件");
    expect(prompt).toContain("角色=执行者");
    expect(prompt).not.toContain("- [added]");
  });

  test("快照不可用时提示自行确认", () => {
    const prompt = buildRelayHandoff(
      handoffCtx({ changes: { repoKind: "unavailable", changes: [], truncated: false } }),
    );
    expect(prompt).toContain("无法读取工作区状态");
  });

  test("上一棒输出超长时截断并标注原始长度", () => {
    const long = "x".repeat(9000);
    const prompt = buildRelayHandoff(handoffCtx({ previousOutput: long }));
    expect(prompt).toContain("上一棒输出已截断，共 9000 字符");
    expect(prompt.length).toBeLessThan(long.length + 4000);
  });

  test("改动文件过多时列出上限并给出剩余数量", () => {
    const many = Array.from({ length: 260 }, (_, i) => ({
      path: `src/mod-${i}.ts`,
      kind: "modified" as const,
    }));
    const prompt = buildRelayHandoff(
      handoffCtx({ changes: { repoKind: "git", changes: many, truncated: false } }),
    );
    expect(prompt).toContain("- [modified] src/mod-0.ts");
    expect(prompt).toContain("另有 60 个文件变更未列出");
  });
});

/** 会在工作区落一个文件的假 agent，用于验证接力棒次之间真的传递了改动清单 */
function makeWriterAdapter(agentId: string): PtySidecarAdapter {
  const script =
    `read line; printf 'note from ${agentId}\\n' > from-${agentId}.md; ` +
    `printf '{"type":"agent-message-chunk","text":"${agentId} finished"}\\n'; ` +
    `printf '{"type":"stop","stopReason":"end"}\\n'; sleep 0.2`;
  const config: AgentSidecarConfig = {
    agentId,
    protocol: "pty",
    binary: "bash",
    args: ["-c", script],
    outputParser: "jsonl",
  };
  return new PtySidecarAdapter(config);
}

describe("relayChain + buildHandoff", () => {
  test("第二棒拿到的 prompt 含第一棒实际改动的文件", async () => {
    const dir = tempDir("chain");
    const config: AgentTeamConfig = {
      teamId: "relay-handoff",
      members: [
        { agentId: "writer", adapter: makeWriterAdapter("writer"), role: "primary" },
        { agentId: "checker", adapter: makeWriterAdapter("checker"), role: "reviewer" },
      ],
      dispatchPolicy: { kind: "round-robin" },
      eagerStart: false,
      useProcessPool: false,
    };
    const team = await createAgentTeam(config, { cwd: dir });
    try {
      const input: RelayInput = {
        pipelineId: "p1",
        prompt: "写一份说明文档",
        cwd: dir,
        stages: ["writer", "checker"],
        stageTimeoutMs: 5000,
        buildHandoff: buildRelayHandoff,
      };
      const events: RelayStageEvent[] = [];
      for await (const ev of relayPipeline(team, input)) events.push(ev);

      const firstDone = events.find((e) => e.kind === "stage-completed" && e.stageIndex === 0);
      if (firstDone?.kind !== "stage-completed") {
        throw new Error(`expected stage-completed for stage 0, got ${JSON.stringify(firstDone)}`);
      }
      expect(firstDone.changes?.changes.map((c) => c.path)).toContain("from-writer.md");
      expect(readFileSync(join(dir, "from-writer.md"), "utf-8")).toContain("note from writer");

      const secondStart = events.find((e) => e.kind === "stage-started" && e.stageIndex === 1);
      if (secondStart?.kind !== "stage-started") {
        throw new Error(`expected stage-started for stage 1, got ${JSON.stringify(secondStart)}`);
      }
      expect(secondStart.input).toContain("写一份说明文档");
      expect(secondStart.input).toContain("- [added] from-writer.md");
      expect(secondStart.input).toContain("writer finished");
      expect(secondStart.input).toContain("只审查，不修改任何文件");
      expect(events.some((e) => e.kind === "pipeline-completed")).toBe(true);
    } finally {
      await team.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("未提供 buildHandoff 时保持旧的裸文本接力", async () => {
    const dir = tempDir("chain-legacy");
    const config: AgentTeamConfig = {
      teamId: "relay-legacy",
      members: [
        { agentId: "writer", adapter: makeWriterAdapter("writer"), role: "primary" },
        { agentId: "checker", adapter: makeWriterAdapter("checker"), role: "reviewer" },
      ],
      dispatchPolicy: { kind: "round-robin" },
      eagerStart: false,
      useProcessPool: false,
    };
    const team = await createAgentTeam(config, { cwd: dir });
    try {
      const events: RelayStageEvent[] = [];
      for await (const ev of relayPipeline(team, {
        pipelineId: "p2",
        prompt: "写一份说明文档",
        cwd: dir,
        stages: ["writer", "checker"],
        stageTimeoutMs: 5000,
      })) {
        events.push(ev);
      }
      const secondStart = events.find((e) => e.kind === "stage-started" && e.stageIndex === 1);
      if (secondStart?.kind !== "stage-started") {
        throw new Error(`expected stage-started for stage 1, got ${JSON.stringify(secondStart)}`);
      }
      expect(secondStart.input).toBe("writer finished");
    } finally {
      await team.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
