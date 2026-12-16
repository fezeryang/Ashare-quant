"""Read-only navigation of the running Windows workstation in real Chrome."""
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:3014'
OUT = Path(__file__).resolve().parents[3] / '.acceptance' / 'runtime'
OUT.mkdir(parents=True, exist_ok=True)
SPACES = [
    ('market', '市场指挥台', '市场宽度'),
    ('terminal', '行情终端', '首尾收盘'),
    ('intel', '前瞻情报', '情报发现'),
    ('strategy', '机会策略', '大盘与全板块领涨'),
    ('quant', '量化建模', '量化研究与估值建模'),
    ('ledger', '组合管理', '持仓与资金流水'),
    ('review', '预测复盘', '核对于'),
    ('settings', '系统设置', '实盘委托已锁定'),
]


def check_api(request):
    response = request.get(BASE + '/api/system/status', timeout=6000)
    assert response.ok, response.status
    status = response.json()
    assert status['projectName'] == 'Investment OS'
    assert status['operationMode'] == 'RESEARCH_AND_RISK_CONTROL'
    assert status['tradingAuthorization']['status'] == 'DISABLED'
    print(status['serverTimeIso'], status['operationMode'], 'trading disabled', flush=True)
    return status['serverTimeIso']


with sync_playwright() as driver:
    api = driver.request.new_context()
    before = check_api(api)
    browser = driver.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(30000)
    errors, requests = [], set()

    def response_received(response):
        path = urlsplit(response.url).path
        if response.status >= 400:
            errors.append((path, response.status))
        if path.startswith('/api/') and response.ok:
            requests.add(path)

    page.on('response', response_received)
    page.on('pageerror', lambda e: errors.append(('pageerror', e.name)))
    page.on('console', lambda msg: errors.append(('console', msg.type)) if msg.type == 'error' else None)
    try:
        page.goto(BASE + '/?space=market&symbol=000001.SZ', wait_until='networkidle')
        main = page.locator('.v4-main')
        nav = page.locator('nav.v4-rail')
        for space, label, marker in SPACES:
            button = nav.get_by_role('button', name=label, exact=True)
            button.click()
            expect(button).to_have_attribute('aria-current', 'page')
            assert parse_qs(urlsplit(page.url).query).get('space', ['market']) == [space]
            expect(main).to_contain_text(marker, timeout=160000 if space == 'terminal' else 30000)
            if space == 'market':
                print('market session', main.locator('.mb-date time').inner_text(), flush=True)
            if space == 'terminal':
                main.locator('.tc-center[aria-busy=false] .tr-summary').wait_for()
                expect(main).to_contain_text('000001.SZ')
                main.locator('.tr-summary').click()
                main.locator('.tr-relative').wait_for()
            if space == 'settings':
                with page.expect_response('**/api/system/status') as result:
                    main.get_by_role('button', name='刷新状态', exact=True).click()
                assert result.value.ok
            page.wait_for_function('!document.querySelector(".v4-main [aria-busy=true]")')
            expect(main).not_to_contain_text('工作区载入失败')
            assert page.evaluate('document.body.scrollWidth <= innerWidth')
            if space in ('market', 'terminal', 'settings'):
                page.screenshot(path=OUT / (space + '.png'))
            print(datetime.now().isoformat(timespec='seconds'), label, 'OK', flush=True)
        assert {'/api/system/status', '/api/market-structure/snapshot', '/api/terminal/sync'} <= requests, requests
        assert not errors, errors
    finally:
        browser.close()
        print('API routes', len(requests), 'errors', errors, flush=True)
    assert check_api(api) > before
    api.dispose()
    print('PASS eight workspaces and API after browser close', flush=True)
