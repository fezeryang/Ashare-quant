import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateIndustryBoardFlowsFromFullMarket,
  assertSafePublicMarketUrl,
  detectOhlcLimitState,
  extractLevel2Industry,
  matchBoardFlowWithAliases,
  parseEastmoneyLhbSummaries,
  parseEastmoneyOrgInfoCatalog,
  parseEastmoneyStockNewRows,
} from './eastmoneyFullMarket.ts';

describe('Eastmoney Full-Market Real-Data Parsers & Cross-Check Utilities', () => {
  it('enforces strict HTTPS allowlist for public market endpoints', () => {
    const ok = assertSafePublicMarketUrl('https://datacenter-web.eastmoney.com/api/data/v1/get');
    assert.equal(ok.hostname, 'datacenter-web.eastmoney.com');

    assert.throws(
      () => assertSafePublicMarketUrl('http://datacenter-web.eastmoney.com/api/data/v1/get'),
      /HTTPS/,
    );
    assert.throws(
      () => assertSafePublicMarketUrl('https://evil.example.com/steal'),
      /白名单/,
    );
  });

  it('parses RPT_DMSK_TS_STOCKNEW and accurately derives turnoverCny from buy ratios', () => {
    const rows = parseEastmoneyStockNewRows({
      result: {
        data: [
          {
            SECUCODE: '000721.SZ',
            SECURITY_CODE: '000721',
            SECURITY_NAME_ABBR: '西安饮食',
            TRADE_DATE: '2026-12-15 00:00:00',
            CLOSE_PRICE: 9.97,
            CHANGE_RATE: -0.8,
            TURNOVERRATE: 38.65,
            PE_DYNAMIC: -42.1,
            PRIME_INFLOW: -240000000,
            SUPERDEAL_INFLOW: 180000000,
            SUPERDEAL_OUTFLOW: 320000000,
            BIGDEAL_INFLOW: 329250000,
            BIGDEAL_OUTFLOW: 429250000,
            BUY_SUPERDEAL_RATIO: 0.088365,
            BUY_BIGDEAL_RATIO: 0.161635,
            PRIME_COST_20DAYS: 8.65,
            ORG_PARTICIPATE: 0.194,
          },
        ],
      },
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].symbol, '000721.SZ');
    assert.equal(rows[0].close, 9.97);
    assert.equal(rows[0].mainNetCny, -240000000);
    assert.equal(rows[0].superLargeNetCny, -140000000);
    assert.equal(rows[0].largeNetCny, -100000000);
    // (1.8e8 + 3.2925e8) / (0.088365 + 0.161635) = 5.0925e8 / 0.25 = 20.37e8
    assert.ok(Math.abs(rows[0].turnoverCny - 2.037e9) < 1e6, `Unexpected turnover ${rows[0].turnoverCny}`);
    assert.equal(rows[0].primeCost20d, 8.65);
    assert.equal(rows[0].orgParticipatePct, 19.4);
  });

  it('extracts level-2 industries from ORGINFO and matches truncated/Shenwan aliases cleanly', () => {
    assert.equal(extractLevel2Industry('社会服务-酒店餐饮-餐饮', null), '酒店餐饮');
    assert.equal(extractLevel2Industry('汽车-汽车零部件-底盘与发动机系统', null), '汽车零部件');

    const catalog = parseEastmoneyOrgInfoCatalog({
      result: {
        data: [
          {
            SECUCODE: '000721.SZ',
            SECURITY_CODE: '000721',
            SECURITY_NAME_ABBR: '西安饮食',
            BOARD_NAME_LEVEL: '社会服务-酒店餐饮-餐饮',
            EM2016: '旅游酒店',
          },
          {
            SECUCODE: '603370.SH',
            SECURITY_CODE: '603370',
            SECURITY_NAME_ABBR: '华新精科',
            BOARD_NAME_LEVEL: '汽车-汽车零部件-车身附件及饰件',
            EM2016: '汽车零部件',
          },
        ],
      },
    });
    assert.equal(catalog.length, 2);
    assert.equal(catalog[0].industry, '酒店餐饮');
    assert.equal(catalog[1].industry, '汽车零部件');

    const aggregated = aggregateIndustryBoardFlowsFromFullMarket(
      [
        {
          symbol: '000721.SZ',
          code: '000721',
          name: '西安饮食',
          tradeDate: '2026-12-15',
          close: 9.97,
          preClose: 10.05,
          pctChg: -0.8,
          turnoverRatePct: 38.65,
          peDynamic: null,
          turnoverCny: 2.037e9,
          mainNetCny: -2.4e8,
          superLargeNetCny: -1.4e8,
          largeNetCny: -1.0e8,
          mainNetRatioPct: -11.78,
          primeCost20d: 8.65,
          orgParticipatePct: 19.4,
        },
        {
          symbol: '000428.SZ',
          code: '000428',
          name: '华天酒店',
          tradeDate: '2026-12-15',
          close: 3.82,
          preClose: 3.9,
          pctChg: -2.05,
          turnoverRatePct: 5.2,
          peDynamic: null,
          turnoverCny: 2.1e8,
          mainNetCny: -3.0e7,
          superLargeNetCny: -2.0e7,
          largeNetCny: -1.0e7,
          mainNetRatioPct: -14.2,
          primeCost20d: 3.7,
          orgParticipatePct: 12.1,
        },
        {
          symbol: '603370.SH',
          code: '603370',
          name: '华新精科',
          tradeDate: '2026-12-15',
          close: 36.58,
          preClose: 33.25,
          pctChg: 10.02,
          turnoverRatePct: 14.5,
          peDynamic: 45.2,
          turnoverCny: 8.8e8,
          mainNetCny: 1.35e8,
          superLargeNetCny: 1.1e8,
          largeNetCny: 2.5e7,
          mainNetRatioPct: 15.34,
          primeCost20d: 26.2,
          orgParticipatePct: 31.2,
        },
        {
          symbol: '601689.SH',
          code: '601689',
          name: '拓普集团',
          tradeDate: '2026-12-15',
          close: 52.1,
          preClose: 51.0,
          pctChg: 2.16,
          turnoverRatePct: 2.1,
          peDynamic: 28.5,
          turnoverCny: 1.4e9,
          mainNetCny: 1.65e8,
          superLargeNetCny: 1.0e8,
          largeNetCny: 6.5e7,
          mainNetRatioPct: 11.79,
          primeCost20d: 49.5,
          orgParticipatePct: 48.2,
        },
      ],
      {
        '000721.SZ': '酒店餐饮',
        '000428.SZ': '酒店餐饮',
        '603370.SH': '汽车零部件',
        '601689.SH': '汽车零部件',
      },
    );
    assert.equal(aggregated.length, 2);

    const matchedAuto = matchBoardFlowWithAliases('汽车零部', aggregated);
    assert.ok(matchedAuto);
    assert.equal(matchedAuto.name, '汽车零部件');
    assert.equal(matchedAuto.mainNetCny, 3.0e8);

    const matchedHotel = matchBoardFlowWithAliases('酒店餐饮', aggregated);
    assert.ok(matchedHotel);
    assert.equal(matchedHotel.mainNetCny, -2.7e8);
  });

  it('parses Dragon-Tiger List, excludes convertible bonds, and splits institutional/northbound/hot-money seats', () => {
    const lhb = parseEastmoneyLhbSummaries(
      {
        result: {
          data: [
            {
              SECUCODE: '000721.SZ',
              SECURITY_CODE: '000721',
              TRADE_DATE: '2026-12-15 00:00:00',
              OPERATEDEPT_NAME: '机构专用',
              EXPLANATION: '日换手率达到20%',
              BUY: 80000000,
              SELL: 20000000,
              NET: 60000000,
              TRADE_ID: '101',
            },
            {
              SECUCODE: '000721.SZ',
              SECURITY_CODE: '000721',
              TRADE_DATE: '2026-12-15 00:00:00',
              OPERATEDEPT_NAME: '深股通专用',
              EXPLANATION: '日换手率达到20%',
              BUY: 55000000,
              SELL: 15000000,
              NET: 40000000,
              TRADE_ID: '101',
            },
            // Convertible bond MUST be excluded
            {
              SECUCODE: '123456.SZ',
              SECURITY_CODE: '123456',
              TRADE_DATE: '2026-12-15 00:00:00',
              OPERATEDEPT_NAME: '机构专用',
              EXPLANATION: '可转债异常波动',
              BUY: 100000000,
              SELL: 0,
              NET: 100000000,
              TRADE_ID: '202',
            },
          ],
        },
      },
      {
        result: {
          data: [
            {
              SECUCODE: '000721.SZ',
              SECURITY_CODE: '000721',
              TRADE_DATE: '2026-12-15 00:00:00',
              OPERATEDEPT_NAME: '东方财富证券拉萨团结路第二证券营业部',
              EXPLANATION: '日换手率达到20%',
              BUY: 12000000,
              SELL: 72000000,
              NET: -60000000,
              TRADE_ID: '101',
            },
          ],
        },
      },
      { '000721.SZ': '西安饮食' },
    );

    assert.equal(Object.keys(lhb).length, 1);
    assert.ok(lhb['000721.SZ']);
    assert.equal(lhb['123456.SZ'], undefined);
    assert.equal(lhb['000721.SZ'].institutionNetCny, 60000000);
    assert.equal(lhb['000721.SZ'].northboundNetCny, 40000000);
    assert.equal(lhb['000721.SZ'].netAmountCny, 40000000);
    assert.ok(lhb['000721.SZ'].seatTags.some((t) => t.startsWith('机构+')));
    assert.ok(lhb['000721.SZ'].seatTags.some((t) => t.startsWith('北向+')));
  });

  it('detects OHLC limit-up/broken/limit-down accurately (catches 华新精科 +10.02% omitted from ZT pool)', () => {
    const huaxin = detectOhlcLimitState({
      symbol: '603370.SH',
      name: '华新精科',
      close: 36.58,
      high: 36.58,
      low: 33.1,
      preClose: 33.25,
      pctChg: 10.02,
    });
    assert.equal(huaxin.isLimitUp, true);
    assert.equal(huaxin.isBrokenLimitUp, false);
    assert.equal(huaxin.isLimitDown, false);

    const broken = detectOhlcLimitState({
      symbol: '000721.SZ',
      name: '西安饮食',
      close: 9.97,
      high: 11.06,
      low: 9.52,
      preClose: 10.05,
      pctChg: -0.8,
    });
    assert.equal(broken.isLimitUp, false);
    assert.equal(broken.isBrokenLimitUp, true);
  });
});
