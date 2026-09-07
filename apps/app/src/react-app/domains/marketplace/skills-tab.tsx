/** @jsxImportSource react */
import { useCallback, useMemo, useState } from "react";
import { Check, Loader2, MessageCircle, RefreshCw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { installSkillTemplate, readLocalSkill, uninstallSkill } from "@/app/lib/desktop";
import { isDesktopRuntime } from "@/app/lib/runtime-env";
import { toast } from "@/components/ui/sonner";
import {
  SKILL_CATEGORIES,
  buildSkillMarkdown,
  filterSkills,
  type SkillCategory,
  type SkillEntry,
} from "../skills/skill-catalog";
import { useSkillInstallStore } from "../skills/skill-install-store";

import {
  MarketplaceAddButton,
  MarketplaceCard,
  MarketplaceCardGrid,
  MarketplaceChipRail,
  MarketplaceSubTabs,
} from "./marketplace-card";
import { formatDict, type MarketplaceDict } from "./marketplace-dict";
import { SKILL_LIBRARY, pickFeaturedSkills, skillCategoryCounts } from "./marketplace-projections";
import { SkillDetailDialog } from "./skill-detail-dialog";
import type { SkillsSection, SkillsTabProps } from "./marketplace-tab-props";

const ALL_CATEGORY = "全部";
const SECTION_IDS: readonly SkillsSection[] = ["browse", "installed", "imported"];

type ExecResult = { ok: boolean; stdout: string; stderr: string };

/**
 * 详情要展示的 SKILL.md：
 * - 目录内技能用 `buildSkillMarkdown`，与安装时写入磁盘的内容走同一个函数，
 *   「看到的」和「装到的」不会分叉；
 * - 用户自行导入的技能读磁盘真身，读不到就不编造说明（弹窗会明说）。
 */
async function resolveSkillMarkdown(
  entry: SkillEntry,
  workspaceRoot: string | undefined,
  fromDisk: boolean,
): Promise<string | undefined> {
  if (!fromDisk) return buildSkillMarkdown(entry);
  const root = workspaceRoot?.trim();
  if (!root || !isDesktopRuntime()) return undefined;
  try {
    const result = (await readLocalSkill(root, entry.name)) as { path: string; content: string };
    return result.content;
  } catch {
    return undefined;
  }
}

export function SkillsTab(props: SkillsTabProps) {
  const { dict, installed, workspaceRoot } = props;
  const [category, setCategory] = useState<string>(ALL_CATEGORY);
  const [featuredSeed, setFeaturedSeed] = useState(0);
  const [detail, setDetail] = useState<{ entry: SkillEntry; markdown?: string } | null>(null);
  const [busyName, setBusyName] = useState<string | null>(null);

  const markInstalled = useSkillInstallStore((state) => state.markInstalled);
  const markUninstalled = useSkillInstallStore((state) => state.markUninstalled);

  const entries = SKILL_LIBRARY;
  const canWriteDisk = isDesktopRuntime() && Boolean(workspaceRoot?.trim());

  const featured = useMemo(
    () => pickFeaturedSkills(entries, installed.names, featuredSeed),
    [entries, installed.names, featuredSeed],
  );

  const chipOptions = useMemo(() => {
    const counts = skillCategoryCounts(entries);
    return [
      { id: ALL_CATEGORY, label: dict["marketplace.skills.category.all"], count: entries.length },
      ...SKILL_CATEGORIES.filter((c) => (counts.get(c) ?? 0) > 0).map((c) => ({
        id: c as string,
        label: c as string,
        count: counts.get(c) ?? 0,
      })),
    ];
  }, [dict, entries]);

  const visible = useMemo(() => {
    const filtered = filterSkills(entries, {
      query: props.query,
      category: category === ALL_CATEGORY ? undefined : (category as SkillCategory),
    });
    if (props.section === "installed") {
      return filtered.filter((entry) => installed.names.has(entry.name));
    }
    if (props.section === "imported") {
      return filtered.filter((entry) => installed.importedNames.has(entry.name));
    }
    return filtered;
  }, [category, entries, installed, props.query, props.section]);

  const sectionOptions = useMemo(
    () => [
      { id: "browse", label: dict["marketplace.skills.section.recommended"] },
      { id: "installed", label: dict["marketplace.skills.section.mine"], count: installed.names.size },
      { id: "imported", label: dict["marketplace.skills.section.imported"], count: installed.importedNames.size },
      { id: "skillhub", label: dict["marketplace.skills.section.skillhub"] },
    ],
    [dict, installed.importedNames.size, installed.names.size],
  );

  const toggle = useCallback(
    async (entry: SkillEntry, next: boolean) => {
      if (busyName) return;
      setBusyName(entry.name);
      const ok = await installed.setEnabled(entry.name, next);
      setBusyName(null);
      if (ok) {
        toast.success(
          next
            ? `${entry.name} · ${dict["marketplace.skills.state.installed"]}`
            : `${entry.name} · ${dict["marketplace.skills.state.disabled"]}`,
        );
        return;
      }
      toast.error(dict["marketplace.skills.toggleFailed"]);
    },
    [busyName, dict, installed],
  );

  const openDetail = useCallback(
    async (entry: SkillEntry) => {
      const fromDisk = !entries.some((item) => item.name === entry.name);
      setDetail({ entry, markdown: await resolveSkillMarkdown(entry, workspaceRoot, fromDisk) });
    },
    [entries, workspaceRoot],
  );

  const install = useCallback(
    async (entry: SkillEntry) => {
      if (busyName) return;
      setBusyName(entry.name);
      const root = workspaceRoot?.trim();
      try {
        if (root) {
          const result = (await installSkillTemplate(
            root,
            entry.name,
            buildSkillMarkdown(entry),
            { overwrite: false },
          )) as ExecResult;
          if (!result.ok && !/already exists/i.test(result.stderr)) {
            toast.error(result.stderr || result.stdout || dict["marketplace.skills.toast.installFailed"]);
            return;
          }
        }
        markInstalled(entry.name);
        await installed.refresh();
        // 没有可写工作区时只记录了安装状态，没真的落盘 —— 提示里说清楚。
        toast.success(
          canWriteDisk
            ? formatDict(dict["marketplace.skills.toast.installed"], { name: entry.name })
            : `${entry.name} · ${dict["marketplace.skills.needWorkspace"]}`,
        );
      } catch (error) {
        toast.error(error instanceof Error ? error.message : dict["marketplace.skills.toast.installFailed"]);
      } finally {
        setBusyName(null);
      }
    },
    [busyName, canWriteDisk, dict, installed, markInstalled, workspaceRoot],
  );

  const remove = useCallback(
    async (entry: SkillEntry) => {
      if (busyName) return;
      setBusyName(entry.name);
      const root = workspaceRoot?.trim();
      try {
        if (root) await uninstallSkill(root, entry.name);
        markUninstalled(entry.name);
        await installed.refresh();
        toast.info(formatDict(dict["marketplace.skills.toast.uninstalled"], { name: entry.name }));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : dict["marketplace.skills.toast.installFailed"]);
      } finally {
        setBusyName(null);
      }
    },
    [busyName, dict, installed, markUninstalled, workspaceRoot],
  );

  return (
    <div className="flex flex-col gap-4">
      {props.section === "browse" && !props.query.trim() ? (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-foreground/80">
              {dict["marketplace.skills.featured"]}
            </h2>
            <button
              type="button"
              onClick={() => setFeaturedSeed((seed) => seed + 1)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <RefreshCw className="size-3" />
              {dict["marketplace.skills.shuffle"]}
            </button>
          </div>
          <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
            {featured.map((entry) => (
              <div key={entry.id} className="w-60 shrink-0">
                <SkillCard
                  entry={entry}
                  dict={dict}
                  installed={installed.names.has(entry.name)}
                  enabled={!installed.disabledNames.has(entry.name)}
                  canToggle={installed.canToggle}
                  busy={busyName === entry.name}
                  onOpen={() => void openDetail(entry)}
                  onInstall={() => void install(entry)}
                  onTry={() => props.onTrySkill(entry.name)}
                  onToggle={(next) => void toggle(entry, next)}
                />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="flex items-end justify-between gap-3">
        <MarketplaceSubTabs
          ariaLabel={dict["marketplace.tabs.skills"]}
          options={sectionOptions}
          value={SECTION_IDS.includes(props.section) ? props.section : "browse"}
          onChange={(id) => {
            if (id === "skillhub") {
              props.onAddSkill();
              return;
            }
            props.onSectionChange(id as SkillsSection);
          }}
        />
        <p className="max-w-sm text-right text-xs text-muted-foreground">
          {dict["marketplace.skills.skillhub.hint"]}
        </p>
      </div>

      <MarketplaceChipRail
        ariaLabel={dict["marketplace.tabs.skills"]}
        options={chipOptions}
        value={category}
        onChange={setCategory}
      />

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          {props.section === "browse"
            ? dict["marketplace.skills.empty"]
            : dict["marketplace.skills.emptyMine"]}
        </div>
      ) : (
        <MarketplaceCardGrid>
          {visible.map((entry) => (
            <SkillCard
              key={entry.id}
              entry={entry}
              dict={dict}
              installed={installed.names.has(entry.name)}
              enabled={!installed.disabledNames.has(entry.name)}
              canToggle={installed.canToggle}
              busy={busyName === entry.name}
              onOpen={() => void openDetail(entry)}
              onInstall={() => void install(entry)}
              onTry={() => props.onTrySkill(entry.name)}
              onToggle={(next) => void toggle(entry, next)}
            />
          ))}
        </MarketplaceCardGrid>
      )}

      <SkillDetailDialog
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        entry={detail?.entry ?? null}
        markdown={detail?.markdown}
        dict={dict}
        installed={detail ? installed.names.has(detail.entry.name) : false}
        canInstall={canWriteDisk}
        busy={detail ? busyName === detail.entry.name : false}
        onInstall={() => {
          if (detail) void install(detail.entry);
        }}
        onTry={() => {
          if (detail) props.onTrySkill(detail.entry.name);
        }}
        onUninstall={
          detail && installed.names.has(detail.entry.name)
            ? () => void remove(detail.entry)
            : undefined
        }
      />
    </div>
  );
}

function SkillCard({
  entry,
  dict,
  installed,
  enabled,
  canToggle,
  busy,
  onOpen,
  onInstall,
  onTry,
  onToggle,
}: {
  entry: SkillEntry;
  dict: MarketplaceDict;
  installed: boolean;
  /** 已安装且当前参与推理（server 里没有落在 `.disabled/`）。 */
  enabled: boolean;
  canToggle: boolean;
  busy: boolean;
  onOpen: () => void;
  onInstall: () => void;
  onTry: () => void;
  onToggle: (next: boolean) => void;
}) {
  const inUse = useSkillInstallStore((state) => state.inUse.includes(entry.name));

  return (
    <MarketplaceCard
      icon={<Sparkles className="size-4" />}
      title={entry.name}
      description={entry.description}
      tags={[entry.category, ...entry.tags.slice(0, 2)]}
      onClick={onOpen}
      testId={`skill-card-${entry.name}`}
      action={
        installed ? (
          <div className="flex items-center gap-1.5">
            {inUse ? (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {dict["marketplace.skills.inUse"]}
              </Badge>
            ) : null}
            {enabled ? (
              <button
                type="button"
                aria-label={dict["marketplace.skills.try"]}
                title={dict["marketplace.skills.try"]}
                onClick={(event) => {
                  event.stopPropagation();
                  onTry();
                }}
                className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors hover:bg-primary/15"
              >
                <MessageCircle className="size-4" />
              </button>
            ) : null}
          </div>
        ) : (
          <MarketplaceAddButton
            label={dict["marketplace.skills.install"]}
            disabled={busy}
            onClick={onInstall}
          />
        )
      }
      footer={
        busy ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            {dict["marketplace.skills.install"]}
          </span>
        ) : installed ? (
          <div className="flex items-center justify-between gap-2">
            <span
              className={
                enabled
                  ? "inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"
                  : "inline-flex items-center gap-1 text-xs text-muted-foreground"
              }
            >
              <Check className="size-3" />
              {enabled
                ? dict["marketplace.skills.state.installed"]
                : dict["marketplace.skills.state.disabled"]}
            </span>
            <span className="inline-flex" onClick={(clickEvent) => clickEvent.stopPropagation()}>
              <Switch
                size="sm"
                checked={enabled}
                disabled={!canToggle || busy}
                aria-label={enabled ? dict["marketplace.skills.disable"] : dict["marketplace.skills.enable"]}
                onCheckedChange={onToggle}
                data-test-id={`skill-toggle-${entry.name}`}
              />
            </span>
          </div>
        ) : null
      }
    />
  );
}
