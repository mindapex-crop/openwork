/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { listLocalSkills } from "@/app/lib/desktop";
import { isDesktopRuntime } from "@/app/lib/runtime-env";

import { mergedInstalledNames, useSkillInstallStore } from "../skills/skill-install-store";
import { resolveManagedConnection, type ManagedConnectionTarget } from "../connections/managed-oauth-connect";
import type { InstalledSkillState } from "./marketplace-tab-props";
import { SKILL_LIBRARY } from "./marketplace-projections";

/**
 * 工作区里真实存在的技能：磁盘（桌面端 listLocalSkills）与安装记录 store 取并集，
 * 否则 web/headless 没有桥接时角标会永远是 0。页面壳持有它，既喂给技能 tab 的
 * 安装态，也喂给头部「我安装的 N」，两处不会各读一次盘。
 *
 * 「已停用」只有本机 server 看得见：listSkills 会跳过 `.disabled/`，所以禁用态由
 * 同一份列表的 `disabled` 字段透出，开关也打它的 PATCH 路由（真移动目录）。
 * 目标解析复用 connections 侧的 resolveManagedConnection —— 两个面要的是同一个答案
 * （哪台本机 server、哪个可写工作区），拿不到就报不可切换，绝不猜一个工作区。
 */
export function useInstalledSkills(workspaceRoot?: string): InstalledSkillState {
  const [diskNames, setDiskNames] = useState<ReadonlySet<string>>(new Set());
  const [disabledNames, setDisabledNames] = useState<ReadonlySet<string>>(new Set());
  const [canToggle, setCanToggle] = useState(false);
  const installedMap = useSkillInstallStore((state) => state.installed);
  const targetRef = useRef<ManagedConnectionTarget | null>(null);

  const refresh = useCallback(async () => {
    const root = workspaceRoot?.trim();
    if (!isDesktopRuntime() || !root) {
      targetRef.current = null;
      setDiskNames(new Set());
      setDisabledNames(new Set());
      setCanToggle(false);
      return;
    }
    try {
      const cards = await listLocalSkills(root);
      setDiskNames(new Set(cards.map((card) => card.name)));
    } catch {
      setDiskNames(new Set());
    }

    const target = await resolveManagedConnection();
    targetRef.current = target;
    if (!target.ok) {
      setDisabledNames(new Set());
      setCanToggle(false);
      return;
    }
    const listing = await target.client.listSkills(target.workspaceId).catch(() => null);
    setDisabledNames(new Set(listing?.disabled ?? []));
    setCanToggle(listing !== null);
  }, [workspaceRoot]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 停用态的技能仍然是「我安装的」，只是当前不参与推理。
  const names = useMemo(() => {
    const merged = new Set(mergedInstalledNames(diskNames));
    for (const name of disabledNames) merged.add(name);
    return merged;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diskNames, disabledNames, installedMap]);

  const catalogNames = useMemo(() => new Set(SKILL_LIBRARY.map((entry) => entry.name)), []);
  const importedNames = useMemo(() => {
    const result = new Set([...diskNames].filter((name) => !catalogNames.has(name)));
    for (const name of disabledNames) {
      if (!catalogNames.has(name)) result.add(name);
    }
    return result;
  }, [diskNames, disabledNames, catalogNames]);

  const setEnabled = useCallback(async (name: string, enabled: boolean) => {
    const target = targetRef.current;
    if (!target || !target.ok) return false;
    try {
      await target.client.setSkillEnabled(target.workspaceId, name, enabled);
    } catch {
      return false;
    }
    await refresh();
    return true;
  }, [refresh]);

  return { names, importedNames, disabledNames, canToggle, setEnabled, refresh };
}
