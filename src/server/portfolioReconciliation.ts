import {normalizeAShareSymbolInput, parseAShareSymbol, roundCnyCents} from '../core/ashareRules.ts';
import {getShanghaiParts} from '../core/calendar.ts';
import {validTradingDate} from '../core/quoteTime.ts';
import type {ComputedPortfolioState} from '../domain/types.ts';
import type {InvestmentStore} from './storage.ts';

export type StatementPosition = {symbol:string; totalShares:number; sellableShares:number};
export type ExternalStatement = {day:string; cashCny:number; positions:StatementPosition[]};
export type StatementCheck = {
  status:'NOT_PROVIDED'|'MATCH'|'MISMATCH';
  differences:string[];
  recordedAt?:string;
  id?:number;
};

export function recordStatement(store: InvestmentStore, portfolioId:string, data:ExternalStatement) {
  if (!store.listPortfolios().some(p=>p.id===portfolioId)) throw new Error('找不到所选组合');
  if (!data || !validTradingDate(data.day) || data.day>getShanghaiParts(new Date()).dateStr) throw new Error('对账日期无效');
  if (!Number.isFinite(data.cashCny) || data.cashCny<0 || roundCnyCents(data.cashCny)!==data.cashCny) {
    throw new Error('可用现金须为非负金额，最多两位小数');
  }
  if (!Array.isArray(data.positions) || data.positions.length>6000) throw new Error('持仓清单无效');
  const seen = new Set<string>();
  const positions = data.positions.map(row=>{
    const symbol=parseAShareSymbol(normalizeAShareSymbolInput(row.symbol)).symbol;
    if (seen.has(symbol)) throw new Error(symbol+' 持仓重复');
    seen.add(symbol);
    const {totalShares,sellableShares}=row;
    if (!Number.isSafeInteger(totalShares) || !Number.isSafeInteger(sellableShares) ||
        sellableShares<0 || totalShares<1 || sellableShares>totalShares) throw new Error(symbol+' 股数或可卖数量无效');
    return {symbol,totalShares,sellableShares};
  });
  store.getForecastConnection().prepare(`INSERT INTO external_statements
    (portfolio_id, trade_date, cash_cny, positions_json, recorded_at) VALUES(?,?,?,?,?)`)
    .run(portfolioId,data.day,data.cashCny,JSON.stringify(positions),new Date().toISOString());
}

export function compareStatement(store:InvestmentStore, portfolioId:string, state:ComputedPortfolioState):StatementCheck {
  const statement = store.getForecastConnection().prepare(`SELECT id,cash_cny,positions_json,recorded_at FROM external_statements
    WHERE portfolio_id=? AND trade_date=? ORDER BY id DESC LIMIT 1`).get(portfolioId,state.asOfDate);
  if (!statement) return {status:'NOT_PROVIDED',differences:[]};
  const differences:string[]=[];
  const cash=roundCnyCents(state.cashCny-Number(statement.cash_cny));
  if (cash!==0) differences.push('现金差额 '+cash.toFixed(2)+' 元');
  const positions = JSON.parse(String(statement.positions_json)) as StatementPosition[];
  const local = new Map(state.positions.map(p=>[p.symbol,p]));
  const snapshot = new Map(positions.map(p=>[p.symbol,p]));
  for (const sym of new Set([...local.keys(),...snapshot.keys()])) {
    const a=local.get(sym), b=snapshot.get(sym);
    const quantity=(a?.totalShares??0)-(b?.totalShares??0);
    const sellable=(a?.sellableShares??0)-(b?.sellableShares??0);
    if (quantity) differences.push(sym+' 持股差额 '+quantity+' 股');
    if (sellable) differences.push(sym+' 可卖差额 '+sellable+' 股');
  }
  return {status:differences.length?'MISMATCH':'MATCH',differences,recordedAt:String(statement.recorded_at),id:Number(statement.id)};
}
