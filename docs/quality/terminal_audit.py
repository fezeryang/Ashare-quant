from playwright.sync_api import sync_playwright
from pathlib import Path
import sys

sys.stdout.reconfigure(encoding="utf8")
out = Path(__file__).resolve().parents[3] / ".acceptance" / "trace"
out.mkdir(exist_ok=True, parents=True)
with sync_playwright() as q:
    b = q.chromium.launch(channel="chrome", headless=True)
    p = b.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)

    def btn(n):
        return p.get_by_role("button", name=n, exact=True).first

    def snap(n):
        p.wait_for_timeout(350)
        p.screenshot(path=out / (n + ".png"))

    try:
        p.goto(
            "http://127.0.0.1:3014/?space=terminal&symbol=000001.SZ",
            wait_until="networkidle",
            timeout=160000,
        )
        btn("快照回放").click()
        p.locator("#replay-scrubber").wait_for()
        snap("replay")
        print(p.locator(".tc-legacy").inner_text()[:310], flush=True)
        if p.locator("#replay-scrubber").get_attribute("max") == "0":
            assert btn("开始回放").is_disabled()
        else:
            btn("下一帧快照").click()
            assert p.locator("#replay-scrubber").input_value() == "1"
        btn("行情").click()
        p.get_by_label("分时与分钟周期").select_option("5")
        p.get_by_role("button", name="回看最近收盘").click()
        p.get_by_label("分钟量价图").wait_for(timeout=40000)
        btn("异动扫描").click()
        with p.expect_response(lambda r: "/api/m7/anomalies" in r.url) as response:
            btn("本地缓存扫描").click()
        data = response.value.json()
        print(
            len(data["symbols"]),
            len(data["anomalies"]),
            len(data["excluded"]),
            flush=True,
        )
        assert len(data["symbols"]) == len(data["anomalies"]) + len(data["excluded"])
        assert data["symbols"][0] == "000001.SZ"
        assert all(r["tradeDate"] == data["tradeDate"] for r in data["anomalies"])
        p.get_by_text("查看触发顺序与评分公式").click()
        snap("scan")
        print(p.locator(".tr-scan").inner_text()[:510], flush=True)
        assert p.locator(".tr-scan-table tbody tr").count() == len(data["anomalies"])
        assert p.locator(".tr-excluded button").count() == len(data["excluded"])
        if "--sync" in sys.argv:
            with p.expect_response(
                lambda r: "/api/m7/anomalies" in r.url, timeout=360000
            ) as refreshed:
                btn("同步后重算").click()
            data = refreshed.value.json()
            p.locator(".tr-stages").wait_for()
            snap("scan-sync")
            print(
                "synced",
                data["syncSummary"],
                len(data["anomalies"]),
                len(data["excluded"]),
                flush=True,
            )
            assert data["syncSummary"]["requestedSync"]
            assert data["syncSummary"]["syncedBars"] > 0
            assert all(r["tradeDate"] == data["tradeDate"] for r in data["anomalies"])
        p.locator(".tr-scan-table button").first.click()
        p.locator(".tr-summary").wait_for(timeout=160000)
        assert data["anomalies"][0]["symbol"] in p.url
        assert "tf=day" in p.url and "adj=QFQ" in p.url and "view=m-" not in p.url
        assert (
            "from=" + data["windowStart"] in p.url
            and "to=" + data["tradeDate"] in p.url
        )
        assert "21 根" in p.locator(".tr-summary").inner_text()
        p.locator(".tr-summary").click()
        rules = p.locator(".tr-rules")
        rules.scroll_into_view_if_needed()
        assert f'{data["anomalies"][0]["anomalyScore"]:.1f}' in rules.inner_text()
        snap("scan-detail")
        btn("扩展至此前全部").click()
        p.get_by_label("复核异动标签").select_option("NORMAL")
        outcomes = p.locator(".tr-outcomes button")
        outcomes.first.wait_for()
        rules.scroll_into_view_if_needed()
        print(rules.inner_text(), flush=True)
        snap("rule-history")
        picked = outcomes.first.get_attribute("aria-label").split()[1]
        outcomes.first.click()
        p.locator(".tr-review").wait_for()
        assert (
            "to=" + picked in p.url and "21 根" in p.locator(".tr-summary").inner_text()
        )
        p.locator(".tr-review").scroll_into_view_if_needed()
        snap("rule-selected")
        print("errors", errors)
        assert not errors
    except:
        snap("scan-error")
        raise
    finally:
        b.close()
