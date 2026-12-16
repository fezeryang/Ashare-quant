# CHANGELOG.md — Investment OS 变更记录

## 2026-12-16 · FEED-01 开盘复验

增加股票与指数各自的采集耗时、原始覆盖、源时间分布、失败类别及只读复算脚本。修复同批双故障被单条错误遮盖、指挥台缺指数时沿用上次指数、覆盖不足提示缺失和登录快捷方式因 PowerShell 版本差异被误判的问题。保留 90 秒时效、九成市场统计门槛和原限额。真实限流、超时与北证50缺失仍在跟踪。见[实测记录](agents/MARKET_FEED.md)。

## 2026-12-16 · 多平台人气与跨行业主线

新增跨行业概念五日对照、双榜人气变化、百度财经热搜、融资与 ETF 份额、场外季度申赎及 V4 Pro 研究证据。保留原有 18 组行业视图。见[研究与验证记录](agents/STRATEGY_05.md)。

## 2026-12-16 · 题材传导与深度回撤

修复新收盘批次丢失题材图表和换题材后图表残留。增加人气来源与采样对照、事件至首次可用收盘的验证、五日量价路径及 V4 Pro 独立逐股复核。 见[研究与验证记录](agents/STRATEGY_04.md)。

## 2026-12-15 · FEED-01

新增后台全市场行情、独立 SQLite 监测记录和登录启动控制。统一目录、市场宽度、持仓与风险核验的时点。分开显示历史研究和盘中报价。补齐收盘数据、前复权研究序列及其缺失状态。[变更说明](agents/MARKET_FEED.md)。

## 2026-12-15 · 龙头研究与场内外观察

在「主线与龙头」添加人气、个股及行业成交额榜首，支持行业联动、成交量与五档、场内参与和外部关注研判、盘中及收盘追踪。按报告和个股列出已引用与已入模材料，区分行情、材料截止、报告生成时刻。 见[实测与口径](agents/LEADER_DESK.md)。

## 2026-12-15 · 组合、回测与预测证据修复

新增现金与持仓对账、账簿冲销、图表冻结及到期批量评价。修复交易日重放、行情时点、权重约束、估值缺值和交易模拟，修订证券状态与规则有效期。单笔试算与调仓共用费用计算，影子账户统计全部未完成挂单。重复同步相同日历保留原时间。见[复验记录](reports/CORE_REPAIR_2026-12-15.md)。

## 2026-12-15 · 产品需求与功能审核

新增[产品审核](reports/PRODUCT_AUDIT_2026-12-15.md)，核对 V4 三条路径、八个工作区、11 项 FR、八项情报能力、七类策略及 V3 的 15 条验收用例。登记 AUD-01 至 AUD-04、专项反例与重验条件。无业务代码、数据迁移或运行配置变更。

## 2026-12-15 · 盘中行情时间

修复盘中持续显示前日收盘的问题。引入只读盘中报价、市场与指数截面、分钟增量合并和独立日线预览。 见[行情记录](agents/LIVE_MARKET.md)。

## 2026-12-15 · 电脑端界面范围

统一电脑端开发和验收范围，原手机视口检查已改为电脑窗口检查或并入已有电脑端覆盖。

## 2026-12-15 · 机会策略

新增题材轮动、龙头轨迹和公司材料联动、现金流等三项财报对照、七日事件分布与原文、收盘后获知筛选。增加六项研究、来源覆盖与证据冻结，保留历史五项复盘。 见[题材验证记录](agents/STRATEGY_RESEARCH.md)。

增加行业多窗口矩阵、前排梯队、量价图和双榜行业分布。取代旧工作区的阈值结论与模板回填，增加分项反证、引用、失效条件、报告图表和证据导出。 见[验证记录](agents/STRATEGY_RESEARCH.md)。

## 2026-12-15 · 真实 DeepSeek 情报对照

个股影响增加按发布日筛选。情景展示价格区间、权重、规则对照及跟踪收盘。深度研究保存公开证据用途，按股票显示任务并前置公告引用匹配比例。修正金融企业估值、重复报道及旧行情问题。 见[三股实测](reports/DeepSeek-2026-12-15.md)。

## 2026-12-15 · 实时情报与个股影响

扩展政策来源和快讯增量提示，增加个股资讯、讨论样本与按事件取证后观察。诊断和情景推演区分公开线索与历史收盘，保存当次输入，移除推演权重填充值。 详见[实现与验证](agents/LIVE_INTELLIGENCE.md)。

## 2026-12-14 · AI 真实实验后的任务重排

- 记录真实 `deepseek-flash` 研究任务 `run-5be19aa4`：8,586 tokens、7 条已核验引用，基础推理与持久化路径验证通过。
- 将 AI 后续工作重排为 AI-01 至 AI-15：先处理持仓隔离、公告全文覆盖、时点防泄漏和证据/版本绑定，再扩展主动情报、策略/量化实验、模型评价、群体推演与自动化。
- 记录公告 `1225620612` 的真实缺口：3 页/81 个切片，而指定公告研究路径当前最多读取 40 个切片；该缺口阻止“公告全文已覆盖”结论。
- 证据与恢复入口见 `docs/reports/AI_REAL_EXPERIMENT_2026-12-14.md`、`docs/TASKS.md`、`docs/HANDOFF.md`。

---

## 2026-12-14 · Windows V4 工作区，未发布

- OPS-01 复用原有本机服务，增加守护、健康检查、退出恢复与停止联动。更新 Windows 启动说明，新增八工作区 Chrome 和隔离恢复测试。
- 日线同步支持 NDJSON 进度，保留原 JSON 接口。补取缺失的交易日历，按标的、周期和复权隔离缓存。分钟支持指定交易日回看。
- 新增量价依据导航、回撤曲线、行业宽度、事后表现、扫描排名下钻及同标签样本图。按未舍入值判定。缺 ATR 或关键输入时暂停相关情景。
- 研究候选回读重算价格路径与行业截面。新增终端至巨潮取证、账簿与 PDF 引文返回路径。纠正关联交易误分类，同一公告只按最近提取结果统计。
- 证据、复现命令与未验收项见 `quality/ACCEPTANCE.md` 和 `TASKS.md`。

---

## 历史版本记录 · 以下环境和结论仅供追溯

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
