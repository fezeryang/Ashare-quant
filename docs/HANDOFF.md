# HANDOFF.md — 跨会话恢复与交接入口

## 2026-12-16 · 多平台人气与跨行业主线

先只读 GET /api/market-structure/cross-themes，核对 scan.id 与 report.scanId。prior 用于旧报告。更新数据与发起计费研究分开。回归 python -X utf8 docs/quality/cross_verify.py。见[研究与验证记录](agents/STRATEGY_05.md)。

## 2026-12-16 · 题材传导与深度回撤

题材页按 snapshotId 和题材 ID 匹配 AI 报告。同步收盘会生成独立五日序列。全市场领涨领跌榜可直达回撤面板。检查已存研究使用只读 GET，不重复发起计费。 见[研究与验证记录](agents/STRATEGY_04.md)。

## 2026-12-16 · FEED-01 工作站行情

正式 3014 由守护进程持续采集，不依赖页面。先读[开盘实测](agents/MARKET_FEED.md)。本次截止 #736，#688 后为计划重启，#689 开始有 source_batches。继续用 [只读脚本](quality/feed_session.py) 和 [运行手册](operations/RUNBOOK.md) 核对后续交易时段、双源 429、超时和 899050.BJ 的原始缺项。不要把 PARTIAL、旧批次最后报价时间或桌面轮询频次当作完整实时覆盖。快捷方式现有目标存在，实际登录自启未测。保留 Review。

## 2026-12-15 · 龙头研究与场内外观察

工作站 3014 打开 /?space=strategy。查阅两份同日归档和「盘中观察与收盘对照」。核验可运行 python -X utf8 docs/quality/leader_verify.py，刷新行情不重复调用模型。后续优先检查交易日切换、名单变动和行情覆盖。 见[实测与口径](agents/LEADER_DESK.md)。

## 2026-12-15 · 修复后接手

阅读[修复记录](reports/CORE_REPAIR_2026-12-15.md)，当前证据在项目上级 .acceptance/product-recheck-20261215/，桌面复现依赖首轮 3015 预览副本的早期行情和日历。3016 为新版隔离预览。3014 正式工作站已在其他工作中重启，未在该端口重跑账簿写入。迁移前保留账簿备份。下一步优先补证券历史状态、独立持仓归因和模型评价。

## 2026-12-15 · 审核后接手

先看[审核报告第 1、7、8 节](reports/PRODUCT_AUDIT_2026-12-15.md)和[任务 AUD-01 至 AUD-04](TASKS.md)。原始结果位于工作区上级 `.acceptance/product-audit-20261215/`，按新目录复测，勿覆盖原证据。优先在隔离账簿复现 P7/P8、P1 至 P4，再查 D1/D2、Q1 至 Q5、V1 至 V5。AI-04 的 81 个切片已能完整组装，仍需端到端引用验收。审核未修改业务实现和正式账簿，保持实盘关闭。

## 2026-12-15 · 盘中行情时间

从 /?space=terminal&symbol=000001.SZ 核对报价、日线盘中柱和详情的源时间。连续交易时可运行 python docs/quality/live_market_verify.py 检查刷新、网络失败和恢复。研究时点不得直接替换为盘中时点。 见[行情记录](agents/LIVE_MARKET.md)。

## 2026-12-15 · 电脑端界面范围

后续所有界面工作只考虑电脑端。按 AGENTS.md 和质量测试计划执行，无需手机端设计与验收。

## 2026-12-15 · 机会策略

打开 /?space=strategy&view=themes。新收盘批次需点击「补取研究材料」生成五日排名。分批补取不会触发模型。切换至「最新材料」按请求时点研究，选择「仅快照时点」只使用行情同步时已知的信息。保留旧版档案。 见[题材验证记录](agents/STRATEGY_RESEARCH.md)。

访问 /?space=strategy 或 /?space=strategy&view=ai-diagnosis。重载可回读报告，模型按用量计费。复测脚本不产生推理费用。后续应优先核对名称与 ST 字段冲突及财报时间覆盖。 见[验证记录](agents/STRATEGY_RESEARCH.md)。

## 2026-12-15 · 真实 DeepSeek 情报对照

3014 保持运行。复核时先查看报告中的三只股票和对应任务，不需要再次付费。12 月 16、18、22 日各日收盘后可用本地 Tushare 未复权日线检查短期记录。复核公告引用缺口和股吧未说明项。 见[三股实测](reports/DeepSeek-2026-12-15.md)。

## 2026-12-15 · 实时情报与个股影响

访问 http://127.0.0.1:3014/?space=intel&symbol=000001.SZ&view=impact 。情报发现可暂停监测。用 python docs/quality/stock_impact_verify.py 检查当前样本，示例股票的事件可能滚出时间窗。继续关注限流、公司简称变更与舆论分类抽样质量。 详见[实现与验证](agents/LIVE_INTELLIGENCE.md)。


## Windows V4 当前交接 · 2026-12-14

1. 工作目录 `E:\AIprojects\Investment-OS\Ashare-quant`，先读 AGENTS、STATUS、TASKS、PLAN 和上级目录 V4 规范。分支 `rebuild/v4-workstation`，基线 `028127c858411a1977c32da45f14b6ca4a4ec3c1`。旧目录 `Ashare-quant-main` 及 `../.recovery-terminal-20261214004444` 保留。当前未提交文件包含其他阶段成果。
2. `./workstation.ps1 status`，需要时 `./workstation.ps1 start`，后端变动后 `./workstation.ps1 restart`。脚本读取本机配置，勿输出密钥。打开 `http://127.0.0.1:3014/?space=terminal&symbol=000001.SZ`。详见验收矩阵和 `agents/V4_TERMINAL.md`。
   `READY` 和数字 `watch` 分别表示健康检查通过和守护进程存在。关浏览器无需停止服务。注销后重启脚本。隔离恢复脚本不可用于真实账簿故障注入。
3. 下一轮按 AI 真实实验队列执行：先做 AI-03 持仓隔离独立复核、AI-04 公告全文覆盖修复和 AI-07 时点冻结；P0 通过后再回到 R1-05、R2-02、R3-02 的剩余验收。现有快照只录得一帧，分钟回看可选日期。浏览器候选仅本机保存，不能代替服务端冻结。不要重跑上级目录的开发替换脚本。
4. 浏览器脚本在 `docs/quality/terminal_*.py`，依赖本地服务和 Playwright Chrome。`terminal_disclosure.py` 会读取并归档公开 PDF，`terminal_audit.py --sync` 使用行情请求额度。脚本不提交真实预测或交易。

## AI 真实实验交接 · 2026-12-14

1. 真实实验结果与缺口见 `docs/reports/AI_REAL_EXPERIMENT_2026-12-14.md`；结果文件为 `../.acceptance/ai/disclosure.json`，最新全量测试为 `../.acceptance/ai/test-2.log`。
2. 下一轮先做 AI-03 持仓隔离独立复核和 AI-04 公告全文覆盖修复；不要把当前 7 条第 1 页引用当作 3 页公告已完整进入模型上下文的证据。
3. 随后完成 AI-07 时点冻结，再完成 AI-05 图表证据 manifest 与 AI-06 公告/事件/催化剂/预测版本链。P0 未通过前不扩展 P2 群体推演或自动研究。
4. 当前服务仍通过 `./workstation.ps1 status` 检查；真实交易保持 `DISABLED`，任何持仓验证使用隔离测试账簿，不写真实账簿。
5. 本轮验证：`npm test` 136/136、`npm run build` 通过；
`npm run lint` 被 `src/components/IntelligenceRadar.tsx` 的 `eastmoney` 来源映射类型错误阻塞，进入 AI-08 前置修复。

---

## 历史版本记录 · 以下环境和结论仅供追溯

> 新会话启动时，请按顺序读取：`AGENTS.md` → `docs/STATUS.md` → `docs/HANDOFF.md` → `docs/TASKS.md`。

## 1. 已完成工作

0. **实战化量化选股联动、个股全维前瞻诊断舱与 DeepSeek 个股 360° 多情景预测工作台（`stockPredictiveEngine.ts`, `quantEngine.ts`, `stockPredictiveService.ts`, `quantValuationService.ts`, `QuantLiveScreenerSubPanel.tsx`, `QuantValuationPanel.tsx`, `StockPredictiveCockpit.tsx`, `MarketTerminalPanel.tsx`, `StockPredictiveForecastSubPanel.tsx`, `IntelligenceHubPanel.tsx`, `storage.ts`, `server.ts`, `App.tsx`）**：
   - **「量化与估值」实战升级**：新增 `GET /api/quant/live-screener` 与默认「实盘量化选股与联动」子页签（4 模式实盘选股 + 3 套动态策略池一键导入因子回测/HRP 优化 + 新增 `VOL_PRICE_BREAKOUT`/`OVERSOLD_LIQ_BOUNCE` 因子）；DCF 新增二分法 Reverse DCF 隐含 5Y 增速与 2026 双环择时共振；HRP/CVaR 支持一键套用今日双环现金缓冲与单票上限。
   - **「行情终端」个股全维前瞻**：新增 `GET /api/terminal/stock-diagnosis`、1 行内联五维遥测条与「全维诊断与前瞻」子视图（五维评分、`MACD/RSI14/KDJ/ATR14/VWAP20/60`、支撑压力梯子、SVG 1–5 日三情景价格走廊与次日盯盘清单）。
   - **「DeepSeek 情报」个股 360° 预测**：新增「个股360°前瞻预测」子页签、`stock_ai_forecasts` 表及 4 阶段 SSE 推演接口，融合技术/筹码/双环板块/Reverse DCF/隔离公告输出三情景概率矩阵与反方排雷，支持一键沉淀 `OpportunityThesis` 并严格前置拦截提示词注入。
1. **大盘核心宽基、双环 2026 动态策略中枢、板块/全市场领涨领跌可视化与 DeepSeek 实情校准诊断（`MarketSectorPanel.tsx`, `market-structure/*`, `marketSectorEngine.ts`, `marketSectorService.ts`, `shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `ShortTermRadarSubPanel.tsx`, `OverviewPanel.tsx`, `MarketTerminalPanel.tsx`, `IntelligenceHubPanel.tsx`, `App.tsx`）**：
   - **双环博弈与 2026 反教条动态策略（`AdaptiveStrategyDashboard.tsx`）**：基于真实全市场 5 日行情核算追涨环 `O-1`、抄底环 `O-2`、`R-O4` 强势股补跌预警、现代 P05 尾端跌幅与 5 日相对量比、热点四层分级矩阵（`主流`/`次主流`/`支流`/`退潮观察`）与可折叠「传统策略 vs 2026 实情修正」对照表（替代千亿静态阈值、适配多板宽、标识 `一字通道慎追 R-X9`、废除越跌越买满仓旧习并设单票风控上限与 3–5 日时效窗）。
   - **气泡图/双向柱图增强与全市场 3 模式榜单（`SectorConstituentVisual.tsx`, `MarketSectorPanel.tsx`）**：单板块支持 Top 8 领涨 + Top 8 领跌，气泡图新增 `量比×当日` / `换手×3日` 双轴切换、`全部/领涨/领跌` 筛选、四象限计数、策略角色着色与防重叠标签翻转；板块抽屉新增可折叠「龙头溢价 × 同板块低位套利链（R-C5/C6）」及行内 DeepSeek 流式诊断；全市场榜支持 `柱图榜` / `全市场量价气泡图` / `asking 人气超跌体检（防雷打分+A-B8规避）` 切换。
   - **DeepSeek 2026 实情校准与短线雷达联动**：AI 诊断新增双环结构化字段（`dualFeedbackDiagnosis`、`modernAdaptationNotes`）与专属校准指令；「DeepSeek 情报 → 短线龙头与情绪预判」同步新增单行双环反馈与 P05 监控条；全链路跨模块跳转置顶滚动零错乱。
2. **DeepSeek 短线情报可视化推演过程、防事后新鲜度审计与二阶先手看板（`ShortTermVisualBoard.tsx`, `ShortTermRadarSubPanel.tsx`, `shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `server.ts`, `types.ts`）**：
   - **实时 SSE 5 阶段可视化流水线（`POST /api/intelligence/short-term-radar/ai-forecast-stream`）**：点击推演即实时流式呈现「安全护栏核验 → 信息新鲜度门禁与过期剔除 → 全市场量价·主线·先手特征提取 → DeepSeek 二阶预期差推演（1.5s 实时心跳计时） → 实盘价位锚定与落盘」，并将完整 `pipelineSteps`、`evidenceManifest`、`secondOrderChains` 与校准价位持久化至 SQLite `short_term_ai_forecasts`。
   - **信息新鲜度门禁与防事后复盘透明审计**：硬过滤超过 `24h` 的旧快讯、超过 `7日` 的旧公告以及「收评/午评/涨停复盘/龙虎榜复盘」类事后复盘，以堆叠比例条 + 「已纳入推演 / 已剔除过期与事后复盘」交互清单披露每条信息来源、时间距今与纳入/剔除依据。
   - **比竞争者多走一步的可视化结果看板与安全 GFM Markdown 渲染（`SafeMarkdownProse.tsx`, `markdownBlocks.ts`）**：新增 180° 情绪温度仪表盘 SVG、Top 7 主线共振强度条形图、交互式量价象限散点图、二阶传导卡片与实盘价位战术标尺 SVG；统一以零 HTML 注入的纯 React GFM Markdown 引擎与容错 JSON 解析器（`parseLooseJsonObject` / `normalizeMarkdownSource`）渲染独立反方陷阱卡片、短线推演正文、中短线问答与深度研报，杜绝裸 Markdown 符号或回退 JSON 泄漏。
2. **A 股短线龙头识别、全市场情绪周期、7×24 实时快讯与 DeepSeek 提前先手预判引擎（`shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `ShortTermRadarSubPanel.tsx`, `IntelligenceHubPanel.tsx`, `harnessGuard.ts`, `storage.ts`, `server.ts`）**：
   - **全市场 5 日短线情绪与龙头/先手扫描（`/api/intelligence/short-term-radar`, `/sync`）**：一键拉取 Tushare 全市场 5 个交易日真实 `daily`（实测 5,579 只 A 股）、`daily_basic` 与 `top_list` 龙虎榜，并抓取东方财富/新浪 7×24 实时财经快讯（严格 HTTPS 白名单防 SSRF + `<untrusted_market_news>` 非信任 XML 隔离）；确定性输出短线情绪周期（5 态）、连板梯队、剔除 `N/C` 无涨跌幅新股后的主线板块资金共振排行、三类角色分层（`先手潜伏` / `真龙梯队` / `趋势中军`）与聚焦标的身位诊断，并持久化至 `short_term_radar_snapshots`。
   - **DeepSeek 短线情绪·龙头·提前预判推演（`/ai-forecast`, `/ai-forecast-stream`, `/forecasts/:forecastId/promote-thesis`）**：`short_term_ai_forecasts` SQLite 表与第 7 项只读 Agent Skill `skill-short-term-leader`，内置提示词注入阻断与一键沉淀至 `OpportunityThesis`（严格只读研究，绝不自动下单）。
3. **A 股中短线（5–60 交易日）6 维因子拆解与 DeepSeek 财报/公告智能问答与深度研报引擎（`midShortFactorEngine.ts`, `intelligenceQaService.ts`, `MidShortFactorQaSubPanel.tsx`, `IntelligenceHubPanel.tsx`, `harnessGuard.ts`, `storage.ts`, `server.ts`）**：
   - **6 维确定性因子拆解**：严格基于 SQLite 已落库 PIT 财报三表、日频估值、前复权日线与巨潮公告，拆解盈利加速度、现金流含金量与排雷、事件催化与量价预期差反馈、估值赔率、量价筹码结构及 A 股交易微观风控（含 `ATR(14)` 波动参考带、近 60 日排雷红线与「一键同步财报与行情补齐因子」）。
   - **DeepSeek 精准问答 & 深度研报**：新增 `intelligence_qa_messages` SQLite 表及 `/api/intelligence/factor-analysis`、`/sync`、`/qa`、`/qa/ask`、`/qa/:messageId/promote-thesis` 接口；自动注入 6 因子拆解、近 6 期 PIT 财报与 `<untrusted_disclosure_document>` 隔离的 PDF 切片，执行提示词注入拦截、原文页码核验、认知六分层拆解与一键沉淀至 `OpportunityThesis`。
4. **DeepSeek 投研情报与 AI 能力中心按 PRD `FR-04` / `FR-05` 重构（`IntelligenceHubPanel.tsx`, `ResearchReportView.tsx`, `SkillRegistrySubPanel.tsx`, `aiHarnessService.ts`, `harnessGuard.ts`, `intelligence.ts`, `storage.ts`, `server.ts`）**：
   - **情报事件与 PDF 溯源（FR-04）**：支持按需强制刷新巨潮公告（`?refresh=1`）、PDF 原文全文关键词检索（`/api/intelligence/chunks/search`）、事件类型/持仓过滤、置信状态（`CONFIRMED`/`INFERRED`/`CONFLICTED`/`UNKNOWN`）、PIT `disclosedTime`/`availableTime` 分离与预期差缺失显式声明（`UNAVAILABLE`）。
   - **DeepSeek 投研工作台（FR-05）**：新增模型路由选择（默认 / `deepseek-chat` / `deepseek-reasoner`）、工具轮次预算（`1–4` 轮）、Token 用量审计、任务取消（`CANCELLED`）、认知六分层报告、独立反方证伪与原文跳转、人工复核签认（`/review`）及一键沉淀为 `OpportunityThesis`（`/promote-thesis`，仅限研究）。
   - **Skill 与 Tool 能力中心**：扩展至 7 项标准化 Agent Skills（含 `skill-short-term-leader` 与 `skill-midshort-factor`，含 SQLite 启停治理）与 8 个只读工具注册表，严格零交易/写库权限。
5. **行情终端按 PRD `FR-01` 全量校准（`MarketTerminalPanel.tsx`, `marketTerminalMath.ts`, `marketService.ts`, `storage.ts`, `server.ts`）**：
   - 五大 A 股核心指数全景、涨跌停/行业分布、涨跌停价与最小买单、L1/L2 与双时间戳披露、`MA5/MA20/MA60/BOLL(20,2)`、多标的归一化对比、工作区预设及 AI 上下文直传。
6. **券商级全市场 A 股实时搜索与 Tushare 中转代理双通道（HTTP POST + Python SDK）**：
   - 5,589 只全 A 股检索、`<=100次/分钟` 流控与 `4次 × 30秒` 重试、`daily_basic` 日频估值及 `trading_calendar` 权威日历驱动。
7. **生产化去文档与无模拟改造**：
   - 正式界面无模拟数据、无工程搭建文档露出，密钥仅通过服务端环境变量读取。

## 2. 验证与运行命令

- 启动服务：`npm run dev`（访问 `http://localhost:3000`）
- 单元测试：`npm test`（`npx --yes tsx --test src/core/*.test.ts src/server/*.test.ts`，**89/89** 全部通过）
- Python 侧车检查：`python3 sidecar/tushare_bridge.py --check`
- 类型检查：`npm run lint`（`tsc --noEmit`）
- 生产构建：`npm run build`（`vite build`）

## 3. 环境变量配置建议（严禁硬编码密钥）

- `TUSHARE_TOKEN`: Tushare 中转代理令牌（服务端环境变量）
- `TUSHARE_API_URL`: 默认 `https://tus.sxdata.top/tu_share/`（可切换 `http://` 或 `https://`）
- `TUSHARE_MAX_RPM`: 默认 `95`（上限 `100`）
- `TUSHARE_MAX_RETRIES`: 默认 `4`（允许 `3–5` 次）
- `TUSHARE_RETRY_DELAY_MS`: 默认 `30000`（30 秒失败重试间隔）
- `DEEPSEEK_API_KEY`: DeepSeek API 密钥（服务端环境变量）
