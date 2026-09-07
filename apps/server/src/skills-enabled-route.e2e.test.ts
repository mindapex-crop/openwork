/**
 * 技能真实开关的 HTTP 契约（e2e）：
 *
 * PATCH /workspace/:id/skills/:name/enabled  { enabled: boolean }
 *   → 200 { ok, name, enabled, path, changed }
 * GET   /workspace/:id/skills        → { items, disabled }
 *
 * 机制是移动目录：<skillsDir>/<name> ↔ <skillsDir>/.disabled/<name>，
 * 因此禁用后 items 里查不到、磁盘上确实换了位置。
 */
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

async function startOpenworkServer(workspaceRoot: string) {
  const config: ServerConfig = {
    host: "127.0.0.1",
    port: 0,
    token: "owt_test_token",
    hostToken: "owt_host_token",
    approval: { mode: "auto", timeoutMs: 1000 },
    corsOrigins: ["*"],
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

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function createWorkspace() {
  const root = await mkdtemp(join(tmpdir(), "openwork-skill-enabled-"));
  roots.push(root);
  await mkdir(join(root, ".git"), { recursive: true });
  return root;
}

async function installSkill(root: string, name: string): Promise<void> {
  const dir = join(root, ".opencode", "skills", name);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: Enabled-state fixture ${name}\n---\n\nBody\n`,
    "utf8",
  );
}

type SkillsList = { items: Array<{ name: string }>; disabled?: string[] };

async function listSkillsResponse(base: string, token: string): Promise<SkillsList> {
  const response = await fetch(`${base}/workspace/ws_1/skills`, { headers: auth(token) });
  expect(response.status).toBe(200);
  return (await response.json()) as SkillsList;
}

async function setEnabled(
  base: string,
  token: string,
  name: string,
  body: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await fetch(
    `${base}/workspace/ws_1/skills/${encodeURIComponent(name)}/enabled`,
    { method: "PATCH", headers: auth(token), body: JSON.stringify(body) },
  );
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

describe("PATCH /workspace/:id/skills/:name/enabled", () => {
  test("禁用 → items 消失 / disabled 出现 / 目录真的被移动，再启用可逆", async () => {
    const root = await createWorkspace();
    await installSkill(root, "demo-skill");
    const { base, token } = await startOpenworkServer(root);

    const before = await listSkillsResponse(base, token);
    expect(before.items.map((item) => item.name)).toContain("demo-skill");
    expect(before.disabled ?? []).toEqual([]);

    const disabled = await setEnabled(base, token, "demo-skill", { enabled: false });
    expect(disabled.status).toBe(200);
    expect(disabled.json.ok).toBe(true);
    expect(disabled.json.enabled).toBe(false);
    expect(disabled.json.changed).toBe(true);
    expect(disabled.json.path).toBe(join(root, ".opencode", "skills", ".disabled", "demo-skill"));

    const afterDisable = await listSkillsResponse(base, token);
    expect(afterDisable.items.map((item) => item.name)).not.toContain("demo-skill");
    expect(afterDisable.disabled).toEqual(["demo-skill"]);
    expect(await Bun.file(join(root, ".opencode", "skills", "demo-skill", "SKILL.md")).exists()).toBe(false);
    expect(await Bun.file(join(root, ".opencode", "skills", ".disabled", "demo-skill", "SKILL.md")).exists()).toBe(true);

    // 幂等：再次禁用仍然是 200，只是 changed:false
    const repeated = await setEnabled(base, token, "demo-skill", { enabled: false });
    expect(repeated.status).toBe(200);
    expect(repeated.json.changed).toBe(false);

    const enabled = await setEnabled(base, token, "demo-skill", { enabled: true });
    expect(enabled.status).toBe(200);
    expect(enabled.json.changed).toBe(true);
    const afterEnable = await listSkillsResponse(base, token);
    expect(afterEnable.items.map((item) => item.name)).toContain("demo-skill");
    expect(afterEnable.disabled ?? []).toEqual([]);
  });

  test("未知技能返回 404 skill_not_found", async () => {
    const root = await createWorkspace();
    const { base, token } = await startOpenworkServer(root);
    const response = await setEnabled(base, token, "nope-skill", { enabled: false });
    expect(response.status).toBe(404);
    expect(response.json.code).toBe("skill_not_found");
  });

  test("enabled 缺失或类型不对返回 400（不落到磁盘）", async () => {
    const root = await createWorkspace();
    await installSkill(root, "demo-skill");
    const { base, token } = await startOpenworkServer(root);

    for (const body of [{}, { enabled: "yes" }, { enabled: 1 }, { toggled: false }]) {
      const response = await setEnabled(base, token, "demo-skill", body);
      expect(response.status).toBe(400);
      expect(response.json.code).toBe("invalid_payload");
    }
    // 技能没有被移动
    expect(await Bun.file(join(root, ".opencode", "skills", "demo-skill", "SKILL.md")).exists()).toBe(true);
  });

  test("路径穿越名字被拒绝，工作区未被改动", async () => {
    const root = await createWorkspace();
    await installSkill(root, "demo-skill");
    const { base, token } = await startOpenworkServer(root);
    const skillsDir = join(root, ".opencode", "skills");

    // 能穿过 URL 解析、真正进到 handler 的名字：由 assertSkillDirName 拒绝。
    for (const name of ["../demo-skill", "a/b", "a\\b", ".disabled"]) {
      const response = await setEnabled(base, token, name, { enabled: false });
      expect(response.status).toBe(400);
      expect(response.json.code).toBe("invalid_skill_name");
    }
    // ".." 与 "" 在 URL 规范化（dot-segment 折叠）阶段就被消掉，压根匹配不到路由，
    // dispatcher 直接 404 not_found —— 同样是拒绝。
    for (const name of ["..", ""]) {
      const response = await setEnabled(base, token, name, { enabled: false });
      expect(response.status).toBe(404);
      expect(response.json.code).toBe("not_found");
    }

    // 不变量：请求全部失败后，技能仍在原位且仍在列表里。
    expect(await Bun.file(join(skillsDir, "demo-skill", "SKILL.md")).exists()).toBe(true);
    expect(await Bun.file(join(skillsDir, ".disabled")).exists()).toBe(false);
    const listed = await listSkillsResponse(base, token);
    expect(listed.items.map((item) => item.name)).toContain("demo-skill");
    expect(listed.disabled ?? []).toEqual([]);
  });

  test("只读服务器返回 403 read_only", async () => {
    const root = await createWorkspace();
    await installSkill(root, "demo-skill");
    const config: ServerConfig = {
      host: "127.0.0.1",
      port: 0,
      token: "owt_test_token",
      hostToken: "owt_host_token",
      approval: { mode: "auto", timeoutMs: 1000 },
      corsOrigins: ["*"],
      workspaces: [{ id: "ws_1", name: "Workspace", path: root, preset: "starter", workspaceType: "local" }],
      authorizedRoots: [root],
      readOnly: true,
      startedAt: Date.now(),
      tokenSource: "cli",
      hostTokenSource: "cli",
      logFormat: "pretty",
      logRequests: false,
    };
    const server = await startServer(config) as Served;
    stops.push(() => server.stop(true));
    const response = await fetch(
      `http://127.0.0.1:${server.port}/workspace/ws_1/skills/demo-skill/enabled`,
      { method: "PATCH", headers: auth(config.token), body: JSON.stringify({ enabled: false }) },
    );
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe("read_only");
  });
});
