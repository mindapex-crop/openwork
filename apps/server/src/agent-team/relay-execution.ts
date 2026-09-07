/**
 * Relay Execution — 接力执行的交接契约
 *
 * relayChain 原本把上一棒的 finalText 原样当下一棒的 prompt，后续棒只能看到
 * "上一位说了什么"，看不到"上一位改了什么"。本模块提供工作区变更快照与交接
 * prompt 装配，使每一棒拿到：原始任务 + 上一棒结论 + 上一棒实际改动清单 + 角色指令。
 *
 * 纯读取模块：只 exec git status / stat 文件，不写工作区、不启 agent 进程。
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import type { MemberRole } from "./types.js";

/** 快照里每个脏路径的记录：状态码 + 内容指纹（size/mtime） */
interface PathEntry {
  status: string;
  size: number | null;
  mtimeMs: number | null;
}

export interface WorkspaceSnapshot {
  repoKind: "git" | "filesystem" | "unavailable";
  entries: Record<string, PathEntry>;
  /** 遍历被上限截断（文件系统回退路径下的大目录） */
  truncated: boolean;
}

export interface WorkspaceChange {
  path: string;
  kind: "added" | "modified" | "deleted";
}

export interface WorkspaceChanges {
  repoKind: WorkspaceSnapshot["repoKind"];
  changes: WorkspaceChange[];
  truncated: boolean;
}

/** 文件系统回退时的遍历上限，防止在超大目录上卡住一次接力 */
const FS_SCAN_MAX_ENTRIES = 5000;
const SKIP_DIR_NAMES = new Set(["node_modules", "dist", "build", ".next", ".turbo"]);

function isDirtyStatus(code: string): boolean {
  return code.trim().length > 0 && code !== "!!";
}

function fingerprint(path: string): Pick<PathEntry, "size" | "mtimeMs"> {
  try {
    const stat = statSync(path);
    return { size: stat.size, mtimeMs: stat.mtimeMs };
  } catch {
    return { size: null, mtimeMs: null };
  }
}

function gitStatusEntries(cwd: string): Record<string, PathEntry> | null {
  let out: string;
  try {
    out = execFileSync("git", ["--no-optional-locks", "status", "--porcelain=v1", "-uall"], {
      cwd,
      encoding: "utf-8",
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch {
    return null;
  }
  const entries: Record<string, PathEntry> = {};
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const status = line.slice(0, 2);
    // rename/copy 形式是 `R  old -> new`，取箭头后的路径作为当前存在的路径
    const rawPath = line.slice(2).split(" -> ")[1] ?? line.slice(2).trim();
    if (!isDirtyStatus(status) || !rawPath) continue;
    const abs = join(cwd, rawPath);
    const { size, mtimeMs } = fingerprint(abs);
    entries[rawPath] = { status: status.trim(), size, mtimeMs };
  }
  return entries;
}

function fsWalk(cwd: string): { entries: Record<string, PathEntry>; truncated: boolean } {
  const entries: Record<string, PathEntry> = {};
  let truncated = false;
  const walk = (dir: string) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (Object.keys(entries).length >= FS_SCAN_MAX_ENTRIES) {
        truncated = true;
        return;
      }
      // 仅在根目录跳过 .git 等点目录，子目录里的 .env/.openwork 等属于工作内容
      const abs = join(dir, name);
      if (dir === cwd && name.startsWith(".")) continue;
      if (SKIP_DIR_NAMES.has(name)) continue;
      let stat;
      try {
        stat = statSync(abs);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        walk(abs);
        continue;
      }
      entries[relative(cwd, abs)] = { status: "", size: stat.size, mtimeMs: stat.mtimeMs };
    }
  };
  walk(cwd);
  return { entries, truncated };
}

/** 取一次工作区快照；接力每一棒前后各取一次，用 diffWorkspaceSnapshots 求差 */
export function snapshotWorkspace(cwd: string): WorkspaceSnapshot {
  if (!existsSync(cwd)) return { repoKind: "unavailable", entries: {}, truncated: false };
  const git = gitStatusEntries(cwd);
  if (git) return { repoKind: "git", entries: git, truncated: false };
  const { entries, truncated } = fsWalk(cwd);
  return { repoKind: "filesystem", entries, truncated };
}

function sameEntry(a: PathEntry, b: PathEntry): boolean {
  return a.status === b.status && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

/**
 * 两快照求差。
 *
 * 「第一次进入脏集合」不等于新文件：已跟踪文件可能到这一棒才被改动。git 快照下用
 * 状态码区分（`??` 未跟踪、`A ` 暂存新增才算 added），文件系统回退没有状态码，
 * 只能按"之前不存在即新增"。判错会让审查者把"改了已有文件"读成"新建了文件"。
 */
export function diffWorkspaceSnapshots(before: WorkspaceSnapshot, after: WorkspaceSnapshot): WorkspaceChanges {
  const changes: WorkspaceChange[] = [];
  for (const [path, entry] of Object.entries(after.entries)) {
    const prev = before.entries[path];
    if (!prev) {
      const isNewFile = after.repoKind === "git"
        ? entry.status === "??" || entry.status.startsWith("A")
        : true;
      changes.push({ path, kind: isNewFile ? "added" : "modified" });
    } else if (!sameEntry(prev, entry)) {
      changes.push({ path, kind: "modified" });
    }
  }
  for (const path of Object.keys(before.entries)) {
    if (!after.entries[path]) changes.push({ path, kind: "deleted" });
  }
  changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { repoKind: after.repoKind, changes, truncated: before.truncated || after.truncated };
}

/** 无改动 = 无工作区变化，或快照不可用；调用方据此决定是否注入改动清单段 */
export function hasChanges(changes: WorkspaceChanges): boolean {
  return changes.changes.length > 0;
}

/**
 * 上限来自执行方式：relay 每一棒走 headless 一次性执行，prompt 是作为 **argv** 传给
 * CLI 的（`cli-adapter/generic-cli.ts` 的 buildExecArgs），过长会撞 ARG_MAX；
 * 且交互式 PTY 会把多行 prompt 拆成多次提交，因此接力棒次不允许把上一棒整篇
 * transcript 原样下传——只给结论、按上限截断。
 */
const MAX_HANDOFF_OUTPUT_CHARS = 8000;
const MAX_HANDOFF_LISTED_CHANGES = 200;

const ROLE_LABELS: Record<string, string> = {
  primary: "执行者",
  reviewer: "审查者",
  fallback: "接手者",
  specialist: "专项执行者",
  observer: "观察者",
  synthesizer: "综合者",
};

const ROLE_INSTRUCTIONS: Record<string, string> = {
  reviewer:
    "只审查，不修改任何文件。逐条列出问题（文件:行、严重级别、修复建议）。若改动可接受，最后一行单独输出 PASS。",
  primary: "继续完成任务，基于已有改动做最小必要修改，不要重做上一棒已经完成的部分。",
  fallback: "上一棒未成功收尾。接管并完成任务，做最小必要修改。",
  specialist: "只负责本棒被指派的专项，不要扩大改动范围。",
  synthesizer: "汇总各棒产出，给出结论与未决事项，不修改文件。",
  observer: "本模式不适用观察者角色；请给出评估意见。",
};

export interface RelayHandoffContext {
  taskPrompt: string;
  stageIndex: number;
  totalStages: number;
  agentId: string;
  role?: MemberRole;
  previousAgentId: string;
  previousOutput: string;
  changes: WorkspaceChanges;
  /** 同一棒的重做轮次（>1 才说明）：回炉时执行者必须知道自己是在补前一版的洞 */
  round?: number;
}

/** 装配下一棒的 prompt：任务 + 上一棒结论 + 上一棒改动 + 角色指令，各段有长度上限 */
export function buildRelayHandoff(ctx: RelayHandoffContext): string {
  const roleLabel = ROLE_LABELS[ctx.role ?? "primary"] ?? "执行者";
  const instruction = ROLE_INSTRUCTIONS[ctx.role ?? "primary"] ?? ROLE_INSTRUCTIONS.primary!;
  // 只说"第几轮重做"：触发原因（审查未通过 / 人工驳回）在下面的上一棒结论或人工反馈段里自己会讲，
  // 在这里写死"未通过审查"会在人工驳回的重做上撒谎。
  const roundNote = ctx.round && ctx.round > 1 ? `，第 ${ctx.round} 轮重做` : "";
  const sections: string[] = [
    `## 原始任务\n${ctx.taskPrompt.trim()}`,
    `## 你的位置\n第 ${ctx.stageIndex + 1}/${ctx.totalStages} 棒，agent=${ctx.agentId}，角色=${roleLabel}${roundNote}。`,
  ];

  const output = ctx.previousOutput.trim();
  const clipped = output.length > MAX_HANDOFF_OUTPUT_CHARS
    ? `${output.slice(0, MAX_HANDOFF_OUTPUT_CHARS)}\n…（上一棒输出已截断，共 ${output.length} 字符）`
    : output;
  sections.push(`## 上一棒（${ctx.previousAgentId}）的结论\n${clipped || "（上一棒没有给出文字结论）"}`);

  if (hasChanges(ctx.changes)) {
    const listed = ctx.changes.changes.slice(0, MAX_HANDOFF_LISTED_CHANGES);
    const lines = listed.map((c) => `- [${c.kind}] ${c.path}`);
    if (ctx.changes.changes.length > listed.length) {
      lines.push(`- …另有 ${ctx.changes.changes.length - listed.length} 个文件变更未列出`);
    }
    if (ctx.changes.truncated) {
      lines.push("- （工作区变更扫描被上限截断，清单可能不完整）");
    }
    sections.push(`## 上一棒实际改动的工作区文件\n${lines.join("\n")}`);
  } else if (ctx.changes.repoKind === "unavailable") {
    sections.push("## 工作区改动\n无法读取工作区状态，请以文件内容自行确认上一棒的改动。");
  } else {
    sections.push("## 工作区改动\n上一棒未改动任何工作区文件，只产出了文字结论。");
  }

  sections.push(`## 本棒要求\n${instruction}`);
  return sections.join("\n\n");
}
