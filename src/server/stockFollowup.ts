import type {StockDeepSeekForecastRecord as Forecast} from '../domain/types.ts';
import {validatedBars} from './marketDataQuality.ts';
import {shanghaiDate} from './intelligenceGatewaySources.ts';
import type {InvestmentStore} from './storage.ts';
import { forecastWindows as windows, type ReviewInput } from '../core/forecastReview.ts';

type Observation=NonNullable<Forecast['observations']>[number];

// Match the forecast ledger convention. Never include a partial session or jump over missing calendar rows.
export function followup(record:Pick<Forecast,'createdAt'|'horizon'>,calendar:Map<string,number>,bars:Map<string,number>,now:number):Observation[]{
  const issued=Date.parse(record.createdAt);
  const dates:string[]=[];
  const targets=windows[record.horizon];
  if(!targets||!Number.isFinite(issued)||issued>now)return [];
  for(let i=0;i<150&&dates.length<targets[2];i++){
    const date=shanghaiDate(issued+i*86400000);
    if(Date.parse(date+'T09:15:00+08:00')<=issued)continue;
    const open=calendar.get(date);
    if(open!==0&&open!==1)break;
    if(open)dates.push(date);
  }
  return targets.map(n=>{
    const date=dates[n-1];
    if(!date)return {n,date:null,close:null,status:'日历缺失'};
    if(Date.parse(date+'T15:00:00+08:00')>now)return {n,date,close:null,status:'待观察'};
    const close=bars.get(date);
    return close&&Number.isFinite(close)&&close>0?{n,date,close,status:'已收盘'}:{n,date,close:null,status:'行情缺失'};
  });
}

// Attach on read only. The archived report, prompt hash and evidence stay unchanged.
export function withFollowup(store:InvestmentStore,records:Forecast[],now=Date.now()){
  if(!records.length)return records;
  const asOf=new Date(now).toISOString();
  const calendar=new Map(store.getForecastConnection().prepare(
    "SELECT cal_date,is_open FROM trading_calendar WHERE exchange='SSE' AND julianday(updated_at)<=julianday(?)"
  ).all(asOf).map(row=>[String(row.cal_date),Number(row.is_open)]));
  const prices=new Map<string,Map<string,number>>();
  return records.map(record=>{
    if(!prices.has(record.symbol)){
      const bars=validatedBars(store.getDailyBarsKnown(record.symbol,asOf));
      prices.set(record.symbol,new Map(bars.filter(b=>b.volumeLots>0).map(b=>[b.date,b.close])));
    }
    return {...record,observations:followup(record,calendar,prices.get(record.symbol)!,now)};
  });
}

export function readForecastArchive(store:InvestmentStore,now=Date.now()){
  const rows=store.getForecastConnection().prepare("SELECT payload_json FROM stock_ai_forecasts ORDER BY created_at,forecast_id").iterate();
  const records:Forecast[]=[];
  let rejected=0;
  for(const row of rows){
    try{
      const item=JSON.parse(String(row.payload_json)) as Forecast;
      if(!item.forecastId||!item.symbol||!Object.hasOwn(windows,item.horizon)||!Array.isArray(item.scenarioMatrix)||
        item.scenarioMatrix.some(s=>typeof s?.targetPriceRange!=='string')||
        item.ruleRanges?.some(r=>typeof r?.id!=='string')){ rejected++;continue }
      records.push(item);
    }catch{rejected++}
  }
  const forecasts:ReviewInput[]=withFollowup(store,records,now).map(({forecastId,horizon,symbol,secName,createdAt,tradeDate,modelUsed,promptVersion,
    scenarioMatrix,ruleRanges,basePrice,observations,overallVerdict,predictionBias,requestHash})=>({
    forecastId,horizon,symbol,secName,createdAt,tradeDate,modelUsed,promptVersion,scenarioMatrix,ruleRanges,basePrice,observations,
    overallVerdict,predictionBias,requestHash
  }));
  return {forecasts,rejected,at:now};
}
