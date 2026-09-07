import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startServer } from "./server.js";
import type { ServerConfig } from "./types.js";

type Served = { port: number; stop: (closeActiveConnections?: boolean) => void | Promise<void> };

const stops: Array<() => void | Promise<void>> = [];
const roots: string[] = [];

afterEach(async () => {
  while (stops.length) await stops.pop()?.();
  while (roots.length) await rm(roots.pop()!, { recursive: true, force: true });
});

/**
 * A generated site keeps its scripts and styles beside the HTML, so the preview
 * has to serve that directory rather than a lone blob. secret.txt sits one level
 * up to prove the capability URL cannot walk out of the preview root.
 */
async function createSiteWorkspaceRoot() {
  const root = await mkdtemp(join(tmpdir(), "openwork-site-preview-"));
  roots.push(root);
  await mkdir(join(root, "site"), { recursive: true });
  await writeFile(join(root, "site", "index.html"), "<!doctype html><title>Q3</title><script src=\"./app.js\"></script>", "utf8");
  await writeFile(join(root, "site", "app.js"), "document.title = \"q3\";\n", "utf8");
  await writeFile(join(root, "site", ".env"), "OPENWORK_TEST_SECRET=do-not-serve\n", "utf8");
  await writeFile(join(root, "secret.txt"), "outside the preview root\n", "utf8");
  await writeFile(join(root, "notes.md"), "# notes\n", "utf8");
  return root;
}

async function startOpenworkServer(workspaceRoot: string, corsOrigins = ["*"]) {
  const config: ServerConfig = {
    host: "127.0.0.1",
    port: 0,
    token: "owt_test_token",
    hostToken: "owt_host_token",
    approval: { mode: "auto", timeoutMs: 1000 },
    corsOrigins,
    workspaces: [{ id: "ws_1", name: "Workspace", path: workspaceRoot, preset: "starter", workspaceType: "local" }],
    authorizedRoots: [workspaceRoot],
    readOnly: false,
    startedAt: Date.now(),
    tokenSource: "cli",
    hostTokenSource: "cli",
    logFormat: "pretty",
    logRequests: false,
  };
  const server = await startServer(config) as Served;
  stops.push(() => server.stop(true));
  return { base: `http://127.0.0.1:${server.port}`, token: config.token };
}

async function issuePreview(input: { base: string; token: string; path: string }) {
  return fetch(`${input.base}/workspace/ws_1/site-preview`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ path: input.path }),
  });
}

describe("workspace site preview", () => {
  test("serves the entry HTML and its sibling assets", async () => {
    const root = await createSiteWorkspaceRoot();
    const { base, token } = await startOpenworkServer(root);

    const issued = await issuePreview({ base, token, path: "site/index.html" });
    expect(issued.status).toBe(200);
    const preview = await issued.json() as { url: string; entry: string; expiresAt: number };
    expect(preview.entry).toBe("site/index.html");
    expect(preview.expiresAt).toBeGreaterThan(Date.now());

    const page = await fetch(`${base}${preview.url}`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(page.headers.get("content-security-policy")).toBe("sandbox allow-scripts");
    expect(await page.text()).toContain("app.js");

    const assetUrl = `${preview.url.slice(0, preview.url.lastIndexOf("/") + 1)}app.js`;
    const asset = await fetch(`${base}${assetUrl}`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toContain("javascript");
    expect(await asset.text()).toContain("document.title");
  });

  test("keeps a preview inside its own directory", async () => {
    const root = await createSiteWorkspaceRoot();
    const { base, token } = await startOpenworkServer(root);
    const preview = await (await issuePreview({ base, token, path: "site/index.html" })).json() as { url: string };
    const rootPath = preview.url.slice(0, preview.url.lastIndexOf("/"));

    for (const path of [
      `${rootPath}/../secret.txt`,
      `${rootPath}/%2e%2e/secret.txt`,
      `${rootPath}/%2e%2e%2f%2e%2e/secret.txt`,
      `${rootPath}/.env`,
      `${rootPath}/site/.env`,
      `${rootPath}/`,
      `${rootPath}/site`,
    ]) {
      const response = await fetch(`${base}${path}`);
      expect(response.status).toBe(404);
      const body = await response.text();
      expect(body).not.toContain("do-not-serve");
      expect(body).not.toContain("outside the preview root");
    }
  });

  test("rejects paths that are not an existing HTML file in the workspace", async () => {
    const root = await createSiteWorkspaceRoot();
    const { base, token } = await startOpenworkServer(root);

    const markdown = await issuePreview({ base, token, path: "notes.md" });
    expect(markdown.status).toBe(400);
    expect((await markdown.json()).code).toBe("site_preview_needs_html");

    const missing = await issuePreview({ base, token, path: "site/nope.html" });
    expect(missing.status).toBe(404);

    const escaping = await issuePreview({ base, token, path: join(root, "..", "elsewhere.html") });
    expect(escaping.status).toBe(400);

    const unauthorized = await fetch(`${base}/workspace/ws_1/site-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: "site/index.html" }),
    });
    expect(unauthorized.status).toBe(401);
  });

  test("revokes a preview and refuses unknown tokens", async () => {
    const root = await createSiteWorkspaceRoot();
    const { base, token } = await startOpenworkServer(root);
    const preview = await (await issuePreview({ base, token, path: "site/index.html" })).json() as { url: string };

    expect((await fetch(`${base}${preview.url}`)).status).toBe(200);
    const revoked = await fetch(`${base}/workspace/ws_1/site-preview/${preview.url.split("/")[2]}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(revoked.status).toBe(200);
    expect((await revoked.json()).revoked).toBe(true);
    expect((await fetch(`${base}${preview.url}`)).status).toBe(404);
    expect((await fetch(`${base}/site/not-a-real-token/index.html`)).status).toBe(404);
  });

  test("lets a sandboxed preview read its own directory and nothing else", async () => {
    const root = await createSiteWorkspaceRoot();
    const { base, token } = await startOpenworkServer(root, ["http://127.0.0.1:5173"]);
    const preview = await (await issuePreview({ base, token, path: "site/index.html" })).json() as { url: string };

    const opaque = await fetch(`${base}${preview.url}`, { headers: { Origin: "null" } });
    expect(opaque.status).toBe(200);
    expect(opaque.headers.get("access-control-allow-origin")).toBe("null");

    const realOrigin = await fetch(`${base}${preview.url}`, { headers: { Origin: "https://elsewhere.example" } });
    expect(realOrigin.status).toBe(200);
    expect(realOrigin.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("answers HEAD without a body and rejects writes", async () => {
    const root = await createSiteWorkspaceRoot();
    const { base, token } = await startOpenworkServer(root);
    const preview = await (await issuePreview({ base, token, path: "site/index.html" })).json() as { url: string };

    const head = await fetch(`${base}${preview.url}`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toContain("text/html");
    expect(await head.text()).toBe("");

    const write = await fetch(`${base}${preview.url}`, { method: "POST", body: "x" });
    expect(write.status).toBe(405);
  });
});
