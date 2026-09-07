/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDashed,
  LoaderCircle,
  MessagesSquare,
  OctagonX,
  Square,
} from "lucide-react";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRelayRunStore } from "./relay-run-store";
import { fetchRelayStageThread, startRelayFollowup, type RelayStageThread } from "./relay-run-api";
import {
  formatRelayDuration,
  isRelayRunParked,
  relayChangesSummary,
  relayStageDurationMs,
  relayStagePosition,
  type RelayRun,
  type RelayRunGate,
  type RelayStageRecord,
  type RelayStageStatus,
} from "./relay-run";

const STAGE_STATUS_LABEL: Record<RelayStageStatus, string> = {
  pending: "relay_run.stage_pending",
  running: "relay_run.stage_running",
  completed: "relay_run.stage_completed",
  failed: "relay_run.stage_failed",
  cancelled: "relay_run.stage_cancelled",
};

const RUN_STATUS_LABEL: Record<RelayRun["status"], string> = {
  running: "relay_run.status_running",
  awaiting_review: "relay_run.status_awaiting",
  completed: "relay_run.status_completed",
  failed: "relay_run.status_failed",
  cancelled: "relay_run.status_cancelled",
};

const GATE_LABEL: Record<RelayRunGate["kind"], string> = {
  review_loop: "relay_run.gate_review_loop",
  stage_approval: "relay_run.gate_stage_approval",
};

function StageStatusIcon({ status }: { status: RelayStageStatus }) {
  if (status === "running") return <LoaderCircle size={13} className="shrink-0 animate-spin text-blue-11" />;
  if (status === "completed") return <Circle size={13} className="shrink-0 text-green-11" />;
  if (status === "failed") return <OctagonX size={13} className="shrink-0 text-red-11" />;
  if (status === "cancelled") return <Square size={13} className="shrink-0 text-gray-9" />;
  return <CircleDashed size={13} className="shrink-0 text-gray-9" />;
}

function StageRow({
  stage,
  run,
  now,
  initialExpanded,
}: {
  stage: RelayStageRecord;
  run: RelayRun;
  now: number;
  initialExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(initialExpanded === true);
  const [threadOpen, setThreadOpen] = useState(false);
  const duration = relayStageDurationMs(stage, now);
  const changes = relayChangesSummary(stage.changes);
  const output = stage.outputTail.trim();
  const handoff = stage.handoff.trim();
  const ran = stage.status === "completed" || stage.status === "failed";

  return (
    <li
      className="flex flex-col gap-1"
      data-relay-stage-status={stage.status}
      data-relay-stage-round={stage.round ?? 1}
    >
      <div className="flex items-center gap-1.5 text-[11px]">
        <StageStatusIcon status={stage.status} />
        <span className="shrink-0 text-gray-10">{relayStagePosition(stage)}</span>
        <span className="min-w-0 truncate font-medium text-gray-12">{stage.agentId}</span>
        {stage.role ? (
          <span className="shrink-0 rounded bg-gray-3 px-1 text-[10px] text-gray-11">
            {t(`relay_run.role_${stage.role}`)}
          </span>
        ) : null}
        {(stage.round ?? 1) > 1 ? (
          <span className="shrink-0 rounded bg-amber-2 px-1 text-[10px] text-amber-11" data-relay-stage-retry>
            {t("relay_run.retry_round", { round: stage.round ?? 1 })}
          </span>
        ) : null}
        {stage.verdict ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-[10px]",
              stage.verdict === "pass" ? "bg-green-2 text-green-11" : "bg-red-2 text-red-11",
            )}
            data-relay-stage-verdict={stage.verdict}
          >
            {stage.verdict === "pass" ? <BadgeCheck size={10} /> : <OctagonX size={10} />}
            {t(stage.verdict === "pass" ? "relay_run.verdict_pass" : "relay_run.verdict_fail")}
          </span>
        ) : null}
        {stage.resumed === true ? (
          <span
            className="shrink-0 rounded bg-blue-2 px-1 text-[10px] text-blue-11"
            data-relay-stage-resumed
            title={stage.nativeSessionId}
          >
            {t("relay_run.session_resumed")}
          </span>
        ) : stage.nativeSessionId ? (
          <span className="shrink-0 rounded bg-gray-3 px-1 text-[10px] text-gray-11" title={stage.nativeSessionId}>
            {t("relay_run.session_fresh")}
          </span>
        ) : null}
        <span className="shrink-0 text-gray-10">{t(STAGE_STATUS_LABEL[stage.status])}</span>
        <span className="ml-auto shrink-0 tabular-nums text-gray-10">{formatRelayDuration(duration)}</span>
      </div>
      {changes ? (
        <p className="pl-[22px] text-[11px] text-gray-11" data-relay-stage-changes>
          {changes}
        </p>
      ) : null}
      {stage.error ? (
        <p className="pl-[22px] text-[11px] text-red-11" data-relay-stage-error>
          {stage.error}
        </p>
      ) : null}
      {output || handoff ? (
        <button
          type="button"
          className="flex items-center gap-1 pl-[22px] text-left text-[11px] text-gray-10 transition-colors hover:text-gray-12"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {expanded ? t("relay_run.hide_output") : t("relay_run.show_output")}
        </button>
      ) : null}
      {ran ? (
        <button
          type="button"
          className="flex w-fit items-center gap-1 pl-[22px] text-[11px] text-gray-10 transition-colors hover:text-gray-12"
          data-relay-view-thread
          onClick={() => setThreadOpen(true)}
        >
          <MessagesSquare size={12} />
          {t("relay_run.view_thread")}
        </button>
      ) : null}
      <RelayStageThreadDialog open={threadOpen} onOpenChange={setThreadOpen} run={run} agentId={stage.agentId} />
      {expanded ? (
        <div className="ml-[22px] flex flex-col gap-2 rounded-md border border-dls-border bg-gray-2 p-2">
          {handoff ? (
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-10">
                {t("relay_run.handoff")}
              </p>
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[11px] text-gray-11">
                {handoff}
              </pre>
            </div>
          ) : null}
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-10">
              {t("relay_run.output")}
            </p>
            <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-[11px] text-gray-12" data-relay-stage-output>
              {output || t("relay_run.no_output")}
            </pre>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/**
 * 某一棒 agent 的会话线程抽屉：读侧 = 该会话里这个 agent 的完整跨-agent 线程
 * （trajectories ?agent= 过滤）；写侧 = 「继续交给它」追问（服务端自动 resume 原生会话）。
 */
function RelayStageThreadDialog({
  open,
  onOpenChange,
  run,
  agentId,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  run: RelayRun;
  agentId: string;
}) {
  const [thread, setThread] = useState<RelayStageThread | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState<string | null>(null);
  const [waitingAnswer, setWaitingAnswer] = useState(false);
  const assistantBaseline = useRef(0);
  const pollDeadline = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchRelayStageThread({ workspaceId: run.workspaceId, sessionId: run.sessionId, agentId });
      setThread(next);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [run.workspaceId, run.sessionId, agentId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // 追问提交后 3s 轮询线程，直到出现比基线更多的 assistant 回答（或 5 分钟止损）
  useEffect(() => {
    if (!open || !waitingAnswer) return;
    const timer = setInterval(() => {
      if (Date.now() > pollDeadline.current) {
        setWaitingAnswer(false);
        return;
      }
      void fetchRelayStageThread({ workspaceId: run.workspaceId, sessionId: run.sessionId, agentId })
        .then((next) => {
          setThread(next);
          const assistants = next.messages.filter((message) => message.info.role === "assistant").length;
          if (assistants > assistantBaseline.current) setWaitingAnswer(false);
        })
        .catch(() => {
          // 单次轮询失败静默：下一轮再试，终态由 baseline 比较决定
        });
    }, 3_000);
    return () => clearInterval(timer);
  }, [open, waitingAnswer, run.workspaceId, run.sessionId, agentId]);

  const messages = thread?.messages ?? [];
  const native = thread?.nativeSessions?.[agentId];
  const runBusy = run.status === "running";

  const submitFollowup = async () => {
    const prompt = draft.trim();
    if (!prompt || sending) return;
    setSending(true);
    setSendNote(null);
    try {
      assistantBaseline.current = messages.filter((message) => message.info.role === "assistant").length;
      pollDeadline.current = Date.now() + 5 * 60_000;
      await startRelayFollowup(run.id, { agentId, prompt });
      setDraft("");
      setSendNote(t("relay_run.followup_sent"));
      setWaitingAnswer(true);
    } catch (err) {
      setSendNote(`${t("relay_run.followup_failed")}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2">
          <MessagesSquare size={15} />
          {t("relay_run.thread_title")} · {agentId}
        </DialogTitle>
        <DialogDescription>
          {native
            ? `${t("relay_run.native_session")} ${native.nativeSessionId.slice(0, 18)}… · ${
                native.resumable ? t("relay_run.resumable") : t("relay_run.not_resumable")
              }`
            : t("relay_run.native_session_none")}
        </DialogDescription>

        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto py-1" data-relay-thread>
          {loading && !thread ? (
            <p className="flex items-center gap-1.5 py-4 text-[11px] text-gray-10">
              <LoaderCircle size={12} className="animate-spin" />
              {t("relay_run.thread_loading")}
            </p>
          ) : null}
          {loadError ? <p className="py-2 text-[11px] text-red-11">{loadError}</p> : null}
          {!loading && !loadError && messages.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-gray-10">{t("relay_run.thread_empty")}</p>
          ) : null}
          {messages.map((message) => {
            const text = (message.parts ?? [])
              .filter((part) => part.type === "text" && typeof part.text === "string")
              .map((part) => part.text ?? "")
              .join("");
            return (
              <div key={message.info.id} className="rounded-md border border-dls-border bg-gray-2 p-2">
                <p className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-10">
                  {message.info.role === "user" ? t("relay_run.thread_role_user") : t("relay_run.thread_role_assistant")}
                  {message.info.resumed === true ? (
                    <span className="rounded bg-blue-2 px-1 font-medium normal-case tracking-normal text-blue-11">
                      {t("relay_run.session_resumed")}
                    </span>
                  ) : null}
                </p>
                <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words text-[11px] text-gray-12">
                  {text || "—"}
                </pre>
              </div>
            );
          })}
          {waitingAnswer ? (
            <p className="flex items-center gap-1.5 py-1 text-[11px] text-gray-10" data-relay-thread-waiting>
              <LoaderCircle size={12} className="animate-spin" />
              {t("relay_run.followup_waiting")}
            </p>
          ) : null}
        </div>

        {sendNote ? <p className="text-[11px] text-gray-11" data-relay-followup-note>{sendNote}</p> : null}
        <div className="flex items-center gap-2">
          <input
            className="h-9 min-w-0 flex-1 rounded-md border border-dls-border bg-gray-1 px-2.5 text-[12px] text-gray-12 outline-none placeholder:text-gray-9 focus:border-gray-7"
            placeholder={runBusy ? t("relay_run.followup_busy") : t("relay_run.followup_placeholder")}
            value={draft}
            disabled={runBusy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !runBusy && draft.trim()) {
                event.preventDefault();
                void submitFollowup();
              }
            }}
          />
          <button
            type="button"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gray-12 text-gray-1 transition-opacity disabled:opacity-40"
            disabled={runBusy || sending || !draft.trim()}
            onClick={() => void submitFollowup()}
            aria-label={t("relay_run.followup_send")}
            data-relay-followup-send
          >
            <ArrowUp size={15} />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 接力时间线面板：一次 relay run 的棒次进度。
 *
 * 只做「进度 + 改动摘要 + 可回看交接包/输出」；每棒的完整对话本来就写进同一个会话，
 * transcript 里按 agent 分气泡渲染，这里不重复实现一套消息渲染。
 */
export function RelayRunPanel({
  run,
  onCancel,
  onResolveGate,
  gateError,
  now,
  className,
  expandStages,
}: {
  run: RelayRun;
  onCancel: () => void;
  onResolveGate: (action: "approve" | "revise", feedback?: string) => void;
  gateError: string | null;
  now: number;
  className?: string;
  /** 调试/测试用：初始就展开棒次的交接包与输出 */
  expandStages?: boolean;
}) {
  const parked = isRelayRunParked(run.status) && run.gate;
  return (
    <section
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-dls-border bg-gray-1/90 px-3 py-2.5",
        className,
      )}
      aria-label={t("relay_run.title")}
      data-relay-run-status={run.status}
    >
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gray-10">
          {t("relay_run.title")}
        </span>
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-[10px] font-medium",
            run.status === "running" && "bg-blue-2 text-blue-11",
            run.status === "awaiting_review" && "bg-amber-2 text-amber-11",
            run.status === "completed" && "bg-green-2 text-green-11",
            run.status === "failed" && "bg-red-2 text-red-11",
            run.status === "cancelled" && "bg-gray-3 text-gray-11",
          )}
        >
          {t(RUN_STATUS_LABEL[run.status])}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] text-gray-11" title={run.taskPrompt}>
          {run.taskPrompt}
        </span>
        {run.status === "running" ? (
          <button
            type="button"
            className="shrink-0 rounded border border-dls-border px-2 py-0.5 text-[11px] text-gray-11 transition-colors hover:bg-red-3 hover:text-red-11"
            onClick={onCancel}
          >
            {t("relay_run.cancel")}
          </button>
        ) : null}
      </div>
      <ol className="flex flex-col gap-1.5">
        {run.stages.map((stage) => (
          <StageRow
            key={`${run.id}-${stage.slot ?? stage.index}-${stage.round ?? 1}`}
            stage={stage}
            run={run}
            now={now}
            initialExpanded={expandStages}
          />
        ))}
      </ol>
      {parked ? (
        <RelayGatePanel
          gate={parked}
          error={gateError}
          onApprove={() => onResolveGate("approve")}
          onRevise={(feedback) => onResolveGate("revise", feedback)}
          onCancel={onCancel}
        />
      ) : null}
    </section>
  );
}

/**
 * 人工闸面板：接力停在这里等人。
 *
 * 理由与问题清单都来自服务端（run.gate），这里不二次推导"通没通过"——
 * 判定只有一处真相，前端复述会和服务端漂移。
 */
function RelayGatePanel({
  gate,
  error,
  onApprove,
  onRevise,
  onCancel,
}: {
  gate: RelayRunGate;
  error: string | null;
  onApprove: () => void;
  onRevise: (feedback: string) => void;
  onCancel: () => void;
}) {
  const [feedback, setFeedback] = useState("");
  const issues = gate.issues ?? [];
  return (
    <div
      className="flex flex-col gap-2 rounded-md border border-amber-6/60 bg-amber-1/40 p-2"
      data-relay-gate={gate.kind}
    >
      <div className="flex items-center gap-1.5">
        <span className="rounded bg-amber-2 px-1.5 py-0.5 text-[10px] font-medium text-amber-11">
          {t(GATE_LABEL[gate.kind])}
        </span>
        <span className="text-[10px] text-gray-10">
          {t("relay_run.gate_round", { round: gate.round })}
        </span>
      </div>
      <p className="text-[11px] text-gray-12" data-relay-gate-reason>
        {gate.reason}
      </p>
      {issues.length > 0 ? (
        <ul className="flex flex-col gap-0.5" data-relay-gate-issues>
          {issues.map((issue) => (
            <li key={issue} className="text-[11px] text-gray-11">
              {issue}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <textarea
          className="min-h-14 w-full resize-y rounded-md border border-dls-border bg-gray-1 px-2 py-1.5 text-[11px] text-gray-12 outline-none placeholder:text-gray-9 focus:border-gray-7"
          placeholder={t("relay_run.gate_feedback_placeholder")}
          aria-label={t("relay_run.gate_feedback")}
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
          data-relay-gate-feedback
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-gray-12 px-2 text-[11px] font-medium text-gray-1 transition-opacity disabled:opacity-40"
            onClick={onApprove}
            data-relay-gate-approve
          >
            <Check size={12} />
            {t("relay_run.gate_approve")}
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-dls-border px-2 text-[11px] text-gray-11 transition-colors hover:bg-gray-3 hover:text-gray-12 disabled:opacity-40"
            disabled={!feedback.trim()}
            onClick={() => onRevise(feedback.trim())}
            data-relay-gate-revise
          >
            <ArrowUp size={12} className="rotate-45" />
            {t("relay_run.gate_revise")}
          </button>
          <button
            type="button"
            className="ml-auto inline-flex h-7 items-center rounded-md px-2 text-[11px] text-gray-10 transition-colors hover:bg-red-3 hover:text-red-11"
            onClick={onCancel}
            data-relay-gate-cancel
          >
            {t("relay_run.gate_cancel")}
          </button>
        </div>
      </div>
      {error ? <p className="text-[11px] text-red-11" data-relay-gate-error>{error}</p> : null}
    </div>
  );
}

/** 连接层：本会话没有 relay run 时整块不渲染。 */
export function RelayRunTimeline({
  sessionId,
  workspaceId,
  className,
}: {
  sessionId: string;
  workspaceId: string;
  className?: string;
}) {
  const runId = useRelayRunStore((state) => state.activeRunId[sessionId] ?? null);
  const run = useRelayRunStore((state) => (runId ? state.runs[runId] ?? null : null));
  const gateError = useRelayRunStore((state) => (runId ? state.gateErrors[runId] ?? null : null));
  const watch = useRelayRunStore((state) => state.watch);
  const cancel = useRelayRunStore((state) => state.cancel);
  const resolveGate = useRelayRunStore((state) => state.resolveGate);
  const restore = useRelayRunStore((state) => state.restore);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void restore(sessionId, workspaceId);
  }, [sessionId, workspaceId, restore]);

  useEffect(() => {
    if (runId) watch(runId);
  }, [runId, watch]);

  useEffect(() => {
    if (run?.status !== "running") return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [run?.status]);

  if (!run) return null;
  return (
    <RelayRunPanel
      run={run}
      now={now}
      className={className}
      gateError={gateError}
      onCancel={() => void cancel(sessionId, run.id)}
      onResolveGate={(action, feedback) => void resolveGate(run.id, action, feedback)}
    />
  );
}
