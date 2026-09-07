import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deleteSkill, listDisabledSkillNames, listSkills, setSkillEnabled } from "./skills.js";
import { exists } from "./utils.js";

let workspace: string;

async function writeSkill(dir: string, name: string) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Test skill ${name}\n---\n\nBody\n`, "utf8");
}

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "openwork-skills-"));
  await mkdir(join(workspace, ".git"), { recursive: true });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe("deleteSkill", () => {
  test("deletes a flat skill", async () => {
    const dir = join(workspace, ".opencode", "skills", "flat-skill");
    await writeSkill(dir, "flat-skill");
    await deleteSkill(workspace, "flat-skill");
    expect(await exists(dir)).toBe(false);
  });

  test("deletes a plugin-namespaced (nested) skill", async () => {
    // Marketplace plugin bundles install skills under skills/<plugin>/<name>/
    const dir = join(workspace, ".opencode", "skills", "bio-research-plugin", "instrument-data-to-allotrope");
    await writeSkill(dir, "instrument-data-to-allotrope");

    const listed = await listSkills(workspace, false);
    expect(listed.map((s) => s.name)).toContain("instrument-data-to-allotrope");

    await deleteSkill(workspace, "instrument-data-to-allotrope");
    expect(await exists(dir)).toBe(false);
  });

  test("404s for unknown skills", async () => {
    await expect(deleteSkill(workspace, "does-not-exist")).rejects.toThrow("Skill not found");
  });
});

function skillsPath(...segments: string[]): string {
  return join(workspace, ".opencode", "skills", ...segments);
}

function skillFile(name: string): string {
  return skillsPath(name, "SKILL.md");
}

describe("setSkillEnabled", () => {
  test("禁用把目录移进 .disabled/，启用再移回来", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    const disabled = await setSkillEnabled(workspace, "alpha", false);
    expect(disabled).toMatchObject({ name: "alpha", enabled: false, changed: true });
    expect(disabled.path).toBe(skillsPath(".disabled", "alpha"));
    expect(await exists(skillsPath("alpha"))).toBe(false);
    expect(await exists(skillsPath(".disabled", "alpha", "SKILL.md"))).toBe(true);

    const enabled = await setSkillEnabled(workspace, "alpha", true);
    expect(enabled).toMatchObject({ name: "alpha", enabled: true, changed: true });
    expect(await exists(skillFile("alpha"))).toBe(true);
    expect(await exists(skillsPath(".disabled", "alpha"))).toBe(false);
  });

  test("禁用后技能从 listSkills 消失，启用后回来", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    await writeSkill(skillsPath("beta"), "beta");
    expect((await listSkills(workspace, false)).map((s) => s.name).sort()).toEqual(["alpha", "beta"]);

    await setSkillEnabled(workspace, "alpha", false);
    const afterDisable = (await listSkills(workspace, false)).map((s) => s.name);
    expect(afterDisable).not.toContain("alpha");
    expect(afterDisable).toContain("beta");
    expect(await listDisabledSkillNames(workspace)).toEqual(["alpha"]);

    await setSkillEnabled(workspace, "alpha", true);
    expect((await listSkills(workspace, false)).map((s) => s.name)).toContain("alpha");
    expect(await listDisabledSkillNames(workspace)).toEqual([]);
  });

  test("幂等：重复设置同一状态成功且不动目录", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    const first = await setSkillEnabled(workspace, "alpha", false);
    expect(first.changed).toBe(true);
    const second = await setSkillEnabled(workspace, "alpha", false);
    expect(second.changed).toBe(false);
    expect(second.path).toBe(first.path);
    // 不会套娃出 .disabled/.disabled
    expect(await exists(skillsPath(".disabled", ".disabled"))).toBe(false);

    await setSkillEnabled(workspace, "alpha", true);
    const noopEnable = await setSkillEnabled(workspace, "alpha", true);
    expect(noopEnable.changed).toBe(false);
    expect(await exists(skillFile("alpha"))).toBe(true);
  });

  test("拒绝任何可能逃出 skills 目录的名字", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    const escaping = ["../alpha", "..", "../", "a/b", "a\\b", ".disabled", ".", "./alpha", ""];
    for (const name of escaping) {
      await expect(setSkillEnabled(workspace, name, false)).rejects.toThrow(
        "Skill name must be a single path segment",
      );
      await expect(setSkillEnabled(workspace, name, true)).rejects.toThrow(
        "Skill name must be a single path segment",
      );
    }
    // 攻击失败后原技能仍在原处
    expect(await exists(skillFile("alpha"))).toBe(true);
  });

  test("未知技能返回 404", async () => {
    await expect(setSkillEnabled(workspace, "missing-skill", false)).rejects.toThrow("Skill not found");
    await expect(setSkillEnabled(workspace, "missing-skill", true)).rejects.toThrow("Skill not found");
  });

  test("支持插件命名空间的嵌套布局与按域分组的 .disabled", async () => {
    const nested = skillsPath("bio-research-plugin", "instrument-data-to-allotrope");
    await writeSkill(nested, "instrument-data-to-allotrope");

    expect((await listSkills(workspace, false)).map((s) => s.name)).toContain("instrument-data-to-allotrope");
    const result = await setSkillEnabled(workspace, "instrument-data-to-allotrope", false);
    expect(result.path).toBe(
      skillsPath("bio-research-plugin", ".disabled", "instrument-data-to-allotrope"),
    );
    expect((await listSkills(workspace, false)).map((s) => s.name)).not.toContain(
      "instrument-data-to-allotrope",
    );
    expect(await listDisabledSkillNames(workspace)).toEqual(["instrument-data-to-allotrope"]);

    await setSkillEnabled(workspace, "instrument-data-to-allotrope", true);
    expect(await exists(join(nested, "SKILL.md"))).toBe(true);
  });

  test("已禁用的技能仍然可以删除", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    await setSkillEnabled(workspace, "alpha", false);
    const deleted = await deleteSkill(workspace, "alpha");
    expect(deleted.path).toBe(skillsPath(".disabled", "alpha"));
    expect(await exists(skillsPath(".disabled", "alpha"))).toBe(false);
  });

  test("禁用残留副本会被当前启用态替换", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    await writeSkill(skillsPath(".disabled", "alpha"), "alpha");
    const result = await setSkillEnabled(workspace, "alpha", false);
    expect(result.changed).toBe(true);
    expect(await exists(skillFile("alpha"))).toBe(false);
    expect(await exists(skillsPath(".disabled", "alpha", "SKILL.md"))).toBe(true);
  });

  test("禁用后 skills 目录只剩 .disabled 容器，不留技能副本", async () => {
    await writeSkill(skillsPath("alpha"), "alpha");
    await setSkillEnabled(workspace, "alpha", false);
    const entries = await readdir(skillsPath());
    expect(entries).toEqual([".disabled"]);
  });
});
