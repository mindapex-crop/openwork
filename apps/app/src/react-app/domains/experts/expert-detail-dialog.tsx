/** @jsxImportSource react */
import { Check, ClipboardList, Lightbulb } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { currentLocale } from "../../../i18n";
import { MarbleAvatar } from "@/react-app/design-system/marble-avatar";
import { SKILL_CATALOG } from "../skills/skill-catalog";
import { expertStartSuggestions } from "./expert-taxonomy";
import type { Expert } from "./types";

const DETAIL_DICT = {
  zh: {
    summon: "召唤专家",
    doForYou: "专家帮你做",
    methodology: "工作方法",
  },
  en: {
    summon: "Summon Expert",
    doForYou: "What the expert can do",
    methodology: "Working method",
  },
} as const;

function skillLabel(idOrName: string): string {
  const skill = SKILL_CATALOG.find((entry) => entry.id === idOrName || entry.name === idOrName);
  return skill ? skill.name : idOrName;
}

function methodologyBullets(methodology: string): string[] {
  return methodology
    .split(/\r?\n|；|;/)
    .map((line) => line.replace(/^[\s\-•\d.]+/, "").trim())
    .filter(Boolean);
}

export type ExpertDetailDialogProps = {
  expert: Expert | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceRoot?: string;
  /** Launches a real OpenCode session framed with this expert (expertId 用于会话绑定与框定). */
  onStartTask?: (prompt: string, expertId?: string) => void;
};

/** WorkBuddy 专家详情：头像标题 + 黑色召唤按钮 + 描述 + 标签 + 专家帮你做 + 工作方法。 */
export function ExpertDetailDialog(props: ExpertDetailDialogProps) {
  const dict = currentLocale() === "zh" ? DETAIL_DICT.zh : DETAIL_DICT.en;
  const { expert } = props;
  const suggestions = expert ? expertStartSuggestions(expert) : [];

  if (!expert) return null;

  const styleBullets = methodologyBullets(expert.methodology);

  const runTask = (prompt: string) => {
    const task = prompt.trim() || expertStartSuggestions(expert)[0];
    props.onOpenChange(false);
    props.onStartTask?.(task, expert.id);
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 lg:max-w-2xl">
        <div className="flex flex-col gap-5 p-6">
          {/* Header：头像 + 名称 | 作者 */}
          <div className="flex items-center gap-4">
            {expert.avatar ? (
              <img
                src={expert.avatar}
                alt=""
                className="size-14 shrink-0 rounded-2xl object-cover"
              />
            ) : (
              <MarbleAvatar seed={expert.name || expert.id} className="size-14 shrink-0" />
            )}
            <DialogTitle className="min-w-0 flex-1 truncate text-lg font-semibold">
              {expert.name}
              {expert.author ? <span className="text-muted-foreground"> | {expert.author}</span> : null}
            </DialogTitle>
          </div>

          {/* 黑色召唤按钮（WorkBuddy 详情主 CTA） */}
          <Button
            size="lg"
            className="h-11 w-full gap-2 rounded-xl bg-foreground text-base font-medium text-background hover:bg-foreground/90"
            disabled={!props.onStartTask}
            onClick={() => runTask("")}
          >
            <Check className="size-4" />
            {dict.summon}
          </Button>

          {/* 描述 */}
          <p className="text-sm leading-relaxed text-muted-foreground">
            {expert.description || expert.systemPrompt || "—"}
          </p>

          {/* 服务标签 */}
          {expert.skills.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {expert.skills.slice(0, 6).map((skill) => (
                <span
                  key={skill}
                  className="rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground"
                >
                  {skillLabel(skill)}
                </span>
              ))}
            </div>
          ) : null}

          {/* 专家帮你做 */}
          {suggestions.length > 0 ? (
            <div>
              <h4 className="mb-2.5 flex items-center gap-1.5 text-sm font-medium">
                <Lightbulb className="size-4 text-amber-500" />
                {dict.doForYou}
              </h4>
              <div className="flex flex-col gap-2">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => runTask(suggestion)}
                    className="rounded-xl bg-muted/70 px-4 py-3 text-left text-sm leading-relaxed text-foreground/80 transition-colors hover:bg-muted"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* 工作方法（真实数据；对应 WorkBuddy 的使用案例区位） */}
          {styleBullets.length > 0 ? (
            <div>
              <h4 className="mb-2.5 flex items-center gap-1.5 text-sm font-medium">
                <ClipboardList className="size-4 text-muted-foreground" />
                {dict.methodology}
              </h4>
              <ul className="space-y-1.5 text-sm text-muted-foreground">
                {styleBullets.map((line, index) => (
                  <li key={index} className="flex gap-2 leading-relaxed">
                    <span>•</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
