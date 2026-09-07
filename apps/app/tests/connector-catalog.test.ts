/**
 * 连接器目录的反造假闸门。
 *
 * 这个文件是整个连接器 tab 唯一可能「说得比做的多」的地方：卡片写 Notion、
 * 点下去却没有后端可连，就是骗人。所以这里逐条要求每个目录条目都能解析到
 * 一条真实存在的后端记录（MCP_QUICK_CONNECT 或 IM_CONNECTOR_DEFINITIONS），
 * 并且不允许出现没有实现的托管扫码接线。
 */
import { describe, expect, test } from "bun:test";

import { getMcpServerName, MCP_QUICK_CONNECT } from "../src/app/constants";
import {
  CONNECTOR_CATALOG,
  CONNECTOR_FILTERS,
  isConnectorAddable,
  isConnectorResolved,
  resolveConnectorImDefinition,
  resolveConnectorMcpEntry,
} from "../src/react-app/domains/connectors/connector-catalog";
import { IM_CONNECTOR_DEFINITIONS } from "../src/react-app/domains/settings/im-connector-store";
import { CONNECTORS_DICT } from "../src/react-app/domains/marketplace/connectors-labels";

describe("连接器目录反造假闸门", () => {
  test("目录非空，且 chip 只列出真实可点的接线（不预置 oauth-hosted）", () => {
    expect(CONNECTOR_CATALOG.length).toBeGreaterThan(0);
    expect(CONNECTOR_FILTERS).toEqual(["all", "mcp-oauth", "mcp-local", "im-webhook"]);
    expect(CONNECTOR_FILTERS).not.toContain("oauth-hosted");
    expect(CONNECTOR_CATALOG.every((entry) => entry.wiring !== "oauth-hosted")).toBe(true);
  });

  test("目录 id 唯一", () => {
    const ids = CONNECTOR_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("mcp-* 条目的 serverName 都能解析到一条真实 MCP_QUICK_CONNECT", () => {
    const mcpEntries = CONNECTOR_CATALOG.filter((entry) => entry.wiring.startsWith("mcp-"));
    expect(mcpEntries.length).toBeGreaterThan(0);
    for (const entry of mcpEntries) {
      const resolved = resolveConnectorMcpEntry(entry);
      expect(resolved, `${entry.id} 必须解析到真实 MCP_QUICK_CONNECT`).toBeDefined();
      expect(entry.serverName).toBe(resolved ? getMcpServerName(resolved) : undefined);
      expect(isConnectorResolved(entry)).toBe(true);
    }
  });

  test("mcp-oauth 条目确实需要且支持授权（远端 URL + oauth），不是嘴上说说", () => {
    for (const entry of CONNECTOR_CATALOG.filter((candidate) => candidate.wiring === "mcp-oauth")) {
      const resolved = resolveConnectorMcpEntry(entry);
      expect(resolved?.oauth, `${entry.id} 必须是 OAuth 端点`).toBe(true);
      expect(resolved?.type).toBe("remote");
      expect(resolved?.url?.startsWith("https://")).toBe(true);
    }
  });

  test("mcp-local 条目不声明需要授权", () => {
    for (const entry of CONNECTOR_CATALOG.filter((candidate) => candidate.wiring === "mcp-local")) {
      const resolved = resolveConnectorMcpEntry(entry);
      expect(resolved?.oauth, `${entry.id} 不该要求授权`).toBe(false);
    }
  });

  test("im-webhook 条目都能解析到真实 IM 平台定义", () => {
    const imEntries = CONNECTOR_CATALOG.filter((entry) => entry.wiring === "im-webhook");
    expect(imEntries.length).toBeGreaterThan(0);
    for (const entry of imEntries) {
      expect(resolveConnectorImDefinition(entry), `${entry.id} 缺少平台定义`).toBeDefined();
      expect(isConnectorResolved(entry)).toBe(true);
    }
    // 目录必须覆盖后端已有的每个机器人平台，不留下设置页能连、能力页看不到的缺口。
    const covered = new Set(imEntries.map((entry) => entry.platform));
    for (const definition of IM_CONNECTOR_DEFINITIONS) {
      expect(covered.has(definition.id), `目录缺少 ${definition.id}`).toBe(true);
    }
  });

  test("没有服务端适配器的平台（discord）标记 unsupported 且不给 +", () => {
    const discord = CONNECTOR_CATALOG.find((entry) => entry.id === "discord");
    expect(discord).toBeDefined();
    if (!discord) return;
    expect(discord.unsupported).toBe(true);
    expect(isConnectorAddable(discord)).toBe(false);
    expect(discord.examples.length).toBe(0);
  });

  test("除 unsupported 外每个条目都可添加，且至少给一条真实可发的示例", () => {
    for (const entry of CONNECTOR_CATALOG) {
      if (entry.unsupported) continue;
      expect(isConnectorAddable(entry), `${entry.id} 不可添加`).toBe(true);
      expect(entry.examples.length, `${entry.id} 缺少示例`).toBeGreaterThan(0);
      for (const example of entry.examples) expect(example.trim().length).toBeGreaterThan(0);
    }
  });

  test("requirement 标注诚实：机器人接线必须说明要先在平台建应用", () => {
    for (const entry of CONNECTOR_CATALOG.filter((candidate) => candidate.wiring === "im-webhook")) {
      expect(entry.requirement, `${entry.id} 必须标注需要平台应用`).toBe("platform-app");
    }
  });

  test("名称与描述在两种语言里都有文案（字典键必须成对）", () => {
    const zhKeys = Object.keys(CONNECTORS_DICT.zh).sort();
    const enKeys = Object.keys(CONNECTORS_DICT.en).sort();
    expect(enKeys).toEqual(zhKeys);
    for (const entry of CONNECTOR_CATALOG) {
      expect(entry.name.trim().length).toBeGreaterThan(0);
      expect(entry.description.trim().length).toBeGreaterThan(0);
    }
  });

  test("图标复用后端目录里的同一份 URL，不在能力页另写一份", () => {
    for (const entry of CONNECTOR_CATALOG.filter((candidate) => candidate.wiring.startsWith("mcp-"))) {
      const resolved = resolveConnectorMcpEntry(entry);
      const knownIcon = resolved?.iconSrc ?? MCP_QUICK_CONNECT.find((item) => item.iconSrc)?.iconSrc;
      expect(knownIcon, `${entry.id} 应能拿到品牌图标`).toBeDefined();
      if (resolved?.iconSrc) expect(entry.iconSrc).toBe(resolved.iconSrc);
    }
  });

  /**
   * 文案必须落在引擎真实能力上：出站通道（`http-chat-channel.ts`）只发一次普通
   * HTTP POST，token 仅作为 `Authorization: Bearer` 头携带，仓库里没有任何加签实现。
   * 钉钉描述曾写「支持加签校验」——那是做不到的承诺，这里钉住不再回来。
   */
  test("描述不得承诺引擎没有的加签/签名校验能力", () => {
    const promisedCapability = /(加签|签名校验|signing secret|signature)/i;
    for (const [locale, dict] of Object.entries(CONNECTORS_DICT)) {
      for (const [key, value] of Object.entries(dict)) {
        if (!/^connector\..*\.description$/.test(key)) continue;
        expect(value, `${locale} / ${key} 承诺了引擎没有的能力`).not.toMatch(promisedCapability);
      }
    }
  });
});
