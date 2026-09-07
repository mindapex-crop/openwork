/**
 * 一次性「预填新任务输入框」登记表，模式与 composer-auto-send.ts 一致：
 * 写入方是能力页（召唤专家 / 技能去试试），读取方是新任务空态 hero。
 *
 * 只预填、不自动发送 —— 专家 chip 与 `[skill x]` token 都留在输入框里，
 * 由 hero 的提交路径（handleChatFirstTask / onCreateTaskWithPrompt）在真正
 * 发送时框定，因此预填内容一定被消费，不会变成只跳转的空入口。
 */

let pendingPrefill: string | null = null;

export function setComposerPrefill(text: string): void {
  pendingPrefill = text;
}

/** 读出并清空；hero 挂载时调用一次。 */
export function consumeComposerPrefill(): string | null {
  const value = pendingPrefill;
  pendingPrefill = null;
  return value;
}

export function peekComposerPrefill(): string | null {
  return pendingPrefill;
}
