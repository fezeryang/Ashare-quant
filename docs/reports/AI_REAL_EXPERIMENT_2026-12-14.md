# AI 真实实验记录与后续任务基线

日期：2026-12-14（Asia/Shanghai）  
用途：把本次真实 DeepSeek 实验结果转化为下一轮可执行队列；不替代历史阶段报告，也不把一次成功调用扩展为生产能力。

## 1. 已核实事实

- 本机工作站状态：`./workstation.ps1 status` 返回 `READY`，服务监听 `http://127.0.0.1:3014/`，`DeepSeek configured=True`，交易状态仍为 `DISABLED`。
- 真实模型实验：`../.acceptance/ai/disclosure.json` 记录了一次已完成的 `deepseek-flash` 研究任务，`runId=run-5be19aa4`，总 token `8,586`（prompt `6,275`、completion `2,311`）。
- 真实输出具备 7 条已核验原文引用、事实/计算/假设/推断/未知/失效条件分层；实验没有提供账户或持仓，因此模型明确没有推测持仓信息。
- 当前公告 `1225620612` 的本地原文实际为 3 页、81 个溯源切片，状态为 `INGESTED`，原文哈希和页码切片已落库。
- 最新完整回归日志 `../.acceptance/ai/test-2.log` 为 `136/136` 通过；这证明当前确定性测试集通过，不等于真实 AI 研究链已经完成生产验收。

## 2. 本次实验真正证明的范围

1. DeepSeek 服务端配置、模型路由和真实推理请求已打通。
2. 研究任务、token 用量、引用、认知分层和结果可持久化的基础路径已打通。
3. 公告 PDF 可以下载、解析、按页/段落建立溯源，并被模型引用核验。
4. 提示词注入、只读工具和交易禁用边界已有基础保护，仍需独立复核数据隔离。

## 3. 已发现的关键缺口

### 3.1 公告全文覆盖不足，可能导致错误结论

`ingestCninfoAnnouncementPdf` 已将公告 `1225620612` 解析为 81 个切片；但 `advanceResearchRun` 在指定公告研究路径中以 `limit: 40` 读取切片，恢复任务时仍使用同一上限。当前路径因此不能保证把完整公告送入研究上下文。该实验产出的 7 条引用全部来自第 1 页，不能据此证明第 2、3 页已经参与结论形成。这个问题必须在任何“公告驱动预测”升级前修复并回归。

### 3.2 持仓隔离仍需独立验证

现有代码中 `getSymbolHoldingsShares` 会遍历所有组合账簿汇总同一标的持仓，`attachHoldingsMatch` 会返回组合 ID 列表和总持仓；中短线问答默认 `includeLocalPositions=true`。这适合全局总览，但不满足“按研究任务/组合授权隔离”的生产要求。下一步必须把组合范围作为显式上下文，默认拒绝跨组合聚合，并用两个独立测试账簿验证 AI 输入、API 返回和日志均不串账。

### 3.3 证据、图表和预测版本尚未形成不可变链

当前已经有 PIT 日期、公告 `availableTime`、PDF 哈希和引用校验，但还需要把图表选区、行情快照、公告版本、事件 ID、催化剂状态、预测输入哈希和预测版本绑定为一个可回放清单。否则“引用存在”不等于“模型当时确实只看到了当时可用的全部证据”。

## 4. 下一轮执行闸门

- P0 闸门未通过前，不把 AI 输出升级为可依赖的生产预测，也不扩展群体推演或自动研究。
- 公告全文覆盖、持仓隔离、时点防泄漏是先行闸门；图表证据绑定和事件/催化剂/预测版本联动随后完成。
- P1 量化实验必须同时保留简单基线、时间滚动样本外、交易成本和失败实验；不能把 LLM 的主观概率直接当作校准概率。
- P2 只在 P0/P1 的证据链和评价体系稳定后建设，模拟结果必须与真实事实库分离。

## 5. 证据路径

- 真实 AI 结果：`../.acceptance/ai/disclosure.json`
- 真实回归：`../.acceptance/ai/test-2.log`
- 服务端入口：`server.ts`、`src/server/aiHarnessService.ts`
- 公告解析：`src/server/intelligenceService.ts`、`src/core/intelligence.ts`
- 持仓/问答上下文：`src/server/intelligenceQaService.ts`、`src/server/storage.ts`
- 任务顺序：`docs/TASKS.md`、`docs/PLAN.md`
## 6. 本轮文档更新后的工程验证

- `npm test`：`136/136` 通过。
- `npm run build`：通过。
- `npm run lint`：未通过；现有 `src/components/IntelligenceRadar.tsx` 在 `Source` 联合类型包含 `eastmoney` 时仍使用缺少该键的来源标签映射，触发 3 个 `TS7053`。这不是本轮文档改动引入的错误，但应在多来源主动情报（AI-08）进入实现前修复。
- `git diff --check`：通过；本轮新增/修改内容仅为任务、状态、验收、风险及实验记录文档。