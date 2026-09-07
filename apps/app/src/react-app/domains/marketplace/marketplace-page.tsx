/** @jsxImportSource react */
import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  Check,
  MessageCircle,
  Plug,
  Plus,
  Search,
  Settings2,
  Unplug,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea, ScrollAreaViewport } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { currentLocale } from "../../../i18n";
import { MCP_QUICK_CONNECT, getMcpServerName } from "@/app/constants";
import { FRIENDLY_PROVIDER_LABELS } from "@/app/utils";
import { cn } from "@/lib/utils";
import { MarbleAvatar } from "@/react-app/design-system/marble-avatar";

import { useOrgMcpConnections } from "../connections/use-org-mcp-connections";
import { connectionNeedsReconnect } from "../connections/native-provider-connections";
import { BUILTIN_EXPERT_TEMPLATES } from "../experts/expert-builtin";
import { ExpertCard } from "../experts/expert-card";
import { ExpertDetailDialog } from "../experts/expert-detail-dialog";
import { ExpertFormDialog, type ExpertFormLabels } from "../experts/expert-form";
import { filterExperts, useExpertsStore } from "../experts/experts-store";
import {
  EXPERT_CATEGORIES,
  buildExpertScenes,
  filterExpertsByCategory,
  isBuiltinExpert,
  sortExperts,
  type ExpertCategory,
  type ExpertSort,
} from "../experts/expert-taxonomy";
import type { Expert } from "../experts/types";
import { AddSkillDialog, type AddSkillDialogLabels } from "../skills/add-skill-dialog";
import { SkillMarketplacePage } from "../skills/skill-marketplace-page";
import { useInstalledSkills } from "../skills/use-installed-skills";
import { AutomationBuilder } from "../browser/automation-builder";
import { IM_CONNECTOR_DEFINITIONS, useImConnectorStore } from "../settings/im-connector-store";

// ---------- Connectors 视图投影（纯逻辑，可测试） ----------

export type ConnectorKind = "mcp" | "provider";
export type ConnectorStatus = "connected" | "needs_reconnect" | "available";
export type ConnectorSource = "org" | "catalog" | "builtin";

export type ConnectorItem = {
  id: string;
  name: string;
  description: string;
  kind: ConnectorKind;
  status: ConnectorStatus;
  source: ConnectorSource;
  iconSrc?: string;
};

export type ConnectorView = {
  mcpConnected: ConnectorItem[];
  mcpNeedsReconnect: ConnectorItem[];
  mcpAvailable: ConnectorItem[];
  providers: ConnectorItem[];
};

export type BuildConnectorViewInput = {
  orgConnections: Array<{
    id: string;
    name: string;
    description?: string;
    connected: boolean;
    needsReconnect?: boolean;
  }>;
  catalog: Array<{ id: string; name: string; description: string; iconSrc?: string }>;
  providers: Array<{ id: string; name: string }>;
};

/** 把"已连接的 org 连接 + 可连接的快捷目录 + 模型 Provider"投影为市场视图。 */
export function buildConnectorView(input: BuildConnectorViewInput): ConnectorView {
  const mcpConnected: ConnectorItem[] = [];
  const mcpNeedsReconnect: ConnectorItem[] = [];
  const mcpAvailable: ConnectorItem[] = [];
  const providers: ConnectorItem[] = [];

  const claimedByOrg = new Set<string>();

  for (const connection of input.orgConnections) {
    const base = {
      id: connection.id,
      name: connection.name,
      description: connection.description ?? "",
      kind: "mcp" as const,
      source: "org" as const,
    };
    if (connection.needsReconnect) {
      mcpNeedsReconnect.push({ ...base, status: "needs_reconnect" });
    } else if (connection.connected) {
      mcpConnected.push({ ...base, status: "connected" });
    } else {
      mcpAvailable.push({ ...base, status: "available" });
    }
    claimedByOrg.add(connection.id);
  }

  for (const entry of input.catalog) {
    if (claimedByOrg.has(entry.id)) continue;
    mcpAvailable.push({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      kind: "mcp",
      status: "available",
      source: "catalog",
      iconSrc: entry.iconSrc,
    });
  }

  for (const provider of input.providers) {
    providers.push({
      id: provider.id,
      name: provider.name,
      description: provider.id,
      kind: "provider",
      status: "available",
      source: "builtin",
    });
  }

  return { mcpConnected, mcpNeedsReconnect, mcpAvailable, providers };
}

// ---------- 页面级双语字典（不触碰全局 locales） ----------

const MARKETPLACE_DICT = {
  zh: {
    "marketplace.tabs.agents": "专家",
    "marketplace.tabs.skills": "技能",
    "marketplace.tabs.connectors": "连接器",
    "marketplace.tabs.browser": "自动化",
    "marketplace.browser.title": "浏览器自动化构建器",
    "marketplace.browser.subtitle": "创建、保存和执行浏览器自动化脚本",
    "marketplace.experts.searchPlaceholder": "搜索专家职称或描述",
    "marketplace.experts.myExperts": "我的专家",
    "marketplace.experts.newExpert": "新建专家",
    "marketplace.experts.scenes": "精选场景",
    "marketplace.experts.sort.comprehensive": "综合",
    "marketplace.experts.sort.hottest": "最热",
    "marketplace.experts.sort.newest": "最新",
    "marketplace.experts.emptyTitle": "还没有专家",
    "marketplace.experts.emptyHint": "创建第一位自定义专家，赋予它专属技能与工作方法。",
    "marketplace.experts.noMatch": "没有匹配的专家，换个关键词或分类试试。",
    "marketplace.experts.loadFailed": "加载专家失败：{error}",
    "marketplace.experts.retry": "重试",
    "marketplace.experts.deleteConfirm": "确定删除专家「{name}」吗？此操作不可撤销。",
    "marketplace.skills.searchPlaceholder": "搜索技能",
    "marketplace.skills.installed": "我安装的 {count}",
    "marketplace.skills.add": "添加技能",
    "marketplace.skills.addDialog.title": "添加技能",
    "marketplace.skills.addDialog.subtitle": "把常用能力打包成自定义技能，安装后随时复用。",
    "marketplace.skills.addDialog.name": "技能名称",
    "marketplace.skills.addDialog.namePlaceholder": "例如：weekly-report-writer",
    "marketplace.skills.addDialog.nameRequired": "请填写技能名称。",
    "marketplace.skills.addDialog.description": "技能描述",
    "marketplace.skills.addDialog.descriptionPlaceholder": "一句话说明这个技能做什么",
    "marketplace.skills.addDialog.descriptionRequired": "请填写技能描述。",
    "marketplace.skills.addDialog.cancel": "取消",
    "marketplace.skills.addDialog.add": "添加",
    "marketplace.connectors.searchPlaceholder": "搜索连接器",
    "marketplace.connectors.custom": "自定义连接器",
    "marketplace.connectors.status.connected": "已连接",
    "marketplace.connectors.status.needsReconnect": "需要重连",
    "marketplace.connectors.status.available": "可连接",
    "marketplace.connectors.manage": "管理",
    "marketplace.connectors.connect": "连接",
    "marketplace.connectors.empty": "没有匹配的连接器。",
    "marketplace.expertForm.titleCreate": "新建专家",
    "marketplace.expertForm.titleEdit": "编辑专家",
    "marketplace.expertForm.subtitle": "配置专家的角色、能力与工作方法。",
    "marketplace.expertForm.name": "名称",
    "marketplace.expertForm.namePlaceholder": "例如：代码审查专家",
    "marketplace.expertForm.nameRequired": "请填写专家名称。",
    "marketplace.expertForm.description": "描述",
    "marketplace.expertForm.descriptionPlaceholder": "一句话说明专家的职责",
    "marketplace.expertForm.category": "分类",
    "marketplace.expertForm.systemPrompt": "System Prompt",
    "marketplace.expertForm.systemPromptPlaceholder": "定义专家的系统指令…",
    "marketplace.expertForm.systemPromptRequired": "请填写 System Prompt。",
    "marketplace.expertForm.methodology": "工作方法",
    "marketplace.expertForm.methodologyPlaceholder": "描述专家处理任务的流程与原则（可选）",
    "marketplace.expertForm.skills": "绑定技能",
    "marketplace.expertForm.skillsHint": "从本地技能目录中多选，供专家调用。",
    "marketplace.expertForm.model": "推荐模型",
    "marketplace.expertForm.modelPlaceholder": "例如：deepseek-coder",
    "marketplace.expertForm.save": "保存",
    "marketplace.expertForm.saving": "保存中…",
    "marketplace.expertForm.cancel": "取消",
    "marketplace.expertForm.close": "关闭",
    "marketplace.expertForm.back": "返回",
    "marketplace.expertForm.saveFailed": "保存失败，请重试。",
  },
  en: {
    "marketplace.tabs.agents": "Experts",
    "marketplace.tabs.skills": "Skills",
    "marketplace.tabs.connectors": "Connectors",
    "marketplace.tabs.browser": "Automation",
    "marketplace.browser.title": "Browser Automation Builder",
    "marketplace.browser.subtitle": "Create, save, and run browser automation scripts",
    "marketplace.experts.searchPlaceholder": "Search expert title or description",
    "marketplace.experts.myExperts": "My Experts",
    "marketplace.experts.newExpert": "New Expert",
    "marketplace.experts.scenes": "Featured Scenes",
    "marketplace.experts.sort.comprehensive": "Top",
    "marketplace.experts.sort.hottest": "Hottest",
    "marketplace.experts.sort.newest": "Newest",
    "marketplace.experts.emptyTitle": "No experts yet",
    "marketplace.experts.emptyHint": "Create your first custom expert with its own skills and methodology.",
    "marketplace.experts.noMatch": "No experts match. Try another keyword or category.",
    "marketplace.experts.loadFailed": "Failed to load experts: {error}",
    "marketplace.experts.retry": "Retry",
    "marketplace.experts.deleteConfirm": "Delete expert “{name}”? This cannot be undone.",
    "marketplace.skills.searchPlaceholder": "Search skills",
    "marketplace.skills.installed": "Installed {count}",
    "marketplace.skills.add": "Add Skill",
    "marketplace.skills.addDialog.title": "Add Skill",
    "marketplace.skills.addDialog.subtitle": "Package a custom skill you can install and reuse.",
    "marketplace.skills.addDialog.name": "Skill name",
    "marketplace.skills.addDialog.namePlaceholder": "e.g., weekly-report-writer",
    "marketplace.skills.addDialog.nameRequired": "Skill name is required.",
    "marketplace.skills.addDialog.description": "Description",
    "marketplace.skills.addDialog.descriptionPlaceholder": "One line about what this skill does",
    "marketplace.skills.addDialog.descriptionRequired": "Description is required.",
    "marketplace.skills.addDialog.cancel": "Cancel",
    "marketplace.skills.addDialog.add": "Add",
    "marketplace.connectors.searchPlaceholder": "Search connectors",
    "marketplace.connectors.custom": "Custom Connector",
    "marketplace.connectors.status.connected": "Connected",
    "marketplace.connectors.status.needsReconnect": "Reconnect needed",
    "marketplace.connectors.status.available": "Available",
    "marketplace.connectors.manage": "Manage",
    "marketplace.connectors.connect": "Connect",
    "marketplace.connectors.empty": "No connectors match your search.",
    "marketplace.expertForm.titleCreate": "New Expert",
    "marketplace.expertForm.titleEdit": "Edit Expert",
    "marketplace.expertForm.subtitle": "Configure the expert's role, capabilities, and methodology.",
    "marketplace.expertForm.name": "Name",
    "marketplace.expertForm.namePlaceholder": "e.g., Code Review Expert",
    "marketplace.expertForm.nameRequired": "Name is required.",
    "marketplace.expertForm.description": "Description",
    "marketplace.expertForm.descriptionPlaceholder": "One line about what this expert does",
    "marketplace.expertForm.category": "Category",
    "marketplace.expertForm.systemPrompt": "System Prompt",
    "marketplace.expertForm.systemPromptPlaceholder": "Define the expert's system instructions…",
    "marketplace.expertForm.systemPromptRequired": "System Prompt is required.",
    "marketplace.expertForm.methodology": "Methodology",
    "marketplace.expertForm.methodologyPlaceholder": "How the expert approaches tasks (optional)",
    "marketplace.expertForm.skills": "Bound Skills",
    "marketplace.expertForm.skillsHint": "Select skills from the local catalog the expert can call.",
    "marketplace.expertForm.model": "Recommended model",
    "marketplace.expertForm.modelPlaceholder": "e.g., deepseek-coder",
    "marketplace.expertForm.save": "Save",
    "marketplace.expertForm.saving": "Saving…",
    "marketplace.expertForm.cancel": "Cancel",
    "marketplace.expertForm.close": "Close",
    "marketplace.expertForm.back": "Back",
    "marketplace.expertForm.saveFailed": "Save failed. Please try again.",
  },
} as const;

type MarketplaceDictKey = keyof (typeof MARKETPLACE_DICT)["zh"];
type MarketplaceDict = Record<MarketplaceDictKey, string>;

const pickDict = (): MarketplaceDict => (currentLocale() === "zh" ? MARKETPLACE_DICT.zh : MARKETPLACE_DICT.en);

function format(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);
}

// ---------- 精选场景（由真实专家分类聚合，无虚构内容） ----------

const SCENE_GRADIENTS: Record<ExpertCategory, string> = {
  企业: "from-indigo-500/20 via-indigo-500/5 to-transparent",
  日常: "from-sky-500/20 via-sky-500/5 to-transparent",
  学习: "from-emerald-500/20 via-emerald-500/5 to-transparent",
  效率: "from-amber-500/20 via-amber-500/5 to-transparent",
  自媒体: "from-rose-500/20 via-rose-500/5 to-transparent",
  电商: "from-violet-500/20 via-violet-500/5 to-transparent",
  其他: "from-slate-500/20 via-slate-500/5 to-transparent",
};

function SceneTile({
  category,
  experts,
  onSelect,
}: {
  category: ExpertCategory;
  experts: readonly Expert[];
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex min-h-36 flex-col rounded-2xl border border-border bg-gradient-to-br p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md",
        SCENE_GRADIENTS[category],
      )}
    >
      <h4 className="text-base font-semibold text-foreground">{category}</h4>
      <div className="mt-3 flex flex-1 flex-col justify-end gap-1.5">
        {experts.map((expert) => (
          <span key={expert.id} className="flex min-w-0 items-center gap-1.5 text-xs text-foreground/70">
            <MarbleAvatar seed={expert.name || expert.id} className="size-4 shrink-0" />
            <span className="truncate">{expert.name}</span>
          </span>
        ))}
      </div>
    </button>
  );
}

// ---------- 页面 ----------

type MarketplaceTab = "agents" | "skills" | "connectors" | "browser";

export type MarketplacePageProps = {
  onClose?: () => void;
  initialTab?: MarketplaceTab;
  workspaceRoot?: string;
  client?: unknown;
  /** 由宿主注入：以给定提示词发起一个真实会话；expertId 触发会话级专家绑定。 */
  onStartTask?: (prompt: string, expertId?: string) => void;
  /**
   * 连接器"管理/连接"入口（缺省 no-op）。
   * TODO 联调：由宿主注入打开对应连接配置/授权流程。
   */
  onManageConnector?: (item: ConnectorItem) => void;
};

const SORT_OPTIONS: readonly ExpertSort[] = ["comprehensive", "hottest", "newest"];

export function MarketplacePage(props: MarketplacePageProps) {
  const dict = pickDict();
  const [activeTab, setActiveTab] = useState<MarketplaceTab>(props.initialTab ?? "agents");

  // ---- 专家 tab 状态 ----
  const [agentsSearch, setAgentsSearch] = useState("");
  const [agentsCategory, setAgentsCategory] = useState<string>("全部");
  const [agentsSort, setAgentsSort] = useState<ExpertSort>("comprehensive");
  const [myExpertsOnly, setMyExpertsOnly] = useState(false);
  const [detailExpert, setDetailExpert] = useState<Expert | null>(null);
  const [expertFormOpen, setExpertFormOpen] = useState(false);
  const [editingExpert, setEditingExpert] = useState<Expert | null>(null);

  // ---- 技能 tab 状态 ----
  const [skillsQuery, setSkillsQuery] = useState("");
  const [installedOnly, setInstalledOnly] = useState(false);
  const [addSkillOpen, setAddSkillOpen] = useState(false);
  const skills = useInstalledSkills(props.workspaceRoot);

  // ---- 连接器 tab 状态 ----
  const [connectorsSearch, setConnectorsSearch] = useState("");

  // ---- IM 连接器数据 ----
  const imConnectorStates = useImConnectorStore((state) => state.states);
  const refreshImConnectors = useImConnectorStore((state) => state.refresh);

  useEffect(() => {
    refreshImConnectors();
  }, [refreshImConnectors]);

  // ---- 真实连接器数据（org 连接 + 快捷目录 + 模型 Provider） ----
  const orgConnections = useOrgMcpConnections();

  const connectorView = useMemo<ConnectorView>(
    () =>
      buildConnectorView({
        orgConnections: orgConnections.connections.map((connection) => ({
          id: connection.id,
          name: connection.name,
          description: connection.url,
          connected:
            connection.credentialMode === "shared" ? connection.connected : connection.connectedForMe,
          needsReconnect: connectionNeedsReconnect(connection),
        })),
        catalog: MCP_QUICK_CONNECT.filter(
          (entry) => !entry.defaultHidden && entry.kind !== "extension" && entry.kind !== "ui-control",
        ).map((entry) => ({
          id: entry.serverName ?? getMcpServerName(entry),
          name: entry.name,
          description: entry.description,
          iconSrc: entry.iconSrc,
        })),
        providers: Object.entries(FRIENDLY_PROVIDER_LABELS).map(([id, name]) => ({ id, name })),
      }),
    [orgConnections.connections],
  );

  // ---- 真实专家数据（内置模板 + 服务端 /api/experts） ----
  const serverExperts = useExpertsStore((state) => state.experts);
  const expertsStatus = useExpertsStore((state) => state.status);
  const expertsError = useExpertsStore((state) => state.error);
  const fetchExperts = useExpertsStore((state) => state.fetchExperts);
  const createExpert = useExpertsStore((state) => state.createExpert);
  const updateExpert = useExpertsStore((state) => state.updateExpert);
  const deleteExpert = useExpertsStore((state) => state.deleteExpert);

  useEffect(() => {
    void fetchExperts();
  }, [fetchExperts]);

  const allExperts = useMemo<Expert[]>(
    () => [...BUILTIN_EXPERT_TEMPLATES, ...serverExperts],
    [serverExperts],
  );

  const scenes = useMemo(() => buildExpertScenes(allExperts), [allExperts]);

  const showScenes = !agentsSearch.trim() && agentsCategory === "全部" && !myExpertsOnly;

  const visibleExperts = useMemo(() => {
    let list: readonly Expert[] = myExpertsOnly
      ? allExperts.filter((expert) => !isBuiltinExpert(expert))
      : allExperts;
    list = filterExpertsByCategory(list, agentsCategory);
    list = filterExperts(list, agentsSearch);
    return sortExperts(list, agentsSort);
  }, [allExperts, myExpertsOnly, agentsCategory, agentsSearch, agentsSort]);

  const handleDeleteExpert = (expert: Expert) => {
    const confirmed = globalThis.confirm?.(format(dict["marketplace.experts.deleteConfirm"], { name: expert.name })) ?? true;
    if (!confirmed) return;
    void deleteExpert(expert.id);
  };

  const expertFormLabels = useMemo<ExpertFormLabels>(
    () => ({
      titleCreate: dict["marketplace.expertForm.titleCreate"],
      titleEdit: dict["marketplace.expertForm.titleEdit"],
      subtitle: dict["marketplace.expertForm.subtitle"],
      name: dict["marketplace.expertForm.name"],
      namePlaceholder: dict["marketplace.expertForm.namePlaceholder"],
      nameRequired: dict["marketplace.expertForm.nameRequired"],
      description: dict["marketplace.expertForm.description"],
      descriptionPlaceholder: dict["marketplace.expertForm.descriptionPlaceholder"],
      category: dict["marketplace.expertForm.category"],
      systemPrompt: dict["marketplace.expertForm.systemPrompt"],
      systemPromptPlaceholder: dict["marketplace.expertForm.systemPromptPlaceholder"],
      systemPromptRequired: dict["marketplace.expertForm.systemPromptRequired"],
      methodology: dict["marketplace.expertForm.methodology"],
      methodologyPlaceholder: dict["marketplace.expertForm.methodologyPlaceholder"],
      skills: dict["marketplace.expertForm.skills"],
      skillsHint: dict["marketplace.expertForm.skillsHint"],
      model: dict["marketplace.expertForm.model"],
      modelPlaceholder: dict["marketplace.expertForm.modelPlaceholder"],
      save: dict["marketplace.expertForm.save"],
      saving: dict["marketplace.expertForm.saving"],
      cancel: dict["marketplace.expertForm.cancel"],
      close: dict["marketplace.expertForm.close"],
      back: dict["marketplace.expertForm.back"],
      saveFailed: dict["marketplace.expertForm.saveFailed"],
    }),
    [dict],
  );

  const addSkillLabels = useMemo<AddSkillDialogLabels>(
    () => ({
      title: dict["marketplace.skills.addDialog.title"],
      subtitle: dict["marketplace.skills.addDialog.subtitle"],
      name: dict["marketplace.skills.addDialog.name"],
      namePlaceholder: dict["marketplace.skills.addDialog.namePlaceholder"],
      nameRequired: dict["marketplace.skills.addDialog.nameRequired"],
      description: dict["marketplace.skills.addDialog.description"],
      descriptionPlaceholder: dict["marketplace.skills.addDialog.descriptionPlaceholder"],
      descriptionRequired: dict["marketplace.skills.addDialog.descriptionRequired"],
      cancel: dict["marketplace.skills.addDialog.cancel"],
      add: dict["marketplace.skills.addDialog.add"],
    }),
    [dict],
  );

  // ---- 连接器扁平网格（IM + MCP + Provider，全部真实条目） ----
  const flatConnectors = useMemo(() => {
    const terms = connectorsSearch.trim().toLowerCase();
    const matches = (name: string, description: string) =>
      !terms || name.toLowerCase().includes(terms) || description.toLowerCase().includes(terms);

    const imNames = new Set(IM_CONNECTOR_DEFINITIONS.map((def) => def.name.toLowerCase()));
    const items: Array<{ key: string; item: ConnectorItem; chat?: boolean }> = [];

    for (const def of IM_CONNECTOR_DEFINITIONS) {
      if (!matches(def.name, def.description)) continue;
      const state = imConnectorStates.find((s) => s.id === def.id);
      items.push({
        key: `im:${def.id}`,
        chat: true,
        item: {
          id: def.id,
          name: def.name,
          description: def.description,
          kind: "mcp",
          status: state?.status === "connected" ? "connected" : "available",
          source: "builtin",
        },
      });
    }

    const mcpGroups: Array<{ list: ConnectorItem[]; chatIds?: ReadonlySet<string> }> = [
      { list: connectorView.mcpConnected },
      { list: connectorView.mcpNeedsReconnect },
      { list: connectorView.mcpAvailable },
    ];
    for (const group of mcpGroups) {
      for (const item of group.list) {
        if (item.source === "catalog" && imNames.has(item.name.toLowerCase())) continue;
        if (!matches(item.name, item.description)) continue;
        items.push({ key: `mcp:${item.id}`, item });
      }
    }

    for (const item of connectorView.providers) {
      if (!matches(item.name, item.description)) continue;
      items.push({ key: `provider:${item.id}`, item });
    }

    return items;
  }, [connectorsSearch, imConnectorStates, connectorView]);

  const sortLabels: Record<ExpertSort, string> = {
    comprehensive: dict["marketplace.experts.sort.comprehensive"],
    hottest: dict["marketplace.experts.sort.hottest"],
    newest: dict["marketplace.experts.sort.newest"],
  };

  return (
    <div className="flex h-full flex-col">
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as MarketplaceTab)}
        className="flex h-full min-h-0 flex-col gap-0"
      >
        {/* 顶部：页签 + 右侧按页签切换的搜索/操作区（WorkBuddy 顶栏） */}
        <div className="flex items-end justify-between gap-4 border-b border-border px-6 pt-2">
          <TabsList variant="line" className="h-10 shrink-0 gap-1 p-0">
            <TabsTrigger value="agents" className="h-10 px-3">
              {dict["marketplace.tabs.agents"]}
            </TabsTrigger>
            <TabsTrigger value="skills" className="h-10 px-3">
              {dict["marketplace.tabs.skills"]}
            </TabsTrigger>
            <TabsTrigger value="connectors" className="h-10 px-3">
              {dict["marketplace.tabs.connectors"]}
            </TabsTrigger>
            <TabsTrigger value="browser" className="h-10 px-3">
              {dict["marketplace.tabs.browser"]}
            </TabsTrigger>
          </TabsList>

          <div className="flex min-w-0 items-center gap-2 pb-1.5">
            {activeTab === "agents" ? (
              <>
                <HeaderSearch
                  value={agentsSearch}
                  onChange={setAgentsSearch}
                  placeholder={dict["marketplace.experts.searchPlaceholder"]}
                />
                <Button
                  variant={myExpertsOnly ? "default" : "outline"}
                  size="sm"
                  className="h-9 shrink-0 gap-1.5"
                  aria-pressed={myExpertsOnly}
                  onClick={() => setMyExpertsOnly((prev) => !prev)}
                >
                  {dict["marketplace.experts.myExperts"]}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0 gap-1.5"
                  onClick={() => {
                    setEditingExpert(null);
                    setExpertFormOpen(true);
                  }}
                >
                  <Plus className="size-3.5" />
                  {dict["marketplace.experts.newExpert"]}
                </Button>
              </>
            ) : null}

            {activeTab === "skills" ? (
              <>
                <HeaderSearch
                  value={skillsQuery}
                  onChange={setSkillsQuery}
                  placeholder={dict["marketplace.skills.searchPlaceholder"]}
                />
                <Button
                  variant={installedOnly ? "default" : "outline"}
                  size="sm"
                  className="h-9 shrink-0 gap-1.5"
                  aria-pressed={installedOnly}
                  onClick={() => setInstalledOnly((prev) => !prev)}
                >
                  {format(dict["marketplace.skills.installed"], { count: String(skills.installedCount) })}
                </Button>
                <Button
                  size="sm"
                  className="h-9 shrink-0 gap-1.5"
                  onClick={() => setAddSkillOpen(true)}
                >
                  <Plus className="size-3.5" />
                  {dict["marketplace.skills.add"]}
                </Button>
              </>
            ) : null}

            {activeTab === "connectors" ? (
              <>
                <HeaderSearch
                  value={connectorsSearch}
                  onChange={setConnectorsSearch}
                  placeholder={dict["marketplace.connectors.searchPlaceholder"]}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0 gap-1.5"
                  onClick={() =>
                    props.onManageConnector?.({
                      id: "custom-connector",
                      name: dict["marketplace.connectors.custom"],
                      description: "",
                      kind: "mcp",
                      status: "available",
                      source: "catalog",
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  {dict["marketplace.connectors.custom"]}
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <ScrollAreaViewport>
            {/* ---------------- 专家 ---------------- */}
            {activeTab === "agents" ? (
            <div className="m-0">
              <div className="flex flex-col gap-6 px-6 py-5">
                {showScenes && scenes.length > 0 ? (
                  <section className="flex flex-col gap-3">
                    <h3 className="text-base font-semibold text-foreground">
                      {dict["marketplace.experts.scenes"]}
                    </h3>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                      {scenes.map((scene) => (
                        <SceneTile
                          key={scene.category}
                          category={scene.category}
                          experts={scene.experts}
                          onSelect={() => setAgentsCategory(scene.category)}
                        />
                      ))}
                    </div>
                  </section>
                ) : null}

                <section className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {["全部", ...EXPERT_CATEGORIES].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setAgentsCategory(cat)}
                          className={cn(
                            "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                            agentsCategory === cat
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground",
                          )}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {SORT_OPTIONS.map((sort) => (
                        <button
                          key={sort}
                          type="button"
                          onClick={() => setAgentsSort(sort)}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                            agentsSort === sort
                              ? "bg-muted text-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {sortLabels[sort]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {expertsStatus === "error" ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-400">
                      <span>{format(dict["marketplace.experts.loadFailed"], { error: expertsError ?? "" })}</span>
                      <Button variant="outline" size="sm" onClick={() => void fetchExperts()}>
                        {dict["marketplace.experts.retry"]}
                      </Button>
                    </div>
                  ) : null}

                  {myExpertsOnly && visibleExperts.length === 0 && allExperts.filter((e) => !isBuiltinExpert(e)).length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-16">
                      <Bot className="mb-3 size-10 text-muted-foreground" />
                      <p className="text-sm font-medium text-muted-foreground">
                        {dict["marketplace.experts.emptyTitle"]}
                      </p>
                      <p className="mt-1 max-w-sm text-center text-xs text-muted-foreground">
                        {dict["marketplace.experts.emptyHint"]}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-4 h-9 gap-1.5"
                        onClick={() => {
                          setEditingExpert(null);
                          setExpertFormOpen(true);
                        }}
                      >
                        <Plus className="size-3.5" />
                        {dict["marketplace.experts.newExpert"]}
                      </Button>
                    </div>
                  ) : visibleExperts.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center text-sm text-muted-foreground">
                      {dict["marketplace.experts.noMatch"]}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                      {visibleExperts.map((expert) =>
                        isBuiltinExpert(expert) ? (
                          <ExpertCard
                            key={expert.id}
                            expert={expert}
                            onOpen={(next) => setDetailExpert(next)}
                          />
                        ) : (
                          <ExpertCard
                            key={expert.id}
                            expert={expert}
                            onOpen={(next) => setDetailExpert(next)}
                            onEdit={(next) => {
                              setEditingExpert(next);
                              setExpertFormOpen(true);
                            }}
                            onDelete={handleDeleteExpert}
                          />
                        ),
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>
            ) : null}

            {/* ---------------- 技能 ---------------- */}
            {activeTab === "skills" ? (
              <SkillMarketplacePage query={skillsQuery} installedOnly={installedOnly} skills={skills} />
            ) : null}

            {/* ---------------- 连接器 ---------------- */}
            {activeTab === "connectors" ? (
            <div className="m-0">
              <div className="flex flex-col gap-4 px-6 py-5">
                {flatConnectors.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center text-sm text-muted-foreground">
                    {dict["marketplace.connectors.empty"]}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {flatConnectors.map(({ key, item, chat }) => (
                      <ConnectorCard
                        key={key}
                        item={item}
                        chat={chat}
                        connectLabel={dict["marketplace.connectors.connect"]}
                        manageLabel={dict["marketplace.connectors.manage"]}
                        connectedLabel={dict["marketplace.connectors.status.connected"]}
                        reconnectLabel={dict["marketplace.connectors.status.needsReconnect"]}
                        onManage={props.onManageConnector}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
            ) : null}

            {/* ---------------- 浏览器自动化 ---------------- */}
            {activeTab === "browser" ? (
            <div className="m-0">
              <div className="flex flex-col gap-2 px-6 pb-4 pt-4">
                <div>
                  <h2 className="font-heading text-base font-medium">{dict["marketplace.browser.title"]}</h2>
                  <p className="mt-1 text-sm text-dls-secondary">{dict["marketplace.browser.subtitle"]}</p>
                </div>
                <div className="min-h-[500px] flex-1">
                  <AutomationBuilder />
                </div>
              </div>
            </div>
            ) : null}
          </ScrollAreaViewport>
        </ScrollArea>
      </Tabs>

      {/* 专家表单（新建 / 编辑） */}
      <ExpertFormDialog
        open={expertFormOpen}
        onOpenChange={setExpertFormOpen}
        labels={expertFormLabels}
        initial={editingExpert}
        onSubmit={async (input) => {
          if (editingExpert) await updateExpert(editingExpert.id, input);
          else await createExpert(input);
          setExpertFormOpen(false);
          setEditingExpert(null);
        }}
      />

      {/* 专家详情（召唤入口） */}
      <ExpertDetailDialog
        expert={detailExpert}
        open={detailExpert !== null}
        onOpenChange={(next) => {
          if (!next) setDetailExpert(null);
        }}
        workspaceRoot={props.workspaceRoot}
        onStartTask={props.onStartTask}
      />

      {/* 添加自定义技能 */}
      <AddSkillDialog
        open={addSkillOpen}
        onOpenChange={setAddSkillOpen}
        labels={addSkillLabels}
        onAdd={(entry) => skills.install(entry)}
      />
    </div>
  );
}

// ---------- 顶部搜索框 ----------

function HeaderSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative w-56 max-w-full">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="h-9 pl-9"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={placeholder}
      />
    </div>
  );
}

// ---------- 连接器卡片（WorkBuddy 扁平网格样式） ----------

function ConnectorCard({
  item,
  chat,
  connectLabel,
  manageLabel,
  connectedLabel,
  reconnectLabel,
  onManage,
}: {
  item: ConnectorItem;
  chat?: boolean;
  connectLabel: string;
  manageLabel: string;
  connectedLabel: string;
  reconnectLabel: string;
  onManage?: (item: ConnectorItem) => void;
}) {
  const isConnected = item.status === "connected";
  const needsReconnect = item.status === "needs_reconnect";
  const isAvailable = item.status === "available";
  const Icon = item.kind === "provider" ? Bot : item.source === "org" ? Plug : Unplug;
  const actionLabel = isAvailable ? connectLabel : manageLabel;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onManage?.(item)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onManage?.(item);
        }
      }}
      className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      <div
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl",
          isConnected ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
        )}
      >
        {item.iconSrc ? (
          <img src={item.iconSrc} alt="" loading="lazy" className="size-5 object-contain" />
        ) : (
          <Icon className="size-4.5" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <h4 className="truncate text-sm font-medium text-foreground">{item.name}</h4>
          {isConnected ? (
            <span
              className="size-1.5 shrink-0 rounded-full bg-green-500"
              title={connectedLabel}
              aria-label={connectedLabel}
            />
          ) : null}
          {needsReconnect ? (
            <span
              className="size-1.5 shrink-0 rounded-full bg-amber-500"
              title={reconnectLabel}
              aria-label={reconnectLabel}
            />
          ) : null}
          {chat ? <MessageCircle className="size-3 shrink-0 text-muted-foreground" /> : null}
        </div>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {item.description || "—"}
        </p>
      </div>

      {isAvailable ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onManage?.(item);
          }}
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-colors hover:bg-foreground/90"
          aria-label={actionLabel}
          title={actionLabel}
        >
          <Plus className="size-3.5" />
        </button>
      ) : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onManage?.(item);
          }}
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground"
          aria-label={actionLabel}
          title={isConnected ? connectedLabel : reconnectLabel}
        >
          {isConnected ? <Check className="size-3.5" /> : <Settings2 className="size-3.5" />}
        </button>
      )}
    </div>
  );
}
