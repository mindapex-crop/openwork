/**
 * 会话 → 召唤专家绑定：store 读写 + 会话视角能力上下文解析（内置模板可解析、
 * 全局选择优先、绑定回落到服务端专家）。
 */
import "./_setup/localstorage";
import { afterEach, describe, expect, test } from "bun:test";

import { useExpertsStore } from "../src/react-app/domains/experts/experts-store";
import { BUILTIN_EXPERT_TEMPLATES } from "../src/react-app/domains/experts/expert-builtin";
import { useSessionExpertStore } from "../src/react-app/domains/experts/session-expert-store";
import type { Expert } from "../src/react-app/domains/experts/types";
import {
  resolveCapabilityContext,
  resolveSessionCapabilityContext,
  useComposerCapabilityStore,
} from "../src/react-app/domains/session/surface/composer/composer-capability-store";

function serverExpert(over: Partial<Expert> & { id: string }): Expert {
  return {
    name: over.id,
    description: "",
    systemPrompt: "",
    methodology: "",
    skills: [],
    ...over,
  };
}

afterEach(() => {
  useComposerCapabilityStore.getState().clear();
  useExpertsStore.setState({ experts: [], status: "idle", error: null });
  for (const sessionId of Object.keys(useSessionExpertStore.getState().bindings)) {
    useSessionExpertStore.getState().unbind(sessionId);
  }
});

describe("useSessionExpertStore", () => {
  test("bind/unbind round-trip", () => {
    useSessionExpertStore.getState().bind("s1", "builtin-content-creator");
    expect(useSessionExpertStore.getState().bindings.s1).toBe("builtin-content-creator");
    useSessionExpertStore.getState().unbind("s1");
    expect(useSessionExpertStore.getState().bindings.s1).toBeUndefined();
  });

  test("unbind of unknown session is a no-op", () => {
    const before = useSessionExpertStore.getState().bindings;
    useSessionExpertStore.getState().unbind("nope");
    expect(useSessionExpertStore.getState().bindings).toBe(before);
  });
});

describe("resolveSessionCapabilityContext", () => {
  test("no selection and no binding → no expert", () => {
    expect(resolveSessionCapabilityContext("s-none").expert).toBeNull();
    expect(resolveSessionCapabilityContext(null).expert).toBeNull();
  });

  test("binding to a built-in template resolves its descriptor", () => {
    const builtin = BUILTIN_EXPERT_TEMPLATES[0];
    useSessionExpertStore.getState().bind("s-builtin", builtin.id);
    const ctx = resolveSessionCapabilityContext("s-builtin");
    expect(ctx.expert?.name).toBe(builtin.name);
    expect(ctx.expert?.systemPrompt).toBe(builtin.systemPrompt);
    expect(ctx.expert?.skills).toEqual(builtin.skills);
  });

  test("binding resolves server experts too", () => {
    useExpertsStore.setState({
      experts: [serverExpert({ id: "weekly", name: "周报助手", systemPrompt: "写周报" })],
      status: "ready",
      error: null,
    });
    useSessionExpertStore.getState().bind("s-server", "weekly");
    expect(resolveSessionCapabilityContext("s-server").expert?.name).toBe("周报助手");
  });

  test("global selection wins over the session binding", () => {
    useExpertsStore.setState({
      experts: [serverExpert({ id: "weekly", name: "周报助手" })],
      status: "ready",
      error: null,
    });
    useSessionExpertStore.getState().bind("s-prio", "weekly");
    useComposerCapabilityStore.getState().setExpert(BUILTIN_EXPERT_TEMPLATES[1].id);
    expect(resolveSessionCapabilityContext("s-prio").expert?.name).toBe(
      BUILTIN_EXPERT_TEMPLATES[1].name,
    );
  });

  test("stale binding for a removed expert resolves to null", () => {
    useSessionExpertStore.getState().bind("s-stale", "deleted-expert");
    expect(resolveSessionCapabilityContext("s-stale").expert).toBeNull();
  });
});

describe("resolveCapabilityContext 内置模板解析", () => {
  test("global selection of a built-in expert resolves (composer 菜单可选内置)", () => {
    const builtin = BUILTIN_EXPERT_TEMPLATES[2];
    useComposerCapabilityStore.getState().setExpert(builtin.id);
    expect(resolveCapabilityContext().expert?.name).toBe(builtin.name);
  });
});
