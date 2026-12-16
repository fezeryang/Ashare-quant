from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
sys.stdout.reconfigure(encoding='utf8')
out=Path(__file__).resolve().parents[3]/'.acceptance'/'radar';out.mkdir(exist_ok=True,parents=True)
url='http://127.0.0.1:3014/?space=intel&symbol=000001.SZ'
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True);p=b.new_page(viewport={'width':1440,'height':930});errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 def shot(n):p.screenshot(path=out/(n+'.png'))
 def button(n):return p.get_by_role('button',name=n,exact=True)
 try:
  p.goto(url,wait_until='networkidle',timeout=70000);p.locator('.ir-list>button').first.wait_for();p.locator('.ir-list>button').filter(has_text='金融统计数据报告').first.click();p.locator('#ir-F table').wait_for();print(p.locator('.ir-detail').inner_text()[:1300],flush=True);shot('overview')
  assert p.get_by_label('关联证券').input_value()=='000001.SZ'
  if '--ai' in sys.argv and not p.locator('.ir-part').count():
   with p.expect_response(lambda r:r.url.endswith('/analyze'),timeout=160000) as resp: button('生成六项分析').click()
   print('model response',resp.value.status,flush=True)
  if p.locator('.ir-part').count() or '--ai' in sys.argv:
   p.locator('.ir-part').nth(5).wait_for();print(p.locator('.ir-ai').inner_text(),flush=True);p.locator('.ir-part').nth(5).scroll_into_view_if_needed();shot('analysis');p.reload(wait_until='networkidle');p.locator('.ir-part').nth(5).wait_for();assert '程序计算' in p.locator('.ir-part').nth(3).inner_text()
  p.locator('.ir-flow button').last.click();p.locator('.ir-health').wait_for();shot('sources');p.get_by_label('关联证券').select_option('600036.SH');p.locator('.ir-bar').filter(has_text='招商银行').wait_for();assert p.locator('.ir-part').count()==0
  p.locator('.ir-filters button').filter(has_text='降噪').click();p.locator('.ir-list button').first.click();assert '降噪' in p.locator('.ir-reasons').inner_text();shot('noise');p.get_by_label('筛选来源').select_option('cninfo');p.locator('.ir-list button').first.click();p.locator('.ir-detail button').filter(has_text='PDF').click();p.locator('.dg-detail').wait_for();print('PDF',p.locator('.dg-detail').get_attribute('data-id'));button('情报发现').click();p.locator('#ir-F').wait_for();p.set_viewport_size({'width':1280,'height':720});shot('laptop');print('width',p.locator('.ir').evaluate('(e)=>[e.clientWidth,e.scrollWidth]'));print('page errors',errors);assert not errors
 except:
  shot('failed');print(p.locator('body').inner_text()[-720:]);raise
 finally:b.close()
