/** @jsxImportSource react */
import { MessageCircle, X, Zap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { MarbleAvatar } from "@/react-app/design-system/marble-avatar";

import { expertByline } from "../marketplace/marketplace-projections";
import { pickExpertsDict } from "../marketplace/experts-labels";
import { expertAvatarUrl, expertStartSuggestions } from "./expert-taxonomy";
import { summonIntent } from "./expert-summon";
import type { Expert } from "./types";

export type ExpertDetailModalProps = {
  expert: Expert | null;
  open: boolean;
  onClose: () => void;
  /**
   * 召唤：把专家写入 composer 能力选择并预填 `prompt`（不自动发送）。
   * prompt 由 `summonIntent` 生成，缺省时取第一条示例建议。
   */
  onSummon?: (expert: Expert, prompt?: string) => void;
};

export type ExpertDetailContentProps = ExpertDetailModalProps;

/**
 * 详情正文（不含 Dialog 外壳）。
 *
 * 单独导出是为了能在服务端渲染里直接断言可见内容：Base UI 的 Dialog 走
 * portal，`renderToStaticMarkup` 下正文不落地，只有这层能被测试看到。
 *
 * 刻意不渲染的东西：使用量/下载/收藏数（没有数据源）、底部装饰性输入框、
 * 需要配图的「使用案例」画廊 —— 宁可少一块，也不放假内容。
 */
export function ExpertDetailContent(props: ExpertDetailContentProps) {
  const { expert } = props;
  const labels = pickExpertsDict();
  if (!expert) return null;

  const byline = expertByline(expert);
  const avatarUrl = expertAvatarUrl(expert);
  const suggestions = expertStartSuggestions(expert);
  const summon = (suggestion?: string) => props.onSummon?.(expert, summonIntent(expert, suggestion));

  return (
    <div data-test-id="expert-detail" className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="size-14 shrink-0 rounded-full object-cover" />
        ) : (
          <MarbleAvatar seed={expert.name || expert.id} className="size-14 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <DialogTitle className="truncate text-base font-semibold">{expert.name}</DialogTitle>
            {byline ? (
              <span className="min-w-0 truncate text-sm text-muted-foreground">| {byline}</span>
            ) : null}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {expert.description || labels["experts.detail.noDescription"]}
          </p>
        </div>
        <DialogClose
          className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={labels["experts.detail.close"]}
        >
          <X className="size-4" />
        </DialogClose>
      </div>

      <Button size="lg" className="w-full gap-1.5" onClick={() => summon()}>
        <Zap className="size-4" />
        {labels["experts.detail.summon"]}
      </Button>

      {expert.skills.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {expert.skills.map((skill) => (
            <Badge key={skill} variant="secondary" className="text-[11px]">
              {skill}
            </Badge>
          ))}
        </div>
      ) : null}

      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
          <Zap className="size-3.5 text-muted-foreground" />
          {labels["experts.detail.helps"]}
        </h3>
        <ul className="flex flex-col gap-1.5">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => summon(suggestion)}
                className="flex w-full items-start gap-2.5 rounded-xl border border-border/70 px-3 py-2.5 text-left text-[13px] leading-relaxed text-muted-foreground transition-colors hover:border-border hover:bg-muted/40 hover:text-foreground"
              >
                <MessageCircle className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 flex-1">{suggestion}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * 专家详情弹窗（WorkBuddy 图五）：头像 + 名称 | 作者、黑色召唤 CTA、描述、
 * 能力标签、`专家帮你做` 可点击示例行。
 */
export function ExpertDetailModal(props: ExpertDetailModalProps) {
  if (!props.open || !props.expert) return null;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : props.onClose())}>
      <DialogContent className="max-w-lg">
        <ExpertDetailContent {...props} />
      </DialogContent>
    </Dialog>
  );
}
