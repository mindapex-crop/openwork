/**
 * Review 回炉的纯判定：审查者那一棒到底通没通过、问题清单是什么。
 *
 * 契约来自 relay-execution.ts 的 reviewer 角色指令——「逐条列出问题（文件:行、严重级别、
 * 修复建议）。若改动可接受，最后一行单独输出 PASS」。这里只做那份契约的反向解析：
 * 没有 PASS 标记就是未通过（宁可多回炉一轮，也不把没审查过的改动当通过）。
 *
 * 不碰工作区、不启 agent，因此闸门逻辑全部可以在单测里逐条钉住。
 */

import { RELAY_REVIEW_DEFAULT_MAX_ROUNDS, RELAY_REVIEW_MAX_ROUNDS_CAP } from "./types.js";
import type { RelayReviewVerdict } from "./types.js";

/** 清单条数与单条长度上限：回炉 prompt 是 argv 传的，不能把整篇审查报告下传 */
const MAX_REVIEW_ISSUES = 50;
const MAX_ISSUE_CHARS = 400;

const PASS_ENGLISH = /^(?:verdict:\s*)?pass(?:ed)?$/i;

/**
 * 一行是不是「通过」标记。
 *
 * 中文审查者常写「审查通过」，但「不通过 / 未通过」是明确的否决——把以「通过」结尾的行
 * 一律算通过，等于把最该回炉的那一棒放过去，所以显式排除否定字。
 */
function isPassLine(line: string): boolean {
  const clean = stripMarkerNoise(line);
  if (!clean) return false;
  if (PASS_ENGLISH.test(clean)) return true;
  return clean.endsWith("通过") && !/[不未没非]/.test(clean);
}

function stripMarkerNoise(line: string): string {
  return line
    .replace(/^[\s>*-]+/, "")
    .replace(/^[`*_]+|[`*_]+$/g, "")
    .replace(/[。.!！:：]+$/, "")
    .trim();
}

const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;

/**
 * 从审查输出里取问题清单。
 *
 * 只认列表行：审查者被要求「逐条列出问题」，散文段落进清单会让回炉 prompt 变成复读机。
 * 完全没有列表行时退回正文（去掉 PASS 行），否则未通过却拿不到任何依据，人也没法判。
 */
export function extractReviewIssues(text: string): string[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  const body = lines.filter((line) => !isPassLine(line));
  const items: string[] = [];
  for (const line of body) {
    if (/^#{1,6}\s/.test(line)) continue;
    const match = LIST_ITEM.exec(line);
    if (!match) continue;
    const issue = (match[1] ?? "").trim();
    if (!issue) continue;
    items.push(issue.length > MAX_ISSUE_CHARS ? `${issue.slice(0, MAX_ISSUE_CHARS)}…` : issue);
    if (items.length >= MAX_REVIEW_ISSUES) break;
  }
  if (items.length > 0) return items;
  return body.slice(0, MAX_REVIEW_ISSUES).map((line) =>
    line.length > MAX_ISSUE_CHARS ? `${line.slice(0, MAX_ISSUE_CHARS)}…` : line,
  );
}

/** 审查棒判定：最后一行是 PASS 标记才算通过 */
export function parseReviewVerdict(text: string): { verdict: RelayReviewVerdict; issues: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const last = lines[lines.length - 1];
  const passed = last !== undefined && isPassLine(last);
  return {
    verdict: passed ? "pass" : "fail",
    issues: passed ? [] : extractReviewIssues(text),
  };
}

/** 发起时提交的回炉轮数：缺省取默认值，非 1..上限的整数一律 null（由路由报 400） */
export function parseReviewRoundsInput(input: unknown): number | null {
  if (input === undefined || input === null) return RELAY_REVIEW_DEFAULT_MAX_ROUNDS;
  if (typeof input !== "number" || !Number.isInteger(input)) return null;
  if (input < 1 || input > RELAY_REVIEW_MAX_ROUNDS_CAP) return null;
  return input;
}

/** 生效轮数：老数据缺省字段按默认值处理，越界值夹到上限 */
export function effectiveReviewRounds(maxReviewRounds: number | undefined): number {
  if (maxReviewRounds === undefined) return RELAY_REVIEW_DEFAULT_MAX_ROUNDS;
  return Math.min(Math.max(1, Math.floor(maxReviewRounds)), RELAY_REVIEW_MAX_ROUNDS_CAP);
}
