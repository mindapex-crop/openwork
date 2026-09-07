/** @jsxImportSource react */
import { AutomationBuilder } from "../browser/automation-builder";

import { pickMarketplaceDict } from "./marketplace-dict";

/**
 * 浏览器自动化构建器：真实功能，但从能力页的 pill 标签行里移出 —— 能力页对标的是
 * WorkBuddy 的「专家 · 技能 · 连接器」三块，浏览器自动化挂在页头 `⋯` 溢出菜单下。
 */
export function BrowserAutomationPage() {
  const dict = pickMarketplaceDict();
  return (
    <div className="flex h-full flex-col gap-2 px-4 pb-4 pt-3">
      <div>
        <h1 className="font-heading text-lg font-medium">{dict["marketplace.browser.title"]}</h1>
        <p className="mt-1 text-sm text-dls-secondary">{dict["marketplace.browser.subtitle"]}</p>
      </div>
      <div className="min-h-[500px] flex-1">
        <AutomationBuilder />
      </div>
    </div>
  );
}
