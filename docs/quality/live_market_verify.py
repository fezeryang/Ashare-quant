"""Desktop check during continuous trading. Uses only real workstation responses."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import sys,re
sys.stdout.reconfigure(encoding='utf8')
out=Path(__file__).resolve().parents[3]/'.acceptance'/'live-market'
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',headless=True)
    p=b.new_page(viewport={'width':1600,'height':978})
    p.set_default_timeout(65000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    def goto(query):p.goto('http://127.0.0.1:3014/?space='+query,wait_until='domcontentloaded')
    def capture(name):p.screenshot(path=out/(name+'.png'))
    try:
        goto('terminal&symbol=000001.SZ')
        header=p.locator('.tc-time')
        expect(header).to_contain_text('盘中报价',timeout=45000)
        a=header.locator('small').inner_text()
        assert re.fullmatch(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d',a),a
        print('start',a,flush=True)
        p.wait_for_function("""a=>document.querySelector('.tc-time')?.innerText.includes('盘中报价')&&document.querySelector('.tc-time small')?.innerText>a""",arg=a,timeout=95000)
        print('advance',header.inner_text(),flush=True)
        expect(p.locator('.tc-details')).to_contain_text('rt_k',timeout=30000)
        expect(p.locator('[data-testid="terminal-ohlc"]')).to_contain_text('盘中',timeout=20000)
        capture('terminal')
        # Force a browser-side network failure and verify the last quote remains explicitly stale.
        target='**/api/terminal/live?symbols=000001.SZ'
        p.route(target,lambda route:route.abort())
        expect(header).to_contain_text('STALE',timeout=35000)
        assert header.locator('small').inner_text()>=a
        p.unroute(target)
        expect(header).to_contain_text('盘中报价',timeout=55000)
        print('recovered',header.inner_text(),flush=True)
        p.get_by_label('分时与分钟周期').select_option('intraday')
        p.locator('.tr-minute').wait_for()
        print('minutes',p.locator('.tr-minute').inner_text(),flush=True)
        capture('minute')
        p.locator('.tc-row button.tc-columns').filter(has_text='600519.SH').first.click()
        expect(p.locator('.tc-head')).to_contain_text('贵州茅台',timeout=30000)
        expect(header).to_contain_text('盘中报价',timeout=30000)
        print('switch',header.inner_text(),flush=True)
        goto('market')
        expect(p.locator('.mb-date')).to_contain_text('盘中行情',timeout=105000)
        print('board',p.locator('.mb-bar').inner_text(),flush=True)
        capture('board')
        assert p.locator('.mb-index time').count()>0
        assert p.locator('.mb-row[aria-pressed]').count()>0
        goto('settings&view=probe')
        expect(p.get_by_text('盘中报价',exact=False).first).to_be_visible(timeout=45000)
        print('probe',p.get_by_text('行情时间',exact=False).first.inner_text(),flush=True)
        assert not errors,errors
    finally:
        print('page errors',errors,flush=True)
        b.close()
