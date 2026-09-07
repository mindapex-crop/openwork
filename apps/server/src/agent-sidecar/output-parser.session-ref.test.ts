/**
 * 原生会话 ID 捕获（session-ref）：三种实测形态 + 负例。
 * 对应 DSH「不同 agent 间的会话获取」第一环。
 */
import { describe, expect, test } from "bun:test";

import { mapJsonlToEvent, pickNativeSessionId } from "./output-parser.js";

describe("pickNativeSessionId / session-ref 捕获", () => {
  test("codex 0.144 thread.started 的 thread_id → session-ref", () => {
    const line = JSON.stringify({ type: "thread.started", thread_id: "01a06eb5-a571" });
    expect(mapJsonlToEvent(JSON.parse(line))).toEqual({
      kind: "session-ref",
      nativeSessionId: "01a06eb5-a571",
    });
  });

  test("kimi 0.23 stream-json 的 meta session.resume_hint → session-ref（丢弃提示文本）", () => {
    const line = JSON.stringify({
      role: "meta",
      type: "session.resume_hint",
      session_id: "session_4012e962",
      content: "To resume this session: kimi -r session_4012e962",
    });
    expect(mapJsonlToEvent(JSON.parse(line))).toEqual({
      kind: "session-ref",
      nativeSessionId: "session_4012e962",
    });
  });

  test("claude stream-json 的 system/init → session-ref", () => {
    const line = JSON.stringify({ type: "system", subtype: "init", session_id: "abc-123" });
    expect(mapJsonlToEvent(JSON.parse(line))).toEqual({
      kind: "session-ref",
      nativeSessionId: "abc-123",
    });
  });

  test("claude 的 assistant 事件行也带 session_id，但绝不能被吞成正文缺失的 session-ref", () => {
    const assistantLine = {
      type: "assistant",
      session_id: "abc-123",
      message: { content: [{ type: "text", text: "hello" }] },
    };
    // 不产 session-ref；该行没有顶层 text/content，映射为 null（正文在 stream_event 分支处理）
    expect(mapJsonlToEvent(assistantLine)).toBeNull();
    expect(pickNativeSessionId(assistantLine)).toBeNull();
  });

  test("普通文本消息不受影响", () => {
    expect(mapJsonlToEvent({ role: "assistant", content: "KIMIPONG" })).toEqual({
      kind: "agent-message-chunk",
      text: "KIMIPONG",
    });
  });

  test("空字符串 ID / 非声明形态不产 session-ref", () => {
    expect(pickNativeSessionId({ type: "thread.started", thread_id: "  " })).toBeNull();
    expect(pickNativeSessionId({ session_id: "x" })).toBeNull();
    expect(pickNativeSessionId({ type: "system", session_id: "x" })).toBeNull();
  });
});

describe("codex 0.144 JSONL 映射（本机实测形状）", () => {
  test("item.completed agent_message → 正文 chunk", () => {
    expect(
      mapJsonlToEvent({
        type: "item.completed",
        item: { id: "item_1", type: "agent_message", text: "PONG" },
      }),
    ).toEqual({ kind: "agent-message-chunk", text: "PONG" });
  });

  test("turn.completed → stop", () => {
    expect(mapJsonlToEvent({ type: "turn.completed", usage: { input_tokens: 1 } })).toEqual({
      kind: "stop",
      stopReason: "end_turn",
    });
  });

  test("turn.failed → 致命 error 且带原因", () => {
    const event = mapJsonlToEvent({ type: "turn.failed", error: { message: "quota" } });
    expect(event?.kind).toBe("error");
    expect(event && event.kind === "error" ? event.error : "").toContain("quota");
  });

  test("message-only error 行（重连通知）→ notice，不是 error", () => {
    expect(mapJsonlToEvent({ type: "error", message: "Reconnecting... 2/5 (request timed out)" })).toEqual({
      kind: "notice",
      text: "Reconnecting... 2/5 (request timed out)",
    });
  });

  test("执行层合成的 prompt timeout 仍是致命 error", () => {
    expect(mapJsonlToEvent({ type: "error", error: "prompt timeout" })).toEqual({
      kind: "error",
      error: "prompt timeout",
    });
  });
});
