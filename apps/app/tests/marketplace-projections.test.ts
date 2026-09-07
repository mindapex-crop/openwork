/**
 * 能力页三个 tab 的投影逻辑：技能库合并、精选轮换、专家分组与排序。
 * 这里钉住的是「页面上看到的顺序与计数都有出处」这一条。
 */
import { describe, expect, test } from "bun:test";

import type { Expert } from "../src/react-app/domains/experts/types";
import { SKILL_CATEGORIES, type SkillCategory, type SkillEntry } from "../src/react-app/domains/skills/skill-catalog";
import { SEED_SKILLS } from "../src/react-app/domains/skills/seed-skills";
import {
  SKILL_LIBRARY,
  expertByline,
  pickFeaturedSkills,
  scenariosFromExperts,
  skillCategoryCounts,
  sortExperts,
} from "../src/react-app/domains/marketplace/marketplace-projections";

function skill(name: string, category: SkillCategory, body?: string): SkillEntry {
  return { id: name, name, description: `${name} 的说明`, category, tags: [], body };
}

function expert(id: string, overrides: Partial<Expert> = {}): Expert {
  return {
    id,
    name: `专家${id}`,
    description: "描述",
    systemPrompt: "提示词",
    methodology: "",
    skills: [],
    ...overrides,
  };
}

describe("SKILL_LIBRARY 合并", () => {
  test("目录里没有同名技能（计数与卡片不会重复）", () => {
    const names = SKILL_LIBRARY.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test("种子技能全部进入库，且保留真正文而不是精选目录的模板正文", () => {
    for (const seed of SEED_SKILLS) {
      const entry = SKILL_LIBRARY.find((candidate) => candidate.name === seed.name);
      expect(entry, `库里缺少 ${seed.name}`).toBeDefined();
      if (seed.body) expect(entry?.body).toBe(seed.body);
    }
  });

  test("种子内容都带可执行正文（安装出去的不是一份空模板）", () => {
    for (const seed of SEED_SKILLS) {
      expect((seed.body ?? "").trim().length, `${seed.name} 缺正文`).toBeGreaterThan(80);
      expect(SKILL_CATEGORIES).toContain(seed.category);
    }
  });
});

describe("skillCategoryCounts", () => {
  test("每个分类都有计数，总数等于条目数", () => {
    const counts = skillCategoryCounts(SKILL_LIBRARY);
    expect([...counts.keys()]).toEqual([...SKILL_CATEGORIES]);
    let total = 0;
    for (const category of SKILL_CATEGORIES) total += counts.get(category) ?? 0;
    expect(total).toBe(SKILL_LIBRARY.length);
  });

  test("空输入时每个分类记 0，而不是缺键", () => {
    const counts = skillCategoryCounts([]);
    for (const category of SKILL_CATEGORIES) expect(counts.get(category)).toBe(0);
  });
});

describe("pickFeaturedSkills：换一换", () => {
  const pool = [
    skill("a", "写作"),
    skill("b", "写作"),
    skill("c", "写作"),
    skill("d", "编程"),
    skill("e", "编程"),
    skill("f", "编程"),
    skill("g", "办公"),
    skill("h", "研究"),
  ];

  test("同一 seed 结果稳定（可复现、可截图核对）", () => {
    expect(pickFeaturedSkills(pool, new Set(), 7).map((e) => e.name))
      .toEqual(pickFeaturedSkills(pool, new Set(), 7).map((e) => e.name));
  });

  test("相邻 seed（真实点击路径：每点一次 +1）会换出不同的行", () => {
    const seen = new Set<string>();
    for (const seed of [0, 1, 2, 3, 4]) {
      seen.add(pickFeaturedSkills(pool, new Set(), seed).map((e) => e.name).join());
    }
    expect(seen.size).toBe(5);
  });

  test("未安装的技能优先占位", () => {
    const installed = new Set(["a", "d", "g"]);
    const picked = pickFeaturedSkills(pool, installed, 3, 3);
    expect(picked.every((entry) => !installed.has(entry.name))).toBe(true);
  });

  test("全装完时仍返回请求数量，而不是留空", () => {
    const all = new Set(pool.map((entry) => entry.name));
    expect(pickFeaturedSkills(pool, all, 5).length).toBe(5);
  });

  test("同分类最多 2 张：分类打散但不硬凑", () => {
    const picked = pickFeaturedSkills(pool, new Set(), 11, 4);
    const perCategory = new Map<SkillCategory, number>();
    for (const entry of picked) perCategory.set(entry.category, (perCategory.get(entry.category) ?? 0) + 1);
    expect(Math.max(...perCategory.values())).toBeLessThanOrEqual(2);
  });

  test("供给不足时才放宽分类上限，用真实条目补满", () => {
    const narrow = [skill("x", "写作"), skill("y", "写作"), skill("z", "写作")];
    const picked = pickFeaturedSkills(narrow, new Set(), 2, 3);
    expect(picked.length).toBe(3);
    expect(picked.every((entry) => entry.category === "写作")).toBe(true);
  });

  test("只返回目录里的条目，且不超过请求数量", () => {
    const picked = pickFeaturedSkills(pool, new Set(), 4);
    expect(picked.length).toBeLessThanOrEqual(5);
    for (const entry of picked) expect(pool).toContain(entry);
  });

  test("空目录返回空数组（不渲染精选区而不是造卡片）", () => {
    expect(pickFeaturedSkills([], new Set(), 1)).toEqual([]);
  });
});

describe("scenariosFromExperts：精选场景", () => {
  test("少于 2 位专家的分类不成组", () => {
    const scenarios = scenariosFromExperts([
      expert("1", { category: "效率" }),
      expert("2", { category: "效率" }),
      expert("3", { category: "电商" }),
    ]);
    expect(scenarios.map((scenario) => scenario.category)).toEqual(["效率"]);
  });

  test("按人数从多到少排，未分类落到「其他」", () => {
    const scenarios = scenariosFromExperts([
      expert("1", { category: "学习" }),
      expert("2", { category: "学习" }),
      expert("3", { category: "自媒体" }),
      expert("4", { category: "自媒体" }),
      expert("5", { category: "自媒体" }),
      expert("6"),
      expert("7", { category: "不存在的分类" }),
    ]);
    expect(scenarios.map((scenario) => [scenario.category, scenario.experts.length])).toEqual([
      ["自媒体", 3],
      ["学习", 2],
      ["其他", 2],
    ]);
  });

  test("空输入不产生任何分组", () => {
    expect(scenariosFromExperts([])).toEqual([]);
  });
});

describe("sortExperts", () => {
  const rows = [
    expert("old", { createdAt: "2026-01-01T00:00:00.000Z" }),
    expert("none"),
    expert("new", { createdAt: "2026-08-01T00:00:00.000Z" }),
  ];

  test("综合保持服务端顺序，不引入假热度", () => {
    expect(sortExperts(rows, "default").map((e) => e.id)).toEqual(["old", "none", "new"]);
  });

  test("最新按真 createdAt 倒序，缺时间戳的排在最后", () => {
    expect(sortExperts(rows, "latest").map((e) => e.id)).toEqual(["new", "old", "none"]);
  });

  test("非法时间戳按缺失处理（不会排到最前）", () => {
    const withBad = [expert("bad", { createdAt: "not-a-date" }), expert("ok", { createdAt: "2026-05-05T00:00:00.000Z" })];
    expect(sortExperts(withBad, "latest").map((e) => e.id)).toEqual(["ok", "bad"]);
  });

  test("不修改传入数组", () => {
    const input = [...rows];
    sortExperts(input, "latest");
    expect(input.map((e) => e.id)).toEqual(["old", "none", "new"]);
  });
});

describe("expertByline", () => {
  test("有作者才显示署名，空白作者不算作者", () => {
    expect(expertByline(expert("1", { author: "张三" }))).toBe("张三");
    expect(expertByline(expert("2", { author: "   " }))).toBeUndefined();
    expect(expertByline(expert("3"))).toBeUndefined();
  });
});
