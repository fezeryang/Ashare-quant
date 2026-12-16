# Investment OS 核心修复与复验

2026-12-15 · 分支 rebuild/v4-workstation · 电脑端

[原审核](PRODUCT_AUDIT_2026-12-15.md)的 [4/21](../../../.acceptance/product-audit-20261215/checks.json) 在首轮修复后达到 [21/21](../../../.acceptance/product-repair-20261215/checks.json)。后续工作站加入当期证券目录过滤，当前代码原样复跑为 [20/21](../../../.acceptance/product-recheck-20261215/checks.json)。P6 只提供了报价，没有提供上市资料，当前版本按证券状态未核实拒绝，未生成调仓明细。保留此限制。

在[同一脚本副本](../../../.acceptance/product-recheck-20261215/with-directory.mjs)为 P3 至 P6 补同一条合成上市记录，保留各项原判断，并单独检查 P6 缺目录时拒绝。共 [22/22 通过](../../../.acceptance/product-recheck-20261215/with-directory.json)。仅验证合成条件下的行为。真实交易关闭。

## 当前复验

- [桌面操作记录](../../../.acceptance/product-recheck-20261215/desktop.json)覆盖三种桌面窗口、八个工作区和八条流程。回测明细为 30 个有效周期，原 494 期包含等待共同有效样本的时间。案例只验证程序行为。
- 单笔试算、影子报单与调仓共用[交易成本](../../src/core/tradeCosts.ts)。10 万元组合拟买入 2.5 万元，税费 6.50 元和预计滑点 25 元使仓位升至 25.008%，超过 25% 限制。[超限截图](../../../.acceptance/product-recheck-20261215/risk-cap.png) · [费用与剩余现金](../../../.acceptance/product-recheck-20261215/risk-costs.png)。同一报价源时间已过 20 秒、接收仅 1 秒，5 秒阈值仍拒绝。
- 影子账户按状态查询未完成买单，预留成本、现金和同票敞口，卖单预留可卖量。另测 205 笔较新已撤单、急停批撤及手工对账差异。[服务测试](../../src/server/executionM5Service.test.ts) · [临界金额](../../src/core/ashareRules.test.ts)。计费使用项目默认估算与政策滑点，实际券商费率和分批成交成本未核验。
- 交易日历重复同步相同数据时保留原可用时间。开休市或前一交易日有变更才更新。已经被覆盖的旧值无法推断，尚未保存全部历史版本。[回归测试](../../src/server/financialIntegrity.test.ts)。
- [全量测试](../../../.acceptance/product-recheck-20261215/test.log) · [类型检查](../../../.acceptance/product-recheck-20261215/lint.log) · [生产构建](../../../.acceptance/product-recheck-20261215/build.log)。

## 已完成的变更

| 范围 | 行为变化 | 证据 |
|---|---|---|
| AUD-01 材料与标签 | 根目录 V4 原文凭据替换为占位符。本机配置未改，尚未轮换。量化与计划页面区分研究试算、候选模型和已有正式权限。新增模型走候选路径，未经独立时点验证不能晋级 | [估值与量化界面](../../src/components/QuantValuationPanel.tsx) |
| AUD-02 目标权重 | 按可行总仓位分配，以基点取整并保留剩余现金。两只股票各限 20% 时四个模型均各分配 20%，留现 60%。导入仅改目标，超过当前组合政策则拒绝 | [优化验收](../../../.acceptance/product-repair-20261215/optimizer-cash.png) · [服务测试](../../src/server/advancedM7Service.test.ts) |
| AUD-02 账簿与风控 | 重放每笔现金与当日冻结量。非法历史流水被拒。冲销保留原笔、原因、时间和本地操作者标记。校验源时间、接收时点、同日有效性、急停和空目标。对账单手工输入现金、持股和可卖量，差异会阻断计划 | [冲销回读](../../../.acceptance/product-repair-20261215/book-reload.png) · [差异](../../../.acceptance/product-repair-20261215/external-MISMATCH.png) · [对账一致](../../../.acceptance/product-repair-20261215/external-MATCH.png) |
| AUD-03 风险状态 | 新增与更新均保留显式警示，名称与普通状态冲突标为 REVIEW。启动时检查异常标记。历史交易规则按日期选择 | [规则测试](../../src/core/ashareRules.test.ts) · [状态、时点及估值测试](../../src/server/financialIntegrity.test.ts) |
| AUD-04 回测 | 收盘冻结名单，下一交易日开盘试算。按持仓延续、买卖成本和现金计算净值。涨停或跌停受阻不会回退原榜或释放受限仓位。未来缺价不换股，估值不完整明确标记。初始等待不计绩效，展示实际选股、持仓和受阻明细 | [回测列表](../../../.acceptance/product-repair-20261215/backtest-ledger.png) · [成交测试](../../src/core/quantExecution.test.ts) |
| AUD-04 估值 | 股本或自由现金流缺失时停止自动估算。金融行业不套通用 DCF。历史截止日禁用最新板块和越界价格，显示现金近似、手工输入和缺价状态 | [服务实现](../../src/server/quantValuationService.ts) |
| AI-05、AI-06、R2-02 | 候选区间服务端核对后冻结，保留系列、接收时间、复权和哈希，修订可复用原图。按组合批量评价到期人工预测，保留失败、未命中和待补价，重复评价不重复记账 | [图表冻结](../../../.acceptance/product-repair-20261215/chart-frozen.png) · [账簿测试](../../src/server/forecastLedger.test.ts) |

沪深主板风险警示股票常规涨跌幅比例以 2026-07-06 为切换日。参见[上交所修订说明](https://www.sse.com.cn/aboutus/mediacenter/hotandd/c/c_20260424_10816474.shtml)、[深交所实施通知](https://www.szse.cn/lawrules/service/member/t20260630_621404.html)及[深市公司披露的比例变化](https://disc.static.szse.cn/download/disc/disk03/finalpage/2026-08-28/20d0a5d8-8f5b-4f8e-8a2e-67e4a4c55950.PDF#page=5)。未核实全部板块、特殊日期和历史风险状态。名称冲突不能代替正式状态事件。

## 复现

从 Ashare-quant 目录执行。保留上级目录的验收脚本和首轮预览库。桌面脚本在 product-recheck-20261215 中更新证据。原审核目录保持不动。

```powershell
npm test
npm run lint
npm run build -- --outDir ../.acceptance/product-recheck-20261215/dist
node --no-warnings --import tsx ../.acceptance/product-audit-20261215/checks.mjs
node --no-warnings --import tsx ../.acceptance/product-recheck-20261215/with-directory.mjs
python -X utf8 ../.acceptance/product-recheck-20261215/desktop_check.py
```

- 桌面用隔离临时库、缓存日线和聚合周线，服务时钟固定为上海时间 2026-12-15 14:25。检查三种窗口与八个工作区。两次 HTTP 400 是对非法卖出和历史负现金的预期拒绝，额外错误会导致脚本失败。
- 桌面测试读取首轮预览库内的早期日历和行情资料。交易日历在 14:16 已收到，正式库夜间同步后的时间晚于测试时点，不能代入。单笔试算使用临时服务中明确标出的合成报价。此报价不会写入预览。
- [当前修复版预览](http://127.0.0.1:3016/?space=ledger)使用本机独立数据目录和缓存，空账起步，无在线凭据。若进程已结束，可在项目目录运行 `node --no-warnings --import tsx ../.acceptance/product-recheck-20261215/preview.mjs 3016`。预览库留存测试输入，禁止录入真实账户敏感信息。3015 为首轮预览。3014 已由其他工作重启，读取到冲销字段，未在正式工作站执行本轮账簿写入或发布验收。
- 新增表包括 ledger_reversals 与 external_statements，禁止直接更新或删除已写流水及冲销记录。部署前应备份并检查旧流水是否合法，冲销按更正重放生效，不具备券商自动对账或按历史录入时间还原全部更正的能力。

## 尚未通过的生产要求

- 有外部差异会拒绝，无外部快照仅提供组合试算并标明未核对。当前来源是手工核对，未验证券商凭证。报价按同日和接收时间筛选，支持历史收盘试算，未建设逐笔级交易执行。
- 回测仍使用日线和可分割的研究份额。对封板、无成交量和缺价采取保守约束，尚未验证逐笔排队、真实整手成交、完整退市样本、当时的成分与复权版本。披露日重建不同于当时已收到的原始版本。结果不构成样本外收益证明。
- 人工预测批量评价由用户触发。雷达预测和 AI 情景还没有统一校准。未新增付费请求、全天在线观测或独立 QA 签字，AT-P01、AT-R01 仅关闭原反例，保留生产重验要求。
