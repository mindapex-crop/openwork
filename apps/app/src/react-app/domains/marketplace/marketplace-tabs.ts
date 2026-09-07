/**
 * 能力页 tab 模型（纯逻辑，可测）：tab 顺序、每 tab 的搜索占位符与右侧动作。
 * 顺序对齐 WorkBuddy：专家 | 技能 | 连接器。
 */

import type { MarketplaceDict } from "./marketplace-dict";

export type MarketplaceTab = "experts" | "skills" | "connectors";

export const MARKETPLACE_TABS: readonly MarketplaceTab[] = ["experts", "skills", "connectors"];

export const DEFAULT_MARKETPLACE_TAB: MarketplaceTab = "experts";

export function isMarketplaceTab(value: unknown): value is MarketplaceTab {
  return typeof value === "string" && (MARKETPLACE_TABS as readonly string[]).includes(value);
}

/** 深链别名 → tab：/experts /skills /connectors 保留为预选入口。 */
export const MARKETPLACE_ROUTE_ALIASES: Record<string, MarketplaceTab> = {
  "/experts": "experts",
  "/skills": "skills",
  "/connectors": "connectors",
};

export function tabForPathname(pathname: string): MarketplaceTab {
  for (const [prefix, tab] of Object.entries(MARKETPLACE_ROUTE_ALIASES)) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return tab;
  }
  return DEFAULT_MARKETPLACE_TAB;
}

export function tabLabel(tab: MarketplaceTab, dict: MarketplaceDict): string {
  switch (tab) {
    case "experts":
      return dict["marketplace.tabs.experts"];
    case "skills":
      return dict["marketplace.tabs.skills"];
    case "connectors":
      return dict["marketplace.tabs.connectors"];
  }
}

export function searchPlaceholder(tab: MarketplaceTab, dict: MarketplaceDict): string {
  switch (tab) {
    case "experts":
      return dict["marketplace.search.experts"];
    case "skills":
      return dict["marketplace.search.skills"];
    case "connectors":
      return dict["marketplace.search.connectors"];
  }
}

export type RightAction = {
  id: "new-expert" | "installed-skills" | "add-skill" | "custom-connector";
  label: string;
  /** installed-skills 展示真实安装数。 */
  count?: number;
};

/**
 * 每个 tab 右上角的动作按钮（图一「我安装的 10 / 添加技能」、图二「自定义连接器」）。
 * 专家 tab 用「新建专家」：Expert 上没有可信的归属字段，「我的专家」会是假筛选。
 * count 由调用方传入真实数值，缺省不展示角标。
 */
export function rightActionsForTab(
  tab: MarketplaceTab,
  dict: MarketplaceDict,
  installedSkillCount: number,
): RightAction[] {
  switch (tab) {
    case "experts":
      return [{ id: "new-expert", label: dict["marketplace.agents.newExpert"] }];
    case "skills":
      return [
        {
          id: "installed-skills",
          label: dict["marketplace.skills.installed"],
          count: installedSkillCount,
        },
        { id: "add-skill", label: dict["marketplace.skills.add"] },
      ];
    case "connectors":
      return [{ id: "custom-connector", label: dict["marketplace.connectors.custom"] }];
  }
}

/** 「我安装的 N」：0 时仍展示按钮但不带角标，避免出现「我安装的 0」。 */
export function installedCountBadge(count: number): number | undefined {
  return count > 0 ? count : undefined;
}
