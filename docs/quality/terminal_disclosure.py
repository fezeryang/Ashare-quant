from pathlib import Path
from playwright.sync_api import sync_playwright
import sys

sys.stdout.reconfigure(encoding="utf8")
out = Path(__file__).resolve().parents[3] / ".acceptance" / "trace"
out.mkdir(exist_ok=True, parents=True)
base = "http://127.0.0.1:3014/?space="
with sync_playwright() as q:
    b = q.chromium.launch(channel="chrome", headless=True)
    p = b.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(30000)

    def snap(name):
        p.screenshot(path=out / (name + ".png"))

    try:
        p.goto(
            base + "terminal&symbol=000001.SZ", wait_until="networkidle", timeout=160000
        )
        row = p.locator(".tc-news").filter(has_text="核对原文").nth(1)
        aid = row.get_attribute("data-id")
        row.get_by_role("button", name="核对原文").click()
        detail = p.locator(".dg-detail")
        detail.wait_for()
        assert detail.get_attribute("data-id") == aid and "disclosure=" + aid in p.url
        print("linked", aid, detail.inner_text()[:160], flush=True)
        snap("announcement-linked")
        with p.expect_response(lambda r: "/api/discovery/run" in r.url) as post:
            p.get_by_role("button", name="提取 PDF 与事件").click()
        task = post.value.json()
        assert task["query"] == aid and task["provider"] == "pdf"
        p.locator(".dg-trace").wait_for()
        snap("announcement-process")
        p.locator(".dg-trace header span").filter(has_text="已完成").wait_for(
            timeout=50000
        )
        assert detail.get_attribute("data-id") == aid
        if "关联交易公告" in detail.locator("h2").inner_text():
            assert "规则分类 · 关联交易" in detail.inner_text()
        detail.locator("summary").click()
        print(
            "evidence",
            detail.inner_text()[:420],
            p.locator(".dg-trace").inner_text(),
            flush=True,
        )
        snap("announcement-pdf")
        p.get_by_role("button", name="带入预测账簿").click()
        p.get_by_label("公告证据").wait_for()
        assert p.get_by_label("公告证据").input_value() == aid
        p.wait_for_load_state("networkidle")
        snap("announcement-ledger")
        p.goto(
            base + "terminal&symbol=000001.SZ", wait_until="networkidle", timeout=160000
        )
        proof = p.locator(f'.tc-news[data-id="{aid}"] .tr-citation')
        proof.locator("summary").click()
        assert "#page=" in proof.locator("a").get_attribute("href")
        assert proof.locator("p").inner_text().strip()
        print("terminal proof", proof.inner_text())
        snap("announcement-return")
        p.goto(
            base + "intel&symbol=600036.SH&disclosure=" + aid, wait_until="networkidle"
        )
        assert (
            not detail.count() and "未找到该证券的公告" in p.locator(".dg").inner_text()
        )
        print("ledger selection + cross issuer rejection passed, errors", errors)
        assert not errors
    except:
        snap("announcement-failed")
        print(p.locator("main").inner_text()[-650:])
        raise
    finally:
        b.close()
