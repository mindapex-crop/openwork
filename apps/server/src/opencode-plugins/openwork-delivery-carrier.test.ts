import { describe, expect, test } from "bun:test";

import { OpenWorkExtensionsPreview } from "./openwork-extensions-preview.js";
import { deliveryCarrierInstruction } from "./openwork-delivery-carrier.js";
import { buildOpenworkRuntimeConfigObjectFromSnapshot } from "../openwork-runtime-config.js";

describe("deliveryCarrierInstruction", () => {
  test("assigns each carrier a job", () => {
    const text = deliveryCarrierInstruction();
    for (const carrier of ["Markdown", "HTML", "CSV", "Office", "Images and video"]) {
      expect(text).toContain(carrier);
    }
  });

  test("forbids the shortcuts that fake a deliverable", () => {
    const text = deliveryCarrierInstruction();
    expect(text).toContain("Never replace a chart with a screenshot");
    expect(text).toContain("self-contained file");
    expect(text).toContain("declare it with openwork_present");
  });

  test("is injected into the session system prompt as its own section", async () => {
    const plugin = await OpenWorkExtensionsPreview({});
    const output: { system: string[] } = { system: [] };

    await plugin["experimental.chat.system.transform"]({}, output);

    expect(output.system).toContain(deliveryCarrierInstruction());
  });

  test("the static agent prompt no longer restates a rival copy", () => {
    const agent = buildOpenworkRuntimeConfigObjectFromSnapshot({}).agent as {
      openwork?: { prompt?: string };
    };
    const prompt = agent.openwork?.prompt ?? "";

    expect(prompt).not.toContain("OpenWork Artifacts");
    expect(prompt).toContain("Memory Bank");
  });
});
