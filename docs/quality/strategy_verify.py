"""Read-only live UI checks. Uses an existing two-pass report and never calls a paid model."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
out = Path('../.acceptance')
out.mkdir(exist_ok=True)
with sync_playwright() as player:
    browser = player.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width':1440,'height':900})
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto('http://127.0.0.1:3014/?space=strategy',wait_until='networkidle')
    root = page.locator('.st')
    def click(name):
        root.get_by_role('button', name=name, exact=True).click(timeout=5000)
    def capture(name):
        print(name,flush=True)
        assert root.evaluate('(el)=>el.scrollWidth<=el.clientWidth+1')
        assert page.locator('.v4-legacy').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1')
        page.screenshot(path=out/('strategy-'+name+'.png'))
    root.locator('.st-matrix.st-row').first.wait_for()
    capture('overview')
    assert not re.search('无抵抗崩溃|赚钱效应扩散|建议仓位|客观胜率',root.inner_text())
    click('比较龙头梯队')
    root.locator('.st-ladder.st-row').nth(1).click()
    industry=root.locator('.st-ladder.st-row').nth(1).locator('strong').inner_text()
    assert industry in root.locator('.st-stack').inner_text()
    capture('ladder')
    click('查看行业图谱 →')
    assert industry in root.locator('.st-stack').inner_text()
    click('研究该行业 →')
    assert page.get_by_label('聚焦行业').input_value()==industry
    click('主线与龙头')
    fold=root.locator('.st-h').first
    fold.click()
    assert fold.get_attribute('aria-expanded')=='false'
    page.reload(wait_until='networkidle')
    assert fold.get_attribute('aria-expanded')=='false'
    fold.click()
    click('全市场领涨领跌榜')
    capture('movers')
    before=root.locator('.st-line').count()
    click('排除名称带 ST')
    assert root.locator('.st-line').count()<=before
    click('排除名称带 ST')
    root.locator('.st-line').last.locator('button').first.click()
    assert root.locator('.st-stock[aria-pressed=true]').count()==1
    page.get_by_label('搜索榜单').fill('ZZZ-nomatch')
    assert root.locator('.st-line').count()==0
    page.get_by_label('搜索榜单').fill('')
    click('查看同批研究' if root.get_by_role('button',name='查看同批研究',exact=True).count() else 'AI 深度诊断')
    assert root.locator('.st-finding').count() in (5,6)
    capture('diagnosis')
    root.locator('.st-finding').first.locator('button').first.click()
    assert root.locator('.st-source pre').is_visible()
    with page.expect_download() as dl:
        click('导出报告与证据')
    assert dl.value.suggested_filename.endswith('.json')
    page.get_by_role('button',name='切换为浅色主题').click()
    click('全市场领涨领跌榜')
    capture('light')
    page.set_viewport_size({'width':1280,'height':720})
    for name,label in [('laptop','主线与龙头'),('detail','板块与个股'),('laptop-bars','全市场领涨领跌榜'),('laptop-ai','AI 深度诊断')]:
        click(label)
        capture(name)
    assert not errors,errors
    browser.close()
