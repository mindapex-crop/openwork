/**
 * 侧边栏模块导航（WorkBuddy 对标）。
 *
 * 命名基准：助理/计划/能力(专家·技能·连接器)/资料库/自动化/项目/灵感
 *           Assistant/Plans/Capabilities/Library/Automations/Projects/Inspiration
 *
 * 每一项都必须对应 session-route.tsx 真实渲染的模块页；没有面板的入口只会命中兜底跳转。
 * 专家/技能/连接器在页内以 tab 呈现，所以侧栏只有一个入口，label 由三个已有 key 拼；
 * /experts、/skills、/connectors 仍是预选 tab 的深链别名。
 * 所有文案都走 i18n key（sidebar.*），侧边栏渲染处不允许出现硬编码英文。
 */
export const SIDEBAR_NAV_ITEMS = [
  { id: "assistant", i18nKey: "sidebar.assistant", route: "/session" },
  { id: "plans", i18nKey: "sidebar.plans", route: "/plans" },
  {
    id: "capabilities",
    i18nKey: "sidebar.experts",
    /** 与 i18nKey 一起用 `·` 拼接成侧栏文案，避免为单个入口新增 10 份 locale。 */
    extraI18nKeys: ["sidebar.skills", "sidebar.connectors"],
    route: "/marketplace",
  },
  { id: "library", i18nKey: "sidebar.library", route: "/library" },
  { id: "automations", i18nKey: "sidebar.automations", route: "/automations" },
  { id: "projects", i18nKey: "sidebar.projects", route: "/projects" },
  { id: "inspiration", i18nKey: "sidebar.inspiration", route: "/inspiration" },
] as const;

export type SidebarNavId = (typeof SIDEBAR_NAV_ITEMS)[number]["id"];

/** 与 shell/session-route.tsx 的路由注册保持一致的路由正则（用于 active 高亮）。 */
export const SIDEBAR_NAV_ROUTE_REGEXES: Record<SidebarNavId, RegExp> = {
  assistant: /^\/session(?:\/|$)|^\/workspace\/[^/]+\/session(?:\/|$)/,
  plans: /^\/plans(?:\/|$)/,
  capabilities: /^\/marketplace(?:\/|$)|^\/experts(?:\/|$)|^\/skills(?:\/|$)|^\/connectors(?:\/|$)|^\/browser-automation(?:\/|$)/,
  library: /^\/library(?:\/|$)/,
  automations: /^\/automations(?:\/|$)/,
  projects: /^\/projects(?:\/|$)/,
  inspiration: /^\/inspiration(?:\/|$)/,
};

/** 不是侧栏入口、但同样占据主区的模块路由。 */
export const SIDEBAR_MODULE_ROUTE_REGEXES = {
  collab: /^\/collab-hub(?:\/|$)/,
} as const;
