# 01 · WorkBuddy 全系产品审计（功能 × UI）

> 全部内容来自 `codebuddy.cn/docs/` 官方站，七大板块逐一通读；UI 结论来自对 120 张截图的读图 + 官方文档的页面规格表。

## 1. 七大板块站点地图

| 板块 | 路径 | 规模 | 定位 |
|---|---|---|---|
| WorkBuddy 桌面端 | `/docs/workbuddy/` | 60+ 页 | 全场景 AI 办公工作台（复刻核心） |
| WorkBuddy 移动端 | `/docs/workbuddyapp/` | 15 页 | 桌面端配套 App，双模式执行 |
| WorkBuddy 小程序 | `/docs/workbuddymini/` | 14 页 | 微信内轻量入口，与移动端同构 |
| CodeBuddy IDE | `/docs/ide/` | 48 页 | 产设研一体工作台，对话即编程 |
| CodeBuddy 插件 | `/docs/plugin/` | JS 壳页 | VS Code/JetBrains/微信开发者工具/Xcode/VS 插件 |
| CodeBuddy CLI | `/docs/cli/` | 150+ 页 | 命令行工具（CodeBuddy Code） |
| 企业版 | `/docs/enterprise/` | 20 页 | SaaS 企业版 / 专有云企业版 |

### 1.1 WorkBuddy 桌面端（复刻核心，全量）

- **入门**：Overview、Quickstart、Changelog、Download-History、Create-Task、Task-Management、Conversation、Results、FirstTask
- **功能详解**：Task-Bar（新建任务栏）、Design-Idea（设计创意）、Assistant（助理）、Project（项目）、Expert-Center（专家）、Skills-Market（技能）、Ispiration（灵感）、Mailbox（我的邮箱）、Connector（连接器）、Library（资料库：Content-Management / Collaboration / Lightweight-Publish）、Knowledge-Base（腾讯文档 / IMA 知识库×6 / 乐享 / Cowriting）、Automation-Guide（自动化）、Right-Sidebar（右侧边栏）、Setting（系统设置）、Permission-Modes（权限）、Memory（记忆）、Model（模型）、Data（数据管理）、Feedback（帮助反馈）
- **实践案例 ×11** + 高效小技巧 + 零成本 Skill 精选 ×10
- **助理接入**：微信助理 / 微信客服号 / 企微 / QQ / 飞书 / 钉钉
- **账号**：Pricing（定价）、Credits（积分说明）、Plan（套餐）、Usage（用量）、Billing（账单）、Invoice（发票）

### 1.2 WorkBuddy 移动端（15 页）

`quick-start/{Overview,Quickstart}` + `features/{Homepage,Sidebar,Create-Task,Model,Attachments-and-Skills,Task-Execution,Share,Auto,Expert,Multidevice,WeChat-Open}` + Settings

### 1.3 WorkBuddy 小程序（14 页，与移动端同构）

`quick-start/{Overview,Quickstart}` + `features/{Homepage,Sidebar,Create-Task,Select-Model,Attachments-and-Skills,Task-Execution,Share,Settings,Auto,Expert,Multidevice,WeChat-Open}`

### 1.4 CodeBuddy IDE（48 页，详见既有 `codebuddy-ide-docs-research.md`）

Introduction / Getting-Started / User-guide（Overview、Agent-Mode、intentional-Chat、Code-Completion、Context、Slash-Commands、Rules、Memory、MCP、Preview、Deploy、Figma）/ Features（Plan-Mode、Subagents、Skills、Hooks、Model）/ 企业版 4 页 / 账户计费 6 页 / Release Notes

### 1.5 CodeBuddy CLI（CodeBuddy Code，150+ 页）

- 入门：overview / quickstart / installation / common-workflows / interactive-mode / headless / troubleshooting / best-practices / large-codebases / workflows / workflow-stdio-protocol
- 配置：settings / models / memory / statusline / terminal-config / env-vars / codebuddy-dir / monitoring / ide-integrations / acp / acp-meta-reference / gitlab-ci-cd / devcontainer / mcp / mcp-apps / tool-defer-overlay / slash-commands / keybindings
- 高级：sub-agents / **agent-teams** / skills / hooks-guide / plugins / plugin-marketplaces / checkpointing / worktree / **remote-control** / web-ui / wecom-bot-setup / daemon
- 自动化：goal / scheduled-tasks / channels
- 安全：security / iam / permission-modes / permissions / bash-sandboxing
- 参考：cli-reference / hooks / plugins-reference / costs / tools-reference / channels-reference / http-api / prewarm
- SDK ×10 / release-notes ×大量

### 1.6 企业版（20 页）

- 入门：Overview、Login、SaaSQuickstart、PrivateQuickstart
- 后台：CloudAgent（企业智能体）；账号管理（企业管理员 / 企业微信集成 / 飞书集成 / 基础设置）；研效度量；模型管理；知识库；Playbook；Skill 管理；专家管理；自定义指令；Connector 管理；安全管理（IP 白名单 / 日志管理）
- 购买：Pricing、Purchase、Voucher

## 2. 核心功能审计（复刻依据）

### 2.1 桌面端信息架构（三栏）

- **左侧边栏**：新建任务 / 助理 / 项目 / 专家·技能·连接器 / 自动化 / 更多（资料库·灵感）+「任务(11)」「空间(6)」分组 + 底部头像。
- **中间对话区**：任务标题栏（对话内搜索 / 分享 / 历史提问 / 详情面板 4 操作）+ 消息流 + 底部输入栏。
- **右侧结果区**：下拉「概览」切换 4 视图 —— **概览 / 工作空间文件 / 浏览器 / 变更**（读图确认，非早期文档的"产物/全部文件/变更/预览"）。

### 2.2 新建任务栏（Composer）—— 读图确认的精确规格

自上而下：
1. 顶部场景标签行（横向滑动的快捷入口）：文档处理 / 金融服务 / 高考我帮你 / 更多 …
2. 输入框 placeholder：`今天帮你做些什么？ @引用对话文件，/调用技能与指令`
3. AI 吉祥物（猫耳机器人）浮于输入框右上角
4. 控件行（左→右）：`[工作模式 Craft/Ask/Plan ▾]` `[Auto ▾]` `[技能 ▾]` `[连应用 ▾]` `[默认权限 ▾]` 然后 `+` `☆` `🎤` `↑发送`
5. 底部 `📁 选择工作空间 ▾` → 展开「从新工作空间开始 / 打开本地工作空间」

**工作模式是三档 + 召唤专家**：模式下拉展开显示 Craft（可执行文件操作/命令）、Ask（仅读文件）、Plan（擅长制定多步骤计划）、召唤专家；每项下挂 `Tools - Built-in`（文件及系统操作 / 任务管理 / 网络搜索）。

### 2.3 权限与安全沙箱（读图确认）

- 「默认权限」面板：`当前为默认权限，所有操作都会在安全沙箱约束内进行，超出范围会请求你的允许` + `允许完全访问` 开关。
- 完全访问二次确认弹窗：`确认开启完全放开？` + 风险说明 + 勾选 `我已了解风险，并愿意继续` + `取消 / 确认开启`。

### 2.4 结果区（读图确认）

- 右侧栏顶下拉 `概览` ▾ 四视图：**概览（✓）/ 工作空间文件 / 浏览器 / 变更**，选中项右侧绿勾。
- 产物以对话内文件卡片出现（文件类型彩色图标 + 文件名 + 浏览器/外链图标）+ `查看所有产物 (1) >`。
- 底部消耗显示：`共消耗 ♦ 68.54  GLM-5.2`。
- 人机双写：「⌘ AI 编辑」按钮附着在文件预览卡片。

### 2.5 项目（团队协作，读图确认）

- 主页 hero：`多人协同，打造超级团队` + `+ 新建项目` + `我的项目` 卡片 + `从模版创建`（产品需求/团队知识库等）。
- 新建项目弹窗：`项目名称` + `指令`（textarea，右挂`选择模板▾`）+ 可选`连接器/专家/技能`（各带 `+ 添加`）+ `取消 / 确定`。
- 资产 5GB 容量显示；任务流转打包产物+摘要+自定义字段。

### 2.6 连接器（读图确认）

- 弹窗：`个人授权 / 公共授权` 双 Tab；卡片列表（乐享 / 腾讯文档 / Notion），卡片 = 图标 + 名称 + 描述 + `...` 菜单 + `去连接`。

### 2.7 自动化（读图确认）

- 添加自动化任务弹窗：`名称` + `提示词`（挂`Auto▾`/`技能`）+ `执行频率`（周期/按间隔/单次）+ `每天 ▾` + `09:00` + `连接器（未选择0 / +添加）` + `测试运行 / 取消 / 创建`。
- 支持表单创建与对话式创建（自然语言解析）；模板（新闻推送/周报/体检预约/学习计划）；推送到小程序。

### 2.8 专家 / 专家团（读图确认）

- 专家 = 角色（人设 + 方法论 + 工具链）；专家团 = 协作执行（团长拆解 → 并行 → 整合）。
- 对话中专家团显示：团队头像（如「软件开发团队」）+ 成员头像与状态（交付总监✓ / 工程师✓ / QA 工程师✓）。

### 2.9 记忆 / 邮箱 / 设计创意 / 轻量发布

- 记忆：每晚更新摘要、对话式编辑（告诉记住/忘记）、从其他 AI 导入、不消耗积分。
- 我的邮箱：Agent 专属 `xxx.agent@agent.qq.com`，收信/发信，对话内「邮件引用卡片」预填充。
- 设计创意：接入 Ardot 画布，对话生成设计稿 / 框选+对话局部修改 / 生成应用。
- 轻量发布：产物「分享→发布为网站」生成 `workbuddy.link/p/{id}`，可微信/二维码分享。

### 2.10 商业化（积分体系）

- 体验版 500 分/月；标准 99 元 4000 分；高级 199 元 9000 分；旗舰 999 元 50000 分。
- 模型倍率 x0.xx；扣减策略优先最早到期；自动任务数 / 模型调度 / 项目数 / 成员数 / 助理数随档位解锁。
- 企业版：SaaS 198 元/人/月（1 坐席起，2000 积分/人/月团队共享）；专有云 316 元/人/月（100 坐席起）。

### 2.11 移动端 App（15 页，差异化核心）

- 双模式执行：☁️ 云上（云端沙箱）/ 🖥 本机（远程操控桌面端）。
- 多模态输入：文字 / 语音（按住麦克风）/ 拍照 / 相册（≤5 张）/ 手机文件 / 腾讯文档 / 系统分享入口。
- 输入栏常驻模型名（Auto ▾）；模型面板 12 款带能力标签（推理/视觉）+ 积分倍率。
- 工具面板 6 项：拍照 / 照片视频 / 手机文件 / 腾讯文档 / 定时任务 / 专家中心。
- 自动化（表单 + 对话创建，测试运行/暂停恢复）；专家中心（搜索/分类/分享/详情/开始对话）。
- 多端协同：桌面端「允许移动端连接」开关；设备级（在线绿点/离线红点）+ 对话级（运行中/等待输入/已完成/已停止）状态；锁屏远程。

## 3. 读图结论汇总（可复刻的 UI 资产组件清单）

| 组件 | 关键规格 |
|---|---|
| Composer | 场景标签行 + 输入框 + 吉祥物 + 5 下拉控件行 + 工作空间选择 |
| 模式下拉 | Craft/Ask/Plan/召唤专家 + Tools-Built-in 子菜单 |
| 权限面板 | 说明文案 + 允许完全访问开关 + 二次确认弹窗（勾选风险确认） |
| 结果区 4 视图 | 概览/工作空间文件/浏览器/变更（绿勾选中） |
| 文件卡片 | 类型彩色图标 + 文件名 + 浏览器/外链图标 + ⌘AI 编辑 |
| 项目 | 新建项目弹窗（名称/指令/连接器/专家/技能）+ 模版创建 |
| 连接器 | 卡片列表 + 个人/公共授权 Tab + 去连接 |
| 自动化 | 名称/提示词/执行频率(周期·间隔·单次)/连接器 + 测试运行 |
| 专家团 | 团队头像 + 成员头像状态（✓） |
| 消耗条 | ♦ 积分 + 模型名 常驻显示 |