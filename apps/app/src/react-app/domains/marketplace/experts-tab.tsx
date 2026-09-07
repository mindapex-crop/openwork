/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Layers, Loader2, Plus, UserRound, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MarbleAvatar } from "@/react-app/design-system/marble-avatar";

import { ExpertDetailModal } from "../experts/expert-detail-modal";
import { ExpertGroupCard } from "../experts/expert-group-card";
import { ExpertGroupDialog } from "../experts/expert-group-dialog";
import { ExpertGroupResultPanel } from "../experts/expert-group-result";
import { runExpertGroup } from "../experts/expert-group-runner";
import { useExpertGroupStore } from "../experts/expert-group-store";
import type { ExpertGroup, ExpertGroupInput, ExpertGroupResult } from "../experts/expert-group-types";
import { EXPERT_CATEGORIES, expertAvatarUrl, filterExpertsByCategory } from "../experts/expert-taxonomy";
import { filterExperts, useExpertsStore } from "../experts/experts-store";
import type { Expert } from "../experts/types";

import {
  MarketplaceCard,
  MarketplaceCardGrid,
  MarketplaceChipRail,
  MarketplaceSectionHeader,
} from "./marketplace-card";
import { formatDict } from "./marketplace-dict";
import {
  expertGroupCardLabels,
  expertGroupDialogLabels,
  expertGroupResultLabels,
  formatExperts,
  pickExpertsDict,
} from "./experts-labels";
import {
  expertByline,
  scenariosFromExperts,
  sortExperts,
  type ExpertSortMode,
} from "./marketplace-projections";
import type { ExpertsTabProps } from "./marketplace-tab-props";

/** 与 `filterExpertsByCategory` 的短路值对齐：它把 "全部" 视为不过滤。 */
const ALL_CATEGORY = "全部";

const SORT_MODES: readonly ExpertSortMode[] = ["default", "latest"];

const SECTIONS = ["experts", "teams"] as const;
type ExpertsSection = (typeof SECTIONS)[number];

/** 卡片标签区最多 4 条技能，溢出用真实计数表示（不编造分类）。 */
function capabilityTags(expert: Expert): string[] {
  const shown = expert.skills.slice(0, 4);
  const rest = expert.skills.length - shown.length;
  return rest > 0 ? [...shown, `+${rest}`] : shown;
}

/**
 * 能力页「专家」tab：精选场景（真数据分组）→ 专家 / 专家团 双子视图。
 *
 * - 专家视图：分类 chip（真实计数）+ 综合/最新排序（最新来自服务端 createdAt）
 *   + 4 列卡片，点卡片开详情弹窗，弹窗里召唤。
 * - 专家团视图：直接复用 `domains/experts/expert-group-*`（组长 + 成员 + 真
 *   `POST /teams/run-simple`），此前是无人引用的死代码。
 */
export function ExpertsTab(props: ExpertsTabProps) {
  const { dict } = props;
  const labels = pickExpertsDict();

  const experts = useExpertsStore((state) => state.experts);
  const status = useExpertsStore((state) => state.status);
  const error = useExpertsStore((state) => state.error);
  const fetchExperts = useExpertsStore((state) => state.fetchExperts);

  const [section, setSection] = useState<ExpertsSection>("experts");
  const [sort, setSort] = useState<ExpertSortMode>("default");
  const [category, setCategory] = useState<string>(ALL_CATEGORY);
  const [detailExpert, setDetailExpert] = useState<Expert | null>(null);

  const groups = useExpertGroupStore((state) => state.groups);
  const createGroup = useExpertGroupStore((state) => state.createGroup);
  const updateGroup = useExpertGroupStore((state) => state.updateGroup);
  const deleteGroup = useExpertGroupStore((state) => state.deleteGroup);
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [runPrompt, setRunPrompt] = useState("");
  const [runResult, setRunResult] = useState<ExpertGroupResult | null>(null);
  const [runningGroupId, setRunningGroupId] = useState<string | null>(null);
  const [runFeedback, setRunFeedback] = useState<string | null>(null);

  useEffect(() => {
    void fetchExperts();
  }, [fetchExperts]);

  const scenarios = useMemo(() => scenariosFromExperts(experts), [experts]);

  const categorySizes = useMemo(() => {
    const sizes = new Map<string, number>();
    for (const group of scenariosFromExperts(experts, 1)) sizes.set(group.category, group.experts.length);
    return sizes;
  }, [experts]);

  const chipOptions = useMemo(
    () => [
      { id: ALL_CATEGORY, label: labels["experts.category.all"], count: experts.length },
      ...EXPERT_CATEGORIES.filter((entry) => (categorySizes.get(entry) ?? 0) > 0).map((entry) => ({
        id: entry,
        label: entry,
        count: categorySizes.get(entry) ?? 0,
      })),
    ],
    [categorySizes, experts.length, labels],
  );

  const visible = useMemo(
    () => sortExperts(filterExpertsByCategory(filterExperts(experts, props.query), category), sort),
    [category, experts, props.query, sort],
  );

  const groupCardLabels = useMemo(() => expertGroupCardLabels(labels), [labels]);
  const groupDialogLabels = useMemo(() => expertGroupDialogLabels(labels), [labels]);
  const groupResultLabels = useMemo(() => expertGroupResultLabels(labels), [labels]);

  const openNewGroup = useCallback(() => {
    setEditingGroupId(null);
    setGroupDialogOpen(true);
  }, []);

  const handleGroupSubmit = useCallback(
    async (input: ExpertGroupInput) => {
      if (editingGroupId) await updateGroup(editingGroupId, input);
      else await createGroup(input);
    },
    [createGroup, editingGroupId, updateGroup],
  );

  const handleGroupOpenChange = useCallback((next: boolean) => {
    setGroupDialogOpen(next);
    if (!next) setEditingGroupId(null);
  }, []);

  const handleGroupDelete = useCallback(
    (group: ExpertGroup) => {
      const message = formatExperts(labels["experts.teams.deleteConfirm"], { name: group.name });
      const confirmed = globalThis.confirm?.(message) ?? true;
      if (confirmed) void deleteGroup(group.id);
    },
    [deleteGroup, labels],
  );

  const handleRunGroup = useCallback(
    async (group: ExpertGroup) => {
      const prompt = runPrompt.trim();
      if (!prompt) {
        setRunFeedback(labels["experts.teams.promptRequired"]);
        return;
      }
      setRunFeedback(null);
      setRunResult(null);
      setRunningGroupId(group.id);
      // runExpertGroup 内部已捕获网络/后端错误并返回 failed 结果，绝不伪造成功。
      const result = await runExpertGroup(group, prompt);
      setRunningGroupId(null);
      setRunResult(result);
    },
    [labels, runPrompt],
  );

  const editingGroup = editingGroupId
    ? groups.find((group) => group.id === editingGroupId) ?? null
    : null;

  const busy = status === "idle" || status === "loading";
  /** 只有拿到真实数据才展示排序与分类筛选，否则它们只是「全部 0」的噪音。 */
  const browsing = status === "ready" && experts.length > 0;

  let expertList: ReactNode = null;
  if (busy) {
    expertList = (
      <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {dict["marketplace.agents.loading"]}
      </p>
    );
  } else if (status === "error") {
    expertList = (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center">
        <p className="text-sm text-muted-foreground">
          {formatDict(dict["marketplace.agents.loadFailed"], { error: error ?? "" })}
        </p>
        <Button variant="outline" size="sm" onClick={() => void fetchExperts()}>
          {dict["marketplace.agents.retry"]}
        </Button>
      </div>
    );
  } else if (experts.length === 0) {
    expertList = (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-14 text-center">
        <UserRound className="size-8 text-muted-foreground" />
        <div>
          <p className="text-sm font-medium">{dict["marketplace.agents.emptyTitle"]}</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            {dict["marketplace.agents.emptyHint"]}
          </p>
        </div>
        <Button variant="outline" size="sm" className="gap-1" onClick={props.onCreateExpert}>
          <Plus className="size-3.5" />
          {dict["marketplace.agents.newExpert"]}
        </Button>
      </div>
    );
  } else if (visible.length === 0) {
    expertList = (
      <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
        {labels["experts.searchEmpty"]}
      </p>
    );
  } else {
    expertList = (
      <MarketplaceCardGrid>
        {visible.map((expert) => (
          <MarketplaceCard
            key={expert.id}
            testId={`expert-card-${expert.id}`}
            icon={<MarbleAvatar seed={expert.name || expert.id} className="size-8" />}
            iconSrc={expertAvatarUrl(expert)}
            title={expert.name}
            subtitle={expertByline(expert)}
            description={expert.description}
            tags={capabilityTags(expert)}
            onClick={() => setDetailExpert(expert)}
          />
        ))}
      </MarketplaceCardGrid>
    );
  }

  return (
    <div className="flex flex-col gap-4 pt-2 pb-4">
      {scenarios.length > 0 ? (
        <section className="flex flex-col gap-3">
          <MarketplaceSectionHeader title={labels["experts.featured"]} />
          <MarketplaceCardGrid>
            {scenarios.map((scenario) => (
              <MarketplaceCard
                key={scenario.category}
                testId={`expert-scenario-${scenario.category}`}
                icon={<Layers />}
                title={scenario.category}
                footer={
                  <ul className="flex flex-col gap-2">
                    {scenario.experts.map((expert) => (
                      <li key={expert.id}>
                        <button
                          type="button"
                          onClick={() => setDetailExpert(expert)}
                          className="flex w-full items-start gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-muted/60"
                        >
                          <MarbleAvatar seed={expert.name || expert.id} className="size-7 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium">{expert.name}</span>
                            {expert.description ? (
                              <span className="block truncate text-xs text-muted-foreground">
                                {expert.description}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                }
              />
            ))}
          </MarketplaceCardGrid>
        </section>
      ) : null}

      <div
        role="tablist"
        aria-label={labels["experts.section.aria"]}
        className="flex w-fit gap-1 rounded-xl bg-muted/40 p-1"
      >
        {SECTIONS.map((entry) => (
          <button
            key={entry}
            role="tab"
            type="button"
            aria-selected={section === entry}
            onClick={() => setSection(entry)}
            className={cn(
              "rounded-lg px-4 py-1.5 text-[13px] font-medium transition-colors",
              section === entry
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {entry === "experts" ? labels["experts.section.experts"] : labels["experts.section.teams"]}
          </button>
        ))}
      </div>

      {section === "experts" ? (
        <>
          {browsing ? (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex items-center gap-1">
                  {SORT_MODES.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={sort === mode}
                      onClick={() => setSort(mode)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                        sort === mode
                          ? "bg-muted text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {mode === "default" ? labels["experts.sort.default"] : labels["experts.sort.latest"]}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatDict(dict["marketplace.agents.count"], { count: String(visible.length) })}
                </span>
              </div>

              <MarketplaceChipRail
                ariaLabel={labels["experts.category.aria"]}
                options={chipOptions}
                value={category}
                onChange={setCategory}
              />
            </>
          ) : null}

          {expertList}
        </>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={runPrompt}
              onChange={(event) => setRunPrompt(event.target.value)}
              placeholder={labels["experts.teams.promptPlaceholder"]}
              aria-label={labels["experts.teams.promptPlaceholder"]}
              className="h-9 max-w-md rounded-lg"
            />
            <Button variant="outline" size="sm" className="gap-1" onClick={openNewGroup}>
              <Plus className="size-3.5" />
              {labels["experts.teams.create"]}
            </Button>
          </div>

          {runFeedback ? (
            <p className="text-xs text-destructive">{runFeedback}</p>
          ) : null}

          {runningGroupId ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              {labels["experts.teams.running"]}
            </p>
          ) : null}

          {runResult ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{labels["experts.teams.result"]}</h3>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  onClick={() => setRunResult(null)}
                >
                  <X className="size-3" />
                  {labels["experts.teams.resultClose"]}
                </Button>
              </div>
              <ExpertGroupResultPanel result={runResult} labels={groupResultLabels} />
            </div>
          ) : null}

          {groups.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-14 text-center">
              <Layers className="size-8 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">{labels["experts.teams.emptyTitle"]}</p>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                  {labels["experts.teams.emptyHint"]}
                </p>
              </div>
              <Button variant="outline" size="sm" className="gap-1" onClick={openNewGroup}>
                <Plus className="size-3.5" />
                {labels["experts.teams.create"]}
              </Button>
            </div>
          ) : (
            <MarketplaceCardGrid>
              {groups.map((group) => (
                <ExpertGroupCard
                  key={group.id}
                  group={group}
                  labels={groupCardLabels}
                  onRun={(next) => void handleRunGroup(next)}
                  onEdit={(next) => {
                    setEditingGroupId(next.id);
                    setGroupDialogOpen(true);
                  }}
                  onDelete={handleGroupDelete}
                />
              ))}
            </MarketplaceCardGrid>
          )}
        </section>
      )}

      <ExpertDetailModal
        expert={detailExpert}
        open={detailExpert !== null}
        onClose={() => setDetailExpert(null)}
        onSummon={(expert, prompt) => {
          setDetailExpert(null);
          props.onSummon(expert, prompt);
        }}
      />

      <ExpertGroupDialog
        open={groupDialogOpen}
        onOpenChange={handleGroupOpenChange}
        initial={editingGroup}
        labels={groupDialogLabels}
        onSubmit={handleGroupSubmit}
      />
    </div>
  );
}
