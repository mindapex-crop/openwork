/**
 * 召唤意图文本（专家详情 → 新任务输入框）—— 纯逻辑测试。
 *
 * 这里钉住两件事：
 * 1. 预填的就是「要做什么」，点示例用示例、直接召唤用第一条建议；
 * 2. 预填里绝不重复框定专家身份 —— 身份由 composer 能力框定
 *    （composer-capabilities.ts 的 frameCapabilityPrompt）在发送时补齐。
 */
import { describe, expect, test } from "bun:test";

import { summonIntent } from "../src/react-app/domains/experts/expert-summon";
import { expertStartSuggestions } from "../src/react-app/domains/experts/expert-taxonomy";
import { frameCapabilityPrompt } from "../src/react-app/domains/session/surface/composer/composer-capabilities";
import type { Expert } from "../src/react-app/domains/experts/types";

function expert(over: Partial<Expert> = {}): Expert {
  return {
    id: "ex-1",
    name: "合同审查专家",
    description: "逐条审阅合同条款并标出风险点",
    systemPrompt: "你是一名资深法务",
    methodology: "先定性条款，再对齐风险清单",
    skills: ["contract-review"],
    ...over,
  };
}

describe("summonIntent", () => {
  test("未点示例时回落到第一条「专家帮你做」建议", () => {
    expect(summonIntent(expert())).toBe(expertStartSuggestions(expert())[0]);
  });

  test("点了某条示例就原样用那条（裁掉首尾空白）", () => {
    const suggestion = expertStartSuggestions(expert())[1];
    expect(summonIntent(expert(), `  ${suggestion}  `)).toBe(suggestion);
  });

  test("空白示例同样回落，绝不留下空输入框", () => {
    expect(summonIntent(expert(), "   ")).toBe(expertStartSuggestions(expert())[0]);
  });

  test("预填文本不重复框定身份 —— 发送时才由 frameCapabilityPrompt 补齐", () => {
    const intent = summonIntent(expert());
    // 若把 composeExpertPrompt 的产物再预填一遍，用户会在输入框和最终提示词
    // 里看到两遍「以某专家身份」，所以这里必须只是任务本身。
    expect(intent).not.toContain("的身份");
    expect(intent).not.toContain("Expert instructions");

    const framed = frameCapabilityPrompt(
      { expert: { name: "合同审查专家", systemPrompt: "你是一名资深法务", skills: ["contract-review"] }, connectorLabels: [] },
      intent,
    );
    expect(framed).toContain('You are acting as the expert "合同审查专家"');
    expect(framed.startsWith(intent)).toBe(true);
  });

  test("纯函数：不修改传入的专家对象", () => {
    const input = expert();
    const before = JSON.stringify(input);
    summonIntent(input, "评审这份 NDA");
    expect(JSON.stringify(input)).toBe(before);
  });
});
