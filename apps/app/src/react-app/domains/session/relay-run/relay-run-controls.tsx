/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, GitCompareArrows, PauseCircle, Plus, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useRelayRunStore } from "./relay-run-store";
import {
  RELAY_DEFAULT_REVIEW_ROUNDS,
  RELAY_MAX_STAGES,
  RELAY_REVIEW_ROUND_OPTIONS,
  RELAY_STAGE_ROLES,
  isStageAgentUnusable,
  relayStartBlockReason,
  type RelayAgentOption,
  type RelayRunMode,
  type RelayStageDraft,
  type RelayStageRole,
} from "./relay-run";

const TIMEOUT_OPTIONS_MS = [60_000, 120_000, 300_000, 600_000, 900_000];

/** 会话还没有草稿时的稳定空数组（不能每次 render 新建） */
const EMPTY_STAGES: RelayStageDraft[] = [];

const MODE_OPTIONS: ReadonlyArray<{ value: RelayRunMode; label: string }> = [
  { value: "solo", label: "relay_run.mode_solo" },
  { value: "relay", label: "relay_run.mode_relay" },
];

function timeoutLabel(ms: number): string {
  return `${Math.round(ms / 60_000)}m`;
}

/** 运行方式分段控件：单跑 / 接力执行 */
export function RelayModeToggle({
  mode,
  onModeChange,
  disabled,
}: {
  mode: RelayRunMode;
  onModeChange: (mode: RelayRunMode) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="flex h-7 items-center gap-0.5 rounded-full border border-border/70 bg-muted/40 p-0.5"
      role="group"
      aria-label={t("relay_run.mode_label")}
      data-relay-mode={mode}
    >
      {MODE_OPTIONS.map((option) => {
        const active = option.value === mode;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            title={t(`${option.label}_desc`)}
            onClick={() => onModeChange(option.value)}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50",
              active
                ? "bg-background text-foreground shadow-[0_1px_0_rgba(255,255,255,0.06)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.value === "relay" ? <GitCompareArrows className="size-3" /> : null}
            {t(option.label)}
          </button>
        );
      })}
    </div>
  );
}

function StageRow({
  stage,
  position,
  total,
  agents,
  onUpdate,
  onRemove,
  onMove,
}: {
  stage: RelayStageDraft;
  position: number;
  total: number;
  agents: RelayAgentOption[];
  onUpdate: (stageId: string, patch: Partial<Omit<RelayStageDraft, "id">>) => void;
  onRemove: (stageId: string) => void;
  onMove: (stageId: string, offset: number) => void;
}) {
  const known = agents.some((agent) => agent.agentId === stage.agentId);
  const unusable = isStageAgentUnusable(stage.agentId, agents);
  const noHeadless = agents.find((agent) => agent.agentId === stage.agentId)?.relayUnsupported === true;

  return (
    <div className="flex items-center gap-1.5" data-relay-stage={position}>
      <span className="w-4 shrink-0 text-center text-[11px] font-semibold text-gray-10">{position + 1}</span>
      <select
        className={cn(
          "h-7 min-w-0 flex-1 rounded-md border border-dls-border bg-transparent px-1.5 text-[11px] text-gray-12 outline-none",
          !stage.agentId && "text-gray-9",
        )}
        value={stage.agentId}
        aria-label={t("relay_run.stage_agent")}
        onChange={(event) => onUpdate(stage.id, { agentId: event.target.value })}
      >
        <option value="">{t("relay_run.pick_agent")}</option>
        {agents.map((agent) => (
          <option key={agent.agentId} value={agent.agentId}>
            {!agent.available
              ? `${agent.label} · ${t("relay_run.agent_missing")}`
              : agent.relayUnsupported
                ? `${agent.label} · ${t("relay_run.agent_no_headless")}`
                : agent.label}
          </option>
        ))}
        {stage.agentId && !known ? <option value={stage.agentId}>{stage.agentId}</option> : null}
      </select>
      <select
        className="h-7 shrink-0 rounded-md border border-dls-border bg-transparent px-1.5 text-[11px] text-gray-11 outline-none"
        value={stage.role}
        aria-label={t("relay_run.stage_role")}
        onChange={(event) => onUpdate(stage.id, { role: event.target.value as RelayStageRole })}
      >
        {RELAY_STAGE_ROLES.map((role) => (
          <option key={role} value={role}>
            {t(`relay_run.role_${role}`)}
          </option>
        ))}
      </select>
      <select
        className="h-7 shrink-0 rounded-md border border-dls-border bg-transparent px-1.5 text-[11px] text-gray-11 outline-none"
        value={String(stage.timeoutMs)}
        aria-label={t("relay_run.stage_timeout")}
        onChange={(event) => onUpdate(stage.id, { timeoutMs: Number(event.target.value) })}
      >
        {TIMEOUT_OPTIONS_MS.map((ms) => (
          <option key={ms} value={String(ms)}>
            {timeoutLabel(ms)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={cn(
          "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-dls-border px-1.5 text-[11px] transition-colors",
          stage.requireApproval
            ? "bg-amber-2 text-amber-11"
            : "text-gray-10 hover:bg-gray-3 hover:text-gray-12",
        )}
        aria-pressed={stage.requireApproval}
        title={t("relay_run.gate_stage_hint")}
        aria-label={t("relay_run.gate_stage")}
        data-relay-stage-gate={stage.requireApproval ? "on" : "off"}
        onClick={() => onUpdate(stage.id, { requireApproval: !stage.requireApproval })}
      >
        <PauseCircle size={12} />
        {t("relay_run.gate_stage")}
      </button>
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-gray-10 hover:bg-gray-3 disabled:opacity-40"
          aria-label={t("relay_run.move_up")}
          disabled={position === 0}
          onClick={() => onMove(stage.id, -1)}
        >
          <ArrowUp size={12} />
        </button>
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-gray-10 hover:bg-gray-3 disabled:opacity-40"
          aria-label={t("relay_run.move_down")}
          disabled={position === total - 1}
          onClick={() => onMove(stage.id, 1)}
        >
          <ArrowDown size={12} />
        </button>
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-gray-10 hover:bg-red-3 hover:text-red-11 disabled:opacity-40"
          aria-label={t("relay_run.remove_stage")}
          disabled={total <= 2}
          onClick={() => onRemove(stage.id)}
        >
          <X size={12} />
        </button>
      </div>
      {stage.agentId && unusable ? (
        <span className="shrink-0 text-[10px] text-amber-11">
          {t(noHeadless ? "relay_run.agent_no_headless" : "relay_run.agent_missing")}
        </span>
      ) : null}
    </div>
  );
}

/** 棒次编辑器：纯展示 + 回调，连接层负责喂 store 状态 */
export function RelayStageEditor({
  stages,
  agents,
  loading,
  error,
  blockReason,
  maxReviewRounds,
  onAdd,
  onRemove,
  onMove,
  onUpdate,
  onRetry,
  onReviewRoundsChange,
}: {
  stages: RelayStageDraft[];
  agents: RelayAgentOption[];
  loading: boolean;
  error: string | null;
  blockReason: string | null;
  maxReviewRounds: number;
  onAdd: () => void;
  onRemove: (stageId: string) => void;
  onMove: (stageId: string, offset: number) => void;
  onUpdate: (stageId: string, patch: Partial<Omit<RelayStageDraft, "id">>) => void;
  onRetry: () => void;
  onReviewRoundsChange: (rounds: number) => void;
}) {
  return (
    <div className="flex flex-col">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gray-10">
          {t("relay_run.title")}
        </span>
        <span className="text-[10px] text-gray-10">
          {stages.length}/{RELAY_MAX_STAGES}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        {stages.map((stage, index) => (
          <StageRow
            key={stage.id}
            stage={stage}
            position={index}
            total={stages.length}
            agents={agents}
            onUpdate={onUpdate}
            onRemove={onRemove}
            onMove={onMove}
          />
        ))}
      </div>
      <button
        type="button"
        className="mt-2 inline-flex h-7 items-center gap-1 self-start rounded-md border border-dls-border px-2 text-[11px] text-gray-11 transition-colors hover:bg-gray-3 hover:text-gray-12 disabled:opacity-40"
        onClick={onAdd}
        disabled={stages.length >= RELAY_MAX_STAGES}
      >
        <Plus size={12} />
        {t("relay_run.add_stage")}
      </button>
      <div className="mt-2 flex items-center gap-1.5">
        <span className="text-[11px] text-gray-10">{t("relay_run.review_rounds_label")}</span>
        <select
          className="h-7 shrink-0 rounded-md border border-dls-border bg-transparent px-1.5 text-[11px] text-gray-11 outline-none"
          value={String(maxReviewRounds)}
          aria-label={t("relay_run.review_rounds_label")}
          data-relay-review-rounds
          onChange={(event) => onReviewRoundsChange(Number(event.target.value))}
        >
          {RELAY_REVIEW_ROUND_OPTIONS.map((rounds) => (
            <option key={rounds} value={String(rounds)}>
              {rounds === 1 ? t("relay_run.review_rounds_off") : `${rounds} ${t("relay_run.review_rounds_unit")}`}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-1 text-[11px] text-gray-10">{t("relay_run.review_rounds_hint")}</p>
      {loading ? <p className="mt-2 text-[11px] text-gray-10">{t("relay_run.agents_loading")}</p> : null}
      {error ? (
        <p className="mt-2 text-[11px] text-red-11">
          {error}{" "}
          <button type="button" className="underline" onClick={onRetry}>
            {t("relay_run.retry")}
          </button>
        </p>
      ) : null}
      {blockReason ? (
        <p className="mt-2 text-[11px] text-amber-11" data-relay-block-reason={blockReason}>
          {t(blockReason)}
        </p>
      ) : (
        <p className="mt-2 text-[11px] text-gray-10">{t("relay_run.hint")}</p>
      )}
    </div>
  );
}

/**
 * composer 里的运行方式选择器：单跑 / 接力执行 + 棒次编辑弹层。
 *
 * 只列这两种运行方式是刻意的：fan-out 属于团队模式（/teams），不是接力的一种。
 * 回炉与人工确认不做新的运行方式，它们是接力内部的策略——在棒次编辑器里配置。
 */
export function ComposerRelayMode({
  sessionId,
  draftText,
  disabled,
}: {
  sessionId: string;
  draftText: string;
  disabled?: boolean;
}) {
  // selector 必须返回稳定引用：`?? []` 这种每次新建数组的写法会让
  // useSyncExternalStore 认定快照未缓存，整棵树在渲染期抛错。
  const draft = useRelayRunStore((state) => state.drafts[sessionId]);
  const agents = useRelayRunStore((state) => state.agents);
  const agentsLoading = useRelayRunStore((state) => state.agentsLoading);
  const agentsError = useRelayRunStore((state) => state.agentsError);
  const mode = draft?.mode ?? "solo";
  const stages = draft?.stages ?? EMPTY_STAGES;
  const maxReviewRounds = draft?.maxReviewRounds ?? RELAY_DEFAULT_REVIEW_ROUNDS;
  const [open, setOpen] = useState(false);
  const blockReason = relayStartBlockReason({ text: draftText, stages, agents });

  useEffect(() => {
    if (mode === "relay") void useRelayRunStore.getState().loadAgents();
  }, [mode]);

  return (
    <div className="flex h-7 items-center gap-1">
      <RelayModeToggle
        mode={mode}
        disabled={disabled}
        onModeChange={(next) => useRelayRunStore.getState().setMode(sessionId, next)}
      />
      {mode === "relay" ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                className={cn(
                  "inline-flex h-7 max-h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors",
                  blockReason && !open
                    ? "text-amber-11 hover:bg-amber-2"
                    : "text-gray-11 hover:bg-gray-3 hover:text-gray-12",
                )}
                aria-label={t("relay_run.edit_stages")}
                title={t("relay_run.edit_stages")}
                disabled={disabled}
                data-relay-stage-trigger
              >
                <span className="truncate">
                  {t("relay_run.stages")} {stages.length}
                </span>
              </button>
            }
          />
          <PopoverContent align="start" className="w-[33rem] max-w-[92vw] p-3">
            <RelayStageEditor
              stages={stages}
              agents={agents}
              loading={agentsLoading}
              error={agentsError}
              blockReason={blockReason}
              maxReviewRounds={maxReviewRounds}
              onAdd={() => useRelayRunStore.getState().addStage(sessionId)}
              onRemove={(stageId) => useRelayRunStore.getState().removeStage(sessionId, stageId)}
              onMove={(stageId, offset) => useRelayRunStore.getState().moveStage(sessionId, stageId, offset)}
              onUpdate={(stageId, patch) => useRelayRunStore.getState().updateStage(sessionId, stageId, patch)}
              onRetry={() => void useRelayRunStore.getState().loadAgents(true)}
              onReviewRoundsChange={(rounds) => useRelayRunStore.getState().setReviewRounds(sessionId, rounds)}
            />
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}
