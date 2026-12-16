# RUNBOOK.md — Investment OS 运行与应急操作手册

## 后台行情与登录启动

PowerShell 7 在项目目录执行 `./workstation.ps1 autostart-status` 核对本用户登录快捷方式，`enable-autostart` 启用，`disable-autostart` 关闭。后者不停止正在运行的工作站。手动 stop 后可 start，保留自动启动时下次登录会重新启动。电脑需保持唤醒和联网。

打开顶栏行情状态或访问 [后台状态](http://127.0.0.1:3014/api/market/feed/status)。交易中检查批次 seq、交易所时间、覆盖、medianLag 与 p95Lag，按明确错误区分日历、授权、上游、指数和停牌。休市 CLOSED 正常，核对 closeDay 和 maintenance。断流时不把旧价当实时，不清库，不靠刷新页面触发采集。只读监测库及验收入口见[后台行情](../agents/MARKET_FEED.md)。

分源排查时分别查看 `sources.rt_k` 和 `sources.rt_idx_k`。先看 valid、expected 和 error，再看源时间与延迟。requestMs 为成功响应的 HTTP 耗时，elapsedMs 还包含本机排队等开销。两路同时失败时两条错误都要保留。无有效报价时分源延迟为空，顶层 latest 可能仍是上次有效个股时间。实时状态会按当前秒重新剔除过期报价，监测库中的数值固定在批次完成时。

在仓库内执行 `python -X utf8 docs/quality/feed_session.py YYYY-MM-DD --out 新证据目录`。按上海时间分别汇总上午和下午，保留逐批记录与连续零有效报价区间。用 `--through 序号` 固定截止批次，用 `--restart-after 重启前末批序号` 切断人为重启两侧的恢复统计，可重复提供。脚本只读监测库，不请求上游。旧批次未记录的分源字段保持缺失。先导出再做长期比较，监测表只保留最近 20,000 批。

登录项状态中的 present 指目标文件存在，preferred 指使用当前首选的 PowerShell。脚本优先使用系统 PowerShell 7，识别本项目旧版启动项时会核对脚本参数、目录、说明和安装路径。已有登录项的状态检查不会改写快捷方式。启动项检查和工作站重启都不能证明真实注销后能够登录自启。

## 1. Windows V4 日常运行

在 `Ashare-quant` 目录用 PowerShell 7 执行 `./workstation.ps1 start`，访问 `http://127.0.0.1:3014/`。仅监听本机。脚本接管同目录已登记的 Node 实例，重复执行不会另起后台。`npm run dev` 是前台开发入口，使用同一默认端口。

- `./workstation.ps1 status` 核对服务与守护进程身份、`/api/system/status` 的工作模式、交易锁和 SQLite 概览。`READY` 且 `watch` 为数字表示本地服务可用且正在守护。`watch=off` 时执行 `start`。凭据配置状态不代表外部 API 已获授权或行情已更新。
- 健康时约每 15 秒检查一次，不调用外部行情或模型。Node 已退出且端口空闲才会启动。连续启动失败时重试延迟从 3 秒逐步增加到 120 秒。`DEGRADED` 表示进程存在但状态检查未通过，先看 `data/workstation-watch.log`、`data/workstation-watch-errors.log` 和 `data/workstation-errors.log`。不会因 HTTP 超时强杀进程。端口冲突时先查占用程序。
- `./workstation.ps1 stop` 先结束守护，再停止归属本项目的服务。写入或同步期间请等待操作完成。`restart` 用于后端代码或本地配置变更。脚本可读取本机原有加密配置，不写入全局环境变量。
- 无系统启动项。电脑休眠时暂停运行，唤醒后检查状态。注销或重启后运行 `start`。`npm test`、`npm run lint`、`npm run build` 检查代码，隔离恢复测试和 Chrome 流程见 [验收记录](../quality/ACCEPTANCE.md)。

## 2. 上游数据断流处置

Tushare 无记录、无权限或服务超时时分别核对接口与日期。保留 `UNAVAILABLE` 或 `STALE` 提示。历史分钟需显式选择日期，避免把历史收盘当成当日实时价格。记录异常时段和错误类型，日志脱敏后再分享。

## 3. 紧急停止（Kill Switch）与权限撤销原则（M5/M6 预置规范）

- 当前本机工作站交易权限为物理级禁用（无券商适配器与私钥）。
- 未来接入实盘网关后，任何对账差异超过容忍阈值、数据源陈旧或未知订单状态超过超时窗口，系统必须自动降级为 `HALT_NEW_RISK`（禁止新增风险敞口），并在确认在途订单真实回报前禁止自动重发。
