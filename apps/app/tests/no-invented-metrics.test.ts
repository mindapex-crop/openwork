/**
 * 伪造指标回归防线（对标升级 PR-2）
 *
 * 这几处曾把编造出来的数字渲染给用户：专家使用量 1,828,300、灵感包「N 人用了同款」
 * 的伪随机数、资料库 5 GB 容量条（任务数 × 0.12）、账号菜单「积分 · 2,580」。
 * 它们都没有数据源，接不到真数据就只能删掉控件，所以这里钉住不再回来。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

const sources: Array<{ label: string; file: string }> = [
  { label: "expert detail modal", file: "../src/react-app/domains/experts/expert-detail-modal.tsx" },
  { label: "capability page shell", file: "../src/react-app/domains/marketplace/marketplace-page.tsx" },
  { label: "experts tab", file: "../src/react-app/domains/marketplace/experts-tab.tsx" },
  { label: "skills tab", file: "../src/react-app/domains/marketplace/skills-tab.tsx" },
  { label: "skill detail dialog", file: "../src/react-app/domains/marketplace/skill-detail-dialog.tsx" },
  { label: "connectors tab", file: "../src/react-app/domains/marketplace/connectors-tab.tsx" },
  { label: "connector detail dialog", file: "../src/react-app/domains/marketplace/connector-detail-dialog.tsx" },
  { label: "marketplace projections", file: "../src/react-app/domains/marketplace/marketplace-projections.ts" },
  { label: "connector catalog", file: "../src/react-app/domains/connectors/connector-catalog.ts" },
  { label: "im connector state", file: "../src/react-app/domains/settings/im-connector-state.ts" },
  { label: "inspiration page", file: "../src/react-app/domains/inspiration/inspiration-page.tsx" },
  { label: "project detail panel", file: "../src/react-app/domains/projects/project-detail-panel.tsx" },
  { label: "account status menu", file: "../src/react-app/domains/session/sidebar/account-status-menu.tsx" },
];

function read(file: string): string {
  return readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
}

/**
 * 注释里允许出现「刻意不做 X」这类说明；守卫要看的是会渲染给用户的代码，
 * 所以先把注释抹平（保留行号，方便失败定位），再匹配禁用串。
 */
function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, (_match, prefix: string) => `${prefix}`);
}

function scanOf(label: string): string {
  return withoutComments(sourceOf(label));
}

function sourceOf(label: string): string {
  const entry = sources.find((source) => source.label === label);
  if (!entry) throw new Error(`no source registered for "${label}"`);
  return read(entry.file);
}

const banned = [
  "1828300",
  "次使用",
  "inspiration.actions.useSame",
  "usedGB",
  "capacityPercent",
  "projects.capacity_",
  "积分 ·",
  "成长计划",
];

describe("no invented metrics reach the UI", () => {
  for (const { label } of sources) {
    test(`${label} has no fabricated numbers`, () => {
      const source = scanOf(label);
      const hits = banned.filter((needle) => source.includes(needle));
      expect(hits).toEqual([]);
    });
  }

  // 能力页专属：本轮刻意不做无数据源的指标、库存图与伪造连接身份，
  // 单独一份清单避免污染上面那批无关页面的扫描。
  const capabilityLabels = [
    "capability page shell",
    "experts tab",
    "skills tab",
    "skill detail dialog",
    "connectors tab",
    "connector detail dialog",
    "marketplace projections",
    "connector catalog",
    "im connector state",
  ];

  const capabilityBanned = [
    "unsplash",
    "OpenWork Bot",
    "Demo Team",
    "次使用",
    "下载量",
    "最热",
    "usageCount",
    "downloadCount",
    "rating:",
  ];

  for (const label of capabilityLabels) {
    test(`${label} invents no metric, stock photo, or bot identity`, () => {
      const source = scanOf(label);
      const hits = capabilityBanned.filter((needle) => source.includes(needle));
      expect(hits).toEqual([]);
    });
  }

  test("expert sort modes stay limited to what the server really reports", () => {
    const projections = sourceOf("marketplace projections");
    expect(projections).toContain('"latest"');
    expect(projections).not.toMatch(/byUsage|mostUsed|heat/);
  });

  test("connector status comes only from the server or the IM config", () => {
    const state = sourceOf("im connector state");
    expect(state).toContain("formatSyncTime(config.updatedAt)");
    expect(state).not.toMatch(/workspace:\s*["']/);
  });

  test("inspiration cards derive no usage count from skill/tag counts", () => {
    expect(sourceOf("inspiration page")).not.toMatch(/%\s*900\s*\+\s*100/);
  });

  test("account menu renders credits only from the Den balance", () => {
    const source = sourceOf("account status menu");
    expect(source).toContain("getCreditsBalance");
    expect(source).toMatch(/signedIn && credits/);
  });
});
