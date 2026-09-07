import { describe, expect, test } from "bun:test";
import type { UIMessage } from "ai";

import { getArtifactsFromMessages } from "../src/lib/artifacts";

function presentMessage(output: unknown): UIMessage {
  return {
    id: "msg_assistant",
    role: "assistant",
    parts: [
      { type: "text", text: "分析完了，结果都在页面里。" },
      {
        type: "dynamic-tool",
        toolName: "openwork_present",
        state: "output-available",
        input: { paths: ["reports/q3.html"] },
        output,
      } as UIMessage["parts"][number],
    ],
  };
}

const DECLARED = JSON.stringify({
  ok: true,
  workspaceId: "ws_1",
  presented: [
    { id: "file:reports/q3.html", kind: "file", value: "reports/q3.html", name: "q3.html", preview: "html", exists: true, size: 4096 },
  ],
  unresolved: [],
});

describe("declared deliverables", () => {
  test("surfaces a deliverable the assistant never named in prose", () => {
    const artifacts = getArtifactsFromMessages([presentMessage(DECLARED)]);

    expect(artifacts.map((artifact) => artifact.path)).toEqual(["reports/q3.html"]);
    expect(artifacts[0]?.type).toBe("html");
  });

  test("ignores declared paths the server did not confirm", () => {
    const output = JSON.stringify({
      ok: false,
      presented: [],
      unresolved: ["reports/q3.pdf"],
    });

    expect(getArtifactsFromMessages([presentMessage(output)])).toEqual([]);
  });

  test("survives a tool result that is not the promised JSON", () => {
    for (const output of ["not json at all", "", "[]", "{\"presented\":\"nope\"}"]) {
      expect(() => getArtifactsFromMessages([presentMessage(output)])).not.toThrow();
      expect(getArtifactsFromMessages([presentMessage(output)])).toEqual([]);
    }
  });
});
