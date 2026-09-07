/**
 * 技能详情投影的诚实性测试：详情里只允许出现 SKILL.md 真实写着的键，
 * 缺失的字段必须整行消失，而不是被填成占位值。
 */
import { describe, expect, test } from "bun:test";

import {
  buildSkillDetailModel,
  parseSkillFrontmatter,
  skillFieldLabel,
  stripSkillFrontmatter,
  type SkillFrontmatterKey,
} from "../src/react-app/domains/skills/skill-detail-model";

const FULL = [
  "---",
  "name: 公众号复盘",
  "description: 把一周的推文数据整理成可执行的复盘结论",
  "version: 1.2.0",
  'author: "OpenWork"',
  "category: 内容",
  "license: MIT",
  "compatibility: opencode >= 0.4",
  "metadata:",
  "  internal: nested-value-should-be-ignored",
  "skills:",
  "- item-a",
  "---",
  "",
  "# 公众号复盘",
  "",
  "先说结论：这个技能做三件事。",
  "",
  "## 拉取数据",
  "",
  "读取后台导出的 CSV。",
  "",
  "## 找出异常",
  "",
  "对比上周同期。",
  "",
  "## 输出复盘",
  "",
  "写成一份可以直接发的稿子。",
].join("\n");

const MINIMAL = ["---", "name: 周报", "description: 生成本周进展", "---", "", "把散在各处的进展汇总成一份周报。", ""].join("\n");

describe("parseSkillFrontmatter", () => {
  test("取顶层标量键值，去掉包裹引号", () => {
    const parsed = parseSkillFrontmatter(FULL);
    expect(parsed["name"]).toBe("公众号复盘");
    expect(parsed["version"]).toBe("1.2.0");
    expect(parsed["author"]).toBe("OpenWork");
    expect(parsed["category"]).toBe("内容");
  });

  test("嵌套结构与数组条目不进详情", () => {
    const parsed = parseSkillFrontmatter(FULL);
    expect(parsed["metadata"]).toBeUndefined();
    expect(parsed["internal"]).toBeUndefined();
    expect(parsed["skills"]).toBeUndefined();
    expect(Object.values(parsed).some((value) => value.includes("nested"))).toBe(false);
  });

  test("没有 frontmatter 时返回空对象，不抛错", () => {
    expect(parseSkillFrontmatter("# 只有正文")).toEqual({});
    expect(parseSkillFrontmatter("")).toEqual({});
  });

  test("空值与无冒号行都跳过（不产出空字段）", () => {
    const parsed = parseSkillFrontmatter(["---", "name: ", "description: 有值", "garbage", "---", "", "正文"].join("\n"));
    expect(parsed["name"]).toBeUndefined();
    expect(parsed["description"]).toBe("有值");
  });

  test("容忍 CRLF 换行", () => {
    const parsed = parseSkillFrontmatter("---\r\nname: crlf\r\n---\r\n\r\n正文");
    expect(parsed["name"]).toBe("crlf");
  });
});

describe("stripSkillFrontmatter", () => {
  test("去掉元数据块，保留正文", () => {
    const body = stripSkillFrontmatter(FULL);
    expect(body.startsWith("# 公众号复盘")).toBe(true);
    expect(body).not.toContain("version: 1.2.0");
  });

  test("无 frontmatter 时原文返回", () => {
    expect(stripSkillFrontmatter("just body")).toBe("just body");
  });
});

describe("buildSkillDetailModel", () => {
  test("只渲染文件里真实存在的键，顺序稳定", () => {
    const model = buildSkillDetailModel(FULL);
    expect(model.fields.map((field) => field.key)).toEqual<SkillFrontmatterKey[]>([
      "name",
      "category",
      "version",
      "author",
      "license",
      "compatibility",
    ]);
  });

  test("缺失的元数据不占位：最小 SKILL.md 只显示 name", () => {
    const model = buildSkillDetailModel(MINIMAL);
    expect(model.fields.map((field) => field.key)).toEqual(["name"]);
    expect(model.fields.find((field) => field.key === "version")).toBeUndefined();
    expect(model.fields.find((field) => field.key === "author")).toBeUndefined();
  });

  test("正文小节按顺序成为「能做什么」，不含 # 号", () => {
    const model = buildSkillDetailModel(FULL);
    expect(model.capabilities).toEqual(["拉取数据", "找出异常", "输出复盘"]);
  });

  test("没有小节时回落到首段，而不是编造能力清单", () => {
    const model = buildSkillDetailModel(MINIMAL);
    expect(model.capabilities).toEqual(["把散在各处的进展汇总成一份周报。"]);
  });

  test("fallback 只在 frontmatter 缺失时补真实目录信息", () => {
    const model = buildSkillDetailModel(MINIMAL, { name: "覆盖名", description: "覆盖说明" });
    expect(model.fields[0]?.value).toBe("周报");
    const fromFallback = buildSkillDetailModel("---\n---\n\n正文", { name: "目录名", description: "目录说明" });
    expect(fromFallback.fields.map((field) => field.value)).toEqual(["目录名"]);
  });

  test("空输入产出空模型（详情弹窗据此显示「没有可读详情」）", () => {
    const model = buildSkillDetailModel("");
    expect(model.fields).toEqual([]);
    expect(model.capabilities).toEqual([]);
    expect(model.body).toBe("");
  });

  test("body 与 frontmatter 分离，原文视图不会漏出元数据", () => {
    const model = buildSkillDetailModel(FULL);
    expect(model.body).not.toContain("---");
    expect(model.body).toContain("## 输出复盘");
  });
});

describe("skillFieldLabel", () => {
  test("每个受支持的键在两种语言里都有标签", () => {
    const keys: SkillFrontmatterKey[] = [
      "name",
      "description",
      "version",
      "author",
      "category",
      "license",
      "compatibility",
    ];
    for (const key of keys) {
      expect(skillFieldLabel(key, "zh").length).toBeGreaterThan(0);
      expect(skillFieldLabel(key, "en").length).toBeGreaterThan(0);
      expect(skillFieldLabel(key, "zh")).not.toBe(skillFieldLabel(key, "en"));
    }
    expect(skillFieldLabel("version", "zh")).toBe("版本");
    expect(skillFieldLabel("version", "en")).toBe("version");
  });
});
