/**
 * 连接器 tab 的双语字典（沿用 marketplace-dict.ts 的形状：`{zh, en}` + pick 函数，
 * 不进全局 locales，避免为一个 tab 改动 10 个语言文件）。
 *
 * 这里同时承载每个连接器的文案（名称 / 描述 / 「试试这样用」示例），
 * 因为 connector-catalog.ts 只负责「有哪些连接器、走哪条接线」，
 * 文案必须可按 locale 切换，所以由目录里的 getter 读本字典。
 */
import { currentLocale } from "../../../i18n";

export const CONNECTORS_DICT = {
  zh: {
    // ---- 结构与筛选 ----
    "connectors.chip.all": "全部",
    "connectors.chip.mcp-oauth": "一键授权",
    "connectors.chip.mcp-local": "本地/免授权",
    "connectors.chip.im-webhook": "消息机器人",
    "connectors.empty": "没有匹配的连接器。",
    "connectors.loading": "正在读取连接状态…",
    "connectors.refresh": "刷新",
    "connectors.custom": "自定义连接器",
    "connectors.providers.moved": "模型 Provider 已不在连接器里管理，请到「设置 → AI 与模型」配置。",
    "connectors.providers.open": "前往设置",

    // ---- 状态 ----
    "connectors.status.connected": "已连接",
    "connectors.status.connecting": "连接中",
    "connectors.status.disconnected": "未连接",
    "connectors.status.needsAuth": "需要登录",
    "connectors.status.disabled": "已停用",
    "connectors.status.unsupported": "暂不支持",
    "connectors.unsupported.hint": "OpenWork 服务端还没有这个平台的适配器，因此这里不能安装。",

    // ---- 详情弹窗 ----
    "connectors.detail.connectHeading": "连接 {name}",
    "connectors.detail.try": "试试这样用",
    "connectors.detail.tryHint": "点一条会把示例填进新任务输入框，不会自动发送。",
    "connectors.detail.close": "关闭",
    "connectors.detail.docs": "官方文档",
    "connectors.detail.backends": "接入方式",
    "connectors.detail.lastSync": "最近同步 {time}",

    // ---- 动作 ----
    "connectors.action.connect": "连接",
    "connectors.action.reconnect": "重新连接",
    "connectors.action.disconnect": "断开",
    "connectors.action.add": "添加连接器",
    "connectors.action.openChat": "在消息应用里对话",
    "connectors.action.cancel": "取消",

    // ---- 接线方式说明（诚实描述实际发生的事）----
    "connectors.wiring.mcp-oauth": "授权登录 OpenWork 内置的 MCP 服务，凭据只保存在本机的加密凭据库。",
    "connectors.wiring.mcp-local": "把这台 MCP 服务器写进当前工作区配置，不需要登录。",
    "connectors.wiring.im-webhook": "填写平台机器人的 Webhook，OpenWork 会把消息推送到该机器人。",
    "connectors.wiring.oauth-hosted": "由 OpenWork Cloud 组织下发的托管连接。",

    // ---- 要求标签 ----
    "connectors.requirement.platform-app": "需先在平台创建企业自建应用",
    "connectors.requirement.cloud": "需登录 OpenWork Cloud",

    // ---- managed OAuth 连接流程 ----
    "connectors.oauth.instructions": "浏览器会打开 {name} 的登录授权页，完成后回到这里自动刷新状态。",
    "connectors.oauth.pending": "授权还没完成。请在浏览器里完成登录，然后点「刷新」。",
    "connectors.oauth.browserBlocked": "浏览器没有自动打开，请手动访问授权链接后重试。",
    "connectors.oauth.failed": "连接失败：{message}",
    "connectors.oauth.openUrl": "打开授权链接",

    // ---- 环境阻断原因（planManagedConnect 的 reason code）----
    "connectors.blocked.no-server": "没连上本机的 OpenWork 服务，无法安全保存凭据。",
    "connectors.blocked.no-workspace": "请先打开一个工作区，连接器需要写进该工作区的配置。",
    "connectors.blocked.not-local-desktop": "这条授权登录链路目前只支持本机桌面工作区。",
    "connectors.blocked.missing-url": "这条连接器缺少远端 MCP 地址，无法发起授权。",
    "connectors.blocked.desktop-only": "这台计算机不支持该连接器（仅在 macOS 桌面端提供）。",

    // ---- IM Webhook 表单 ----
    "connectors.im.notice": "OpenWork 不会替你注册应用：请先在 {name} 开放平台创建一个企业自建应用 / 自定义机器人，拿到 Webhook 地址后再回来填写。出站只是一个普通的 HTTP POST，OpenWork 不实现平台的加签校验，请把机器人的安全设置选为「自定义关键词」或 IP 白名单。",
    "connectors.im.webhookLabel": "Webhook 地址",
    "connectors.im.webhookPlaceholder": "https://…",
    "connectors.im.tokenLabel": "Bearer Token（可选）",
    "connectors.im.tokenPlaceholder": "只作为 Authorization: Bearer 头发送，不是平台的加签密钥",
    "connectors.im.save": "保存并连接",
    "connectors.im.saving": "保存中…",
    "connectors.im.webhookRequired": "请填写 Webhook 地址。",
    "connectors.im.webhookInvalid": "Webhook 地址必须是 http(s) 链接。",
    "connectors.im.success": "{name} 已连接，消息会推送到你填写的机器人。",
    "connectors.im.failed": "保存失败，请检查 Webhook 地址后重试。",
    "connectors.im.disconnected": "{name} 已断开。",
    "connectors.im.noServer": "还没连上本机 OpenWork 服务，暂时无法保存机器人配置。",

    // ---- 托管（oauth-hosted）连接 ----
    "connectors.hosted.needsLogin": "需登录 OpenWork Cloud",
    "connectors.hosted.loadFailed": "读取组织连接失败：{message}",

    // ---- 各连接器文案 ----
    "connector.notion.name": "Notion",
    "connector.notion.description": "读取与改写 Notion 页面、数据库和项目文档；连接过程由 OpenWork 在本机完成 OAuth 授权。",
    "connector.notion.examples.0": "把我们项目的路线图页面总结成三句话",
    "connector.notion.examples.1": "在本周的会议纪要里找出所有待办事项",
    "connector.notion.examples.2": "把这份结论写进 Notion 的项目文档，并标上日期",

    "connector.linear.name": "Linear",
    "connector.linear.description": "查询与更新 Linear 的 issue、项目和团队进度；连接过程由 OpenWork 在本机完成 OAuth 授权。",
    "connector.linear.examples.0": "列出分配给我的、这周该完成的 issue",
    "connector.linear.examples.1": "把这个结论同步成一条 issue 评论",
    "connector.linear.examples.2": "总结当前 Sprint 里还卡住的事项",

    "connector.sentry.name": "Sentry",
    "connector.sentry.description": "查看 Sentry 里的报错、Issue 与堆栈，定位线上问题的上下文。",
    "connector.sentry.examples.0": "找出最近 24 小时新增的报错并按次数排序",
    "connector.sentry.examples.1": "解释这个 issue 的根因并给出修复建议",
    "connector.sentry.examples.2": "列出影响最大的三个问题",

    "connector.stripe.name": "Stripe",
    "connector.stripe.description": "查询 Stripe 账户、客户、订阅与账单数据；连接过程由 OpenWork 在本机完成 OAuth 授权。",
    "connector.stripe.examples.0": "查一下这位客户的订阅状态和最近一笔账单",
    "connector.stripe.examples.1": "汇总本月新增的订阅与退订",
    "connector.stripe.examples.2": "找出连续失败的付款并列出金额",

    "connector.context7.name": "Context7",
    "connector.context7.description": "按需拉取第三方库的官方文档与代码示例，免授权，接上即可用。",
    "connector.context7.examples.0": "用最新的 React Server Components 文档给我一段可用示例",
    "connector.context7.examples.1": "查一下这个依赖当前版本的 API 与迁移说明",
    "connector.context7.examples.2": "对照官方文档检查我这段调用是否已过期",

    "connector.computer-use.name": "Computer Use",
    "connector.computer-use.description": "macOS 桌面端本地 MCP：通过无障碍接口控制 Mac 应用（截图、点击、输入）。首次使用需在系统设置里授予辅助功能与屏幕录制权限。",
    "connector.computer-use.examples.0": "打开系统设置，检查辅助功能权限是否已授予",
    "connector.computer-use.examples.1": "截一张当前窗口的图并说明界面状态",
    "connector.computer-use.examples.2": "在访达里把这张图重命名为今天的日期",

    "connector.feishu.name": "飞书",
    "connector.feishu.description": "把 OpenWork 的结果推送到你在飞书自建应用里配置的机器人 Webhook。",
    "connector.feishu.examples.0": "把今天的任务结论发到飞书群里",
    "connector.feishu.examples.1": "把这份摘要推送给我的飞书机器人",
    "connector.feishu.examples.2": "整理今天的会议要点，发到飞书",

    "connector.dingtalk.name": "钉钉",
    "connector.dingtalk.description": "把 OpenWork 的结果推送到钉钉自定义机器人的 Webhook（安全设置请用自定义关键词或 IP 白名单）。",
    "connector.dingtalk.examples.0": "把这份报告发到钉钉群机器人",
    "connector.dingtalk.examples.1": "任务完成后在钉钉通知我",
    "connector.dingtalk.examples.2": "生成本周进展并推送到钉钉",

    "connector.wecom.name": "企业微信",
    "connector.wecom.description": "把 OpenWork 的结果推送到企业微信自建应用的机器人。",
    "connector.wecom.examples.0": "把这份结论发到企业微信群",
    "connector.wecom.examples.1": "把今天的日报推送到企业微信机器人",
    "connector.wecom.examples.2": "有异常时用企业微信提醒我",

    "connector.slack.name": "Slack",
    "connector.slack.description": "把 OpenWork 的结果推送到 Slack 的 Incoming Webhook。",
    "connector.slack.examples.0": "把这份总结发到 Slack 频道",
    "connector.slack.examples.1": "构建完成后用 Slack 通知团队",
    "connector.slack.examples.2": "把今天的风险项推到 Slack",

    "connector.discord.name": "Discord",
    "connector.discord.description": "OpenWork 服务端尚未提供 Discord 适配器，因此这个连接器还不能安装。",
    "connector.discord.examples.0": "",
  },
  en: {
    "connectors.chip.all": "All",
    "connectors.chip.mcp-oauth": "One-click sign-in",
    "connectors.chip.mcp-local": "Local / no auth",
    "connectors.chip.im-webhook": "Chat bots",
    "connectors.empty": "No connectors match your search.",
    "connectors.loading": "Loading connection status…",
    "connectors.refresh": "Refresh",
    "connectors.custom": "Custom connector",
    "connectors.providers.moved": "Model providers are no longer managed here — configure them in Settings → AI & Models.",
    "connectors.providers.open": "Open settings",

    "connectors.status.connected": "Connected",
    "connectors.status.connecting": "Connecting",
    "connectors.status.disconnected": "Not connected",
    "connectors.status.needsAuth": "Sign-in needed",
    "connectors.status.disabled": "Disabled",
    "connectors.status.unsupported": "Not supported yet",
    "connectors.unsupported.hint": "The OpenWork server has no adapter for this platform yet, so it cannot be installed.",

    "connectors.detail.connectHeading": "Connect {name}",
    "connectors.detail.try": "Try a prompt like",
    "connectors.detail.tryHint": "Picking one prefills the new-task composer — it never sends on its own.",
    "connectors.detail.close": "Close",
    "connectors.detail.docs": "Official docs",
    "connectors.detail.backends": "How it connects",
    "connectors.detail.lastSync": "Last synced {time}",

    "connectors.action.connect": "Connect",
    "connectors.action.reconnect": "Reconnect",
    "connectors.action.disconnect": "Disconnect",
    "connectors.action.add": "Add connector",
    "connectors.action.openChat": "Chat in the messaging app",
    "connectors.action.cancel": "Cancel",

    "connectors.wiring.mcp-oauth": "Authorizes OpenWork's built-in MCP server over OAuth; credentials stay in the encrypted vault on this machine.",
    "connectors.wiring.mcp-local": "Writes this MCP server into the current workspace config. No sign-in required.",
    "connectors.wiring.im-webhook": "Stores the platform bot webhook so OpenWork can deliver messages to it.",
    "connectors.wiring.oauth-hosted": "A hosted connection granted to your OpenWork Cloud organization.",

    "connectors.requirement.platform-app": "Create a platform app first",
    "connectors.requirement.cloud": "Requires OpenWork Cloud sign-in",

    "connectors.oauth.instructions": "Your browser will open the {name} sign-in page. Status refreshes here once you finish.",
    "connectors.oauth.pending": "Sign-in has not finished yet. Complete it in the browser, then press Refresh.",
    "connectors.oauth.browserBlocked": "The browser did not open. Visit the authorization link manually and try again.",
    "connectors.oauth.failed": "Connection failed: {message}",
    "connectors.oauth.openUrl": "Open the authorization link",

    "connectors.blocked.no-server": "Cannot reach the local OpenWork server, so credentials cannot be stored safely.",
    "connectors.blocked.no-workspace": "Open a workspace first — connectors are written into the current workspace config.",
    "connectors.blocked.not-local-desktop": "This sign-in flow currently works only for local desktop workspaces.",
    "connectors.blocked.missing-url": "This connector has no remote MCP URL, so authorization cannot start.",
    "connectors.blocked.desktop-only": "This machine does not support the connector (macOS desktop only).",

    "connectors.im.notice": "OpenWork cannot register the app for you: first create a custom app / incoming webhook on {name}, then paste its URL here. Outbound is a plain HTTP POST — OpenWork does not implement the platform's signature check, so set the bot's security to keyword or IP allowlist.",
    "connectors.im.webhookLabel": "Webhook URL",
    "connectors.im.webhookPlaceholder": "https://…",
    "connectors.im.tokenLabel": "Bearer token (optional)",
    "connectors.im.tokenPlaceholder": "Sent only as an Authorization: Bearer header — not a signing secret",
    "connectors.im.save": "Save and connect",
    "connectors.im.saving": "Saving…",
    "connectors.im.webhookRequired": "A webhook URL is required.",
    "connectors.im.webhookInvalid": "The webhook URL must be an http(s) link.",
    "connectors.im.success": "{name} is connected — messages will be delivered to the webhook you saved.",
    "connectors.im.failed": "Could not save the configuration. Check the webhook URL and try again.",
    "connectors.im.disconnected": "{name} disconnected.",
    "connectors.im.noServer": "The local OpenWork server is not reachable, so bot settings cannot be saved yet.",

    "connectors.hosted.needsLogin": "Requires OpenWork Cloud sign-in",
    "connectors.hosted.loadFailed": "Could not load organization connections: {message}",

    "connector.notion.name": "Notion",
    "connector.notion.description": "Read and edit Notion pages, databases, and project docs. OpenWork performs the OAuth handshake locally.",
    "connector.notion.examples.0": "Summarize our project roadmap page in three sentences",
    "connector.notion.examples.1": "Find every action item in this week's meeting notes",
    "connector.notion.examples.2": "Write these findings into the Notion project doc with today's date",

    "connector.linear.name": "Linear",
    "connector.linear.description": "Query and update Linear issues, projects, and team progress. OpenWork performs the OAuth handshake locally.",
    "connector.linear.examples.0": "List the issues assigned to me that are due this week",
    "connector.linear.examples.1": "Post this conclusion as a comment on that issue",
    "connector.linear.examples.2": "Summarize what is blocking the current sprint",

    "connector.sentry.name": "Sentry",
    "connector.sentry.description": "Inspect Sentry errors, issues, and stacks to understand what is breaking in production.",
    "connector.sentry.examples.0": "Find the errors added in the last 24 hours, sorted by count",
    "connector.sentry.examples.1": "Explain the root cause of this issue and propose a fix",
    "connector.sentry.examples.2": "List the three highest-impact problems",

    "connector.stripe.name": "Stripe",
    "connector.stripe.description": "Look up Stripe accounts, customers, subscriptions, and invoices. OpenWork performs the OAuth handshake locally.",
    "connector.stripe.examples.0": "Check this customer's subscription status and latest invoice",
    "connector.stripe.examples.1": "Summarize new subscriptions and cancellations this month",
    "connector.stripe.examples.2": "Find the failed payments and list their amounts",

    "connector.context7.name": "Context7",
    "connector.context7.description": "Pull up-to-date library documentation and code examples on demand. No sign-in required.",
    "connector.context7.examples.0": "Show me a current React Server Components example from the docs",
    "connector.context7.examples.1": "Look up this dependency's API for its current version",
    "connector.context7.examples.2": "Check my call against the official docs for deprecated usage",

    "connector.computer-use.name": "Computer Use",
    "connector.computer-use.description": "Local macOS desktop MCP that controls Mac apps through the accessibility API (screenshots, clicks, typing). Grant Accessibility and Screen Recording in System Settings first.",
    "connector.computer-use.examples.0": "Open System Settings and check whether Accessibility is granted",
    "connector.computer-use.examples.1": "Take a screenshot of the front window and describe its state",
    "connector.computer-use.examples.2": "Rename that screenshot in Finder to today's date",

    "connector.feishu.name": "Feishu / Lark",
    "connector.feishu.description": "Deliver OpenWork results to the bot webhook you configure in a Feishu custom app.",
    "connector.feishu.examples.0": "Send today's conclusions to the Feishu group",
    "connector.feishu.examples.1": "Push this summary to my Feishu bot",
    "connector.feishu.examples.2": "Turn the meeting notes into a recap and send it to Feishu",

    "connector.dingtalk.name": "DingTalk",
    "connector.dingtalk.description": "Deliver OpenWork results to a DingTalk custom bot webhook (set the bot's security to keyword or IP allowlist).",
    "connector.dingtalk.examples.0": "Send this report to the DingTalk group bot",
    "connector.dingtalk.examples.1": "Notify me in DingTalk when the task finishes",
    "connector.dingtalk.examples.2": "Build this week's progress recap and push it to DingTalk",

    "connector.wecom.name": "WeCom",
    "connector.wecom.description": "Deliver OpenWork results to a WeCom custom-app bot.",
    "connector.wecom.examples.0": "Send these findings to the WeCom group",
    "connector.wecom.examples.1": "Push today's daily report to my WeCom bot",
    "connector.wecom.examples.2": "Remind me in WeCom when something fails",

    "connector.slack.name": "Slack",
    "connector.slack.description": "Deliver OpenWork results to a Slack incoming webhook.",
    "connector.slack.examples.0": "Send this summary to the Slack channel",
    "connector.slack.examples.1": "Notify the team in Slack when the build finishes",
    "connector.slack.examples.2": "Post today's risks to Slack",

    "connector.discord.name": "Discord",
    "connector.discord.description": "OpenWork's server has no Discord adapter yet, so this connector cannot be installed.",
    "connector.discord.examples.0": "",
  },
} as const;

export type ConnectorsDictKey = keyof (typeof CONNECTORS_DICT)["zh"];
export type ConnectorsDict = Record<ConnectorsDictKey, string>;

export function pickConnectorsDict(): ConnectorsDict {
  return currentLocale() === "zh" ? CONNECTORS_DICT.zh : CONNECTORS_DICT.en;
}

/** 模板里的 {key} 用 values 填充；沿用 marketplace-dict 的插值约定。 */
export function connectorsText(
  dict: ConnectorsDict,
  key: ConnectorsDictKey,
  values?: Record<string, string>,
): string {
  const template = dict[key];
  if (!template || !values) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? `{${name}}`);
}

/** 示例提示：字典里以 `…examples.N` 平铺，这里还原成数组并丢掉空项。 */
export function connectorsExamples(dict: ConnectorsDict, id: string): string[] {
  const prefix = `connector.${id}.examples.` as ConnectorsDictKey;
  const collected: Array<{ index: number; value: string }> = [];
  for (const key of Object.keys(dict) as ConnectorsDictKey[]) {
    if (!key.startsWith(prefix)) continue;
    const index = Number(key.slice(prefix.length));
    const value = dict[key].trim();
    if (value) collected.push({ index, value });
  }
  return collected.sort((a, b) => a.index - b.index).map((item) => item.value);
}
