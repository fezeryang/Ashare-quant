"""Local workstation. Runs only cached backtests and reads existing industry evidence."""
import os,sys,json,re
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
sys.stdout.reconfigure(encoding='utf-8')
out=Path(__file__).resolve().parents[3]/'.acceptance'/'research-workstation-1215'/'lab'
out.mkdir(exist_ok=True,parents=True)
base=os.getenv('WORKSTATION_URL','http://127.0.0.1:3014')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    p=browser.new_page(viewport={'width':1440,'height':940})
    el=p.locator
    p.set_default_timeout(15000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    def click(label):p.get_by_role('button',name=label,exact=True).click()
    def save(name):
        p.screenshot(path=out/(name+'.png'))
        issues=el('.lab,.lab-plot,.lab-rank,.lab-grid,.lab-row,.v4-main,.st,.ts-industry').evaluate_all(
            "xs=>xs.filter(x=>x.clientWidth && x.scrollWidth>x.clientWidth+3).map(x=>[x.className,x.clientWidth,x.scrollWidth])")
        assert not issues,issues
    try:
        p.goto(base+'/?space=strategy&view=backtest',wait_until='domcontentloaded')
        el('.lab select').first.select_option('60')
        click('运行五组回测')
        expect(el('.lab-rank button')).to_have_count(5,timeout=60000)
        expect(el('.lab-plot svg')).to_be_visible()
        assert el('.lab-rank button').evaluate_all("rows=>rows.every(x=>getComputedStyle(x).display==='grid'&&Array.from(x.children).every((c,j)=>Math.abs(c.getBoundingClientRect().right-x.parentElement.firstChild.children[j].getBoundingClientRect().right)<2))")
        save('curves')
        old=el('.lab-detail strong').first.inner_text()
        el('.lab-plot').hover(position={'x':130,'y':120})
        assert el('.lab-legend time').inner_text()!=old
        el('.lab-plot').click(position={'x':130,'y':120})
        new=el('.lab-detail strong').first.inner_text()
        assert new==el('.lab-legend time').inner_text() and new!=old
        el('.lab-plot').press('ArrowRight')
        assert new!=el('.lab-detail strong').first.inner_text()
        click('回撤')
        assert '回撤' in el('.lab-legend').inner_text()
        click('放大区间')
        click('完整区间')
        click('亏损样本')
        expect(el('.lab-table tbody tr').first).to_be_visible()
        el('.lab-table tbody tr').first.locator('td').nth(4).locator('button').click()
        expect(el('.lab-detail button[aria-pressed=true]')).to_have_text('收盘信号')
        expect(el('.lab-table tbody tr').first).to_be_visible()
        save('signal')
        el('.lab-rank button').nth(1).click()
        click('后 30% 留出')
        click('收盘信号')
        click('上一交易日')
        with p.expect_download() as pending:click('导出 JSON')
        exported=json.loads(pending.value.path().read_text(encoding='utf-8'))
        assert len(exported['ranges'])==3 and len(exported['ranges'][0]['curves'])==5
        assert exported['ranges'][2]['curves'][1]['points'][-2]['date']==el('.lab-detail strong').first.inner_text()
        for width in [1100,1280,1920]:
            p.set_viewport_size({'width':width,'height':900})
            p.wait_for_timeout(220)
            save(str(width))
        p.set_viewport_size({'width':1440,'height':900})
        click('题材与催化')
        expect(el('.ts-industry')).to_be_visible()
        el('.ts-industry').scroll_into_view_if_needed()
        save('industry')
        assert not errors,errors
        print('PASS',old,new,exported['fingerprint'],el('.ts-industry').inner_text()[:110])
    except:
        p.screenshot(path=out/'failure.png')
        print('browser',errors,el('body').inner_text()[:520])
        raise
    finally:browser.close()
