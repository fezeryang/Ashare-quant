"""Exercise the local reader with a saved six-topic report. No paid inference."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, re, sys
sys.stdout.reconfigure(encoding="utf-8")
out=Path(__file__).resolve().parents[3]/".acceptance"/"research-workstation-1215"/"reader"
out.mkdir(parents=True,exist_ok=True)
base=os.getenv('WORKSTATION_URL','http://127.0.0.1:3014')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(8500)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda e: errors.append(e.text[:150]) if e.type=='error' else None)
    el=page.locator
    def shot(name):
        page.screenshot(path=out/(name+'.png'))
        for selector in ['.v4-main','.v4-legacy','.sr-report','.sr-copy','.sr-aside','.sr-chart-readout','.sr-library','.sr-menu','.sr-settings','.sr-columns button','.sr-bars button','.sr-hits button']:
            issues=el(selector).evaluate_all("xs=>xs.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.clientWidth,x.scrollWidth])")
            assert not issues,(selector,issues[:3])
    def click(label):
        page.get_by_role('button',name=label,exact=True).click()
    try:
        page.goto(base+'/?space=strategy&view=ai-diagnosis',wait_until='networkidle')
        archive=page.get_by_label('研究档案',exact=True)
        archive.select_option(value=archive.locator('option').filter(has_text='六项 · 全市场').first.get_attribute('value'))
        expect(el('.sr-columns button')).to_have_count(5)
        shot('overview')
        assert el('.sr-column i').evaluate_all("xs=>xs.some(x=>x.offsetWidth>3&&x.offsetHeight>5)")
        assert el('.sr-bars i').first.evaluate('x=>x.offsetWidth>3&&x.offsetHeight>3')
        el('.sr-columns button').first.click()
        expect(el('.sr-columns button').first).to_have_attribute('aria-pressed','true')
        page.keyboard.press('ArrowRight')
        expect(el('.sr-columns button').nth(1)).to_have_attribute('aria-pressed','true')
        click('名次')
        expect(el('.sr-columns button').first).to_contain_text('#')
        choice=el('.sr-bars button').nth(1)
        name=choice.locator('span').first.inner_text()
        choice.click()
        expect(el('.sr-graph h4')).to_contain_text(name)
        click('行业')
        click('5 日')
        expect(el('.sr-list-caption')).to_contain_text('5 日')
        el('.sr-settings input').check()
        if not el('.sr-bars button').count():
            click('查看全部行业')
        el('.sr-bars button').first.click()
        click('个股')
        click('领跌')
        el('.sr-bars button').nth(2).click()
        assert '-' in el('.sr-chart-readout p').inner_text()
        btn=el('.st-finding:visible .sr-ref').first
        source=btn.inner_text()
        btn.click()
        expect(el('.sr-aside .st-source b')).to_contain_text(source)
        shot('source')
        click('关闭材料')
        for chapter in el('.sr-topics button').all():
            chapter.click()
            assert el('.st-finding:visible').count()==1
            expect(el('.sr-copy h2')).to_have_text(chapter.evaluate("x=>x.firstChild.textContent"))
        click('放大正文')
        assert el('.st-finding:visible').evaluate("x=>getComputedStyle(x).fontSize")=='17px'
        page.reload(wait_until='networkidle')
        expect(el('.reading-size output')).to_have_text('17')
        click('恢复默认字号')
        click('展开图表对照')
        shot('data')
        el('.sr-menu button').filter(has_text='证据库').click()
        page.get_by_label('检索来源').fill('no-match-test')
        expect(el('.sr-library')).to_contain_text('没有匹配')
        click('清空筛选')
        page.get_by_label('只看已引用').check()
        el('.sr-hits button').nth(2).click()
        expect(el('.sr-library .st-source b')).to_contain_text(el('.sr-hits button b').nth(2).inner_text())
        shot('library')
        el('.sr-library-body .st-tools button').last.click()
        expect(el('.sr-aside .st-source')).to_be_visible()
        click('两轮复核')
        expect(el('.sr-log')).to_contain_text('SHA-256')
        with page.expect_download() as dl:
            click('导出报告与证据')
        assert dl.value.suggested_filename.endswith('.json')
        click('研究结论')
        for width,height in ((1280,720),(1920,1080),(1100,720),(1440,900)):
            page.set_viewport_size({'width':width,'height':height})
            page.locator('.v4-main').evaluate("x=>x.scrollTop=0")
            shot('desktop-'+str(width))
        click('切换为浅色主题')
        for i in range(5):click('放大正文')
        shot('large-light')
        archive.select_option(value=archive.locator('option').filter(has_text='五项').first.get_attribute('value'))
        expect(el('.sr-topics button')).to_have_count(5)
        expect(el('.sr-aside .st-source')).to_have_count(0)
        assert not errors,errors
        print('PASS desktop reader, keyboard, report isolation, citations, charts, display, export')
    finally:
        page.screenshot(path=out/'last.png')
        browser.close()
