"""Local read-only acceptance of theme research. No synchronization or AI calls."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re, json
out = Path('../.acceptance')
out.mkdir(exist_ok=True)
with sync_playwright() as player:
    browser = player.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(10000)
    errors = []
    paid = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('request', lambda req: paid.append(req.url) if req.method=='POST' and 'requestedModel' in (req.post_data or '') else None)
    page.goto('http://127.0.0.1:3014/?space=strategy&view=themes',wait_until='domcontentloaded')
    root = page.locator('.st')
    def click(name):
        root.get_by_role('button', name=name, exact=True).click()
    def capture(name):
        print(name, flush=True)
        assert root.evaluate('(el)=>el.scrollWidth<=el.clientWidth+1')
        assert page.locator('.v4-legacy').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1')
        page.screenshot(path=out/('themes-'+name+'.png'))
    rows = root.locator('.th-row.st-row')
    rows.first.wait_for(timeout=45000)
    assert rows.count() > 1
    capture('desktop')
    assert not root.locator('.ts-archive').first.get_attribute('open')
    days=root.locator('.ts-days button')
    assert days.count()==5
    days.nth(0).click()
    assert days.nth(0).get_attribute('aria-pressed')=='true'
    assert days.first.locator('span').first.inner_text() in root.locator('.ts-day-note').inner_text()
    if root.locator('.ts-reaction').count():
        root.locator('.ts-reaction').click()
        assert '首个收盘' in root.locator('.ts-route').inner_text()
        steps=root.locator('.ts-path button')
        assert steps.count()==4
        assert steps.nth(1).get_attribute('aria-pressed')=='true'
        root.locator('.ts-study').evaluate('el=>el.scrollIntoView()')
        capture('reaction')
    if root.locator('.ts-events').get_by_role('button',name=re.compile('AI 引用 [1-9]')).count():
        root.locator('.ts-events').get_by_role('button',name=re.compile('AI 引用 [1-9]')).click()
        assert '专题引用' in root.locator('.ts-events').inner_text()
        if '等待下一收盘' in root.locator('.ts-route').inner_text():
            assert not root.locator('.ts-reaction').count()
    root.locator('.ts-events button').nth(3).click()
    root.locator('.ts-study').evaluate('(el)=>el.scrollIntoView()')
    capture('signals')
    click('排名')
    assert '#1' in rows.first.inner_text()
    click('上涨占比')
    root.get_by_label('题材排序').select_option('成交额')
    rows.nth(1).click()
    name = rows.nth(1).locator('strong').inner_text()
    assert root.locator('.ts-heading strong').inner_text()==name
    assert name in root.locator('.ts-ai').inner_text()
    assert name+' · 龙头演化' in root.inner_text()
    assert root.locator('.th-chart').count()==1
    click('成交领先')
    assert root.locator('.th-chart circle').count()>=5
    root.get_by_role('button',name=re.compile('核对.*材料 ↓')).click()
    assert root.locator('.th-fin.st-row').count()<=1
    assert '公司公告与名称' in root.locator('.th-scope').last.inner_text()
    click('全部来源')
    root.locator('.th-scope').last.evaluate('(el)=>el.scrollIntoView()')
    assert root.locator('.th-fin.st-row').count()>1
    root.get_by_label('财报同比排序').select_option('2')
    root.get_by_label('筛选财报').fill('ZZZZZ')
    assert root.locator('.th-fin.st-row').count()==0
    root.get_by_label('筛选财报').fill('')
    for kind in ['公告','新闻','统计','政策']:
        root.locator('.ts-archive').get_by_role('button',name=re.compile('^'+kind+' [0-9]+')).click()
        root.locator('.th-events summary').first.click()
        assert root.locator('.th-events details[open] a').first.get_attribute('href').startswith('http')
    capture('sources')
    assert root.locator('.th-days button').count()==7
    root.locator('.th-days button').last.click()
    root.get_by_role('button',name=re.compile('清除日期')).click()
    root.get_by_label('筛选线索类型').select_option('反证待核')
    assert all('反证待核' in x for x in root.locator('.th-events summary').all_inner_texts())
    root.get_by_label('筛选线索类型').select_option('')
    click('仅收盘后获知')
    assert all('收盘后获知' in x for x in root.locator('.th-events summary').all_inner_texts())
    click('研究'+name)
    assert name in root.get_by_label('研究问题').input_value()
    assert root.get_by_label('研究题材').input_value()
    click('仅快照时点 · 五项复盘')
    assert not root.get_by_label('研究题材').count()
    click('最新材料 · 六项研究')
    if root.locator('.th-report-grid').count() and root.locator('.th-chart').count():
        assert root.locator('.st-finding').count()==6
        assert root.locator('.th-count').count()==7
        category=root.locator('.th-count').nth(3)
        category.click()
        assert '报告已引用' in root.inner_text()
        root.locator('.st-stack .st-scroll button').first.click()
        assert root.locator('.st-source pre').is_visible()
        category.click()
        root.locator('.st-finding').first.evaluate('(el)=>el.scrollIntoView()')
        capture('report')
        for section in root.locator('.st-finding').all():
            for chip in section.locator('button').all():
                chip.click()
                assert section.locator('.st-source pre').first.inner_text().strip()
                chip.click()
        with page.expect_download() as dl:
            click('导出报告与证据')
        record=json.loads(dl.value.path().read_text(encoding='utf8'))
        assert len(record['verificationNotes'])==6
        source_ids={s['id'] for s in record['research']['sources']}
        refs={key for item in record['research']['findings'] for key in item['evidence']}
        assert refs <= source_ids
        print(record['analysisId'],len(refs),'references validated',flush=True)
    page.get_by_role('button',name='切换为浅色主题').click()
    click('题材与催化')
    rows.first.wait_for()
    page.set_viewport_size({'width':1280,'height':720})
    root.evaluate('(el)=>el.scrollIntoView()')
    capture('laptop')
    for selector in ('.th-table','.th-fins','.th-stats'):
        assert root.locator(selector).evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'),selector
    root.locator('.th-chart').evaluate('(el)=>el.scrollIntoView()')
    capture('laptop-detail')
    assert not errors,errors
    assert not paid,paid
    browser.close()
