# 02 · OpenWork 差距诊断（对标 WorkBuddy 全系）

> 依据：上一轮代码实况核查（apps/app、apps/server、ee/apps、apps/mobile、i18n、evals）+ 本轮全站通读 + 120 张截图读图。
> 修正：早期 `full-diagnostic-analysis.md` / `roadmap.md` / `gap-checklist.md` 多处结论已滞后，本文以当前仓库实况为准。

## 1. 结论：定位差 > 功能差

WorkBuddy 是腾讯闭源商业全矩阵（桌面+移动+小程序+IDE+插件+CLI+企业版，绑定腾讯生态/12 模型）。OpenWork 是开源、本地优先、50+ Provider、MCP 原生、OpenCode 内核。**复刻其"执行链路完整度"（云上接力/多端协同/IM/计费）与"专家/专家团"抽象，价值远大于复刻桌面端 UI 细节。**

## 2. 已追平 / 已具备（不属升级优先项）

| 能力 | OpenWork 落点（证据） |
|---|---|
| 三栏布局 + 八大模块侧边栏 | `domains/session/sidebar/`、`app-sidebar.tsx`、`sidebar-nav.ts` |
| Ask/Craft/Plan 三模式 | `domains/session/chat/task-mode.ts`、`frameTaskPrompt` |
| 右侧结果区（artifact/workspace-files/changes/browser） | `domains/session/panel/`（`artifact-panel`、`changes-panel`、`workspace-files-panel`）+ `panel-tab-store` |
| 权限模式（默认权限/完全访问 + 自动应答） | `surface/composer/permission-mode-store.ts` |
| @ 上下文引用（code/docs/git/terminal/rules mentions） | `surface/composer/{code-,docs-,git-,terminal-,rules-}mentions.ts` + `mention-*` |
| 多 Agent 编排引擎（拆解/调度/汇总） | `agent-team/{supervisor,scheduler,synthesizer,plan-act,cost-efficiency-router,message-bus}` |
| 团队持久化（已从内存 Map 升级） | `routes/team-store.ts`（SQLite）+ `team-persistence.test.ts` |
| 文档生成（docx/pptx/xlsx/pdf） | `opencode-plugins/openwork-office-generation.ts` + `.opencode/skills/office-*` |
| IM 四通道 adapter | `chat/channels/{wecom,feishu,dingtalk,slack,http}-chat-channel.ts` + `channel-store.ts` |
| OpenClaw 技能兼容 | `openclaw-import-export.ts` |
| Relay Sync 引擎 | `relay-sync/{merge,resume,service,store,types}.ts`（含测试） |
| 移动端脚手架 | `apps/mobile`（React Native + Expo，7 screen） |
| 评测 L1 规格层 | `evals/specs` testkit（77 spec，CI 跑） |

## 3. 差距矩阵（按 severity）

### 🔴 P0 完全缺失（无代码，商业闭环/差异化主线）

| # | 能力 | 现状证据 |
|---|---|---|
| G1 | **计费 Credits 双轨**（积分档位/倍率/扣减策略/用量可视化 + 组织配额） | 全仓 `credit` 仅 1 处无关命中；`usage.ts` 仅基础；Den 无 Credits 配额 |
| G2 | **语音输入/语音对话/TTS**（桌面 + 移动） | 全仓 `voice/speech/asr/whisper` 命中均无关变量，无模块 |
| G3 | **多端协同「连接电脑」**（远程续聊/停止/设备级+对话级状态/锁屏远程） | `relay` 仅 FE `relay-store/status`，无手机↔桌面控制面 |
| G4 | **远程 IM 助理产品化**（微信/企微/QQ/飞书/钉钉 卡片式设置 + 绑定/解绑） | 仅 `chat/channels` 引擎 adapter，无助理产品层 |

### 🟡 P1 部分实现（引擎有、产品层缺）

| # | 能力 | 现状证据 | 缺口 |
|---|---|---|---|
| G5 | **专家 / 专家团** | `experts/{expert-store,skills-expert}`；`agent-team` 引擎成熟 | 无专家团产品抽象与 UI；专家=薄壳，与 agent-team 双轨 |
| G6 | **移动端 App 完整形态** | `apps/mobile` 7 screen（Assistant/Automations/Chat/ExpertDetail/Experts/Projects/Settings） | 缺 Homepage/Sidebar/Model/Attachments/Task-Execution/Share/Auto/Multidevice/WeChat-Open ≈ 8 页 |
| G7 | **自动化增强** | `domains/automations` 有列表 + 编辑器 + store + templates | 缺对话式创建、测试运行、暂停恢复、推送到小程序 |
| G8 | **资料库（Library）三载体 + 发布** | `domains/knowledge/library-page` | 缺 MD/CSV/HTML 三载体联动、轻量发布为网站、多人协作/划词评论 |
| G9 | **项目增强** | `domains/projects/projects-page` | 缺模版创建、5GB 容量显示、邀请审批流、任务流转打包 |
| G10 | **任务管理 6 态 + 筛选面板** | `domains/sessions/{session-filter,status-badge,detail,share}` | 6 态枚举与筛选面板待对齐字号/日期筛选 |

### 🟢 P2 低优先（锦上添花 / 定位差异大）

| # | 能力 | 说明 |
|---|---|---|
| G11 | 我的邮箱（Agent 邮箱 + 邮件引用卡片） | 无；定位偏腾讯生态，ROI 低 |
| G12 | 设计创意（Ardot 画布集成） | 无；OpenWork 可用浏览器/前端设计 skill 替代 |
| G13 | 人机双写（划词 AI 编辑工具栏） | 无；可作为预览面板增强 |
| G14 | 小程序 | 无；roadmap 决策 #8 已排除（走 React Native 移动端） |
| G15 | CodeBuddy IDE/插件/CLI 形态 | OpenWork 已基于 OpenCode（≈ CLI）；IDE/插件非本项目 surface，不复刻 |
| G16 | 企业版后台页（研效度量/Playbook/知识库/专家管理/Connector/IP白名单/日志） | Den 有基础；深度不足但属 ee/Den 演进项 |

## 4. 结构性诊断（比功能缺更关键）

1. **团队/协作语义三轨割裂**：前端 `collab/`（走 Den `collab-hub-page`）与 `projects/`（本地）与 server `agent-team`（编排引擎）三处"团队"语义并存，数据源与执行路径不同，是未来一致性的最大隐患。
2. **"专家"是薄壳而非抽象**：`experts/` 只做 store+skill 绑定，真正编排在 `agent-team`；产品概念（专家=人设+方法论+工具链，专家团=拆解/并行/整合）与工程实现未统一，会双份维护。
3. **计费真空**：模型 50+、本地优先，但没有 Credits 度量与配额层，"免费开源"与"Den 定价"之间缺变现闭环与成本失控护栏。
4. **i18n 名存实不全**：`en.ts` 2192 key vs `zh.ts` 1332 key（约 39% 缺失）；10 语名义齐全但无 key 对齐 CI，漏译静默回退英文。
5. **评测金字塔偏科**：L1 规格层强，但 L2 质量层（`evals/quality/` 刚建骨架）/ L3 一致性层（Relay Sync 故障注入）/ L4 冒烟层（每日用户旅程）未落地；语音/移动/接力这类"体验型"能力缺少可观测断言，重演"靠截图判断"的旧模式。
6. **文档漂移**：`full-diagnostic-analysis.md` 的 G1"移动端 App 无"、roadmap 的"团队内存 Map"等结论已不成立，需按本文刷新基线。

## 5. 竞对 vs 我方（战略层，避免误复刻）

- WorkBuddy 强在**腾讯办公生态纵深**（腾讯文档/ima/乐享/微信/企微）与**全终端矩阵**；这些是 OpenWork 不应也无必要逐项复刻的。
- OpenWork 的护城河是**开源 + 任意 Provider + MCP 原生 + 本地优先**；应把资源投在"云上/云下接力（Relay Sync）"与"专家/专家团产品化"这两个差异化卖点，而非拼 UI 清单。