import { describe, expect, test } from "bun:test";

import {
  effectiveReviewRounds,
  extractReviewIssues,
  parseReviewRoundsInput,
  parseReviewVerdict,
} from "./review.js";
import { RELAY_REVIEW_DEFAULT_MAX_ROUNDS, RELAY_REVIEW_MAX_ROUNDS_CAP } from "./types.js";

const PASSING_REVIEW = `审查完成。改动与任务一致，测试路径覆盖。

PASS`;

const FAILING_REVIEW = `## 审查结论

改动方向对，但有必须修的问题：

- src/a.ts:12 高：未处理 cwd 为空的情况，会让下一棒拿到 undefined 路径
- src/b.ts:3-9 中：把常量复制了两份，应改从 types 导入
1. 缺少对取消路径的断言

可以考虑，但不阻塞：命名略长。

FAIL`;

describe("relay-runs.review.parseReviewVerdict", () => {
  test("最后一行单独 PASS 才算通过", () => {
    const result = parseReviewVerdict(PASSING_REVIEW);
    expect(result.verdict).toBe("pass");
    // 通过时不带回炉清单，避免把「可以考虑」的条目当必须修的问题传给执行者
    expect(result.issues).toEqual([]);
  });

  test("PASS 的常见排版变体仍算通过", () => {
    expect(parseReviewVerdict("结论\n**PASS**").verdict).toBe("pass");
    expect(parseReviewVerdict("`pass`").verdict).toBe("pass");
    expect(parseReviewVerdict("Verdict: PASS").verdict).toBe("pass");
    expect(parseReviewVerdict("审查通过").verdict).toBe("pass");
    expect(parseReviewVerdict("PASS.").verdict).toBe("pass");
  });

  test("「不通过 / 未通过」绝不判成通过，否决行留在清单里", () => {
    const rejected = parseReviewVerdict("目录结构合理。\n结论：不通过");
    expect(rejected.verdict).toBe("fail");
    expect(rejected.issues).toContain("结论：不通过");
    expect(parseReviewVerdict("未通过").verdict).toBe("fail");
  });

  test("PASS 只出现在正文中间不算通过", () => {
    const result = parseReviewVerdict("我本来想输出 PASS，但发现了问题：\n- x.ts:1 高：漏判");
    expect(result.verdict).toBe("fail");
    expect(result.issues).toEqual(["x.ts:1 高：漏判"]);
  });

  test("未通过时按列表行取问题清单，编号与项目符号都认", () => {
    const result = parseReviewVerdict(FAILING_REVIEW);
    expect(result.verdict).toBe("fail");
    expect(result.issues).toEqual([
      "src/a.ts:12 高：未处理 cwd 为空的情况，会让下一棒拿到 undefined 路径",
      "src/b.ts:3-9 中：把常量复制了两份，应改从 types 导入",
      "缺少对取消路径的断言",
    ]);
    // 散文段落不进清单：回炉 prompt 只带"要修什么"，不重播整篇审查报告
    expect(result.issues.join("")).not.toContain("可以考虑");
  });

  test("空输出判未通过，且没有清单条目", () => {
    const result = parseReviewVerdict("   \n\n  ");
    expect(result.verdict).toBe("fail");
    expect(result.issues).toEqual([]);
  });

  test("未通过但一条列表都没有时退回正文，人还能看到依据", () => {
    const issues = extractReviewIssues("改动不可接受。\n范围也超出了任务要求。");
    expect(issues).toEqual(["改动不可接受。", "范围也超出了任务要求。"]);
  });

  test("清单条数与单条长度都有上限", () => {
    const long = Array.from({ length: 120 }, (_, i) => `- issue ${i} ${"洞".repeat(500)}`).join("\n");
    const issues = extractReviewIssues(long);
    expect(issues.length).toBe(50);
    expect(issues[0]?.length).toBeLessThanOrEqual(401);
  });
});

describe("relay-runs.review 回炉轮数", () => {
  test("缺省用默认值，1..上限的整数原样接受", () => {
    expect(parseReviewRoundsInput(undefined)).toBe(RELAY_REVIEW_DEFAULT_MAX_ROUNDS);
    expect(parseReviewRoundsInput(1)).toBe(1);
    expect(parseReviewRoundsInput(RELAY_REVIEW_MAX_ROUNDS_CAP)).toBe(RELAY_REVIEW_MAX_ROUNDS_CAP);
  });

  test("越界与非整数一律判非法（由路由报 400）", () => {
    expect(parseReviewRoundsInput(0)).toBeNull();
    expect(parseReviewRoundsInput(RELAY_REVIEW_MAX_ROUNDS_CAP + 1)).toBeNull();
    expect(parseReviewRoundsInput(1.5)).toBeNull();
    expect(parseReviewRoundsInput("2")).toBeNull();
    expect(parseReviewRoundsInput(true)).toBeNull();
  });

  test("已落盘数据越界时夹到区间内，不让老 run 卡死", () => {
    expect(effectiveReviewRounds(undefined)).toBe(RELAY_REVIEW_DEFAULT_MAX_ROUNDS);
    expect(effectiveReviewRounds(0)).toBe(1);
    expect(effectiveReviewRounds(99)).toBe(RELAY_REVIEW_MAX_ROUNDS_CAP);
    expect(effectiveReviewRounds(3)).toBe(3);
  });
});
