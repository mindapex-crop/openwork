/**
 * Composer 能力选择状态：「+」菜单里的智能体 / 连接器选中项。
 *
 * 单独成 store 是因为写入方是 composer 菜单、读取方是 session-route 的发送
 * 路径（首条任务框定），两者不在同一组件树。选择是一次性的：首条任务发出后
 * 由发送路径 clear，避免污染后续任务。
 */

import { create } from "zustand";

import { useExpertsStore } from "@/react-app/domains/experts/experts-store";
import { withBuiltinExperts } from "@/react-app/domains/experts/expert-builtin";
import { useSessionExpertStore } from "@/react-app/domains/experts/session-expert-store";
import { IM_CONNECTOR_DEFINITIONS } from "@/react-app/domains/settings/im-connector-store";

import {
  type CapabilityContext,
  type ComposerCapabilities,
  EMPTY_COMPOSER_CAPABILITIES,
} from "./composer-capabilities";

type ComposerCapabilityStore = ComposerCapabilities & {
  setExpert: (expertId: string | null) => void;
  toggleConnector: (connectorId: string) => void;
  clear: () => void;
};

export const useComposerCapabilityStore = create<ComposerCapabilityStore>((set, get) => ({
  ...EMPTY_COMPOSER_CAPABILITIES,

  setExpert: (expertId) => set({ expertId }),

  toggleConnector: (connectorId) => {
    const current = get().connectorIds;
    set({
      connectorIds: current.includes(connectorId)
        ? current.filter((id) => id !== connectorId)
        : [...current, connectorId],
    });
  },

  clear: () => set({ ...EMPTY_COMPOSER_CAPABILITIES }),
}));

function connectorLabelsFor(ids: readonly string[]): string[] {
  return ids.map(
    (id) => IM_CONNECTOR_DEFINITIONS.find((definition) => definition.id === id)?.name ?? id,
  );
}

/** 在「内置模板 + 服务端专家」的完整清单里解析专家描述符。 */
function describeExpert(expertId: string | null): CapabilityContext["expert"] {
  if (!expertId) return null;
  const expert = withBuiltinExperts(useExpertsStore.getState().experts).find(
    (entry) => entry.id === expertId,
  );
  return expert
    ? { name: expert.name, systemPrompt: expert.systemPrompt, skills: expert.skills }
    : null;
}

/**
 * 把 store 里的 id 解析成框定所需的描述符。专家清单 = 内置模板 + `useExpertsStore`
 * （由 composer 菜单负责懒加载）；连接器 label 来自平台定义。
 */
export function resolveCapabilityContext(): CapabilityContext {
  const { expertId, connectorIds } = useComposerCapabilityStore.getState();
  return {
    expert: describeExpert(expertId),
    connectorLabels: connectorLabelsFor(connectorIds),
  };
}

/**
 * 会话视角的能力上下文：全局「+」菜单选择优先；未选专家时回落到该会话
 * 召唤专家时写入的绑定，使被召唤专家对会话内每条消息持续生效。
 */
export function resolveSessionCapabilityContext(sessionId: string | null): CapabilityContext {
  const { expertId, connectorIds } = useComposerCapabilityStore.getState();
  const boundExpertId = sessionId
    ? useSessionExpertStore.getState().bindings[sessionId] ?? null
    : null;
  return {
    expert: describeExpert(expertId ?? boundExpertId),
    connectorLabels: connectorLabelsFor(connectorIds),
  };
}

export function hasComposerCapabilities(): boolean {
  const { expertId, connectorIds } = useComposerCapabilityStore.getState();
  return expertId !== null || connectorIds.length > 0;
}
