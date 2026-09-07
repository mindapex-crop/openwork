/** @jsxImportSource react */
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SkillEntry } from "./skill-catalog";

export type AddSkillDialogLabels = {
  title: string;
  subtitle: string;
  name: string;
  namePlaceholder: string;
  nameRequired: string;
  description: string;
  descriptionPlaceholder: string;
  descriptionRequired: string;
  cancel: string;
  add: string;
};

export type AddSkillDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  labels: AddSkillDialogLabels;
  onAdd: (entry: SkillEntry) => Promise<void> | void;
};

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** 添加自定义技能：把名称 / 描述打包成一条可安装的技能条目。 */
export function AddSkillDialog(props: AddSkillDialogProps) {
  const { labels, open, onOpenChange, onAdd } = props;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const slug = useMemo(() => slugify(name), [name]);

  const reset = () => {
    setName("");
    setDescription("");
    setError(null);
  };

  const handleAdd = async () => {
    if (!slug) {
      setError(labels.nameRequired);
      return;
    }
    if (!description.trim()) {
      setError(labels.descriptionRequired);
      return;
    }
    setError(null);
    await onAdd({
      id: `custom-${slug}`,
      name: slug,
      description: description.trim(),
      category: "办公",
      tags: ["自定义"],
    });
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogTitle>{labels.title}</DialogTitle>
        <DialogDescription>{labels.subtitle}</DialogDescription>
        <div className="flex flex-col gap-3 py-2">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{labels.name}</span>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={labels.namePlaceholder}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{labels.description}</span>
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={labels.descriptionPlaceholder}
              rows={3}
            />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {labels.cancel}
          </Button>
          <Button onClick={() => void handleAdd()} disabled={!slug || !description.trim()}>
            {labels.add}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
