"""Read-only regression on local market reviews. Never submit paid requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright
out = Path('../.acceptance')
out.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome', headless=True)
    page=browser.new_page(viewport={'width':1440,'height':960})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('unexpected paid request') if r.method=='POST' and '/pullbacks' in r.url else None)
    page.goto('http://127.0.0.1:3014/?space=strategy&view=market-movers',wait_until='domcontentloaded')
    page.set_default_timeout(15000)
    panel=page.locator('.pb-desk')
    rows=panel.locator('button.pb-row')
    rows.first.wait_for()
    def capture(name):
        panel.evaluate('el=>el.scrollIntoView()')
        page.screenshot(path=out/('pullbacks-'+name+'.png'))
        for sel in ('.pb-desk','.pb-grid','.pb-table','.pb-detail','.pb-row'):
            assert all(page.locator(sel).evaluate_all('xs=>xs.map(x=>x.scrollWidth<=x.clientWidth+2)')),sel
        print(name,rows.count(),flush=True)
    panel.locator('.pb-method summary').first.click()
    assert '不使用东财人气' in panel.inner_text()
    panel.locator('.pb-method summary').first.click()
    assert 1<=rows.count()<=12
    panel.locator('.pb-relative summary').click()
    relative=panel.locator('.pb-relative button')
    assert relative.count()==rows.count()
    relative.last.click()
    assert relative.last.locator('b').inner_text() in panel.locator('.pb-detail').inner_text()
    capture('relative')
    panel.locator('.pb-relative summary').click()
    panel.get_by_label('回撤样本排序').select_option('成交额')
    rows.first.click()
    assert rows.first.locator('strong').inner_text() in panel.locator('.pb-detail').inner_text()
    panel.locator('.pb-tools button').first.wait_for()
    capture('desktop')
    if panel.locator('.pb-verdict').count():
        for row in rows.all():
            row.click()
            assert row.locator('strong').inner_text() in panel.locator('.pb-detail').inner_text()
            if '待核' in row.inner_text():
                assert row.locator('span').last.inner_text() in panel.locator('.pb-note .st-warn').first.inner_text()
                assert '模型原文' in panel.locator('.pb-note').inner_text()
                if '量能口径待核' in row.inner_text():
                    capture('comparison')
            assert panel.locator('.pb-note button').count()>=2
            panel.locator('.pb-note button').first.click()
            assert panel.locator('.pb-note .st-source p').inner_text()
        capture('source')
    page.get_by_role('button',name='切换为浅色主题').click()
    page.set_viewport_size({'width':1280,'height':800})
    rows.first.click()
    capture('laptop')
    assert not errors,errors
    browser.close()
