import "./_setup/localstorage";
import { beforeEach, describe, expect, test } from "bun:test";

import {
  SKILL_INSTALL_KEY,
  mergedInstalledNames,
  useSkillInstallStore,
} from "../src/react-app/domains/skills/skill-install-store";
import {
  BUILTIN_EXPERT_ID_PREFIX,
  EXPERT_CATEGORIES,
  buildExpertScenes,
  composeExpertPrompt,
  expertStartSuggestions,
  filterExpertsByCategory,
  isBuiltinExpert,
  normalizeExpertCategory,
  sortExperts,
} from "../src/react-app/domains/experts/expert-taxonomy";
import { BUILTIN_EXPERT_TEMPLATES } from "../src/react-app/domains/experts/expert-builtin";
import { SKILL_CATALOG } from "../src/react-app/domains/skills/skill-catalog";
import type { Expert } from "../src/react-app/domains/experts/types";

function resetInstall() {
  try { globalThis.localStorage.removeItem(SKILL_INSTALL_KEY); } catch {}
  useSkillInstallStore.setState({ installed: {}, inUse: [] });
}

function expert(over: Partial<Expert>): Expert {
  return {
    id: over.id ?? "e1",
    name: over.name ?? "产品经理",
    description: over.description ?? "写 PRD",
    systemPrompt: over.systemPrompt ?? "你是产品经理",
    methodology: over.methodology ?? "",
    skills: over.skills ?? ["plan-tasks"],
    category: over.category,
  };
}

describe("skill-install-store (技能安装态镜像)", () => {
  beforeEach(resetInstall);

  test("markInstalled/isInstalled round-trip", () => {
    expect(useSkillInstallStore.getState().isInstalled("write-article")).toBe(false);
    useSkillInstallStore.getState().markInstalled("write-article");
    expect(useSkillInstallStore.getState().isInstalled("write-article")).toBe(true);
  });

  test("markInstalled is idempotent", () => {
    useSkillInstallStore.getState().markInstalled("a");
    const after = Object.keys(useSkillInstallStore.getState().installed).length;
    useSkillInstallStore.getState().markInstalled("a");
    expect(Object.keys(useSkillInstallStore.getState().installed).length).toBe(after);
  });

  test("markUninstalled removes and clears inUse", () => {
    useSkillInstallStore.getState().markInstalled("a");
    useSkillInstallStore.getState().markInUse("a");
    useSkillInstallStore.getState().markUninstalled("a");
    expect(useSkillInstallStore.getState().isInstalled("a")).toBe(false);
    expect(useSkillInstallStore.getState().inUse).toEqual([]);
  });

  test("mergedInstalledNames unions bridge + mirror", () => {
    useSkillInstallStore.getState().markInstalled("mirror-skill");
    const merged = mergedInstalledNames(["bridge-skill", "mirror-skill"]);
    expect([...merged].sort()).toEqual(["bridge-skill", "mirror-skill"]);
  });
});

describe("expert-taxonomy (专家应用分类 + 召唤提示)", () => {
  test("categories match WorkBuddy chips", () => {
    expect(EXPERT_CATEGORIES).toContain("企业");
    expect(EXPERT_CATEGORIES).toContain("其他");
  });

  test("normalizeExpertCategory defaults unknown to 其他", () => {
    expect(normalizeExpertCategory(undefined)).toBe("其他");
    expect(normalizeExpertCategory("nope")).toBe("其他");
    expect(normalizeExpertCategory("效率")).toBe("效率");
  });

  test("filterExpertsByCategory: 全部 returns all; uncategorized → 其他", () => {
    const list = [expert({ id: "a", category: "效率" }), expert({ id: "b" })];
    expect(filterExpertsByCategory(list, "全部")).toHaveLength(2);
    expect(filterExpertsByCategory(list, "效率").map((e) => e.id)).toEqual(["a"]);
    expect(filterExpertsByCategory(list, "其他").map((e) => e.id)).toEqual(["b"]);
  });

  test("expertStartSuggestions returns 3 non-empty prompts", () => {
    const s = expertStartSuggestions(expert({}));
    expect(s).toHaveLength(3);
    expect(s.every((x) => x.trim().length > 0)).toBe(true);
  });

  test("composeExpertPrompt includes role + task", () => {
    const p = composeExpertPrompt(expert({ name: "产品经理" }), "帮我写一个PRD");
    expect(p).toContain("产品经理");
    expect(p).toContain("帮我写一个PRD");
  });

  test("composeExpertPrompt falls back to a suggestion when no text", () => {
    const p = composeExpertPrompt(expert({ name: "架构评审专家" }), "   ");
    expect(p.includes("架构评审专家")).toBe(true);
    expect(p.trim().length > 0).toBe(true);
  });
});

describe("isBuiltinExpert / sortExperts / buildExpertScenes", () => {
  test("isBuiltinExpert keys off the builtin id prefix", () => {
    expect(isBuiltinExpert({ id: `${BUILTIN_EXPERT_ID_PREFIX}content-creator` })).toBe(true);
    expect(isBuiltinExpert({ id: "user-1234" })).toBe(false);
  });

  test("comprehensive keeps curated order", () => {
    const list = [expert({ id: "a" }), expert({ id: "b" }), expert({ id: "c" })];
    expect(sortExperts(list, "comprehensive").map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  test("hottest orders by bound-skill count desc", () => {
    const list = [
      expert({ id: "few", skills: ["s1"] }),
      expert({ id: "many", skills: ["s1", "s2", "s3"] }),
      expert({ id: "mid", skills: ["s1", "s2"] }),
    ];
    expect(sortExperts(list, "hottest").map((e) => e.id)).toEqual(["many", "mid", "few"]);
  });

  test("newest surfaces user (non-builtin) experts first, stable otherwise", () => {
    const list = [
      expert({ id: `${BUILTIN_EXPERT_ID_PREFIX}b1` }),
      expert({ id: "user-1" }),
      expert({ id: `${BUILTIN_EXPERT_ID_PREFIX}b2` }),
      expert({ id: "user-2" }),
    ];
    expect(sortExperts(list, "newest").map((e) => e.id)).toEqual([
      "user-1",
      "user-2",
      `${BUILTIN_EXPERT_ID_PREFIX}b1`,
      `${BUILTIN_EXPERT_ID_PREFIX}b2`,
    ]);
  });

  test("buildExpertScenes groups by category, most-populated first, capped", () => {
    const list = [
      expert({ id: "e1", category: "效率" }),
      expert({ id: "e2", category: "效率" }),
      expert({ id: "e3", category: "效率" }),
      expert({ id: "e4", category: "效率" }),
      expert({ id: "e5", category: "学习" }),
    ];
    const scenes = buildExpertScenes(list, 3, 5);
    expect(scenes[0]?.category).toBe("效率");
    expect(scenes[0]?.experts).toHaveLength(3);
    expect(scenes[1]?.category).toBe("学习");
    expect(scenes[1]?.experts).toHaveLength(1);
  });

  test("buildExpertScenes respects maxScenes", () => {
    const list = [
      expert({ id: "a", category: "效率" }),
      expert({ id: "b", category: "学习" }),
      expert({ id: "c", category: "企业" }),
    ];
    expect(buildExpertScenes(list, 3, 2)).toHaveLength(2);
  });
});

describe("expert-builtin (内置专家模板真实性)", () => {
  const catalogNames = new Set(SKILL_CATALOG.map((entry) => entry.name));

  test("every built-in has a builtin id prefix and OpenWork author", () => {
    for (const template of BUILTIN_EXPERT_TEMPLATES) {
      expect(isBuiltinExpert(template)).toBe(true);
      expect(template.author).toBe("OpenWork");
    }
  });

  test("built-in ids are unique", () => {
    const ids = BUILTIN_EXPERT_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("built-ins bind only real catalog skills", () => {
    for (const template of BUILTIN_EXPERT_TEMPLATES) {
      expect(template.skills.length).toBeGreaterThan(0);
      for (const skill of template.skills) {
        expect(catalogNames.has(skill)).toBe(true);
      }
    }
  });

  test("built-in categories normalize into known chips", () => {
    for (const template of BUILTIN_EXPERT_TEMPLATES) {
      expect(EXPERT_CATEGORIES).toContain(normalizeExpertCategory(template.category));
    }
  });

  test("built-in templates span multiple categories so scenes are non-empty", () => {
    const scenes = buildExpertScenes(BUILTIN_EXPERT_TEMPLATES);
    expect(scenes.length).toBeGreaterThan(1);
  });
});

