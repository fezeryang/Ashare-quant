# CHANGELOG.md — Investment OS 变更记录

## [0.9.16-prod] - 2026-12-18

### 升级「个股研究」实时三元状态 AI 严格研判（默认 `MiniMax-M4 + medium`）（Upgraded — Quantitative Audit & AI）
- **跨日期定量对齐与 5 维量化质量审计引擎（`src/domain/types.ts`, `src/core/stockResearchEngine.ts`, `src/core/stockResearchEngine.test.ts`）**：
  - 升级 `buildStockRealTimeStateDiagnosis` 产出 `crossDateContext`（上海交易时段进度折算量比 `volVs5dAvgRatio`、日线滞后交易日数、`ATR(14)` 与 `todayAtrMultiple`、联合实时价的 3D/5D/10D/20D 趋势、多日主力/散户剪刀差、大盘阶段/行业排名与跨日警告）及 5 维加权 `quantQuality` 审计（`QUOTE_FRESHNESS` 30% / `CROSS_DATE_KLINE` 20% / `MULTI_DAY_CAPITAL` 20% / `PEER_BREADTH` 15% / `CROSS_SOURCE_ALIGNMENT` 15%）；未复核状态显式标为 `QUANT_PRESCREEN_PENDING_AI`。
  - 新增 `buildStockRealtimeAiDeliberationPrompts`（完整传入日内 `open/high/low/last/VWAP` 并转义 `<untrusted_user_question>` XML 边界防注入）、`parseStockRealtimeAiDeliberationOutput`（严格枚举校验、低质量置信上限 `LOW≤68% / MEDIUM≤84% / HIGH≤95%`、`overrodeQuantPreScreen` 纠偏计算）及 `attachAiDeliberationToStockRealtimeState`。
- **默认 `MiniMax-M4 + medium` SSE 严格研判、SQLite 持久化与交互工作台（`src/core/harnessGuard.ts`, `src/components/common/LlmModelControls.tsx`, `src/server/storage.ts`, `src/server/stockResearchService.ts`, `src/server/stockResearchService.test.ts`, `server.ts`, `src/components/StockResearchPanel.tsx`, `src/components/stock-research/StockResearchRealtimeStateCard.tsx`）**：
  - 全站 `MINIMAX_DEFAULT_MODEL` 与实时状态 AI 默认值对齐 **`MiniMax-M4`** + **`thinkingEffort: 'medium'`**（`均衡思考`）；新增 SQLite `stock_realtime_ai_deliberations` 表与 SSE 接口 `POST /api/stock-research/realtime-state/ai-deliberate-stream`（`INTERACTIVE` 优先队列、流式思考链、150s 空包看门狗与审计日志）。
  - 升级 `StockResearchRealtimeStateCard` 提供「AI 严格状态研判」、可选聚焦提问、流式 `StreamingThinkingPanel`、AI 纠偏量化初筛徽章、`BOARD_CHANGED`/`QUOTE_UPDATED` 漂移提示、结构化三元裁决栏与可折叠 5 维量化审计明细；修复对标板块/模型下拉框桌面端宽幅裁切与审计展开按钮对齐。
- **全量测试与实机验证**：`npm test`（`153/153`）+ `src/server/*.test.ts`（`25/25`）合计 **178/178** 全过，`tsc --noEmit`、`vite build` 零错误；实机 `MiniMax-M4`（`medium`, `10,077 tokens`）严格推翻 `600519.SH` 初筛「顺风同频走强」并纠偏为「逆势独立走强 / 价强资金背离」；Playwright 桌面端（`1440×900`）验证重载持久化、审计明细与无横向溢出通过。

## [0.9.15-prod] - 2026-12-18

### 新增「个股研究」当前实时三元状态中枢与同板块对手盘多源备援（Added & Fixed）
- **当前实时三元状态合流引擎与快速刷新通道（`src/domain/types.ts`, `src/core/stockResearchEngine.ts`, `src/server/stockResearchService.ts`, `server.ts`, `src/components/stock-research/StockResearchRealtimeStateCard.tsx`, `src/components/stock-research/StockResearchSectorTab.tsx`, `src/components/StockResearchPanel.tsx`）**：
  - 在「个股研究」顶部新增常驻三栏决策中枢 `StockResearchRealtimeStateCard` 与免重拉全量财报/公告的秒级刷新接口 `POST /api/stock-research/realtime-state/refresh`，确定性融合输出 9 态合流定性、操作参考、① **个股自身实时状态**（日内高低区间与均价位置条、VWAP 偏离、高位回撤、外盘主动买比、量比/换手、五档委比/≥50手大单净量）、② **与板块/题材联动状态**（可切换对标板块、相对超额 Alpha、全关联题材冷热广度条、点击最强/最弱题材即时重算对比）、③ **同板块个股竞争状态**（4 维实时排名、红盘率与涨停家数、较龙一差值与较同业均线、可点击原生按钮直接切股的同业对手表）。
- **东财 `clist/get 502` 多源备援与关联定性修正（`src/server/stockResearchService.ts`, `src/core/stockResearchEngine.ts`）**：
  - 新增 `fetchStockBoardPeers` 多源故障转移：当 `push2.eastmoney.com/api/qt/clist/get` 返回 HTTP 502 时，自动备援 `datacenter-web.eastmoney.com` `RPT_F10_CORETHEME_BOARDTYPE`（`BOARD_CODE` 去前缀匹配与 `BOARD_NAME` 兜底）+ 腾讯批量实时报价 (`qt.gtimg.cn`) + `RPT_DMSK_TS_STOCKNEW`（补齐主力净流）；同时修复单一样本防误判以及温和翻红板块（`0 <= boardPctChg < 0.5%`）下领涨个股误判为「同步弱势调整」的边界缺陷。
- **全量测试与桌面端核验**：核心与服务端单元测试扩展至 **175/175** 通过（`src/core` 151 + `src/server` 24），`tsc --noEmit`、`vite build` 与 Playwright 桌面端（`1440×900`）实测 `600519.SH`（20 只同行）切换 `600809.SH`（`中军放量稳推` / `板块领涨核心 #2/36`）零控制台错误、零横向溢出。

## [0.9.14-prod] - 2026-12-18

### 补齐「个股研究」全 9 周期实盘分时与多周期 K 线技术图（Added — Multi-Timeframe Charts）
- **全 9 周期交互图表引擎与服务端路由（`src/domain/types.ts`, `src/core/stockResearchEngine.ts`, `src/server/stockResearchService.ts`, `server.ts`, `src/components/stock-research/StockResearchMultiTimeframeChart.tsx`, `src/components/stock-research/StockResearchMicroTab.tsx`, `src/components/StockResearchPanel.tsx`）**：
  - 彻底补齐此前个股研究仅有日内分时的关键缺口，新增 `GET /api/stock-research/chart?symbol=...&period=...&adj=...` 与桌面端多周期图表工作区（`lg:col-span-8`），支持 **`分时 (1d)` / `5日 (5d)` / `5分` / `15分` / `30分` / `60分` / `日K` / `周K` / `月K`** 一键切换及 **`前复权 (QFQ)` / `后复权 (HFQ)` / `不复权 (NONE)`** 切换。
  - 优先对接东财 `push2his.eastmoney.com`（规避 `push2` 偶发 502）并自动容灾备援腾讯分时 `web.ifzq.gtimg.cn/appstock/app/minute/query`、腾讯分钟 K 线 `ifzq.gtimg.cn/appstock/app/kline/mkline` 与本地 SQLite `daily_bars`；严格将科创板（`688/689`）腾讯股数口径除以 `100` 转为手，上游异常严格返回 `UNAVAILABLE`。
  - 支持 `5日` 分时交易日垂直分隔线、K 线 `40/80/160/全部` 视野调节、主图 `MA5/MA10/MA20/MA60/BOLL/20日主力成本` 开关、对齐副图 `成交量 / MACD / RSI / KDJ` 切换与实时十字准星 OHLCV+指标 HUD。
- **全量测试与桌面端核验**：核心与服务端单元测试扩展至 **171/171** 通过，`tsc --noEmit`、`vite build` 与 Playwright 桌面端（`1440×900` 浅/深色，依据 `AGENTS.md` 聚焦桌面端）实测全 9 周期切换与科创板 `688981.SH` 切股零报错、零横向溢出。

## [0.9.13-prod] - 2026-12-17

### 「个股研究」实战交易深度升级与跨板块/题材关系重构（Upgraded — Stock Research）
- **4 大聚焦子页签与外部情报跨模块委托（`src/components/StockResearchPanel.tsx`, 删除 `StockResearchIntelTab.tsx`）**：
  - 将原先「8源买方与公告」独立页签委托至专业一级工作区 `DeepSeek 情报`，在顶栏快捷跳转条与「综合推演与问答」内置一键跳转（`DeepSeek 情报（8源/公告）`、`K 线终端`、`量化 DCF`、`大盘与板块`），使「个股研究」彻底聚焦**个股微观盘口、中短线实战周期/避坑/场内外资金及同板块同题材关系**；同步优化 Hero 关键指标栏桌面端 `lg:flex-wrap` 无折行排版。
- **实战 6 大防踩坑体检、中短线周期共振与 `场内/场外` 资金深度研判（`src/domain/types.ts`, `src/core/stockResearchEngine.ts`, `src/server/stockResearchService.ts`, `src/components/stock-research/StockResearchTacticalTab.tsx`, `src/components/stock-research/StockResearchMicroTab.tsx`）**：
  - 新增纯引擎 `computeStockMidShortTacticalProfile`（并在日线不足 25 根或多日资金缺失时自动由服务端同步补全），确定性输出 6 态中短线周期定性、6 项交易避坑体检（盘中追高/长上影回撤、MA5/MA20 乖离过热、主力暗出散户接盘背离、放量滞涨/破位、下跌接飞刀、T+1 冻结/涨跌停/持仓浮盈纪律）、35 日 K 线 + MA5/MA20 + 20 日主力成本双联 SVG 图、多指标共振（`MACD/KDJ/RSI/BOLL/ATR`）与跨 `COST`/`SUPPORT` 家族自动去重的战术价位梯子。
  - 新增 `场内/场外` 资金博弈专区：输出 `1D/3D/5D/10D` 主力 vs 散户（中单+小单）剪刀差、连红/连流统计、10 日场内外资金对比 SVG 柱图、20 日主力成本（支持 `EASTMONEY_MAIN_COST` 或诚实标注 `VWAP20_PROXY`）与机构参与度、两融趋势以及相对于全市场成交量比与全市场主力净流的对照；同步在 `StockResearchMicroTab` 补充日内 `均价偏离度`、`距日内高点回落`、`外盘主动买比` 与 `≥50手` 活跃大单主买/主卖拆解。
- **个股 ↔ 所属板块/题材联动与对数市值交互象限（`src/components/stock-research/StockResearchSectorTab.tsx`, `server.ts`）**：
  - 新增 `buildStockSectorRelationshipDiagnostic` 与 `GET /api/stock-research/board-peers` 增强返回：核算相对所属板块超额 Alpha、6 态个股↔板块联动定性、样本成交占比与 4 维同行实时排行（涨幅/换手率/资金净流/成交额），交付全宽交互 SVG 散点象限（支持 `换手率 × 涨幅` 与 `流通市值(对数) × 涨幅` 切换并支持点击散点直接切股）、关键词筛选所属板块与可排序同行矩阵。
- **全量测试与浏览器真机核验**：核心单测 `146/146` + 服务端集成 `22/22` 全部通过（含 `stockResearchEngine.test.ts` 7/7 与 `stockResearchService.test.ts` 2/2）；`tsc --noEmit`、`vite build` 与 Playwright 桌面 (`1440×900`) / 移动端 (`390×844` 浅/深色) 实测去重价位、对数散点、Hero 单行指标及零报错零溢出通过。

## [0.9.12-prod] - 2026-12-17

### 新增顶级一级工作区「个股研究」（Added — Stock Research Workspace）
- **实时微观盘口、分时分笔、分档资金流与所属题材同行引擎（`src/domain/types.ts`, `src/core/stockResearchEngine.ts`, `src/core/stockResearchEngine.test.ts`, `src/server/stockResearchService.ts`, `src/server/stockResearchService.test.ts`, `src/server/storage.ts`, `server.ts`）**：
  - 新增严格 HTTPS SSRF 白名单校验（`assertSafeStockResearchUrl`），串联腾讯实时五档盘口/外内盘/估值股本（`qt.gtimg.cn`，含科创板 `688/689` 成交量按股转手归一化及 `utf-8`/`gb18030` 编码自适应）、新浪五档备源（`hq.sinajs.cn`）、东财 1 分钟分时+均价线（`trends2/get`）、逐笔分笔明细（`details/get`）、多日分档资金流（`fflow/daykline/get`，计算 `当日/3日/5日/10日` 超大/大/中/小单与全市场横截面实测样本排名）、所属行业与概念板块（`slist/get`）及板块成分股按需对比（`clist/get`），数据真实落盘至 SQLite `stock_research_micro_snapshots`；上游不可用时严格诚实标注 `UNAVAILABLE`，绝不伪造模拟盘口或虚构排名。
  - 新增 Express 路由 `GET /api/stock-research/workspace`、`POST /api/stock-research/sync` 与 `GET /api/stock-research/board-peers`，自动聚合全站既有能力：个股 5 维前瞻诊断、6 维中短线因子、PIT 财报三表、巨潮公告与 8 源买方情报档案、账簿持仓上下文（覆盖 `personal-main` 等全部只读/影子账簿）、行业/龙头周期/AI 后台研判归属、360° AI 预测及问答留痕（`DISABLED_PLAN_ONLY` 严格只读，零自动委托）。
- **「个股研究」一级页面与 5 大子页签及跨模块互通（`src/components/StockResearchPanel.tsx`, `src/components/stock-research/*`, `src/App.tsx`, `src/components/OverviewPanel.tsx`, `src/components/MarketTerminalPanel.tsx`）**：
  - 新增导航入口「个股研究」（移动端精简为「个股」），并与「总览」「行情终端」打通一键直达；顶部集成交易状态、停复牌/ST、涨跌停提示、`REAL_PUBLIC_PROBE` 状态与多账户持仓浮盈上下文卡。
  - 交付 5 个聚焦子页签：① `盘口资金与分时`（交互式 SVG 分时均价+量柱图、`委比/委差` 5 档买卖盘口与内外盘、24 格单指标无换行估值/股本明细、45 条 `分笔` 逐笔流、`1D/3D/5D/10D` 分档资金流向与真实样本排名）；② `板块龙头与同行`（跨模块 `2026双环/行业排名/龙头周期/龙虎榜/AI角色` 联动卡、可检索所属概念/行业列表与点击加载同行排行一键切股）；③ `财报因子与估值`（5 维前瞻诊断、6 维因子拆解、PIT 财报三表及直达 K 线/DCF 入口）；④ `8源买方与公告`（嵌入式 8 源买方情报矩阵、巨潮法定公告与结构化事件）；⑤ `AI 360°与问答`（DeepSeek + MiniMax 多模型/思考度 `thinkingEffort` 选择、流式 SSE 思考链 `StreamingThinkingPanel`、情景矩阵、一键沉淀研究假设与快速问答）。
- **全量测试与真机验证**：`npm test` 扩展至 **144/144** 全部通过（覆盖 `stockResearchEngine.test.ts` 与 `stockResearchService.test.ts`）；`tsc --noEmit` 与 `vite build` 零错误通过；Playwright 桌面端（`1440×900`）与移动端（`390×844` 浅/深色）实测 `600519.SH` 实盘五档盘口、分时均价、45 条分笔、多日分档资金、30 个所属板块与 `白酒Ⅱ` 同行切换，零控制台错误、零横向溢出。

## [0.9.11-prod] - 2026-12-17

### 在线模型目录拉取、端点自动探测与实机连通性验证（Added & Verified）
- **在线拉取可用模型与实测验证通道（`src/domain/types.ts`, `src/server/aiHarnessService.ts`, `server.ts`, `src/components/OverviewPanel.tsx`）**：
  - 新增 `probeLlmProviderConnection`、`bootstrapLlmModelCatalogs` 与 `POST /api/system/llm-probe`，支持从上游 `/models` 拉取可用模型、按服务商归属自动过滤跨商别名并同步更新运行期 `availableModels` / `modelOptions`；当未手动固定接口域名时，自动探测官方国内/国际与 OpenAI/Anthropic 端点并缓存实测可用端点（MiniMax 命中 `https://api.minimaxi.com/v1`），再通过真实流式补全（`max_tokens: 1024`）核验回复与思考能力。
  - 在总览「AI 推理与分析引擎」卡片内置服务商选择与「拉取并验证连通」按钮，直观展示耗时、实际端点、实测回复与线上拉取列表。
- **扩展全站 MiniMax 套餐线上模型支持（`src/core/harnessGuard.ts`, `src/components/common/LlmModelControls.tsx`）**：
  - 依据线上真实拉取目录扩展白名单与全站下拉选择器，纳入 **`MiniMax-M4`**、**`MiniMax-M3.1-Flash`**、**`MiniMax-M3`**、`MiniMax-M2.7`、`MiniMax-M2.7-highspeed`、`MiniMax-M2.5`、`MiniMax-M2.5-highspeed`、`MiniMax-M2.1`、`MiniMax-M2.1-highspeed`、`MiniMax-M2`。
- **实盘验证**：`npm test` **128/128** 全部通过；实机端到端测通上述 MiniMax 新旧型号与 `deepseek-v4-pro`；Playwright 实测总览「拉取并验证连通」及「大盘与板块」模型选择器零报错通过。

## [0.9.10-prod] - 2026-12-17

### 根治 AI 超时、接入 MiniMax 套餐、统一思考度与通俗大白话解释规范（Fixed & Upgraded）
- **根治 `>120s` 深度推理超时（`src/server/aiHarnessService.ts`, `src/server/aiDeliberationService.ts`, `src/server/marketSectorService.ts`, `src/server/leaderCycleService.ts`, `src/server/shortTermRadarService.ts`, `src/server/stockPredictiveService.ts`, `src/server/intelligenceQaService.ts`）**：
  - 将 `callLlmChatCompletions` 全面重构为上游 **SSE 流式读取（`stream: true`）**，引入 **150 秒空包看门狗**（每次收到模型文本或思考链 chunk 自动重置计时）与 `300s`/`360s` 总墙上限，并将流式心跳增量回调（`onDelta`）透传至前台与后台任务进度，彻底消除复杂多源深度推理卡在 120s 被中断的问题。
- **接入 MiniMax 套餐（Token Plan / Coding Plan）双协议模型（`.env.example`, `src/domain/types.ts`, `src/core/harnessGuard.ts`, `src/server/aiHarnessService.ts`, `server.ts`）**：
  - 新增 `MINIMAX_ALLOWLIST_MODELS`（`MiniMax-M2.7`、`MiniMax-M2.7-highspeed`、`MiniMax-M2.5`）及服务商自动路由（`inferProviderForModel`），同时兼容 **OpenAI 协议（`/v1/chat/completions`，`reasoning_split: true`、`reasoning_effort`）** 与 **Anthropic 协议（`/anthropic/v1/messages`，`thinking: { type: 'enabled', budget_tokens }`、`output_config: { effort }`）**，所有密钥均在服务端环境变量配置并通过 `/api/system/status`、`/api/intelligence/meta` 输出脱敏状态。
- **全 AI 模块统一「思考度 (`thinkingEffort`)」与通俗大白话防造词规范（`src/core/harnessGuard.ts`, `src/core/aiDeliberation.ts`, `src/core/leaderCycleEngine.ts`, `src/components/common/LlmModelControls.tsx`, `src/components/*`）**：
  - 所有 7 大 AI 引擎、Express API 与前端界面（总览、后台 AI 研判状态条、大盘与板块 AI 工作台、板块抽屉与可视化图谱、龙头周期工作台、DeepSeek/MiniMax 投研情报、短线雷达、个股 360° 预测、中短线因子问答、研报视图）统一集成 `LlmModelSelect`、`ThinkingEffortSelect`（`轻度快答`/`均衡思考`/`深度推演`/`极限深推`）与可折叠 `LlmReasoningSummaryBox` 展示思考过程摘要。
  - 全面注入 `PLAIN_CHINESE_EXPLANATION_POLICY`，强制要求用日常大白话解释因果逻辑与触发条件，严禁 AI 自造晦涩黑话或空洞短语；移除多处界面的 `truncate` 截断，并在界面为 `VWAP20`、`PIT`、`ATR`、`Reverse DCF`、`E[R]` 补充通俗中文括号解释。
- **全量验证**：`npm test` 扩展至 **127/127** 全部通过（新增流式 SSE、空包看门狗、MiniMax 双协议载荷与安全护栏回归单测）；`tsc --noEmit` 与 `vite build` 通过；Playwright 桌面 (`1440×900`) 与移动端 (`390×844`) 实测全模块多模型/思考度控件渲染正常、零控制台错误、零横向溢出。

## [0.9.9-prod] - 2026-12-16

### 严苛实盘审计缺陷全量根治（Fixed & Hardened — 「大盘与板块」全 5 子页签）
- **根治 P0-1 东财公开模式缺失 5 日全市场历史横截面（`src/server/eastmoneyFullMarketService.ts`, `src/server/storage.ts`, `src/core/shortTermLeaderEngine.ts`）**：
  - 新增 SQLite `market_daily_cross_sections` 持久化表（保留近 12 个交易日）与 `fetchRecentHistoricalTradeDates` / `fetchHistoricalCrossSectionForDate`（经 `RPT_DMSK_TS_STOCKEVALUATE` 实盘拉取前 4 个交易日全 A 股真实涨跌幅、收盘价与成交额，叠加当日 `RPT_DMSK_TS_STOCKNEW` 构成完整 5 个真实交易日序列 `2026-12-10 ~ 2026-12-16`），使 126 个行业板块 3 日/5 日动量、量能变化（`turnoverDeltaPct`）、双环追涨溢价（`O-1`）、抄底止跌率（`O-2`）与全市场 5 日相对量比（`0.90x`）全部基于真实历史实盘计算，彻底消除空值与退化。
- **根治 P0-2 零伪造可视化违规与伪造日内 OHLC 收盘位（`src/core/marketSectorVisuals.ts`, `src/components/market-structure/SectorQuantFingerprint.tsx`, `src/components/market-structure/AdaptiveStrategyDashboard.tsx`, `src/server/eastmoneyFullMarketService.ts`, `src/core/marketSectorEngine.ts`, `src/domain/types.ts`）**：
  - 彻底清除 `marketSectorVisuals.ts` 中缺失数据时回退伪造 `MOMENTUM_3D` `P100`、线性伪造 `5日→3日→当日` 斜率与伪造双环二维红点 `(0, 50)` 的逻辑；改为严格可空类型与 `hasLiveCoordinates: false` / `'历史数据不足'` 诚实披露。
  - 在 `eastmoneyFullMarketService.ts` 接入腾讯 `qt.gtimg.cn` 批量实时 OHLC 覆盖（自动为约 220 只核心活跃/涨跌停/前排股补齐真实开高低收与量比并标记 `hasRealIntradayOhlc: true`），对未覆盖标的显式标记 `hasRealIntradayOhlc: false` 且严禁由虚构振幅推算 `closePositionInRange`、大长腿/炸板或日内承接。
- **根治 P0-3 `asking 人气超跌体检` 推荐封死跌停股（`src/core/marketSectorEngine.ts`）**：
  - 在 `evaluateOversoldBounceCandidate` 新增铁律硬否决：当日跌停封死（`isLimitDown`）或缺失真实 5 日跌幅（`fiveDayPctChg === null`）的标的一律直接剔除；修正主板枚举判断为 `'SH_MAIN'`/`'SZ_MAIN'` 恢复 A-B8 巨量近跌停扣分红线，且严禁将跌停股标注为 `'人气超跌观察'`；2026-12-16 实盘体检榜跌停股归零（`利通电子 -10.00%` 已剔除，榜首为真实 5 日急撤后企稳承接的 `拓维信息 +3.31%` 与 `华胜天成 +0.55%`）。
- **根治 P0-4 科创板 `688xxx`/`689xxx` 腾讯行情/K 线成交量 100 倍虚高（`src/core/parsers.ts`, `src/server/marketSectorService.ts`, `src/server/storage.ts`）**：
  - 识别腾讯对科创板以「股」而非「手」回报成交量的口径差异（`isTencentShareVolumeSymbol`），在 `parseTencentQuote`、`parseTencentDailyKline` 与 `marketSectorService.ts` 统一归一化为「手」，并在 `storage.ts` `initSchema` 加入幂等一次性 SQLite `daily_bars` 历史脏数据修复；`半导体` 板块总成交额恢复真实 `2,023亿`（彻底消除 `源杰科技` 虚高 100 倍失真）。
- **根治 P1-1/P1-2/P1-3 ST 涨跌停口径统一、板块量能语义严谨性、北证 50 缺失 K 线与龙头周期同步提速（`src/core/marketSectorEngine.ts`, `src/components/market-structure/BroadMarketIndexStrip.tsx`, `src/core/leaderCycleEngine.ts`, `src/server/leaderCycleService.ts`, `src/core/aiDeliberation.ts`）**：
  - 全市场宽度主数字统一为非 ST 涨停/跌停（实测 `32 / 26`）并同行显式披露 `(+ST 6)` / `(+ST 16)`，与「龙头周期」口径严格一致；板块状态判定不再在 `turnoverDeltaPct` 缺失或为正时盲目贴 `'缩量弱修复'`。
  - 为 `北证50 (899050.BJ)` 接入新浪 25 日 K 线回退（实测补齐 20 日走势线、`MA5 821.48`、`MA20 819.70`、`5日 +1.46%`、`量比 0.87x`），并修复 `marketSectorService.ts` `rawTradeDates.length === 0` 未回退公开通道的断路。
  - 重构 `leaderCycleService.ts`：采用批量 `fetchMultiDayStockMainFlows` 与直连腾讯→新浪快速 K 线通道（移除 30 秒 Tushare 重试阻塞），全量同步耗时由 **262 秒骤降至 14.0 秒**，全部 32 只老龙头与新候选实现 **32/32 (100%)** 20 日 K 线、VWAP20、10 日轨迹与 5 日个股主力资金全覆盖（`knownDataGaps: []`）。
  - 收紧 `aiDeliberation.ts` `deepseek-v4-pro` 批次（12 核心板块 / 14 代表股）与 `NULL DATA INTEGRITY` 系统指令（禁止将空值回退为 `50` 或误读为零动量）；实机验证后台 `deepseek-v4-pro` 完整跑通并结合真实 5 日数据完成 19 处纠偏（如将 `能源金属` 纠偏为 `放量底部启动 [支流]`）。
- **全量自动化测试、2026-12-16 实盘 API 与 Playwright 浏览器验证**：`npm test` 扩展至 **125/125** 全部通过（新增科创板成交量归一化、零伪造可空指纹/坐标与超跌跌停硬否决/非 ST 口径回归单测）；Playwright 桌面 (`1440×900`) 与移动端 (`390×844`) 实测「大盘与板块」全 5 子页签零控制台错误、零横向溢出。

## [0.9.8-prod] - 2026-12-16

### 修复与深度升级（Fixed & Upgraded）
- **根治「短线龙头与情绪预判」后台 AI 研判“尚无已落盘快照”异常（`src/server/shortTermRadarService.ts`, `src/server/aiDeliberationService.ts`, `server.ts`, `src/components/common/AiDeliberationStatusBar.tsx`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`, `src/components/MarketSectorPanel.tsx`）**：
  - 修复 `syncShortTermRadar` 在 Tushare 返回空 `rawTradeDates` 时未回退至东财全市场公开通道（`syncViaEastmoneyPublicFallback`）的断路隐患；确保全市场公开兜底与缓存恢复路径均完整落盘 SQLite 并自动调用 `maybeAutoEnqueueDeliberation(store, 'SHORT_TERM_ROLES')` 与 `enrichShortTermRadarSnapshotWithAiDeliberation`。
  - 新增 `ensureSnapshotAndEnqueueDeliberationJob`（接入 `POST /api/ai-deliberation/trigger`）：当用户点击启动后台研判时，若库内尚无目标快照，先诚实执行真实全市场同步落盘再入队 `deepseek-v4-pro` 异步推演（如全部外部通道不可达则诚实报错，绝不伪造结论）；前端 `AiDeliberationStatusBar` 新增 `syncKey` 联动，同步成功后自动清除过期失败提示，不再出现“已同步仍报无快照”。
- **「大盘与板块 → 龙头周期与新旧切换」突破“单日涨停视野”，升级 15 日全波段历史周期引擎与可视化（`src/domain/types.ts`, `src/core/leaderCycleEngine.ts`, `src/server/leaderCycleService.ts`, `src/components/market-structure/LeaderCyclePanel.tsx`）**：
  - **15 日全波段 + 12 日历史炸板/跌停 + 连板晋级率与非连板趋势中军**：实盘数据采集扩展至近 **15** 个交易日涨停池、近 **12** 个交易日历史炸板/跌停池（逐日核算封板率与 `2+板` 连板晋级率）、20 日全市场两融杠杆，并从 **5,206** 只全 A 股实时横截面自动识别非连板大容量机构趋势中军（`趋势主升中军`，实测捕捉 `天孚通信` 107.1 亿/通信设备、`源杰科技` 83.1 亿/半导体、`三花智控` 45.7 亿/家电零部件Ⅱ、`拓普集团` 33.7 亿/汽车零部件）。
  - **多日波段脉络、个股 15–20 日历史股性与题材持续度分级**：新增 `historicalCycleContext`（自动识别情绪高点/高度峰值与距今日数、前 5 日→近 3 日涨跌停斜率与连板晋级率趋势、`多日退潮加速段` 等 6 类波段阶段）；逐股补齐 10 日/20 日累计涨幅、近 15 日涨停/炸板/跌停统计、历史股性标签（如 `低位首启(20日<25%)` / `高位加速防兑现` / `趋势主升中军(非连板)`）与 **10 日逐日演变轨迹**（含历史炸板与跌停回溯）；题材卡新增近 10 日微型柱图与 `持续多日主线` / `新题材连日发酵` / `单日脉冲待验证` 分级，严格防止将“单日情绪脉冲”误判为“新周期启动”。
  - **交互升级与 `deepseek-v4-pro` 多日波段深度研判**：时间轴支持 `近15日全景`/`近6日聚焦` 与 `封板率×晋级率`/`场内外资金` 双模式切换及任意历史日点击读数；新增波段脉络带与 10 日个股演变网格；向 `deepseek-v4-pro` 完整喂入 15 日波段、12 日炸跌停/晋级率、题材连日持续度、个股 20 日涨幅与非连板趋势中军数据。
- **全量自动化测试、2026-12-16 实盘 API 与 Playwright 浏览器核验**：`npm test` 扩展至 **123/123** 全部通过（新增 `leaderCycleEngine.test.ts` 与 `aiDeliberationService.test.ts` 回归单测）；实机实测短线雷达全市场 5,206 股同步与 `deepseek-v4-pro` 后台研判完成（覆盖 14/18 标的、AI 纠偏 8 处、零报错），实测龙头周期 15 日波段 + 12 日炸跌停 + `deepseek-v4-pro` 深度研判（`旧周期退潮切换期`，`consistencyWarnings: []` 零矛盾）；Playwright 桌面浅/深色 (`1440×900`) 与移动端 (`390×844`) 实测零控制台错误、零横向溢出。

## [0.9.7-prod] - 2026-12-15

### 修复与深度升级（Fixed & Upgraded）
- **全市场公开实盘数据源重构与 6 股样本饥饿根治（`src/core/eastmoneyFullMarket.ts`, `src/core/eastmoneyFullMarket.test.ts`, `src/server/eastmoneyFullMarketService.ts`, `src/server/marketSectorService.ts`, `src/server/shortTermRadarService.ts`, `src/server/aiDeliberationService.ts`, `src/server/storage.ts`, `src/domain/types.ts`, `src/components/MarketSectorPanel.tsx`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`）**：
  - **新增东财数据中心全市场公开通道（`FULL_MARKET_EASTMONEY_PUBLIC`）**：直连 `datacenter-web.eastmoney.com` `RPT_DMSK_TS_STOCKNEW`（实测拉取 **5,207** 只真实 A 股当日涨跌、成交额、换手率、真实主力/超大单/大单资金占比、20 日主力成本与机构参与度）、`RPT_F10_BASIC_ORGINFO` 申万二级行业映射（批量落盘 `instruments` 并保留自选标记 `bulkUpsertInstrumentCatalog`）并本地聚合 **126** 个真实行业板块资金流（彻底摆脱 `clist/get` 502 不稳定依赖）；并发采集 `RPT_BILLBOARD_DAILYDETAILSBUY/SELL` 实时龙虎榜（过滤可转债，实测 **77** 只上榜个股，拆解 `机构专用`、`北向资金` 与游资席位）。
  - **消除「大盘与板块」与「短线雷达」仅 6 只样本的假象**：当 Tushare Token 不可用时，不再退化至仅 6 只自选缓存，而是自动切换至 `FULL_MARKET_EASTMONEY_PUBLIC` 全市场 5,207 只真实股票 + 126 行业 + 真实涨停/炸板/跌停池 + 77 只龙虎榜 + 48 条 7×24 实时快讯，并在后台 AI 深度研判（`maybeAutoEnqueueDeliberation`）检测到历史稀疏缓存时自动触发 `deepseek-v4-pro` 重算。
- **「龙头周期与新旧切换」6 大数据严谨性与 AI 事实核验根治（`src/core/leaderCycleEngine.ts`, `src/core/leaderCycleEngine.test.ts`, `src/server/leaderCycleService.ts`, `src/components/market-structure/LeaderCyclePanel.tsx`）**：
  - **修复跨日时区对齐**：修正 `parseEastmoneyZtPool` 在盘前时段的日期漂移（当 `requestedDate > qdateIso` 时自动锚定实际 `qdateIso`），保证涨停池、两市主力资金流（`-183.09亿`）与 5,207 只全市场宽度严格对齐至同一交易日 `2026-12-15`。
  - **老周期高标不丢票**：此前未进入今日涨停/炸板/跌停池的老周期高标（如 6 板龙头 `西安饮食 000721.SZ`）会被直接丢弃；现通过批量腾讯实时行情（`fetchBatchLiveLeaderQuotes`）+ 东财个股资金流 + 龙虎榜完整补齐（实测精准保留 `西安饮食 000721.SZ`：收盘 `9.97`、`-0.80%`、成交 `20.37亿`、主力 `-2.40亿`、散户 `+2.54亿`、龙虎榜 `机构+1374万 / 北向-1.20亿`）。
  - **OHLC 涨停交叉核验纠偏（根治假“断板”）**：新增 A 股 OHLC 涨停/跌停核验器（`detectOhlcLimitState`），自动将东财 `getTopicZTPool` 遗漏但收盘实盘触及涨停的高标回补至 `todayBoards`、`dailyTrajectory`、`todayMaxBoards` 与时间轴（如 `华新精科 603370.SH` 由误判“断板”纠偏为实盘 `5板·OHLC核验涨停`）。
  - **100% 实盘主力资金覆盖与行业别称精准匹配**：老龙头（`18/18`）与新周期候选（`14/14`）全部具备真实主力资金、20 日主力成本与机构参与度，界面彻底清零「主力待补」；新增申万二级 ↔ 东财行业别称匹配（`matchBoardFlowWithAliases`），确保老周期与新周期题材板块均正确关联真实板块主力净流且严格互斥分离。
  - **诚实多日资金披露与 SQLite 每日归档**：新增 `market_capital_flow_history` 持久化表累计多日主力资金流；当真实归档不足 5 日（`mainFlowDaysCount < 5`）时严禁把单日净流伪装为「近5日主力」，显式返回 `fiveDayMainNetCny: null` 并在界面诚实标注 `当日实盘（已归档 1/5日）`。
  - **`deepseek-v4-pro` 全量实盘证据喂入、反矛盾核验与前端证据审计条**：将 5,207 只全市场宽度、8 大宽基指数、18 只老龙头 + 14 只新候选完整指标、77 只龙虎榜席位、48 条 `<untrusted_market_news>` 隔离快讯与 `dataAudit.knownDataGaps` 完整喂入 `deepseek-v4-pro`，并新增后置规则审计（`consistencyWarnings` 与 `evidenceAuditNote`）；前端新增无胶囊 **「实盘证据完整度审计」** 状态带、龙虎榜机构/北向/游资标签、`20日主力成本` 与 `机构参与度` 读数。
- **全量自动化测试、实盘接口、`deepseek-v4-pro` 与 Playwright 浏览器核验**：`npm test` 扩展至 **121/121** 全量通过（新增 `src/core/eastmoneyFullMarket.test.ts` 4 组与 `leaderCycleEngine.test.ts` 2 组 OHLC 核验/一致性审计单测）；实机完成 `2026-12-15` 全链路同步与 **`deepseek-v4-pro`** 周期分析（`旧周期退潮切换期`，精准引用 `西安饮食`、`华新精科` 为 `老周期高位分歧（空间板）`、`半导体 5家首板`、`兆威机电`/`巨轮智能` 龙虎榜与 `-183.09亿` 主力流向，**`consistencyWarnings: []` 零事实矛盾**）；Playwright 桌面浅/深色 (`1440×900`) 与移动端 (`390×844`) 实测零「主力待补」、零横向溢出与零控制台错误。

## [0.9.6-prod] - 2026-12-15

### 新增与升级（Added & Upgraded）
- **龙头周期状态与新旧龙头切换 6 维交互分析工作台（`src/domain/types.ts`, `src/core/leaderCycleEngine.ts`, `src/core/leaderCycleEngine.test.ts`, `src/server/leaderCycleService.ts`, `src/server/storage.ts`, `server.ts`, `src/components/market-structure/LeaderCyclePanel.tsx`, `src/components/MarketSectorPanel.tsx`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`, `src/components/IntelligenceHubPanel.tsx`, `src/App.tsx`）**：
  - **100% 真实多日全市场连板梯队与场内外资金采集（严禁虚构报价）**：经严格 HTTPS SSRF 白名单（`assertSafeLeaderCycleUrl`）并发采集近 6 个交易日东方财富全市场涨停梯队池（`getTopicZTPool` 保留历史请求日期并按特征签名去重）、今日炸板池（`getTopicZBPool`）/跌停池（`getTopicDTPool`）/强势股池（`getTopicQSPool`）、150 个行业与概念板块主力资金流（`clist/get`）、两市主力/散户分档资金流（`push2.eastmoney.com/api/qt/stock/fflow/daykline/get`）与全市场两融杠杆资金（`RPTA_RZRQ_LSHJ`），并对老周期高标龙头与新周期潜在龙头并发补齐腾讯 30 日前复权 K 线、个股 10 日主力/散户资金流与个股两融明细；持久化至 SQLite `leader_cycle_snapshots` 与 `leader_cycle_ai_analyses` 表，新增 `GET /api/leader-cycle`、`POST /api/leader-cycle/sync` 与 `POST /api/leader-cycle/analyze`。
  - **上一周期题材演进 × 潜在新龙头 6 维量化评估引擎**：确定性追踪上一周期高标题材状态（`高位延续` / `分歧换手` / `退潮出清` / `反核修复`）与老龙头个股演进（`连板加速` / `高位放量分歧` / `断板横盘承接` / `反核二波试探` / `退潮破位A杀` / `核按钮跌停`），同时识别新周期发酵题材与新龙头候选（`换手卡位龙头` / `逆势破局首板` / `20cm弹性先锋` / `放量容量中军` / `缩量一字待检验`）；对每只标的核算 **6 大量化维度**（`资金量`、`交易量`、`换手率`、`承接意愿`、`场内外资金`、`筹码状态`），涵盖成交额、主力净流入及占比、5 日量比、健康换手区间、封单比/首封时间/炸板次数、主力 vs 散户剪刀差、个股 5 日两融净买、VWAP20 偏离度、20 日价格分位与 5 日高点回撤。
  - **`deepseek-v4-pro` 龙头周期切换深度定性**：`POST /api/leader-cycle/analyze` 默认路由 `deepseek-v4-pro`（`COMPLEX_MULTI_SOURCE`），将多日梯队、老龙头演进、新龙头 6 维筹码、场内外资金剪刀差与经 `<untrusted_market_news>` XML 沙箱隔离的 7×24 快讯喂入深度推演，严格校验代码与阶段枚举白名单，输出上一周期老龙头审计、潜在新周期成色判定、场内外资金剪刀差研判、反方接盘陷阱警示、次日证伪红线及逐股 AI 深度定性，严格只读无自动下单。
  - **可交互全维可视化工作台与跨模块联动**：在「大盘与板块」新增第 2 子页签 **「龙头周期与新旧切换」**，并在「DeepSeek 情报 → 短线龙头与情绪预判」顶栏新增一键直达入口；交付 5 阶段周期状态条、4 列场内外资金 KPI、可点击双联 6 日空间高度/涨停家数 × 场内主力/场外两融 SVG 轨迹图、上一周期 vs 潜在新周期题材分栏筛选卡、支持 3 种坐标轴切换（`换手率 × 承接意愿` / `资金量 × 筹码状态` / `放量倍数 × 综合评分`）与二维防碰撞标签的多维散点博弈象限，以及右侧实时联动的 **6 轴雷达 SVG + 6 维分项进度条 + 近 6 日个股状态演变条 + `deepseek-v4-pro` 个股定性 + 一键看 K 线/深度研判**。
- **自动化测试、真实实盘与浏览器验证**：`npm test` 扩展至 **115/115** 全量通过（新增 `src/core/leaderCycleEngine.test.ts` 4 组纯引擎与防注入白名单单测）；实机拉通 2026-12-15 全部 5/5 公开通道（6 交易日梯队、今日 40 涨停 / 28 炸板 / 31 跌停、两市主力 `-183.09亿` vs 散户 `+235.81亿`、两融余额 `2.20万亿` / 5 日 `+133.01亿`）并实测 **`deepseek-v4-pro`** 周期推演 `lca-2178d1f5`（`14,067 tokens`，产出 14 只白名单个股深度定性）；Playwright 桌面浅/深色 (`1440×900`) 与移动端 (`390×844`) 实测跨模块跳转、点击历史交易日、切换散点坐标轴、点击散点刷新右侧 6 维雷达、刷新重载持久化、零标签重叠、零横向溢出与零控制台错误。

## [0.9.5-prod] - 2026-12-15

### 新增与升级（Added & Upgraded）
- **后台异步多源 AI 深度研判与定性纠偏框架（`deepseek-v4-pro` 复杂推演引擎）（`src/domain/types.ts`, `src/core/harnessGuard.ts`, `src/core/aiDeliberation.ts`, `src/core/aiDeliberation.test.ts`, `src/server/aiHarnessService.ts`, `src/server/aiDeliberationService.ts`, `src/server/aiDeliberationService.test.ts`, `src/server/storage.ts`, `src/server/marketSectorService.ts`, `src/server/shortTermRadarService.ts`, `src/server/stockPredictiveService.ts`, `src/server/intelligenceQaService.ts`, `server.ts`）**：
  - **三层深度研判与来源真伪严格隔离架构**：彻底改造原先直接由单日阈值规则贴上的板块定性（如「缩量弱修复」「龙头领涨分化」「主流」「支流」）与个股战术角色（如「先手潜伏」「真龙核心」「趋势中军」）。第 1 层确定性量价算法显式标注为 `量价初筛 · 待 AI 复核`，严禁伪装成深度结论；第 2 层由独立非阻塞后台 Worker（`POST /api/ai-deliberation/trigger` 立即返回 `202`，按 `(scope, tradeDate)` 自动幂等去重）执行 4 阶段进度落盘并调用 **`deepseek-v4-pro`** 交叉核验多日斜率、成交占比、全行业横截面分位、双环反馈、成分股微观筹码与经 `<untrusted_market_news>` XML 沙箱隔离的 7×24 快讯；第 3 层严格校验白名单与合法枚举并自动核算 `overrodeQuantPreScreen` 纠偏明细后持久化至 SQLite `ai_deliberation_jobs` / `ai_deliberated_verdicts` 表。
  - **复杂多源任务统一路由 `deepseek-v4-pro`**：新增 `DEEPSEEK_COMPLEX_MODEL = 'deepseek-v4-pro'` 与 `resolveDeepSeekModelForTask('COMPLEX_MULTI_SOURCE' | 'STANDARD_QA')`，自动将后台 AI 定性研判、大盘板块可视化诊断、短线情绪二阶预判、个股 360° 买方 IC 推演及中短线深度研报路由至 `deepseek-v4-pro`（同时保留白名单模型切换），并内置 HTTP 400 参数自动兼容回退机制；当上游 Tushare Token 失效时，自动按真实腾讯公开日线补齐核心缓存（标明 `LOCAL_CACHE_PARTIAL`）而不虚构任何报价。
  - **全站研判状态条与可交互纠偏溯源组件（`AiDeliberationStatusBar.tsx`, `AiDeliberationBadge.tsx`, `MarketSectorPanel.tsx`, `SectorDetailDrawer.tsx`, `AdaptiveStrategyDashboard.tsx`, `SectorVisualCharts.tsx`, `MarketSectorAiWorkbench.tsx`, `ShortTermRadarSubPanel.tsx`, `StockPredictiveForecastSubPanel.tsx`, `MidShortFactorQaSubPanel.tsx`, `IntelligenceHubPanel.tsx`）**：
    - 在「大盘与板块」与「DeepSeek 情报 → 短线龙头与情绪预判」顶部挂载实时后台研判状态条（支持 2 秒轮询 4 阶段进度、切换页面不中断、`deepseek-v4-pro` 模型选择、覆盖率与 AI 纠偏计数、诚实失败披露）；
    - 交付可交互 `SectorDeliberationCard` 与 `StockRoleDeliberationBadge`：已研判标的展示 `AI 深度定性`、置信度、中文格式化交叉佐证、证伪红线与「`量价初筛 → AI 深度定性`」纠偏对照卡（含纠偏逻辑）；未研判标的诚实显示 `初筛：... (待AI复核)`；AI 覆盖自动同步回写至热点四层矩阵、板块列表与气泡/柱图检视条。
- **自动化测试、真实 `deepseek-v4-pro` 后台实测与全端浏览器验证**：`npm test` 扩展至 **111/111** 全部通过（新增 `src/core/aiDeliberation.test.ts` 4 组纯核心单测与 `src/server/aiDeliberationService.test.ts` 2 组后台任务持久化与失败诚实披露集成测试）；实机跑通 `deepseek-v4-pro` 后台任务 `aid-ms-cc999147`（完成 5 个板块与 5 只代表股研判，实际纠偏 7 处简单量化初筛标签，如将「新能源汽车」从 `阴跌缩量失血 [退潮观察]` 纠偏为 `高位分歧震荡 [次主流]`）；Playwright 桌面浅/深色 (`1440x900`) 与移动端 (`390x844`) 实测交互展开、刷新重载持久化、中文佐证格式化、移动端零横向溢出与零控制台错误。

## [0.9.4-prod] - 2026-12-14

### 新增与升级（Added & Upgraded）
- **「大盘与板块」深度 AI 可视化研判图谱套件与客观/AI 严格分层重构（`src/domain/types.ts`, `src/core/marketSectorVisuals.ts`, `src/core/marketSectorVisuals.test.ts`, `src/server/marketSectorService.ts`, `src/server/marketSectorService.test.ts`, `src/components/market-structure/SectorQuantFingerprint.tsx`, `src/components/market-structure/SectorAiVisualBoard.tsx`, `src/components/market-structure/SectorDetailDrawer.tsx`, `src/components/market-structure/MarketSectorAiWorkbench.tsx`, `src/components/market-structure/AdaptiveStrategyDashboard.tsx`, `src/components/MarketSectorPanel.tsx`）**：
  - **消除浅层文字定性，明确区分「客观量价基线」与「DeepSeek AI 深度研判」**：重构右侧 `SectorDetailDrawer` 顶栏与 `AdaptiveStrategyDashboard` 标题，明确声明未经 AI 深度推演前仅展示客观统计基线，严禁将简单单日规则句式伪装为深度投资结论。
  - **板块 109 行业客观量价分位指纹（`SectorQuantFingerprint.tsx`）**：新增 5 条可交互全行业横截面分位条（`当日强弱分位` / `板块宽度分位` / `成交资金占比` / `3日动量分位` / `内部分化极差`，标示 50% 市场中位线与悬停/点击同业对比依据）、居中双向 `权重 vs 题材偏度` 标尺、`5日均 → 3日均 → 当日` 动量加速度交互折线及炸板率/一字通道慎追微观统计。
  - **双环量价二维周期坐标图（`AdaptiveStrategyDashboard.tsx`）**：在「大盘与轮动全景」中以交互式 SVG 2D 四象限图（`追涨环次日溢价 × 抄底环止跌率`）落点呈现今日实盘周期坐标，支持点击 4 个象限对照切换执行纪律并一键直达 DeepSeek AI 可视化图谱。
  - **DeepSeek 多维证据升级与结构化可视化输出（`marketSectorService.ts`）**：向 DeepSeek 注入聚焦板块的 109 行业分位指纹、8 领涨 + 8 领跌成分股完整微观量价结构及经 `<untrusted_market_news>` 隔离的真实 7×24 快讯，要求返回 `visualBoard`（宏观五维评分、资金轮动流向、次日 3 情景条件推演、风险概率×冲击矩阵）及单板块 `dimensionScores`、`stockVerdicts`、`scenarioTriggers` 并落盘 SQLite；对旧版纯文本归档诚实展示重跑提示，绝不编造 AI 分数。
  - **目的适配、可交互 AI 研判图谱套件（`SectorAiVisualBoard.tsx`）**：全面取代右侧抽屉与 AI 工作台的纯文本堆砌，交付：① 可对比切换（板块 vs 大盘基准）的 **AI 五维雷达 + 因子条**（点击查看量化依据与证据指标）；② 带防碰撞标签与快切芯片的 **AI 成分股胜率 × 风险博弈象限**（点击个股查看角色/临界位并一键跳转 K 线或 360° 深研）；③ 线宽编码强度的 **SVG 资金轮动桑基流向图**（点击流向带查看成交证据并一键深拆目标板块）；④ **比例概率条驱动的次日条件情景推演板**（切换触发/动作/证伪红线与观察锚）；⑤ **反方排雷 · 风险概率 × 冲击二维矩阵**（自动微偏防重叠，点击节点查看防御动作与波及板块）。长篇文字报告与文字摘录默认折叠按需展开。
- **自动化测试与真实浏览器实测**：`npm test` 扩展至 **105/105** 全量通过（新增 `src/core/marketSectorVisuals.test.ts` 4 组纯函数单测并扩展 `marketSectorService.test.ts` 覆盖 `visualBoard` 与 SQLite 回读）；Playwright 实机在桌面浅/深色 (`1440x900`) 与移动端 (`390x844`) 触发真实 DeepSeek 推演（`火力发电` 完整返回 6 大可视化模块），验证全部交互图谱、旧版归档诚实提示、移动端零溢出与零控制台错误。

## [0.9.3-prod] - 2026-12-14

### 新增与升级（Added & Upgraded）
- **全局当前联动标的上下文（跨全站 8 大工作台自动同步，无需重复输入）（`src/App.tsx`, `src/components/OverviewPanel.tsx`, `src/components/MarketTerminalPanel.tsx`, `src/components/IntelligenceHubPanel.tsx`, `src/components/QuantValuationPanel.tsx`, `src/components/PortfolioLedgerPanel.tsx`, `src/components/MarketProbePanel.tsx`, `src/components/RiskSandboxPanel.tsx`）**：
  - 将原先割裂的模块局部标的统一收口为 `activeSymbol` + `recentSymbols` 单一全局状态，并通过 `localStorage`（`investment-os:active-symbol` / `investment-os:recent-symbols`）持久化跨会话恢复。
  - 在「资产与总览」首页新增全局联动标的条（带快捷切换与 `行情 K 线 →` / `三表与估值带 →` / `DeepSeek 360° →` 一键直达）、在桌面侧边栏新增「当前联动标的」紧凑卡与最近 3 只快切芯片、在顶栏/移动端全局搜索框实时同步选定标的；在任一页面选中股票后，切换至行情终端、DeepSeek 情报、量化与估值、组合账簿、接口探测或事前风控试算均自动带入当前标的。
- **核心图表悬停交互、时间周期缩放与副图指标联动对齐（`src/core/chartAnalytics.ts`, `src/core/chartAnalytics.test.ts`, `src/components/MarketTerminalPanel.tsx`, `src/components/quant/ValuationBandChart.tsx`, `src/components/QuantValuationPanel.tsx`, `src/components/market-structure/SectorVisualCharts.tsx`, `server.ts`）**：
  - **行情终端 K 线（`MarketTerminalPanel.tsx`）**：新增顶部实时十字准星 OHLCV + MA/BOLL + 副图指标读数条（`kline-crosshair-hud`）、视野时间周期缩放按钮（`近1月`/`近3月`/`近6月`/`近1年`/`全部`）及与主 K 线双向同步可见区间与十字准星的下置副图（`MACD(12,26,9)` / `RSI(14)` / `KDJ(9,3,3)` / `收起副图`）；行业分布升级为可点击热力着色的板块瓦片。
  - **量化估值带与三表财务趋势联动图（`ValuationBandChart.tsx`, `QuantValuationPanel.tsx`, `GET /api/terminal/bars`）**：新增本地 SQLite 毫秒级日线接口 `GET /api/terminal/bars` 消除估值页加载阻塞；交付双联交互式「股价与估值带」（严格 PIT `disclosedDate <= 交易日` 对齐的 `PE ±1σ` 价格带 + DCF 敏感性区间 + 悬停 5×5 DCF 矩阵实时情景预览线 + X 轴对齐下置 PIT `PE`/`PB` 副图 + `近3月`/`近6月`/`近1年`/`全部` 缩放）与「三表财务趋势」（`近4期`/`近8期`/`全部报告期` 营收/归母净利/FCF 分组柱图 + 对齐下置毛利率/净利率/ROE 曲线 + 与下方三表明细行双向悬停高亮）；升级因子回测净值曲线为双联「净值曲线 + 实时动态回撤」交互缩放图（支持费后/费前切换与同步十字准星读数）。
  - **大盘板块热力方阵与四象限联动（`SectorVisualCharts.tsx`）**：新增「板块热力图 / 四象限图」切换，热力图支持按 `当日涨跌`/`3日动量`/`上涨占比` 着色与 `全部`/`成交Top20`/`领涨`/`领跌` 筛选、大权重行业自动跨格呈现，并与左侧领涨/领跌 Top 10 榜单实现双向悬停高亮联动与底部读数条一键深拆。
- **缺陷修复与实机验证**：修复 `ShortTermRadarSubPanel` 东财 7×24 快讯重复 ID 导致的 React key 警告；`npm test` 扩展至 **101/101** 全量通过（新增 `src/core/chartAnalytics.test.ts` 7 组确定性单测）；Playwright 桌面浅/深色 (`1440x900`) 与移动端 (`390x844`) 端到端实测全局标的同步与重载持久化、K 线 HUD/缩放/副图、PIT 估值带与三表趋势图、板块热力图双向联动零控制台错误、零横向溢出。

## [0.9.2-prod] - 2026-12-14

### 新增与升级（Added & Upgraded）
- **8 源实时 A 股情报采集与买方多维交叉验证引擎（`src/domain/types.ts`, `src/core/stockIntelDossier.ts`, `src/core/stockIntelDossier.test.ts`, `src/server/intelCollectorService.ts`, `src/server/shortTermRadarService.ts`, `src/server/storage.ts`, `server.ts`）**：
  - 新增 `GET /api/intelligence/stock-dossier`、`POST /api/intelligence/stock-dossier/sync` 与 SQLite `stock_intel_dossiers` 持久化表，严格经由 HTTPS SSRF 白名单（`assertSafeIntelCollectorUrl`）并发采集单只 A 股 8 路真实机构情报：① 主力/超大单/大单/中单/小单近 10 日分档资金流（`push2his.eastmoney.com` `fflow/daykline`）；② 融资融券余额与净买入明细（`RPTA_WEB_RZRQ_GGMX`）；③ 卖方券商研报与 3 年 EPS 一致预期（`reportapi.eastmoney.com` `qType=0`）；④ 大宗交易折溢价与机构专用席位买卖（`RPT_DATA_BLOCKTRADE`）；⑤ 个股专属实时舆情新闻（`search-api-web.eastmoney.com`）；⑥ 机构调研接待纪要（`RPT_ORG_SURVEY`）；⑦ 行业卖方深度研报（`qType=1`）；⑧ 本地巨潮法定公告结构化事件。未命中或不可达通道严格标注 `EMPTY` / `UNAVAILABLE`，零数据虚构。
  - 扩充全市场 7×24 实时快讯采集（`shortTermRadarService.ts`）：新增东方财富 `fastColumn=101`（宏观政策）与 `fastColumn=103`（全球映射）通道。
  - 新增确定性 **买方多维交叉核验矩阵（`computeCrossSignalMatrix`）**：在调用大模型之前交叉比对 5 组专业买方维度（主力资金 × 股价顶/底背离、超大单/大宗机构/两融 × 散户筹码交换、Reverse DCF 市场隐含增速 × 卖方 EPS 一致预期差、2026 大盘双环天气 × 板块层级相对强弱、个股新闻 × 公告催化），自动暴露“拉升掩护主力派发”“估值透支卖方预期”等专业买方背离陷阱。
- **DeepSeek 买方投委会 (IC) 专业推演升级（`src/server/stockPredictiveService.ts`, `src/server/stockPredictiveService.test.ts`, `src/components/intelligence/StockPredictiveForecastSubPanel.tsx`）**：
  - 将 8 源实时情报（外部新闻/研报/调研统一经 `<untrusted_market_intelligence>` XML 沙箱隔离防提示词注入）与买方交叉核验矩阵完整注入 DeepSeek 个股 360° 推演，新增并持久化专业买方投委会结构化字段：IC 决策评级（`icDecisionRating`）、概率加权期望收益 `E[R]`（`expectedValuePct`）、非共识预期差（`variantPerception`）、资金真相核验（`capitalTruth`）、可交互验证/证伪催化时间轴（`catalystTimeline`）与 30 日事前验尸推演（`preMortemRisk`），仍严格只读、零自动下单。
- **全站交互式可视化深度升级（`StockIntelDossierPanel.tsx`, `StockPredictiveCockpit.tsx`, `StockPredictiveForecastSubPanel.tsx`, `BroadMarketIndexStrip.tsx`, `SectorVisualCharts.tsx`, `ShortTermVisualBoard.tsx`, `QuantValuationPanel.tsx`, `MarketTerminalPanel.tsx`）**：
  - **个股 8 源情报档案与资金博弈图（`StockIntelDossierPanel.tsx`）**：嵌入「行情终端 → 全维诊断与前瞻」及「DeepSeek 情报 → 个股360°前瞻预测」，支持 8 通道健康总览、可点击交叉核验矩阵展开买方含义、交互式 10 日分组柱图（`主力 vs 散户` / `超大单 vs 散户` / `两融净买` 切换 + 点击/悬停单日拆解）与 4 路实证标签页（卖方预期/大宗席位/个股舆情/行业研报）。
  - **行情终端全维诊断与交互盈亏比沙盘（`StockPredictiveCockpit.tsx`）**：5 维评分卡可点击展开深度抽屉并直达关联模块；支撑/压力梯子一键吸附设为模拟止损/目标位；交互式 SVG 1–5D 价格走廊标尺联动只读「交易计划盈亏比 & 2026 双环仓位沙盘」（实时计算潜在盈亏比、盈亏平衡胜率与风险预算仓位上限）。
  - **大盘板块、短线雷达与 DCF 敏感性矩阵交互增强**：8 大指数新增单卡 20 日悬停读数与「20日归一相对强弱对比」交互 SVG 折线图（可勾选隐藏/显示曲线 + 十字游标）；全市场 11 档涨跌分布直方图支持点击单柱查看左/右尾累计分位；板块轮动四象限支持 `3日动量`/`上涨占比`/`成交容量` X 轴切换、方向过滤、悬停十字准星与检视条一键深拆；短线情绪温度仪表盘支持点击 5 大区间查看战术纪律，主线图谱支持 `共振分`/`涨停数`/`均涨%` 排序，先手散点图支持角色筛选与悬停十字准星；DCF 5×5 `WACC × g` 敏感性矩阵升级为 25 格全可点击交互，点击任意单元格实时展示隐含空间并一键「套用此 (WACC, g) 重算 DCF」。
- **自动化测试与实机验证**：`npm test` 扩展至 **94/94** 全量通过（新增 `src/core/stockIntelDossier.test.ts` 5 组用例并扩展 `stockPredictiveService.test.ts` 覆盖 SQLite 档案持久化与买方 IC 字段）；实测 `600519.SH` 连通 6/8 实时外网通道（10 日主力资金流、10 日两融、12 篇卖方研报、10 笔大宗含机构席位、10 条个股新闻、6 篇行业研报）与 25 格交互 DCF 矩阵；修复移动端 `390px` 行情终端子页签换行溢出，Playwright 桌面浅/深色 (`1440x900`) 与移动端 (`390x844`) 零控制台错误、零横向溢出。

## [0.9.1-prod] - 2026-12-13

### 新增与升级（Added & Upgraded）
- **「量化与估值」实战化升级与 2026 双环实盘选股闭环（`src/domain/types.ts`, `src/core/quantEngine.ts`, `src/core/quantEngine.test.ts`, `src/core/stockPredictiveEngine.ts`, `src/server/quantValuationService.ts`, `src/components/quant/QuantLiveScreenerSubPanel.tsx`, `src/components/QuantValuationPanel.tsx`, `server.ts`）**：
  - **实盘量化选股与联动（`GET /api/quant/live-screener`，默认首屏子页签）**：直接读取今日真实 5,579 只全市场结构截面、2026 双环阶段与 `daily_basic` / 本地数仓覆盖，提供 4 套实盘选股模式（`主流真龙动量` / `同板块低位套利` / `人气超跌反抽` / `低估防御质量`）与 3 套自动生成的动态策略池，支持一键将动态候选池导入 PIT 因子回测（新增 `VOL_PRICE_BREAKOUT` 与 `OVERSOLD_LIQ_BOUNCE` 两大量价因子）或 HRP/CVaR 组合优化，单票一键直达三表 DCF、K 线前瞻或 DeepSeek 360° 预测。
  - **Reverse DCF 市场隐含预期 × 2026 双环择时共振**：`POST /api/m3/valuation/dcf` 新增二分法反推「当前股价隐含未来 5 年 FCF 年化增速（`impliedFcfGrowth5yPct`）」，叠加今日大盘双环阶段与所属板块层级，给出估值安全边际与择时共振研判。
  - **HRP/CVaR 组合优化一键套用今日双环风控约束**：支持点击「套用今日双环约束」自动带入实时建议现金缓冲下限与单票集中度上限，并兼容从实盘选股导入任意动态标的池。
- **「行情终端」个股全维确定性诊断与 1–5 日前瞻价格走廊（`src/core/stockPredictiveEngine.ts`, `src/core/stockPredictiveEngine.test.ts`, `src/server/stockPredictiveService.ts`, `src/components/terminal/StockPredictiveCockpit.tsx`, `src/components/MarketTerminalPanel.tsx`, `server.ts`）**：
  - 新增 `GET /api/terminal/stock-diagnosis`、K 线顶部 1 行内联五维遥测条及独立「全维诊断与前瞻」子视图：确定性输出 5 维评分（技术动能与趋势 / 筹码成本与量价 / 大盘双环与板块共振 / 估值安全边际与盈利 / 事件催化与排雷护栏）、`MACD(12/26/9)`、`RSI14`、`KDJ`、`ATR14`、`VWAP20/60` 筹码均价代理、支撑/压力梯子、基于真实波动率的 SVG 1–5 交易日三情景价格走廊（多头放量突破 / 箱体震荡换手 / 破位证伪防守 + 盈亏比）与可折叠次日盯盘核对清单及风控红线。
- **「DeepSeek 情报」个股 360° 多情景前瞻推演工作台（`src/server/stockPredictiveService.ts`, `src/server/stockPredictiveService.test.ts`, `src/server/storage.ts`, `src/components/intelligence/StockPredictiveForecastSubPanel.tsx`, `src/components/IntelligenceHubPanel.tsx`, `src/App.tsx`, `server.ts`）**：
  - 新增「个股360°前瞻预测」子页签与 SQLite `stock_ai_forecasts` 持久化表，交付 `GET /api/intelligence/stock-forecasts`、`POST /api/intelligence/stock-forecast-stream`（4 阶段实时 SSE 推演）与 `POST /api/intelligence/stock-forecasts/:forecastId/promote-thesis`：将实时 360° 确定性底盘（技术量价 + VWAP 筹码 + 2026 双环与板块身位 + Reverse DCF + `<untrusted_disclosure_document>` 隔离公告）融合喂入 DeepSeek，按 `1–5 日超短博弈` / `5–20 日波段主升` / `20–60 日中线预期差` 输出三情景概率与价位战术矩阵、四大前瞻支柱、独立反方排雷、可折叠安全 Markdown 正文与认知六分层，并严格前置阻断提示词注入与保持零自动交易。
- **自动化测试与实机验证**：`npm test` 扩展至 **89/89** 全量通过（新增 5 组确定性前瞻引擎、实盘选股器与服务端集成用例）；实测 Playwright 桌面浅/深色 (`1440x900`) 与移动端 (`390x844`) 零控制台错误、零接口失败、零横向溢出。

## [0.9.0-prod] - 2026-12-13

### 新增与升级（Added & Upgraded）
- **「大盘与板块」深度可视化升级与经典短线策略（养家双环 + asking 超跌）2026 A 股实情动态校准（`src/domain/types.ts`, `src/core/marketSectorEngine.ts`, `src/core/marketSectorEngine.test.ts`, `src/core/shortTermLeaderEngine.ts`, `src/core/shortTermLeaderEngine.test.ts`, `src/server/marketSectorService.ts`, `src/server/marketSectorService.test.ts`, `src/server/shortTermRadarService.ts`, `src/components/market-structure/AdaptiveStrategyDashboard.tsx`, `src/components/market-structure/SectorConstituentVisual.tsx`, `src/components/market-structure/SectorDetailDrawer.tsx`, `src/components/market-structure/MarketSectorAiWorkbench.tsx`, `src/components/MarketSectorPanel.tsx`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`）**：
  - **双环群体博弈与 2026 反教条动态策略中枢（`AdaptiveStrategyDashboard.tsx`, `computeDualFeedbackMetrics`, `computeAdaptiveMarketStrategy`）**：引入追涨环（`O-1` 昨日涨幅 Top 20 / 涨停今日溢价与晋级率）与抄底环（`O-2` 昨日领跌 Top 20 今日企稳率与续跌风险）、`R-O4` 强势股补跌传导预警及 `R-M5` 超跌四条件检测；拒绝将 2009–2013 年口径当作静态教条，自动完成 4 项现代 A 股动态校准（以「相对 5 日均额量比」替代 1000 亿静态量能阈值；以「P05 尾端跌幅 + `≤-5%` 占比 + 跌停家数」适配 10%/20%/30% 多板宽与高频量化；标注 `一字通道慎追 (R-X9)` 规避量化排板陷阱；废除旧式“越跌越买至满仓”，强制执行 ST/一字跌停/A-B8 巨量跌停压顶前置排雷、客观赢面动态仓位带、单票风控上限 `≤10%–20%` 及 3–5 交易日短打硬时效窗）。
  - **热点四层动态分级与同板块低位套利链（`classifySectorTier`, `SectorDetailDrawer.tsx`）**：将 109 个行业实时归类为 `主流` / `次主流` / `支流` / `退潮观察` 可点击矩阵（直达板块深拆）；在板块深拆面板新增可折叠「板块龙头溢价 × 同板块低位套利链（`R-C5/C6` 现代校准）」，标注核心溢价锚与同板块未涨停放量低位候选。
  - **升级板块内 & 全市场量价气泡图与双向柱状图（`SectorConstituentVisual.tsx`, `MarketSectorPanel.tsx`）**：气泡图新增双轴切换（`量比×当日` / `换手×3日`）、方向过滤（`全部` / `领涨` / `领跌`）、四象限实时计数、策略角色着色图例（`领涨/龙头溢价` / `低位套利潜伏` / `一字通道慎追` / `领跌/派发/超跌`）及顶部防重叠智能标签翻转；双向柱图同步呈现成交额、量比与策略角色标签；「全市场领涨领跌榜」升级为 3 模式切换（`领涨/领跌柱图榜` / `全市场量价气泡图` / `人气超跌体检` asking 战法 A 四因子防雷打分榜）。
  - **DeepSeek AI 诊断与短线雷达双向联动**：在 `marketSectorService.ts` 与 `shortTermRadarService.ts` 注入双环指标、热点四层分级、同板块套利链及 2026 反教条校准约束；AI 工作台新增「养家双环 + asking超跌 · 2026实情校准」快捷指令并结构化输出 `dualFeedbackDiagnosis` 与 `modernAdaptationNotes`；「DeepSeek 情报 → 短线龙头与情绪预判」同步新增单行双环反馈与 P05 尾端跌幅监控条。
- **自动化测试与实盘同步验证**：`npm test` 扩展至 **84/84** 全量通过（新增 3 组双环/四层分级/2026 策略/asking 超跌单测并增强服务层断言）；真实同步 **5,579** 只 A 股 / **109** 行业并通过 Playwright 浅/深色桌面 (`1440x900`) 与移动端 (`390x844`) 零报错零溢出核验。

## [0.8.9-prod] - 2026-12-13

### 新增与修复（Added & Fixed）
- **「大盘与板块」板块内领涨/领跌股交互可视化、行内 AI 深度诊断、4 子页签紧凑折叠布局与全链路跨模块跳转修复（`src/core/marketSectorEngine.ts`, `src/core/marketSectorEngine.test.ts`, `src/components/market-structure/SectorConstituentVisual.tsx`, `src/components/market-structure/SectorDetailDrawer.tsx`, `src/components/market-structure/BroadMarketIndexStrip.tsx`, `src/components/market-structure/SectorVisualCharts.tsx`, `src/components/market-structure/MarketSectorAiWorkbench.tsx`, `src/components/MarketSectorPanel.tsx`, `src/components/OverviewPanel.tsx`, `src/components/MarketTerminalPanel.tsx`, `src/components/IntelligenceHubPanel.tsx`, `src/App.tsx`）**：
  - **板块内领涨/领跌股气泡图 & 双向柱状图（`SectorConstituentVisual.tsx`）**：每板块样本池由 Top 5 扩充至 Top 8 领涨 + Top 8 领跌（单板块最多 16 只核心样本），新增「气泡图（横轴量比/换手 × 纵轴涨跌幅、面积=成交额、四象限标注）」与「双向柱图（领涨/领跌强度并列对比）」即时切换，点击气泡或柱条在紧凑检视栏呈现状态成因并直达 `看K线` / `因子深研` / `AI研判`。
  - **全局资金分布与全市场强弱柱图**：在总览区新增「领涨类 / 震荡轮动 / 领跌类」成交额与板块数量堆叠占比条；全市场领涨 Top 12 vs 领跌 Top 12 子页签升级为带强弱横向进度条的可视化榜单。
  - **板块行内 DeepSeek AI 深度诊断**：在板块深拆面板中内置可折叠「DeepSeek 板块 AI 深度诊断」区，点击「AI 深度诊断此板块」即原地流式推送 4 阶段 SSE 进度并展示资金定性、领涨承接、领跌排雷、次日观察与反方警示，一键直达完整报告子页签。
  - **消除纵向冗长与全折叠空间**：将「大盘与板块」拆分为 4 个聚焦子页签（`大盘与轮动全景`、`板块深拆与个股图谱`、`全市场领涨领跌榜`、`DeepSeek AI 深度诊断`）；8 大宽基指数支持一键收起为单行 8 指数条；板块个股明细改为可折叠的「领涨股 / 领跌股」切换紧凑表；AI 完整长报告支持一键折叠/展开。
  - **修复全部大模块与子模块跳转问题**：所有顶层导航与子页签切换均自动置顶滚动（`scrollY = 0`）；点击侧边栏/移动端导航自动清空过期跨模块跳转 nonce，杜绝回放旧提示或误切子页签；修正 `IntelligenceHubPanel` 跨模块跳转目标子页签（精准区分 `factor-qa` / `harness` / `short-term`）与来源文案（`大盘与板块` vs `行情终端`）；在「总览」新增「大盘与板块」入口卡与顶部按钮，在「行情终端」新增「板块分析 (行业) →」直达对应板块深拆。

## [0.8.8-prod] - 2026-12-13

### 新增与改进（Added & Changed）
- **大盘 8 大宽基指数、全市场 109 行业板块、个股领涨/领跌状态分析、交互可视化与 DeepSeek AI 接入（`src/core/marketSectorEngine.ts`, `src/core/marketSectorEngine.test.ts`, `src/server/marketSectorService.ts`, `src/server/marketSectorService.test.ts`, `src/components/MarketSectorPanel.tsx`, `src/components/market-structure/*`, `src/core/harnessGuard.ts`, `src/server/storage.ts`, `server.ts`, `src/App.tsx`）**：
  - **顶级工作区「大盘与板块」**：新增独立导航页签并打通一键跳「行情终端 K 线」与「DeepSeek 情报深研」。
  - **大盘核心宽基分析**：实时拉取 8 大 A 股指数（上证、深成、创业板、沪深300、科创50、中证500、中证1000、北证50）报价与近 20 日 K 线走势，确定性判定 7 类指数运行状态（`放量主升`/`缩量反弹`/`高位震荡分歧`/`放量滞涨`/`放量破位杀跌`/`缩量阴跌磨底`/`箱体震荡`），计算大小盘剪刀差（`沪深300-中证1000`、`创业板-上证`）与全市场 11 档涨跌幅分布直方图（实测覆盖 **5,579** 只 A 股）。
  - **全行业板块与个股领涨/领跌状态拆解**：覆盖全部 **109** 个真实行业，划分 12 类明确板块状态（含 `主升普涨加速`/`龙头领涨分化`/`权重拉抬护盘`/`放量底部启动`/`缩量弱修复` 与 `恐慌放量杀跌`/`高位退潮核按钮`/`权重砸盘拖累`/`阴跌缩量失血`/`局部爆雷拖累` 等），并为每个板块及全市场计算 Top 领涨股（7 类领涨状态如 `一字缩量顶板`/`换手连板真龙`/`主线放量首板`/`趋势放量主升`）与 Top 领跌股（6 类领跌状态如 `一字跌停核按钮`/`放量恐慌跌停`/`炸板大面回落`/`高位放量派发`/`破位放量下杀`/`缩量阴跌寻底`）。
  - **交互式可视化图谱**：交付 8 指数 20 日迷你折线卡片、全市场 11 档涨跌分布直方图、领涨 Top 10 vs 领跌 Top 10 双向强弱对比条、可点击「3日趋势 × 当日强弱」板块轮动四象限气泡图、12 态板块状态分布筛选卡、全行业搜索/排序列表与右侧板块深拆抽屉。
  - **DeepSeek 大盘与板块 AI 研判台与第 8 项 Agent Skill**：新增 `/api/market-structure/snapshot`、`/sync`、`/analyses`、`/ai-analyze`、`/ai-analyze-stream`（SSE 4 阶段实时可视化推演）、SQLite 持久化表（`market_sector_snapshots`、`market_sector_ai_analyses`）及第 8 项只读 Skill `skill-market-sector-regime`，内置提示词注入拦截、5 栏结构化定性、重点板块拆解卡片、反方警示与安全 GFM Markdown 渲染。
- **自动化测试扩展**：`npm test` 扩展至 **81/81** 全部通过（新增 `src/core/marketSectorEngine.test.ts` 5 组用例与 `src/server/marketSectorService.test.ts` 1 组集成用例，更新 `harnessGuard.test.ts` 校验 8 项只读 Skill）。

## [0.8.7-prod] - 2026-12-13

### 修复与改进（Fixed & Changed）
- **DeepSeek 情报模块安全 GFM Markdown 渲染与 LLM JSON 容错解析（`src/core/markdownBlocks.ts`, `src/core/markdownBlocks.test.ts`, `src/components/intelligence/SafeMarkdownProse.tsx`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`, `src/components/intelligence/MidShortFactorQaSubPanel.tsx`, `src/components/intelligence/ResearchReportView.tsx`, `src/server/shortTermRadarService.ts`, `src/server/intelligenceQaService.ts`）**：
  - 修复「独立反方泼冷水与防接盘陷阱」及其下方短线推演正文（含中短线问答与深度研报）中的 Markdown 渲染缺陷：移除原先仅剥离 `**` 且不支持表格/多级标题/有序列表/行内代码/引用的简陋渲染器，统一升级为零 HTML 注入的纯 React GFM 渲染组件 `SafeMarkdownProse` 与 `SafeInlineMarkdown`（完整支持 `h1–h6`、加粗/斜体/删除线、行内与围栏代码块、GFM 管道表格、嵌套无序/有序列表、引用块、分割线及 `https://` 白名单外链）。
  - 新增 `parseLooseJsonObject` 与 `normalizeMarkdownSource` 容错恢复机制：兼容 DeepSeek 返回的围栏 JSON、尾随逗号及字符串内原始换行符，并自动解包历史残留的 JSON 字符串与双转义 `\\n`，避免 `contrarianTraps` 误回退默认文案或将原始 JSON/Markdown 符号直接暴露在界面中。
- **自动化测试扩展**：`npm test` 扩展至 **75/75** 全部通过（新增 `src/core/markdownBlocks.test.ts` 3 组用例）。

## [0.8.6-prod] - 2026-12-12

### 新增与改进（Added & Changed）
- **DeepSeek 短线推演可视化过程、防事后新鲜度审计与二阶先手看板（`src/components/intelligence/ShortTermVisualBoard.tsx`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`, `src/core/shortTermLeaderEngine.ts`, `src/server/shortTermRadarService.ts`, `src/domain/types.ts`, `server.ts`）**：
  - **实时 SSE 5 阶段可视化流水线（`POST /api/intelligence/short-term-radar/ai-forecast-stream`）**：实时推送「安全护栏核验 → 信息新鲜度门禁与过期剔除 → 全市场量价·主线·先手特征提取 → DeepSeek 二阶预期差推演（1.5s 实时心跳计时） → 实盘价位锚定与落盘」五阶段进度，并在结果卡片中持久回溯实测耗时、Token 用量与拦截状态。
  - **防事后复盘与新鲜度透明门禁（`buildForecastEvidenceManifest` & `EvidenceAuditPanel`）**：确定性过滤超过 `24h` 的旧快讯、超过 `7日` 的过期公告及「收评/午评/涨停复盘/龙虎榜复盘」类事后内容，仅将新鲜增量信号喂给模型；界面以堆叠构成条及「已纳入推演 / 已剔除过期与事后复盘」切换清单逐条透明审计。
  - **比竞争者多走一步的可视化结果看板（`RadarVisualAnalyticsStrip`, `SecondOrderEdgeBoard`, `PickTacticalRuler`）**：新增 180° 情绪温度 SVG 仪表盘、Top 7 主线题材共振条形图、交互式「先手潜伏与龙头量价象限散点图」（标注「先手蓄势黄金区」，支持点击节点直达 K 线与财报因子）、二阶预期差传导卡片（对比「市场明牌共识 → 二阶前瞻传导」及拥挤度/先手优势）与基于真实收盘价校准的 SVG 实盘价位战术标尺（`止损价 — 现价 — 触发价 — 博弈上沿`、预期盈亏比与竞争者盲区）。
  - **视觉与数据一致性打磨**：修复聚焦标的身位标题与缓存快照代码的精准对应，将 7×24 实时快讯升级为桌面端 `xl:sticky` 侧栏以消除滚动空白。
- **自动化测试扩展**：`npm test` 扩展至 **72/72** 全部通过（新增 `buildForecastEvidenceManifest` 过期/事后复盘过滤与价位标尺校准单测，并扩展 `shortTermRadarFlow.test.ts` 验证 SSE 进度回调、新鲜度过滤与二阶传导落盘）。

## [0.8.5-prod] - 2026-12-12

### 新增与改进（Added & Changed）
- **A 股短线龙头识别、全市场情绪周期、7×24 实时快讯与 DeepSeek 提前先手预判引擎（`src/core/shortTermLeaderEngine.ts`, `src/server/shortTermRadarService.ts`, `src/components/intelligence/ShortTermRadarSubPanel.tsx`, `src/components/IntelligenceHubPanel.tsx`, `src/App.tsx`, `src/core/harnessGuard.ts`, `src/server/aiHarnessService.ts`, `src/server/storage.ts`, `server.ts`）**：
  - **全市场 5 日短线情绪与龙头/先手潜伏引擎（`/api/intelligence/short-term-radar`, `/sync`）**：一键拉取 Tushare 全市场 5 个交易日真实日线（实测覆盖 **5,579** 只 A 股）、`daily_basic` 与 `top_list` 龙虎榜，结合东方财富 7×24 与新浪 7×24 实时财经快讯（严格 HTTPS SSRF 域名白名单 + `<untrusted_market_news>` 非信任 XML 隔离）；确定性判定短线情绪周期（`冰点试错期/启动发酵期/主升共振期/高位分歧期/退潮防核期`）、主板/双创/北交所/ST 精准涨跌停与炸板率、连板梯队、自动剔除 `N/C` 无涨跌幅新股后的主线板块资金共振排行、三类角色候选池（`先手潜伏` / `真龙梯队` / `趋势中军`）与聚焦标的身位诊断，并持久化至 `short_term_radar_snapshots`。
  - **DeepSeek 短线情绪·龙头·提前预判推演（`/ai-forecast`, `/forecasts/:forecastId/promote-thesis`）**：新增 `short_term_ai_forecasts` SQLite 表与第 7 项只读 Agent Skill `skill-short-term-leader`；融合情绪周期、主线资金共振、龙头梯队、未涨停先手量价结构与 7×24 实时快讯，输出 4 象限短线战况研判、条件化次日先手观察卡片（含早盘触发条件与 T+1 失效止损参考）、反方防接盘警报、安全纯 React 排版推演与可折叠认知六分层；支持一键直达行情终端 K 线、一键沉淀为 `OpportunityThesis`（仅限研究绝不自动下单）及提示词注入前置拦截审计。
- **自动化测试扩展**：`npm test` 扩展至 **71/71** 全部通过（新增 `src/core/shortTermLeaderEngine.test.ts` 与 `src/core/shortTermRadarFlow.test.ts` 共 4 组用例，并更新 `harnessGuard.test.ts`）。

## [0.8.4-prod] - 2026-12-12

### 新增与改进（Added & Changed）
- **A 股中短线（5–60 交易日）6 维因子拆解与 DeepSeek 财报/公告智能问答及深度研报引擎（`src/core/midShortFactorEngine.ts`, `src/server/intelligenceQaService.ts`, `src/components/intelligence/MidShortFactorQaSubPanel.tsx`, `src/components/IntelligenceHubPanel.tsx`, `src/core/harnessGuard.ts`, `src/server/storage.ts`, `server.ts`）**：
  - **6 维确定性中短线因子引擎（`/api/intelligence/factor-analysis` & `/sync`）**：完全基于 SQLite 真实落库的 PIT 财报三表（严格按 `disclosedDate <= asOfDate` 截断）、日频估值、前复权日线与巨潮公告，拆解 6 大维度（盈利加速度与业绩拐点 `22%`、现金流含金量与排雷红线 `18%`、事件催化与量价预期差反馈 `20%`、估值赔率与安全边际 `15%`、量价趋势与筹码结构 `15%`、A 股交易微观与风控 `10%`）；内置近 60 日排雷红线核查（严格区分重大立案/问询/减持与日常关联交易）、`ATR(14)` 波动参考带、公告后量价反馈核验及「一键同步财报与行情补齐因子」。缺失维度与无卖方一致预期数据一律显式标注 `UNAVAILABLE`。
  - **DeepSeek 精准问答与深度研报引擎（`/api/intelligence/qa`, `/api/intelligence/qa/ask`, `/api/intelligence/qa/:messageId/promote-thesis`）**：新增 `intelligence_qa_messages` SQLite 持久化表；支持「精准问答」与「深度研报」双模式、4 类 A 股中短线快捷投研指令、模型路由；自动挂载 6 维因子拆解、近 6 期 PIT 三表与 `<untrusted_disclosure_document>` 隔离的巨潮 PDF 原文切片；输出结构化 6 栏结论、纯 React 安全排版正文、可点击跳转的核验页码引用、可折叠认知六分层证据及一键沉淀至 `OpportunityThesis`（严格只读研究，绝不触碰交易），前置执行提示词注入检测与审计阻断。
  - **第 6 项 Agent Skill**：在 `harnessGuard.ts` 新增 `skill-midshort-factor`（A 股中短线多因子与深度研报），纳入 5 子页签 DeepSeek 情报中心。
- **自动化测试扩展**：`npm test` 扩展至 **67/67** 全部通过（新增 `src/core/midShortFactorEngine.test.ts` 与 `src/core/intelligenceQaFlow.test.ts` 共 6 组用例，并更新 `harnessGuard.test.ts`）。

## [0.8.3-prod] - 2026-12-12

### 新增与改进（Added & Changed）
- **DeepSeek 投研情报与 AI 能力中心按 PRD `FR-04` / `FR-05` 全面重构（`src/core/intelligence.ts`, `src/core/harnessGuard.ts`, `src/server/aiHarnessService.ts`, `src/server/intelligenceService.ts`, `src/server/storage.ts`, `server.ts`, `IntelligenceHubPanel.tsx`, `ResearchReportView.tsx`, `SkillRegistrySubPanel.tsx`）**：
  - **非结构化情报与 PDF 溯源（`FR-04`）**：支持按需强制刷新巨潮公告（`/api/intelligence/announcements?refresh=1`）、已入库 PDF 全文关键词检索（`/api/intelligence/chunks/search`）、事件类型/持仓自选筛选；结构化事件新增 PIT `availableTime`、置信状态（`CONFIRMED`/`INFERRED`/`CONFLICTED`/`UNKNOWN`）、实质性评估及无一致预期时显式标注 `UNAVAILABLE`。
  - **DeepSeek 投研工作台与认知分层（`FR-05`）**：支持模型路由（默认 / `deepseek-chat` / `deepseek-reasoner`）、工具调用预算（`1–4` 轮）、Token 用量统计、任务人工取消（`/api/intelligence/runs/:runId/cancel`）、认知六分层报告（事实 / 计算结果 / 假设 / 推断 / 未知缺口 / 失效条件）、独立反方证伪核查、人工复核签认（`/review`）及一键沉淀为 `OpportunityThesis` 卡片（`/promote-thesis`，仅限研究不触碰交易）。
  - **Agent Skills 能力目录与 Tool Registry（`FR-05`）**：扩展为 5 项完整结构化 Agent Skills（`skill-data-quality`、`skill-event-extract`、`skill-financial-analysis`、`skill-counter-thesis`、`skill-portfolio-impact`）与 SQLite 启停持久化（`harness_skill_states`），升级至 8 个带输入/输出契约与超时的只读工具（新增 `get_daily_valuation`），服务端强制阻断已暂停 Skill 与任何写/交易调用。
- **自动化测试扩展**：`npm test` 扩展至 **61/61** 全部通过（新增 `aiHarnessFlow.test.ts` 并扩展 `intelligence.test.ts` 与 `harnessGuard.test.ts`）。

## [0.8.2-prod] - 2026-12-12

### 新增与改进（Added & Changed）
- **行情终端按 PRD `FR-01` 与领域模型全量调整（`src/core/marketTerminalMath.ts`, `src/server/marketService.ts`, `src/server/storage.ts`, `server.ts`, `MarketTerminalPanel.tsx`, `IntelligenceHubPanel.tsx`, `App.tsx`）**：
  - **市场全景与板块统计（`/api/terminal/panorama`）**：接入五大 A 股核心指数实时快照卡片（`000001.SH`、`399001.SZ`、`399006.SZ`、`000300.SH`、`000688.SH`）、涨跌停实测家数、实测成交额及 `Tushare 行业分类` 可展开统计。
  - **A 股规则与数据透明度**：盘口新增展示计算涨跌停价（`±10%/±20%/±30%/ST±5%`）、最小买单（`100股`）、行业分类归属，显式标注 `L1 公开快照` vs `逐笔/L2 UNAVAILABLE` 及 `eventTime` 源时间 / `receivedTime` 接收时间 / 采集延迟。
  - **图表指标、多标的对比与工作区持久化（`/api/terminal/compare`, `/api/terminal/workspaces`）**：新增 `BOLL(20,2)` 布林带开关、最多 4 只标的同周期归一化 `%` 对比视图、`terminal_workspaces` SQLite 自定义布局存取，以及 `DeepSeek 研判 →` 全量终端研究上下文传递。
- **自动化测试扩展**：`npm test` 扩展至 **56/56** 全部通过（新增 `src/core/marketTerminalMath.test.ts` 4 组用例）。

## [0.8.1-prod] - 2026-12-12

### 新增与改进（Added & Changed）
- **Tushare 日频估值接入（`daily_basic`）与动态交易所日历（`src/core/tushareClient.ts`, `src/core/calendar.ts`, `src/server/storage.ts`, `src/server/tushareService.ts`, `server.ts`）**：
  - 新增 `stock_daily_basic` SQLite 持久化表与 `parseTushareDailyBasic` / `fetchTushareDailyBasic`，同步个股 PE(TTM)、PB、PS(TTM)、换手率、量比、股息率(TTM)、总市值与流通市值（标注 `REAL_AUTHORIZED`）。
  - 扩展 `isAShareTradingDay` 与 `getAShareSessionState` 支持优先读取本地已同步的 SSE `trading_calendar`（实测已落库 396 天交易日历）并覆盖 `/api/system/status` 与 `/api/terminal/instruments`。
- **行情终端券商级升级与跨模块联动（`MarketTerminalPanel.tsx`, `IntelligenceHubPanel.tsx`, `QuantValuationPanel.tsx`, `App.tsx`）**：
  - 左侧股票池新增 `全部 / 自选 / 沪主 / 深主 / 创业板 / 科创板 / 北交所` 板块筛选，联动 `5,589` 只已索引全 A 股。
  - 行情顶部卡片新增所属行业、上市日期、四列实时盘口与 `daily_basic` 估值条，以及直达 `DeepSeek 研判 →`、`三表 DCF 估值 →` 联动按钮，并在工作区切换时保留当前标的选择。
- **自动化测试扩展**：`npm test` 扩展至 **52/52** 全部通过（新增 `calendarOverride` 与 `parseTushareDailyBasic` 2 组用例）。

## [0.8.0-prod] - 2026-12-11

### 新增与改进（Added & Changed）
- **券商级全市场 A 股搜索与直达行情（`StockSearchBar.tsx`, `parseTencentSmartbox`, `normalizeAShareSymbolInput`, `/api/terminal/search`）**：全面替换原先固定下拉选股，支持 6 位代码、中文名称、拼音首字母跨全市场实时检索（如 `002415`、`海康威视`、`byd`）并自动索引落盘，覆盖全局顶栏、行情终端、接口探测、DeepSeek 情报、量化估值、组合账簿及事前风控。
- **Tushare 中转代理双通道接入（HTTP POST + Python SDK）**：
  - 新增 `src/core/tushareClient.ts` 与 `src/server/tushareService.ts`，支持 `stock_basic`、`trade_cal`、`daily`、`adj_factor` 接口调用、SSRF 协议白名单校验、滑动窗口流控（`<=100次/分钟`，默认 `95`）与 `3–5次 × 30秒` 失败重试及令牌脱敏；新增 `/api/tushare/status`、`/api/tushare/sync-directory`、`/api/tushare/sync-calendar` 及第 7 路 `tushare-proxy` 接口探测。
  - 新增 `sidecar/tushare_bridge.py`，通过 `tushare` Python SDK（`pro._DataApi__http_url` + `ts.pro_bar(api=pro, ...)`）实现同等流控与 30 秒退避重试，提供 `--check`、`--trade-cal`、`--stock-basic`、`--pro-bar` CLI。
- **正式工作台去文档化与真实性加固**：正式界面无模拟数据、无工程搭建文档露出，总览与探测台清晰展示 Tushare 中转配置/流控/重试就绪状态。
- **自动化测试扩展**：`npm test` 扩展至 **50/50** 全部通过（新增 `src/core/tushareClient.test.ts` 6 组用例）。

## [0.7.1-m7] - 2026-12-10

### 新增（Added）
- **组合绩效归因、TWR / MWR (XIRR) 与方案反事实引擎 (`src/core/portfolioAttribution.ts`, `src/server/advancedM7Service.ts`, `/api/m7/portfolio/:id/attribution`)**：基于账簿流水与 SQLite 真实日线重算日频历史净值序列、时间加权收益（TWR 累计/年化）、资金加权收益（MWR/XIRR 二分求解）、指数基准对照（兼容 `000001.SH`/`399001.SZ`/`000300.SH` `NONE` 复权日线）、夏普/索提诺、最大回撤、显性费率拖累、分标的盈亏/分红/费用贡献及历史 `TradePlanRecord` 调仓 vs `HOLD` 反事实 Alpha 对比。
- **行情终端实测市场宽度条与 `MA5/MA20/MA60` 均线开关 (`MarketTerminalPanel.tsx`, `/api/m7/market-breadth`)**：汇总本地真实缓存收盘与日内快照计算涨跌分布与均/中位涨跌幅（缺价标明缺口绝不虚构），并在 `Lightweight Charts` v5 中新增可切换 `MA5` / `MA20` / `MA60` `LineSeries` 叠加。
- **量化因子回测登记至 Champion / Challenger 台账 (`QuantValuationPanel.tsx`)**：支持在「PIT 量化因子回测」直接将因子策略（IC/Rank IC/分层收益/换手率）登记为 `FACTOR` 类型实验并接入 M7 冠军/挑战者生命周期管理。
- **组合账簿新增第四子页签「绩效归因与 TWR/XIRR」 (`PortfolioLedgerPanel.tsx`)**：提供基准选择、一键同步历史日线并重算归因、净值 vs 基准 SVG 曲线、分标的贡献表及 `TradePlan` 反事实审计。
- **自动化测试扩展**：`npm test` 扩展至 **44/44** 通过（新增 `portfolioAttribution.test.ts` 3 例与 `advancedPortfolio.test.ts`、`advancedM7Service.test.ts` 用例）。

### 已知限制（Known Limitations）
- 实盘交易与券商路由保持物理锁定 `DISABLED_PLAN_ONLY`；`M0-08`（Windows 本机侧车运行环境）与 `M6-01`..`M6-03`（书面授权与个人风控限额）等待用户提供。

## [0.7.0-m7] - 2026-12-10

### 新增（Added）
- **多模型组合优化与尾部风险引擎 (`src/core/advancedPortfolio.ts`, `src/server/advancedM7Service.ts`)**：实现 `HRP`（层次风险平价 · 相关性聚类与递归二分）、`IVP`（逆波动率平价）、`MIN_VAR`（限额约束投影梯度）与 `EW` 等权四模型协同优化；输出样本年化收益/波动、夏普/索提诺、最大回撤、历史 95% VaR / CVaR、分散化比率与单票风险贡献，并支持把优化权重受限导入 M4 投资政策（仅研究/计划模式）。
- **市场异动扫描器与 PRD §8 延迟压测 (`MarketTerminalPanel.tsx`, `/api/m7/anomalies`)**：计算 20 日量比 (`RVOL`)、涨跌幅、20 日年化波动率与高低突破标签（缺行情标的维持 `UNAVAILABLE`），并执行多轮本地扫描压测校验 `P95 <= 10ms, P99 <= 50ms`。
- **Champion vs Challenger 模型实验库 (`model_experiments`, `/api/m7/models`)**：持久化优化/因子模型实验记录，晋升某实验为 `CHAMPION` 时原子降级同类型原冠军为 `CHALLENGER`，支持一键归档回滚。
- **M6 只读侧车契约模板 (`sidecar/windows_qmt_sidecar_readonly.py`, `/api/m6/readiness`)**：提供严格 `READ_ONLY_ONLY`（零下单/撤单接口、`POST` 硬返回 403 `DISABLED_PLAN_ONLY`）的 Windows MiniQMT / XtQuant 环境自检与只读查询契约模板，并在 `RiskSandboxPanel.tsx` 可视化预览。
- **自动化测试扩展**：`npm test` 扩展至 **40/40** 通过（新增 `advancedPortfolio.test.ts`、`advancedM7Service.test.ts` 及 `storage.test.ts` M7 模型实验用例）。

### 已知限制（Known Limitations）
- 实盘交易与券商路由保持物理锁定 `DISABLED_PLAN_ONLY`；`M0-08`（Windows 本机侧车运行环境）与 `M6-01`..`M6-03`（书面授权与个人风控限额）等待用户提供。

## [0.6.0-m5] - 2026-12-10

### 新增（Added）
- **影子模拟订单状态机 (OMS/EMS) 与滑点归因引擎 (`src/core/shadowExecution.ts`, `src/server/executionM5Service.ts`)**：实现 7 状态委托生命周期（`PENDING_RISK` → `SUBMITTED` → `PARTIAL_FILLED` → `FILLED` / `UNKNOWN_PENDING` → `CANCELED` / `RISK_REJECTED`），强制 `clientOrderId` 幂等防重、在途资金与可卖份额预占、原子回写 `ledger_entries` 流水及 `slippageBps` / `slippageCostCny` 归因汇总。
- **M4 再平衡方案拆单下发与全局急停开关 (`Kill Switch`)**：支持将 `RISK_APPROVED` `TradePlanRecord` 幂等拆单至 `SHADOW_SIM` 影子账簿；激活全局急停秒级阻断新委托并批量撤回在途挂单；`REAL_READONLY` 账户物理阻断报单并留痕审计。
- **SQLite 持久化与 M5 接口 (`src/server/storage.ts`, `server.ts`)**：新增 `execution_controls`、`shadow_orders`、`chaos_drill_runs` 三张数据表及 `/api/m5/execution/*` 系列接口。
- **G5 混沌故障注入套件与风控执行工作台升级 (`src/components/RiskSandboxPanel.tsx`)**：提供在隔离 `:memory:` 数据库运行的 7 大混沌演练场景（`CHAOS-01`..`CHAOS-07`）与透明的 Windows MiniQMT / XtQuant 上线核验清单。
- **自动化测试扩展**：`npm test` 扩展至 **36/36** 通过（新增 `shadowExecution.test.ts`、`executionM5Service.test.ts` 及 `storage.test.ts` M5 用例）。

### 已知限制（Known Limitations）
- 实盘交易与券商接口物理锁定 `DISABLED_PLAN_ONLY`；M0-08（Windows 本机 Python 侧车）与 M1-06 / M6（券商资格与 G6 书面授权）保持阻塞。

## [0.5.0-m4] - 2026-12-08

### 新增（Added）
- **组合持续管理、漂移监控与独立事前风控引擎 (`src/core/rebalanceEngine.ts`, `src/server/portfolioM4Service.ts`)**：实现投资政策阈值管理（单票上限、最低现金缓冲、偏离触发阈值、回撤预警、最小调仓门槛、滑点 bps 及目标权重配置）、复式零差异对账与按 `dedupKey` 日级去重的组合风控告警。
- **再平衡方案优化与基线对照**：`buildRebalanceTradePlan` 同表对照 **`HOLD_UNCHANGED` vs `REBALANCE_PROPOSED`** 的委托笔数、双边换手率、显性佣金/印花税/过户费、预估滑点成本与最大偏离改善，拦截无效高频换手；独立事前风控门严格拦截 A 股 T+1 冻结股、整百股约束、黑线突破与缺失真实行情报价，并将通道物理锁定为 `DISABLED_PLAN_ONLY`。
- **SQLite 持久化与 M4 接口 (`src/server/storage.ts`, `server.ts`)**：新增 `portfolio_policies`、`portfolio_alerts`、`trade_plans` 三张数据表及 `/api/m4/portfolio/:id/*` 系列接口。
- **组合管理与风控工作台升级 (`src/components/PortfolioLedgerPanel.tsx`)**：扩展为「账簿对账与流水」「目标权重与漂移监控」「再平衡 TradePlan 与风控门」三子页签，联动真实行情同步与预警确认流。
- **自动化测试扩展**：`npm test` 扩展至 **31/31** 通过（新增 `rebalanceEngine.test.ts`、`portfolioM4Service.test.ts` 及 `storage.test.ts` M4 用例）。

### 已知限制（Known Limitations）
- 实盘交易与券商接口物理锁定 `DISABLED_PLAN_ONLY`；M0-08（Windows 本机 Python 侧车）与 M1-06（券商/QMT 资格确认）保持阻塞。

## [0.4.0-m3] - 2026-12-08

### 新增（Added）
- **企业财务三表主数据与两阶段 DCF 估值引擎 (`src/core/financialModel.ts`, `src/server/quantValuationService.ts`)**：接入东方财富 F10 (`ZYZBAjaxNew`) 与数据中心三表 (`RPT_DMSK_FN_INCOME` / `BALANCE` / `CASHFLOW`)，实施严格 HTTPS 域名白名单防 SSRF；保留最早 `NOTICE_DATE` 作为 PIT `disclosedDate` 并支持历史时点截断查询；提供杜邦 ROE 拆解、资产负债表恒等式校验、两阶段 DCF 与 Gordon 终值估值及 `5×5` WACC × 永续增长率敏感性矩阵。
- **PIT 截面量化因子研究与防泄漏回测 (`src/core/quantEngine.ts`)**：支持 `MOM_20D`、`REV_5D`、`VOL_ADJ_MOM`、`LOW_VOL_20D`、`QUALITY_ROE` 五大截面因子；输出 Pearson IC、tie-aware Spearman Rank IC、ICIR、Q1–Q5 分层单调性、策略净值曲线与同池等权基准对比；强制执行 T+1（持有期 `>= 1`）、涨跌停成交通道校验、佣金/卖出印花税/滑点成本拖累及零未来泄漏审计。
- **SQLite 持久化与 M3 服务端 API (`src/server/storage.ts`, `server.ts`)**：新增 `financial_statements` 与 `opportunity_theses` 表及 `/api/m3/*` 接口。
- **量化因子研究与企业估值工作台 (`src/components/QuantValuationPanel.tsx`)**：整合三表与 DCF 估值、PIT 量化因子回测及 `OpportunityThesis` 投资假设全生命周期状态流转 UI。
- **自动化测试扩展**：`npm test` 扩展至 **28/28** 通过（新增 `financialModel.test.ts`、`quantEngine.test.ts`、`quantValuationService.test.ts` 及 `storage.test.ts` PIT 用例）。

### 已知限制（Known Limitations）
- 实盘交易与券商接口保持 `DISABLED`；M0-08（Windows 本机 Python 侧车）与 M1-06（券商/QMT 资格确认）保持阻塞。
- 投资假设卡片仅用于研究与估值跟踪，严禁自动触发资金交易。

## [0.3.0-m2] - 2026-12-08

### 新增（Added）
- **巨潮 PDF 抓取解析与页码溯源引擎 (`src/core/intelligence.ts`, `src/server/intelligenceService.ts`)**：基于 `unpdf` 逐页提取公告 PDF 正文并建立页码/段落/字符区间索引；强制实施 `static.cninfo.com.cn` HTTPS SSRF 防护、`%PDF-` 文件头验证与 SHA-256 哈希落盘；支持 A 股 9 类事件抽取与组合持仓自动关联。
- **只读 AI Harness 沙箱与断点持久化 (`src/core/harnessGuard.ts`, `src/server/aiHarnessService.ts`)**：注册 `skill-data-quality`、`skill-event-extract`、`skill-counter-thesis` 与 6 个只读工具白名单；持久化 `research_runs` 检查点（支持暂停/断点恢复/失败步骤重试）与 `tool_audit_logs` 审计表；集成 `@google/genai` (`gemini-4-hydrogen`) 与 XML 不可信文本隔离边界。
- **提示词注入防御测试集**：内置 `INJ-01`..`INJ-04` 对抗审计向量（100% 阻断 `place_order`/`execute_order`、越权工具与密钥窃取提示词）。
- **情报中心与独立反方工作台 (`src/components/IntelligenceHubPanel.tsx`)**：交付公告 PDF 原文溯源阅读器、持仓联动事件流、AI 投研工作台与提示词注入演练视图。
- **自动化测试扩展**：`npm test` 扩展至 **22/22** 通过（新增 `intelligence.test.ts`、`harnessGuard.test.ts`、`aiHarnessService.test.ts`）。

### 已知限制（Known Limitations）
- 实盘交易与券商接口保持 `DISABLED`；M0-08（Windows 本机 Python 侧车）与 M1-06（券商/QMT 资格确认）保持阻塞。
- 实测期间若 Gemini 上游返回 `503 UNAVAILABLE` 或未注入密钥，系统保留 Step 1–2 证据检查点并显式报错，绝不生成模拟 AI 结论。

## [0.2.0-m1] - 2026-12-07

### 新增（Added）
- **本地 SQLite 数仓 (`src/server/storage.ts`)**：基于 Node 22 内置 `node:sqlite` WAL 模式（`data/investment_os.db`），持久化 16 只种子 A 股证券池与自选股、`daily_bars`（日/周/月、QFQ/NONE 幂等去重）、`snapshot_ticks`、`announcements`、`data_quality_events`、`portfolios` 与 `ledger_entries`。
- **A 股交易日历 (`src/core/calendar.ts`)**：实现 `Asia/Shanghai` 2026 年交易日与盘前/竞价/连续竞价/午休/盘后阶段解析。
- **多源故障切换与 CNINFO `orgId` 自动解析 (`src/server/marketService.ts`)**：腾讯→新浪→东财单股快照容错切换；先查询 CNINFO `topSearch/query` 解析真实 `orgId` 再请求 `hisAnnouncement/query`。
- **交互式 K 线行情终端与市场回放 (`src/components/MarketTerminalPanel.tsx`)**：集成 `lightweight-charts` v5（MIT + TradingView 归因），支持蜡烛图/成交量、日/周/月与前复权/不复权切换、K 线公告披露日标记、快照顺序回放与 P50/P95/P99 延迟统计。
- **只读组合账簿与 T+1 核算引擎 (`src/core/ledger.ts`, `src/components/PortfolioLedgerPanel.tsx`)**：支持 `REAL_READONLY` 与 `SHADOW_SIM` 双账簿、出入金/买卖/分红流水、万2.5佣金+千0.5印花税估算、T+1 可卖股数冻结校验与 CSV 导出。
- **自动化测试扩展**：`npm test` 扩展至 `src/core/*.test.ts` 与 `src/server/*.test.ts`（13/13 通过）。

### 已知限制（Known Limitations）
- 实盘交易与券商接口保持 `DISABLED`；M0-08（Windows 本机 Python 侧车）与 M1-06（券商/QMT 资格确认）保持阻塞。
- 非结构化公告 PDF 原文解析与 AI Harness 将在 M2 实施。

## [0.1.0-m0] - 2026-12-07

### 新增（Added）
- 建立跨会话工程治理文档体系：`AGENTS.md`、`README.md`、`docs/PLAN.md`、`docs/TASKS.md`、`docs/STATUS.md`、`docs/HANDOFF.md`、`docs/architecture/*`、`docs/adr/*`、`docs/research/*`、`docs/quality/*`、`docs/operations/RUNBOOK.md`、`docs/agents/*`、`docs/reports/M0_STAGE_REPORT.md`。
- 建立 `src/domain/types.ts` 统一领域模型与数据真实性/运行模式枚举类型。
- 实现 A 股交易规则（涨跌停、100 股申报单位、T+1 可卖数量）、Point-in-Time 可用时点校验与独立事前风控网关核心（`src/core/ashareRules.ts`）及腾讯/巨潮真实报文解析器（`src/core/parsers.ts`）。
- 新增 Express 全栈探测服务端 `server.ts`（`/api/system/status`、`/api/market/probe`、`/api/governance/summary`）。
- 交付 Investment OS M0 工作站界面：支持真实 A 股快照/日线/公告实时探测、规则与风控沙箱验证、开源与数据源登记、任务队列与治理视图。

### 已知限制（Known Limitations）
- 交易执行与券商接口处于禁用状态；当前无真实账户连接与组合账簿持久化。
- 当前运行容器不含 Python 第三方科学计算库（`duckdb`/`akshare`/`cvxpy`），相关能力仅完成架构边界与许可证审查。
