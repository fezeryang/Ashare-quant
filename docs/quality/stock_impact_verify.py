"""Read-only Chrome checks against the running workstation. No model request."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
sys.stdout.reconfigure(encoding='utf8')
out=Path(__file__).resolve().parents[3]/'.acceptance'/'live'
out.mkdir(exist_ok=True,parents=True)
url='http://127.0.0.1:3014/?symbol=000001.SZ&space='
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    p=browser.new_page(viewport={'width':1440,'height':940})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(17000)
    def click(text):p.get_by_role('button',name=text,exact=True).click()
    def shot(name):p.screenshot(path=out/(name+'.png'))
    def checkWidth():
        assert p.locator('.si').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    try:
        # A persistent EventSource may prevent Playwright networkidle.
        p.goto(url+'intel&view=impact',wait_until='domcontentloaded')
        p.locator('.si-events button').first.wait_for()
        p.locator('.si-posts a').first.wait_for()
        checkWidth()
        print('captured',p.locator('.si header').inner_text(),p.locator('.si-key').inner_text(),flush=True)
        shot('stock-impact')
        p.locator('.si-legend button').last.click()
        assert all('偏消极' in x for x in p.locator('.si-posts a').all_inner_texts())
        p.locator('.si nav button').filter(has_text='政策与数据').click()
        p.locator('.si-events button').first.click()
        title=p.locator('.si article h2').inner_text()
        click('核对行情与财报')
        p.locator('.ir-bar').filter(has_text='平安银行').wait_for()
        assert title==p.locator('#ir-E h2').inner_text()
        print('verified evidence',title,flush=True)
        shot('policy-detail')
        p.locator('.ir-filters button').filter(has_text='最新').click()
        p.get_by_label('筛选来源').select_option('gov')
        p.locator('.ir-list button').first.wait_for()
        assert '中国政府网' in p.locator('#ir-E').inner_text()
        p.get_by_label('筛选来源').select_option('sina')
        p.locator('.ir-filters button').filter(has_text='最新').click()
        p.locator('.ir-list button').first.wait_for()
        shot('feed')
        click('个股影响')
        p.locator('.si-events button').first.wait_for()
        p.set_viewport_size({'width':1280,'height':720})
        checkWidth()
        shot('laptop')
        p.set_viewport_size({'width':1440,'height':940})
        p.goto(url+'terminal',wait_until='domcontentloaded')
        click('个股影响')
        p.locator('.si-posts a').first.wait_for()
        p.locator('.tc-row button.tc-columns').filter(has_text='600519.SH').first.click()
        p.locator('.si header').filter(has_text='贵州茅台').wait_for()
        p.locator('.si-posts a').first.wait_for()
        assert all('news,600519,' in a.get_attribute('href') for a in p.locator('.si-posts a').all())
        assert '平安银行' not in p.locator('.si').inner_text()
        p.locator('.si-events button').filter(has_text='权益分派').first.click()
        checkWidth()
        shot('switch')
        print('verified switch',p.locator('.si-observed').inner_text(),flush=True)
        click('打开行情 ↗')
        assert p.locator('.si').count()==0
        p.goto(url+'intel&view=stock-forecast',wait_until='domcontentloaded')
        p.locator('summary').filter(has_text='当前公开线索').first.click()
        shot('brief')
        assert not errors,errors
        print('PASS',flush=True)
    except Exception:
        shot('failed')
        print(errors,p.locator('body').inner_text()[:800])
        raise
    finally:
        browser.close()
