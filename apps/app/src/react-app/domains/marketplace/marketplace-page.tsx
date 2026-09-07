/** @jsxImportSource react */
import { useCallback, useMemo, useState } from "react";
import { Globe, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { useComposerCapabilityStore } from "../session/surface/composer/composer-capability-store";
import { setComposerPrefill } from "../session/surface/composer-prefill";
import { ExpertFormDialog, type ExpertFormLabels } from "../experts/expert-form";
import { useExpertsStore } from "../experts/experts-store";
import type { Expert, ExpertInput } from "../experts/types";
import { toast } from "@/components/ui/sonner";

import { pickMarketplaceDict } from "./marketplace-dict";
import {
  DEFAULT_MARKETPLACE_TAB,
  installedCountBadge,
  rightActionsForTab,
  searchPlaceholder,
  tabLabel,
  MARKETPLACE_TABS,
  type MarketplaceTab,
  type RightAction,
} from "./marketplace-tabs";
import { ConnectorsTab } from "./connectors-tab";
import { ExpertsTab } from "./experts-tab";
import { SkillsTab } from "./skills-tab";
import type { SkillsSection } from "./marketplace-tab-props";
import { useInstalledSkills } from "./use-installed-skills";

export type MarketplacePageProps = {
  onClose?: () => void;
  initialTab?: MarketplaceTab;
  workspaceRoot?: string;
  /** 由宿主注入：以给定提示词直接发起一个真实会话（会发送）。 */
  onStartTask?: (prompt: string) => void;
  /** 宿主能力入口：缺省时对应按钮不渲染，避免出现点了没反应的死按钮。 */
  onAddSkill?: () => void;
  onOpenCustomConnector?: () => void;
  onOpenBrowserAutomation?: () => void;
};

/**
 * 能力页（对标 WorkBuddy 的「专家 · 技能 · 连接器」单入口）。
 *
 * 页面壳持有：当前 tab、每个 tab 各自的搜索词、技能安装态、以及召唤/试用动作
 * ——tab 只渲染自己那块内容，因此切换 tab 不会丢掉滚动位置之外的筛选状态。
 */
export function MarketplacePage(props: MarketplacePageProps) {
  const dict = pickMarketplaceDict();
  const [activeTab, setActiveTab] = useState<MarketplaceTab>(
    props.initialTab ?? DEFAULT_MARKETPLACE_TAB,
  );
  const [queries, setQueries] = useState<Record<MarketplaceTab, string>>({
    experts: "",
    skills: "",
    connectors: "",
  });
  const [skillsSection, setSkillsSection] = useState<SkillsSection>("browse");
  const [expertFormOpen, setExpertFormOpen] = useState(false);
  const installed = useInstalledSkills(props.workspaceRoot);
  const { onClose } = props;
  const createExpert = useExpertsStore((state) => state.createExpert);

  const query = queries[activeTab];
  const setQuery = useCallback(
    (value: string) => setQueries((current) => ({ ...current, [activeTab]: value })),
    [activeTab],
  );

  /**
   * 召唤专家：写 composer 的能力选择 + 可选预填示例提示，然后回新任务输入框。
   * 不自动发送 —— 框定发生在首条任务创建时（session-route 的 frameCapabilityPrompt），
   * 发送前用户仍然能看到并改掉那个 chip。
   */
  const summonExpert = useCallback(
    (expert: Expert, prompt?: string) => {
      useComposerCapabilityStore.getState().setExpert(expert.id);
      if (prompt) setComposerPrefill(prompt);
      onClose?.();
    },
    [onClose],
  );

  const trySkill = useCallback(
    (skillName: string) => {
      setComposerPrefill(`[skill ${skillName}] `);
      onClose?.();
    },
    [onClose],
  );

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

  const actions = rightActionsForTab(activeTab, dict, installed.names.size);

  const runAction = useCallback(
    (action: RightAction) => {
      switch (action.id) {
        case "new-expert":
          setExpertFormOpen(true);
          return;
        case "installed-skills":
          setActiveTab("skills");
          setSkillsSection("installed");
          return;
        case "add-skill":
          props.onAddSkill?.();
          return;
        case "custom-connector":
          props.onOpenCustomConnector?.();
          return;
      }
    },
    [props],
  );

  const submitExpert = useCallback(
    async (input: ExpertInput) => {
      const created = await createExpert(input);
      if (created) {
        setExpertFormOpen(false);
        toast.success(`${dict["marketplace.agents.newExpert"]}：${created.name}`);
      }
    },
    [createExpert, dict],
  );

  return (
    <div className="flex h-full flex-col gap-4 px-4 pb-4">
      <div className="flex flex-wrap items-center gap-3 pt-3">
        <div role="tablist" aria-label={dict["marketplace.title"]} className="flex items-baseline gap-5">
          {MARKETPLACE_TABS.map((tab) => (
            <button
              key={tab}
              role="tab"
              type="button"
              aria-selected={activeTab === tab}
              data-test-id={`marketplace-tab-${tab}`}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "text-lg font-semibold transition-colors",
                activeTab === tab ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tabLabel(tab, dict)}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="relative w-56 max-w-[40vw]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder={searchPlaceholder(activeTab, dict)}
              aria-label={searchPlaceholder(activeTab, dict)}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          {actions.map((action) => {
            const count = action.count === undefined ? undefined : installedCountBadge(action.count);
            return (
              <Button
                key={action.id}
                variant="outline"
                size="sm"
                data-test-id={`marketplace-action-${action.id}`}
                onClick={() => runAction(action)}
                className="gap-1.5 whitespace-nowrap"
              >
                {action.label}
                {count === undefined ? null : (
                  <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{count}</span>
                )}
              </Button>
            );
          })}

          {props.onOpenBrowserAutomation ? (
            <Button
              variant="ghost"
              size="icon-sm"
              data-test-id="marketplace-open-browser-automation"
              aria-label={dict["marketplace.tabs.browser"]}
              onClick={props.onOpenBrowserAutomation}
              title={dict["marketplace.tabs.browser"]}
              className="text-muted-foreground"
            >
              <Globe className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1" data-test-id={`marketplace-panel-${activeTab}`}>
        {activeTab === "experts" ? (
          <ExpertsTab
            dict={dict}
            query={query}
            installed={installed}
            onCreateExpert={() => setExpertFormOpen(true)}
            onSummon={summonExpert}
          />
        ) : null}
        {activeTab === "skills" ? (
          <SkillsTab
            dict={dict}
            query={query}
            workspaceRoot={props.workspaceRoot}
            installed={installed}
            section={skillsSection}
            onSectionChange={setSkillsSection}
            onTrySkill={trySkill}
            onAddSkill={() => props.onAddSkill?.()}
          />
        ) : null}
        {activeTab === "connectors" ? (
          <ConnectorsTab
            dict={dict}
            query={query}
            onOpenCustomConnector={() => props.onOpenCustomConnector?.()}
            onTryExample={(prompt) => {
              setComposerPrefill(prompt);
              onClose?.();
            }}
          />
        ) : null}
      </div>

      <ExpertFormDialog
        open={expertFormOpen}
        onOpenChange={setExpertFormOpen}
        labels={expertFormLabels}
        onSubmit={submitExpert}
      />
    </div>
  );
}

export type { MarketplaceTab } from "./marketplace-tabs";
export type { ConnectorItem } from "./connector-view";
