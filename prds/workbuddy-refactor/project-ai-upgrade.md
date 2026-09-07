# 项目（Projects）升级：从"看板搬运"到"AI 驱动的项目容器"

日期：2026-08-30 · 作者：Qoder agent · 状态：待决策

## 0. 本文件的证据边界（先说清楚，避免按想象做决策）

| 依据 | 是否可用 | 说明 |
|---|---|---|
| WorkBuddy 官方文档抓取 `workbuddy-docs-research/html/project.html`、`memory.html` | ✅ 已逐字读取 | 项目/任务/资产/记忆/连接器/自动化的官方语义，本文件第 3 节直接引用 |
| 用户提供的 5 张截图（动态/计划/任务/资产/引导页） | ⚠️ **本模型无图像输入，看不到像素** | 页面结构按用户文字描述采信；具体控件、字段命名、配色布局未核对 |
| 本仓库源码 | ✅ 逐文件核对 | 全部结论带 `文件:行` |
| 上一轮实测（fan-out 5.6× token、teams 真执行） | ✅ 有截图与日志 | 见 `prds/implementation-audit-2026-08-29.md` 与 `tmp/team-shots/` |

> 需要像素级对齐时（第 7 节"逐页方案"的细节层），换一个支持视觉的模型把这 5 张图再读一遍。

## 1. 一句话诊断

差距不在界面，在于**项目里没有任何一个"真实存在的对象"**：项目数据只活在浏览器 localStorage，"任务"不是会话而是清单项，底部输入框只会跑 5 条正则，动态是渲染时从 `createdAt` 编出来的，知识沉淀是一个只有三个字段的便签表。所以 WorkBuddy 的"项目=团队上下文容器 + AI 自动注入"这条主线，我们目前**一层都没有**，先把界面复刻得再像也只是给空壳贴膜。

## 2. 现状：四层都是断的

### 2.1 数据层——两套实现，零连接

- 前端：`apps/app/src/react-app/domains/projects/project-store.ts:1-16` 自述"a fully local-first model (no backend)"，`PERSISTED_PROJECTS_KEY = "openwork:projects:v2"`（:111）写入 localStorage。
- 服务端：`apps/server/src/routes/projects.ts:4-16` 只有 4 类东西——模板 CRUD、邀请、成员、容量（13 个端点，SQLite 表 `project_templates` / `project_invites` / `project_members`，见 `apps/server/src/projects/`）。
- **前端对 `/api/projects*` 的调用数：0**（`grep -rn "projects/invites|projects/templates|api/projects" apps/app/src` 无命中）。
  → 结论：项目主体没有真源；已经建好的服务端那半截也没人用。多人、多端、AI 写回、审计，全都没有落点。

### 2.2 上下文层——有壳没有注入

`Project` 里确实存了 `skills[] / experts[] / connectors[] / threadId / workspaceId`（`project-store.ts:95-106`），也确实绑了一个真实 OpenCode 会话（`project-detail-panel.tsx:523-548` 懒建 thread 并渲染会话面板）。但：
- 没有任何地方把这些绑定拼进模型上下文（会话是"空白会话"，项目配置只是标签）。
- 官方语义里这恰恰是项目的**第一价值**："成员在项目中发起任务时，这些共享配置会自动注入，无需每次重复设置"（`project.html`·项目配置）。

### 2.3 执行层——"chatbot 驱动项目"= 5 条正则

`projects/project-commands.ts:3-39`：`新建任务/完成任务/分配 X 给 Y/切换计划`，不匹配的一律 `note` 落进 `activityEvents` 文本。不调用模型、不产出结构、不改变任务图。

### 2.4 沉淀层——三个便签字段

`knowledge/knowledge-store.ts:7-19`：`{title, description, content, sourceType}` 的 localStorage CRUD。无检索、无出处、不与项目/任务关联、不注入上下文。官方模型是"资料库内容以 **RAG** 形式注入任务上下文，Agent 也可通过 read-file 读取"（`project.html`·项目资产）。

### 2.5 动态页——渲染期伪造

`project-detail-panel.tsx:1049-1064`：事件在 render 时从 plan/task 的 `createdAt` 派生，全部标 `category:"mine"`，没有 actor、没有真实动作时间、没有可见性。官方动态是按**受众**分三类：与我有关 / 成员动态 / 自动化（仅自己可见）。

### 2.6 顺带纠正一处我上一轮的判断

我按"伪造数据"删掉了资产页的容量条（依据是 `usedGB = totalTasks * 0.12`）。核对后确认：服务端 `projects/project-service.ts:14` 有 `DEFAULT_CAPACITY_BYTES = 5GB` 且 `computeCapacity` 走真实工作区字节数。**删得对，但理由要修正**：问题不是"没人算容量"，而是"5GB 配额是抄 WorkBuddy 的话术"（他们存储依托腾讯网盘，见 `project.html`·存储配额）。我们本地优先，没有配额可展示。正确形态：显示真实占用，不显示配额条。

## 3. WorkBuddy 项目到底是什么（据官方文档，逐条）

1. **两层结构：项目 → 任务**；"一个任务对应一个对话和一个工作空间"。官方模型里**没有 Plan 这个实体层**。
2. 项目 = 共享上下文容器：`指令 / 连接器 / 专家 / 技能 / 资料库 / 成员`，发起任务时自动注入（指令拼入上下文、资料库以 reference 进入、个人记忆拼入上下文）。
3. 计划页（用户图 2）是**任务的视图**：日历 / 甘特 / 表格 / 看板，同一批对象不同投影。
4. 任务的三种协同：分享（链接）/ 转交 / 多人协作；协作任务里个人授权连接器全部禁用，仅公共授权可用。
5. 任务流转打包四件套：产物 + 自动生成的进度摘要 + 自定义字段（标题/描述/处理人/状态/截止日期）+ 附加附件；接收方基于完整上下文继续。
6. 资产 = 项目统一文件中心：成员上传 + **任务产物入库存档** + 记录更新人/更新时间 + RAG 注入。
7. 自动化是"一种特殊任务"（定时触发、个人级、仅创建者可见）。
8. 记忆是**个人级、模型自动抽取、每晚整理、仅本人可见、可编辑/删除/一键关闭**；项目级共识走资料库，不走记忆。

对照我们：1 我们做成了三层，2 完全没有，3 只有看板+列表，4 只有 assignee 字符串，5 有 UI 壳（`packageTaskForTransfer`，`project-store.ts:275-276`）但无上下文复制，6 只有 task/evidence 名字列表，7 有（`automations`，8 条 client 路由），8 有（settings Memory 走 Den）。

## 4. 四个核心设计决策（建议照此定，再谈界面）

**D1 砍掉 Plan 实体层：项目 → 任务（=会话），计划降级为"视图 + 里程碑"。**
现在 `Project.plans[].tasks[]`（`project-store.ts:80-95`）导致：任务不能跨计划移动（`moveTask` 要传 from/to plan，:265）、甘特/日历没有稳定排序键、AI 拆解要先猜放哪个计划。改成任务带 `milestone?` / `dueAt?` / `order`，视图层做筛选投影。

**D2 任务必须是会话，不是清单项。**
`Task` 现在只有 `title/status/evidence/subtasks/assignee`（:44-60）。要的是：`taskId ↔ {threadId, workspaceId, role, status, dueAt, assignee, artifacts[]}`。这是"图三：每个任务都跟新建任务一致"的唯一实现方式，也是"沉淀"能成立的前提——没有会话就没有可提炼的过程。我们已有可复用的东西：`getThreadSurface/createThread` 已在项目面板接好（:523-548），缺的是**任务到会话的 1:1 建模**与权限角色。

**D3 AI 写回走"有界工具 + 人确认"，不走自由文本解析。**
给 agent 一组项目工具（`project.task.create / update / move / assign / asset.save / event.post / plan.replan`），注册到 openwork-server（模式照 `routes/teams.ts` 的 `"client"` 鉴权 + `addRoute`），写回前一律产生**变更提案**，UI 上确认才落库。理由：上一轮 teams 的教训就是"空壳路由 + 假状态"，而正则命令是同一类假。

**D4 沉淀分三层，每层都要有出处。**
① 事件流（append-only，谁/何时/对哪个对象/可见性）→ 动态页真源；
② 资产（文件+产物+链接，记录来源与更新人）→ 资产页真源；
③ 经验（决策/踩坑/可复用模式/协作约定，`provenance: [taskId…]`，状态=候选/已确认）→ 需要**人确认才成为项目共识**，且能回链到产生它的会话。
知识图谱是③的一种投影视图，不是自动生成的新数据源——不要把"自动长出一个图谱"当卖点写进 UI。

## 5. 目标模型与现有资产的映射

```
Project(id, name, instruction, status, workspaceId, createdAt…)
 ├ Binding(kind: skill|expert|connector|mcp, ref, authMode: public|personal)
 ├ Member(userId, role: owner|admin|member|guest, joinedAt)
 ├ Task(id, title, threadId, workspaceId, status, milestone, dueAt, assignee, collabMode)
 │   ├ Artifact(kind: file|link|table|deck, storageRef, fromTask, savedBy, savedAt)
 │   └ Proposal(id, mutations[], createdBy: agent|human, status)     ← AI 写回的载体
 ├ Event(id, actor, kind, subject, visibility: all|mine|member|automation, at)  ← append-only
 ├ Insight(id, kind: decision|pitfall|pattern|convention, statement, provenance[], status)
 └ Automation(现有 automations 域，作为 Project 的一种 Task 来源)
```

| 需要的能力 | 直接复用 | 需新建 |
|---|---|---|
| 持久化 | `TeamStore` 模式（`routes/team-store.ts` + `runtime-db.ts`，按路径缓存 sqlite 连接） | `ProjectStore`（含上面 6 张表） |
| AI 拆解 | `agent-team`：`fanOutTask` / supervisor / `generateDecomposition` / 三档策略（maxSubtasks 1/3/6） | "项目→任务草案"映射 + 确认闸 |
| 并行执行与工作树 | `worktree-manager`、`/teams` 真执行链路（上一轮已接通） | 任务级 team 绑定 |
| 文件与产物 | `routes/files.ts`（session 作用域 read/write-batch/ops、workspace content） | 产物→资产入库动作 |
| 上下文注入 | `openwork-context-projector.ts`、composer capability framing、experts 文件化 store | 项目上下文装配器 + 注入清单可见化 |
| 通知/远程 | `chat-channels`（IM）、`relay-sync`、devices | 事件→通知映射（阻塞/到期/@我） |
| 检索 | `SearchKnowledge`/QMind（外部，仅研发侧） | 产品内检索：先 BM25+文件级，接口留位 |

## 6. AI 驱动的四个闭环（这才是产品的本体）

**闭环 A · 拆解**：底部输入框输入目标 → 装配项目上下文（指令+资产 TopK+已确认经验+个人记忆）→ `generateDecomposition` 产出任务草案（标题/里程碑/负责人建议/依赖/预估子任务数）→ UI 以 diff 形式确认（含成本披露：并行 fan-out 的 token 代价，用已实测口径，不写假价格）→ 落库并生成任务会话。
护栏：草案必须先落盘再可见；`no_agent_available` 是真空态，不许假成功。

**闭环 B · 推进**：任务会话产出 → 自动写 Event、更新 `status` 建议、把关键产物挂到任务；里程碑风险（逾期/阻塞/长时间无活动）→ 生成"项目摘要卡"+ 经 IM 通道 ping 负责人。
护栏：AI 只能提"状态变更提案"，自动生效需项目级开关且默认关。

**闭环 C · 复用（注入的可解释性）**：每个任务顶部显示"本任务继承了什么"（指令/资产/专家/技能/连接器/经验），点开即来源。可解释性不是锦上添花——不这样做，用户无法理解"为什么 AI 这次懂了"，产品价值就不可感知。

**闭环 D · 沉淀**：项目收尾（或里程碑完成）→ 生成"项目复盘草案"：决策与放弃项、踩坑与规避方式、可复用模式（含可下载为 Skill/模板的候选）、协作元数据（哪类任务谁做得快、返工集中在哪）。经验条目默认 `候选`，人确认后进入项目共识并可被后续任务检索。

## 7. 逐页方案（对齐你的 5 张图）

| 页面 | 现在 | 目标 | AI 介入点 | 我看不到的细节（需你或视觉模型补） |
|---|---|---|---|---|
| 引导页（图五） | 卡片列表 + 模板 + 搜索（真实存在） | 加：我加入的/全部（服务端成员真源）、每卡真实进度与最近活动 | 无 | 卡片字段顺序、封面/头像组、排序项 |
| 动态（图一） | 渲染期伪造事件 + 底部输入框 | **Event 真源** + 三类筛选（与我有关/成员动态/自动化）+ 文件/任务子筛；输入框改为"提案生成器" | 日/周项目摘要、风险预警、@我判定 | 输入框位置是否常驻、右栏任务列表内容 |
| 任务（图三） | 看板列 + 清单项 | 任务=会话（复用 NewTask/SessionSurface）+ 进度/关联群聊/产物/引用四面板 + 分享/转交/协作三态 | 任务内产物自动入面板、转交时自动打包上下文 | 左列图标列含义、面板字段 |
| 计划（图二） | 仅看板 + 列表 | 同一批 Task 的四视图：看板/日历/甘特/表格；里程碑与 `dueAt` 为唯一排序键；拖拽改期 | 甘特自动排期建议、逾期重排 | 甘特是否含资源/泳道、表格列集合 |
| 资产（图四） | task/evidence 名字列表 | 真实文件中心：上传 + 产物入库 + 类型筛选（文档/表格/图片/记录/链接）+ 更新人/时间 + 真实占用（无配额话术）+ 检索注入开关 | 产物→资产一键沉淀、经验条目候选 | 进度环 13/25 26% 的口径、筛选 tab 全集 |

## 8. 我们能赢在哪（有实测支撑，别只对标）

1. **真并行**：上一轮实测 5 个子会话并行（子会话创建 +10/+14/+19/+23s 且区间重叠）。WorkBuddy 官方模型里"一个任务对应一个对话"，没有任务内多 agent 并行的说法；豆包"工作小队"被公开实测为串行接力。→ 项目级 fan-out + worktree 隔离是我们独有的执行强度。
2. **成本诚实**：我们能显示"这次拆解 6 个子任务、3 个成员并行、token 代价约为单 agent 的 N 倍（实测口径）"。竞品在这块普遍是黑箱。
3. **可审计**：Event + Proposal + provenance 三件套，回答"这条结论/变更是谁（哪个 agent）在什么时候基于什么做的"。
4. **开放性**：任意 CLI agent 与 50+ 模型进项目；本地文件优先，企业版再加 Den 管控。

## 9. 分期落地（每个 PR 自带验收，不做半成品）

| PR | 内容 | 验收（可观测） |
|---|---|---|
| **P0 项目真源** | `ProjectStore`(sqlite) + `/api/projects` CRUD/成员/事件 + 前端 store 换 transport + localStorage→服务端一次性迁移 | `apps/server/src/routes/projects*.test.ts`；前端传输测试（断言 origin+Bearer，照 `team-api.test.ts`）；迁移后同一项目两实例可读 |
| **P1 任务=会话** | Task↔thread 1:1；任务详情复用会话面板；分享/转交/协作三态与角色 | testkit spec：项目里建任务→任务内真实会话跑完→产物出现在任务面板；CDP 截图三态 |
| **P2 动态与事件流** | append-only Event（actor/kind/visibility）替换渲染期派生；三类筛选；删除伪造 | 单测：任一 mutation 产生且仅产生一条正确 Event；grep `activity_filter` 派生代码为 0 |
| **P3 计划四视图** | 日历/甘特/表格 + 拖拽改期 + 里程碑；删 Plan 实体（含数据迁移） | 视图切换的确定性单测 + 截图四视图；迁移测试（旧三层→新模型不丢任务） |
| **P4 AI 拆解与提案** | 项目工具集（有界）+ Proposal 确认闸 + 成本披露 | 端到端：一句话→草案→确认→任务落库；`no_agent_available` 真空态测试；提案未确认不落库 |
| **P5 资产与沉淀** | 产物入库 + 真实占用 + 检索注入 + 复盘草案 + 候选经验确认 | 端到端：任务产物→资产→下一任务被检索命中（注入清单里可见）；grep 无假配额/假计数 |
| **P6 组织级共享**（依赖 D5） | `scope:"org"` 的 Den 权威存储 + 邀请链接/管理员审批接 Den auth + 本地只读缓存与提案回写 + 冲突规则 | 两台客户端对同一 org 项目：A 的变更在 B 可见且可追溯；离线编辑产生提案而非静默覆盖 |

依赖顺序：P0 → (P1, P2 并行) → P3 → P4 → P5。P4/P5 是"AI 驱动"与"沉淀"的兑现点，但必须建在 P0-P2 的真源上，否则又是贴膜。

## 10. 明确不做

- 不显示 5GB 配额/百分比条（我们没有云配额）；只显示真实占用字节。
- 不做"自动生成知识图谱"的宣传口径；图谱是经验的投影，需要人确认条目。
- 不在没有服务端真源前做"成员头像墙、协作动态"这类会逼着我们填假数据的界面。
- 不把 Plan 保留成第三个实体（D1）。
- 不引入第二套测试栈（vitest/testing-library 欠账另案）。

## 11. 已定决策（2026-08-30 确认）

| # | 决策 | 结论 |
|---|---|---|
| 1 | 真源位置 | **本地 openwork-server SQLite**（复用 `TeamStore`/`runtime-db` 模式），接口形状按可复制到 Den 设计 |
| 2 | 破坏性建模 | **D1（删 Plan 实体）+ D2（任务=会话）都做**，含 localStorage→服务端迁移，旧数据不丢 |
| 3 | 多人协作 | **接 Den auth 做真邀请/审批**（服务端 `project_invites`/`project_members` 表已有，缺 auth 与入口） |
| 4 | RAG | 先本地检索（BM25/文件级）+ 接口留位；要换 QMind/组织知识库另案 |
| 5 | 交付顺序 | **地基先行：P0 真源 → P1 任务=会话 → P2 事件流**，之后 P3 视图 / P4 AI 提案 / P5 沉淀 |

### D5（由决策 1 × 决策 3 引出的必须接受项）：权威源分"个人 / 组织"两级

决策 1 与决策 3 不能同时白拿：项目对象若以本地为权威，别人的客户端就读不到它，"共享项目"不成立。不用"以后再解决"糊过去，本方案显式定义两级权威：

```
Project.scope = "personal" | "org"
  personal → 权威 = 本地 SQLite；无协作者；UI 不出现成员/邀请
  org      → 权威 = Den；本地是带版本号的只读缓存 + 变更提案队列（proposal → 云端提交）
```

硬约束与代价：

- **P0-P5 只做 personal**：真源、迁移、任务=会话、事件流、AI 提案、沉淀全部在个人范围内跑通；引导页**不出现成员墙、@所有人、邀请按钮**。
- org 级共享（邀请链接 + 管理员审批 + 跨客户端可见）单列为 **P6**，需要 Den 侧项目对象存储与冲突规则（本地那套 JSON 表单不能直接当共享权威用），且冲突策略（append-only 事件 + 逻辑时钟 vs 最后写入胜出）在 P6 内设计。
- P0-P2 期间，已有的 `project_invites` / `project_members` 表**继续不被 UI 调用**，避免"表里有数据但只是我本机数据"被误当成共享状态。

**结论性代价**：本轮拿不到 WorkBuddy 的"多人共享项目"这个核心卖点；拿到的是它的前提（真源 + 会话化任务 + 真事件流）。若这不符合预期，则应把决策 3 撤回为"本轮不做多人界面"，其余四项不变——**不要**在个人真源上直接接 Den 邀请，那会产出一套看起来共享、实则各机孤立的数据。

## 12. 附录：本文件的事实核对方式

```bash
# 前端无服务端项目调用
grep -rn "projects/invites\|projects/templates\|api/projects" apps/app/src
# 5 条正则命令
sed -n 1,40p apps/app/src/react-app/domains/projects/project-commands.ts
# 动态是渲染期派生
sed -n 1049,1070p apps/app/src/react-app/domains/projects/project-detail-panel.tsx
# 服务端只有模板/邀请/成员/容量
sed -n 1,20p apps/server/src/routes/projects.ts
grep -n "DEFAULT_CAPACITY_BYTES" apps/server/src/projects/project-service.ts
# WorkBuddy 项目官方语义
python3 - <<'PY'   # 去标签读 html
import re,html;s=open('prds/workbuddy-refactor/workbuddy-docs-research/html/project.html',encoding='utf-8').read()
s=re.sub(r'<script.*?</script>|<style.*?</style>','',s,flags=re.S);print(html.unescape(re.sub(r'<[^>]+>',' ',s)))
PY
```
