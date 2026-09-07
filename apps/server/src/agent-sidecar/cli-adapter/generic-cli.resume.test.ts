/**
 * CLI 适配器的会话续用（resume）：模板替换 + 真实子进程验证参数与 session-ref 透传。
 * 假 agent 用临时脚本充当（记忆 bun-server-tests-no-mock-module 的方案②），不碰真机 CLI。
 */
import { afterAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { applyResumeTemplate, GenericCliSidecarAdapter } from "./generic-cli.js";
import type { AgentEvent } from "../types.js";

const roots: string[] = [];

afterAll(async () => {
  while (roots.length) {
    const root = roots.pop();
    if (root) await rm(root, { recursive: true, force: true });
  }
});

async function makeFakeKimi(opts: { failResume?: boolean } = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "openwork-fake-kimi-"));
  roots.push(root);
  const script = join(root, "fake-kimi.sh");
  const lines = [
    "#!/bin/bash",
    // --version 冒烟
    'if [[ "$*" == *"--version"* ]]; then echo "fake-kimi 0.0.1"; exit 0; fi',
    'HAS_RESUME=0',
    'for a in "$@"; do if [[ "$a" == "-S" ]]; then HAS_RESUME=1; fi; done',
    'if [[ $HAS_RESUME -eq 1 ]]; then',
    opts.failResume
      ? '  echo "resume unavailable" >&2; exit 4; fi'
      : '  printf \'{"role":"meta","type":"session.resume_hint","session_id":"sess_reused","content":"hint"}\\n{"role":"assistant","content":"REUSED %s"}\\n\' "$*"; exit 0; fi',
    'printf \'{"role":"meta","type":"session.resume_hint","session_id":"sess_fresh","content":"hint"}\\n{"role":"assistant","content":"FRESH %s"}\\n\' "$*"',
    'exit 0',
  ];
  await writeFile(script, lines.join("\n"), "utf8");
  await chmod(script, 0o755);
  return script;
}

function makeAdapter(binaryPath: string) {
  return new GenericCliSidecarAdapter({
    agentId: "fake-kimi",
    protocol: "generic",
    binary: "fake-kimi",
    binaryPath,
    outputParser: "jsonl",
    cliProfile: {
      headless: true,
      headlessArgs: ["--output-format", "stream-json", "-p"],
      outputFormats: ["stream-json"],
      resume: { args: ["--output-format", "stream-json", "-S", "{sessionId}", "-p"] },
    },
  });
}

async function collect(stream: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe("applyResumeTemplate", () => {
  test("替换 {sessionId} 占位符", () => {
    expect(applyResumeTemplate(["-p", "--resume", "{sessionId}"], "abc")).toEqual([
      "-p",
      "--resume",
      "abc",
    ]);
  });

  test("模板缺占位符时报错（配置错误必须炸，不能装作续用了）", () => {
    expect(() => applyResumeTemplate(["exec", "resume", "--json"], "abc")).toThrow(/占位符/);
  });
});

describe("GenericCliSidecarAdapter resume", () => {
  test("带 resumeSessionId 时用 resume 模板 spawn，并透传 session-ref", async () => {
    const script = await makeFakeKimi();
    const adapter = makeAdapter(script);
    const events = await collect(
      adapter.stream("继续", { cwd: "/tmp", timeoutMs: 20_000, resumeSessionId: "sess_abc" }),
    );
    const ref = events.find((event) => event.kind === "session-ref");
    expect(ref && ref.kind === "session-ref" ? ref.nativeSessionId : null).toBe("sess_reused");
    const text = events
      .filter((event) => event.kind === "agent-message-chunk")
      .map((event) => (event.kind === "agent-message-chunk" ? event.text : ""))
      .join("");
    expect(text).toContain("REUSED");
    expect(text).toContain("-S sess_abc");
  });

  test("不带 resumeSessionId 时走冷启动模板", async () => {
    const script = await makeFakeKimi();
    const adapter = makeAdapter(script);
    const events = await collect(adapter.stream("第一问", { cwd: "/tmp", timeoutMs: 20_000 }));
    const ref = events.find((event) => event.kind === "session-ref");
    expect(ref && ref.kind === "session-ref" ? ref.nativeSessionId : null).toBe("sess_fresh");
  });
});
