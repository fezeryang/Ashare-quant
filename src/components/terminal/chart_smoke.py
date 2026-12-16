"""Read-only Edge smoke test. Run with Python + Playwright against an existing R1 service."""
from playwright.sync_api import expect, sync_playwright


def smoke(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(e.name) if 'WebSocket closed without opened' not in str(e) else None)
    page.goto('http://127.0.0.1:3014/?space=terminal&symbol=920799.BJ&tf=day&adj=QFQ')
    page.wait_for_load_state('networkidle', timeout=55000)
    terminal = page.locator('.tc-terminal')
    chart = terminal.locator('.tc-chart')
    status = terminal.locator('.tc-status')
    center = terminal.locator('.tc-center')

    def click(name):
        terminal.get_by_role('button', name=name, exact=True).click(timeout=4000)

    expect(center).to_have_attribute('aria-busy', 'false', timeout=50000)
    print(terminal.locator('.tc-time,.tc-missing,.tc-warning,.tc-status').all_text_contents())
    expect(chart).to_be_visible()
    expect(status).to_contain_text('Tushare')
    expect(terminal.locator('.tc-time')).to_contain_text('收盘 · 非实时')
    expect(terminal.locator('.tc-ai')).to_be_enabled()
    click('AI 研判')
    expect(page.locator('#v4-research')).to_be_visible()
    page.locator('.v4-ai-toggle').click()
    print('Dated close opens research dock')
    for width in [1440, 1280, 1100, 1024, 1440]:
        page.set_viewport_size({'width':width,'height':780})
        page.wait_for_timeout(250)
        overflow = terminal.locator('.tc-head,.tc-chart,.tc-center,.tc-horizontal,.tc-list').evaluate_all(
            'els => els.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)')
        print(width, chart.bounding_box(), overflow)
        assert not overflow
    terminal.locator('.tc-indicators').get_by_text('BOLL').click()
    bands = terminal.locator('.tc-bands')
    last = bands.inner_text()
    chart.hover(position={'x':330, 'y':130})
    expect(bands).not_to_have_text(last)
    print('hover',terminal.locator('.tc-ohlc').text_content(),bands.inner_text())
    terminal.locator('.tc-indicators').get_by_text('MA60').click()
    expect(terminal.locator('.tc-indicators').get_by_text('MA60')).to_have_attribute('aria-pressed','true')
    click('20 根')
    expect(status).to_contain_text('20 根')
    assert 'from=' in page.url
    click('恢复')
    expect(status).to_contain_text('已载入')
    before = status.text_content()
    click('放大图表')
    expect(status).not_to_have_text(before)
    click('选取可视区间')
    expect(status).to_contain_text('首尾收盘')
    print('zoom',status.text_content())
    click('选区间')
    chart.click(position={'x':460,'y':160})
    expect(status).to_contain_text('已选')
    chart.click(position={'x':180,'y':165})
    expect(status).to_contain_text('首尾收盘')
    print('reverse selection',status.text_content())
    click('恢复')
    click('收起行情详情')
    page.set_viewport_size({'width':1536,'height':900})
    page.wait_for_timeout(350)
    expect(terminal.locator('.tc-right')).to_have_count(0)
    click('展开行情详情')
    click('更早历史')
    expect(center).to_have_attribute('aria-busy','false',timeout=49000)
    print('history',status.text_content(),terminal.locator('.tc-warning').all_text_contents())
    expect(status).to_contain_text('480 根')
    # Inject HTTP failures only in this browser. No fabricated price records.
    sync = '**/api/terminal/sync?*'
    page.route(sync, lambda route: route.fulfill(status=503,json={}))
    click('刷新行情')
    expect(terminal.locator('.tc-warning')).to_contain_text('STALE')
    expect(chart).to_be_visible()
    expect(terminal.locator('.tc-ai')).to_be_disabled()
    page.unroute(sync)
    held = []
    page.route(sync, lambda route: held.append(route))
    click('周线')
    expect(chart).to_have_count(0)
    expect(terminal.locator('.tc-missing')).to_contain_text('周线')
    click('月线')
    expect(terminal.locator('.tc-missing')).to_contain_text('月线')
    page.wait_for_timeout(200)
    assert len(held)==2
    held[-1].fulfill(status=403,json={})
    held[0].abort()
    expect(terminal.locator('.tc-missing')).to_contain_text('未授权')
    page.unroute(sync)
    page.route(sync,lambda route:route.fulfill(status=503,json={}))
    click('日线')
    expect(terminal.locator('.tc-warning')).to_contain_text('STALE')
    expect(chart).to_be_visible()
    terminal.locator('.tc-row button.tc-columns').filter(has_text='600519.SH').first.click()
    expect(terminal.locator('.tc-missing')).to_contain_text('600519.SH')
    expect(terminal.locator('.tc-missing')).to_contain_text('UNAVAILABLE')
    expect(chart).to_have_count(0)
    print('HTTP failure, delayed switch, permission and symbol checks passed')
    assert not errors, errors


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',headless=True)
        try:
            smoke(browser.new_page(viewport={'width':1440,'height':900}))
        finally:
            browser.close()
