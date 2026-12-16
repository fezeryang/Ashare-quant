from playwright.sync_api import sync_playwright
from pathlib import Path
import sys, json

sys.stdout.reconfigure(encoding="utf8")
out = Path(__file__).resolve().parents[3] / ".acceptance" / "trace"
out.mkdir(exist_ok=True, parents=True)
with sync_playwright() as q:
    b = q.chromium.launch(channel="chrome", headless=True)
    p = b.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(9000)

    def btn(n):
        return p.get_by_role("button", name=n, exact=True).first

    def snap(n):
        p.wait_for_timeout(300)
        p.screenshot(path=out / (n + ".png"))
        print(
            n,
            p.locator(".tc-ohlc").all_inner_texts(),
            p.locator(".tc-warning").all_inner_texts(),
            flush=True,
        )

    def wait():
        p.locator(".tc-center[aria-busy=false]").wait_for(timeout=160000)

    try:
        p.goto(
            "http://127.0.0.1:3014/?space=terminal&symbol=000001.SZ",
            wait_until="networkidle",
            timeout=160000,
        )
        wait()
        p.locator(".tc-news").get_by_role("button", name="图上对照").first.click()
        p.locator(".tr-summary").click()
        snap("disclosure")
        assert "选区末日" in p.locator(".tc-ohlc").inner_text()
        assert "to=" + p.locator(".tc-ohlc b").first.inner_text().split()[-1] in p.url
        btn("恢复").click()
        pattern = "**/api/terminal/sync?*"
        p.route(pattern, lambda route: route.abort("internetdisconnected"))
        btn("刷新行情").click()
        p.get_by_text("刷新失败", exact=False).first.wait_for()
        snap("offline")
        assert (
            btn("AI 研判").is_disabled()
            and not p.locator(".tr-summary").count()
            and p.locator(".tc-chart").count()
        )
        p.unroute(pattern)
        p.route(pattern, lambda r: r.fulfill(status=403, json={"error": "未授权"}))
        btn("刷新行情").click()
        p.locator(".tc-missing").wait_for()
        snap("denied")
        assert btn("AI 研判").is_disabled() and not p.locator(".tc-chart").count()
        assert "未授权" in p.locator(".tc-missing").inner_text()
        p.unroute(pattern)
        btn("重试").click()
        p.locator(".tr-summary").wait_for(timeout=160000)
        assert btn("AI 研判").is_enabled()
        snap("recovered")
        print("page errors", errors)
        assert not errors
    except:
        snap("fault-error")
        print(p.locator(".tc-center").inner_text()[-400:])
        raise
    finally:
        b.close()
