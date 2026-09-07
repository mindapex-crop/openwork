/**
 * 能力页的三个 tab 用到的纯投影逻辑：目录合并、精选轮换、专家分组与排序。
 *
 * 单独成模块是为了让这些「页面看起来怎么样」的决策可单测，且组件里不出现
 * 只有注释能解释的排序/去重分支。
 */

import { SKILL_CATALOG, SKILL_CATEGORIES, type SkillCategory, type SkillEntry } from "../skills/skill-catalog";
import { SEED_SKILLS } from "../skills/seed-skills";
import type { Expert } from "../experts/types";
import { normalizeExpertCategory } from "../experts/expert-taxonomy";

/**
 * 技能全量库 = 内置精选目录 + 人工撰写的种子技能。
 * 种子内容带真 `body`，安装后落到磁盘就是一份能跑的 SKILL.md。
 */
export const SKILL_LIBRARY: readonly SkillEntry[] = dedupeByName([
  ...SEED_SKILLS,
  ...SKILL_CATALOG,
]);

/**
 * 同名时以先出现的为准：种子在前，避免精选目录里那条只有模板正文的同名条目
 * 覆盖掉真实正文。
 */
function dedupeByName(entries: readonly SkillEntry[]): SkillEntry[] {
  const seen = new Set<string>();
  const result: SkillEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.name)) continue;
    seen.add(entry.name);
    result.push(entry);
  }
  return result;
}

/** 按分类统计数量（只统计真实存在的条目，分类 chip 不会出现空计数）。 */
export function skillCategoryCounts(entries: readonly SkillEntry[]): Map<SkillCategory, number> {
  const counts = new Map<SkillCategory, number>();
  for (const category of SKILL_CATEGORIES) counts.set(category, 0);
  for (const entry of entries) {
    counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
  }
  return counts;
}

/** mulberry32：单个确定性随机流；seed 相邻两次调用也要给出不同顺序。 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** 确定性洗牌（Fisher–Yates），同一 seed 结果稳定，相邻 seed 顺序不同。 */
function seededShuffle<T>(entries: readonly T[], seed: number): T[] {
  const result = [...entries];
  const random = seededRandom(seed);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = result[index];
    result[index] = result[swap];
    result[swap] = current;
  }
  return result;
}

/**
 * 精选技能轮换：未安装的优先，其次按分类打散（同一分类最多 2 张），
 * 由 seed 决定顺序因此「换一换」每翻一页都不重复，但同一 seed 结果稳定。
 */
export function pickFeaturedSkills(
  entries: readonly SkillEntry[],
  installedNames: ReadonlySet<string>,
  seed: number,
  count = 5,
): SkillEntry[] {
  // 先按「装过没有」分层，再各自洗牌：整体洗牌会把分层结果打散，
  // 所以未安装优先必须是分区保证，不是排序运气。
  const fresh = seededShuffle(entries.filter((entry) => !installedNames.has(entry.name)), seed);
  const installed = seededShuffle(entries.filter((entry) => installedNames.has(entry.name)), seed + 1);
  const ordered = [...fresh, ...installed];

  const picked: SkillEntry[] = [];
  const perCategory = new Map<SkillCategory, number>();
  const skipped: SkillEntry[] = [];
  for (const entry of ordered) {
    const used = perCategory.get(entry.category) ?? 0;
    if (picked.length < count && used < 2) {
      picked.push(entry);
      perCategory.set(entry.category, used + 1);
    } else {
      skipped.push(entry);
    }
  }
  while (picked.length < count && skipped.length > 0) picked.push(skipped.shift()!);
  return picked;
}

/** 精选场景分组：真实分类下专家数 >= 2 才成组，否则不渲染（不造空卡片）。 */
export type ExpertScenario = {
  category: string;
  experts: Expert[];
};

export function scenariosFromExperts(experts: readonly Expert[], minSize = 2): ExpertScenario[] {
  const groups = new Map<string, Expert[]>();
  for (const expert of experts) {
    const category = normalizeExpertCategory(expert.category);
    const bucket = groups.get(category);
    if (bucket) bucket.push(expert);
    else groups.set(category, [expert]);
  }
  return [...groups.entries()]
    .filter(([, members]) => members.length >= minSize)
    .map(([category, members]) => ({ category, experts: members }))
    .sort((a, b) => b.experts.length - a.experts.length);
}

export type ExpertSortMode = "default" | "latest";

/**
 * 「综合」保持服务端顺序（不做假的热度）；「最新」按真 createdAt 倒序，
 * 没有时间戳的排在最后 —— 缺字段不会伪装成新的。
 */
export function sortExperts(experts: readonly Expert[], mode: ExpertSortMode): Expert[] {
  if (mode === "default") return [...experts];
  const timestamp = (expert: Expert) => {
    if (!expert.createdAt) return null;
    const parsed = Date.parse(expert.createdAt);
    return Number.isNaN(parsed) ? null : parsed;
  };
  return [...experts].sort((a, b) => {
    const aTime = timestamp(a);
    const bTime = timestamp(b);
    if (aTime === null && bTime === null) return 0;
    if (aTime === null) return 1;
    if (bTime === null) return -1;
    return bTime - aTime;
  });
}

/** 专家卡片副标题：`名称 | 作者`，没有作者时只留名称（不编造署名）。 */
export function expertByline(expert: Expert): string | undefined {
  return expert.author?.trim() || undefined;
}
