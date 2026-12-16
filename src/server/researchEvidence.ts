import { createHash } from 'node:crypto';
import { inspectInterval } from '../core/dockResearch.ts';
import { buildUntrustedDocumentEnvelope, detectPromptInjection } from '../core/harnessGuard.ts';
import type { ChartInput, DocumentChunk, EventCitation, IntelligenceEvent } from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';

export const fingerprint = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function localScope(store:InvestmentStore, id:unknown):string|null {
  if (id == null) return null;
  if (typeof id !== 'string' || !id || !store.listPortfolios().some(p=>p.id===id)) throw Error('研究组合无效');
  return id;
}
export function publicQuestion(text:string) {
  if (typeof text !== 'string' || /(?:我(?:的|目前)?|本账户|当前|实际)?(?:持有|持仓|仓位|成本价|可用资金|现金余额|账户余额|可卖数量|账号|银行卡号)[为是约共：:\s￥¥]*[\d一二三四五六七八九十百千万]|portfolioId|cashCny|totalSharesHeld|p-readonly-main|p-shadow-/i.test(text))
    throw Error('请移除账户、持仓数量和私有组合信息后再提交公开研究问题');
}
export function availableEvent(e:IntelligenceEvent, cutoff:number) {
  const at = Date.parse(e.availableTime ?? '');
  return Date.parse(e.disclosedTime)<=at && at<=cutoff && Date.parse(e.createdAt)<=cutoff && !/收评|午评|涨停复盘|龙虎榜复盘/.test(e.title);
}
export function readDisclosure(store:InvestmentStore,symbol:string,id:string,cutoff:number) {
  const {document:d,chunks}=store.getAnnouncementDocumentBundle(id);
  const meta=store.getAnnouncementById(id);
  if(!d || d.status!=='INGESTED' || d.symbol!==symbol || !meta || meta.symbol!==symbol || meta.title!==d.title ||
    meta.adjunctUrl!==d.adjunctUrl || meta.disclosedTime!==d.disclosedTime || !['REAL_PUBLIC_PROBE','REAL_AUTHORIZED'].includes(meta.origin) ||
    !/^[a-f0-9]{64}$/i.test(d.sha256) || !(Date.parse(meta.disclosedTime)<=Date.parse(meta.receivedTime) &&
    Date.parse(meta.receivedTime)<=Date.parse(d.ingestedAt) && Date.parse(d.ingestedAt)<=cutoff))
    throw Error('UNAVAILABLE · 指定公告的证券、版本或可用时间不符，请重新取证');
  const pages=new Set(chunks.map(c=>c.pageNumber));
  if(!chunks.length || chunks.length!==d.chunkCount || pages.size!==d.pageCount || chunks.some(c=>
    c.symbol!==symbol || c.announcementId!==id || c.disclosedTime!==d.disclosedTime || !c.text.trim() ||
    !Number.isInteger(c.pageNumber) || c.pageNumber<1 || c.pageNumber>d.pageCount))
    throw Error('UNAVAILABLE · 公告切片或页码不完整，请核对原文或补充 OCR');
  if(detectPromptInjection(chunks.map(c=>c.text).join('\n')).matchedSignals.length) throw Error('UNAVAILABLE · 公告含可疑指令，需人工核对');
  return {document:d,chunks};
}
export function disclosureEnvelope(chunks:DocumentChunk[],bound:boolean) {
  const groups=new Map<string,DocumentChunk[]>();
  for(const c of chunks){if(!groups.has(c.announcementId)) groups.set(c.announcementId,[]); groups.get(c.announcementId)!.push(c)}
  const body=[...groups.values()].map(group=>{
    const {symbol,announcementId,disclosedTime}=group[0];
    return buildUntrustedDocumentEnvelope({symbol,announcementId,disclosedTime,title:`${symbol} 巨潮公告`},group);
  }).join('\n');
  if(body.length>96000)throw Error('UNAVAILABLE · 公告超过单次研读预算，未发送截断文本，请分段核查');
  return [bound?`指定公告共 ${new Set(chunks.map(c=>c.pageNumber)).size} 页，${chunks.length} 个切片。请逐页核对，逐页提供至少一句原文引用。`:
    '仅提供局部检索片段，未覆盖全文。',
    '区分额度上限和累计已发生额，核对单位、定价依据和关联方财务数据。缺少证据时写待核，禁止断言全文未披露。',body].join('\n');
}
export function checkDisclosureClaims(chunks:DocumentChunk[], citations:EventCitation[], output:unknown, bound:boolean) {
  if(bound){
    const cited=new Set(citations.filter(c=>c.verified).map(c=>c.pageNumber));
    if(citations.some(c=>!c.verified) || chunks.some(c=>!cited.has(c.pageNumber)))
      throw Error('UNAVAILABLE · 逐页引文不完整或引文与原文不符，结论待核');
  }
  if(!chunks.length)return;
  const source=chunks.map(c=>c.text).join('').replace(/\s/g,'');
  const claims=JSON.stringify(output).replace(/\s/g,'').split(/[。；！？\n"]/);
  const topics:[RegExp,RegExp][]=[
    [/(?:累计)?已发生.{0,48}\d[\d,.]*(?:亿元|万元|元)/,/发生(?:额|金额|的|交易)|实际交易金额/],
    [/定价(?:政策|依据|按照|以)/,/定价|公允性/],
    [/(?:资产总额|净利润|营业收入).{0,12}\d/,/财务(?:情况|数据|信息|状况)|营业收入|净利润|资产总额/],
  ];
  for(const claim of claims){
    if(!/未(?:予|见|明确|直接|有|充分)?(?:披露|提供|列明|提及|说明|给出|展开)|无相关|未见|UNAVAILABLE|缺失|没有披露|无法获取/i.test(claim))continue;
    if((!bound && /公告|全文/.test(claim)) || topics.some(([evidence,topic])=>evidence.test(source)&&topic.test(claim)))
      throw Error('UNAVAILABLE · 缺失判断与公告证据或覆盖范围冲突，请复核累计发生额、定价和财务数据');
  }
}
export function validatedChart(store:InvestmentStore,symbol:string,input:ChartInput,cutoff:number){
  const {timeframe,adjustment,syncedAt,bars}=input;
  if(input.symbol!==symbol || !['day','week','month'].includes(timeframe) || !['QFQ','NONE','HFQ'].includes(adjustment) ||
     !Array.isArray(bars) || bars.length<2 || bars.length>500) throw Error('图表标的、周期或范围无效');
  const range={from:bars[0].date,to:bars.at(-1)!.date};
  const rows=store.getForecastConnection().prepare(`SELECT trade_date AS date,open,close,high,low,volume_lots AS volumeLots,
    source,origin,adjustment,received_at AS receivedAt FROM daily_bars WHERE symbol=? AND timeframe=? AND adjustment=?
    AND trade_date BETWEEN ? AND ? ORDER BY trade_date`).all(symbol,timeframe,adjustment,range.from,range.to);
  if(rows.length!==bars.length || rows.some((r,i)=>r.origin!=='REAL_AUTHORIZED'|| !/^Tushare\b/i.test(String(r.source)) ||
    !(Date.parse(String(r.date)+'T15:00:00+08:00')<=Date.parse(String(r.receivedAt)) && Date.parse(String(r.receivedAt))<=Date.parse(syncedAt)) ||
    Object.keys(r).some(k=>k!=='receivedAt' && r[k]!==bars[i][k as keyof typeof bars[number]])))throw Error('图表与服务端行情或采集时点不符，请重新选择区间');
  const canonical=rows.map(({receivedAt,...bar})=>bar) as unknown as ChartInput['bars'];
  const metrics=inspectInterval({symbol,timeframe,adjustment,syncedAt,bars:canonical},{symbol,timeframe,adjustment,range},cutoff);
  return {symbol,timeframe,adjustment,...metrics,receivedAt:rows.map(r=>String(r.receivedAt)),seriesHash:fingerprint(rows)};
}
