"""Cross-page desktop verification without portfolio writes, AI calls or manual labels."""
import os,re,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
sys.stdout.reconfigure(encoding='utf-8')
out=Path(__file__).resolve().parents[3]/'.acceptance'/'research-workstation-1215'/'flows'
out.mkdir(exist_ok=True,parents=True)
base=os.getenv('WORKSTATION_URL','http://127.0.0.1:3014')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':940})
    el=page.locator
    page.set_default_timeout(15000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def click(label):page.get_by_role('button',name=label,exact=True).click()
    def go(path):page.goto(base+'/?'+path,wait_until='domcontentloaded')
    def save(name):
        page.screenshot(path=out/(name+'.png'))
        issues=el('.v4-main,.fw,.fw-body,.fr-view,.fr-row,.es-layout,.es-list,.tc-details,.tc-coverage').evaluate_all("xs=>xs.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+4).map(x=>[x.className,x.clientWidth,x.scrollWidth])")
        assert not issues,issues[:3]
    try:
        if 'market' in sys.argv or len(sys.argv)==1:
            go('space=market')
            page.get_by_label('催化时间窗').select_option('0')
            el('.fw summary').first.click()
            expect(el('.fw blockquote').first).to_be_visible()
            save('catalyst')
            click('持仓风险')
            expect(el('.fw')).to_contain_text('核对账簿')
            save('risk')
            click('未来催化')
            el('.fw summary').first.click()
            click('核查公告')
            page.wait_for_url(re.compile('disclosure='))
            print('catalyst link',page.url)
        if 'review' in sys.argv or len(sys.argv)==1:
            go('space=review&view=legacy')
            el('button.fr-row').nth(1).click()
            fid=el('.fr-view article small').last.inner_text()
            assert re.fullmatch('stkf-[a-f0-9]{8}',fid),fid
            save('review')
            with page.expect_download() as dl:click('导出复核')
            assert fid in dl.value.path().read_text(encoding='utf-8')
            click('查看个股情景')
            page.wait_for_url(re.compile('forecast='+fid))
            expect(page.get_by_label('推演档案编号')).to_have_text(fid,timeout=15000)
            archive=page.get_by_label('切换历史个股前瞻记录')
            if archive.count():
                expect(archive).to_have_value(fid)
            go('space=intel&view=stock-forecast&symbol=300750.SZ')
            expect(archive).to_be_visible()
            next_id=archive.locator('option').last.get_attribute('value')
            archive.select_option(next_id)
            expect(page.get_by_label('推演档案编号')).to_have_text(next_id)
            page.wait_for_url(re.compile('forecast='+next_id))
            save('deep-link')
            print('forecast',fid)
        if 'search' in sys.argv or len(sys.argv)==1:
            go('space=intel&view=search&symbol=600396.SH')
            el('.es-list button').first.wait_for()
            query=page.get_by_label('检索公开事件')
            save('search')
            query.fill('异常波动')
            click('检索归档')
            expect(el('.es-health')).to_contain_text('异常波动')
            el('.es-modes button').filter(has_text='反证候选').first.click()
            save('counter')
            query.fill('没有匹配的本地条目校验')
            click('检索归档')
            expect(el('.es-empty')).to_contain_text('没有匹配')
            if os.getenv('VERIFY_CNINFO')=='1':
                query.fill('风险')
                click('主动查巨潮')
                click('停止检索')
                expect(el('.es-status').first).to_contain_text('已停止',timeout=35000)
                query.fill('异常波动')
                click('主动查巨潮')
                expect(page.get_by_role('button',name='主动查巨潮')).to_be_visible(timeout=70000)
                print('search status',el('.es-status').first.inner_text())
                expect(el('.es-list button').first).to_be_visible()
                save('active-search')
        if 'terminal' in sys.argv or len(sys.argv)==1:
            go('space=terminal&symbol=000001.SZ')
            expect(el('.tc-coverage').first).to_be_visible(timeout=60000)
            click('L2 深度')
            expect(el('.tc-coverage').first).to_contain_text('未配置')
            click('扩至 480 根')
            expect(el('.tc-coverage').last).to_contain_text('480 / 480',timeout=70000)
            click('扩至 1200 根')
            expect(el('.tc-coverage').last).to_contain_text('1200 / 1200',timeout=70000)
            save('terminal')
            page.context.set_offline(True)
            expect(el('.tc-warning').first).to_be_visible()
            page.context.set_offline(False)
            expect(el('.tc-time')).not_to_contain_text('盘中不可用',timeout=18000)
            print('coverage',el('.tc-coverage').last.inner_text()[:96])
        assert not errors,errors
        print('PASS')
    except:
        page.screenshot(path=out/'failure.png')
        print('browser',errors,el('body').inner_text()[:700])
        raise
    finally:browser.close()
