from playwright.sync_api import sync_playwright
from pathlib import Path
import json, sys

sys.stdout.reconfigure(encoding="utf-8")
out = Path(__file__).resolve().parents[3] / ".acceptance" / "trace"
out.mkdir(exist_ok=True, parents=True)
with sync_playwright() as q:
    b = q.chromium.launch(channel="chrome", headless=True)
    p = b.new_page(viewport={"width": 1440, "height": 900})
    p.set_default_timeout(9000)
    errors = []
    requests = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "console", lambda m: errors.append(m.text[:140]) if m.type == "error" else None
    )
    p.on(
        "request",
        lambda req: (
            requests.append(req.url) if "/api/terminal/sync?" in req.url else None
        ),
    )

    def snap(name):
        p.wait_for_timeout(330)
        p.screenshot(path=out / (name + ".png"))
        assert p.evaluate("document.body.scrollWidth<=innerWidth")
        print(name, p.locator(".tr-summary").all_inner_texts(), flush=True)

    def btn(n):
        return p.get_by_role("button", name=n, exact=True).first

    try:
        p.goto(
            "http://127.0.0.1:3014/?space=terminal&symbol=000001.SZ",
            wait_until="domcontentloaded",
        )
        btn("数据来源与处理过程").click()
        snap("process")
        p.wait_for_load_state("networkidle", timeout=160000)
        p.locator(".tc-center[aria-busy=false]").wait_for(timeout=160000)
        print(p.locator(".tc-center").inner_text()[-640:], flush=True)
        snap("sources")
        btn("数据来源与处理过程").click()
        snap("overview")
        btn("60 根").click()
        p.locator(".tr-summary").click()
        p.locator(".tr-relative").wait_for()
        snap("analysis")
        btn("异动复核").click()
        snap("rule-jump")
        btn("行业对照").click()
        snap("industry-jump")
        btn("量价").click()
        print(p.locator(".tr-body").inner_text(), flush=True)
        assert "60 根" in p.locator(".tr-summary").inner_text()
        btn("图上定位回撤").click()
        p.locator(".tr-review").wait_for()
        print("review", p.locator(".tr-review").inner_text())
        btn("后续表现").click()
        snap("drawdown")
        assert "from=" in p.url
        btn("60 根").click()
        before = len(requests)
        btn("带入研究").click()
        btn("保存候选").click()
        btn("已保存候选").wait_for()
        snap("research")
        assert len(requests) == before
        assert (
            "沿用图表数据" in p.locator(".rd").inner_text()
            and "全市场" in p.locator(".rd").inner_text()
        )
        btn("核对并准备预测").click()
        p.locator(".fl-reference").wait_for()
        assert "保存时行业截面" in p.locator(".fl-reference").inner_text()
        assert "20 日扫描" in p.locator(".fl-reference").inner_text()
        snap("ledger")
        btn("关闭账簿").click()
        btn("收起 AI 工作区").click()
        p.locator(".tr-summary").click()
        for w, h in [(1920, 1080), (1280, 720)]:
            p.set_viewport_size({"width": w, "height": h})
            snap("view" + str(w))
            assert p.locator(".tr-summary").evaluate("e=>e.scrollWidth<=e.clientWidth")
        p.set_viewport_size({"width": 1440, "height": 900})
        p.get_by_label("分时与分钟周期").select_option("5")
        p.get_by_role("button", name="回看最近收盘").click()
        p.get_by_label("分钟量价图").wait_for(timeout=35000)
        p.locator(".tr-summary").click()
        snap("minute")
        assert "5 分" in p.locator(".tr-summary").inner_text()
        btn("个股诊断").click()
        p.get_by_text("独立前复权日线诊断", exact=False).first.wait_for()
        snap("diagnosis")
        print("diagnosis", p.locator(".tc-legacy").inner_text()[:360])
        print("errors", errors, "sync count", len(requests))
        assert not errors
    except:
        print(errors, p.locator("main").inner_text()[-580:])
        p.screenshot(path=out / "failed.png")
        raise
    finally:
        b.close()
