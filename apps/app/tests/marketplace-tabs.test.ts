/**
 * 能力页 tab 模型：顺序、深链别名、每 tab 的搜索占位符与右侧动作。
 * 这三件事是 WorkBuddy 对标的骨架，回归一次就会 whole-page 错位。
 */
import { describe, expect, test } from "bun:test";

import { MARKETPLACE_DICT } from "../src/react-app/domains/marketplace/marketplace-dict";
import {
  DEFAULT_MARKETPLACE_TAB,
  MARKETPLACE_ROUTE_ALIASES,
  MARKETPLACE_TABS,
  installedCountBadge,
  isMarketplaceTab,
  rightActionsForTab,
  searchPlaceholder,
  tabForPathname,
  tabLabel,
} from "../src/react-app/domains/marketplace/marketplace-tabs";

describe("能力页 tab 模型", () => {
  test("tab 顺序为 专家 | 技能 | 连接器，默认落在专家", () => {
    expect(MARKETPLACE_TABS).toEqual(["experts", "skills", "connectors"]);
    expect(DEFAULT_MARKETPLACE_TAB).toBe("experts");
  });

  test("browser 自动化不再是 tab（已从 pill 行退出，只留独立路由）", () => {
    expect(isMarketplaceTab("browser")).toBe(false);
    expect(MARKETPLACE_TABS).not.toContain("browser");
  });

  test("每个 tab 的标签与搜索占位符在两种语言里都有真实文案", () => {
    for (const locale of ["zh", "en"] as const) {
      const dict = MARKETPLACE_DICT[locale];
      const placeholders = MARKETPLACE_TABS.map((tab) => {
        const label = tabLabel(tab, dict);
        const placeholder = searchPlaceholder(tab, dict);
        expect(label.length).toBeGreaterThan(0);
        expect(placeholder.length).toBeGreaterThan(0);
        return placeholder;
      });
      // 三个 tab 的搜索语义不同（图一/图二/图三），占位符不允许重复。
      expect(new Set(placeholders).size).toBe(placeholders.length);
    }
    expect(tabLabel("experts", MARKETPLACE_DICT.zh)).toBe("专家");
    expect(tabLabel("skills", MARKETPLACE_DICT.zh)).toBe("技能");
    expect(tabLabel("connectors", MARKETPLACE_DICT.zh)).toBe("连接器");
  });

  test("深链别名预选对应 tab，未知路径回落默认 tab", () => {
    expect(Object.keys(MARKETPLACE_ROUTE_ALIASES).sort()).toEqual(["/connectors", "/experts", "/skills"]);
    expect(tabForPathname("/skills")).toBe("skills");
    expect(tabForPathname("/skills/react-patterns")).toBe("skills");
    expect(tabForPathname("/connectors")).toBe("connectors");
    expect(tabForPathname("/marketplace")).toBe(DEFAULT_MARKETPLACE_TAB);
    expect(tabForPathname("/session")).toBe(DEFAULT_MARKETPLACE_TAB);
  });

  test("右侧动作：专家=新建专家、技能=我安装的+添加技能、连接器=自定义连接器", () => {
    const dict = MARKETPLACE_DICT.zh;
    expect(rightActionsForTab("experts", dict, 3).map((a) => a.id)).toEqual(["new-expert"]);
    expect(rightActionsForTab("skills", dict, 7).map((a) => a.id)).toEqual(["installed-skills", "add-skill"]);
    expect(rightActionsForTab("connectors", dict, 7).map((a) => a.id)).toEqual(["custom-connector"]);
  });

  test("技能 tab 的安装数用调用方传入的真实值，专家 tab 不自称「我的专家」", () => {
    const dict = MARKETPLACE_DICT.zh;
    const [installed] = rightActionsForTab("skills", dict, 10);
    expect(installed?.count).toBe(10);
    const [expertAction] = rightActionsForTab("experts", dict, 10);
    expect(expertAction?.count).toBeUndefined();
    expect(expertAction?.label).toBe(dict["marketplace.agents.newExpert"]);
    // 「我的专家」需要 Expert 上没有的归属字段，出现即说明又造假了。
    for (const locale of ["zh", "en"] as const) {
      const labels = rightActionsForTab("experts", MARKETPLACE_DICT[locale], 5).map((a) => a.label);
      expect(labels.join()).not.toContain("我的");
      expect(labels.join()).not.toMatch(/my experts/i);
    }
  });

  test("installedCountBadge：0 不展示角标，避免出现「我安装的 0」", () => {
    expect(installedCountBadge(0)).toBeUndefined();
    expect(installedCountBadge(1)).toBe(1);
    expect(installedCountBadge(42)).toBe(42);
  });
});
