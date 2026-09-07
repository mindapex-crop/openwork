# WorkBuddy 能力全量对标 v2 + CLI agent 接力执行（relay）方案

日期：2026-09-03 · 分支：feature/codex-advanced-features-local · 作者：Qoder agent
状态：待决策（第 5 节需要拍板；未拍板前不动代码）

## 0. 方法、基准与证据边界

| 依据 | 可用性 | 说明 |
| --- | --- | --- |
| WorkBuddy 官方文档站全量导航（`codebuddy.cn/docs/workbuddy`，从 `sidebar.CPtXy35Q.js` 解析出 **97 个页面**） | ✅ | 此前研究只覆盖 **10 页**（`workbuddy-docs-research/`）。本轮补齐 **50 页正文**，纯文本落在 `prds/workbuddy-refactor/wb-docs-2026-09/text/`，抓取脚本 `../crawl.py` |
| WorkBuddy 客户端版本基准 | ✅ | **5.5.1（2026-09-02）**。Changelog 抓到 34KB / 85 个版本段，回溯到 5.1.6 |
| 本仓库源码 | ✅ | 逐文件核对，全部结论带 `文件:行` |
| WorkBuddy 实机界面 | ❌ | 只有官方文档与更新日志；官方文档不写的交互细节（字段顺序、控件形态）无法核对 |
| OpenWork 运行时验证 | ❌ | 本轮为文档+源码调研，无代码改动 → 按 AGENTS.md「docs-only 可免运行证明」；所有"现状"结论来自静态数据流追踪，不是实机截图 |

未覆盖的文档页：`Practice-Cases/*`（11 篇营销向案例）、`WorkBuddy-Zero-Cost-Skill-Top-10/*`（10 篇技能介绍）、`Installation-*`、`Contact`/`Invoice`/`Subscription`（正文为空页）。这些不影响能力面判断。

## 1. 一句话结论

WorkBuddy 已经把"**云端沙箱 + 端云同步 + IM 长连接遥控 + Agent 邮箱 + 资料库协作（团队空间/权限/修订/发布）**"这条**组织化工作流**做成了产品主线（5.4–5.5 连续五个版本都在加这条线上的能力）；我们界面上贴得像，但**这条线的四个承重墙一个都没有**：项目没有服务端真源、IM 入站只有 webhook 没有长连接、资料库没有团队空间与权限、relay 引擎有核无壳。

同时，第 2 节是"补差距清单"，第 3 节是**我们独有且已经写了 70% 代码、只差接线**的东西：不同 CLI agent 的接力执行。WorkBuddy 文档里根本没有这层（它内核是自己的 Host CLI），所以这一项不是对标任务，是差异化任务。

## 2. WorkBuddy 能力面 · 本轮新增认知（旧 gap-checklist 未覆盖）

旧清单（`gap-checklist.md`，2026-08-25）只看得到 10 页文档，因此漏掉了**一整条产品线**。以下是本轮新抓到的、清单里完全没提的能力：

| # | WorkBuddy 能力 | 出处 | 版本 |
| --- | --- | --- | --- |
| N1 | **行业 Buddy 应用**：按行业给专属首页+专家+技能+连接器，进应用直接发起任务，草稿与通用版隔离 | Changelog 5.5.0 | 2026-09-01 |
| N2 | **系统分享入口**：macOS/Windows 分享菜单把微信聊天记录丢给 WorkBuddy 发起任务 | Changelog 5.5.0 | 2026-09-01 |
| N3 | **图像/视频/3D 生成工具位**：去水印/图片修复/增强/美颜/抠图；视频可选画幅与是否带声音；3D 模型生成 | Changelog 5.5.1 / 5.5.0 / 5.4.0 | 2026-08~09 |
| N4 | **「订阅和用量」设置页**：套餐概览+分类积分+资源包明细+应用内购买+自动续费管理；模型档位/思考强度/上下文长度**按会话记忆** | Changelog 5.4.7 / 5.4.5 | 2026-08-30 |
| N5 | **端云同步完整性**：会话标题/置顶/顺序双端同步、断线自动重连、云端变更文件与 HTML 产物预览 | Changelog 5.4.5 | 2026-08-30 |
| N6 | **Worktree 任务 + Git 分支展示/安全切换 + 独立本地终端 + 后台命令运行面板** | Changelog 5.4.0 | 2026-08-20 |
| N7 | **系统设置页 + 客户端自检工具 + 系统通知**（环境排查、待确认任务处理） | Changelog 5.4.0 | 2026-08-20 |
| N8 | **模型接入矩阵**：Ollama 本地部署、自定义模型可视化增删改（`~/.codebuddy/models.json`）、腾讯云 Token Plan / Coding Plan 预设、自定义协议跳过路径校验、夜间折扣展示、会员权益档位外显 | Function-Description/Model | 现行 |
| N9 | **安全中心**：审计日志检索、文件修改自动备份、删除保护/回收站、防沙箱逃逸、命令沙箱优先执行再按风险确认 | Permission-Modes + Changelog 5.3.3 | 现行 |
| N10 | **企业能力**：企业智能体（Runtime/快照/ACP+SSE）、模型白名单、企业策略、强制升级、快捷键云同步、Teams 项目邀请免审、公共/个人授权连接器 | Changelog 5.3.3 / 5.3.11 / Project | 现行 |
| N11 | **扩展插件 Hook**：完全兼容 Claude Code Hooks 规范，7 类事件、工具拦截、上下文注入 | codebuddy-ide-docs-research.md:553 | 2026-07 |
| N12 | **对话流显示每轮运行时间**、任务批量删除/批量归档、开机自启动、「允许锁屏远程」持久化 | Changelog 5.3.11 / 5.4.5 | 2026-08 |

## 3. 差距清单（按数据流核验，分四档）

### A 档 · 结构性缺口：产品有这层能力，我们一层都没有

| 能力 | WorkBuddy 语义 | OpenWork 现状（证据） | 判定 |
| --- | --- | --- | --- |
| **A1 助理：IM 长连接遥控** | 手机发指令→本机执行→逐字流式回消息；支持 微信 bot/微信客服号/企微/QQ/飞书/钉钉 六通道；来源多层校验、高风险需确认；锁屏远程 | 只有 5 个平台的**出站** webhook 适配器（`apps/server/src/chat/channels/{slack,feishu,dingtalk,wecom}-chat-channel.ts`、`im-connector-state.ts:7` 枚举 `feishu\|wecom\|dingtalk\|slack\|discord`）；入站**只能** `POST /chat/webhook/:channel`（`routes/chat-channels.ts:141`），需要把本机暴露成公网可达；无长连接客户端；无微信/QQ 通道；`token` 仅用于出站 Authorization（`channels/http-chat-channel.ts:97`） | ❌ 缺失（远程触发链路不成立） |
| **A2 资料库团队空间与权限** | 「我的文档 / 团队空间」分区；空间四档权限（查看/编辑/管理/无权限）+ 链接访问策略；**Agent 按同一权限读取**（人看不到=Agent 看不到） | 全仓库 `团队空间` 零命中（`apps/app/src` grep）；`knowledge/library-page.tsx` 只有本地目录列表；`knowledge-store.ts` 是 `{title,description,content,sourceType}` 四字段 localStorage | ❌ 缺失 |
| **A3 人机双写 / AI 修订可审阅** | 右侧预览区内编辑 Word/Excel/PPT/MD；划词→AI 改写；MD 改动以**修订建议**呈现，接受才写入；划词评论线程+@+状态流转；按评论批量修订；HTML 多人同编 | `划词`、`修订建议` 在 `apps/app/src` 零命中；产物区是只读预览 | ❌ 缺失 |
| **A4 轻量发布 / MD·CSV·HTML 三载体联动** | 产物一键发布为 `workbuddy.link/p/{id}` 只读链接（同时入库）；CSV 作唯一数据源，HTML 按表 ID 实时渲染、双向同步 | `发布为网站`、`workbuddy.link` 零命中；无托管域名与只读链接 | ❌ 缺失 |
| **A5 Agent 邮箱** | 每人一个 `xxx.agent@agent.qq.com` 独立身份；界面看信**不耗 token**；新邮件进通知中心并可一键"添加到对话"；邮件到达可驱动 AI；对外动作必须人工确认 | `mailbox`/`agent-mail` 在 `apps/` 全域零命中 | ❌ 缺失 |
| **A6 项目服务端真源（含动态/资产/RAG 注入）** | 项目=共享上下文容器（指令/连接器/专家/技能/成员），发起任务时**自动注入**；任务=一个对话+一个工作空间；动态按 与我有关/成员动态/自动化 三类；资产库=产物入库+更新人/时间+**RAG 注入**；5GB 存储依托腾讯网盘 | `apps/server/src/projects/project-store.ts` 仍只有 3 张表：`project_templates`(:21)/`project_invites`(:32)/`project_members`(:44)；项目主体在浏览器 localStorage。`prds/workbuddy-refactor/project-ai-upgrade.md` 已把方案与分期（P0-P6）定稿，**尚未开工** | ❌ 缺失（决策已给，未落地） |

### B 档 · 已实现但深度不足（名字有了，逻辑薄）

| 能力 | 现状与证据 | 还差什么 |
| --- | --- | --- |
| **B1 技能生态** | `skill-marketplace-page.tsx` 发现/已安装/已导入已接真存储；但「添加技能」只是**手填名称+描述**（`skills/add-skill-dialog.tsx:1-45`，把输入打包成一条 `SkillEntry`） | WorkBuddy 是三入口：上传本地技能包 / 用自然语言**查找**技能 / 用自然语言**创建**技能（Skills-Market 文档）。我们三个都没有；另缺 技能开关（关闭后不被调用）、批量卸载、技能自动更新与安全检测 |
| **B2 模型选择器语义** | `components/model-select.tsx` 支持按 CLI agent 过滤模型（`getCliAgentSupportedModels`）、CLI agent 可选模型入库（`modals/cli-agent-model-store.ts`） | 缺 WorkBuddy 的三个心智：**均衡/快速/极致三档 + 思考强度 + 上下文长度**，且这三项要**按会话记忆**（5.4.5）；缺"所选模型不支持图片→Toast 引导切换"这类能力兜底提示 |
| **B3 自定义模型 / 本地模型** | `settings/ollama-config.tsx` 存在；provider 体系走 OpenCode 50+ | 缺 WorkBuddy 式**可视化模型管理**（增删改+能力标记自动写入+对话选择器分组联动）与"标准 vs 自定义协议路径"开关。我们的 provider 面其实更强，只是没做成同一套 UI 叙事 |
| **B4 权限模式** | composer 权限开关 + 完全访问自动应答（旧清单 B6 已核） | 缺 WorkBuddy 的**沙箱三件套**：命令沙箱优先执行被拦截再确认、删除保护走回收站、改文件前自动备份（`Permission-Modes` 第三节）；缺二次确认弹窗的"操作内容/影响范围/执行理由"三要素齐备（旧 H2 `[~]`） |
| **B5 对话区顶部四操作** | 有历史导航与工作空间分享 | `对话内搜索`、`历史提问` 在 `apps/app/src` 零命中 → 两项缺失；任务分享（公开链接）只有本地/空间分享，无对外只读链接（与 A4 同源） |
| **B6 连接器** | `im-connector-store.ts:32-58` 五个平台可绑定；`marketplace-page.tsx` 状态由 `useOrgMcpConnections` 派生（真实） | 无长连接入站（见 A1）；`im-connector-state.ts:47` 仍把 workspace 写死成 `"Demo Team"` 的默认态要清掉 |

### C 档 · 我们独有、WorkBuddy 没有的（应放大，不是对标）

1. **任意 CLI agent 进会话**：`agent-sidecar/presets.ts` 实有 **70 个 preset**（ACP / HTTP / PTY / MCP / generic 五协议），其中能 headless 一次性执行的只有 **7 个**（8 处 `headless: true` 声明分属 7 个 agent，kimi 在主 preset 与 altPresets 各声明一次）；`server.ts:1460` 把 `prompt_async` 里命中 CLI preset 的请求真实拦截执行。WorkBuddy 文档从头到尾没有"接第三方 agent CLI"这层——它内核是自己的 Host CLI。
2. **多 CLI agent 真并行 + worktree 隔离**：引擎有 `worktree-manager`、`fanOutTask`；上一轮实测 fan-out 真并行（子会话创建 +10/+14/+19/+23s 区间重叠）。
3. **接力执行（relay）**：见第 4 节——**代码已经写了，只差接线**，这是本轮投入产出比最高的一项。
4. **本地优先 + 任意 Provider**：OpenWork 的既有立场。

### D 档 · 刻意不做（写下来避免反复讨论）

- 5GB 配额条与"容量升级"话术（存储依托腾讯网盘，我们本地优先，没有配额可展示）。
- 腾讯生态连接器（QQ 邮箱 / 腾讯文档 / 乐享 / TAPD / 腾讯网盘 / IMA）。等价投入应给 **飞书 / 钉钉 / 企微 / Google Workspace / Microsoft 365**（Den 侧已有 cloud-mcp 通道）。
- Ardot 设计画布深度集成（A15 旧项）：没有对等资产，硬做就是贴膜。人机双写（A3）反而是可以自研的版本——基于我们已有的文件预览 + diff。
- 积分/计费的**支付与升配折算**（`Plan` 文档整篇是腾讯云订单规则）：Den 侧做配额与计量可以，做支付不是本轮范围。

## 4. CLI agent 接力执行（relay 运行模式）

### 4.1 现状：引擎有核，接口断，UI 无

**已有的（可直接复用）**

| 资产 | 位置 | 状态 |
| --- | --- | --- |
| 串行接力 `relayChain` / `relayPipeline`（A 输出→B 输入，逐 stage 事件流） | `agent-team/relay.ts:63`、`team.ts:504` | ✅ 实现完整，异步生成器逐事件 yield |
| 广播 / fan-out / fan-out+综合 | `agent-team/relay.ts:158`、`:197`、`:294` | ✅ |
| Plan/Act 双阶段配对执行（plan 模型出计划→act 模型执行，计划落 artifact） | `agent-team/plan-act.ts:98`、`:148` | ✅ 但 `requireReview` 字段定义了没用（无调用方） |
| 跨机接力：SSH 隧道 + 会话快照 JSONL（`relay-handoff` 条目类型） | `agent-team/ssh-relay.ts`、`cloud-context.ts:41` | ✅ 模块级完成 |
| 运行环境抽象 `local \| ssh \| cloud \| container` | `agent-team/harness-environment.ts:21` | ✅ |
| CLI agent 在**会话内**真实执行 + 多 agent 同窗口线程归属 | `cli-agent-session.ts:52`（`message.info.agent`）、`:124`（`resolveParentId` 按 agent 串联） | ✅ |
| **IM 路径上的 @mention 接力已经跑通**：群里 @agentA，A 的回复里 @agentB 自动接力，深度上限 3 防死循环 | `chat/chat-relay.ts:14-21`（I1–I4 不变量）、`routes/chat-channels.ts:165` | ✅ 真实执行 |

**断点（三条，都在接口层，不在算法层）**

1. **relay 不可达**：`relayChain` / `broadcastToAll` / `runPlanPhase` / `openSshTunnel` / `CloudContextStore` 的全部引用只出现在 `agent-team/*` 与其单测里（`apps/server/src` 全域 grep），**没有任何 route 消费**。`/teams/:id/run` 走的是 `executeCollabPlan`（`routes/teams.ts:779`），里面**硬编码 `fanOutTask`**；`relayStrategy.kind` 只在 decompose 响应里当展示字符串用（`routes/teams.ts:462` `suggestedApproach`）。
2. **能力闸门是空字段**：`AgentPreset` 声明了 `relay?: boolean` 与 `planAct?: boolean`（`presets.ts:129-132`，注释写着"Whether this CLI agent supports relay/pipeline mode"），但**没有任何 preset 设过 `relay: true`**（`goal: true` 只有 codex 两处，`planAct` 只出现在注释里）。所以 UI 无法判断"这个 agent 能不能当接力的一棒"。
3. **接力棒次根本不在用户工作区里执行（2026-09-03 实现 R1 时实测定位，比原判更严重）**：`team.ts:90` 的 `ensureMemberStarted` 无条件调用 `worktreeManager.getWorktreeCwd()`，而 `worktree-manager.ts:609` 在 `enabled === false`（即 `worktreeIsolation` 未开）时**降级为 `mkdtempSync(tmpdir()/openwork-team-)`**。结果：adapter 进程被启动在随机临时目录，而 `relayChain` 拿到的 `agentCwd` 是 baseCwd（`relay.ts:40` 只在隔离开启时才要 worktree）——两条 cwd 解析路径互相矛盾，**fan-out / relay 里 agent 写的文件永远不落进用户工作区，跑完即丢**。同文件的 dispatch 路径（`team.ts:451`）判断是对的，只有 start 路径漏了。→ 已修：`ensureMemberStarted` 改为仅在 `worktreeIsolation` 为真时申请工作树；`relay-execution.test.ts` 的两个 chain 用例锁住"改动必须落在 baseCwd"。
   附带：`relayChain` 原本把上一棒 `finalText` 原样当下一棒 prompt（`relay.ts:110`），不带工作区改动清单——审查者看到的是"上一位说了什么"而不是"上一位改了什么"。→ 已由 R1 的交接契约修复。

### 4.2 命名冲突（先定，否则会撞车）

产品里已经有一个 **"Relay Sync（接力同步）"** = 云上/云下会话同步接力（`routes/relay-sync.ts`、`relay-sync/service.ts`、前端 `relay/relay-store.ts`），是**端云同步**概念。本方案说的是**多个 CLI agent 之间交接执行**。两者必须区分：

- 产品/UI 文案：**「接力执行」**（英文 `Agent Relay`）；端云那个继续叫 **「接力同步」**。
- 代码命名：接力执行落在 `routes/relay-runs.ts` + `relay-runs/{types,store,runner}.ts`（API 前缀 `/api/relay-runs`），`agent-team/relay-execution.ts` 只承载交接契约（快照/差分/装配）；既有 `relay-sync` 不复用、不重命名。

### 4.3 目标形态：会话的一种运行模式

在会话 composer 的 agent 选择处，把"选一个 agent 跑"扩成"选一种运行方式"：

```
运行方式 runMode
  solo     单一 agent（现状，默认）
  relay    接力：stage[0] → stage[1] → … 前一棒交接给后一棒       ← 本节新增
  fanout   并行：拆解成子任务，多 agent 同时跑（现状 /teams）
  review   接力特例：执行者 → 审查者 →（不通过则回炉，带上审查意见）
```

`relay` 的数据模型（一次运行一个，落 sqlite，不靠内存）：

```
RelayRun(id, sessionId, workspaceId, cwd, runMode, permissionMode,
         stages: [{ order, agentId, role, modelID?, timeoutMs }],
         status: queued|running|awaiting_review|completed|failed|cancelled,
         handoffs: [{ stageIndex, fromAgent, toAgent, briefText, filesTouched[],
                      diffSummary, startedAt, finishedAt }],
         worktree?: { baseBranch, branch, path })
```

**交接契约（这是 relay 的本体，`relayChain` 现在缺的就是它）**：第 i 棒结束时，向第 i+1 棒注入的不只是文本，而是四件套——

1. 原始任务（不变）；
2. 上一棒的**结论正文**（现有 `finalText`）；
3. 上一棒**实际改动的文件清单**（服务端 `relay-execution.ts` 的两次工作区快照差分：`git status --porcelain -uall` + size/mtime 内容指纹，非 git 目录回退遍历；留在服务端是因为交接发生在执行侧，前端 `ChangesPanel` 的派生逻辑看不到棒与棒的边界）；
4. 角色指令（`reviewer` 拿到"只审查不改，输出问题清单"；`primary` 拿到"按清单修复"）。

**与会话 UI 的接法（最小改动路径）**：接力跑在一个**普通会话**里，每一棒产生一对消息（user=交接包、assistant=该棒输出），`info.agent` 写该棒 agentId —— `cli-agent-session.ts:52` 与 `resolveParentId()`(:124) **已经支持同一会话内多 agent 归属与线程串联**，前端 transcript 直接就能按 agent 分气泡渲染，快照轮询也已就绪（文件头注释第 13-15 行说明前端对 busy 的 CLI 会话轮询 snapshot）。因此 relay 不需要新造一套前端渲染，只需要：

- 新增 `POST /api/relay-runs`（202 返回 run）+ `GET /api/relay-runs/:id` + `POST /api/relay-runs/:id/cancel`；服务端把每一棒作为「该会话内该 agent 的一次 prompt」写进 `cli-agent-session`，逐棒状态与改动落 `relay_runs` 表，前端轮询 run 与既有会话快照即可看到进度；
- composer 增加运行方式选择器 + 棒次编辑（选 agent、调顺序、每棒角色与超时）。

### 4.4 分期与验收（每 PR 自带证明，不做半成品）

| PR | 内容 | 验收（可观测） |
| --- | --- | --- |
| **R0 能力闸门（已完成 2026-09-03）** | 7 个可 headless 一次性执行的 preset 标 `relay: true`（`aider`/`claude-code`/`codex`/`codex-goal`/`gemini`/`kimi`/`qwen-code`）；新增 `isHeadlessCapable()` 与 `listRelayCapableAgents()`；`relay` 字段注释写死判据 | ✅ `agent-sidecar/presets-relay-capability.test.ts` 4 pass：声明 relay ⊆ headless-capable、两集合严格相等（漂移即红）、基线名单锁定、交互式 agent（cursor-agent/cline/copilot/tencent-codebuddy/hermes）未被误标。UI 候选断言随 R3 补 |
| **R1 交接契约（已完成 2026-09-03）** | 新增 `agent-team/relay-execution.ts`：工作区快照（`git status --porcelain -uall` + 内容指纹，非 git 回退目录遍历）→ 差分 → `buildRelayHandoff()` 装配四件套（原始任务 / 棒次与角色 / 上一棒结论 / 实际改动清单 + 角色指令）；`relayChain` 经**可选** `buildHandoff` 钩子消费（不传保持旧裸文本接力），`stage-completed` 事件带 `changes`；顺带修 `team.ts` 的 cwd 缺陷（见 4.1 断点 3） | ✅ `agent-team/relay-execution.test.ts` 10 pass：fs 与 git 两路快照的新增/修改/删除（含未跟踪文件被重写靠 size 指纹识别、已跟踪文件首次变脏不误判为 added）；两棒接力第二棒 prompt 含 `- [added] from-writer.md` 与审查者指令；不传钩子时保持旧行为。回归：agent-team+agent-sidecar 221 pass、routes/teams+chat 123 pass、`tsc --noEmit` 无错 |
| **R2 接线到会话（已完成 2026-09-03）** | 新增 `relay-runs/{types,store,runner}.ts` + `routes/relay-runs.ts`（已在 `server.ts` 注册）：`POST /api/relay-runs`（202 返回 run）、`GET /api/relay-runs/:id`、`POST /api/relay-runs/:id/cancel`；`RelayRun` 落 runtime sqlite（`relay_runs` 表，整条 JSON 快照，照 relay-sync/team-store 模式）；每棒走会话既有的 CLI agent 通路（`runCliAgentPrompt`）写进同一会话，agent 归属由 `cli-agent-session` 负责；cwd 取**会话工作区**；棒级超时 + 同会话并发 409 保护；棒数上限 6、不可接力 agent 400。**两处与初版设计的偏差**：① 实时性用轮询不用 SSE——与 relay-sync、`/teams`、CLI 会话快照的既有取数方式一致，且前端对 busy 会话本就轮询 snapshot；② 不经 `relayChain` 执行——那条路自占 adapter 与 cwd，会话通路已有协议降级/真实 HOME/abort/消息归属，复用它的改动更小 | ✅ `relay-runs/runner.test.ts` 6 pass（三棒链每棒拿到上一棒的实际改动、审查角色指令、agent 不可用停链、单棒失败停链、取消竞态不被改回 failed、run 缺失返回 null）+ `routes/relay-runs.test.ts` 9 pass（棒次校验 4 项、POST 落盘可用**第二个 store 实例重开同一库**读出、缺参 400、同会话并发 409、cancel 传导 abortStage 且幂等并释放该会话、未知 id 404）。回归：`bun test src` 1236 pass / 0 fail、`tsc --noEmit` 无错。**端到端真实 CLI 跑（R3 期间补，2026-09-03）**：本机实测 kimi 能真跑一棒并落盘（`added notes/ui-relay4.md`），kimi→kimi 两棒跑通到 completed，第二棒的交接包含「上一棒结论 + `- [added] …` 改动清单 + 审查指令」并输出 PASS。同机其余候选全部跑不完：codex headless 卡在自己 90s 的 prompt timeout（textLen=0）、claude-code 被运行时探测判成 `mode='pty'` 直接拒（`declared headless but detected mode='pty'`）、gemini/kimi 首次尝试报 ACP/prompt 超时，pty 降级一律 0-1ms 失败（无终端）。**两个待修缺口**：① 棒级 `timeoutMs` 只作用于外层 `abortCliSession`，没透传进 `runCliAgentPrompt`，内层 headless 自己的 90s 会先把棒切断——UI 的超时下拉框因此被高估；② `preset.relay` 与运行时探测的 headless 判定可以相互矛盾（claude-code），闸门应以探测结果为准。 |
| **R3 UI（已完成 2026-09-03）** | 新增 `domains/session/relay-run/`：`relay-run.ts`（契约类型 + 发起闸/耗时/diff 摘要纯函数）、`relay-run-api.ts`（`POST/GET /api/relay-runs*` + `/agent-runtimes` 里按 `relay` 标记取候选，不在前端二次推导）、`relay-run-store.ts`（按 sessionId 存运行方式与棒次草稿、run 快照、1.5s 轮询、agent 列表晚到时回填默认两棒）、`relay-run-controls.tsx`（`RelayModeToggle` + `RelayStageEditor` 纯展示 + `ComposerRelayMode` 连接层）、`relay-run-timeline.tsx`（`RelayRunPanel` + 连接层）。挂载：composer 工具条权限开关之后（仅有 sessionId 时），时间线在 composer 上方；`session-surface.tsx` 的 `handleSend` 顶部分流——接力模式改成 POST /api/relay-runs 且清空输入框。**运行方式只给「单跑 / 接力」两项**：fan-out 属团队模式、review 回炉是 R4，未接线的选项不放（不做假按钮）。i18n 新增 `relay_run.*` 中英各 45 条；「接力同步」组件在自己的字典里把按钮改成 发起接力同步 并在文件头写清两个 relay 的边界 | ✅ 活体 DOM（自建隔离通道：Vite:5199 + 带 managed engine 的 openwork-server:47899 + 浏览器脚本驱动，未重启共享的 :8778 实例）：running（进行中/执行中 2.2s/停止接力）→ 展开后显示「本棒收到的输入=原始任务」；completed（两棒真跑通：kimi 执行者 21s `added notes/ui-relay4.md` → kimi 审查者 35s 输出 PASS）；cancelled（停止接力→第一棒 已取消 7.0s、第二棒 已取消）；failed（第二棒失败时链停、原因可读）。单测 `tests/relay-run.test.ts` + `tests/relay-run-dom.test.tsx` 32 pass（含 <2 棒不允许发起、6 棒上限、越界排序、seedBlankDrafts 只回填未编辑过的草稿、四态面板标记）。**注**：验收原写「三态截图」，本机 in-app browser 视口 0x0 无法出图，改用可访问性树 + DOM 文本断言；实测中发现并修掉一个只有活体渲染才暴露的 bug（selector 返回 `?? []` 新数组 → useSyncExternalStore 快照不稳定 → 组件渲染期抛错） |
| **R4 review 回路（1 天）** | `review` 模式的回炉：审查者输出问题清单→未通过则回到执行者，带上清单，`maxRounds` 上限（照 `chat-relay.ts` 的 `DEFAULT_MAX_HANDOFFS=3` 语义）；`plan-act.ts` 的 `requireReview` 真正接上（plan 完成→人工确认→act） | 单测：第 2 轮 prompt 含第 1 轮审查清单；超过 `maxRounds` 收敛为 `awaiting_review` 而不是无限跑 |
| **R5 跨机接力（另案）** | `ssh-relay` + `cloud-context` 接到 R2 的 `RelayRun`：A 棒在本机、B 棒在远端；快照 JSONL 作续传载体 | 故障注入：B 棒机器断连→run 停在 `awaiting`，快照完整；恢复后从 handoff 游标续跑 |

依赖：R0 → R1 → R2 → R3；R4 依赖 R2；R5 独立可推后。

### 4.5 做 relay 前必须先补的安全洞（P0，阻塞项）

`POST /chat/webhook/:channel` 的鉴权是 `"none"`（`routes/chat-channels.ts:141`），并且**没有任何入站签名校验**——`token` 只加在出站请求的 `Authorization` 头（`channels/http-chat-channel.ts:97`、`:158`），Slack signing secret / 飞书 verification token / 钉钉 HMAC 都没验。这条路由会**直接驱动本机真实 CLI agent 跑文件操作**（`chat-relay.ts` I4：每个被 @ 的 agent 独立 spawn）。服务端 host 是可配置的（`server.ts:1035` `hostname: config.host`），一旦不是 `127.0.0.1`，或经 Den 代理暴露，就等于把"任何拿到 URL 的人可在你电脑上让 agent 改文件"开了口子。

relay 一旦从 IM 通道扩到"多棒自动执行"，风险是放大的（接力链上每一棒都在真实改文件）。按 2026-09-03 决策：**R2 之后立刻做**（作为 relay 扩面前的阻塞项）——入站签名校验（按平台）+ 来源 allowlist + 默认只允许显式登记的会话/工作区被远程驱动 + 明确 host 绑定策略。这也是 WorkBuddy 文档里反复强调的"来源校验/绑定身份/高风险任务确认"（`Assistant` 文档第六节）。

**落地状态（2026-09-03）**：
- `chat/inbound-verification.ts` 四平台验签：Slack `v0=` HMAC（±300s 时间窗）/ 钉钉 `sign` HMAC（±1h）/ 飞书 verification token（v2 `header.token`、v1 顶层 `token`）/ 企微 `msg_signature`（sha1 over sorted token,timestamp,nonce,encrypt）。密钥比对走 `timingSafeEqual`，验签一律用**原始请求体字节**（重新序列化 JSON 会因转义差异失配），无验签器的平台 fail closed。
- `routes/chat-channels.ts:200` 入站回调改成五道闸门：通道已登记且 enabled（404）→ 配了 `inboundSecret`（403，未配即不放行）→ 签名合法（401）→ 会话在 `allowedConversations` 内（403）→ `workspaceId` 命中 `config.workspaces` 才作为 agent 的 cwd（403）。**全部通过后才 `enqueueInbound()`**，被拒来源不进 `receive()`/surface 消费链；url_verification 回显也移到验签之后。
- 配套：`chat-relay.ts` 的 `route()` 增加可选 `cwd` 覆写（原来只会用服务端默认 cwd）；`/chat/inbound` 由 `none` 改 `client`（它没有平台签名可验，不再当无人值守入口）；`GET /chat/channels` **保持匿名**，因为 `apps/mobile/src/config.ts:6` 依赖它。管理 API 支持三字段增量保存（省略=沿用，显式空串/空数组才清空），响应只回 `inboundSecretSet` 不回密钥；`channel-store` 老库按 `PRAGMA table_info` 逐个 ALTER 迁移。
- host 绑定策略本就是 `config.ts:50` 的 `DEFAULT_HOST = "127.0.0.1"`，非回环暴露必须显式 `--host`，因此没有新增开关。
- 证据：`bun test src/chat/ src/routes/chat-channels.test.ts` → 88 pass（chat 目录）+ 31 pass（路由/存储），含独立算出的已知答案签名向量、篡改正文/重放/空白名单/未登记工作区四类拒绝路径、老库迁移用例。
- **仍缺两项**：① 企微回调正文是 AES 加密 XML，这里只验签**不解密**，所以企微入站即使签名正确也停在"忽略"（不驱动 agent，但伪造者也拿不到 200）；② 设置页「连接器」还只能填 webhookUrl+token，填不了这三项 → 见任务 #11。

### 4.6 R2 遗留两缺口的收口（2026-09-04）

- **① 棒级超时透传**：`RunCliPromptInput` 增加可选 `timeoutMs`，`attemptRun` 由写死 `0` 改为 `input.timeoutMs ?? 0`（`cli-agent-session.ts`）——`runAgentPrompt` 往下三条路（headless/pty/acp）各自按这个值 kill 进程，单跑不传时仍是各协议默认值，语义未变。`routes/relay-runs.ts` 的端口把棒级 `timeoutMs` 传进去，外层 `abortCliSession` 退为 `timeoutMs + 5s` 的兜底（新常量 `RELAY_STAGE_ABORT_GRACE_MS`）。兜底命中时回报 `${agentId} 这一棒超过 Xms 未完成，已中断`，不再沿用会话层的 `"aborted by user"`——那是用户点停止的措辞，会让时间线说谎。
  证据：`cli-agent-session.timeout.test.ts` 2 pass，用临时脚本注册成假的 headless agent 真跑子进程——`timeoutMs: 600` 时 1.7s 内以 `prompt timeout` 结束（改前会等 headless adapter 的 60s 默认值），`timeoutMs: 20_000` 时正常跑完且输出落进同一会话。HTTP 侧另跑了一次真 kimi：棒级 600ms 的 run 以 `kimi 这一棒超过 600ms 未完成，已中断` 收尾。
- **② 闸门采纳运行时探测**：`POST /api/relay-runs` 在结构校验后过第二道闸（`assertStagesRuntimeCapable` + 纯函数 `relayStageRuntimeBlocker`）——`available=false` 或 `detected.mode ∈ {pty, unsupported}` 一律 400 `agent_not_relay_capable` 并说明原因，且**在落盘与 spawn 之前**拒掉；探测查不到该 agent 时不拦（闸门不比执行层更严，`isAvailable` 开跑前还会判一次）。`probeStage` 是路由的**必填注入项**，`server.ts` 接 `runtimeRegistry.get`——不给"没接就等于不判"的旁路。前端 `relay-run-api.ts` 读同一份 `detected.mode` 标成 `relayUnsupported`，选择器与行尾提示区分「未安装」和「本机跑不完一棒」，默认两棒不再预置跑不动的 agent，发起闸 `relayStartBlockReason` 因此新增必填 `agents` 参数（返回 `relay_run.need_usable_agent`）。
  证据：`routes/relay-runs.test.ts` 新增 6 项（探测缺失不拦、未装拦、实测 pty 拦且理由带 mode、400 且不落盘、同 agent 多棒只探测一次、探测未命中按声明放行）；`tests/relay-run.test.ts` + `relay-run-dom.test.tsx` 覆盖前端判据与标记。活体：本机 `openwork-server:8799` 上 claude-code（探测 pty）与 aider（未装）均 400，kimi+codex 202，取消后两棒终态 `cancelled`。
- **本机实测的可接力面（2026-09-04，会随装了什么变）**：kimi=structured、codex/codex-goal=headless 可当一棒；claude-code/gemini 探测判 pty 被拦；qwen-code/aider 未装。
- **顺带挖到的两个限制（未在本轮改）**：① claude-code 被拦不是"这台机器不行"，是 preset 参数过期——冒烟命令 `claude -p --output-format stream-json hi` 直接报 `When using --print, --output-format=stream-json requires --verbose`，补 `--verbose` 才可能真跑；gemini 的冒烟同样失败（yargs 用法错误，`-p` 与 `--output-format` 组合不被接受）。② 棒级 `timeoutMs` 只约束 prompt 执行，ACP adapter 的 `pool.acquire` 启动预算（20s）不计入，所以 ACP agent 的一棒实测可能比设定值多花数秒才由兜底切断（本次 kimi 9.4s / 设定 0.6s）。
- 回归：`bun test` 全量 server 2492 pass / 1 fail，`tsc --noEmit` 无错；那 1 红（`embedded-lifecycle.test.ts` 与 `workspace-init.test.ts` 二选一，随顺序浮动）在改动前基线同样存在。**过程记录**：本文件最初用 `mock.module` 替换 `agent-runner`，实测把之后加载的 `agent-team` 用例带红 14 条（bun 的 mock 作用域是整个测试进程，`afterAll` 装回真实模块也没能挽回），改成真实子进程后归零——`apps/app` 的 `bun test --isolate` 才是不受此坑影响的跑法。

### 4.7 R4 收口：review 回炉 + 棒次人工闸（2026-09-06）

- **回炉回路**：`relay-runs/review.ts`（新）解析审查棒判定——**最后一行**是 `PASS`/`通过` 才算通过（`不通过 / 未通过` 显式排除，判成通过等于把最该回炉的一棒放过去），未通过时按列表行取问题清单（≤50 条、单条 ≤400 字，无列表行时退回正文，免得人看不到依据）。`runner.ts` 在失败的审查棒**就地插入**「执行者带清单重做 + 审查者再审」两棒：记录新增 `slot`（发起时第几棒，重做后不变）与 `round`（轮次），`index` 只是数组下标、插入后整体重排；棒号在交接包里仍按发起时的棒数报（回炉不会把"第 2 棒"变成"第 4 棒"）。`maxReviewRounds` 缺省 2、上限 5、`1` = 不回炉；用尽仍不收敛 → `awaiting_review`，**不是** failed。记录总数上限 24（保护单条 run 的 JSON 体积与时间线）。
- **人工闸**：棒次新增 `requireApproval`，这棒完成即 park。`plan → 确认 → act` = 首棒标这个 + 次棒执行，没有第二套机制。**刻意让 requireApproval 优先于自动回炉**：用户显式要求"这棒完成后进来确认"，就不该先被机器消耗掉一轮重做。`POST /api/relay-runs/:id/review {action: approve|revise, feedback}`：approve 就地续跑剩余棒；revise（feedback 必填）追加一棒（人工驳回）或两棒（回炉闸门）重做，`humanFeedback` 作为独立段「## 人工反馈（必须先处理）」进 prompt；人工发起的重做不受 `maxReviewRounds` 限制——那不是失控自动循环。决策路由**先读 body 再读 run**：从"读到停在闸上"到"写回 running"之间不能再有 await，否则并发两次 approve 各起一个执行器把同一串棒跑两遍（已加并发用例）。停在闸上的 run 仍占用会话（`findRunningBySession` → `findOccupying`，SQL `status IN ('running','awaiting_review')`），`cancel` 现在能从闸上收尾并清 gate。
- **`plan-act.ts` 的 `requireReview` 仍是死字段，且本轮刻意不去"假装接上"**：全仓 grep 只有它自己、`types.ts` 的类型再导出、`server/README.md` 一行提到，零执行消费者；它绑的是 `AgentTeamHandle` + 自持 adapter + cloud-context 产物，与接力"跑在同一个真实会话上"的执行路不同。已在该字段上写明"未接线 + 真正在跑的是 relay 侧这条"，避免下一个人再按它找入口。
- **前端**：棒次编辑器加每棒的「需确认」开关与「审查回炉上限」选择器（弹层加宽到 33rem）；时间线加轮次徽标、审查判定徽标（通过/未通过）、闸门面板（闸门类型 + 服务端给的 `reason` + 问题清单 + 接受并继续 / 按反馈重做（无反馈时禁用）/ 取消，决策失败原因留在面板上）；`awaiting_review` 不轮询但非终态（`isRelayRunParked`）。新增 `GET /api/relay-runs?sessionId=` + 纯函数 `pickRestorableRun` + store `restore`：刷新后找回仍可能有后续的那串（终态不抢占面板）。
- 证据：
  - 单测（server）：`relay-runs/review.test.ts` 11 项、`relay-runs/runner.test.ts` 18 项（两轮回炉、上限收敛为 awaiting_review、`maxReviewRounds=1` 直接问人、approve/revise、记录上限、闸优先）、`routes/relay-runs.test.ts` 31 项（HTTP 全流程、并发决策、按会话列表、闸上取消放行）、`relay-execution.test.ts` 钉住"重做轮只报轮次"。
  - 前端：`tests/relay-run.test.ts` + `tests/relay-run-dom.test.tsx` 共 49 项；`apps/app` 全量 `bun test --isolate` 1373 pass / 0 fail；两包 `tsc --noEmit` 无错。
  - **真机（隔离 lane：自建 server `:8791` + workspace `/tmp/r4-lane/ws`，不碰共享实例）**：真实 codex 四棒走完 `执行 → 闸 → 人工驳回 → 重做 → 闸 → 通过 → 审查 → 收尾`。第 1 棒建 `R4-NOTE.md` 后停在 `stage_approval`；`revise` 反馈"文件名改 R4-REVISED.md"→ 第 2 轮棒实际做了 `deleted R4-NOTE.md, added R4-REVISED.md` 且 `resumed=true`（续用同一 codex 原生会话）；第二次闸 `approve` → 审查棒正文以单独一行 `PASS` 收尾、被判 `verdict=pass` → 综合棒引用上一棒结论收尾。终态 `completed`、`gate=null`、`finishedAt` 非空。脚本 `tmp/relay-gate-e2e.mjs`，日志 `tmp/relay-gate-e2e.log`。
  - 真机顺带纠正两件事：① **codex exec 拒绝在非受信任（非 git）目录运行且失败正文为空**——第一版 lane 因此整串 failed（I1 停链是对的，但这是 relay 的前置条件，值得写进工作区要求）；② 重做棒的轮次注释原写"上一版未通过审查"，人工驳回的重做用它等于对时间线撒谎，已改成只报轮次。
  - 未做实机的一段（按证据边界如实标注）：审查棒**判 fail 后的自动回炉**只在单测与 HTTP 假端口里验（真机那轮审查一次就 PASS，没触发回炉）；闸门面板的三个按钮未在浏览器里点过（其请求路径由 HTTP 用例覆盖）。
  - **浏览器实测（官方 lane：`pnpm dev:headless-web --detach` → web 5178 + server 8778，CDP `evaluate_script` 驱动真实 React）**：脚本 `tmp/relay-gate-ui.mjs` 把 composer 切到接力、打开棒次弹层后：改前每棒 `data-relay-stage-gate=off`、`aria-pressed=false`，回炉上限 `value=2`、选项 `["不自动回炉","2 轮","3 轮","5 轮"]`；点第一棒的开关 → 该棒 `on`/`aria-pressed=true` 且第二棒仍 `off`，把选择器改成 1 → 文案「不自动回炉」。截图 `tmp/shots-relay-gate/relay-gate-editor.png`（**本轮模型无视觉输入，截图未被人/模型看过，结论只建立在 DOM 值上**）。

## 5. 已定决策（2026-09-03 用户拍板）

| # | 议题 | 结论 |
| --- | --- | --- |
| 1 | relay 做到哪一步 | **R0–R4 全做**，含 composer 运行方式 UI 与 review 回炉回路 |
| 2 | A 档三项是否与 relay 并行 | **不并行**。relay 先到底，其后按 **A6 项目真源 P0 → A2/A3 资料库团队空间+AI 修订** 串行 |
| 3 | IM webhook 无签名校验（4.5）何时修 | **R2 之后立刻做**，作为 relay 扩面前的阻塞项 |

**理由（留档，避免重复讨论）**：A6-P0 要换项目数据的真源与传输层，A2/A3 要新建权限模型与文档修订状态机，relay R2/R3 要动 `cli-agent-session` 与 composer —— 三条压在同一个 checkout 上，任何一条返工都会把另外两条的测试基线掀翻。relay 不依赖新真源，而 A2/A3 的权限模型应当长在 A6-P0 之上，所以 relay 先、A6 中、A2/A3 后。

## 6. 事实核对方式

```bash
# relay 引擎没有任何 route 消费者
rg -n "relayChain|broadcastToAll|runPlanPhase|openSshTunnel|CloudContextStore" apps/server/src -g '!agent-team/*'
# /teams 执行路径只有 fan-out
rg -n "fanOutTask|executeCollabPlan" apps/server/src/routes/teams.ts
# 无 preset 声明 relay/planAct
rg -n "relay: true|planAct: true" apps/server/src
# 会话内多 agent 归属与线程串联已存在
sed -n 46,130p apps/server/src/cli-agent-session.ts
# IM 入站只有 webhook、无签名校验
sed -n 141,170p apps/server/src/routes/chat-channels.ts
# 项目服务端仍只有 3 张表
rg -n "CREATE TABLE" apps/server/src/projects/project-store.ts
# 资料库团队空间/发布/人机双写/邮箱 在 app 侧零命中
rg -n "团队空间|发布为网站|划词|修订建议|mailbox" apps/app/src
# WorkBuddy 文档正文（本轮抓取）
ls prds/workbuddy-refactor/wb-docs-2026-09/text | wc -l
```
