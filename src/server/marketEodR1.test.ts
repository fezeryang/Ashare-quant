import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { completedSessions, parseTushareDailyTableByDate } from './marketDailyTables.ts';
import { TushareProxyClient } from '../core/tushareClient.ts';
import { BROAD_INDEX_CATALOG } from '../core/marketSectorEngine.ts';
import { InvestmentStore } from './storage.ts';
import { fetchBroadIndicesWithRegime, getMarketSectorStructureView, syncMarketSectorStructure } from './marketSectorService.ts';
import { getShortTermRadarView, syncFullMarketShortTermRadar } from './shortTermRadarService.ts';

const network = test.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network request'); });
test.after(() => assert.equal(network.mock.callCount(), 0));

const day = '2024-01-12';
const days = ['20240108', '20240109', '20240110', '20240111', '20240112'];
const symbols = Array.from({ length: 1100 }, (_, i) => `${600000 + i}.SH`);
const fields = 'trade_date,ts_code,open,high,low,close,pre_close,pct_chg,vol,amount';
const bar = (date: string, symbol: string) => [date, symbol, 10, 12, 9, 11, 10, 10, 123, 45.6];
function response(names: string, items: unknown[][], has_more = false) {
  return Response.json({ code: 0, msg: null, data: { fields: names.split(','), items, has_more } });
}
function relay(reply: (api: string, params: Record<string, string>) => Response, token = 'offline-fixture') {
  const calls: string[] = [];
  // The exchange clock is frozen. Let the limiter advance independently on every wait.
  let limiterTime = 0;
  const client = new TushareProxyClient({ token, maxRetries: 0,
    nowFn: () => limiterTime, sleepFn: async ms => { limiterTime += ms; }, fetchImpl: async (url, init) => {
    const { api_name, params } = JSON.parse(String(init?.body));
    calls.push(api_name);
    assert.match(String(url), /^https:\/\//);
    assert.equal(init?.redirect, 'error');
    return reply(api_name, params);
  } });
  return { client, calls };
}

test('panorama index_daily maps catalog codes, prices, turnover and exact EOD date independently', async () => {
  const { client, calls } = relay((api, params) => {
    assert.equal(api, 'index_daily');
    assert.equal(params.end_date, '20240112');
    const code = params.ts_code;
    if (code === '399001.SZ') return response(fields, [bar('20240111', code)]);
    if (code === '399006.SZ') return response(fields, [bar('20240112', '000001.SH')]);
    if (code === '000300.SH') return response(fields, [bar('20240112', code)], true);
    if (code === '000688.SH') throw new Error('offline-fixture');
    return response(fields, days.map(date => bar(date, code)).reverse());
  });
  const rows = await fetchBroadIndicesWithRegime(day, client);
  assert.deepEqual(rows.map(r => r.symbol), BROAD_INDEX_CATALOG.map(i => i.symbol));
  assert.equal(calls.length, rows.length);
  for (const r of rows.slice(1, 5)) {
    assert.equal(r.origin, 'UNAVAILABLE');
    assert.equal(r.lastPrice, null);
    assert.match(r.source, /Tushare/);
  }
  const bj = rows.find(i => i.symbol === '899050.BJ')!;
  assert.equal(bj.lastPrice, 11);
  assert.equal(bj.turnoverCny, 45600);
  assert.equal(bj.tradeDate, day);
  assert.equal(bj.prevClose, 10);
  assert.equal(bj.fiveDayPctChg, null);
  assert.equal(bj.origin, 'REAL_AUTHORIZED');
  assert.doesNotMatch(JSON.stringify(rows), /offline-fixture/);
});

test('missing credentials and insecure clients cannot send requests or persist local samples', async t => {
  const store = new InvestmentStore(':memory:', true);
  t.after(() => store.close());
  for (const token of ['', 'offline-fixture']) {
    const { client, calls } = relay(() => response('', []), token);
    if (token) t.mock.method(client, 'getApiUrl', () => 'http://example.com/');
    assert.ok((await fetchBroadIndicesWithRegime(undefined, client)).every(i => i.origin === 'UNAVAILABLE'));
    assert.equal((await syncMarketSectorStructure(store, { client })).dataStatus, 'UNAVAILABLE');
    assert.equal((await syncFullMarketShortTermRadar(store, undefined, { client })).dataStatus, 'UNAVAILABLE');
    assert.equal(calls.length, 0);
  }
  assert.equal(store.getLatestMarketSectorSnapshot(), null);
  assert.equal(store.getLatestShortTermRadarSnapshot(), null);
});

function marketFixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2024-01-12T07:01:00Z') });
  const store = new InvestmentStore(':memory:', true);
  t.after(() => store.close());
  store.saveTradingCalendar(days.map(d => ({
    calDate: `2024-01-${d.slice(-2)}`, exchange: 'SSE', pretradeDate: null, isOpen: true,
  })));
  store.bulkUpsertInstruments(symbols.map(symbol => ({
    symbol, exchange: 'SH', board: 'SH_MAIN', name: symbol, listDate:'2021-03-16', industry: '测试行业', code: symbol.slice(0, 6),
  })));
  const history = Array.from({ length: 35 }, (_, i) => new Date(Date.now() - i * 86400000))
    .filter(d => d.getUTCDay() % 6 !== 0).map(d => d.toISOString().slice(0, 10).replaceAll('-', ''));
  const failures = new Set<string>();
  const { client, calls } = relay((api, params) => {
    const date = params.trade_date;
    if (api === 'daily') {
      if (failures.has('small') && date === days[0]) return response(fields, [bar(date, symbols[0])]);
      return response(fields, symbols.map(s => bar(date, s)), failures.has('partial') && date === days[1]);
    }
    if (api === 'daily_basic') return response('ts_code,trade_date,turnover_rate_f,volume_ratio,total_mv',
      symbols.map(s => [s, date, 0.3, 1.5, 400]), failures.has('basic'));
    if (api === 'top_list') return response('ts_code,trade_date,net_amount,reason',
      [[symbols[0], date, failures.has('top') ? null : 86, '测试']]);
    if (api === 'index_daily') {
      if (params.ts_code === '000001.SH' && failures.has('index')) throw Error('offline-fixture');
      return response(fields, history.map(d => bar(d, params.ts_code)));
    }
    throw Error('unexpected API');
  });
  return { store, client, calls, failures };
}

test('each EOD carries its own five theme sessions without a second daily download',async t=>{
  const {store,client,calls}=marketFixture(t);
  store.bulkUpsertInstruments(symbols.slice(0,3).map(symbol=>({
    symbol,exchange:'SH',board:'SH_MAIN',name:symbol,listDate:'2021-03-16',industry:'汽车配件',code:symbol.slice(0,6)
  })));
  const {baskets}=await import('../core/strategyThemes.ts');
  const auto=baskets.find(x=>x.sectors.includes('汽车配件'))!;
  for(let i=0;i<2;i++){
    t.mock.timers.tick(100);
    const board=await syncMarketSectorStructure(store,{client});
    const latest=store.getLatestMarketSectorSnapshot() as typeof board & {themeTracks:import('../core/strategyThemes').Basket[]};
    assert.equal(latest.snapshotId,board.snapshotId);
    const theme=latest.themeTracks.find(x=>x.id===auto.id)!;
    assert.deepEqual(theme.days.map(x=>x.date),board.recentTradeDates);
    assert.ok(theme.days.every(d=>d.count===3&&d.rank===1));
    assert.equal(calls.filter(c=>c==='daily').length,5*(i+1));
  }
});

test('board and radar retain the last verified EOD on missing coverage, including after GET', async t => {
  const { store, client, calls, failures } = marketFixture(t);
  const board = await syncMarketSectorStructure(store, { client });
  const radar = await syncFullMarketShortTermRadar(store, symbols[0], { client });
  assert.equal(board.dataStatus, 'EOD', board.coverageNote);
  assert.equal(radar.dataStatus, 'EOD', radar.coverageNote);
  assert.equal(board.tradeDate, day);
  assert.equal(board.marketBreadth.universeCount, symbols.length);
  assert.equal(board.indices.length, 8);
  assert.equal(store.getDailyBasic(symbols[0])?.totalMvCny, 4_000_000);
  assert.equal(radar.topListAvailable, true);
  assert.deepEqual(radar.newsFlashes, []);
  assert.match(radar.coverageNote, /快讯 UNAVAILABLE/);
  assert.equal(getShortTermRadarView(store, '999999.SZ').snapshot.focusStockDiagnosis, null);
  assert.equal(calls.filter(c => c === 'index_daily').length, 8);
  assert.equal(calls.filter(c => c === 'daily').length, 10);
  for (const issue of ['partial', 'small', 'basic', 'index']) {
    failures.clear();
    failures.add(issue);
    if (issue === 'index') failures.add('top');
    t.mock.timers.tick(10);
    const b = await syncMarketSectorStructure(store, { client });
    const r = await syncFullMarketShortTermRadar(store, undefined, { client });
    assert.equal(b.dataStatus, 'STALE', b.coverageNote);
    assert.equal(r.dataStatus, 'STALE', r.coverageNote);
    assert.equal(b.snapshotId, board.snapshotId);
    assert.equal(b.syncedAt, board.syncedAt);
    assert.equal(r.snapshotId, radar.snapshotId);
    assert.equal((await getMarketSectorStructureView(store)).snapshot.dataStatus, 'STALE');
    assert.equal(getShortTermRadarView(store).snapshot.dataStatus, 'STALE');
    assert.deepEqual(store.getLatestMarketSectorSnapshot(), board);
    assert.deepEqual(store.getLatestShortTermRadarSnapshot(), radar);
  }
  failures.clear();
  t.mock.timers.tick(20);
  assert.equal((await syncMarketSectorStructure(store, { client })).dataStatus, 'EOD');
  assert.equal((await getMarketSectorStructureView(store)).snapshot.dataStatus, 'EOD');
  assert.equal(getShortTermRadarView(store).snapshot.dataStatus, 'STALE');
  t.mock.timers.tick(3 * 86400000);
  assert.equal((await getMarketSectorStructureView(store)).snapshot.dataStatus, 'STALE');
});

test('missing index, truncated basic and invalid top_list expose gaps while retaining valid daily rows', async t => {
  const { store, client, failures } = marketFixture(t);
  for (const issue of ['index', 'basic', 'top']) failures.add(issue);
  const board = await syncMarketSectorStructure(store, { client });
  const radar = await syncFullMarketShortTermRadar(store, undefined, { client });
  assert.equal(board.dataStatus, 'INCOMPLETE', board.coverageNote);
  assert.equal(radar.dataStatus, 'INCOMPLETE', radar.coverageNote);
  assert.equal(board.indices[0].origin, 'UNAVAILABLE');
  assert.equal(board.styleDivergence.indexVsBreadthStatus, '数据待同步');
  assert.equal(board.marketBreadth.universeCount, symbols.length);
  assert.equal(radar.topListAvailable, false);
  assert.match(board.coverageNote, /7\/8/);
  assert.match(radar.coverageNote, /top_list/);
  assert.equal(store.getDailyBasic(symbols[0]), null);
  assert.equal((await getMarketSectorStructureView(store)).snapshot.coverageNote, board.coverageNote);
  assert.equal(getShortTermRadarView(store).snapshot.coverageNote, radar.coverageNote);
  assert.doesNotMatch(JSON.stringify(store.getQualityEvents()), /offline-fixture/);
});

test('completed Shanghai sessions exclude the active trading day before close and respect calendar overrides', t => {
  const { store } = marketFixture(t);
  assert.equal(completedSessions(store, new Date('2024-01-12T06:59:00Z')).dates.at(-1), '2024-01-11');
  assert.equal(completedSessions(store).dates.at(-1), day);
  store.saveTradingCalendar([{ calDate: day, exchange: 'SSE', pretradeDate: '2024-01-11', isOpen: false }]);
  assert.equal(completedSessions(store).dates.at(-1), '2024-01-11');
});

test('malformed and future rows cannot become daily facts', () => {
  for (const value of [null, ' ', false, NaN, Infinity, []]) {
    const item: unknown[] = bar('20240112', symbols[0]);
    item[9] = value;
    const table = { code: 0, msg: null, data: { fields: fields.split(','), items: [item] } };
    assert.deepEqual(parseTushareDailyTableByDate(table, day), []);
  }
  const data = { fields: fields.split(','), items: [bar('20991231', symbols[0])] };
  assert.deepEqual(parseTushareDailyTableByDate({ code: 0, msg: null, data }, '2099-12-31'), []);
});

test('directory gaps require exact-date suspension evidence', async t=>{
  const {store,client}=marketFixture(t);
  store.bulkUpsertInstruments([{symbol:'002717.SZ',exchange:'SZ',board:'SZ_MAIN',name:'测试停牌',listDate:'2020-01-01',industry:'测试行业',code:'002717'}]);
  const partial=await syncMarketSectorStructure(store,{client});
  assert.equal(partial.dataStatus,'INCOMPLETE');
  assert.match(partial.coverageNote,/停牌/);
  const original=client.callApi.bind(client);
  t.mock.method(client,'callApi',async (api:string, ...args:unknown[])=>api==='suspend_d' ? {
    table: {code:0,msg:null,data:{fields:['ts_code','trade_date','suspend_type'],items:[['002717.SZ','20240112','S']]}},
  }:original(api,...args as []));
  t.mock.timers.tick(5);
  const verified=await syncMarketSectorStructure(store,{client});
  assert.equal(verified.dataStatus,'EOD');
  assert.match(verified.coverageNote,/核对停牌 1 只/);
});
