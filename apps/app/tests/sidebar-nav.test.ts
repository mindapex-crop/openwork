import { describe, expect, test } from "bun:test";

import { t } from "../src/i18n";
import {
  SIDEBAR_NAV_ITEMS,
  SIDEBAR_NAV_ROUTE_REGEXES,
} from "../src/react-app/domains/session/sidebar/sidebar-nav";

// 侧栏模块：助理/计划/能力(专家·技能·连接器)/资料库/自动化/项目/灵感
// 专家·技能·连接器 在页内以 tab 呈现，侧栏只占一个入口。
const navLabel = (item: (typeof SIDEBAR_NAV_ITEMS)[number], locale: "zh" | "en") => {
  const keys = [item.i18nKey, ...("extraI18nKeys" in item ? item.extraI18nKeys : [])];
  return keys.map((key) => t(key, locale)).join("·");
};

describe("模块侧边栏（sidebar-nav）", () => {
  test("正好 7 个导航项，能力入口取代专家/技能/连接器三项", () => {
    expect(SIDEBAR_NAV_ITEMS).toHaveLength(7);
    expect(SIDEBAR_NAV_ITEMS.map((item) => item.id)).toEqual([
      "assistant",
      "plans",
      "capabilities",
      "library",
      "automations",
      "projects",
      "inspiration",
    ]);
    const retired = ["experts", "skills", "connectors"];
    for (const id of retired) {
      expect(SIDEBAR_NAV_ITEMS.some((item) => item.id === id)).toBe(false);
    }
  });

  test("每个导航项都走 i18n key（sidebar.*）且中英文文案均已配置", () => {
    for (const item of SIDEBAR_NAV_ITEMS) {
      const keys = [item.i18nKey, ...("extraI18nKeys" in item ? item.extraI18nKeys : [])];
      for (const key of keys) {
        expect(key).toMatch(/^sidebar\./);
        expect(t(key, "en")).not.toBe(key);
        expect(t(key, "zh")).not.toBe(key);
      }
    }
  });

  test("中文文案符合命名基准，能力项为 专家·技能·连接器", () => {
    const zhLabels = Object.fromEntries(
      SIDEBAR_NAV_ITEMS.map((item) => [item.id, navLabel(item, "zh")]),
    );
    expect(zhLabels.assistant).toBe("助理");
    expect(zhLabels.plans).toBe("计划");
    expect(zhLabels.capabilities).toBe("专家·技能·连接器");
    expect(zhLabels.library).toBe("资料库");
    expect(zhLabels.automations).toBe("自动化");
    expect(zhLabels.projects).toBe("项目");
    expect(zhLabels.inspiration).toBe("灵感");
  });

  test("导航项不包含硬编码英文标签", () => {
    const raw = SIDEBAR_NAV_ITEMS.map((item) => item.i18nKey).join(" ");
    expect(raw).not.toMatch(/Automations|Projects|Skills|Knowledge|Marketplace|Collab/);
    expect(raw).not.toMatch(/^[A-Z][a-z]+$/);
  });

  test("每个导航项都有路由正则，且匹配自身路由、拒绝无关路径", () => {
    for (const item of SIDEBAR_NAV_ITEMS) {
      expect(SIDEBAR_NAV_ROUTE_REGEXES[item.id]).toBeInstanceOf(RegExp);
      expect(SIDEBAR_NAV_ROUTE_REGEXES[item.id].test(item.route)).toBe(true);
    }
    expect(SIDEBAR_NAV_ROUTE_REGEXES.capabilities.test("/session")).toBe(false);
    expect(SIDEBAR_NAV_ROUTE_REGEXES.library.test("/library")).toBe(true);
    expect(SIDEBAR_NAV_ROUTE_REGEXES.library.test("/knowledge")).toBe(false);
    expect(SIDEBAR_NAV_ROUTE_REGEXES.inspiration.test("/inspiration")).toBe(true);
    expect(SIDEBAR_NAV_ROUTE_REGEXES.inspiration.test("/projects")).toBe(false);
  });

  test("三个 tab 别名路由与浏览器自动化页都高亮同一个能力入口", () => {
    for (const path of ["/marketplace", "/experts", "/skills", "/connectors", "/browser-automation"]) {
      expect(SIDEBAR_NAV_ROUTE_REGEXES.capabilities.test(path)).toBe(true);
    }
    // 别名不再各自成项，避免侧栏出现四个入口指向同一页。
    expect(SIDEBAR_NAV_ROUTE_REGEXES.capabilities.test("/plans")).toBe(false);
    expect(SIDEBAR_NAV_ROUTE_REGEXES.capabilities.test("/library")).toBe(false);
  });
});
