/**
 * 接力执行的 HTTP 传输层（server 契约：routes/relay-runs.ts）。
 *
 * 与 team-api.ts 同样的原因：headless-web 下 UI 与 server 不同源，
 * 每个请求都必须带解析后的 base URL 与 Authorization 头。
 */

import { resolveOpenworkConnection } from "@/react-app/shell/openwork-connection";
import type { RelayAgentOption, RelayRun, RelayStageDraft } from "./relay-run";
import { toRelayStagePayload } from "./relay-run";

async function relayApiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const { normalizedBaseUrl, resolvedToken } = await resolveOpenworkConnection();
  const headers = new Headers(options?.headers);
  headers.set("Content-Type", "application/json");
  if (resolvedToken) headers.set("Authorization", `Bearer ${resolvedToken}`);

  const response = await fetch(normalizedBaseUrl ? `${normalizedBaseUrl}${path}` : path, {
    ...options,
    headers,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
      hint?: string;
    };
    const reason = body.error ?? body.message ?? `Request failed: ${response.status}`;
    throw new Error(body.hint ? `${reason}: ${body.hint}` : reason);
  }
  return response.json() as Promise<T>;
}

/**
 * 可当一棒的 agent：直接取 /agent-runtimes 的 relay 标记（服务端 preset.relay 同源），
 * 不在前端从 headless 二次推导。未安装的仍列出但标 available=false，
 * 让选择器能说清"这个 agent 本机没装"而不是凭空消失；
 * 装了但深度探测跑不完一棒的（detected.mode=pty/unsupported）标 relayUnsupported，
 * 与服务端 POST 闸门的判据一致。
 */
export async function fetchRelayAgents(): Promise<RelayAgentOption[]> {
  const body = await relayApiRequest<{
    capabilities?: Array<{
      agentId: string;
      label?: string;
      available?: boolean;
      version?: string;
      relay?: boolean;
      detected?: { mode?: string };
    }>;
  }>("/agent-runtimes");
  return (body.capabilities ?? [])
    .filter((item) => item.relay === true)
    .map((item) => ({
      agentId: item.agentId,
      label: item.label?.trim() || item.agentId,
      available: item.available === true,
      ...(item.version ? { version: item.version } : {}),
      ...(item.detected?.mode === "pty" || item.detected?.mode === "unsupported"
        ? { relayUnsupported: true }
        : {}),
    }));
}

export async function startRelayRun(input: {
  sessionId: string;
  workspaceId?: string;
  prompt: string;
  stages: RelayStageDraft[];
  maxReviewRounds?: number;
}): Promise<RelayRun> {
  const body = await relayApiRequest<{ run: RelayRun }>("/api/relay-runs", {
    method: "POST",
    body: JSON.stringify({
      sessionId: input.sessionId,
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      prompt: input.prompt,
      stages: input.stages.map(toRelayStagePayload),
      ...(input.maxReviewRounds ? { maxReviewRounds: input.maxReviewRounds } : {}),
    }),
  });
  return body.run;
}

export async function fetchRelayRun(runId: string): Promise<RelayRun> {
  const body = await relayApiRequest<{ run: RelayRun }>(`/api/relay-runs/${encodeURIComponent(runId)}`);
  return body.run;
}

/** 该会话近期的接力（服务端按更新时间倒序）；找回停在人工闸上的那串用 */
export async function fetchRelayRunsForSession(
  workspaceId: string,
  sessionId: string,
): Promise<RelayRun[]> {
  const path = `/api/relay-runs?workspaceId=${encodeURIComponent(workspaceId)}&sessionId=${encodeURIComponent(sessionId)}`;
  const body = await relayApiRequest<{ runs?: RelayRun[] }>(path);
  return body.runs ?? [];
}

export async function cancelRelayRun(runId: string): Promise<RelayRun> {
  const body = await relayApiRequest<{ run: RelayRun }>(
    `/api/relay-runs/${encodeURIComponent(runId)}/cancel`,
    { method: "POST" },
  );
  return body.run;
}

/**
 * 人工闸决策：approve = 接受当前结果继续下一棒；revise = 带着反馈重做被闸住那一棒。
 * 服务端会把 run 改回 running 并在后台续跑，前端拿到响应后重新起轮询。
 */
export async function resolveRelayGate(
  runId: string,
  input: { action: "approve" } | { action: "revise"; feedback: string },
): Promise<RelayRun> {
  const body = await relayApiRequest<{ run: RelayRun }>(
    `/api/relay-runs/${encodeURIComponent(runId)}/review`,
    { method: "POST", body: JSON.stringify(input) },
  );
  return body.run;
}

// ---------- 跨 agent 会话获取（轨迹线程 + 接力追问） ----------

/** 会话消息的服务端 read-model 形状（cli-agent-session 与 opencode 对齐后的最小投影） */
export type RelayThreadMessage = {
  info: {
    id: string;
    role: string;
    agent: string;
    time: { created: number; completed?: number };
    nativeSessionId?: string;
    resumed?: boolean;
  };
  parts: Array<{ type?: string; text?: string }>;
};

export type RelayStageThread = {
  messages: RelayThreadMessage[];
  /** 该会话内每个 agent 最近一次的原生会话 ID 与可续用性 */
  nativeSessions: Record<string, { nativeSessionId: string; resumable: boolean }>;
};

/** 某一棒 agent 在本会话的完整线程（用户+助手消息，按该 agent 归属过滤） */
export async function fetchRelayStageThread(input: {
  workspaceId: string;
  sessionId: string;
  agentId: string;
}): Promise<RelayStageThread> {
  const path = `/workspace/${encodeURIComponent(input.workspaceId)}/trajectories/${encodeURIComponent(input.sessionId)}?agent=${encodeURIComponent(input.agentId)}`;
  const body = await relayApiRequest<{
    snapshot?: { messages?: RelayThreadMessage[] };
    nativeSessions?: Record<string, { nativeSessionId: string; resumable: boolean }>;
  }>(path);
  return {
    messages: body.snapshot?.messages ?? [],
    nativeSessions: body.nativeSessions ?? {},
  };
}

/** 把追问继续交给某一棒的 agent（同会话；服务端自动续用其原生会话） */
export async function startRelayFollowup(
  runId: string,
  input: { agentId: string; prompt: string },
): Promise<{ accepted: boolean; sessionId: string; agentId: string }> {
  return relayApiRequest(`/api/relay-runs/${encodeURIComponent(runId)}/followup`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}
