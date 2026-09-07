import { afterEach, describe, expect, test } from "bun:test";

import { OpenWorkExtensionsPreview } from "./openwork-extensions-preview.js";

const originalServerUrl = process.env.OPENWORK_SERVER_URL;
const originalServerToken = process.env.OPENWORK_SERVER_TOKEN;
const stops: Array<() => void> = [];

afterEach(() => {
  while (stops.length) stops.pop()?.();
  if (originalServerUrl === undefined) delete process.env.OPENWORK_SERVER_URL;
  else process.env.OPENWORK_SERVER_URL = originalServerUrl;
  if (originalServerToken === undefined) delete process.env.OPENWORK_SERVER_TOKEN;
  else process.env.OPENWORK_SERVER_TOKEN = originalServerToken;
});

/**
 * Mirrors the shape of POST /workspace/:id/artifacts/resolve. The route's own
 * guarantees (workspace containment, exists flags, preview classes) are proven
 * in src/artifact-files.e2e.test.ts against a real server; this stand-in only
 * lets us assert what the plugin sends and how it reads the answer back.
 */
function startFakeOpenWorkServer(resolvedItems: Array<Record<string, unknown>>) {
  const requests: Array<{ pathname: string; method: string; body?: unknown }> = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const body = request.method === "POST" ? await request.json() : undefined;
      requests.push({ pathname: url.pathname, method: request.method, body });
      if (request.headers.get("authorization") !== "Bearer test-token") {
        return Response.json({ message: "Unauthorized" }, { status: 401 });
      }
      if (url.pathname === "/workspaces") {
        return Response.json({ items: [{ id: "ws_1", name: "Main", path: "/tmp/main" }] });
      }
      if (url.pathname === "/workspace/ws_1/artifacts/resolve") {
        return Response.json({ items: resolvedItems });
      }
      return Response.json({ message: "Not found" }, { status: 404 });
    },
  });
  stops.push(() => server.stop());
  process.env.OPENWORK_SERVER_URL = `http://127.0.0.1:${server.port}`;
  process.env.OPENWORK_SERVER_TOKEN = "test-token";
  return { requests };
}

function existingFile(value: string) {
  return {
    id: `file:${value.toLowerCase()}`,
    kind: "file",
    value,
    name: value.split("/").pop() ?? value,
    preview: "html",
    exists: true,
    size: 1024,
  };
}

function missingFile(value: string) {
  return {
    id: `file:${value.toLowerCase()}`,
    kind: "file",
    value,
    name: value.split("/").pop() ?? value,
    preview: "html",
    exists: false,
  };
}

describe("openwork_present", () => {
  test("declares only the files the server confirms are on disk", async () => {
    const fake = startFakeOpenWorkServer([existingFile("reports/q3.html")]);
    const plugin = await OpenWorkExtensionsPreview({ directory: "/tmp/main" });

    const output = JSON.parse(await plugin.tool.openwork_present.execute({
      paths: ["reports/q3.html"],
    }, { sessionID: "ses_origin" })) as {
      ok: boolean;
      workspaceId: string;
      presented: Array<{ value: string }>;
      unresolved: string[];
    };

    expect(output.ok).toBe(true);
    expect(output.workspaceId).toBe("ws_1");
    expect(output.presented.map((item) => item.value)).toEqual(["reports/q3.html"]);
    expect(output.unresolved).toEqual([]);

    const resolve = fake.requests.find((request) => request.pathname === "/workspace/ws_1/artifacts/resolve");
    expect(resolve?.method).toBe("POST");
    expect(resolve?.body).toEqual({
      targets: [{ kind: "file", value: "reports/q3.html", confidence: 100, reason: "declared" }],
    });
  });

  test("refuses to present a path that was never written", async () => {
    const fake = startFakeOpenWorkServer([existingFile("reports/q3.html"), missingFile("reports/q3.pdf")]);
    const plugin = await OpenWorkExtensionsPreview({ directory: "/tmp/main" });

    const output = JSON.parse(await plugin.tool.openwork_present.execute({
      paths: ["reports/q3.html", "reports/q3.pdf", "reports/never-resolved.csv"],
    }, { sessionID: "ses_origin" })) as {
      ok: boolean;
      presented: Array<{ value: string }>;
      unresolved: string[];
      hint?: string;
    };

    expect(output.ok).toBe(false);
    expect(output.presented.map((item) => item.value)).toEqual(["reports/q3.html"]);
    expect(output.unresolved).toEqual(["reports/q3.pdf", "reports/never-resolved.csv"]);
    expect(output.hint).toContain("Write these files");
    expect(fake.requests.filter((request) => request.pathname === "/workspace/ws_1/artifacts/resolve")).toHaveLength(1);
  });

  test("de-duplicates repeated declarations in one call", async () => {
    const fake = startFakeOpenWorkServer([existingFile("reports/q3.html")]);
    const plugin = await OpenWorkExtensionsPreview({ directory: "/tmp/main" });

    await plugin.tool.openwork_present.execute({
      paths: ["reports/q3.html", "reports/q3.html", "./reports/q3.html"],
    }, { sessionID: "ses_origin" });

    const resolve = fake.requests.find((request) => request.pathname === "/workspace/ws_1/artifacts/resolve");
    const targets = (resolve?.body as { targets: Array<{ value: string }> }).targets;
    expect(targets.map((target) => target.value)).toEqual(["reports/q3.html", "./reports/q3.html"]);
  });

  test("is offered to the agent alongside the other openwork tools", async () => {
    const plugin = await OpenWorkExtensionsPreview({});
    expect(Object.keys(plugin.tool)).toContain("openwork_present");
  });
});
