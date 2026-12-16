import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCninfoAnnouncements,
  parseEastmoneyQuote,
  parseSinaQuote,
  parseTencentDailyKline,
  parseTencentQuote,
} from './parsers.ts';

test('parseTencentQuote parses real GBK-decoded payload accurately', () => {
  const sample =
    'v_sh600519="1~贵州茅台~600519~1532.88~1513.00~1518.00~43230~24019~19211~1532.00~4~1531.00~2~1530.90~1~1530.11~1~1530.10~2~1532.88~1~1532.90~2~1532.94~3~1532.95~44~1532.98~11~~20261207150000~19.88~1.31~1532.88~1507.50~1532.88/43230/6585975168~43230~658598~0.34~21.50~~";';
  const snap = parseTencentQuote(sample, '600519.SH', '2026-12-07T08:00:00.000Z', 120);
  assert.ok(snap);
  assert.equal(snap.name, '贵州茅台');
  assert.equal(snap.lastPrice, 1532.88);
  assert.equal(snap.prevClose, 1513.0);
  assert.equal(snap.changePct, 1.31);
  assert.equal(snap.turnoverCny, 6585980000);
  assert.equal(snap.origin, 'REAL_PUBLIC_PROBE');
});

test('parseSinaQuote and parseEastmoneyQuote handle valid and malformed payloads safely', () => {
  const sinaSample =
    'var hq_str_sh600519="贵州茅台,1518.000,1513.000,1532.880,1532.880,1507.500,1532.000,1532.880,4323007,6585975168.000,400,1532.000,200,1531.000,100,1530.900,100,1530.110,200,1530.100,129,1532.880,100,1532.900,200,1532.940,300,1532.950,4400,1532.980,2026-12-07,15:00:00,00,";';
  const sina = parseSinaQuote(sinaSample, '600519.SH', '2026-12-07T08:00:00.000Z', 80);
  assert.ok(sina);
  assert.equal(sina.volumeLots, 4323007 / 100);
  assert.equal(sina.lastPrice, 1532.88);

  const em = parseEastmoneyQuote(
    { data: { f58: '贵州茅台', f43: 153288, f44: 153288, f45: 150750, f46: 151800, f60: 151300, f170: 131, f47: 43230, f48: 6585975168 } },
    '600519.SH',
    '2026-12-07T08:00:00.000Z',
    95,
  );
  assert.ok(em);
  assert.equal(em.lastPrice, 1532.88);
  assert.equal(em.changePct, 1.31);

  assert.equal(parseTencentQuote('invalid', '600519.SH', '2026-12-07T08:00:00.000Z', 10), null);
  assert.equal(parseEastmoneyQuote({}, '600519.SH', '2026-12-07T08:00:00.000Z', 10), null);
});

test('parseTencentDailyKline and parseCninfoAnnouncements parse real formats cleanly', () => {
  const kline = parseTencentDailyKline(
    {
      code: 0,
      data: {
        sh600519: {
          qfqday: [
            ['2026-12-01', '1464.330', '1481.060', '1486.430', '1450.100', '38560.000'],
            ['2026-12-07', '1518.000', '1532.880', '1532.880', '1507.500', '43230.000'],
          ],
        },
      },
    },
    'sh600519',
  );
  assert.equal(kline.length, 2);
  assert.equal(kline[1].close, 1532.88);
  assert.equal(kline[1].adjustment, 'QFQ');

  const anns = parseCninfoAnnouncements(
    {
      announcements: [
        {
          announcementId: '123456',
          secCode: '000001',
          secName: '平安银行',
          announcementTitle: '<em>2026年</em>第三季度报告',
          announcementTime: 1793203200000,
          adjunctUrl: 'finalpage/2026-10-28/123456.PDF',
        },
      ],
    },
    '2026-12-07T08:00:00.000Z',
  );
  assert.equal(anns.length, 1);
  assert.equal(anns[0].title, '2026年第三季度报告');
  assert.equal(anns[0].adjunctUrl, 'https://static.cninfo.com.cn/finalpage/2026-10-28/123456.PDF');
});
