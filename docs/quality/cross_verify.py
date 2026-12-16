"""Read-only desktop acceptance of archived cross-sector scans."""
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path('../.acceptance')
out.mkdir(exist_ok=True)
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    page=b.new_page(viewport={'width':1440,'height':960})
    page.set_default_timeout(15000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('unexpected research') if r.method=='POST' and 'research' in (r.post_data or '') else None)
    page.goto('http://127.0.0.1:3014/?space=strategy&view=overview',wait_until='domcontentloaded')
    desk=page.locator('.cx')
    desk.locator('.cx-stock.st-row').first.wait_for()
    def click(text):
        desk.get_by_role('button',name=text,exact=True).click()
    def capture(name):
        desk.evaluate('el=>el.scrollIntoView()')
        page.screenshot(path=out/('cross-'+name+'.png'))
        print(name,flush=True)
        for sel in ('.cx','.cx-stocktable','.cx-topic','.cx-track','.cx-report','.cx-kpis'):
            assert all(desk.page.locator(sel).evaluate_all('els=>els.map(el=>el.scrollWidth<=el.clientWidth+2)')),sel
    capture('attention')
    rows=desk.locator('button.cx-stock')
    print('stocks',rows.count(),flush=True)
    desk.get_by_label('多平台排序').select_option('同花顺')
    assert rows.first.locator(':scope > *').nth(2).inner_text()=='#1'
    desk.get_by_label('按股票或行业筛选').fill(rows.first.locator('strong').inner_text())
    assert rows.count()==1
    click('场外申赎')
    assert desk.locator('.cx-fundrow a').count()==4
    assert desk.locator('.cx-fundrow i i').count()==16
    capture('funds')
    click('跨行业主线')
    topics=desk.locator('button.cx-topic')
    for row in topics.all():
        row.click()
        assert row.locator('strong').inner_text() in desk.locator('.cx-shelf').last.inner_text()
        assert desk.locator('.cx-track button').count()==10
    topics.first.click()
    capture('themes')
    desk.locator('.cx-more summary').first.click()
    assert rows.count()>=3
    desk.locator('.cx-more summary').first.click()
    click('深度研究')
    if desk.locator('.cx-report').count():
        capture('research')
        for x in desk.locator('.cx-report button').all():
            x.click()
            assert x.inner_text().split(' · ')[0] in desk.locator('.cx-report summary').last.inner_text()
        desk.locator('.cx-report summary').last.click()
        assert desk.locator('.cx-sources div').count()>3
        listed=desk.locator('.cx-sources div').count()
        desk.get_by_label('同时显示未引用的材料').check()
        assert desk.locator('.cx-sources div').count()>listed
    page.set_viewport_size({'width':1280,'height':800})
    page.get_by_role('button',name='切换为浅色主题').click()
    click('多平台人气')
    capture('light')
    page.goto('http://127.0.0.1:3014/?space=strategy&view=themes',wait_until='domcontentloaded')
    topics.first.wait_for()
    capture('compact')
    assert not errors,errors
    b.close()
