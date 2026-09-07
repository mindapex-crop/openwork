/** @jsxImportSource react */
import { useMemo, useState } from "react";
import { ChevronLeft, Code2, Download, Eye, Loader2, MessageSquareText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { currentLocale } from "../../../i18n";
import { cn } from "@/lib/utils";
import { skillCommandSlug, type SkillEntry } from "../skills/skill-catalog";
import {
  buildSkillDetailModel,
  skillFieldLabel,
  type SkillDetailModel,
} from "../skills/skill-detail-model";

import type { MarketplaceDict } from "./marketplace-dict";

export type SkillDetailDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: SkillEntry | null;
  /**
   * 技能正文（SKILL.md）。目录内技能即「将要安装到磁盘的那份内容」，所以详情
   * 与安装结果必然一致；磁盘上用户自行导入、我们读不到正文的技能传 undefined，
   * 此时详情只显示我们真正知道的字段，不编造说明。
   */
  markdown?: string;
  dict: MarketplaceDict;
  installed: boolean;
  canInstall: boolean;
  busy: boolean;
  onInstall: () => void;
  onTry: () => void;
  /** 已安装时提供；缺省则弹窗内不出现卸载入口。 */
  onUninstall?: () => void;
};

function DetailPreview({ detail, dict }: { detail: SkillDetailModel; dict: MarketplaceDict }) {
  const [showSource, setShowSource] = useState(false);
  const locale = currentLocale() === "zh" ? "zh" : "en";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-muted/30">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <span className="truncate font-mono text-[11px] text-muted-foreground">SKILL.md</span>
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5">
          <button
            type="button"
            onClick={() => setShowSource(false)}
            aria-pressed={!showSource}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors",
              !showSource ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Eye className="size-3" />
            {dict["marketplace.skills.detail.rendered"]}
          </button>
          <button
            type="button"
            onClick={() => setShowSource(true)}
            aria-pressed={showSource}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors",
              showSource ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Code2 className="size-3" />
            {dict["marketplace.skills.detail.source"]}
          </button>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {showSource ? (
          <pre className="whitespace-pre-wrap px-4 py-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
            {detail.body}
          </pre>
        ) : (
          <div className="flex flex-col gap-4 px-4 py-3">
            {detail.fields.length > 0 ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                {detail.fields.map((field) => (
                  <div key={field.key} className="contents">
                    <dt className="text-muted-foreground">{skillFieldLabel(field.key, locale)}</dt>
                    <dd className="min-w-0 break-words font-mono text-[11px] text-foreground">
                      {field.value}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {detail.capabilities.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-medium text-foreground/80">
                  {dict["marketplace.skills.detail.capabilities"]}
                </p>
                <ul className="flex flex-col gap-1">
                  {detail.capabilities.map((capability) => (
                    <li key={capability} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <MessageSquareText className="mt-0.5 size-3 shrink-0" />
                      <span>{capability}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

/**
 * 技能详情（图六 / 图七）：整块信息 + SKILL.md 预览，安装与「去试试」都在弹窗内。
 * 不展示下载量与星标 —— 没有数据源，且 no-invented-metrics 守卫会拦。
 */
export function SkillDetailDialog(props: SkillDetailDialogProps) {
  const { entry, dict } = props;
  const detail = useMemo(
    () =>
      props.markdown
        ? buildSkillDetailModel(props.markdown, entry ? { name: entry.name, description: entry.description } : undefined)
        : null,
    [props.markdown, entry],
  );

  if (!entry) return null;

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex max-h-[86vh] w-[min(920px,92vw)] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <div className="flex flex-col gap-3 px-6 pb-4 pt-5">
          <button
            type="button"
            onClick={() => props.onOpenChange(false)}
            className="flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-3.5" />
            {dict["marketplace.tabs.skills"]}
          </button>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate font-mono text-lg">{entry.name}</DialogTitle>
              <DialogDescription className="mt-1 leading-relaxed">
                {entry.description}
              </DialogDescription>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge variant="secondary" className="text-[10px]">
                  {entry.category}
                </Badge>
                {entry.tags.slice(0, 5).map((tag) => (
                  <Badge key={tag} variant="outline" className="text-[10px]">
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {props.installed ? (
                <>
                  {props.onUninstall ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={props.busy}
                      onClick={props.onUninstall}
                    >
                      {dict["marketplace.skills.uninstall"]}
                    </Button>
                  ) : null}
                  <Button size="sm" onClick={props.onTry}>
                    {dict["marketplace.skills.try"]}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  className="gap-1.5"
                  disabled={props.busy || !props.canInstall}
                  onClick={props.onInstall}
                  title={props.canInstall ? undefined : dict["marketplace.skills.needWorkspace"]}
                >
                  {props.busy ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  {dict["marketplace.skills.install"]}
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 px-6 pb-6">
          {detail ? (
            <DetailPreview detail={detail} dict={dict} />
          ) : (
            <div className="flex-1 rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
              {dict["marketplace.skills.importedNoDetail"]}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {dict["marketplace.skills.detail.usage"]}{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-primary">
              {skillCommandSlug(entry)}
            </code>
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
