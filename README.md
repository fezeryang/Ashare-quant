# Investment OS — A 股 AI 原生个人投资管理平台

### 电脑端后台行情

本机工作站自行采集并校验市场数据。可在任一工作区顶栏查看覆盖、延迟和收盘日期。登录启动、停用与异常检查见[运行手册](docs/operations/RUNBOOK.md)，各模块的价格口径见[行情核验](docs/agents/MARKET_FEED.md)。

Windows V4 工作站将市场指挥台、行情终端、前瞻情报、机会策略、量化建模、组合管理、预测复盘和系统设置放在同一个本机服务中。使用 `RESEARCH_AND_RISK_CONTROL` 模式，实盘委托关闭。

## 本地启动与验证

在本目录用 PowerShell 7 运行。已安装依赖的工作区无需重装。新环境先安装 Node.js 和项目依赖，当前 Windows 验收使用 Node 22.23.2。

```powershell
.\workstation.ps1 start
.\workstation.ps1 status
```

打开 [市场指挥台](http://127.0.0.1:3014/) 或 [平安银行行情终端](http://127.0.0.1:3014/?space=terminal&symbol=000001.SZ)。`READY` 表示本机服务通过检查。行情日期和可用性以页面显示为准。Tushare 及 DeepSeek 使用服务端配置，切勿将密钥加入代码或截图。

关掉浏览器后服务继续运行。当前登录会话内，守护进程会在 Node 退出后重新启动服务。注销或重启 Windows 后重新执行 `start`。有意关闭用 `./workstation.ps1 stop`，后端改动后用 `./workstation.ps1 restart`。故障处理见 [运行手册](docs/operations/RUNBOOK.md)。

```powershell
npm test
npm run lint
npm run build
```

## 关键文档导航

- 仓库开发规范：`AGENTS.md`
- 跨会话恢复入口：`docs/HANDOFF.md`
- 当前状态快照：`docs/STATUS.md`
- 里程碑与任务队列：`docs/PLAN.md`、`docs/TASKS.md`
- 架构与领域模型：`docs/architecture/ARCHITECTURE.md`、`docs/architecture/DOMAIN_MODEL.md`
- 数据源与开源调研：`docs/research/DATA_SOURCE_REGISTRY.md`、`docs/research/OPEN_SOURCE_REGISTRY.md`
