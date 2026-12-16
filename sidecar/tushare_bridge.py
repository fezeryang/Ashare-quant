#!/usr/bin/env python3
"""
Investment OS — Tushare 中转代理 Python SDK 桥接器
================================================================================

支持通过 Tushare 官方 Python SDK（tushare）调用中转代理：
  pro = ts.pro_api(token)
  pro._DataApi__http_url = "https://tus.sxdata.top/tu_share/"
  df = ts.pro_bar(api=pro, ts_code="000001.SZ", limit=3)

安全与稳定性规范：
1. 严禁在代码中硬编码 Token；所有凭证仅通过环境变量 TUSHARE_TOKEN 读取，并在错误/日志中自动脱敏。
2. 通过 SQLite 与 Node 后端共享滑动窗口流控（默认 80 次/分钟，上限 100 次/分钟）。
3. 内置 3–5 次失败重试与 30 秒间隔退避补偿（默认 4 次重试、间隔 30 秒），保障长链路连续取数不中断。
4. 仅允许 HTTPS 代理地址，不执行任何资金下单或外部不可信脚本。

用法示例：
  export TUSHARE_TOKEN="<your_token>"
  export TUSHARE_API_URL="https://tus.sxdata.top/tu_share/"
  python3 sidecar/tushare_bridge.py --check
  python3 sidecar/tushare_bridge.py --trade-cal --start 20260101 --end 20261109
  python3 sidecar/tushare_bridge.py --pro-bar 000001.SZ --limit 3
  python3 sidecar/tushare_bridge.py --stock-basic --limit 10
"""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path
import json
import os
import sys
import time
from datetime import datetime, timezone
from typing import Any, Callable, TypeVar
from urllib.parse import urlparse

DEFAULT_TUSHARE_PROXY_URL = "https://tus.sxdata.top/tu_share/"
DEFAULT_MAX_RPM = 80
DEFAULT_MAX_RETRIES = 4
DEFAULT_RETRY_DELAY_SEC = 30.0

T = TypeVar("T")


def assert_safe_tushare_url(raw_url: str) -> str:
    trimmed = raw_url.strip()
    if not trimmed:
        return DEFAULT_TUSHARE_PROXY_URL
    parsed = urlparse(trimmed)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError("Tushare 代理地址仅允许 HTTPS")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Tushare 代理地址禁止携带内嵌认证信息")
    if trimmed.rstrip("/") + "/" != DEFAULT_TUSHARE_PROXY_URL:
        raise ValueError("仅允许指定的 Tushare HTTPS 中转地址")
    return DEFAULT_TUSHARE_PROXY_URL


def redact_token(text: str, token: str) -> str:
    if not token:
        return text
    return text.replace(token, "[REDACTED_TOKEN]")


class SlidingWindowRateLimiter:
    """Shares per-attempt timestamps with src/server/tushareBudget.ts."""

    def __init__(self, max_requests_per_minute: int = DEFAULT_MAX_RPM) -> None:
        self.max_rpm = max(1, min(100, int(max_requests_per_minute)))
        self.path = Path(__file__).resolve().parents[1] / "data" / "tushare-budget.sqlite"
        self.path.parent.mkdir(exist_ok=True)

    def acquire(self) -> float:
        waited_total = 0.0
        while True:
            db = sqlite3.connect(self.path, timeout=1)
            try:
                with db:
                    db.execute("CREATE TABLE IF NOT EXISTS requests(at_ms INTEGER NOT NULL)")
                    db.execute("BEGIN IMMEDIATE")
                    now = time.time_ns() // 1_000_000
                    db.execute("DELETE FROM requests WHERE at_ms <= ?", (now - 60_000,))
                    count, first = db.execute("SELECT count(*), min(at_ms) FROM requests").fetchone()
                    minute = ((now + 8 * 3600000) // 60000) % 1440
                    active = 569 <= minute < 692 or 779 <= minute < 905
                    ceiling = self.max_rpm - min(12, self.max_rpm // 3) if active else self.max_rpm
                    if count < ceiling:
                        db.execute("INSERT INTO requests VALUES (?)", (now,))
                        return waited_total
                    wait_sec = (first + 60_005 - now) / 1000
            finally:
                db.close()
            time.sleep(wait_sec)
            waited_total += wait_sec


class TusharePythonProxyClient:
    """Python SDK wrapper using pro._DataApi__http_url + ts.pro_bar with rate limit & 30s retry."""

    def __init__(
        self,
        token: str | None = None,
        api_url: str | None = None,
        max_rpm: int | None = None,
        max_retries: int | None = None,
        retry_delay_sec: float | None = None,
    ) -> None:
        self.token = (token if token is not None else os.environ.get("TUSHARE_TOKEN", "")).strip()
        raw_url = api_url if api_url is not None else os.environ.get("TUSHARE_API_URL", DEFAULT_TUSHARE_PROXY_URL)
        self.api_url = assert_safe_tushare_url(raw_url)

        env_rpm = int(os.environ.get("TUSHARE_MAX_RPM", str(DEFAULT_MAX_RPM)))
        env_retries = int(os.environ.get("TUSHARE_MAX_RETRIES", str(DEFAULT_MAX_RETRIES)))
        env_delay_ms = float(os.environ.get("TUSHARE_RETRY_DELAY_MS", str(int(DEFAULT_RETRY_DELAY_SEC * 1000))))

        self.max_rpm = max(1, min(100, max_rpm if max_rpm is not None else env_rpm))
        self.max_retries = max(3, min(5, max_retries if max_retries is not None else env_retries))
        self.retry_delay_sec = max(
            30.0, retry_delay_sec if retry_delay_sec is not None else env_delay_ms / 1000.0
        )
        self.limiter = SlidingWindowRateLimiter(self.max_rpm)
        self._pro = None
        self._ts = None

    def _ensure_pro(self) -> tuple[Any, Any]:
        if not self.token:
            raise RuntimeError("未检测到 TUSHARE_TOKEN 环境变量，拒绝发起请求。")
        try:
            import tushare as ts  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "当前 Python 环境未安装 tushare 包，请在本机执行: pip install tushare pandas"
            ) from exc

        if self._pro is None or self._ts is None:
            pro = ts.pro_api(self.token)
            # 按中转代理服务规范覆写 DataApi 内部请求地址
            pro._DataApi__http_url = self.api_url  # noqa: SLF001
            # One pro_bar invocation may issue daily, daily_basic and adj_factor separately.
            # Gate each SDK query and sanitize exceptions before pro_bar prints them.
            query = pro.query

            def gated_query(*args: Any, **kwargs: Any) -> Any:
                self.limiter.acquire()
                try:
                    return query(*args, **kwargs)
                except Exception as exc:
                    raise RuntimeError(redact_token(str(exc), self.token)) from None

            pro.query = gated_query
            self._pro = pro
            self._ts = ts
        return self._ts, self._pro

    def execute_with_retry(self, fn: Callable[[Any, Any], T]) -> T:
        ts, pro = self._ensure_pro()
        last_error: Exception | None = None
        total_attempts = 1 + self.max_retries

        for attempt in range(1, total_attempts + 1):
            try:
                return fn(ts, pro)
            except Exception as exc:  # noqa: BLE001
                safe_msg = redact_token(str(exc), self.token)
                last_error = RuntimeError(safe_msg)
                if any(term in safe_msg.lower() for term in ("无效", "过期", "没有接口权限", "invalid token")):
                    raise last_error from None
                if attempt <= self.max_retries:
                    print(
                        f"[tushare_bridge] 第 {attempt}/{total_attempts} 次调用失败（{safe_msg}），"
                        f"等待 {self.retry_delay_sec:.0f} 秒后重试...",
                        file=sys.stderr,
                    )
                    if self.retry_delay_sec > 0:
                        time.sleep(self.retry_delay_sec)

        assert last_error is not None
        raise last_error

    def trade_cal(self, exchange: str = "SSE", start_date: str = "20260101", end_date: str = "20261109") -> Any:
        return self.execute_with_retry(
            lambda _ts, pro: pro.trade_cal(exchange=exchange, start_date=start_date, end_date=end_date)
        )

    def stock_basic(self, list_status: str = "L") -> Any:
        return self.execute_with_retry(
            lambda _ts, pro: pro.stock_basic(
                exchange="",
                list_status=list_status,
                fields="ts_code,symbol,name,area,industry,market,list_date",
            )
        )

    def pro_bar(
        self,
        ts_code: str,
        adj: str = "qfq",
        start_date: str | None = None,
        end_date: str | None = None,
        limit: int | None = None,
    ) -> Any:
        def _call(ts: Any, pro: Any) -> Any:
            kwargs: dict[str, Any] = {
                "api": pro,
                "ts_code": ts_code.strip().upper(),
                "adj": adj,
                "retry_count": 1,
            }
            if start_date:
                kwargs["start_date"] = start_date
            if end_date:
                kwargs["end_date"] = end_date
            if limit is not None:
                kwargs["limit"] = limit
            return ts.pro_bar(**kwargs)

        return self.execute_with_retry(_call)


def inspect_tushare_sdk_environment() -> dict[str, Any]:
    modules: dict[str, str] = {}
    for mod in ("tushare", "pandas", "requests"):
        try:
            __import__(mod)
            modules[mod] = "INSTALLED"
        except Exception:
            modules[mod] = "MISSING"

    token = os.environ.get("TUSHARE_TOKEN", "").strip()
    api_url = assert_safe_tushare_url(os.environ.get("TUSHARE_API_URL", DEFAULT_TUSHARE_PROXY_URL))

    return {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "platform": sys.platform,
        "python_version": sys.version.split()[0],
        "modules": modules,
        "token_configured": len(token) > 0,
        "api_url": api_url,
        "rate_limit_rpm": max(1, min(100, int(os.environ.get("TUSHARE_MAX_RPM", str(DEFAULT_MAX_RPM))))),
        "max_retries": max(3, min(5, int(os.environ.get("TUSHARE_MAX_RETRIES", str(DEFAULT_MAX_RETRIES))))),
        "retry_delay_sec": max(30.0, float(os.environ.get("TUSHARE_RETRY_DELAY_MS", "30000")) / 1000.0),
    }


def _df_to_json(df: Any, limit: int | None = None) -> str:
    if df is None:
        return json.dumps([], ensure_ascii=False, indent=2)
    subset = df.head(limit) if (limit is not None and hasattr(df, "head")) else df
    if hasattr(subset, "to_dict"):
        records = subset.to_dict(orient="records")
        return json.dumps(records, ensure_ascii=False, indent=2, default=str)
    return json.dumps(subset, ensure_ascii=False, indent=2, default=str)


def main() -> None:
    parser = argparse.ArgumentParser(description="Investment OS Tushare 中转代理 Python SDK 工具")
    parser.add_argument("--check", action="store_true", help="检查本地 Python SDK 与环境变量配置（脱敏）")
    parser.add_argument("--trade-cal", action="store_true", help="通过 pro.trade_cal 拉取交易所交易日历")
    parser.add_argument("--stock-basic", action="store_true", help="通过 pro.stock_basic 拉取全市场 A 股码表")
    parser.add_argument("--pro-bar", type=str, metavar="TS_CODE", help="通过 ts.pro_bar(api=pro, ...) 获取行情")
    parser.add_argument("--start", type=str, default="20260101", help="开始日期 YYYYMMDD")
    parser.add_argument("--end", type=str, default="20261109", help="结束日期 YYYYMMDD")
    parser.add_argument("--adj", type=str, default="qfq", help="复权口径: qfq | hfq | None")
    parser.add_argument("--limit", type=int, default=20, help="输出最大条数")
    args = parser.parse_args()

    if args.check or not (args.trade_cal or args.stock_basic or args.pro_bar):
        print(json.dumps(inspect_tushare_sdk_environment(), ensure_ascii=False, indent=2))
        return

    client = TusharePythonProxyClient()

    if args.trade_cal:
        df = client.trade_cal(exchange="SSE", start_date=args.start, end_date=args.end)
        print(_df_to_json(df, args.limit))
        return

    if args.stock_basic:
        df = client.stock_basic(list_status="L")
        print(_df_to_json(df, args.limit))
        return

    if args.pro_bar:
        adj_val = "" if args.adj.lower() == "none" else args.adj
        df = client.pro_bar(ts_code=args.pro_bar, adj=adj_val, limit=args.limit)
        print(_df_to_json(df, args.limit))


if __name__ == "__main__":
    main()
