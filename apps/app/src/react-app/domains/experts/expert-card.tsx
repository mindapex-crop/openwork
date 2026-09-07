/** @jsxImportSource react */
import { Edit3, Trash2, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MarbleAvatar } from "@/react-app/design-system/marble-avatar";
import { cn } from "@/lib/utils";
import { SKILL_CATALOG } from "../skills/skill-catalog";

import type { Expert } from "./types";

export type ExpertCardProps = {
  expert: Expert;
  onOpen?: (expert: Expert) => void;
  onEdit?: (expert: Expert) => void;
  onDelete?: (expert: Expert) => void;
};

function skillLabel(idOrName: string): string {
  const skill = SKILL_CATALOG.find((entry) => entry.id === idOrName || entry.name === idOrName);
  return skill ? skill.name : idOrName;
}

/** WorkBuddy 专家卡片：头像 + 名称 + 作者、两行描述、技能标签。 */
export function ExpertCard(props: ExpertCardProps) {
  const { expert } = props;
  const openExpert = () => props.onOpen?.(expert);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={openExpert}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openExpert();
        }
      }}
      className="group relative flex h-full cursor-pointer flex-col rounded-2xl border border-border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      {(props.onEdit || props.onDelete) ? (
        <div className="absolute right-2 top-2 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          {props.onEdit ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 bg-background/80"
              onClick={(event) => {
                event.stopPropagation();
                props.onEdit?.(expert);
              }}
              aria-label={`Edit ${expert.name}`}
            >
              <Edit3 className="size-3.5" />
            </Button>
          ) : null}
          {props.onDelete ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 bg-background/80 hover:text-destructive"
              onClick={(event) => {
                event.stopPropagation();
                props.onDelete?.(expert);
              }}
              aria-label={`Delete ${expert.name}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        {expert.avatar ? (
          <img
            src={expert.avatar}
            alt=""
            loading="lazy"
            className="size-11 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <MarbleAvatar seed={expert.name || expert.id} className="size-11 shrink-0" square />
        )}
        <div className="min-w-0">
          <h3 className="line-clamp-1 text-sm font-semibold text-foreground">{expert.name}</h3>
          {expert.author ? (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <User className="size-3 shrink-0" />
              <span className="line-clamp-1">{expert.author}</span>
            </p>
          ) : null}
        </div>
      </div>

      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
        {expert.description || "—"}
      </p>

      {expert.skills.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5 pt-1">
          {expert.skills.slice(0, 3).map((skill) => (
            <span
              key={skill}
              className={cn(
                "rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground",
              )}
            >
              {skillLabel(skill)}
            </span>
          ))}
          {expert.skills.length > 3 ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
              +{expert.skills.length - 3}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
