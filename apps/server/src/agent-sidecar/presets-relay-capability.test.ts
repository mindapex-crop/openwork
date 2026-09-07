import { describe, expect, test } from "bun:test";
import {
  AGENT_PRESETS,
  isHeadlessCapable,
  listRelayCapableAgents,
  type AgentPreset,
} from "./presets.js";

/**
 * relay 能力闸门（R0）：接力执行的每一棒都是一次 headless 短进程执行，
 * 因此「可接力」必须与「能 headless 跑完」严格等价，否则棒次选择器会放出
 * 跑不完、交接不出内容的棒。
 */
describe("presets.relay-capability", () => {
  const relayCapable = listRelayCapableAgents();

  test("声明 relay 的 preset 都能 headless 一次性执行", () => {
    for (const agentId of relayCapable) {
      const preset = AGENT_PRESETS[agentId] as AgentPreset;
      expect(preset.disabled ?? false).toBe(false);
      expect(isHeadlessCapable(preset)).toBe(true);
    }
  });

  test("可接力的集合与 headless-capable 集合严格相等（漂移即红）", () => {
    const derived = Object.entries(AGENT_PRESETS)
      .filter(([, preset]) => isHeadlessCapable(preset) && !preset.disabled)
      .map(([id]) => id)
      .sort();
    expect([...relayCapable].sort()).toEqual(derived);
  });

  test("基线：当前 7 个 CLI agent 可当接力的一棒", () => {
    expect([...relayCapable].sort()).toEqual(
      ["aider", "claude-code", "codex", "codex-goal", "gemini", "kimi", "qwen-code"].sort(),
    );
  });

  test("交互式为主的 agent 不可接力（未被误标）", () => {
    for (const agentId of ["cursor-agent", "cline", "copilot", "tencent-codebuddy", "hermes"]) {
      const preset = AGENT_PRESETS[agentId] as AgentPreset;
      expect(preset.relay ?? false).toBe(false);
      expect(relayCapable).not.toContain(agentId);
    }
  });
});
