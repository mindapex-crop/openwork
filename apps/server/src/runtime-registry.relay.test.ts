/**
 * runtime-registry 的 relay 标记（R3 棒次选择器的候选源）
 *
 * UI 只能把「能当一棒」的 agent 放进选择器，且必须与 R0 的能力闸门同源：
 * 标记来自 preset.relay，不是 UI 侧从 declaredHeadless 二次推导 ——
 * kimi 的 headless 只在 altPresets 声明，二次推导会漏掉它。
 */
import { describe, expect, test } from "bun:test";
import { AGENT_PRESETS, listRelayCapableAgents } from "./agent-sidecar/presets.js";
import type { AgentDetectResult } from "./agent-sidecar/types.js";
import { RuntimeRegistry } from "./runtime-registry.js";

function detectEverything(): Promise<AgentDetectResult[]> {
  return Promise.resolve(
    Object.keys(AGENT_PRESETS).map((agentId) => ({ agentId, available: true, version: "test" })),
  );
}

function registryWithBatchDetection() {
  return new RuntimeRegistry({ deepProbe: false, detect: detectEverything });
}

describe("RuntimeRegistry.relay capability", () => {
  test("批量探测出的 relay 集合与 listRelayCapableAgents 严格相等", async () => {
    const capabilities = await registryWithBatchDetection().list();
    const relayIds = capabilities.filter((item) => item.relay).map((item) => item.agentId);
    expect([...relayIds].sort()).toEqual([...listRelayCapableAgents()].sort());
    expect(relayIds).toContain("kimi");
  });

  test("交互式 agent 在能力清单里明确标 relay=false", async () => {
    const capabilities = await registryWithBatchDetection().list();
    for (const agentId of ["cursor-agent", "cline", "copilot"]) {
      const capability = capabilities.find((item) => item.agentId === agentId);
      expect(capability?.relay).toBe(false);
    }
  });

  test("单 agent 探测路径（缓存未命中）带同一个标记", async () => {
    // detect 注入只作用于批量刷新；get() 未命中缓存时走 preset 探测，
    // relay 仍由 preset.relay 决定，所以这里只断言标记一致。
    const registry = new RuntimeRegistry({ deepProbe: false, detect: async () => [] });
    expect((await registry.get("kimi"))?.relay).toBe(true);
    expect((await registry.get("cursor-agent"))?.relay).toBe(false);
  });
});
