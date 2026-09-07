/**
 * 棒级超时透传：runCliAgentPrompt 收到的 timeoutMs 必须真的决定 CLI 进程何时被 kill。
 *
 * 曾经这里写死 0（= 交给各协议自己的默认值，headless adapter 是 60s），于是 relay 的一棒
 * 无论 UI 上选 5m 还是 15m，都在 60s 被切断。
 *
 * 验证跑真实子进程：一个假的 headless CLI agent，冒烟（`run hi`）立刻应答，正文按 prompt
 * 决定是立刻回一句还是挂 30s。给 600ms → 应该在挂起前就被 kill；给 20s → 应该正常跑完并
 * 把输出收进会话。刻意不用 mock.module：bun 的替换作用域是整个测试进程，会带红之后加载的
 * agent-team 用例。
 */
import { afterAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AGENT_PRESETS, type AgentPreset } from "./agent-sidecar/presets.js";
import { getCliSessionRecord, runCliAgentPrompt } from "./cli-agent-session.js";

const FAKE_AGENT = "fake-timeout-agent";
const ROOT = await mkdtemp(join(tmpdir(), "openwork-cli-timeout-"));
const SCRIPT = join(ROOT, "fake-agent");
await writeFile(
  SCRIPT,
  [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "fake-agent 0.1"; exit 0; fi',
    'case "$2" in',
    '  hi) echo ok; exit 0 ;;',
    '  fast*) echo \'{"type":"agent-message","text":"这一棒跑完了"}\'; exit 0 ;;',
    "  *) sleep 30; exit 0 ;;",
    "esac",
    "",
  ].join("\n"),
);
await chmod(SCRIPT, 0o755);

AGENT_PRESETS[FAKE_AGENT] = {
  agentId: FAKE_AGENT,
  label: "Fake timeout agent",
  protocol: "pty",
  binary: SCRIPT,
  cliProfile: { headless: true, headlessArgs: ["run"] },
  // 只走 headless 一次性执行：正是接力一棒的形状
  preferProtocolOrder: ["headless-oneshot"],
} satisfies AgentPreset;

afterAll(async () => {
  delete AGENT_PRESETS[FAKE_AGENT];
  await rm(ROOT, { recursive: true, force: true });
});

async function runOnce(sessionId: string, prompt: string, timeoutMs?: number) {
  const startedAt = Date.now();
  const result = await runCliAgentPrompt({
    workspaceId: "ws_cli_timeout",
    sessionId,
    agentId: FAKE_AGENT,
    prompt,
    cwd: ROOT,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
  return { result, elapsedMs: Date.now() - startedAt };
}

describe("cli-agent-session 棒级超时", () => {
  test("600ms 的棒级超时到点即 kill，不等 headless adapter 的 60s 默认值", async () => {
    const { result, elapsedMs } = await runOnce("ses_timeout_short", "把这棒跑完", 600);
    expect(elapsedMs).toBeLessThan(5_000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("prompt timeout");
  });

  test("超时宽裕时正常跑完，输出落进同一会话", async () => {
    const { result } = await runOnce("ses_timeout_generous", "fast: 一棒就完", 20_000);
    expect(result.ok).toBe(true);
    const record = getCliSessionRecord("ws_cli_timeout", "ses_timeout_generous");
    expect(record?.messages.at(-1)?.parts.at(0)?.text).toContain("这一棒跑完了");
  });
});
