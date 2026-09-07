/** @jsxImportSource react */
import { useCallback, useMemo, useState } from "react";
import {
  BarChart3,
  Briefcase,
  Check,
  Code2,
  Loader2,
  Microscope,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { InstalledSkillsState } from "./use-installed-skills";

import {
  SKILL_CATALOG,
  SKILL_CATEGORIES,
  filterSkills,
  type SkillCategory,
  type SkillEntry,
} from "./skill-catalog";

export type SkillMarketplacePageProps = {
  /** 由宿主头部搜索框控制的关键词。 */
  query: string;
  /** 由宿主头部「我安装的」切换控制。 */
  installedOnly: boolean;
  /** 与宿主共享的技能安装态。 */
  skills: InstalledSkillsState;
};

const ALL_CATEGORY = "全部" as const;
type ActiveCategory = SkillCategory | typeof ALL_CATEGORY;

const CATEGORY_META: Record<SkillCategory, { icon: typeof PenLine; className: string }> = {
  写作: { icon: PenLine, className: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
  数据分析: { icon: BarChart3, className: "bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  编程: { icon: Code2, className: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  办公: { icon: Briefcase, className: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  研究: { icon: Microscope, className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
};

function SkillIconTile({ entry, className }: { entry: SkillEntry; className?: string }) {
  const meta = CATEGORY_META[entry.category];
  const Icon = meta.icon;
  return (
    <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", meta.className, className)}>
      <Icon className="size-4.5" />
    </div>
  );
}

/** 精选技能（4 张，换一换打乱）。 */
const FEATURED_COUNT = 4;

export function SkillMarketplacePage(props: SkillMarketplacePageProps) {
  const { query, installedOnly, skills } = props;
  const [category, setCategory] = useState<ActiveCategory>(ALL_CATEGORY);
  const [featuredSeed, setFeaturedSeed] = useState(0);
  const inUseList = useMemo(() => [] as string[], []);
  const inUseSet = useMemo(() => new Set(inUseList), [inUseList]);

  const featured = useMemo(() => {
    const copy = [...SKILL_CATALOG];
    let s = featuredSeed + 7;
    for (let i = copy.length - 1; i > 0; i--) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const j = s % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, FEATURED_COUNT);
  }, [featuredSeed]);

  const shuffleFeatured = useCallback(() => setFeaturedSeed((prev) => prev + 1), []);

  const filtered = useMemo(() => {
    const base = filterSkills(SKILL_CATALOG, { query, category });
    if (installedOnly) return base.filter((entry) => skills.installedSet.has(entry.name));
    return base;
  }, [query, category, installedOnly, skills.installedSet]);

  return (
    <div className="flex flex-col gap-6 px-6 py-5">
      {/* 精选技能 */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">精选技能</h3>
          <button
            type="button"
            onClick={shuffleFeatured}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <RefreshCw className="size-3" />
            换一换
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {featured.map((entry) => (
            <SkillRowCard
              key={`featured-${entry.id}`}
              entry={entry}
              installed={skills.installedSet.has(entry.name)}
              busy={skills.busyName === entry.name}
              onInstall={() => void skills.install(entry)}
            />
          ))}
        </div>
      </section>

      {/* 推荐技能 */}
      <section className="flex flex-col gap-3">
        <h3 className="text-base font-semibold text-foreground">推荐技能</h3>

        {/* 分类 chips */}
        <div className="flex flex-wrap gap-1.5">
          {[ALL_CATEGORY, ...SKILL_CATEGORIES].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                category === c
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
              )}
            >
              {c}
            </button>
          ))}
        </div>

        {skills.actionError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-400">
            {skills.actionError}
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            {installedOnly ? "还没有安装任何技能。" : "没有匹配的技能，换个关键词或分类试试。"}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((entry) => (
              <SkillRowCard
                key={entry.id}
                entry={entry}
                installed={skills.installedSet.has(entry.name)}
                inUse={inUseSet.has(entry.name)}
                busy={skills.busyName === entry.name}
                onInstall={() => void skills.install(entry)}
                onUninstall={() => void skills.uninstall(entry)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function SkillRowCard({
  entry,
  installed,
  inUse,
  busy,
  onInstall,
  onUninstall,
}: {
  entry: SkillEntry;
  installed: boolean;
  inUse?: boolean;
  busy: boolean;
  onInstall: () => void;
  onUninstall?: () => void;
}) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 transition-all hover:-translate-y-0.5 hover:shadow-md">
      <SkillIconTile entry={entry} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-medium text-foreground">{entry.name}</h4>
          {installed ? (
            <div className="flex shrink-0 items-center gap-1">
              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                <Check className="size-3.5" />
              </span>
              {onUninstall ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onUninstall}
                  className="rounded p-0.5 text-muted-foreground transition-colors hover:text-destructive"
                  aria-label="卸载"
                  title="卸载"
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                </button>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onInstall}
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-colors hover:bg-foreground/90 disabled:opacity-50"
              aria-label="安装"
              title="安装"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            </button>
          )}
        </div>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {entry.description}
        </p>
        {installed && inUse ? (
          <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">使用中</span>
        ) : null}
      </div>
    </div>
  );
}
