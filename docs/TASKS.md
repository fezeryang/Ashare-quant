# TASKS.md — Investment OS 权威任务队列

## 2026-12-16 · 多平台人气与跨行业主线

STRATEGY-05 · 已验收多平台人气、百度财经话题、融资与场外申赎、跨行业概念及 V4 Pro 双轮研究。个股搜索次数与全市场当日净入金无可用数据。见[研究与验证记录](agents/STRATEGY_05.md)。

## 2026-12-16 · 题材传导与深度回撤

STRATEGY-04 · 人气口径、题材轮动及催化验证、深度回撤与修复观察。规则只用于抽样，AI 单独复核。 见[研究与验证记录](agents/STRATEGY_04.md)。

## 2026-12-15 · AI-13 统一预测复盘

In progress · 统一当前组合人工预测、AI 个股情景和事件雷达的历史评价与准确率统计。见[实施计划](agents/FORECAST_EVALUATION.md)。

## 2026-12-16 · FEED-01 工作站自行采集与跨模块校验

**Review · 真实开盘连续检查已执行，外部可用性待复验。** 已核验上午及午后前 22 分钟 718 批，股票 58 段、指数 42 段零有效报价均观察到恢复。已修复分源留档、缺价提示和登录项误判。前期收盘、目录、前复权与八工作区验收保留。仍有上游 429、超时、北证50缺失，未验证全天稳定性或实际注销后登录自启。见[验收记录](agents/MARKET_FEED.md)。

## 2026-12-15 · 龙头研究与场内外观察

STRATEGY-03 · 已实测市场龙头、人气与资金对照、两轮 V4 Pro、按材料核对引用与盘中到收盘追踪。范围限本机研究工作站，预测有效性和场外资金规模未验证。 见[实测与口径](agents/LEADER_DESK.md)。

## 2026-12-15 · 核心修复后复核

[变更与证据](reports/CORE_REPAIR_2026-12-15.md) · AUD-01 至 AUD-04 均转 Review。当前版本原检查 20/21，P6 缺目录拒绝，补齐上市记录并增加反向对照后 22/22。下方 Ready 为原审核时点记录。

- AUD-01 剩凭据所有者轮换旧值与发布材料复核。
- AUD-02 剩券商侧凭证与真实持仓事件归因。手工对账、冲销、逐笔重放、政策约束、单笔试算扣费和影子挂单预留已通过隔离测试。
- AUD-03 剩正式身份事件、历史状态回填与交易日覆盖。名称冲突已标待核。
- AUD-04 剩历史成分、复权版本、整手及样本外验证。量化、估值反例已转回归。
- AI-05、AI-06、R2-02 已增图表证据与人工预测批量评价，继续验证多来源与真实模型证据。

## 2026-12-15 · 产品审核新增待办

本轮只完成审核。以下事项均未修复，建议优先于相关结果的生产使用。依据[审核报告第 1、7 节](reports/PRODUCT_AUDIT_2026-12-15.md)。既有 AI、R 队列保留，历史 Done 限于当时样本。

| ID | 优先级与责任 | 状态 | 依赖和验收边界 |
|---|---|---|---|
| AUD-01 | P0 · 运维、产品 | Ready | 配合 R5-01，凭据所有者轮换并脱敏材料，修正超出已验证范围的批准、回测和实盘标签 |
| AUD-02 | P0 · 组合、风控 | Ready | 配合 R4-01、AI-12，政策与目标分离，逐笔校验、冲销、报价时点与独立对账。重测 P1 至 P8 及外部对账差异 |
| AUD-03 | P0 · 数据 | Ready | 配合 AI-07，补证券状态来源、规则生效日期与时点查询。重测 D1、D2、未来行情和财报修订 |
| AUD-04 | P0 · 量化、财务 | Ready | 依赖 AUD-03，联动 R3-02、AI-11，重测 Q1 至 Q5 和 V1 至 V5，旧结果分版本复算 |

AI-04 旧样本已复核到输入组装阶段，3 页 81/81 齐全，真实模型逐页引用仍待验。R1-04 当日分钟以 LIVE-03 的后续盘中记录为准，L2 仍缺可用证据。

## 2026-12-15 · 盘中行情时间

LIVE-03 · 已验证盘中行情时间自动推进、分时加载、切股、市场截面和断线恢复。午休、开收盘边界采用测试验证，未全天实盘观测。 见[行情记录](agents/LIVE_MARKET.md)。

## 2026-12-15 · 电脑端界面范围

UI-DESKTOP · 已将电脑端范围写入长期开发规则和界面回归脚本。

## 2026-12-15 · 机会策略

STRATEGY-02 · 已验证五日行业组合、涨幅及成交领先者换位、公司财报与催化事件联动。当前 18 个题材为行业代理，未验证个股具体业务归属、盘中先后或事件因果。 见[题材验证记录](agents/STRATEGY_RESEARCH.md)。

STRATEGY-01 · 已实现并实测主线与龙头行业对照、跨日样本、双榜与两轮报告。未验收盘中带动关系、完整题材归因和预测有效性。 见[验证记录](agents/STRATEGY_RESEARCH.md)。

## 2026-12-15 · 真实 DeepSeek 情报对照

LIVE-02 · 已验证真实模型、三组隔离对照、按股研究回读与图表交互。样本外效果、公告全文覆盖和持续运行仍待验证。 见[三股实测](reports/DeepSeek-2026-12-15.md)。

## 2026-12-15 · 实时情报与个股影响

LIVE-01 · 个股情报与公开源增量更新已完成本机功能验证。AI-08 仍需持续覆盖、样本外分析和独立复核，其他 AI 任务状态不变。 详见[实现与验证](agents/LIVE_INTELLIGENCE.md)。

## AI 真实实验后续队列 · 2026-12-14

> 本队列是当前下一轮的优先顺序，依据真实 DeepSeek 实验与代码/运行证据更新。`Done` 仅表示该行列出的范围已验收；不得把历史 M7/FR-05 的阶段性完成描述扩展解释为本队列全部完成。

| 序 | ID | 优先级 | 任务 | 当前状态 | 依赖 / 下一步 | 主要验收边界 |
|---:|---|---|---|---|---|---|
| 1 | AI-01 | P0 | DeepSeek 接入及服务端配置 | Done | 已完成；保留密钥服务端边界 | 工作站健康检查显示配置可用；真实请求成功；前端、日志、研究上下文不出现密钥 |
| 2 | AI-02 | P0 | 真实模型推理及研究持久化 | Review | 基础路径已验证，需扩展重载、恢复、失败和版本回读 | `research_runs`/预测账簿可回读；模型、token、引用、分层结论和错误状态完整持久化；不以一次成功调用代替连续验收 |
| 3 | AI-03 | P0 | AI 数据隐私及持仓隔离 | Review | 当前已修改；先做双组合独立复核 | `portfolioId`/授权范围显式进入 AI 上下文、工具、API 和日志；组合 A 不可读取组合 B 的持仓、现金、风险或组合 ID；默认不做跨组合汇总 |
| 4 | AI-04 | P0 | 公告全文覆盖与错误结论检查 | In progress | 已发现 40/81 切片截断缺陷，优先修复 | 指定公告研究必须覆盖全部页/切片，或显式记录可证明的摘要覆盖；第 2、3 页加入回归；截断、解析失败、OCR 缺口和冲突必须阻止过度结论并返回 `UNAVAILABLE`/待核 |
| 5 | AI-05 | P0 | AI 研究上下文与图表证据绑定 | In progress | 依赖 AI-03、AI-04；图表选区需生成不可变 manifest | 记录证券、周期、复权、日期范围、行情快照时点、序列哈希、公告/事件引用；预测或问答可从结果回放到同一图表证据，不能只凭 UI 当前状态 |
| 6 | AI-06 | P0 | 公告、事件、催化剂与预测版本联动 | In progress | 依赖 AI-03、AI-04、AI-05 | 预测追加写入而不覆盖；绑定公告哈希/版本、事件 ID、催化剂窗口、`availableTime`、输入快照哈希、模型/提示词版本和失效条件 |
| 7 | AI-07 | P0 | 数据时点与预测防泄漏 | In progress | 与 AI-04 并行审计，必须先于评价系统 | 统一 `asOf`/`availableTime` 截止；排除未来公告、未来修订、收盘后数据和后见之明复盘；冻结前后上下文可比并有未来数据回归集 |
| 8 | AI-08 | P1 | 多来源主动情报发现 | Ready | 在 P0 证据链通过后扩展直接源、搜索和监控 | 来源注册、授权/成本/覆盖/健康状态、发现时间与发布时间分离；失败不伪装为“无信息”；任务可取消且有预算 |
| 9 | AI-09 | P1 | 市场状态与策略推演 | Ready | 已有市场状态和策略计算基础 | 连接状态→策略假设→触发/失效条件；与简单基线、样本外窗口、费用和成交约束对照，不把规则描述当收益证明 |
| 10 | AI-10 | P1 | 产业链与预期差研究 | Backlog | 依赖 AI-08、AI-09 | 事件—产业—产品—公司—证券时序图；每条边有证据、有效期、方向和推测标记；预期差缺失必须显式 `UNAVAILABLE` |
| 11 | AI-11 | P1 | AI 结合量化实验 | Ready | 依赖 AI-07、AI-09；先登记实验协议 | 比较仅量化、仅情报、AI 辅助和简单基线；时间滚动样本外、purge/embargo（如需）、成本后表现和失败实验全部留档 |
| 12 | AI-12 | P1 | 真实持仓影响及风险联动 | Review | 依赖 AI-03、AI-06；只读/隔离账簿验收 | 公告/事件映射持仓、集中度、现金、T+1、风险和归因；提供 `HOLD_UNCHANGED` 对照；不写真实账簿、不触碰交易通道 |
| 13 | AI-13 | P1 | 模型质量测试集与评价系统 | Backlog | 依赖 AI-04、AI-07、AI-11 | 建立带金标准和时点的测试集；评价引用正确率、覆盖率、幻觉/错误结论、隐私串账、校准、提前量、成本和延迟；失败预测不得被删除 |
| 14 | AI-14 | P2 | 群体行为推演与多模型融合 | Backlog | 依赖 P0/P1 门禁和评价集 | 真实事实与模拟输出隔离；固定场景、随机种子、模型/代码版本和多次分布；未经校准不显示为真实概率或交易信号 |
| 15 | AI-15 | P2 | 自动研究任务、预算和持续学习 | Backlog | 依赖 AI-08、AI-13、AI-14 | 队列、预算、重试、取消、审计、版本回滚和人工批准；持续学习只追加实验，不自动修改生产模型或事实库 |

### 队列门禁

1. AI-03、AI-04、AI-07 是所有后续 AI 结论的真实性闸门；未通过前，不能宣称预测链生产可用。
2. AI-05、AI-06 通过后，才允许把公告/图表/事件上下文稳定沉淀到预测账簿和机会卡片。
3. AI-08 至 AI-13 通过后，才进入群体推演、持续学习和自动任务编排。
4. 现有 R1-05、R2-02、R3-02、R4-01、R5-01 继续保留；本队列补充其 AI 实验后的执行顺序，不删除原有任务。

证据与真实实验基线见 `docs/reports/AI_REAL_EXPERIMENT_2026-12-14.md`。

---

## Windows V4 权威队列 · 2026-12-14

| ID | 范围与责任 | 状态 | 验收边界及证据 |
|---|---|---|---|
| OPS-01 | Windows 工作站后台运行 | Done | 当前登录会话内守护、复用实例、隔离退出恢复、主动停止、八工作区 Chrome 与关窗后 API。见 quality/ACCEPTANCE.md。跨收盘仍归 R1-05 |
| R1-01 | Data / 取数过程和时点 | Done | 日线五项轨迹、日历补取、断网与 403 分开处理。verify、faults、terminalCalendar |
| R1-02 | UX / 价格路径与研究 | Done | 选区、回撤、同日行业、同批候选、核对页。verify、dockResearch |
| R1-03 | Chart / 多周期与比较 | Done | 指定历史交易日回看及各周期、复权、共同比较窗口。periods |
| R1-04 | Data / 当日分钟与 L2 | Blocked | 盘中当日无有效记录，L2 来源未接入。保持不可用提示，等待合法数据再验收 |
| R1-05 | QA / 驻留和回放 | In progress | 单帧禁播已验。需真实多帧和跨收盘核对，另做独立浏览器复核 |
| R2-01 | Intelligence / 公告原文 | Done | 终端选中公告、提取、分类、去重、账簿选中、返回原文页码和跨标的拒绝。disclosure、terminalEvidence |
| R2-02 | Intelligence / 预测全流程 | In progress | 在隔离账簿继续验证取证版本绑定、催化剂、冻结及到期评估。外部检索按实际授权验收 |
| R3-01 | Quant / 异动复核 | Done | 同步与缓存区分，排名到 21 根，后五日样本和点选复核。audit、ruleStudy |
| R3-02 | Quant / 真实策略比较 | Ready | 建立样本外、同一时期基准、费用与可成交约束，检验事件因子和规则表现 |
| R4-01 | Portfolio / 账簿与风险 | Backlog | 隔离测试账户验证持仓事件、风险影响、维持原组合基准和归因，不写真实账簿 |
| R5-01 | Architecture / 生产门禁 | Backlog | 模型及工具审核、持续运行与故障演练、性能及独立验收，交易授权另行处理 |

Done 仅覆盖表内验收范围。浏览器证据与执行命令见 `quality/ACCEPTANCE.md`。

---

## 历史版本记录 · 以下环境和结论仅供追溯

> 状态定义：`Backlog` | `Ready` | `In progress` | `Review` | `Blocked` | `Done`  
> 规则：仅当验收测试实际通过且证据可查时才可标记 `Done`。

## M0 阶段任务（现状核查、可行性与工程基座）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M0-01** | FR-11 | 仓库与本机/沙箱运行环境盘点及工程基座初始化 | Main / Architecture | P0 | Done | 无 | 查明 OS/CPU/RAM/Node/Python/包状态；保留已有文件；建立 Express+Vite+TS 可启动主线与 `node:test` 测试脚本 | 实测 Linux 4vCPU/4GiB, Node v22.23.5, Py 3.11.2(无pip); `npm run dev`/`test`/`lint`/`build` 通过 |
| **M0-02** | FR-01, FR-03, FR-10 | A 股真实数据源与券商接入可行性探测 | A-share Data / Execution | P0 | Done | M0-01 | 实测公共行情、K 线与公告接口响应、编码与延迟；明确券商/XtQuant 阻塞项，不虚构连通 | 实测腾讯行情/K线、新浪、东财快照、CNINFO 200 OK；东财列表 502、推历史失败；QMT 需 Windows 与账户授权 |
| **M0-03** | §3, §6 | 系统架构、12 类领域模型、接口契约与初始 ADR | Architecture | P0 | Done | M0-01 | 输出 `ARCHITECTURE.md`、`DOMAIN_MODEL.md`、`INTERFACE_CONTRACTS.md`、`ADR-001..003` 与 `src/domain/types.ts` | 文档与 TS 类型定义一致并通过 `tsc --noEmit` |
| **M0-04** | §7 | PRD 候选开源项目许可证、维护与适配审查 | Open-source Research | P0 | Done | 无 | 核实 PRD §7 全部 14+ 候选项目许可证（含 GPL/AGPL 风险）、Windows/A 股适配及复用边界 | `docs/research/OPEN_SOURCE_REGISTRY.md` 已完成外部检索核实 |
| **M0-05** | FR-10, §8, §9 | 质量门禁、风险登记、运行手册与 A 股规则/风控核心单测 | QA / Security / Execution | P0 | Done | M0-03 | 建立 `TEST_PLAN`、`ACCEPTANCE`、`RISK_REGISTER`、`RELEASE_GATES`、`RUNBOOK`；编写 T+1/涨跌停/PIT/风控单测 | `src/core/ashareRules.test.ts` 与 `parsers.test.ts` 全部通过 `tsx --test` |
| **M0-06** | FR-01, §5 | 产品工作区信息架构与 M0 可运行工作站交付 | Product & UX | P0 | Done | M0-02, M0-03, M0-05 | 建立信息架构与纵向交付顺序；交付具备真实行情/公告探测、规则风控沙箱与透明未配置状态的工作站 UI | Playwright 真实浏览器截图与交互验证通过，零控制台错误 |
| **M0-07** | Playbook §3 | 长期工程文档、交接体系与 M0 阶段报告 | Main Agent | P0 | Done | M0-01..06 | 初始化 `AGENTS.md`、`README.md`、`PLAN`、`TASKS`、`STATUS`、`HANDOFF`、`CHANGELOG` 及 M0 报告 | 所有文件落盘且相互引用一致 |
| **M0-08** | FR-03, FR-06 | Windows 本机 Python 科学计算与 DuckDB 侧车环境验证 | A-share Data / Quant | P0 | Blocked | 用户 Windows 本机 | 在用户 Windows 本机验证 Python 3.11+、DuckDB、AKShare、Polars、PyPortfolioOpt 运行 | **阻塞**：当前运行环境为无 pip 的 Linux 容器；待用户在 Windows 本机执行或确认运行拓扑 |

## M1 阶段任务（真实行情闭环与数据底座 — 已完成可运行闭环，外部权限项保持阻塞）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M1-01** | FR-03 | 证券主数据与交易日历本地存储（SQLite WAL + `Asia/Shanghai` 日历） | A-share Data | P0 | Done | M0-03 | 支持沪深北股票代码标准化、交易日/盘中时段判断、日/周/月 K 线幂等去重 | `src/core/calendar.ts` & `src/server/storage.ts` + `calendar.test.ts` & `storage.test.ts` 通过 |
| **M1-02** | FR-01, FR-03 | 多源 A 股行情/K 线适配器与故障切换（腾讯→新浪→东财）及 CNINFO `orgId` 解析 | A-share Data | P0 | Done | M0-02 | 主源失败自动切换备源并落盘质量审计日志；CNINFO 先查 `topSearch` 获取 `orgId` | `src/server/marketService.ts` 实测 `600519.SH` 返回 12 条巨潮公告与真实快照 |
| **M1-03** | FR-01, FR-02 | 专业 K 线工作区（Lightweight Charts v5 + 多周期/复权切换 + 公告标记） | Product & UX / Real-time | P0 | Done | M1-02 | `lightweight-charts` (MIT+归因) 日/周/月及 QFQ/NONE 切换、成交量与 CNINFO 披露日标记 | `src/components/MarketTerminalPanel.tsx` Playwright 浏览器截图与周期切换实测通过 |
| **M1-04** | FR-02 | 快照录制、确定性市场回放器与 P50/P95/P99 延迟质量监控 | Real-time Market | P0 | Done | M1-02 | 每次同步真实快照持久化至 SQLite；支持回放滑块与 P50/P95/P99 延迟统计及异常日志 | `MarketTerminalPanel` 回放与延迟质量面板实测记录真实样本与分位数 |
| **M1-05** | FR-09 | 只读投资组合账簿（Ledger）最小闭环（T+1 可卖与费用核对） | Portfolio & Risk | P0 | Done | M1-01 | 区分 `REAL_READONLY` 与 `SHADOW_SIM`，万2.5佣金(最低5元)+千0.5印花税与 T+1 冻结拒卖 | `src/core/ledger.ts` (`ledger.test.ts`) + Playwright 入金/买入/T+1拒卖/撤销全流程通过 |
| **M1-06** | FR-10 | 用户券商/QMT 资格与行情授权边界确认 | Execution & Compliance | P0 | Blocked | 用户确认 | 明确用户使用的券商、是否具备 MiniQMT/XtQuant 权限、是否接受只读先行 | **阻塞**：等待用户反馈确认，实盘通道保持物理禁用 |

## M2 阶段任务队列（非结构化情报、公告 PDF 原文与 AI Harness — 已完成）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M2-01** | FR-04 | 巨潮公告全文 PDF 获取、文本切分与原文页码/段落定位 | Unstructured Data | P0 | Done | M1-02 | 下载真实 CNINFO PDF 并建立带页码/段落索引的结构化切片，支持原文溯源跳转 | 采用纯 JS `unpdf` + SSRF 域名白名单校验 (`static.cninfo.com.cn`)；实测 `600036.SH` PDF `1225711907` 真实解析并持久化页码切片 |
| **M2-02** | FR-04 | 公告与财报事件结构化抽取与个股/持仓关联时间轴 | Unstructured Data | P0 | Done | M2-01, M1-05 | 提取减持、回购、业绩预告、分红除权、监管问询等结构化标签并与账簿持仓标的关联 | `src/core/intelligence.ts` + `intelligenceService.ts` 严格绑定 `disclosedTime` 并关联 `PortfolioLedger` 持仓与自选股 |
| **M2-03** | FR-05 | AI Harness Skill Registry 与严格类型化工具注册表 | AI Harness | P0 | Done | M1-01 | 建立只读工具集（查行情、查持仓、查公告切片、算风控），工具调用全量审计落库 | `src/core/harnessGuard.ts` + `aiHarnessService.ts`；6 个只读工具白名单、`tool_audit_logs` 落盘，零写/交易权限 |
| **M2-04** | FR-05 | 投研工作流持久任务、断点恢复与 Prompt Injection 防御测试 | AI Harness / Security | P0 | Done | M2-03 | 长任务状态可落盘恢复；外部公告文本中的恶意提示注入被隔离拒绝且不越权调工具 | `research_runs` 断点暂停/恢复/失败重试测试通过；`INJ-01`..`INJ-04` 对抗测试集 100% 阻断 |
| **M2-05** | FR-01, FR-04 | 情报中心（Intelligence Hub）与 AI 投研工作台前端 | Product & UX | P0 | Done | M2-01, M2-03 | 展示结构化事件流、PDF 原文引用卡片、AI 工具调用追踪与人工审阅确认流 | `src/components/IntelligenceHubPanel.tsx` Playwright 桌面与深色移动端端到端验证通过 |

## M3 阶段任务队列（量化研究、企业财务三表估值与回测防泄漏 — 已完成）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M3-01** | FR-06, FR-07 | 上市公司三大财务报表标准化主数据与 PIT 财报修正溯源表 | A-share Data / Modeling | P0 | Done | M1-01, M2-02 | 存储资产负债表/利润表/现金流量表并严格区分 `disclosedDate` (`NOTICE_DATE`) 与 `reportDate`、`revisedDate` | 实测东财 `ZYZBAjaxNew` + `RPT_DMSK_FN_INCOME/BALANCE/CASHFLOW` 同步 `600519.SH` 12 期真实财报并入库 SQLite `financial_statements` |
| **M3-02** | FR-07 | 企业财务三表联动、杜邦拆解与 DCF/相对估值数学核验引擎 | Modeling | P0 | Done | M3-01 | 纯函数/沙箱估值模型通过已知答案数学单测与 5×5 敏感性矩阵核验 | `src/core/financialModel.ts` (`financialModel.test.ts` 通过)，资产负债表恒等式差额 ¥0.00，PV+TV=EV 校验通过 |
| **M3-03** | FR-06 | 量化因子研究台与截面回测引擎（T+1/涨跌停/防未来函数泄漏） | Quant Research | P0 | Done | M3-01 | 支持 IC/Rank IC、ICIR、Q1-Q5 分层净值、换手率/印花税/滑点成本与基准对照及 PIT 审计 | `src/core/quantEngine.ts` (`quantEngine.test.ts` 通过)；实测 6 只真实 A 股 `MOM_20D` 19 期调仓 0 次未来泄漏 |
| **M3-04** | FR-08 | `OpportunityThesis` 机会全生命周期研究卡片与状态流转 | Product & UX | P1 | Done | M2-05, M3-02 | 将情报事件、财务估值与因子信号串联为结构化研究假设卡片并支持状态跃迁 | `opportunity_theses` SQLite 持久化 + `QuantValuationPanel.tsx` 三大模块 Playwright 端到端通过，绝不自动触发交易 |

## M4 阶段任务队列（投资组合持续管理与独立事前风控 — 已完成）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M4-01** | FR-09 | 目标权重配置、零差异复式对账、漂移监控与告警去重 | Portfolio & Risk | P0 | Done | M1-05, M3-04 | 监测持仓相对目标权重偏离、单票集中度黑线与现金缓冲，按 `dedupKey` 日级去重落盘 | `src/core/rebalanceEngine.ts` + SQLite `portfolio_policies` & `portfolio_alerts` + Playwright 实测 `Diff ¥0.00` 与去重确认通过 |
| **M4-02** | FR-09 | 投资组合再平衡优化器（含 `HOLD_UNCHANGED` 基线对照与摩擦成本拖累） | Quant / Portfolio | P0 | Done | M3-03, M4-01 | 生成 `TradePlanRecord` 候选调仓方案，严格按整百股拆解并同表对比维持现状 vs 调仓方案 | `buildRebalanceTradePlan` 输出 `HOLD_UNCHANGED` vs `REBALANCE_PROPOSED`、佣金/印花税/过户费/滑点与换手必要性评价 |
| **M4-03** | FR-10 | 独立事前风控网关（T+1 冻结/整手/单票上限/现金缓冲/缺价/物理锁硬拦截） | Security / Risk | P0 | Done | M4-02 | 不满足风控边界一律 `RISK_REJECTED` 并审计落库；实盘渠道物理锁定 `DISABLED_PLAN_ONLY` | `rebalanceEngine.test.ts` + `portfolioM4Service.test.ts` 通过，T+0 买股当日卖出硬拒绝、`trade_plans` SQLite 审计通过 |
| **M4-04** | FR-09 | 组合再平衡与风控审计工作台前端 | Product & UX | P1 | Done | M4-01..03 | 在可视化账簿内对比目标权重、漂移、去重预警、候选 `TradePlan` 与风控审批表 | `PortfolioLedgerPanel.tsx` 三子页签桌面 + 深色移动端 Playwright 端到端验证通过 |

## M5 阶段任务队列（影子模拟订单状态机、滑点归因与 G5 混沌演练 — 已完成）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M5-01** | FR-10 | 影子订单状态机（幂等单号/未知挂起/部分成交/撤单拒单生命周期） | Execution Engine | P0 | Done | M4-03 | 支持将 `RISK_APPROVED` `TradePlan` 拆单至影子订单状态机并防重复提交 | `src/core/shadowExecution.ts` + `executionM5Service.ts` + `shadow_orders` 唯一 `client_order_id` 索引；`SHADOW_SIM` 专属 |
| **M5-02** | FR-11 | 断线恢复、上游超时/限流与急停（Kill Switch）故障演练框架 | Real-time / QA | P0 | Done | M5-01 | 内置混沌故障注入演练（网络超时/缺价/状态挂起/只读隔离），急停秒级生效并批撤未结单 | 7 项 G5 隔离内存混沌演练套件（`CHAOS-01`..`CHAOS-07`）全部 `7/7` 通过；实盘通道保持物理禁用 |
| **M5-03** | FR-10 | 影子成交回写与执行滑点偏差归因审计台 | Portfolio & UX | P1 | Done | M5-01 | 将影子成交原子回写至 `ledger_entries` 并追踪加权滑点 bps 与滑点损益 | `shadowExecution.test.ts` + `executionM5Service.test.ts` + Playwright 实测 `000001.SZ` 对账恢复成交回写账簿流水 |
| **M5-04** | FR-11 | 三标签风控与影子执行工作台及 Windows QMT 联调前置验证清单 | QA / Execution | P1 | Done | M0-08, M5-02 | 升级三页签工作台，清晰展示沙箱已就绪项与 `M0-08`/`M1-06` 外部阻塞状态 | `RiskSandboxPanel.tsx` 三子页签桌面 + 深色移动端 Playwright 验证通过 |

## M6 阶段任务队列（券商实盘适配与发布门禁 — 物理锁定待授权）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 阻塞 / 前提 |
|---|---|---|---|---|---|---|---|---|
| **M6-PRE** | FR-10 | Windows MiniQMT / XtQuant 只读侧车契约模板 (`READ_ONLY_ONLY`) | Execution / Data | P1 | Done | M0-08, M5-04 | 交付无下单函数的 Python 只读侧车脚本并在控制面可视化模板与准入前提 | `sidecar/windows_qmt_sidecar_readonly.py` 实测 `--check` 与 `/api/m6/readiness` 正常 |
| **M6-01** | FR-10 | Windows 本机 MiniQMT / XtQuant 只读持仓与成交对账联调 | Execution Engine | P0 | Blocked | M0-08, M1-06 | 在用户 Windows 本机验证 `xtdata`/`xttrader` 只读订阅与本机侧车连通 | **阻塞**：待用户本机环境接入 |
| **M6-02** | FR-10 | 用户个人风险限额书面签认与 G6 实盘准入安全审计 | Security / Risk | P0 | Blocked | M1-06, M5-04 | 书面确认单笔/单日限额、程序化合规核验及 Kill Switch 应急手册签署 | **阻塞**：未经明确授权禁止实盘 |
| **M6-03** | FR-10 | 受控实盘路由器灰度开启（需解锁 `DISABLED_PLAN_ONLY` 物理锁） | Main / Execution | P0 | Blocked | M6-01, M6-02 | 通过 G6 全部实盘门禁测试前永久保持物理禁用状态 | **物理锁定 DISABLED** |

## M7 阶段任务队列（专业增强与持续研发 — 不受实盘阻塞的高阶投研能力已完成）

| ID | 需求 | 标题 | 负责人角色 | 优先级 | 状态 | 依赖 | 验收标准 | 证据 / 备注 |
|---|---|---|---|---|---|---|---|---|
| **M7-01** | FR-06, FR-09 | 多模型组合优化器（HRP 层次风险平价 / IVP / 限额最小方差 / EW）与 95% CVaR 核验 | Quant / Portfolio | P1 | Done | M3-03, M4-01 | 基于公共对齐真实日线求解协方差矩阵与层次二分风险平价，支持受限权重导入 M4 投资政策（仅计划态） | `src/core/advancedPortfolio.ts` (`advancedPortfolio.test.ts` 通过)，119 交易日实测 `CVaR >= VaR` 成立 |
| **M7-02** | FR-02, §8 | 全市场/自选股量价异动扫描器（RVOL/涨跌/突破/年化波动）与本地延迟预算压测 | Real-time / QA | P1 | Done | M1-02, M1-04 | 计算 20 日量比、20 日突破与年化波动率并排序；执行多轮本地扫描压测校验 PRD §8 (`P95<=10ms, P99<=50ms`) | `/api/m7/anomalies` + Playwright 实测 16 只标的 `P95=0.489ms, P99=1.723ms` 达标，无数据标 `UNAVAILABLE` |
| **M7-03** | FR-06, §8 | Champion vs Challenger 模型实验台账与原子晋升/回滚 | Modeling / QA | P1 | Done | M3-04, M7-01 | SQLite 持久化实验指标，晋升冠军时原子降级同类型原冠军并支持归档回滚 | `model_experiments` 表 + `storage.test.ts` + `advancedM7Service.test.ts` + Playwright 原子切换通过 |
| **M7-04** | FR-09 | 组合历史净值曲线、TWR / MWR (XIRR)、显性费率拖累与方案反事实跟踪 | Portfolio & Risk | P1 | Done | M1-05, M4-02 | 基于账簿流水与历史真实日线重构净值序列、对齐基准收益 (`000001.SH` 等含 `NONE` 指数行情)、拆解分红/手续费归因并对比历史 `TradePlan` 调仓 vs `HOLD` 反事实 Alpha | `src/core/portfolioAttribution.ts` (`portfolioAttribution.test.ts` 3/3) + `getPortfolioAttributionReport` + Playwright 121 日对齐曲线验证通过 |
| **M7-05** | FR-01, FR-06 | 证券池实测市场宽度条、`MA5/MA20/MA60` 均线开关与因子模型台账登记 | Product & UX / Quant | P1 | Done | M1-03, M3-03, M7-03 | K 线工作区展示纯实测缓存宽度分布与 `MA5/MA20/MA60` 均线开关（缺价标明缺口）；量化因子回测支持一键登记至 Champion/Challenger 实验台账 | `summarizeCachedMarketBreadth` + `MarketTerminalPanel.tsx` + `QuantValuationPanel.tsx` + Playwright 验证通过 |
| **M7-06** | FR-01 | 行情终端 PRD 全量校准（全景指数、涨跌停/行业分布、规则/L1-L2 披露、BOLL/多标的对比、工作区持久化与 AI 上下文联动） | Product & UX / A-share Data | P1 | Done | M1-03, M7-05 | 展示五大指数全景卡片与行业分布、个股涨跌停价与最小买单、L1/L2 层级与双时间戳声明、`BOLL(20,2)` 与多标的归一化对比、`terminal_workspaces` 存取及 AI 上下文直传 | `marketTerminalMath.test.ts` (`56/56`) + `/api/terminal/panorama`/`compare`/`workspaces` + Playwright 验证通过 |
| **M7-07** | FR-04, FR-05 | DeepSeek 投研情报与 AI 能力中心 PRD 全面升级（5 项 Agent Skills、8 个只读工具、认知六分层、预算/取消/复核与假设沉淀） | AI Harness / Product & UX | P1 | Done | M2-05, M3-04 | 4 大子页签架构：巨潮刷新与 PDF 全文检索、事件置信与预期差 `UNAVAILABLE` 披露、模型路由与轮次预算、事实/计算/假设/推断/未知/失效条件分离、人工复核签认、沉淀至 `OpportunityThesis`、5 项 Skill 启停治理与 `INJ-01..04` 100% 阻断 | `aiHarnessFlow.test.ts` + `intelligence.test.ts` + `harnessGuard.test.ts` (`61/61`) + Playwright 浅/深/移动端验证通过 |
| **M7-08** | FR-04, FR-05, FR-06, FR-08 | A 股中短线（5–60 日）6 维财报/公告因子拆解与 DeepSeek 智能问答/深度研报引擎 | AI Harness / Quant / Product & UX | P1 | Done | M7-07, M3-01 | 5 大子页签架构：PIT 6 维确定性因子拆解与近 60 日排雷红线、一键同步财报行情补齐因子、DeepSeek 精准问答与深度研报双模式、PDF 引用核验与注入拦截、SQLite 问答留痕与一键沉淀为 `OpportunityThesis`、第 6 项 Skill `skill-midshort-factor` | `midShortFactorEngine.test.ts` + `intelligenceQaFlow.test.ts` (`67/67`) + Playwright 实测真实 DeepSeek 问答、页码核验、注入拦截与浅/深/移动端零溢出通过 |
| **M7-09** | FR-02, FR-04, FR-05, FR-08 | A 股短线龙头识别、全市场情绪周期、7×24 实时快讯与 DeepSeek 提前先手预判引擎 | AI Harness / A-share Data / Product & UX | P1 | Done | M7-08, M1-02 | 6 大子页签架构（默认首屏「短线龙头与情绪预判」）：Tushare 全市场 5 日真实行情 + `daily_basic` + `top_list` 与东财/新浪 7×24 实时快讯（SSRF 白名单 + XML 隔离）、情绪周期 5 态与连板梯队、剔除 `N/C` 新股的主线板块共振排行、`先手潜伏/真龙梯队/趋势中军` 识别、DeepSeek 条件化次日先手预判与防接盘警示、一键看 K 线与沉淀 `OpportunityThesis`、第 7 项 Skill `skill-short-term-leader` | `shortTermLeaderEngine.test.ts` + `shortTermRadarFlow.test.ts` (`71/71`) + Playwright 实测 5,579 只 A 股同步、25–32 条 7×24 快讯、DeepSeek 实时预判 (`15,099 tokens`)、注入拦截、假设沉淀与重载持久化通过 |
| **M7-10** | FR-04, FR-05 | DeepSeek 短线分析可视化过程（SSE 5 阶段流水线）、防事后新鲜度透明审计与二阶先手可视化看板 | AI Harness / Product & UX | P1 | Done | M7-09 | 新增 `POST /api/intelligence/short-term-radar/ai-forecast-stream` 实时 SSE 5 阶段推演进度与持久化回溯；确定性剔除 >24h 旧快讯、>7d 旧公告及「收评/涨停复盘」类事后内容并展示「已纳入/已剔除」审计清单；交付情绪仪表盘 SVG、主线共振柱图、交互式量价象限散点图、二阶预期差传导卡片（拥挤度 vs 先手优势）与校准收盘价的 SVG 实盘价位战术标尺 | `shortTermLeaderEngine.test.ts` + `shortTermRadarFlow.test.ts` (`72/72`) + Playwright 桌面浅/深色与 `390x844` 移动端实测 SSE 实时推演 (`31.3s`, `14,980 tokens`)、4 条过期公告剔除清单切换、SVG 标尺与注入 `BLOCKED` 拦截零报错零溢出通过 |
| **M7-11** | FR-05 | DeepSeek 情报全模块零注入 GFM Markdown 渲染引擎与 LLM JSON 容错解包 | Product & UX / AI Harness | P1 | Done | M7-10 | 交付 `markdownBlocks.ts` 与 `SafeMarkdownProse.tsx`（完整支持标题、加粗/斜体、行内与围栏代码、GFM 表格、嵌套有序/无序列表、引用块与白名单外链）及 `parseLooseJsonObject` / `normalizeMarkdownSource` 容错解包，全面覆盖短线反方陷阱、推演正文、中短线问答与深度研报 | `markdownBlocks.test.ts` (`75/75`) + Playwright 桌面浅/深色与移动端实测「独立反方泼冷水与防接盘陷阱」及下方推演正文零裸符号泄漏、零报错通过 |
| **M7-12** | FR-01, FR-02, FR-05 | 大盘 8 大宽基指数、全市场 109 行业板块、个股领涨/领跌状态分析、交互可视化与 DeepSeek AI 接入 | A-share Data / AI Harness / Product & UX | P1 | Done | M7-11 | 新增顶级工作区「大盘与板块」：覆盖 8 大核心指数（20 日走势、MA5/MA20、量比与 7 类大盘状态）、大小盘剪刀差与 11 档全市场涨跌分布直方图；覆盖全市场 109 行业 12 类领涨/震荡/领跌状态，交付领涨 Top 10 vs 领跌 Top 10 双向对比、可点击四象限板块轮动气泡图、12 态筛选条与全行业搜索排序明细；每板块及全市场均拆解领涨股（7 态）与领跌股（6 态）并直达 K 线/个股深研；接入 DeepSeek 大盘与板块 SSE 4 阶段 AI 研判台、第 8 项只读 Skill `skill-market-sector-regime`、SQLite 持久化与提示词注入拦截 | `marketSectorEngine.test.ts` + `marketSectorService.test.ts` (`81/81`) + Playwright 桌面浅/深色与 `390x844` 移动端实测 5,579 只 A 股 / 109 行业同步、黄金/旅游景点板块下钻、DeepSeek 实时 SSE 研判 (`45.0s`, `21,510 tokens`)、注入硬阻断、重载持久化与零报错零溢出通过 |
| **M7-13** | FR-01, FR-05 | 「大盘与板块」板块内领涨/领跌股气泡图与双向柱状图、行内 AI 深度诊断、4 子页签紧凑折叠重构与全链路跳转修复 | Product & UX / AI Harness | P1 | Done | M7-12 | 单板块样本扩至 Top 8 领涨 + Top 8 领跌并交付可切换「气泡图 / 双向柱图」交互组件与检视条；新增三类板块成交额堆叠分布条与全市场 Top 12 强弱柱图；在板块深拆面板内置可折叠 DeepSeek 板块 AI 诊断流式区；拆分为 4 个聚焦子页签，8 指数/明细表/AI 长报告均支持一键折叠；修复全部顶层与子模块跳转置顶滚动、清空过期跨模块重定向、精准路由 `factor-qa`/`harness` 及打通总览与行情终端的「板块分析」直达入口 | `marketSectorEngine.test.ts` (`81/81`) + Playwright 桌面浅/深色与 `390x844` 移动端端到端验证气泡/柱图切换、折叠控件、板块行内 SSE AI 诊断、总览/行情终端/DeepSeek 情报双向零错乱跳转与零报错零溢出通过 |
| **M7-14** | FR-01, FR-05 | 经典短线策略（养家双环 + asking 超跌）2026 A 股实情反教条升级与大盘/板块可视化深度增强 | Quant / AI Harness / Product & UX | P1 | Done | M7-13 | 落地双环群体博弈（追涨环 O-1 / 抄底环 O-2 / R-O4 补跌预警）、现代 P05 尾端跌幅与 5 日相对量比、热点四层分级矩阵、同板块 R-C5/C6 低位套利链、asking 四因子防雷超跌体检榜（剔 ST/一字跌停、警示 A-B8 巨量跌停压顶、强制 3–5 日时效与单票上限）；升级板块及全市场气泡图（双轴切换/方向过滤/四象限计数/角色着色/防重叠标签）与双向柱图；DeepSeek 诊断与短线雷达同步注入 2026 反教条校准 | `marketSectorEngine.test.ts` + `shortTermLeaderEngine.test.ts` + `marketSectorService.test.ts` (`84/84`) + 真实同步 5,579 只 A 股 / 109 行业 + Playwright 浅/深色桌面与 `390x844` 移动端实机核验零报错零溢出通过 |
| **M7-15** | FR-01, FR-05, FR-06, FR-07, FR-09 | 量化与估值实战化双环选股联动、行情终端个股全维前瞻舱与 DeepSeek 个股 360° 预测工作台 | Quant / AI Harness / Product & UX | P1 | Done | M7-14 | 「量化与估值」新增实时 4 模式全市场量化选股器与 3 套动态策略池一键导入因子回测（新增 `VOL_PRICE_BREAKOUT`/`OVERSOLD_LIQ_BOUNCE`）与 HRP/CVaR 优化（一键套用今日双环风控约束），DCF 新增二分法 Reverse DCF 隐含增速与双环择时共振；「行情终端」新增内联五维遥测条与「全维诊断与前瞻」子视图（五维评分、`MACD/RSI14/KDJ/ATR14/VWAP20/60`、支撑压力梯子与 SVG 1–5D 三情景价格走廊）；「DeepSeek 情报」新增「个股360°前瞻预测」子页签、4 阶段 SSE 推演、`stock_ai_forecasts` 持久化、提示词注入拦截与一键沉淀 `OpportunityThesis` | `stockPredictiveEngine.test.ts` + `quantEngine.test.ts` + `stockPredictiveService.test.ts` (`89/89`) + 实盘 API 联调 + Playwright 桌面浅/深色 (`1440x900`) 与移动端 (`390x844`) 零报错零溢出验证通过 |






