/**
 * 召唤专家的意图文本（纯模块 —— 不 import React、不 import store，可直接单测）。
 *
 * 为什么这里只有一个「任务」，而不是 `composeExpertPrompt` 那样再包一层身份：
 * 召唤动线由页面壳把专家 id 写进 composer 能力 store
 * （`session/surface/composer/composer-capability-store.ts`），首条任务发送时
 * `frameCapabilityPrompt` 会在提示词尾部补上
 * `You are acting as the expert "X"` + `Expert instructions: …` +
 * 逐条 `Load [skill Y] …`。身份已经由那一步框定，预填文本再拼一次
 * 「请以「X」的身份…」就会让用户看到两遍同一个专家介绍。
 *
 * 所以这里的产物只回答「我要做什么」，且绝不自动发送。
 */

import { expertStartSuggestions } from "./expert-taxonomy";
import type { Expert } from "./types";

/** 一次召唤要预填进新任务输入框的文本。 */
export type SummonIntent = string;

/**
 * 生成预填文本：点了某条示例就用那条示例，直接按「召唤专家」则退回第一条
 * 示例建议。空白示例同样回退，避免出现一个空的输入框。
 */
export function summonIntent(expert: Expert, suggestion?: string): SummonIntent {
  const trimmed = suggestion?.trim() ?? "";
  if (trimmed) return trimmed;
  return expertStartSuggestions(expert)[0];
}
