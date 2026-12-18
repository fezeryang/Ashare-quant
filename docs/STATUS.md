# STATUS.md — Investment OS 当前状态快照

> 更新时间：2026-12-18T23:49+08:00（北京时间 2026-12-18 · v0.9.16-prod）  
> 当前模式：**正式投研与真实数据工作台（`RESEARCH_AND_RISK_CONTROL`，严禁任何模拟报价、虚拟成交与工程搭建文档露出；实盘交易通道物理锁定 `DISABLED_PLAN_ONLY`）**

## 1. 环境与仓库实测状态

| 检查项 | 实测事实 |
|---|---|
| 当前运行环境 | Linux `4.19.0-gvisor` x86_64，4 vCPU，4.0 GiB RAM |
| Node.js 运行时 | `v22.23.5`（已启用 `node:sqlite` WAL 本地持久化与 `tsx --test`）、npm `10.9.9` |
| Python 运行时 | `3.11.2` + `sqlite3` `3.40.1`（`sidecar/tushare_bridge.py --check` 与 `sidecar/windows_qmt_sidecar_readonly.py --check` 均正常）；云端容器未安装 `tushare`/`pip3` 第三方包 |
| AI 推理引擎（DeepSeek / MiniMax 套餐） | 已接入并实测连通 **`deepseek-v4-pro`** / `deepseek-reasoner` / `deepseek-chat` / `deepseek-flash` 与 **MiniMax 套餐接口**（`https://api.minimaxi.com/v1`，实盘拉取并实测通过 **`MiniMax-M4`**、**`MiniMax-M3.1-Flash`**、**`MiniMax-M3`**、**`MiniMax-M2.7`**、**`MiniMax-M2.7-highspeed`**、**`MiniMax-M2.5`** 及 `MiniMax-M2.5-highspeed` / `M2.1` / `M2`）；服务启动自动拉取目录（`bootstrapLlmModelCatalogs`）且支持总览卡片「拉取并验证连通」（`POST /api/system/llm-probe`）；全面启用 SSE 流式（`150s` 看门狗 + `300s`/`360s` 上限）、`thinkingEffort` 思考度与大白话防造词输出 |
| Tushare / 公开行情通道 | Tushare 中转代理具备 `<=100次/分钟` 流控与 `4次 × 30秒` 重试；当上游 Token 不可用或空交易日时，自动切换至东财数据中心全市场公开实盘通道 `FULL_MARKET_EASTMONEY_PUBLIC`（含 `market_daily_cross_sections` 5 日全市场真实横截面 SQLite 缓存、**5,206 只 A 股 / 126 行业 / 60 只龙虎榜 / 48 条 7×24 快讯**、腾讯批量真实 OHLC 覆盖与科创板成交量归一化、北证 50 新浪 25 日 K 线回退，绝不退化为 6 只样本或伪造报价） |

## 2. 已实现且通过验证的核心能力

1. **大盘核心指数、全行业板块、双环 2026 动态策略中枢与个股领涨/领跌交互图谱（`MarketSectorPanel.tsx`, `market-structure/*`, `marketSectorEngine.ts`, `marketSectorService.ts`, `storage.ts`, `server.ts`）**：
   - **双环情绪博弈与 2026 反教条策略中枢（`AdaptiveStrategyDashboard.tsx`）**：基于 5,579 只真实 A 股计算追涨环（`O-1`）、抄底环（`O-2`）、`R-O4` 强势股补跌预警、现代 P05 尾端跌幅与 5 日相对量比、热点四层分级矩阵（`主流`/`次主流`/`支流`/`退潮观察`）及可折叠「经典游资策略（养家/asking）→ 2026 实情动态修正」对照表，坚持反教条动态校准（单票上限 `≤10%–20%`、剔除 ST/一字跌停/A-B8 巨量跌停压顶、3–5 日短打时效窗）。
   - **4 子页签紧凑架构与折叠空间**：拆分为「大盘与轮动全景」「板块深拆与个股图谱」「全市场领涨领跌榜（支持柱图榜 / 全市场量价气泡图 / asking 人气超跌体检 3 模式）」「DeepSeek AI 深度诊断」4 个聚焦子页签；8 大宽基指数、反教条校准表、板块套利链、明细表与 AI 完整报告均支持一键折叠。
   - **板块内与全市场领涨/领跌股交互气泡图/双向柱图与行内 AI 诊断**：单板块覆盖 Top 8 领涨股（7 态）与 Top 8 领跌股（6 态），气泡图支持 `量比×当日` / `换手×3日` 轴切换、`全部/领涨/领跌` 过滤、四象限实时计数、策略角色着色与防重叠标签；板块深拆内置可折叠「龙头溢价 × 同板块低位套利链（R-C5/C6）」与行内 DeepSeek 流式 AI 诊断（输出双环定性与 2026 校准要点）。
   - **全链路跨模块精准跳转**：顶层页签与子页签切换置顶滚动，打通「总览 ↔ 大盘与板块 ↔ 行情终端 ↔ DeepSeek 情报（含短线雷达双环联动监控条）」双向零错乱跳转。
2. **DeepSeek 投研情报、短线龙头可视化过程与二阶先手预判引擎（`FR-04` + `FR-05`，`IntelligenceHubPanel.tsx`, `ShortTermRadarSubPanel.tsx`, `ShortTermVisualBoard.tsx`, `SafeMarkdownProse.tsx`, `MidShortFactorQaSubPanel.tsx`, `ResearchReportView.tsx`, `SkillRegistrySubPanel.tsx`, `markdownBlocks.ts`, `shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `midShortFactorEngine.ts`, `intelligenceQaService.ts`, `aiHarnessService.ts`, `harnessGuard.ts`）**：
   - **A 股短线龙头可视化看板、实时 SSE 过程追踪与防事后前瞻推演（第 1 默认子页签）**：
     - **雷达可视化图谱**：内置 180° 情绪温度 SVG 仪表盘（5 态情绪区间 + 封板率/上涨占比/晋级率对比条）、Top 7 主线题材资金共振强度条形图、交互式「先手潜伏与龙头量价象限散点图」（横轴放量倍数 × 纵轴收盘承接强度，标注「先手蓄势黄金区」，支持点击节点查看个股并直达 K 线或财报因子）。
     - **SSE 5 阶段实时可视化过程（`/api/intelligence/short-term-radar/ai-forecast-stream`）**：实时流式展示「安全护栏核验 → 信息新鲜度门禁与过期剔除 → 全市场量价·主线·先手特征提取 → DeepSeek 二阶预期差推演（实测心跳计时） → 实盘价位锚定与落盘」全过程，并将各阶段实测耗时与指标持久化至 SQLite，支持历史回溯。
     - **信息源透明审计与防事后复盘门禁**：硬过滤超过 `24h` 的过期快讯、超过 `7日` 的旧公告以及「收评/午评/涨停复盘/龙虎榜复盘」类事后复盘，以堆叠构成条 + 「已纳入推演 / 已剔除过期与事后复盘」交互清单完整披露模型到底分析了哪些新鲜信息、剔除了哪些过时内容。
     - **比竞争者多走一步（二阶预期差 + 实盘价位战术标尺 + 完整 GFM Markdown 排版）**：输出「市场明牌共识 → 二阶前瞻传导 → 领先窗口」对比图（量化市场拥挤度 vs 先手优势）、校准 SVG 价位战术标尺（`止损价 — 现价 — 触发价 — 博弈上沿` + 预期盈亏比 + 竞争者盲区），并通过零 HTML 注入的 `SafeMarkdownProse` / `SafeInlineMarkdown` + 容错 JSON 解析精准渲染独立反方陷阱卡片与推演正文（支持表格、标题、加粗、列表、代码与引用块），严格只读，绝不自动下单。
   - **A 股中短线 6 维因子拆解与排雷引擎（5–60 交易日）**：完全基于 SQLite 真实落库的 PIT 财报三表、日频估值、前复权日线与巨潮公告，确定性计算 6 大因子（盈利加速度与业绩拐点 `22%`、现金流含金量与排雷红线 `18%`、事件催化与预期差反馈 `20%`、估值赔率与安全边际 `15%`、量价趋势与筹码结构 `15%`、A 股交易微观与风控 `10%`），内置近 60 日排雷红线扫描、`ATR(14)` 统计波动参考带与逻辑失效条件，并支持「一键同步财报与行情补齐因子」。缺失维度与未接入卖方一致预期均显式标注 `UNAVAILABLE`。
   - **财报/公告智能问答与深度研报引擎**：内置「精准问答」与「深度研报」双模式、4 类 A 股中短线快捷投研指令、模型路由选择；自动注入 6 因子拆解、近 6 期 PIT 三表与 `<untrusted_disclosure_document>` 隔离的巨潮 PDF 原文切片；输出结构化 6 栏结论、安全纯 React GFM Markdown 排版正文、可点击核验的原文页码引用、可折叠认知六分层证据及一键沉淀为 `OpportunityThesis`。
   - **情报事件与 PDF 溯源 + 8 项 Skill 能力中心**：支持巨潮公告强制刷新、PDF 全文关键词检索、PIT 双时间戳分离、断点暂停/恢复/取消、独立反方证伪与人工复核签认；8 项标准化 Agent Skills 与 8 个只读工具注册表均保持零写/交易权限，`INJ-01`..`INJ-04` 及越权下单提示词 100% 拦截。
3. **券商级全市场 A 股实时搜索、8 源情报档案与个股全维交互前瞻终端（`FR-01` + `FR-04`）**：
   - 支持按 6 位代码、中文简称或拼音首字母跨 **5,589** 只全 A 股检索与板块过滤；「全维诊断与前瞻」子视图（`StockPredictiveCockpit.tsx`）集成可点击 5 维评分抽屉、嵌入式 **8 源实时情报档案与买方多维交叉核验矩阵**（`StockIntelDossierPanel.tsx`，直采主力/超大单/散户 10 日资金流、两融、卖方 3 年 EPS 共识、大宗机构席位、个股新闻、机构调研、行业研报与巨潮公告，支持交互分组柱图与 4 路实证切换）、可吸附支撑/压力梯子、交互式 SVG 1–5D 价格走廊标尺与只读盈亏比/双环仓位预算沙盘。
4. **实战化量化选股、交互式 DCF 敏感性矩阵与 2026 双环联动（`FR-06` + `FR-07` + `FR-09`）**：
   - 「量化与估值」提供实盘 4 模式量化选股器与 3 套动态策略池一键联动；DCF 估值支持 Reverse DCF 市场隐含 5Y 增速反推与双环择时共振，**5×5 `WACC × g` 敏感性矩阵 25 格全可点击**，点击任意单元格实时检视隐含空间并一键「套用此 (WACC, g) 重算 DCF」。
5. **DeepSeek 买方投委会 (IC) 360° 推演与全站交互可视化**：
   - 「DeepSeek 情报 → 个股360°前瞻预测」（`StockPredictiveForecastSubPanel.tsx`）融合 8 源实时情报（`<untrusted_market_intelligence>` XML 沙箱隔离）与买方交叉核验矩阵，输出 IC 决策评级、概率加权期望收益 `E[R]`、非共识预期差、资金真相核验、可交互验证/证伪催化时间轴与 30 日事前验尸；全市场 7×24 快讯扩充宏观政策与全球映射通道；「大盘与板块」与「短线雷达」全面升级交互（8 指数 20 日归一相对强弱交互对比图、全市场直方图分位点击、板块四象限三 X 轴切换与悬停读数、短线情绪 5 区间点击规则与主线动态排序）。
6. **全局当前联动标的与核心图表交互/缩放/副图对齐升级（v0.9.3-prod）**：
   - **全站统一 `activeSymbol` + `recentSymbols` 联动上下文**：在总览首页、顶栏全局搜索、侧边栏最近快切、行情终端、大盘与板块、DeepSeek 情报、量化与估值、组合账簿、接口探测与事前风控试算任一处选择代码，全站跨模块自动带入并 `localStorage` 持久化。
   - **K 线、估值带、回测曲线与板块热力图交互升级**：行情 K 线新增实时十字准星 OHLCV+指标 HUD、时间周期缩放（`近1月`–`全部`）与双向同步 `MACD`/`RSI`/`KDJ` 副图；量化估值新增本地毫秒级 `/api/terminal/bars` 支撑的交互式 PIT `PE±1σ`/DCF 估值带（联动 5×5 矩阵悬停情景预览）与三表财务趋势双联图，回测净值升级为双联净值+动态回撤交互缩放图；大盘板块新增可切换全行业热力方阵并与左侧领涨/领跌 Top 10 双向悬停高亮。
7. **「大盘与板块」深度 AI 交互可视化研判图谱与 109 行业客观分位指纹（v0.9.4-prod）**：
   - **客观基线 vs AI 研判严格分层**：右侧 `SectorDetailDrawer` 新增「109 行业客观量价分位指纹」（5 条可交互分位条 + 权重/题材偏度标尺 + 5日→3日→当日斜率折线），「大盘与轮动全景」新增「双环情绪二维周期坐标图」（4 象限可点击对照），彻底消除单日浅层文字替代深度研判。
   - **DeepSeek 结构化可视化研判套件（`SectorAiVisualBoard.tsx`）**：融合 109 行业分位、8 领涨 + 8 领跌微观筹码与 `<untrusted_market_news>` 隔离的 7×24 快讯，在抽屉行内与完整 AI 工作台渲染 5 大可交互图谱（AI 五维对比雷达、成分股胜率×风险博弈象限、SVG 资金轮动流向桑基图、次日条件情景概率推演板、反方排雷风险概率×冲击矩阵），长篇文本默认折叠；旧版纯文本归档诚实提示重跑，绝不编造 AI 评分。
8. **后台异步多源 AI 深度研判与 `deepseek-v4-pro` 复杂推演框架（v0.9.5-prod）**：
   - **三层研判与真伪隔离**：消除单日阈值规则充当深度结论的隐患，未研判的板块定性（如「缩量弱修复」「主流」「支流」）与个股战术角色（如「先手潜伏」「真龙核心」「趋势中军」）统一显式标记为 `量价初筛（待 AI 复核）`；独立后台 Worker（`POST /api/ai-deliberation/trigger` 202 非阻塞队列 + `(scope, tradeDate)` 幂等去重 + 4 阶段进度落盘）默认使用 **`deepseek-v4-pro`** 交叉研判多日斜率、成交占比、全行业分位、双环反馈、成分股筹码与 `<untrusted_market_news>` 隔离快讯，严格校验白名单并核算 `AI 纠偏量化初筛` 差异，持久化至 `ai_deliberation_jobs` 与 `ai_deliberated_verdicts`。
   - **前端实时状态条与交互溯源**：在「大盘与板块」与「DeepSeek 情报」全线集成 `AiDeliberationStatusBar`、`SectorDeliberationCard` 与 `StockRoleDeliberationBadge`，支持 2s 轮询进度、点击展开多源推理依据/中文交叉佐证/证伪红线/初筛对照纠偏，且所有复杂多源分析模块默认路由至 `deepseek-v4-pro`。
9. **龙头周期状态与新旧龙头切换 15 日多日历史波段工作台 + 短线雷达后台 AI 闭环修复（v0.9.6-prod ~ v0.9.8-prod）**：
   - **短线雷达同步与后台 AI 研判无缝闭环**：修复 `syncShortTermRadar` 在 Tushare 空日期响应时未切东财全市场公开通道的问题，并在 `POST /api/ai-deliberation/trigger` 引入 `ensureSnapshotAndEnqueueDeliberationJob`（缺快照先同步真实全市场再入队）与前端 `syncKey` 自动清错，实测 2026-12-16 覆盖 5,206 股且 `deepseek-v4-pro` 后台研判顺利覆盖 14/18 候选标的（AI 纠偏 8 处，零“尚无已落盘快照”报错）。
   - **突破单日涨停视野的 15 日历史波段引擎**：接入近 **15 日**涨停池、近 **12 日**历史炸板/跌停池（逐日核算封板率与 `2+板` 连板晋级率）、20 日两融杠杆、5,206 只全 A 股实时横截面（自动捕捉非连板大容量机构趋势中军 `趋势主升中军` 并绑定真实申万/东财行业：`天孚通信/通信设备`、`三花智控/家电零部件Ⅱ`、`拓普集团/汽车零部件`、`源杰科技/半导体`）、60 只龙虎榜（命中 15 只核心标）与 48 条 7×24 快讯；新增 `historicalCycleContext`（情绪峰值、高度峰值、前 5 日→近 3 日斜率、6 类波段阶段）、个股 10/20 日累计涨幅、近 15 日涨/炸/跌统计与 10 日演变轨迹、题材 10 日微型柱图与多日持续度分级（严格区分 `持续多日主线`/`新题材连日发酵` 与 `单日脉冲待验证`）。
   - **全量多日证据喂入 `deepseek-v4-pro` 与可交互双模式时间轴**：支持 `近15日全景`/`近6日聚焦` 与 `封板率×晋级率`/`场内外资金` 切换、任意历史日点击回溯、老龙头 `17/17` 与新候选 `16/16` 100% 实盘主力资金覆盖，并执行后置规则一致性审计（`consistencyWarnings: []` 零矛盾）。
10. **「大盘与板块」全 5 子页签严苛实盘审计缺陷全量根治与自动化验证（v0.9.9-prod）**：
   - 补齐东财公开模式 5 日全市场历史横截面（SQLite `market_daily_cross_sections`）与约 220 股腾讯真实 OHLC 覆盖；全面执行零伪造可空可视化（清除假 `P100`/假斜率/双环假红点）；`asking` 超跌体检硬否决跌停封死与缺 5 日跌幅标的（跌停股归零）；修复科创板 `688/689` 腾讯成交量 100× 虚高并清理 SQLite 历史脏数据；统一非 ST 涨跌停主数与 `(+ST)` 披露；补齐北证 50 新浪 25 日 K 线；重构 `leaderCycleService.ts` 批量 5 日主力资金与腾讯→新浪快 K 线（同步提速至 `14.0s`，`32/32` 全覆盖、`knownDataGaps: []`）；收紧 `deepseek-v4-pro` 批次与 `NULL DATA INTEGRITY` 规则并实机跑通 19 处 AI 纠偏。
   - `npm test` **125/125** 单元测试与服务集成测试全过；`tsc --noEmit` 与 `vite build` 全过；Playwright 桌面 (`1440×900`) 与移动端 (`390×844`) 实测「大盘与板块」全 5 子页签零报错、零横向溢出。
11. **全栈 AI 流式防超时、MiniMax 套餐集成、思考度调节与通俗大白话输出规范（v0.9.10-prod）**：
   - **根治 `>120s` 推理超时**：`callLlmChatCompletions` 切换至上游 `stream: true` SSE 逐块读取，配备 `150s` 空包看门狗（每收到内容或思考 chunk 即重置计时）与 `300s`/`360s` 总墙上限，彻底消除深度推理断流。
   - **接入 MiniMax 套餐接口与双协议兼容**：支持 `MiniMax-M2.7` / `MiniMax-M2.7-highspeed` / `MiniMax-M2.5`、OpenAI（`reasoning_split: true` + `<think>` 剥离）及 Anthropic（`thinking.budget_tokens` + `output_config.effort`）双协议，全部通过服务端环境变量配置。
   - **全模块统一思考度 (`thinkingEffort`) 与通俗去黑话**：7 大 AI 引擎与前端工作台统一接入 `LlmModelSelect`、`ThinkingEffortSelect`、`LlmReasoningSummaryBox`；全量注入 `PLAIN_CHINESE_EXPLANATION_POLICY` 禁止 AI 自造黑话、移除界面裁切截断并为 `VWAP20`/`PIT`/`ATR`/`Reverse DCF`/`E[R]` 补充日常白话解释。
   - `npm test` **127/127** 全量通过；`tsc --noEmit` 与 `vite build` 全过；Playwright 桌面 (`1440×900`) 与移动端 (`390×844`) 实测全 AI 工作台零报错、零横向溢出。
12. **一级工作区「个股研究」实战交易深度化与全 9 周期实盘 K 线/分时图表版本（v0.9.14-prod，`StockResearchPanel.tsx`, `stock-research/StockResearchMultiTimeframeChart.tsx`, `stock-research/*`, `stockResearchEngine.ts`, `stockResearchService.ts`, `storage.ts`, `server.ts`）**：
    - **全 9 周期实盘分时/K 线切换与多源备援通道（`GET /api/stock-research/chart`）**：彻底补齐个股研究仅有日内分时的关键缺口，支持 **`分时 (1d)` / `5日 (5d)` / `5分` / `15分` / `30分` / `60分` / `日K` / `周K` / `月K`** 一键切换及 **`前复权 / 后复权 / 不复权`** 切换；对接东财历史分时与多周期 K 线（`push2his.eastmoney.com`）及腾讯分时/分钟 K 线双通道备援（`web.ifzq.gtimg.cn` / `ifzq.gtimg.cn`，含科创板 `688/689` 股→手归一化），内置 `40/80/160/全部` 根数视野、`MA5/MA10/MA20/MA60/BOLL/20日主力成本` 主图叠加、同步副图 `成交量 / MACD / RSI / KDJ`、5 日交易日垂直分割线与十字准星 OHLCV+指标实时 HUD；上游异常诚实标 `UNAVAILABLE`。
    - **券商级实时微观盘口、分时分笔、大单统计与资金流引擎**：严格 SSRF 白名单直连腾讯五档盘口/外内盘/估值股本（含科创板股数→手归一化及 `utf-8`/`gb18030` 自适应）、新浪五档备源、东财 1 分钟分时均价、45 条 `分笔` 逐笔流、`均价偏离度`/`距日内高点回落`/`外盘主动买比` 与 `≥50手` 活跃大单主买/主卖拆解、`当日/3日/5日/10日` 超大/大/中/小单与横截面真实样本排名、所属行业/概念列表及同行对比；数据持久化至 `stock_research_micro_snapshots`。
    - **4 大聚焦子页签、实战防踩坑排雷、场内外博弈与板块题材关系**：精简移除冗余「8源买方与公告」独立页签并在顶栏与「综合推演与问答」内置一键跳转（委托至 `DeepSeek 情报`、`K 线终端`、`量化 DCF`、`大盘与板块`）；新增 `中短线周期·排雷与场内外`（6 态中短线周期定性、6 项交易避坑体检、35 日 K 线/MA5/MA20/20日主力成本双联图、`MACD/KDJ/RSI/BOLL/ATR` 共振与去重价位梯子、`1D/3D/5D/10D` 主力 vs 散户剪刀差、10 日对比柱图、两融与大盘对比）、`板块题材与同行关系`（超额 Alpha、6 态联动定性、4 维同行排行、全宽 `换手率×涨幅` 与对数横轴 `流通市值(对数)×涨幅` 交互散点点击切股、筛选与排序表）及 `综合推演与问答`（DeepSeek/MiniMax 模型与 `thinkingEffort`、SSE 流式思考链 `StreamingThinkingPanel`、PIT 财报与 6 维因子）；核心 + 服务端测试（**171/171**）与 Playwright 桌面 (`1440×900` 浅/深色，按 `AGENTS.md` 聚焦桌面端) 实测全 9 周期切换与科创板 `688981.SH` 切换零报错零溢出通过。
13. **「个股研究」当前实时三元状态中枢与同板块对手盘多源备援（v0.9.15-prod，`StockResearchRealtimeStateCard.tsx`, `stockResearchEngine.ts`, `stockResearchService.ts`, `server.ts`, `types.ts`）**：
    - **三元实时状态合流引擎（`buildStockRealTimeStateDiagnosis` + `StockResearchRealtimeStateCard`）**：在「个股研究」顶部常驻交付「当前实时状态中枢」，按三栏实时综合研判 ① **个股自身实时状态**（日内高低区间×VWAP 标尺、偏离分时均价、高位回撤、外盘主买比、量比/换手、委比/大单笔净量及涨跌停试盘）、② **与板块/题材联动状态**（支持下拉切换对标板块与点击最强/最弱题材即时重算、超额 Alpha、全关联题材红绿广度条）与 ③ **同板块个股竞争状态**（4 维排名、红盘率与涨停数、较龙一差值与较同业均线、可点击切换研究的核心同业对手表），并提供 `POST /api/stock-research/realtime-state/refresh` 快速刷新。
    - **东财 `clist/get 502` 多源备援与定性严谨修正**：当 `push2.eastmoney.com/api/qt/clist/get` 返回 502 时，自动备援 `datacenter-web.eastmoney.com` `RPT_F10_CORETHEME_BOARDTYPE` + 腾讯批量行情 (`qt.gtimg.cn`) + `RPT_DMSK_TS_STOCKNEW`（实测稳定取回 `白酒Ⅱ` 20 只、`食品饮料` 36 只同行），同时修复单一样本防误判及温和翻红板块下领涨个股误落入「同步弱势调整」的边界缺陷；全量测试 **175/175** 通过且 Playwright 桌面端 (`1440×900`) 实测 `600519.SH` ↔ `600809.SH` 零报错零溢出通过。
14. **「个股研究」实时三元状态 AI 严格研判升级（v0.9.16-prod，`stockResearchEngine.ts`, `stockResearchService.ts`, `storage.ts`, `server.ts`, `StockResearchRealtimeStateCard.tsx`, `harnessGuard.ts`）**：
    - **5 维量化质量审计与跨日期对齐引擎**：在 `buildStockRealTimeStateDiagnosis` 新增 `crossDateContext`（上海时段交易进度折算量比 `volVs5dAvgRatio`、日 K 线滞后交易日数、`ATR(14)` 与今日 `todayAtrMultiple`、3D/5D/10D/20D 趋势拼接实时价、多日主力/散户剪刀差、大盘/龙头周期时点与 `crossDateWarnings`）及 5 维加权 `quantQuality` 打分（`0–100`、`HIGH`/`MEDIUM`/`LOW`）；未经过 AI 复核的状态显式标注 `QUANT_PRESCREEN_PENDING_AI`（`量价量化初筛 · 待 MiniMax-M4 严格复核`）。
    - **默认 `MiniMax-M4 + medium` 思考强度 SSE 严格裁决与 SQLite 持久化**：新增 `POST /api/stock-research/realtime-state/ai-deliberate-stream` 与 `stock_realtime_ai_deliberations` 表，默认路由最新 **`MiniMax-M4`** + **`thinkingEffort: 'medium'`**（`均衡思考`），通过 `StreamingThinkingPanel` 实时呈现流式思考链、严格 XML 边界转义防护注入，输出三元裁决、关键锚点、风险红线、跨日提示与 `overrodeQuantPreScreen` 纠偏依据，并执行置信上限硬校验（`LOW≤68% / MEDIUM≤84% / HIGH≤95%`）与切板/盘口更新漂移提醒；实测 `178/178` 全过（`src/core` 153 + `src/server` 25），实机跑通 `MiniMax-M4`（`10,077 tokens`）纠偏 `600519.SH` 为「逆势独立走强 / 价强资金背离」并在桌面端重载持久化验证通过。

## 3. 实盘通道边界

- 券商实盘自动委托物理锁定 `DISABLED_PLAN_ONLY`；所有数据均标注真实来源（`REAL_PUBLIC_PROBE` / `REAL_AUTHORIZED` / `UNAVAILABLE`），绝不生成模拟报价或虚拟成交。
