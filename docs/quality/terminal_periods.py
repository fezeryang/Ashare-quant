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
        p.wait_for_timeout(300)
        p.screenshot(path=out / (n + ".png"))
        print(
            n,
            p.locator(".tc-ohlc").all_inner_texts(),
            p.locator(".tr-summary").all_inner_texts(),
            flush=True,
        )

    try:
        p.goto(
            "http://127.0.0.1:3014/?space=terminal&symbol=000001.SZ",
            wait_until="networkidle",
            timeout=160000,
        )
        p.locator(".tr-summary").wait_for(timeout=160000)
        btn("对比").click()
        p.get_by_label("对比代码").fill("600036")
        btn("添加").click()
        p.locator(".tr-compare").wait_for(timeout=160000)
        btn("20 根").click()
        snap("compare")
        print(p.locator(".tr-compare").inner_text())
        assert (
            p.locator(".tr-compare tbody tr").count() == 2
            and "20 根" in p.locator(".tr-compare").inner_text()
        )
        assert p.locator(".tc-ohlc").inner_text().split()[1] in p.url
        btn("600036.SH").click()
        btn("关闭工具").click()
        for mode in ["intraday", "1", "5", "15", "30", "60"]:
            p.get_by_label("分时与分钟周期").select_option(mode)
            if mode == "intraday":
                p.get_by_role("button", name="回看最近收盘").click()
            p.locator(".tr-minute").wait_for(timeout=160000)
            print(mode, p.locator(".tr-minute").inner_text(), flush=True)
            assert "date=" + p.get_by_label("分钟回看日期").input_value() in p.url
            assert p.locator(".tr-summary").count()
            assert btn("AI 研判").is_disabled()
        for frame in ["周线", "月线", "日线"]:
            btn(frame).click()
            p.locator(".tr-summary").wait_for(timeout=160000)
            assert "date=" not in p.url
            snap(frame)
            assert frame in p.locator(".tr-summary").inner_text()
        p.get_by_label("复权方式").select_option("NONE")
        p.wait_for_url("**adj=NONE*")
        p.locator(".tr-summary").wait_for(timeout=160000)
        snap("unadjusted")
        print("errors", errors)
        assert not errors
    except:
        snap("period-error")
        print(errors, p.locator(".tc-center").inner_text()[-380:])
        raise
    finally:
        b.close()
