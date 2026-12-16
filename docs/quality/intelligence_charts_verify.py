"""Read-only Chrome regression on previously saved live reports. Never starts an AI task."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import sys
sys.stdout.reconfigure(encoding='utf8')
out=Path(__file__).resolve().parents[3]/'.acceptance'/'deep-live'
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':960})
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.set_default_timeout(15000)
    pick=page.locator
    def shot(name):
        page.screenshot(path=out/(name+'.png'))
    def check(name,selector):
        shot(name)
        for width,height in ((1280,720),(1920,1080),(1440,960)):
            page.set_viewport_size({'width':width,'height':height})
            els=pick(selector)
            for el in els.all():
                assert el.evaluate('el=>el.scrollWidth<=el.clientWidth+2'),(name,width,el.get_attribute('class'),el.evaluate('el=>[el.scrollWidth,el.clientWidth]'))
            if width!=1440:
                els.first.scroll_into_view_if_needed()
                shot(name+'-'+str(width))
        print(name,'OK',flush=True)
    def visit(view,symbol):
        page.goto('http://127.0.0.1:3014/?space=intel&symbol='+symbol+'&view='+view,wait_until='domcontentloaded')
    try:
        visit('impact','000001.SZ')
        day=pick('.si-columns button').last
        day.click()
        expect(day).to_have_attribute('aria-pressed','true')
        assert pick('.si-events button').count()==int(day.get_attribute('aria-label').split()[2])
        check('days','.si,.si-layout')
        day.click()
        for view,symbol in [('stock-forecast','300750.SZ'),('harness','000001.SZ')]:
            visit(view,symbol)
            if view=='stock-forecast':
                pick('.ix-scenarios button[data-case=BEAR]').click()
                expect(pick('.ix-explain')).to_contain_text('规则')
                expect(pick('.ix-review button')).to_have_count(3)
                pick('.ix-toggle').click()
                expect(pick('.ix-scenarios button[data-case=BEAR] span')).to_contain_text('%')
                pick('.ix-scenarios').evaluate("el=>el.scrollIntoView({block:'center'})")
                check('scenario','.ix-hub,.ix')
                pick('.ix-source').first.click()
                expect(pick('.ix-evidence article')).to_contain_text('N2')
                pick('.ix-form summary').first.click()
                expect(pick('.ix-form form')).to_be_visible()
                pick('.ix-form summary').first.click()
            else:
                expect(pick('.ix-disclosure')).to_be_visible()
            pick('.ix-decisions button[data-use=背景]').click()
            choice=pick('.ix-options button').last
            choice.click()
            expect(choice).to_have_attribute('aria-pressed','true')
            expect(pick('.ix-evidence article')).to_contain_text(choice.inner_text().split()[0])
            pick('.ix-evidence').evaluate("el=>el.scrollIntoView({block:'center'})")
            check('evidence-'+view,'.ix-hub,.ix')
            pick('.ix-argument button').nth(4).click()
            expect(pick('.ix-argument button').nth(4)).to_have_attribute('aria-pressed','true')
            pick('.ix-argument').evaluate("el=>el.scrollIntoView({block:'center'})")
            shot('argument-'+view)
            assert not errors,errors
    finally:
        shot('last')
        print(errors)
        browser.close()

