# WorkBuddy 深度分析工作树（feature/workbuddy-deep-analysis）

> 本工作树 =「全面通读 WorkBuddy 官方文档全系 + 深度读图 + OpenWork 差距诊断 + 升级方案」的产物。
> 数据来源：https://www.codebuddy.cn/docs/ 官方文档站（2026-08-26 直播抓取），并叠加 `prds/workbuddy-refactor/` 既有调研、58 张桌面端 + 62 张移动端截图逐一读图。

## 文档索引

| 文件 | 内容 |
|---|---|
| `01-workbuddy-full-audit.md` | WorkBuddy 全系（桌面/移动/小程序/IDE/插件/CLI/企业版）站点地图 + 功能清单 + UI 读图结果 |
| `02-openwork-diagnosis.md` | OpenWork 逐项差距诊断（按 surface 分层） + 结构性问题 |
| `03-upgrade-plan.md` | 需升级功能清单（按优先级）+ 分阶段升级方案 + 关键页面复刻 UI 规格 |

## 结论速览（TL;DR）

1. **桌面端 UI 已基本追平**：三栏布局、Ask/Craft/Plan、右侧结果区（概览/工作空间文件/浏览器/变更）、权限模式、工作空间选择器等在 OpenWork 已有落点；差距已从"有没有"变成"对齐命名与细节"。
2. **真正缺口在四条主线**（详细见 02/03）：
   - 计费闭环（Credits 双轨）—— 完全缺失
   - 云上/云下接力（Relay Sync）—— 引擎已有，产品化与移动端未接
   - 团队语义统一（Expert/专家团/项目 多轨并行）—— 引擎成熟但产品层割裂
   - 体验型能力可测性（语音/移动/接力）—— L2/L3/L4 评测未建
3. **移动端是最大单一缺口**：现仅 7 个 screen 脚手架，WorkBuddy 移动版 15 页 + 多端协同 + 双模式执行均缺。

## 注意

- 本文档为"诊断 + 方案"，**不写实现代码**。逐项实现按仓库 `AGENTS.md` 的 demo-driven 流程（`/voiceover` → spec → testkit tape）推进。
- 既有三份调研（`full-diagnostic-analysis.md` / `roadmap.md` / `gap-checklist.md`）已滞后于当前代码，本文档以当前仓库实况为准做了修正（如 teams 已用 SQLite 持久化、`apps/mobile` 已存在、`relay-sync`/`synthesizer` 引擎已就绪）。