/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useState } from "react";

import { installSkillTemplate, listLocalSkills, uninstallSkill } from "@/app/lib/desktop";
import { isDesktopRuntime } from "@/app/lib/runtime-env";
import { mergedInstalledNames, useSkillInstallStore } from "./skill-install-store";
import { buildSkillMarkdown, SKILL_CATALOG, type SkillEntry } from "./skill-catalog";

export type InstalledSkillsState = {
  /** 已安装技能名（桥接 + 本地镜像的并集）。 */
  installedSet: ReadonlySet<string>;
  /** 磁盘上存在但不在精选目录里的技能名。 */
  importedNames: ReadonlySet<string>;
  installedCount: number;
  busyName: string | null;
  actionError: string | null;
  canInstall: boolean;
  install: (entry: SkillEntry) => Promise<void>;
  uninstall: (entry: SkillEntry) => Promise<void>;
  refresh: () => Promise<void>;
};

/**
 * 技能安装态：桌面端读写工作区 .opencode/skills，非桌面端仅维护本地镜像。
 * 供技能页头部（我安装的 N / 添加技能）与内容网格共享同一份真实状态。
 */
export function useInstalledSkills(workspaceRoot?: string): InstalledSkillsState {
  const [installedNames, setInstalledNames] = useState<ReadonlySet<string>>(new Set());
  const [importedNames, setImportedNames] = useState<ReadonlySet<string>>(new Set());
  const [busyName, setBusyName] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const installedMap = useSkillInstallStore((s) => s.installed);
  const markInstalled = useSkillInstallStore((s) => s.markInstalled);
  const markUninstalled = useSkillInstallStore((s) => s.markUninstalled);

  const canInstall = isDesktopRuntime() && Boolean(workspaceRoot?.trim());
  const catalogNames = useMemo(() => new Set(SKILL_CATALOG.map((s) => s.name)), []);

  const refresh = useCallback(async () => {
    const root = workspaceRoot?.trim();
    if (!isDesktopRuntime() || !root) {
      setInstalledNames(new Set());
      setImportedNames(new Set());
      return;
    }
    try {
      const cards = await listLocalSkills(root);
      const names = cards.map((card) => card.name);
      setInstalledNames(new Set(names));
      setImportedNames(new Set(names.filter((name) => !catalogNames.has(name))));
    } catch {
      setInstalledNames(new Set());
      setImportedNames(new Set());
    }
  }, [workspaceRoot, catalogNames]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const install = useCallback(async (entry: SkillEntry) => {
    if (busyName) return;
    const root = workspaceRoot?.trim();
    setBusyName(entry.name);
    setActionError(null);
    try {
      if (root && isDesktopRuntime()) {
        const result = (await installSkillTemplate(root, entry.name, buildSkillMarkdown(entry), {
          overwrite: false,
        })) as { ok: boolean; stdout: string; stderr: string };
        if (!result.ok && !/already exists/i.test(result.stderr)) {
          setActionError(result.stderr || result.stdout || "安装失败，请重试。");
        }
      }
      markInstalled(entry.name);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "安装失败，请重试。");
    } finally {
      setBusyName(null);
      await refresh();
    }
  }, [busyName, workspaceRoot, refresh, markInstalled]);

  const uninstall = useCallback(async (entry: SkillEntry) => {
    if (busyName) return;
    const root = workspaceRoot?.trim();
    setBusyName(entry.name);
    setActionError(null);
    try {
      if (root && isDesktopRuntime()) {
        await uninstallSkill(root, entry.name);
      }
      markUninstalled(entry.name);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "卸载失败，请重试。");
    } finally {
      setBusyName(null);
      await refresh();
    }
  }, [busyName, workspaceRoot, refresh, markUninstalled]);

  const installedSet = useMemo(() => mergedInstalledNames(installedNames), [installedNames]);

  return {
    installedSet,
    importedNames,
    installedCount: installedSet.size,
    busyName,
    actionError,
    canInstall,
    install,
    uninstall,
    refresh,
  };
}
