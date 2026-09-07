import type { Expert } from "./types";

/** WorkBuddy 专家应用一级分类（对齐参考截图顶部分类 chips）。 */
export const EXPERT_CATEGORIES = [
  "企业",
  "日常",
  "学习",
  "效率",
  "自媒体",
  "电商",
  "其他",
] as const;

export type ExpertCategory = (typeof EXPERT_CATEGORIES)[number];

export const DEFAULT_EXPERT_CATEGORY: ExpertCategory = "其他";

export function normalizeExpertCategory(category: string | undefined): ExpertCategory {
  return (EXPERT_CATEGORIES as readonly string[]).includes(category ?? "")
    ? (category as ExpertCategory)
    : DEFAULT_EXPERT_CATEGORY;
}

/**
 * 按分类过滤专家（纯逻辑，可测）。category 为空/"全部" 时返回全部。
 * 未分类的专家归入 "其他"，保证过滤始终有结果。
 */
export function filterExpertsByCategory(experts: readonly Expert[], category: string): Expert[] {
  if (!category || category === "全部") return [...experts];
  return experts.filter((expert) => normalizeExpertCategory(expert.category) === category);
}

/** 内置专家模板的 id 前缀（见 expert-builtin）。 */
export const BUILTIN_EXPERT_ID_PREFIX = "builtin-";

export function isBuiltinExpert(expert: Pick<Expert, "id">): boolean {
  return expert.id.startsWith(BUILTIN_EXPERT_ID_PREFIX);
}

/** 精选场景 tile：按分类聚合真实专家，供首屏横向场景区展示。 */
export type ExpertScene = {
  category: ExpertCategory;
  experts: Expert[];
};

/**
 * 把专家按分类聚合为精选场景（只保留有专家的分类，按专家数降序）。
 * 每个场景最多保留 `maxPerScene` 位专家用于展示。
 */
export function buildExpertScenes(
  experts: readonly Expert[],
  maxPerScene = 3,
  maxScenes = 5,
): ExpertScene[] {
  const byCategory = new Map<ExpertCategory, Expert[]>();
  for (const expert of experts) {
    const category = normalizeExpertCategory(expert.category);
    const bucket = byCategory.get(category);
    if (bucket) bucket.push(expert);
    else byCategory.set(category, [expert]);
  }
  return [...byCategory.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, maxScenes)
    .map(([category, bucket]) => ({ category, experts: bucket.slice(0, maxPerScene) }));
}

export type ExpertSort = "comprehensive" | "hottest" | "newest";

/**
 * 专家排序（全部基于真实字段，不展示任何虚构指标）：
 * - comprehensive：保持传入的策展顺序；
 * - hottest：按绑定技能数降序（能力越丰富越靠前）；
 * - newest：用户自建专家（非内置模板）优先，其余保持原顺序。
 */
export function sortExperts(experts: readonly Expert[], sort: ExpertSort): Expert[] {
  const list = [...experts];
  switch (sort) {
    case "comprehensive":
      return list;
    case "hottest":
      return list.sort((a, b) => b.skills.length - a.skills.length);
    case "newest":
      return list.sort(
        (a, b) => Number(isBuiltinExpert(a)) - Number(isBuiltinExpert(b)),
      );
  }
}

/** 详情弹窗 "开始任务" 的 3 条建议提示（纯函数，可测）。 */
export function expertStartSuggestions(expert: Expert): string[] {
  const focus = expert.name || "这项任务";
  return [
    `我想用「${focus}」开始一个新任务，请引导我梳理目标和步骤。`,
    `${expert.description ? expert.description + "。" : ""}请给出可执行的方案。`,
    `帮我以「${focus}」的视角评审当前进展并给出下一步建议。`,
  ];
}

/**
 * 组装发给真实会话的提示：把专家身份 + systemPrompt 前缀进用户指令，
 * 使被召唤的专家以其方法执行任务。
 */
export function composeExpertPrompt(expert: Expert, userText: string): string {
  const role = `请以「${expert.name}」的身份与方法协助我。`;
  const method = expert.methodology ? `\n工作方法：${expert.methodology}` : "";
  const task = userText.trim() || expertStartSuggestions(expert)[0];
  return `${role}${method}\n\n任务：${task}`.trim();
}
