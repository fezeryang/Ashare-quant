"""Read-only cross-check for a running desktop workstation, after the daily sync."""
import json,sqlite3
from urllib.request import urlopen
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

root=Path(__file__).resolve().parents[2]
out=root.parent/'.acceptance'/'feed-20261215'
out.mkdir(exist_ok=True,parents=True)
url='http://127.0.0.1:3014/'
def get(path):
    with urlopen(url+'api/'+path,timeout=40) as r:return json.load(r)
db=sqlite3.connect((root/'data'/'investment_os.db').as_uri()+'?mode=ro',uri=True)
status=get('market/feed/status')
assert status['state']=='CLOSED'
board=get('market-structure/snapshot')['snapshot']
pan=get('terminal/panorama')
breadth=get('m7/market-breadth')['breadth']
day=status['closeDay']
assert day==board['tradeDate']==pan['asOf']
assert not get('terminal/live?symbols=000001.SZ')['quotes']
assert get('system/status')['tradingAuthorization']['status']=='DISABLED'
for key in ['advancingCount','decliningCount','flatCount']:
    assert board['marketBreadth'][key]==pan['breadth'][key]==breadth[key],key
assert board['marketBreadth']['universeCount']==breadth['cachedWithQuote']
stocks=[]
for symbol in ['000001.SZ','300750.SZ','600519.SH']:
    stock=get('terminal/search?q='+symbol)['results'][0]
    diagnosis=get('terminal/stock-diagnosis?symbol='+symbol+'&sync=0')['diagnosis']
    price=db.execute('select close from board_closes where symbol=? and trade_date=?',(symbol,day)).fetchone()[0]
    assert stock['latestUpdatedAt'][:10]==day==diagnosis['asOfDate'],(symbol,diagnosis['asOfDate'])
    header=get('terminal/live?symbols='+symbol)
    assert not header['quotes'] and header['closing']['eventTime'][:10]==day and header['closing']['lastPrice']==price
    assert stock['latestPrice']==price==diagnosis['currentPrice'],(symbol,price,diagnosis['currentPrice'])
    assert not diagnosis.get('intraday')
    stocks.append([symbol,price,day])
for (symbol,) in db.execute('select symbol from current_listings except select symbol from board_closes where trade_date=?',(day,)):
    assert get('terminal/search?q='+symbol)['results'][0]['latestPrice'] is None,symbol
report={'feed':status,'stocks':stocks,'breadth':breadth,'screens':{}}
print(status,stocks,flush=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',headless=True)
    p=b.new_page(viewport={'width':1600,'height':978})
    p.set_default_timeout(35000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    for workspace in ['market','intel','strategy','quant','ledger','review','settings','terminal']:
        p.goto(url+'?space='+workspace+'&symbol=000001.SZ',wait_until='domcontentloaded')
        btn=p.locator('.mf-status > button')
        expect(btn).to_contain_text('休市',timeout=30000)
        btn.click()
        detail=p.locator('#mf-detail')
        expect(detail).to_contain_text(day)
        expect(detail).to_contain_text('收盘覆盖')
        box=detail.bounding_box()
        assert box['x']>=0 and box['x']+box['width']<=1600
        if workspace=='market':
            p.screenshot(path=out/'market.png')
            detail.screenshot(path=out/'feed.png')
        p.keyboard.press('Escape')
        expect(detail).to_have_count(0)
        if workspace=='terminal':
            expect(p.locator('.tc-time')).to_contain_text(day,timeout=10000)
            p.screenshot(path=out/'terminal.png')
        assert '工作区加载失败' not in p.locator('body').inner_text()
        report['screens'][workspace]='checked'
        print(workspace,flush=True)
    b.close()
    assert not errors,errors
(out/'crosscheck.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
