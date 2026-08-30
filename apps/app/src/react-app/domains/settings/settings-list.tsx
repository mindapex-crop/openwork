/** @jsxImportSource react */
import type * as React from "react";
import { cn } from "@/lib/utils";
import { SettingsInset } from "./settings-section";
import { ArrowRight as ArrowRightIcon, SearchIcon } from "lucide-react"

import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"

export interface SettingsListProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsList({ children, className }: SettingsListProps) {
  return <div className={cn("flex flex-col gap-y-2", className)}>{children}</div>;
}

interface SettingsListEmptyStateProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsListEmptyState({ children, className }: SettingsListEmptyStateProps) {
  return (
    <SettingsInset className={cn("border-dashed py-6 text-center text-sm text-muted-foreground", className)}>
      {children}
    </SettingsInset>
  );
}


export interface SettingsListTitleProps {
  children: React.ReactNode;
}

export function SettingsListTitle({ children }: SettingsListTitleProps) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

export interface SettingsListItemTitleProps {
  children: React.ReactNode;
}

export function SettingsListItemTitle({ children }: SettingsListItemTitleProps) {
  return <span className="truncate font-medium text-dls-text">{children}</span>;
}

export interface SettingsListItemProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsListItem({ children, className }: SettingsListItemProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-muted/10 hover:border-border border border-transparent",
        className,
      )}
    >
      {children}
    </div>
  );
}

interface SettingsListItemContentProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsListItemContent({ children, className }: SettingsListItemContentProps) {
  return <div className={cn("flex min-w-0 flex-col gap-y-1 pr-4", className)}>{children}</div>;
}

interface SettingsListItemActionsProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsListItemActions({ children, className }: SettingsListItemActionsProps) {
  return <div className={cn("flex shrink-0 items-center gap-2", className)}>{children}</div>;
}

interface SettingsListItemDescriptionProps {
  children: React.ReactNode;
  className?: string;
}

export function SettingsListItemDescription({ children, className }: SettingsListItemDescriptionProps) {
  return <div className={cn("mt-0.5 text-muted-foreground text-xs truncate", className)}>{children}</div>;
}

export function SettingsListSearchInput({
  placeholder = "Search...",
  ...props
}: React.ComponentProps<"input">) {
  return (
    <InputGroup>
      <InputGroupInput placeholder={placeholder} {...props} />
      <InputGroupAddon align="inline-start">
        <SearchIcon className="text-muted-foreground" />
      </InputGroupAddon>
    </InputGroup>
  )
}

export interface SettingsFactRowProps {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  action?: React.ReactNode;
  className?: string;
}

/** Label/value fact row for settings detail surfaces. */
export function SettingsFactRow({ label, value, mono = false, action, className }: SettingsFactRowProps) {
  return (
    <div className={cn("flex items-start justify-between gap-3", className)}>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-dls-secondary">{label}</div>
        <div className={cn("mt-0.5 break-words text-sm text-dls-text", mono && "font-mono text-xs")}>
          {value}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export interface SettingsActionRowProps {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  value?: string;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  control?: React.ReactNode;
}

const ACTION_ROW_CLASS =
  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-dls-text transition-colors hover:bg-dls-surface/50 disabled:cursor-not-allowed disabled:opacity-60";

/** Icon + title row with the current value on the right, or an inline control. */
export function SettingsActionRow(props: SettingsActionRowProps) {
  const Icon = props.icon;
  const body = (
    <>
      <Icon size={15} className={props.danger ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"} />
      <span className={props.danger ? "text-destructive" : undefined}>{props.title}</span>
      {props.control ? (
        <span className="ml-auto shrink-0">{props.control}</span>
      ) : (
        <>
          {props.value ? (
            <span className="ml-auto min-w-0 truncate pl-3 text-right text-[12px] font-normal text-muted-foreground">
              {props.value}
            </span>
          ) : null}
          {props.onClick ? <ArrowRightIcon size={14} className="shrink-0 text-muted-foreground" /> : null}
        </>
      )}
    </>
  );

  if (props.onClick) {
    return (
      <button type="button" className={ACTION_ROW_CLASS} onClick={props.onClick} disabled={props.disabled}>
        {body}
      </button>
    );
  }

  return <div className={ACTION_ROW_CLASS}>{body}</div>;
}
