import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as pluginPaths from "./openwork-extensions-plugin-path.js";
import { buildOpenworkRuntimeConfigObjectFromSnapshot } from "./openwork-runtime-config.js";

const here = dirname(fileURLToPath(import.meta.url));
const pluginSourceDir = join(here, "opencode-plugins");
const buildScript = (JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8")) as {
  scripts?: Record<string, string>;
}).scripts?.build ?? "";

/**
 * A plugin module that is never registered is silently dead: its unit tests keep
 * passing against the factory while no session ever loads it. That is how the
 * `openwork:deliver` transform shipped unwired, so every zero-arg path helper is
 * checked against all three surfaces a plugin has to appear on.
 */
function pluginFileNames(): string[] {
  return Object.entries(pluginPaths)
    .filter(([name, value]) => name.endsWith("PluginPath") && typeof value === "function" && value.length === 0)
    .map(([, value]) => basename((value as () => string)()));
}

describe("openwork plugin wiring", () => {
  test("finds the path helpers to audit", () => {
    expect(pluginFileNames()).toContain("openwork-office-generation.ts");
  });

  test("each plugin exists as a source module", () => {
    for (const fileName of pluginFileNames()) {
      expect(existsSync(join(pluginSourceDir, fileName))).toBe(true);
    }
  });

  test("each plugin is registered in the runtime OpenCode config", () => {
    const plugin = buildOpenworkRuntimeConfigObjectFromSnapshot({}).plugin;
    const registeredNames = (Array.isArray(plugin) ? plugin : [])
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => basename(entry));

    for (const fileName of pluginFileNames()) {
      expect(registeredNames).toContain(fileName);
    }
  });

  test("each plugin is bundled by the server build script", () => {
    for (const fileName of pluginFileNames()) {
      expect(buildScript).toContain(`src/opencode-plugins/${fileName}`);
    }
  });
});
