import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { desktop } from "@openwork/hosts";
import {
  clickButton,
  createAndSelectWorkspace,
  evalIn,
  go,
  waitFor,
  waitUntilInteractive,
} from "@openwork/behaviors";

const appSpecsEnabled = process.env.OPENWORK_EVAL_APP_SPECS === "1";
const title = appSpecsEnabled
  ? "capability page shows experts, skills, and connectors as one three-tab surface"
  : "marketplace three tabs skipped: set OPENWORK_EVAL_APP_SPECS=1 to opt in";
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

type TabProbe = {
  order: string[];
  active: string | null;
  panel: string | null;
  cards: string[];
  dots: number;
  bodyText: string;
};

/**
 * Read the capability page straight out of the DOM: which pills exist, which one
 * is active, which panel is mounted, which cards rendered, and how many
 * "connected" green dots are on screen.
 */
async function probeTabs(app: Parameters<typeof evalIn>[0]): Promise<TabProbe> {
  const result = await evalIn(app, `(() => {
    const pills = [...document.querySelectorAll('[data-test-id^="marketplace-tab-"]')]
      .map((element) => ({
        id: element.getAttribute('data-test-id').replace('marketplace-tab-', ''),
        active: element.getAttribute('aria-selected') === 'true' || element.dataset.active === 'true',
      }));
    const panel = [...document.querySelectorAll('[data-test-id^="marketplace-panel-"]')]
      .map((element) => element.getAttribute('data-test-id').replace('marketplace-panel-', ''))[0] ?? null;
    const prefix = panel === 'experts' ? 'expert-card-' : panel === 'skills' ? 'skill-card-' : panel === 'connectors' ? 'connector-card-' : '';
    return {
      order: pills.map((pill) => pill.id),
      active: (pills.find((pill) => pill.active) ?? { id: null }).id,
      panel,
      cards: [...document.querySelectorAll('[data-test-id^="' + prefix + '"]')]
        .map((element) => element.getAttribute('data-test-id')),
      dots: document.querySelectorAll('[data-test-id^="' + prefix + '"] [data-slot="marketplace-card-dot"]').length,
      bodyText: document.body.innerText,
    };
  })()`);
  return result as TabProbe;
}

test.skipIf(!appSpecsEnabled)(title, async () => {
  await using app = await desktop({ name: "marketplace-three-tabs" });
  await createAndSelectWorkspace(app, { path: repoRoot });
  await waitUntilInteractive(app);

  // 1. 侧栏只有一个合并入口，点它进能力页（原来三个入口已收敛成一个）。
  const sidebarLabel = await evalIn(app, `(() => {
    const match = [...document.querySelectorAll('button,a')]
      .map((element) => (element.textContent ?? '').trim())
      .find((text) => text.includes('专家') && text.includes('技能') && text.includes('连接器'));
    return match ?? null;
  })()`);
  expect(typeof sidebarLabel, "侧栏应出现「专家·技能·连接器」这一个合并入口").toBe("string");

  await go(app, "/marketplace");
  await waitFor(app, `Boolean(document.querySelector('[data-test-id="marketplace-panel-experts"]'))`, {
    label: "capability page mounted on the experts tab",
  });

  // 2. pill 顺序就是 WorkBuddy 的顺序，默认落在专家，且面板与之一致。
  const experts = await probeTabs(app);
  expect(experts.order).toEqual(["experts", "skills", "connectors"]);
  expect(experts.panel).toBe("experts");
  expect(experts.cards.length, "专家 tab 必须渲染真实专家卡").toBeGreaterThan(0);
  // 精选场景只按服务端真给的 category 分组，所以组名一定出现在目录分类里。
  const scenarioNames = await evalIn(app, `(() => [...document.querySelectorAll('[data-test-id^="expert-scenario-"]')]
    .map((element) => element.getAttribute('data-test-id').replace('expert-scenario-', '')))()`);
  for (const name of scenarioNames as string[]) {
    expect(["企业", "日常", "学习", "效率", "自媒体", "电商", "其他"]).toContain(name);
  }

  // 3. 没有连接任何东西的工作区里，连接器 tab 不能自己亮绿点。
  await clickButton(app, "连接器");
  await waitFor(app, `Boolean(document.querySelector('[data-test-id="connector-card-notion"]'))`, {
    label: "connectors tab rendered the catalog",
  });
  const connectors = await probeTabs(app);
  expect(connectors.panel).toBe("connectors");
  expect(connectors.cards).toContain("connector-card-notion");
  expect(connectors.cards).toContain("connector-card-feishu");
  expect(connectors.dots, "未连接状态下不允许出现任何绿点").toBe(0);
  // 服务端没有适配器的平台必须老实说「暂不支持」，而不是给一个点了没反应的 +。
  expect(connectors.bodyText).toContain("暂不支持");

  // 4. 技能 tab 有真实卡片与「我安装的 / 添加技能」头部动作。
  await clickButton(app, "技能");
  await waitFor(app, `Boolean(document.querySelector('[data-test-id^="skill-card-"]'))`, {
    label: "skills tab rendered skill cards",
  });
  const skills = await probeTabs(app);
  expect(skills.panel).toBe("skills");
  expect(skills.cards.length).toBeGreaterThan(0);
  const headerActions = await evalIn(app, `(() => [...document.querySelectorAll('[data-test-id^="marketplace-action-"]')]
    .map((element) => element.getAttribute('data-test-id')))()`);
  expect(headerActions).toContain("marketplace-action-installed-skills");
  expect(headerActions).toContain("marketplace-action-add-skill");

  // 5. 深链 /connectors 仍然有效，并且收敛到同一个页面的连接器 tab。
  await go(app, "/connectors");
  await waitFor(app, `Boolean(document.querySelector('[data-test-id="connector-card-notion"]'))`, {
    label: "deep link preselects the connectors tab",
  });
  const deepLinked = await probeTabs(app);
  expect(deepLinked.panel).toBe("connectors");
});
