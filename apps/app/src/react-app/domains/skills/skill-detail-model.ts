/**
 * 技能详情投影（纯逻辑，可测）：把磁盘上的 SKILL.md 解析成详情弹窗要展示的
 * 元数据与「能做什么」列表。
 *
 * 关键约束：**只渲染文件里真实存在的键**。仓库里 buildSkillMarkdown 目前只写
 * name/description，因此多数已安装技能只会显示这两项；category/version/author
 * 出现在真正带这些字段的技能上（例如从外部导入的 SKILL.md）。不补任何占位值，
 * 也不显示下载量 / 星标 / 使用量（见 apps/app/tests/no-invented-metrics.test.ts）。
 */

export type SkillFrontmatterKey = "name" | "description" | "version" | "author" | "category" | "license" | "compatibility";

/** frontmatter 中按此顺序展示；未出现的键不占位。 */
const DISPLAY_ORDER: SkillFrontmatterKey[] = [
  "name",
  "category",
  "version",
  "author",
  "license",
  "compatibility",
];

const LABELS: Record<SkillFrontmatterKey, { zh: string; en: string }> = {
  name: { zh: "名称", en: "name" },
  description: { zh: "说明", en: "description" },
  version: { zh: "版本", en: "version" },
  author: { zh: "作者", en: "author" },
  category: { zh: "分类", en: "category" },
  license: { zh: "许可", en: "license" },
  compatibility: { zh: "兼容性", en: "compatibility" },
};

export type SkillMetaField = {
  key: SkillFrontmatterKey;
  value: string;
};

/** frontmatter 键的展示名（技能目录内容目前为中文，标签随页面语言切换）。 */
export function skillFieldLabel(key: SkillFrontmatterKey, locale: "zh" | "en"): string {
  return LABELS[key][locale];
}

export type SkillDetailModel = {
  /** frontmatter 里真实存在、且有非空值的元数据字段。 */
  fields: SkillMetaField[];
  /** 「技能能做什么」：正文里的 `## ` 小节标题；没有小节时回落到首段。 */
  capabilities: string[];
  /** 去掉 frontmatter 后的正文，供原文视图使用。 */
  body: string;
};

/** 解析 `---\nkey: value\n---` frontmatter；无 frontmatter 时返回空对象。 */
export function parseSkillFrontmatter(markdown: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!match) return {};
  const result: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    // 只取顶层标量键值；数组与嵌套结构（skills: / - item）不在详情里展示。
    if (/^\s/.test(line)) continue;
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    if (key && value) result[key] = value;
  }
  return result;
}

/** 去掉 frontmatter，返回正文。 */
export function stripSkillFrontmatter(markdown: string): string {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\s?/, "").trim();
}

function secondLevelHeadings(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((line) => /^##\s+(.+?)\s*$/.exec(line)?.[1]?.trim())
    .filter((heading): heading is string => Boolean(heading));
}

function firstParagraph(body: string): string[] {
  const paragraph = body
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.replace(/^#+\s*/, "").trim())
    .find((block) => block.length > 0);
  return paragraph ? [paragraph] : [];
}

/**
 * 组装详情视图模型。`fallback` 用于技能尚未安装、只能从目录条目取元数据时。
 */
export function buildSkillDetailModel(
  markdown: string,
  fallback?: { name: string; description: string },
): SkillDetailModel {
  const frontmatter = parseSkillFrontmatter(markdown);
  if (!frontmatter.name && fallback) frontmatter.name = fallback.name;
  if (!frontmatter.description && fallback) frontmatter.description = fallback.description;

  const fields: SkillMetaField[] = [];
  for (const key of DISPLAY_ORDER) {
    const value = frontmatter[key];
    if (!value) continue;
    fields.push({ key, value });
  }

  const body = stripSkillFrontmatter(markdown);
  const headings = secondLevelHeadings(body);

  return {
    fields,
    capabilities: headings.length > 0 ? headings : firstParagraph(body),
    body,
  };
}
