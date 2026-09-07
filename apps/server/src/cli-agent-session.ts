/**
 * CLI Agent Session Bridge
 *
 * 解决：UI 在 agent 选择器中选中 CLI agent（kimi / claude-code / codex / goose ...）
 * 后，prompt 会被原样转发给 opencode sidecar → opencode 不认识该 agent →
 * UnknownError（SessionPrompt.createUserMessage 抛错）。
 *
 * 方案：在 server 层拦截 prompt_async。当 body.agent 命中 CLI preset（RuntimeRegistry
 * 检测可用）时：
 *   - 不走 opencode 代理，而是通过 agent-sidecar 真实启动 CLI 进程执行 prompt
 *     （ACP / PTY / headless 由 createAdapterForAgent + runAgentPrompt 统一路由）；
 *   - 执行结果（user + assistant 消息）写入本模块的内存 store；
 *   - 后续 session 读取（GET session / messages / snapshot）也从 store 返回，
 *     使 UI 的 transcript 正常渲染。注意：CLI 会话不产生 opencode SSE 事件，
 *     前端必须对 busy 的 CLI 会话启用 snapshot 轮询（refetchInterval）才能看到流式输出。
 *
 * 消息/会话格式对齐 opencode read model（session-read-model.ts）：
 *   - SessionInfoReadModel: { id, title, time, ... }
 *   - SessionMessageReadModel: { info: { id, sessionID, role, parentID, time }, parts: [...] }
 *   - SessionSnapshotReadModel: { session, messages, todos, status }
 */

import { randomUUID } from "node:crypto";
import { runAgentPrompt } from "./agent-team/agent-runner.js";
import { createAdapterForAgent, type CreateAdapterForAgentOptions } from "./agent-sidecar/index.js";
import { AGENT_PRESETS, selectPresetForAgent, DEFAULT_PROTOCOL_PREFERENCE } from "./agent-sidecar/presets.js";
import { GenericCliSidecarAdapter } from "./agent-sidecar/cli-adapter/generic-cli.js";
import { restoreRealHomeEnv } from "./agent-sidecar/home-env.js";
import { getGlobalSidecarPool } from "./agent-sidecar/sidecar-pool.js";
import type { AgentSidecarAdapter } from "./agent-sidecar/types.js";
import { getCliSessionPersistence } from "./cli-session-persistence.js";
import type { SessionSnapshotReadModel } from "./session-read-model.js";

// ============================================================
// 类型
// ============================================================

export interface CliStoredPart {
  id: string;
  messageID: string;
  sessionID: string;
  type: string;
  text?: string;
  [key: string]: unknown;
}

export interface CliStoredMessage {
  info: {
    id: string;
    sessionID: string;
    role: string;
    parentID: string | null;
    /** 产生该消息的 CLI agent（多 agent 同窗口会话中用于归属与线程串联） */
    agent: string;
    time: { created: number; completed?: number };
    /** 本回合该 agent 的原生会话 ID（执行流 session-ref 捕获所得） */
    nativeSessionId?: string;
    /** 本回合是否续用了该 agent 的上一次原生会话（false/缺省 = 冷启动） */
    resumed?: boolean;
  };
  parts: CliStoredPart[];
}

export interface CliSessionRecord {
  workspaceId: string;
  sessionId: string;
  /** 首个参与会话的 agent（主 agent，用于会话列表展示） */
  agentId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** 正在执行的 agent 引用计数（同一 agent 可并发多轮，计数归零才算 idle） */
  runningAgents: Map<string, number>;
  /** 每个 agent 最近一次失败的原始错误 */
  agentErrors: Record<string, string>;
  messages: CliStoredMessage[];
  /** 当前运行中 prompt 的取消控制器（abort 用） */
  abortControllers: Set<AbortController>;
}

export interface RunCliPromptInput {
  workspaceId: string;
  sessionId: string;
  agentId: string;
  title?: string;
  prompt: string;
  cwd: string;
  /**
   * 本次执行的超时（毫秒）。不传则沿用各协议自己的默认值（headless adapter 是 60s）。
   * 接力的一棒必须传，否则 UI 上选的 5m/15m 会被执行层的 60s 默认值提前切断。
   */
  timeoutMs?: number;
}

export type RunCliPromptResult = { ok: true } | { ok: false; error: string };

// ============================================================
// 内存 store（进程内；server 重启即清空，与 opencode session 生命周期解耦）
// ============================================================

const sessions = new Map<string, CliSessionRecord>();

const keyOf = (workspaceId: string, sessionId: string) => `${workspaceId}:${sessionId}`;

function getOrCreate(input: RunCliPromptInput): CliSessionRecord {
  const key = keyOf(input.workspaceId, input.sessionId);
  const existing = sessions.get(key);
  if (existing) return existing;
  const record: CliSessionRecord = {
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    agentId: input.agentId,
    title: input.title?.trim() || promptTitle(input.prompt),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    runningAgents: new Map<string, number>(),
    agentErrors: {},
    messages: [],
    abortControllers: new Set<AbortController>(),
  };
  sessions.set(key, record);
  return record;
}

function promptTitle(prompt: string): string {
  const firstLine = prompt.split(/\r?\n/, 1)[0]?.trim() || prompt.slice(0, 80);
  return firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine;
}

/**
 * 多 agent 同窗口会话的 parent 解析：优先串联到同一 agent 自己的最后一条消息，
 * 使各 agent 的线程互不干扰；该 agent 尚无消息时回落到全局最后一条消息。
 */
export function resolveParentId(record: Pick<CliSessionRecord, "messages">, agentId: string): string | null {
  for (let index = record.messages.length - 1; index >= 0; index -= 1) {
    const message = record.messages[index];
    if (message.info.agent === agentId) return message.info.id;
  }
  return record.messages.length > 0 ? record.messages[record.messages.length - 1].info.id : null;
}

function buildMessage(role: string, text: string, sessionId: string, parentID: string | null, agent: string): CliStoredMessage {
  const id = `cli_${randomUUID().replace(/-/g, "")}`;
  const now = Date.now();
  return {
    info: {
      id,
      sessionID: sessionId,
      role,
      parentID,
      agent,
      time: { created: now, completed: now },
    },
    parts: [
      {
        id: `part_${randomUUID().replace(/-/g, "")}`,
        messageID: id,
        sessionID: sessionId,
        type: "text",
        text,
      },
    ],
  };
}

// ============================================================
// 执行
// ============================================================

interface AttemptResult {
  ok: boolean;
  text: string;
  thinking: string;
  error: string;
  protocol: string;
  /** 本尝试执行流里捕获到的 agent 原生会话 ID（未捕获为 ""） */
  nativeSessionId: string;
}

/** 流式输出块：thinking = agent-thought-chunk（ACP 思考流），text = agent-message-chunk */
interface AttemptChunk {
  kind: "text" | "thinking";
  text: string;
}

/**
 * 单次执行尝试（一个协议选择）。结构化协议（acp/http）走进程池复用；
 * pty/generic（含 headless-oneshot）由 stream() 自行 spawn，无需池。
 *
 * onChunk 在每次文本块到达时同步回调，供调用方边执行边把增量写入
 * store —— 这样 UI 通过 snapshot 轮询就能实时看到 thinking/回答，
 * 而不是等完整执行结束才一次性出现。
 *
 * resumeNativeId：headless CLI 续用该 agent 上一次的原生会话（DSH resumable sessions）。
 */
async function attemptRun(
  input: RunCliPromptInput,
  choice: (typeof DEFAULT_PROTOCOL_PREFERENCE)[number] | undefined,
  onChunk?: (chunk: AttemptChunk) => void,
  signal?: AbortSignal,
  resumeNativeId?: string,
): Promise<AttemptResult> {
  let adapter: AgentSidecarAdapter;
  let protocolLabel = "none";
  // 恢复真实 HOME（Electron dev 隔离）供 CLI agent 读取登录态/配置
  const homeOverride = restoreRealHomeEnv();
  try {
    if (choice === "headless-oneshot") {
      // registry 的 "pty" 注册的是 PtySidecarAdapter（无 stream），headless 一次性执行
      // 必须直接用 GenericCliSidecarAdapter（kimi -p / claude -p ...）
      const preset = AGENT_PRESETS[input.agentId];
      if (!preset) {
        return { ok: false, text: "", thinking: "", error: `agent '${input.agentId}' 无 preset`, protocol: "headless-oneshot", nativeSessionId: "" };
      }
      adapter = new GenericCliSidecarAdapter({
        agentId: input.agentId,
        protocol: "generic",
        binary: preset.binary ?? "",
        binaryPath: preset.binaryPath,
        args: preset.args,
        outputParser: preset.outputParser,
        cliProfile: preset.cliProfile,
        env: { ...preset.env, ...homeOverride },
        cwd: preset.cwd,
      });
      protocolLabel = "headless-oneshot";
    } else {
      const preset = AGENT_PRESETS[input.agentId];
      // 合并 preset.env + 真实 HOME（overrides.env 会整体替换 config.env）
      const mergedEnv = { ...preset?.env, ...homeOverride };
      const overrides: CreateAdapterForAgentOptions | undefined =
        choice === "pty"
          ? { protocol: "pty", executionMode: "persistent-pty", overrides: { env: mergedEnv } }
          : choice === "acp"
            ? { protocol: "acp", overrides: { env: mergedEnv } }
            : choice === "http"
              ? { protocol: "http", overrides: { env: mergedEnv } }
              : undefined;
      adapter = createAdapterForAgent(input.agentId, overrides);
      protocolLabel = adapter.protocol;
    }
  } catch (err) {
    return { ok: false, text: "", thinking: "", error: `创建 adapter 失败: ${err instanceof Error ? err.message : String(err)}`, protocol: protocolLabel, nativeSessionId: "" };
  }

  const protocol = protocolLabel;
  const isStructured = protocol === "acp" || protocol === "http";
  const run = async (execAdapter: AgentSidecarAdapter): Promise<{ text: string; thinking: string; error: string; nativeSessionId: string }> => {
    const chunks: string[] = [];
    const thinkingChunks: string[] = [];
    let errorText = "";
    let lastNotice = "";
    let nativeSessionId = "";
    try {
      for await (const event of runAgentPrompt({
        adapter: execAdapter,
        cwd: input.cwd,
        prompt: input.prompt,
        timeoutMs: input.timeoutMs ?? 0,
        ...(resumeNativeId ? { resumeNativeId } : {}),
      })) {
        if (signal?.aborted) {
          // 用户 abort：停掉底层 CLI 进程/连接，丢弃后续事件
          const stoppable = execAdapter as { stop?: () => void | Promise<void> };
          try {
            await stoppable.stop?.();
          } catch {
            // ignore stop errors during abort
          }
          break;
        }
        if (event.kind === "agent-message-chunk") {
          chunks.push(event.text);
          onChunk?.({ kind: "text", text: event.text });
        } else if (event.kind === "agent-thought-chunk") {
          thinkingChunks.push(event.text);
          onChunk?.({ kind: "thinking", text: event.text });
        } else if (event.kind === "session-ref") {
          nativeSessionId = event.nativeSessionId;
        } else if (event.kind === "notice") {
          lastNotice = event.text;
        } else if (event.kind === "error") {
          errorText = event.error;
        }
      }
    } catch (err) {
      errorText = err instanceof Error ? err.message : String(err);
    }
    if (signal?.aborted) {
      return { text: chunks.join(""), thinking: thinkingChunks.join(""), error: "aborted by user", nativeSessionId };
    }
    const text = chunks.join("");
    // 没有致命错误、也没有任何正文时，把最后一条传输通知留作失败原因（codex 重连→失败的因果可见）
    const error = errorText || (text.trim() === "" ? lastNotice : "");
    return { text, thinking: thinkingChunks.join(""), error, nativeSessionId };
  };

  const isSuccess = (result: { text: string; thinking: string; error: string }): boolean =>
    result.text.trim().length > 0 && !result.error;

  if (isStructured) {
    const pool = getGlobalSidecarPool();
    let handle: Awaited<ReturnType<typeof pool.acquire>>;
    try {
      handle = await pool.acquire(adapter, { cwd: input.cwd, timeoutMs: 20_000 }, {
        keyFn: () => `cli:${input.agentId}:${input.cwd}`,
      });
    } catch (err) {
      return { ok: false, text: "", thinking: "", error: `启动 CLI agent '${input.agentId}' 失败: ${err instanceof Error ? err.message : String(err)}`, protocol, nativeSessionId: "" };
    }
    try {
      const { text, thinking, error, nativeSessionId } = await run(handle.adapter);
      return { ok: isSuccess({ text, thinking, error }), text, thinking, error, protocol, nativeSessionId };
    } finally {
      await pool.release(handle).catch(() => {});
    }
  }

  const { text, thinking, error, nativeSessionId } = await run(adapter);
  return { ok: isSuccess({ text, thinking, error }), text, thinking, error, protocol, nativeSessionId };
}

/**
 * 流式累积 assistant 消息的 reasoning/text parts：thinking 块进 reasoning part，
 * 文本块进 text part。同一类型只有一份 part，边执行边累加，供 snapshot 轮询实时展示。
 */
export function upsertAssistantChunk(message: CliStoredMessage, kind: "text" | "thinking", text: string) {
  const type = kind === "thinking" ? "reasoning" : "text";
  let part = message.parts.find((candidate) => candidate.type === type);
  if (!part) {
    part = {
      id: `part_${randomUUID().replace(/-/g, "")}`,
      messageID: message.info.id,
      sessionID: message.info.sessionID,
      type,
      text: "",
    };
    message.parts.push(part);
  }
  part.text = (part.text ?? "") + text;
}

/** 标记 assistant 消息完成（执行中 chunk 已把文本累积进 parts，这里只需补完成时间） */
function finalizeAssistant(message: CliStoredMessage) {
  message.info.time = { created: message.info.time.created, completed: Date.now() };
}

/**
 * 真实执行 CLI agent prompt（带协议降级链）。
 *
 * 按 preset.preferProtocolOrder 依次尝试：acp → headless-oneshot → pty。
 * - kimi：ACP 因认证/启动失败时，自动降级 headless-oneshot（`kimi -p <prompt>`，
 *   使用设备登录凭据，实测可用）
 * - 每次尝试通过 createAdapterForAgent 选择对应协议 adapter，runAgentPrompt() 统一执行
 * - 结果写回 store；调用方（prompt_async 拦截）在收到 204 时即可从 snapshot 读到完整会话
 *
 * 流式：assistant 消息在开始执行时就占位写入 store（reasoning/text parts 随执行
 * 增量累积），UI 通过 snapshot 轮询可实时看到 thinking 与回答，而不是等完整执行
 * 结束才一次性出现。每次新的协议尝试会重置 assistant parts（避免降级时残留上一
 * 尝试的部分输出）。
 */
export async function runCliAgentPrompt(input: RunCliPromptInput): Promise<RunCliPromptResult> {
  const record = getOrCreate(input);
  const persistence = getCliSessionPersistence();
  // write-through：消息对象会被流式变异，落库前先浅拷贝冻结当前快照
  const persistMessage = (message: CliStoredMessage) => {
    if (!persistence) return;
    const snapshot: CliStoredMessage = {
      info: { ...message.info },
      parts: message.parts.map((part) => ({ ...part })),
    };
    void persistence
      .upsertMessage(record.workspaceId, record.sessionId, snapshot)
      .catch((err: unknown) => console.warn(`[cli-agent] persist message failed: ${String(err)}`));
  };
  const persistMeta = () => {
    if (!persistence) return;
    void persistence
      .upsertSessionMeta({
        workspaceId: record.workspaceId,
        sessionId: record.sessionId,
        agentId: record.agentId,
        title: record.title,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      })
      .catch((err: unknown) => console.warn(`[cli-agent] persist session meta failed: ${String(err)}`));
  };
  // 流式期间的 parts 以 2s 节流落库：崩溃最多丢最后 ≤2s 的增量（终态消息另行必写）
  const STREAM_PERSIST_THROTTLE_MS = 2_000;
  const lastStreamPersist = new Map<string, number>();
  const persistStreaming = (message: CliStoredMessage) => {
    const at = Date.now();
    if (at - (lastStreamPersist.get(message.info.id) ?? 0) < STREAM_PERSIST_THROTTLE_MS) return;
    lastStreamPersist.set(message.info.id, at);
    persistMessage(message);
  };

  const ref = (agentId: string, delta: number) => {
    const current = record.runningAgents.get(agentId) ?? 0;
    const next = Math.max(0, current + delta);
    if (next === 0) record.runningAgents.delete(agentId);
    else record.runningAgents.set(agentId, next);
  };
  ref(input.agentId, +1);
  const abortController = new AbortController();
  record.abortControllers.add(abortController);
  delete record.agentErrors[input.agentId];
  record.title = record.title || promptTitle(input.prompt);
  // 多 agent 同窗口会话：同一 agent 的回合串联到该 agent 自己的最后一条消息，
  // 使各 agent 的线程互不干扰（并行运行时仍各自独立成链）。
  const parentId = resolveParentId(record, input.agentId);
  record.messages.push(buildMessage("user", input.prompt, record.sessionId, parentId, input.agentId));
  persistMessage(record.messages[record.messages.length - 1]!);
  // 本回合 user 消息 id：失败时错误 assistant 的 parent 必须指向它（而非上一回合末尾）
  const userMessageId = record.messages[record.messages.length - 1]?.info.id ?? null;
  // assistant 消息占位：执行中增量累积 reasoning/text，完成后定型。
  // parent 指向刚写入的 user 消息，保证线程串联不回落到其它 agent。
  const assistant: CliStoredMessage = {
    info: {
      id: `cli_${randomUUID().replace(/-/g, "")}`,
      sessionID: record.sessionId,
      role: "assistant",
      parentID: userMessageId,
      agent: input.agentId,
      time: { created: Date.now() },
    },
    parts: [],
  };
  record.messages.push(assistant);
  record.updatedAt = Date.now();
  persistMessage(assistant);
  persistMeta();

  const preset = selectPresetForAgent(input.agentId);
  const order = preset.preferProtocolOrder?.length ? preset.preferProtocolOrder : DEFAULT_PROTOCOL_PREFERENCE;

  // 会话续用（DSH resumable sessions）：注册表里有该 agent 在本会话的原生 ID，
  // 且 preset 声明了 resume 模板，才可能续用；否则保持冷启动现状。
  let resumeNativeId: string | undefined;
  if (persistence && preset.cliProfile?.resume?.args) {
    resumeNativeId =
      (await persistence
        .getNativeSessionId(input.workspaceId, input.sessionId, input.agentId)
        .catch(() => null)) ?? undefined;
  }

  /** 预判 choice 对应的最终协议标签（与 attemptRun 内 protocolLabel 逻辑对齐），
   *  用于在执行前判重，避免重复协议白跑一整轮 CLI 启动。 */
  const predictProtocol = (choice: (typeof order)[number] | undefined): string => {
    if (choice === "headless-oneshot") return "headless-oneshot";
    if (choice === "pty") return "pty";
    if (choice === "acp") return "acp";
    if (choice === "http") return "http";
    return preset.protocol;
  };

  const finalizeRun = () => {
    ref(input.agentId, -1);
    record.abortControllers.delete(abortController);
    record.updatedAt = Date.now();
    persistMeta();
  };

  const onChunk = (chunk: AttemptChunk) => {
    upsertAssistantChunk(assistant, chunk.kind, chunk.text);
    record.updatedAt = Date.now();
    persistStreaming(assistant);
  };

  let lastError = "";
  const attempted = new Set<string>();
  for (const choice of order) {
    // 相同协议只尝试一次：执行前判重（避免 preset 配置重复协议时白跑一轮）
    const predicted = predictProtocol(choice);
    if (attempted.has(predicted)) continue;
    attempted.add(predicted);
    // 新尝试：重置 assistant parts（降级时不留上一尝试的部分输出）
    assistant.parts = [];
    // resume 只对 headless-oneshot 有意义（ACP 恢复走 session/load，本期不做）
    const resumeForChoice = choice === "headless-oneshot" ? resumeNativeId : undefined;
    const t0 = Date.now();
    let attempt = await attemptRun(input, choice, onChunk, abortController.signal, resumeForChoice);
    let resumed: string | undefined = resumeForChoice;
    if (!attempt.ok && resumeForChoice && !abortController.signal.aborted) {
      // 原生会话续用失败（ID 过期 / CLI 版本改口）：退回冷启动再试一次。
      // 静默按冷启动跑但不标 resumed——时间线不撒谎。
      assistant.parts = [];
      resumed = undefined;
      attempt = await attemptRun(input, choice, onChunk, abortController.signal, undefined);
    }
    // eslint-disable-next-line no-console
    console.log(`[cli-agent] attempt: agent=${input.agentId} choice=${choice} -> protocol=${attempt.protocol} ok=${attempt.ok} resume=${resumed ? "yes" : resumeForChoice ? "failed→fresh" : "no"} nativeId=${attempt.nativeSessionId.slice(0, 24)} textLen=${attempt.text.length} thinkingLen=${attempt.thinking.length} err=${attempt.error.slice(0, 200)} elapsed=${Date.now() - t0}ms`);

    if (attempt.ok) {
      assistant.info.resumed = Boolean(resumed);
      if (attempt.nativeSessionId) assistant.info.nativeSessionId = attempt.nativeSessionId;
      // 注册表只存 headless 捕获的 ID（唯一能 resume 的来源）；ACP sessionId
      // 只进消息信息做展示，避免存一个永远续用不上的 ID。
      if (attempt.nativeSessionId && attempt.protocol === "headless-oneshot" && persistence) {
        void persistence
          .setNativeSessionId(input.workspaceId, input.sessionId, input.agentId, attempt.nativeSessionId)
          .catch((err: unknown) => console.warn(`[cli-agent] persist native id failed: ${String(err)}`));
      }
      finalizeAssistant(assistant);
      persistMessage(assistant);
      finalizeRun();
      return { ok: true };
    }
    lastError = attempt.error;
    // 用户 abort：不再降级尝试其它协议，保留已生成的部分输出后直接结束
    if (abortController.signal.aborted) {
      finalizeAssistant(assistant);
      persistMessage(assistant);
      finalizeRun();
      return { ok: false, error: "aborted by user" };
    }
  }

  // 全部协议尝试失败：把占位的 assistant 消息替换为错误说明。
  // 多 agent 并行时其它 agent 的消息可能已 push 到末尾，必须按 id 定位本消息，
  // 不能按 `length - 1` 索引（否则会误覆盖别的 agent 的消息）。
  const assistantIndex = record.messages.findIndex((message) => message.info.id === assistant.info.id);
  if (assistantIndex >= 0) {
    record.messages[assistantIndex] = buildMessage(
      "assistant",
      `[CLI agent '${input.agentId}' 执行失败] ${lastError}`,
      record.sessionId,
      userMessageId,
      input.agentId,
    );
    persistMessage(record.messages[assistantIndex]!);
  }
  finalizeRun();
  record.agentErrors[input.agentId] = lastError;
  return { ok: false, error: lastError };
}

/** 中止 CLI 会话当前所有运行中的 prompt（用户点 Stop 时调用） */
export function abortCliSession(workspaceId: string, sessionId: string): boolean {
  const record = getCliSessionRecord(workspaceId, sessionId);
  if (!record || record.abortControllers.size === 0) return false;
  for (const controller of record.abortControllers) controller.abort();
  return true;
}

// ============================================================
// 读取（供 sessions.ts 路由拦截）
// ============================================================

/** 枚举所有 CLI session（供轨迹分析等跨会话查询使用） */
export function listCliSessions(workspaceId?: string): CliSessionRecord[] {
  const all = [...sessions.values()];
  if (!workspaceId) return all;
  return all.filter((record) => record.workspaceId === workspaceId);
}

/** CLI agent 参与的运行记录（跨会话聚合） */
export function listCliAgentRuns(agentId?: string): CliSessionRecord[] {
  const all = [...sessions.values()];
  if (!agentId) return all;
  return all.filter((record) => record.messages.some((message) => message.info.agent === agentId));
}

export function isCliSession(workspaceId: string, sessionId: string): boolean {
  return sessions.has(keyOf(workspaceId, sessionId));
}

export function getCliSessionRecord(workspaceId: string, sessionId: string): CliSessionRecord | undefined {
  return sessions.get(keyOf(workspaceId, sessionId));
}

export function deleteCliSession(workspaceId: string, sessionId: string): void {
  sessions.delete(keyOf(workspaceId, sessionId));
  const persistence = getCliSessionPersistence();
  if (persistence) {
    void persistence
      .deleteSession(workspaceId, sessionId)
      .catch((err: unknown) => console.warn(`[cli-agent] delete persisted session failed: ${String(err)}`));
  }
}

/** 单次水合上限：只恢复最近更新的会话，防止无界内存增长；更早的行仍完整留在 sqlite */
const HYDRATE_MAX_SESSIONS = 500;

/**
 * 从持久层回填内存（重启存活）：把 DB 里有、内存里没有的会话记录重建进 map。
 * 内存 map 始终是运行中的实时真源，DB 是恢复源——两边消息按 message id 幂等合并，
 * 不会把正在跑的回合搅乱。返回水合的会话数。
 */
export async function hydrateCliSessionsFromPersistence(workspaceId?: string): Promise<number> {
  const persistence = getCliSessionPersistence();
  if (!persistence) return 0;
  const metas = (await persistence.listSessionMetas(workspaceId)).slice(-HYDRATE_MAX_SESSIONS);
  let hydrated = 0;
  for (const meta of metas) {
    const key = keyOf(meta.workspaceId, meta.sessionId);
    if (sessions.has(key)) continue;
    const messages = await persistence.loadMessages(meta.workspaceId, meta.sessionId);
    const record: CliSessionRecord = {
      workspaceId: meta.workspaceId,
      sessionId: meta.sessionId,
      agentId: meta.agentId,
      title: meta.title,
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
      runningAgents: new Map(),
      agentErrors: {},
      messages,
      abortControllers: new Set(),
    };
    sessions.set(key, record);
    hydrated += 1;
  }
  return hydrated;
}

/** opencode SessionInfoReadModel 形状（附多 agent 元数据供前端展示/并行发送判断） */
export function buildCliSessionInfo(record: CliSessionRecord) {
  const participants = [...new Set(record.messages.map((message) => message.info.agent).filter(Boolean))];
  return {
    id: record.sessionId,
    title: record.title || null,
    agent: record.agentId,
    time: { created: record.createdAt, updated: record.updatedAt },
    summary: {},
    metadata: {
      cli: true,
      agents: participants,
      runningAgents: [...record.runningAgents.keys()],
    },
  };
}

/** opencode SessionMessageReadModel[] 形状（含最新 limit 条） */
export function buildCliSessionMessages(record: CliSessionRecord, limit?: number) {
  const messages = typeof limit === "number" && limit > 0 ? record.messages.slice(-limit) : record.messages;
  return messages.map((message) => ({
    info: message.info,
    parts: message.parts,
  }));
}

/** opencode SessionSnapshotReadModel 形状（limit 语义与 opencode 一致：取尾部最近 N 条） */
export function buildCliSessionSnapshot(record: CliSessionRecord, limit?: number): SessionSnapshotReadModel {
  return {
    session: buildCliSessionInfo(record),
    messages: buildCliSessionMessages(record, limit),
    todos: [],
    status: record.runningAgents.size > 0 ? { type: "busy" } : { type: "idle" },
  };
}

/** 校验 agentId 是否是 CLI preset（供 prompt_async 拦截判断；二进制可用性由调用方校验） */
export function isCliAgentId(agentId: string): boolean {
  if (!agentId) return false;
  // opencode 内建 agent（build/plan 等）走原代理
  if (agentId === "build" || agentId === "plan") return false;
  return Boolean(AGENT_PRESETS[agentId]);
}