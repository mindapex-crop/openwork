/** @jsxImportSource react */
import type { ReactNode } from "react";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * WorkBuddy 风格能力卡片原语：白卡 + 左上图标 + 右上动作 + 两行描述。
 * 专家 / 技能 / 连接器三个 tab 共用，保证三块视觉一致。
 */

export type MarketplaceCardProps = {
  /** 图标区内容：品牌 img 或 lucide 图标。 */
  icon?: ReactNode;
  /** 品牌图标 URL；与 icon 二选一，iconSrc 优先。 */
  iconSrc?: string;
  iconAlt?: string;
  title: string;
  /** 标题下方的次要行（如专家作者）。 */
  subtitle?: string;
  description?: string;
  /** 标题右侧的状态标记（如已连接绿点）。 */
  statusDot?: boolean;
  tags?: string[];
  /** 右上角动作区（`+` / 气泡 / 开关）。 */
  action?: ReactNode;
  /** 卡片底部固定区（如安装状态行）。 */
  footer?: ReactNode;
  onClick?: () => void;
  className?: string;
  /** 供测试与样式定位的稳定标识。 */
  testId?: string;
};

export function MarketplaceCard(props: MarketplaceCardProps) {
  const interactive = Boolean(props.onClick);

  return (
    <Card
      data-slot="marketplace-card"
      data-test-id={props.testId}
      variant="outline"
      className={cn(
        "gap-0 rounded-xl border-border/70 bg-card p-4 shadow-none transition-all",
        interactive && "cursor-pointer hover:border-border hover:shadow-sm",
        props.className,
      )}
      onClick={props.onClick}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {props.iconSrc ? (
              <img
                src={props.iconSrc}
                alt={props.iconAlt ?? ""}
                loading="lazy"
                className="size-8 shrink-0 rounded-lg object-contain"
              />
            ) : props.icon ? (
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/70 [&_svg]:size-4">
                {props.icon}
              </div>
            ) : null}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-[15px] font-medium leading-tight">{props.title}</h3>
                {props.statusDot ? (
                  <span
                    data-slot="marketplace-card-dot"
                    className="size-1.5 shrink-0 rounded-full bg-emerald-500"
                  />
                ) : null}
              </div>
              {props.subtitle ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{props.subtitle}</p>
              ) : null}
            </div>
          </div>
        </div>
        {props.action ? <div className="shrink-0">{props.action}</div> : null}
      </div>

      {props.description ? (
        <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
          {props.description}
        </p>
      ) : null}

      {props.tags && props.tags.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {props.tags.map((tag) => (
            <Badge
              key={tag}
              variant="secondary"
              className="h-5 rounded-md px-1.5 text-[11px] font-normal"
            >
              {tag}
            </Badge>
          ))}
        </div>
      ) : null}

      {props.footer ? <div className="mt-3">{props.footer}</div> : null}
    </Card>
  );
}

/**
 * 文字子标签行（图一的「推荐 / SkillHub」）。与 chip rail 的区别：子标签切换的是
 * 内容来源，chip 切换的是分类，所以两者在页面上同时存在。
 */
export function MarketplaceSubTabs({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ id: string; label: string; count?: number }>;
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="flex items-baseline gap-4">
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(option.id)}
            className={cn(
              "text-base font-medium transition-colors",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined ? (
              <span className="ml-1 text-xs tabular-nums opacity-70">{option.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** 卡片右上角的 `+`（未安装 / 未连接）。 */
export function MarketplaceAddButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
      className={cn(
        "flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors",
        disabled
          ? "cursor-not-allowed opacity-50"
          : "hover:bg-muted-foreground/15 hover:text-foreground",
      )}
    >
      <Plus className="size-4" />
    </button>
  );
}

/** 横向可滚动的分类 chip 轨（图一 / 图三）。 */
export function MarketplaceChipRail({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ id: string; label: string; count?: number }>;
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex gap-1 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(option.id)}
            className={cn(
              "shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
              active
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined ? (
              <span className="ml-1 text-[11px] tabular-nums opacity-70">{option.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** 4 列自适应网格（宽屏 4 列，对齐参考图）。 */
export function MarketplaceCardGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4", className)}>
      {children}
    </div>
  );
}

/** 区块标题行：左侧标题（可含子标题），右侧动作（如「换一换」）。 */
export function MarketplaceSectionHeader({
  title,
  subtitles,
  action,
}: {
  title: string;
  subtitles?: string[];
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-baseline gap-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        {subtitles?.map((subtitle) => (
          <span key={subtitle} className="text-base font-medium text-muted-foreground">
            {subtitle}
          </span>
        ))}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
