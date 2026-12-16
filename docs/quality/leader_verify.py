"""Desktop regression using live public observations and existing archived reviews. Never requests paid AI."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
out = Path('../.acceptance')
out.mkdir(exist_ok=True)
with sync_playwright() as player:
    browser = player.chromium.launch(channel='chrome',headless=True)
    page = browser.new_page(viewport={'width':1440,'height':960})
    errors,paid=[],[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r: paid.append(r.url) if r.method=='POST' and 'research' in (r.post_data or '') else None)
    page.goto('http://127.0.0.1:3014/?space=strategy',wait_until='domcontentloaded')
    desk=page.locator('.ld')
    desk.locator('.ld-row.st-row').first.wait_for(timeout=45000)
    def click(name):
        desk.get_by_role('button',name=name,exact=True).click(timeout=5000)
    def shot(name):
        page.screenshot(path=out/('leaders-'+name+'.png'))
        print(name,flush=True)
        for sel in ('.st','.ld','.ld-scroll','.ld-content','.ld-lists','.ld-brief'):
            assert all(page.locator(sel).evaluate_all('els=>els.map(el=>el.scrollWidth<=el.clientWidth+2)')),sel
    shot('desktop')
    rows=desk.locator('.ld-row.st-row')
    assert '#1' in rows.first.inner_text()
    leads=desk.locator('.ld-leads button')
    assert leads.count()==3
    for pos in (1,2,0):
        if leads.nth(pos).is_disabled(): continue
        label=leads.nth(pos).locator('b').inner_text()
        leads.nth(pos).click()
        assert label in rows.first.inner_text() and label in desk.locator('.ld-profile').inner_text()
    click('成交额')
    click('收盘连板' if desk.get_by_role('button',name='收盘连板',exact=True).count() else '此前连板')
    click('量倍')
    click('人气')
    rows.nth(2).click()
    assert rows.nth(2).locator('strong').first.inner_text() in desk.locator('.ld-profile').inner_text()
    history=desk.locator('.ld-attention')
    history.locator('summary').click()
    assert '东方财富' in history.inner_text() and '算法权重' in history.inner_text()
    assert rows.nth(2).locator('strong').first.inner_text() in history.locator('.ld-attention-grid').inner_text()
    points=history.locator('.ld-ranks [data-at]')
    timestamps=points.evaluate_all('els=>els.map(el=>Date.parse(el.dataset.at))')
    assert timestamps and timestamps==sorted(set(timestamps))
    assert points.last.locator('b').inner_text()==rows.nth(2).locator(':scope > span:nth-child(2)').inner_text().split()[0]
    history.evaluate('el=>el.scrollIntoView({block:"start"})')
    shot('attention')
    rows.first.click()
    assert points.last.locator('b').inner_text()=='#1'
    history.locator('summary').click()
    rows.nth(2).click()
    assert desk.locator('.ld-volume>div').count()==6
    if desk.locator('.ld-depth summary').count():
        desk.locator('.ld-depth summary').click()
        assert desk.locator('.ld-depth details[open] .ld-line').count()==5
    else:
        assert '五档' in desk.locator('.ld-profile').inner_text()
    desk.get_by_label('龙头行业排序').select_option('成交额')
    group=desk.locator('.ld-gr.st-row').first
    name=group.locator('strong').first.inner_text()
    group.click()
    assert rows.count()>0 and all(name in x for x in rows.all_inner_texts())
    shot('sector')
    click('清除 '+name+' ×')
    desk.get_by_label('筛选龙头候选').fill('zzzz-not-found')
    assert rows.count()==0
    desk.get_by_label('筛选龙头候选').fill('')
    if desk.locator('.ld-brief').count():
        assert '报告生成' in desk.locator('.ld-brief').inner_text()
        click('仅已研判')
        assert 6<=rows.count()<=12
        click('仅已研判')
        if desk.locator('.ld-close').count():
            before=desk.locator('.ld-final.st-row').first
            name=before.locator('strong').inner_text()
            desk.locator('.ld-close').evaluate('el=>el.closest("section").scrollIntoView()')
            shot('close')
            before.click()
            assert name in desk.locator('.ld-profile').inner_text()
            history.locator('summary').click()
            archived=points.evaluate_all('els=>els.map(el=>Date.parse(el.dataset.at))')
            assert archived and archived[-1]<timestamps[-1] and archived==sorted(set(archived))
            history.locator('summary').click()
            if desk.locator('.ld-depth summary').count():
                desk.locator('.ld-depth summary').click()
                assert desk.locator('.ld-depth details[open] .ld-line').count()==5
            click('返回最新盘面')
        click('回看原始盘面')
        assert desk.get_by_label('龙头盘面版本').input_value()
        assert desk.locator('.ld-brief .ld-focus button').inner_text() in desk.locator('.ld-profile').inner_text()
        assert desk.locator('.ld-notes>details').count()>=9
        for i,section in enumerate((desk.locator('.ld-selection .ld-materials'),desk.locator('.ld-materials').last)):
            category=section.locator('button:enabled').first
            if category.count():
                category.click()
                assert section.locator('.ld-evidence .st-source p').first.inner_text()
                assert '已引用' in section.inner_text() or '未引用' in section.inner_text()
                if i==0:
                    section.evaluate('el=>el.parentElement.scrollIntoView()')
                    shot('sources')
                category.click()
        assert desk.locator('.ld-compare.st-row').count()>=6
        desk.locator('.ld-reasons').evaluate('el=>el.scrollIntoView()')
        shot('comparison')
        desk.locator('.ld-notes>details summary').first.click()
        proof=desk.locator('.ld-notes .ld-proof').first
        proof.locator('summary').click()
        proof.locator('button').first.click()
        assert proof.locator('.st-source p').inner_text()
        desk.locator('.ld-reasons').evaluate('el=>el.scrollIntoView()')
        shot('research')
        click('返回最新盘面')
    page.set_viewport_size({'width':1280,'height':800})
    page.get_by_role('button',name='切换为浅色主题').click()
    page.locator('.st').evaluate('el=>el.scrollIntoView()')
    shot('laptop')
    assert not errors,errors
    assert not paid,paid
    browser.close()
