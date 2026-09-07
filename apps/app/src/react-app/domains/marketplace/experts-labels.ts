/**
 * 专家 tab 的页面级双语字典。
 *
 * 与 `marketplace-dict.ts` 同一定位：只服务这一个 tab，不进全局 locales，
 * 避免为一个页面改动 10 个语言文件并触发 i18n-completeness 守卫。
 * 通用文案（加载 / 重试 / 计数）仍从 `marketplace-dict` 取，这里只放专家 tab
 * 独有的字符串。
 */
import { currentLocale } from "../../../i18n";
import type { ExpertGroupCardLabels } from "../experts/expert-group-card";
import type { ExpertGroupDialogLabels } from "../experts/expert-group-dialog";
import type { ExpertGroupResultPanelLabels } from "../experts/expert-group-result";

export const EXPERTS_DICT = {
  zh: {
    "experts.featured": "精选场景",
    "experts.section.experts": "专家",
    "experts.section.teams": "专家团",
    "experts.section.aria": "专家与专家团",
    "experts.sort.default": "综合",
    "experts.sort.latest": "最新",
    "experts.category.all": "全部",
    "experts.category.aria": "专家分类",
    "experts.searchEmpty": "没有匹配的专家，换个关键词或分类试试。",

    "experts.detail.summon": "召唤专家",
    "experts.detail.helps": "专家帮你做",
    "experts.detail.close": "关闭",
    "experts.detail.noDescription": "这位专家还没有填写描述。",

    "experts.teams.emptyTitle": "还没有专家团",
    "experts.teams.emptyHint": "把多位专家组成团队，由组长拆解任务、并行执行并汇总结果。",
    "experts.teams.create": "新建专家团",
    "experts.teams.edit": "编辑",
    "experts.teams.delete": "删除",
    "experts.teams.deleteConfirm": "确定删除「{name}」吗？这只删除本地保存的团队配置。",
    "experts.teams.promptPlaceholder": "描述要交给这个专家团的任务…",
    "experts.teams.promptRequired": "请先填写要交给专家团的任务。",
    "experts.teams.running": "正在由本机 agent 并行执行…",
    "experts.teams.result": "执行结果",
    "experts.teams.resultClose": "收起结果",
    "experts.teams.strategy.conservative": "保守",
    "experts.teams.strategy.balanced": "平衡",
    "experts.teams.strategy.aggressive": "激进",
    "experts.teams.membersSuffix": "位成员",
    "experts.teams.run": "一键运行",
    "experts.teams.titleCreate": "新建专家团",
    "experts.teams.titleEdit": "编辑专家团",
    "experts.teams.subtitle": "选择组长与成员，并设定它们的协作策略。",
    "experts.teams.name": "名称",
    "experts.teams.namePlaceholder": "例如：产品评审团",
    "experts.teams.nameRequired": "请填写专家团名称。",
    "experts.teams.description": "描述",
    "experts.teams.descriptionPlaceholder": "一句话说明这个专家团做什么",
    "experts.teams.leader": "组长",
    "experts.teams.leaderPlaceholder": "选择组长专家",
    "experts.teams.leaderRequired": "请选择一位组长专家。",
    "experts.teams.members": "成员",
    "experts.teams.membersPlaceholder": "选择成员专家",
    "experts.teams.addMember": "添加成员",
    "experts.teams.removeMember": "移除成员",
    "experts.teams.strategy": "协作策略",
    "experts.teams.save": "保存",
    "experts.teams.saving": "保存中…",
    "experts.teams.cancel": "取消",
    "experts.teams.saveFailed": "保存失败，请重试。",

    "experts.result.title": "执行结果",
    "experts.result.prompt": "任务：",
    "experts.result.startedAt": "开始：",
    "experts.result.endedAt": "结束：",
    "experts.result.synthesis": "组长汇总",
    "experts.result.statusPending": "待执行",
    "experts.result.statusRunning": "执行中",
    "experts.result.statusCompleted": "已完成",
    "experts.result.statusFailed": "失败",
    "experts.result.overallCompleted": "已完成",
    "experts.result.overallFailed": "执行失败",
    "experts.result.overallRunning": "进行中",
  },
  en: {
    "experts.featured": "Featured scenarios",
    "experts.section.experts": "Experts",
    "experts.section.teams": "Expert teams",
    "experts.section.aria": "Experts and expert teams",
    "experts.sort.default": "Default",
    "experts.sort.latest": "Latest",
    "experts.category.all": "All",
    "experts.category.aria": "Expert categories",
    "experts.searchEmpty": "No experts match. Try another keyword or category.",

    "experts.detail.summon": "Summon expert",
    "experts.detail.close": "Close",
    "experts.detail.helps": "What this expert can help with",
    "experts.detail.noDescription": "This expert has no description yet.",

    "experts.teams.emptyTitle": "No expert teams yet",
    "experts.teams.emptyHint":
      "Group experts into a team: the lead breaks the task down, members run in parallel, and results are synthesized.",
    "experts.teams.create": "New expert team",
    "experts.teams.edit": "Edit",
    "experts.teams.delete": "Delete",
    "experts.teams.deleteConfirm": "Delete “{name}”? This only removes the locally saved team config.",
    "experts.teams.promptPlaceholder": "Describe the task for this team…",
    "experts.teams.promptRequired": "Write the task for the team first.",
    "experts.teams.running": "Running in parallel on this machine's agents…",
    "experts.teams.result": "Run result",
    "experts.teams.resultClose": "Hide result",
    "experts.teams.strategy.conservative": "Conservative",
    "experts.teams.strategy.balanced": "Balanced",
    "experts.teams.strategy.aggressive": "Aggressive",
    "experts.teams.membersSuffix": "members",
    "experts.teams.run": "Run",
    "experts.teams.titleCreate": "New expert team",
    "experts.teams.titleEdit": "Edit expert team",
    "experts.teams.subtitle": "Pick a lead and members, then set how they collaborate.",
    "experts.teams.name": "Name",
    "experts.teams.namePlaceholder": "e.g., Product review team",
    "experts.teams.nameRequired": "Name is required.",
    "experts.teams.description": "Description",
    "experts.teams.descriptionPlaceholder": "One line about what this team does",
    "experts.teams.leader": "Team lead",
    "experts.teams.leaderPlaceholder": "Select the lead expert",
    "experts.teams.leaderRequired": "Select a team lead.",
    "experts.teams.members": "Members",
    "experts.teams.membersPlaceholder": "Select member experts",
    "experts.teams.addMember": "Add member",
    "experts.teams.removeMember": "Remove member",
    "experts.teams.strategy": "Collaboration strategy",
    "experts.teams.save": "Save",
    "experts.teams.saving": "Saving…",
    "experts.teams.cancel": "Cancel",
    "experts.teams.saveFailed": "Save failed. Please try again.",

    "experts.result.title": "Run result",
    "experts.result.prompt": "Task: ",
    "experts.result.startedAt": "Started: ",
    "experts.result.endedAt": "Ended: ",
    "experts.result.synthesis": "Lead synthesis",
    "experts.result.statusPending": "Pending",
    "experts.result.statusRunning": "Running",
    "experts.result.statusCompleted": "Completed",
    "experts.result.statusFailed": "Failed",
    "experts.result.overallCompleted": "Completed",
    "experts.result.overallFailed": "Failed",
    "experts.result.overallRunning": "In progress",
  },
} as const;

export type ExpertsDictKey = keyof (typeof EXPERTS_DICT)["zh"];
export type ExpertsDict = Record<ExpertsDictKey, string>;

export function pickExpertsDict(): ExpertsDict {
  return currentLocale() === "zh" ? EXPERTS_DICT.zh : EXPERTS_DICT.en;
}

/** `{token}` 插值，与 `marketplace-dict` 的 formatDict 同一套写法。 */
export function formatExperts(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);
}

// ---------- 专家团模块的标签映射（纯函数，可脱离页面渲染单测） ----------

export function expertGroupCardLabels(dict: ExpertsDict): ExpertGroupCardLabels {
  return {
    strategyConservative: dict["experts.teams.strategy.conservative"],
    strategyBalanced: dict["experts.teams.strategy.balanced"],
    strategyAggressive: dict["experts.teams.strategy.aggressive"],
    membersSuffix: dict["experts.teams.membersSuffix"],
    run: dict["experts.teams.run"],
    edit: dict["experts.teams.edit"],
    delete: dict["experts.teams.delete"],
  };
}

export function expertGroupDialogLabels(dict: ExpertsDict): ExpertGroupDialogLabels {
  return {
    titleCreate: dict["experts.teams.titleCreate"],
    titleEdit: dict["experts.teams.titleEdit"],
    subtitle: dict["experts.teams.subtitle"],
    name: dict["experts.teams.name"],
    namePlaceholder: dict["experts.teams.namePlaceholder"],
    nameRequired: dict["experts.teams.nameRequired"],
    description: dict["experts.teams.description"],
    descriptionPlaceholder: dict["experts.teams.descriptionPlaceholder"],
    leader: dict["experts.teams.leader"],
    leaderPlaceholder: dict["experts.teams.leaderPlaceholder"],
    leaderRequired: dict["experts.teams.leaderRequired"],
    members: dict["experts.teams.members"],
    membersPlaceholder: dict["experts.teams.membersPlaceholder"],
    strategy: dict["experts.teams.strategy"],
    addMember: dict["experts.teams.addMember"],
    removeMember: dict["experts.teams.removeMember"],
    save: dict["experts.teams.save"],
    saving: dict["experts.teams.saving"],
    cancel: dict["experts.teams.cancel"],
    saveFailed: dict["experts.teams.saveFailed"],
  };
}

export function expertGroupResultLabels(dict: ExpertsDict): ExpertGroupResultPanelLabels {
  return {
    resultTitle: dict["experts.result.title"],
    prompt: dict["experts.result.prompt"],
    startedAt: dict["experts.result.startedAt"],
    endedAt: dict["experts.result.endedAt"],
    synthesis: dict["experts.result.synthesis"],
    statusPending: dict["experts.result.statusPending"],
    statusRunning: dict["experts.result.statusRunning"],
    statusCompleted: dict["experts.result.statusCompleted"],
    statusFailed: dict["experts.result.statusFailed"],
    overallCompleted: dict["experts.result.overallCompleted"],
    overallFailed: dict["experts.result.overallFailed"],
    overallRunning: dict["experts.result.overallRunning"],
  };
}
