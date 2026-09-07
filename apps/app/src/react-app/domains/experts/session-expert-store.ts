/**
 * 会话 → 被召唤专家绑定。
 *
 * 市场页「召唤专家」创建会话后写入绑定；composer 依据绑定渲染常驻专家
 * 芯片，发送路径据此对每条消息做能力框定（见 composer-capability-store）。
 * 持久化到本地存储，会话跨刷新保持同一专家身份；芯片上的 X 解绑。
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";

type SessionExpertStore = {
  /** sessionId -> expertId（含内置模板 id）。 */
  bindings: Record<string, string>;
  bind: (sessionId: string, expertId: string) => void;
  unbind: (sessionId: string) => void;
};

export const useSessionExpertStore = create<SessionExpertStore>()(
  persist(
    (set) => ({
      bindings: {},
      bind: (sessionId, expertId) =>
        set((state) => ({ bindings: { ...state.bindings, [sessionId]: expertId } })),
      unbind: (sessionId) =>
        set((state) => {
          if (!(sessionId in state.bindings)) return state;
          const next = { ...state.bindings };
          delete next[sessionId];
          return { bindings: next };
        }),
    }),
    { name: "openwork.sessionExpert" },
  ),
);
