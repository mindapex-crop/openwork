/**
 * 能力页三个 tab 的入参契约。
 *
 * 页面壳持有搜索词、已安装集合与 composer 动作，tab 只负责渲染与自己的
 * 局部筛选态 —— 这样头部的「我安装的 N」角标和 tab 内容永远是同一份数据。
 */

import type { MarketplaceDict } from "./marketplace-dict";
import type { Expert } from "../experts/types";

export type MarketplaceTabProps = {
  dict: MarketplaceDict;
  /** 头部搜索框的当前值（由各 tab 自己决定匹配哪些字段）。 */
  query: string;
};

/** 桌面端工作区里真实存在的技能（listLocalSkills 的结果）。 */
export type InstalledSkillState = {
  /** 磁盘上存在的技能名，含精选目录与用户自行导入的。 */
  names: ReadonlySet<string>;
  /** 其中不属于内置目录的（= 用户自行导入）。 */
  importedNames: ReadonlySet<string>;
  /** 已安装但被停用的（server 把它放在 `.disabled/` 下）；仍是「我安装的」。 */
  disabledNames: ReadonlySet<string>;
  /** 当前运行时能不能切换（需要本机可写 server + 可写工作区）。 */
  canToggle: boolean;
  /** 真开关：成功返回 true；没有 server 或请求失败返回 false，UI 不谎报。 */
  setEnabled: (name: string, enabled: boolean) => Promise<boolean>;
  /** 安装/卸载/切换后重新读取磁盘与服务端状态。 */
  refresh: () => Promise<void>;
};

export type ExpertsTabProps = MarketplaceTabProps & {
  installed: InstalledSkillState;
  onCreateExpert: () => void;
  /**
   * 召唤专家：把专家写入 composer 的能力选择并把示例提示预填进新任务输入框，
   * 不自动发送（对齐图五）。
   */
  onSummon: (expert: Expert, prompt?: string) => void;
};

/** 技能 tab 的三个来源子视图，由页面壳控制（头部「我安装的 N」会直接切到 installed）。 */
export type SkillsSection = "browse" | "installed" | "imported";

export type SkillsTabProps = MarketplaceTabProps & {
  /** 桌面端安装目标工作区；缺省时只能记录安装状态，写不了盘。 */
  workspaceRoot?: string;
  installed: InstalledSkillState;
  section: SkillsSection;
  onSectionChange: (section: SkillsSection) => void;
  /** 「去试试」：预填 `[skill <name>] ` 到新任务输入框，不自动发送。 */
  onTrySkill: (skillName: string) => void;
  /** 「添加技能」：本地导入。 */
  onAddSkill: () => void;
};

export type ConnectorsTabProps = MarketplaceTabProps & {
  onOpenCustomConnector: () => void;
  /** 「试试这样用」：预填示例提示，不自动发送。 */
  onTryExample: (prompt: string) => void;
};
