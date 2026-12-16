import 'dotenv/config';
import { InvestmentStore } from './storage.ts';
import { syncTushareStockDirectory, syncTushareTradeCalendar } from './tushareService.ts';
import { requireMarketClient } from './marketDailyTables.ts';
import { syncMarketSectorStructure } from './marketSectorService.ts';

requireMarketClient();
const store = new InvestmentStore('data/investment_os.db', true);
try {
  const calendar = await syncTushareTradeCalendar(store);
  if (!calendar.savedCount) throw new Error('trade_cal 未返回日历');
  const directory = await syncTushareStockDirectory(store);
  if (!directory.syncedCount) throw new Error('stock_basic 未返回证券目录');
  const before = store.getLatestMarketSectorSnapshot()?.snapshotId;
  const board = await syncMarketSectorStructure(store);
  console.log(JSON.stringify({
    calendar: calendar.savedCount, instruments: directory.syncedCount, date: board.tradeDate,
    status: board.dataStatus, issues: board.dataIssues, coverage: board.marketBreadth,
    sectors: board.sectorCount, indices: board.indices.filter(i => i.lastPrice !== null).length,
  }));
  if (board.snapshotId === before || board.dataStatus !== 'EOD' || board.dataScope !== 'FULL_MARKET_TUSHARE') {
    throw new Error('未获取新的完整 Tushare 收盘截面');
  }
} finally {
  store.close();
}
