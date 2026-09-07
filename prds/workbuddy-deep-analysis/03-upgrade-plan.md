# 03 · 升级方案（需升级功能 + 分阶段路线图）

> 每条升级都标注：目标 surface、依赖、UI 规格要点、验证方式（遵循仓库 `AGENTS.md` 的 `evals/specs` testkit tape）。
> 不写实现代码；逐条按 demo-driven 流程（`/voiceover` → spec → run-tests → 证据）推进。

## 1. 优先级总览

```
主线 A（P0）：计费闭环 Credits 双轨          ← 商业基座，先于一切规模化
主线 B（P0）：团队语义统一（专家/专家团）      ← 差异化卖点，引擎已成熟只差产品层
主线 C（P1）：移动端完整形态 + Relay Sync     ← 深度端点：接云上/云下接力
主线 D（P1）：桌面端残留 UI 对齐（自动化/项目/资料库/任务筛选）
主线 E（P2）：语音、多端协同、IM 助理产品化、i18n 对齐 CI、评测 L2/L3/L4
```

## 2. 主线 A —— Credits 双轨计费（P0）

**目标**：保留自带 API key 的同时，引入组织 Credits 配额与个人用量可视化。

**分解**：
- A1 度量层：`usage.ts` 扩展为 per-session / per-model token 与积分（倍率）计量，落地 DB。
- A2 Credits 模型：定义积分档位与模型倍率表（体验/标准/高级/旗舰 四级 + llama 组织配额）。
- A3 Den 侧：org Credits 配额 + 成员消耗 + 扣减策略（优先最早到期）+ 用量/账单 API。
- A4 UI：`domains/settings/usage-view.tsx`（已存在）升级为积分 + 倍率 + 模型名常驻消耗条（对标桌面端 `共消耗 ♦ 68.54 GLM-5.2`）。

**验证**：L1 spec 覆盖"超额拦截 / 倍率换算 / 双轨切换"；`usage.test.ts` 扩展。

## 3. 主线 B —— 团队语义统一：专家 / 专家团（P0）

**目标**：收敛 `collab` / `projects` / `agent-team` 为单一 Team 域，并把"专家"从薄壳升级为产品抽象。

**分解**：
- B1 抽象统一：专家 = Agent 定义（system prompt + 方法论 + 技能包 + 工具链），建在 `agent-team` 之上；专家团 = Supervisor(团长) + 成员 + 依赖图调度 + Synthesizer(汇总)。
- B2 持久化统一：`routes/team-store.ts`（SQLite）承载专家/专家团/项目一致模型；淘汰 `collab` 走 Den 的割裂路径。
- B3 产品 UI：专家卡片网格（能力/擅长/任务示例）+ 专家详情页 +「开始对话」+ 专家团卡片（成员头像 + 状态✓，对标读图「软件开发团队」）。
- B4 对话内团队展示：成员头像 + 状态（交付总监✓/工程师✓/QA✓）接入 session。

**验证**：L1 spec（fan-out→fan-in 编排、团队持久化重启恢复）；L2 quality（专家编排 golden set）。

## 4. 主线 C —— 移动端完整形态 + Relay Sync（P1）

**目标**：补齐 8 个缺页 + 双模式执行 + 接力同步，把"云上/云下接力"做成差异化卖点。

**分解**（对标移动端 15 页）：
- C1 页面补齐：Homepage（顶部导航/环境切换/欢迎区/快捷入口/输入栏）、Sidebar、Create-Task、Model（12 款 + 能力标签 + 倍率）、Attachments-and-Skills、Task-Execution、Share、Auto、Multidevice、WeChat-Open。
- C2 双模式：☁️ 云上（Den worker-runtime 沙箱）/ 🖥 本机（复用 `headless-threads` transcript 协议远程操控桌面端）。
- C3 多模态输入：语音（依赖主线 E 语音）、拍照/相册、手机文件、系统分享入口。
- C4 Relay Sync：复用 `relay-sync/`（merge/resume/service）打通云上↔本机上下文接力与冲突合并。

**验证**：L1 新增 RN driver（Maestro）；L3 一致性层（断网/云端接力/双端并发写/冲突合并故障注入）。

## 5. 主线 D —— 桌面端残留 UI 对齐（P1）

| 项 | 升级内容 | UI 规格要点（已读图） |
|---|---|---|
| D1 自动化增强 | 对话式创建 + 测试运行 + 暂停恢复 + 推小程序 | 弹窗：名称/提示词(Auto/技能)/执行频率(周期·间隔·单次)/每天·09:00/连接器 + 测试运行/取消/创建 |
| D2 项目增强 | 模版创建 + 5GB 容量 + 邀请审批 + 任务流转 | 弹窗：项目名称/指令(+选择模板)/连接器/专家/技能 + 取消/确定；hero「多人协同，打造超级团队」 |
| D3 资料库 | 三载体(MD/CSV/HTML)联动 + 发布为网站 + 协作 | 我的文档/团队空间分区 + 目录树 + 划词评论修订 |
| D4 连接器 | 卡片形态对齐 | 个人授权/公共授权 Tab + 服务卡片(图标+名称+描述+去连接) |
| D5 任务管理 | 6 态文案 + 状态/日期筛选面板 | 进行中/已完成/失败/待处理/规划中/已归档 + 重置按钮 |
| D6 结果区命名对齐 | 概览/工作空间文件/浏览器/变更 四视图 + 消耗条 | 下拉`概览▾`四视图绿勾选中；`共消耗 ♦… 模型名` |

## 6. 主线 E —— 语音 / 多端协同 / IM 助理 / i18n / 评测（P2）

- E1 语音：桌面级语音输入 + 移动语音（按住录音松开发送）+ TTS；`packages/handsfree` 已有骨架可扩展。
- E2 多端协同：桌面端「允许移动端连接」开关 + 设备级（绿/红点）/ 对话级（运行中/等待输入/已完成/已停止）状态 + 锁屏远程。
- E3 IM 助理产品化：企微/飞书/钉钉/Slack 卡片式设置页 + 绑定中/已绑定状态（复用 `chat/channels` adapter）。
- E4 i18n 对齐 CI：新增 `scripts/i18n-audit.mjs`（已存在）升级为 key 对齐校验，en/zh 差异阻断；补齐 zh 800+ key。
- E5 评测补齐：L2 质量层（`evals/quality/` golden set + LLM judge）、L3 一致性层（Relay Sync 故障注入）、L4 冒烟层（`evals/specs/daily-journey.slow.test.ts` 已存在，扩展 IM/接力节点）。

## 7. 明确不复刻（降噪）

微信小程序、CodeBuddy IDE/插件/CLI 形态、腾讯文档/ima/乐享 云集成、Agent 邮箱、Ardot 画布集成 —— 或定位差异大、或 OpenWork 已有替代（OpenCode≈CLI、frontend-design skill≈设计创意、浏览器预览≈预览/发布）。

## 8. 落地节奏建议

```
周期 1：主线 A（Credits 度量+双轨） + 主线 B 抽象统一/专家 UI        → 2 条 P0 立主线
周期 2：主线 C 移动端补页 + Relay Sync 打通                          → 差异化卖点成型
周期 3：主线 D 桌面端 UI 对齐（6 项小批量）+ E4 i18n CI               → 复刻度补齐
周期 4：主线 E（语音/E2 多端/E3 IM 助理/E5 评测）                     → 体验闭环
```

> 每周期均先 `write-a-spec`，spec 覆盖批准脚本全帧，`run-tests` 出 testkit tape 再算完成（`AGENTS.md` 强制）。