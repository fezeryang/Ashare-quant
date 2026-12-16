import { createHash, randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { InvestmentStore } from './storage.ts';
import {availableEvent,readDisclosure,validatedChart} from './researchEvidence.ts';
import {findCatalysts,publicLink} from './intelligenceGatewaySources.ts';
import {verifyCitationsAgainstChunks} from '../core/intelligence.ts';
import type {DiscoveryGateway} from './intelligenceGateway.ts';
import type { AnnouncementItem, ChartInput } from '../domain/types.ts';
import { getShanghaiParts } from '../core/calendar.ts';
import { evaluateClose } from '../core/predictionEvaluation.ts';

// This is a price hypothesis, not executable portfolio P&L. Both endpoints of
// the outcome are unadjusted. Dividends and corporate actions may affect it.
type Bar = {
  date:string; close:number; source:string; origin:string; receivedAt:string;
  open:number; high:number; low:number; volumeLots:number;
};
type Scope = {symbol:string; portfolio:string; horizon:number; announcementId?:string; runId?:string; chart?: ChartInput};
type Evidence = {
  symbol:string; portfolio:string; horizon:number; calendar:'SSE'; sessions:string[];
  base:Bar; disclosure:AnnouncementItem|null;
  proof?:{pdfHash:string;version:number|null;availableAt:string;eventId:string;eventType:string;
    excerpt:string;page:number;catalysts:ReturnType<typeof findCatalysts>; status:'PENDING_REVIEW'};
  research?:{id:string;hash:string;asOf:string;model:string;promptVersion:string;chartHash?:string;resultHash:string};
  chart?:ReturnType<typeof validatedChart>;
};
export type Draft = Scope & {
  sector:string; parentId?:string; comparison:'GE'|'LE'; threshold:number;
  thesis:string; confirmation:string; invalidation:string; evidenceHash:string; requestId:string;
};
type Forecast = Draft & {
  id:string; publishedAt:string; evidence:Evidence; revision:number; dueDate:string;
  method:'manual-close-v1'; forecastHash:string;
};
type Settlement = {
  evaluatedAt:string; realizedPct:number; hit:boolean; finalBar:Bar; leadHours:number; outcomeHash:string;
};
type Stored = { forecast_json:string; outcome_json:string|null };
export type LedgerView = {
  rows: Array<Forecast & { outcome:Settlement|null; due:boolean }>;
  preview: { evidence:Evidence; hash:string } | null;
  warning:string; disclosures:AnnouncementItem[]; now:string;
};

const hash = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const shifted = (date:string, n:number) =>
  new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const closes = (date:string) => Date.parse(date+'T15:00:00+08:00');
const real = (origin:string) => origin === 'REAL_PUBLIC_PROBE' || origin === 'REAL_AUTHORIZED';
class Gate extends Error {}
function requireFact(condition:unknown, message:string): asserts condition {
  if (!condition) throw new Gate(message);
}
function scope(input:Scope): Scope {
  const {symbol,portfolio,horizon,announcementId,runId} = input;
  requireFact(typeof symbol==='string' && /^\d{6}\.(SH|SZ|BJ)$/.test(symbol),'证券代码无效');
  requireFact(typeof portfolio==='string' && /^[\w-]{1,96}$/.test(portfolio),'组合无效');
  requireFact([1,3,5].includes(horizon),'仅支持 1、3、5 个交易日');
  requireFact(announcementId === undefined || typeof announcementId==='string' && announcementId.length<=180,'公告编号无效');
  requireFact(runId===undefined || typeof runId==='string' && /^run-[a-f0-9-]{8,36}$/.test(runId),'研究编号无效');
  const chart = input.chart;
  if (chart !== undefined) {
    requireFact(chart && chart.symbol === symbol && Array.isArray(chart.bars) && chart.bars.length >= 2 &&
      chart.bars.length <= 500 && typeof chart.syncedAt === 'string', '候选图表与预测证券或范围不符');
  }
  return {symbol,portfolio,horizon,announcementId:announcementId||undefined,runId,chart};
}
function parseDraft(body: Draft) {
  requireFact(body && typeof body==='object' && !Array.isArray(body),'预测格式无效');
  const { comparison, threshold, thesis, confirmation, invalidation, evidenceHash, parentId, sector, requestId } = body;
  const draft: Draft = {...scope(body),comparison,threshold,thesis,confirmation,invalidation,evidenceHash,parentId,sector,requestId};
  requireFact(Object.keys(body).every(k=>Object.hasOwn(draft,k)),'禁止传入自定义时点、行情或额外字段');
  requireFact(comparison==='GE'||comparison==='LE','比较方向无效');
  requireFact(Number.isFinite(threshold) && threshold>-100 && threshold<=1000 &&
    Math.abs(Math.round(threshold*100)-threshold*100)<1e-8,'阈值应大于 -100%、不超过 1000%，最多两位小数');
  requireFact([thesis,confirmation,invalidation].every(t=>typeof t==='string'&&t.trim()&&t.length<=600),'请填写假设、确认条件和失效条件，每项限 600 字');
  requireFact(typeof sector==='string' && sector.length<=96,'行业无效');
  requireFact(typeof requestId==='string'&&/^[a-f0-9-]{36}$/i.test(requestId),'请求编号无效');
  requireFact(parentId===undefined||typeof parentId==='string'&&/^[a-f0-9-]{36}$/i.test(parentId),'原预测编号无效');
  return draft;
}

export function verifiedManualRecord(raw:string, saved:string|null) {
  const forecast:Forecast=JSON.parse(raw);
  const {forecastHash,...details}=forecast;
  requireFact(hash(details)===forecastHash && hash(forecast.evidence)===forecast.evidenceHash,'预测校验失败，已停止结算');
  if (!saved) return {forecast,outcome:null};
  const outcome:Settlement=JSON.parse(saved);
  const {outcomeHash,...result}=outcome;
  requireFact(hash([forecastHash,result])===outcomeHash,'人工评价记录校验失败');
  return {forecast,outcome};
}

export class ForecastBook {
  private db:DatabaseSync;
  constructor(private store:InvestmentStore, private clock:()=>number = Date.now,private gateway?:Pick<DiscoveryGateway,'pdfVersion'>){
    this.db=store.getForecastConnection();
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS forecast_versions (
        id TEXT PRIMARY KEY, parent_id TEXT UNIQUE REFERENCES forecast_versions(id),
        symbol TEXT NOT NULL, portfolio TEXT NOT NULL, published_at TEXT NOT NULL,
        request_id TEXT UNIQUE NOT NULL, request_hash TEXT NOT NULL, forecast_json TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS immutable_forecast_versions_INSERT BEFORE INSERT ON forecast_versions
        WHEN EXISTS (SELECT 1 FROM forecast_versions WHERE id=NEW.id OR request_id=NEW.request_id OR parent_id=NEW.parent_id)
        BEGIN SELECT RAISE(ABORT,'immutable forecast record'); END;
      CREATE INDEX IF NOT EXISTS forecast_by_symbol ON forecast_versions(symbol,portfolio,published_at);
      CREATE TABLE IF NOT EXISTS forecast_outcomes (
        forecast_id TEXT PRIMARY KEY REFERENCES forecast_versions(id), outcome_json TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS immutable_forecast_outcomes_INSERT BEFORE INSERT ON forecast_outcomes
        WHEN EXISTS (SELECT 1 FROM forecast_outcomes WHERE forecast_id=NEW.forecast_id)
        BEGIN SELECT RAISE(ABORT,'immutable forecast record'); END;
      CREATE INDEX IF NOT EXISTS forecast_by_portfolio ON forecast_versions (
        portfolio, published_at
      );
    `);
    for (const table of ['forecast_versions','forecast_outcomes']) {
      for(const op of ['UPDATE','DELETE']) this.db.exec(`
        CREATE TRIGGER IF NOT EXISTS immutable_${table}_${op} BEFORE ${op} ON ${table}
        BEGIN SELECT RAISE(ABORT,'immutable forecast record'); END;
      `);
    }
  }

  private transaction<T>(run:()=>T){
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result=run();
      this.db.exec('COMMIT');
      return result;
    } catch(err){
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
  private bar(symbol:string,date:string,now:number):Bar {
    const b=this.db.prepare(`SELECT trade_date AS date,open,high,low,close,volume_lots AS volumeLots,
      origin,source,received_at AS receivedAt FROM daily_bars
      WHERE symbol=? AND trade_date=? AND timeframe='day' AND adjustment='NONE'`).get(symbol,date) as Bar|undefined;
    requireFact(b && b.origin === 'REAL_AUTHORIZED' && /^Tushare\b/i.test(b.source) && [b.open,b.high,b.low,b.close,b.volumeLots].every(Number.isFinite)
      && b.volumeLots>0 && b.low>0 && b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close),
      date+' 缺少有效的 Tushare 不复权日线，请同步数据或核对停牌状态');
    requireFact(Date.parse(b.receivedAt)>=closes(date) && Date.parse(b.receivedAt)<=now,
      date+' 收盘后尚无可用日线，请重新同步');
    return b;
  }

  private disclosures(s:Scope,now:number){
    const list=this.store.getAnnouncements(s.symbol,60);
    const pin=s.announcementId && this.store.getAnnouncementById(s.announcementId);
    if(pin && pin.symbol===s.symbol && !list.some(a=>a.announcementId===pin.announcementId))list.unshift(pin);
    return list.filter(a=>real(a.origin)&&a.secCode===s.symbol.slice(0,6)&&
      Date.parse(a.disclosedTime)<=Date.parse(a.receivedTime) && Date.parse(a.receivedTime)<=now && !!publicLink(a.adjunctUrl,true));
  }

  private preview(s:Scope,disclosures:AnnouncementItem[],now:number) {
    const {dateStr:today}=getShanghaiParts(new Date(now));
    const isOpen=(date:string)=>{
      const cal=this.db.prepare("SELECT is_open,updated_at FROM trading_calendar WHERE exchange='SSE' AND cal_date=?")
        .get(date) as {is_open:number;updated_at:string}|undefined;
      requireFact(cal && Date.parse(cal.updated_at)<=now,'缺少 '+date+' 的可用交易日历，不推算交易日');
      return cal.is_open===1;
    };
    let date=today;
    for(let i=0;i<31;i++){
      if(isOpen(date)&&closes(date)<=now)break;
      date=shifted(date,-1);
    }
    requireFact(isOpen(date)&&closes(date)<=now,'缺少最近收盘日');
    const base=this.bar(s.symbol,date,now);
    const sessions:string[]=[];
    // Count only full sessions whose opening auction has not started.
    for(let i=0;i<60 && sessions.length<s.horizon;i++){
      const next=shifted(today,i);
      if(isOpen(next)&&Date.parse(next+'T09:15:00+08:00')>now)sessions.push(next);
    }
    requireFact(sessions.length===s.horizon,'到期交易日历不完整');
    const disclosure=s.announcementId?disclosures.find(a=>a.announcementId===s.announcementId):disclosures[0]??null;
    requireFact(disclosure!==undefined,'所选公告尚不可用，或与证券不匹配。请更换证据');
    const evidence:Evidence={symbol:s.symbol, portfolio:s.portfolio, horizon:s.horizon, calendar:'SSE',sessions,base,disclosure};
    if (s.chart) {
      try {
        const chart = validatedChart(this.store, s.symbol, s.chart, now);
        requireFact(chart.to <= base.date, '候选区间晚于预测基准日');
        evidence.chart = chart;
      } catch {
        throw new Gate('候选图表与本地行情或可用时点不符，请重新选择区间');
      }
    }
    if(disclosure){
      const id=disclosure.announcementId;
      const version=this.gateway?.pdfVersion(s.symbol,id);
      if(version||this.store.getAnnouncementDocumentBundle(id).document){
        let bundle;
        try{bundle=readDisclosure(this.store,s.symbol,id,now)}catch{throw new Gate('公告未通过时点与全文核对，请重新取证')}
        const {document,chunks}=bundle;
        requireFact(!version || (!version.blocked && version.hash===document.sha256 && version.url===document.adjunctUrl &&
          version.title===document.title && version.announcementId===id && Date.parse(version.availableAt)<=now),'归档公告版本不一致或尚不可用');
        const event=this.store.listIntelligenceEvents({symbol:s.symbol,announcementId:id,asOf:now,limit:1})[0];
        requireFact(event && availableEvent(event,now) && event.disclosedTime===document.disclosedTime && event.title===document.title &&
          Date.parse(document.ingestedAt)<=Date.parse(event.availableTime!) && event.confidenceStatus!=='CONFLICTED','缺少匹配该公告版本的可用事件');
        const cite=verifyCitationsAgainstChunks(event.citations,chunks).find(c=>c.verified);
        requireFact(cite,'事件引文与公告原文不一致');
        evidence.proof={pdfHash:document.sha256,version:version?.version??null,
          availableAt:new Date(Math.max(Date.parse(event.availableTime!),version?Date.parse(version.availableAt):0)).toISOString(),
          eventId:event.eventId,eventType:event.eventType,excerpt:cite.quoteExcerpt,page:cite.pageNumber,
          catalysts:findCatalysts({...disclosure,symbol:s.symbol},document.sha256,chunks,now),status:'PENDING_REVIEW'};
      }
    }
    if(s.runId){
      const run=this.store.getResearchRun(s.runId);
      requireFact(run && run.status==='COMPLETED' && run.evidence && run.modelUsed && run.outputSummary && run.reviewStatus!=='REJECTED' &&
        run.symbol===s.symbol && run.portfolioId===s.portfolio && Date.parse(run.updatedAt)<=now,'本组合缺少可绑定的已完成研究');
      const {hash:manifestHash,...snapshot}=run.evidence;
      requireFact(manifestHash===hash(snapshot) && Date.parse(snapshot.asOf)<=Date.parse(run.updatedAt) &&
        (!run.announcementId || (run.announcementId===disclosure?.announcementId && !!evidence.proof && snapshot.document?.sha256===evidence.proof.pdfHash)),
        '研究时点或原文版本不匹配，请重新研究');
      evidence.research={id:run.runId,hash:manifestHash,asOf:snapshot.asOf,model:run.modelUsed,promptVersion:snapshot.promptVersion,
        chartHash:snapshot.chart?.seriesHash,resultHash:hash([run.outputSummary,run.citations,run.epistemicBreakdown,run.counterThesis])};
    }
    return {evidence,hash:hash(evidence)};
  }

  view(input:Scope):LedgerView {
    const s=scope(input), now=this.clock();
    const disclosures=this.disclosures(s,now);
    const stored=this.db.prepare(`SELECT v.forecast_json,o.outcome_json FROM forecast_versions v
      LEFT JOIN forecast_outcomes o ON o.forecast_id=v.id
      WHERE v.symbol=? AND v.portfolio=? ORDER BY v.published_at DESC,v.rowid DESC`).all(s.symbol,s.portfolio) as Stored[];
    const rows=stored.map(r=>{
      const item:Forecast=JSON.parse(r.forecast_json);
      return {...item,outcome:r.outcome_json?JSON.parse(r.outcome_json) as Settlement:null,due:now>=closes(item.dueDate)};
    });
    const result:LedgerView={rows,preview:null,warning:'',disclosures,now:new Date(now).toISOString()};
    try {result.preview=this.preview(s,disclosures,now)}
    catch(err){if(err instanceof Gate)result.warning=err.message;else throw err}
    return result;
  }

  freeze(body:Draft):Forecast {
    const draft=parseDraft(body);
    return this.transaction(()=>{
      const now=this.clock();
      const duplicate=this.db.prepare('SELECT request_hash, forecast_json FROM forecast_versions WHERE request_id=?')
        .get(draft.requestId) as { request_hash:string;forecast_json:string }|undefined;
      if(duplicate){
        requireFact(duplicate.request_hash===hash(draft),'同一请求编号不能发布不同预测');
        return JSON.parse(duplicate.forecast_json) as Forecast;
      }
      requireFact(this.store.listPortfolios().some(p=>p.id===draft.portfolio),'关联组合不存在');
      const preview=this.preview(draft,this.disclosures(draft,now),now);
      requireFact(draft.evidenceHash===preview.hash,'证据或预测窗口已变化，请刷新核对后再冻结');
      let revision=1;
      if(draft.parentId){
        const parent=this.get(draft.parentId);
        requireFact(parent.symbol===draft.symbol && parent.portfolio===draft.portfolio,'不能跨证券或组合修订');
        requireFact(now>=Date.parse(parent.publishedAt) && now<closes(parent.dueDate),'原预测已到期或时钟异常，请另建预测');
        requireFact(!this.db.prepare('SELECT 1 FROM forecast_versions WHERE parent_id=?').get(parent.id),'该版本已有修订，请从最新版本继续');
        revision=parent.revision+1;
      }
      const {chart: _inputChart, ...fields} = draft;
      const details={...fields,id:randomUUID(),publishedAt:new Date(now).toISOString(),revision,
        method:'manual-close-v1' as const,evidence:preview.evidence,dueDate:preview.evidence.sessions.at(-1)!};
      const frozen={...details,forecastHash:hash(details)};
      this.db.prepare(`INSERT INTO forecast_versions
        (id,parent_id,symbol,portfolio,published_at,request_id,request_hash,forecast_json)
        VALUES (?,?,?,?,?,?,?,?)`).run(frozen.id,draft.parentId??null,draft.symbol,draft.portfolio,frozen.publishedAt,
          draft.requestId,hash(draft),JSON.stringify(frozen));
      return frozen;
    });
  }
  private get(id:string):Forecast{
    const r=this.db.prepare('SELECT forecast_json FROM forecast_versions WHERE id=?').get(id);
    requireFact(r,'找不到该预测');
    return verifiedManualRecord(String(r.forecast_json),null).forecast;
  }

  evaluate(id:string,portfolio?:string):Settlement {
    return this.transaction(()=>{
      const forecast=this.get(id);
      if(portfolio!==undefined)requireFact(forecast.portfolio===portfolio,'当前组合无此预测');
      const existing=this.db.prepare('SELECT outcome_json FROM forecast_outcomes WHERE forecast_id=?').get(id);
      if(existing)return JSON.parse(String(existing.outcome_json)) as Settlement;
      const now=this.clock(), deadline=closes(forecast.dueDate);
      requireFact(now>=deadline && deadline>Date.parse(forecast.publishedAt),'尚未到期，不能提前评价');
      requireFact(this.store.getTradingCalendarDay(forecast.dueDate)?.isOpen,'原到期日休市或日历缺失，需人工复核');
      const finalBar=this.bar(forecast.symbol,forecast.dueDate,now);
      const base=forecast.evidence.base.close;
      const {actualPct:realizedPct,hit}=evaluateClose({source:'MANUAL',comparison:forecast.comparison,threshold:forecast.threshold},base,finalBar.close);
      requireFact(hit!==null,'阈值评价无效');
      const result={evaluatedAt:new Date(now).toISOString(),realizedPct,hit,finalBar,
        leadHours:(deadline-Date.parse(forecast.publishedAt))/3600000};
      const outcome={...result,outcomeHash:hash([forecast.forecastHash,result])};
      this.db.prepare('INSERT INTO forecast_outcomes (forecast_id,outcome_json) VALUES (?,?)').run(id,JSON.stringify(outcome));
      return outcome;
    });
  }

  evaluateDue(portfolio: string) {
    requireFact(this.store.listPortfolios().some(p => p.id === portfolio), '组合不存在');
    const rows = this.db.prepare(`SELECT v.id, v.forecast_json FROM forecast_versions v
      LEFT JOIN forecast_outcomes o ON o.forecast_id=v.id
      WHERE v.portfolio=? AND o.forecast_id IS NULL ORDER BY v.published_at`)
      .all(portfolio) as {id:string; forecast_json:string}[];
    const now = this.clock();
    const due = rows.filter(row => closes(JSON.parse(row.forecast_json).dueDate) <= now);
    const errors: Array<{symbol:string; date:string; reason:string}> = [];
    let settled = 0;
    for (const row of due) {
      try {
        this.evaluate(row.id, portfolio);
        settled++;
      } catch (err) {
        if (!(err instanceof Gate)) throw err;
        const { symbol, dueDate } = JSON.parse(row.forecast_json) as Forecast;
        errors.push({symbol, date:dueDate, reason:err.message});
      }
    }
    return {settled, pending: rows.length - due.length, errors};
  }
}

export function registerForecastLedger(app:Express,store:InvestmentStore,gateway?:DiscoveryGateway){
  const book=new ForecastBook(store,Date.now,gateway);
  const route=(fn:(req:Request)=>unknown)=>(req:Request,res:Response)=>{
    res.set('Cache-Control','no-store');
    try {
      if(req.method==='POST') requireFact(req.is('application/json'),'只接受 JSON 请求');
      res.json(fn(req));
    }catch(err){
      if(err instanceof Gate)res.status(400).json({error:err.message});
      else res.status(500).json({error:'预测账簿读写失败，请检查本地数据库'});
    }
  };
  app.get('/api/forecast-ledger',route(req=>book.view({
    symbol:String(req.query.symbol??''),portfolio:String(req.query.portfolio??''),
    horizon:Number(req.query.horizon??1),announcementId:String(req.query.announcementId??''),runId:String(req.query.runId??'')||undefined
  })));
  app.post('/api/forecast-ledger/preview',route(req=>book.view(req.body)));
  app.post('/api/forecast-ledger/evaluate-due',route(req=>book.evaluateDue(String(req.body?.portfolio??''))));
  app.post('/api/forecast-ledger/freeze',route(req=>book.freeze(req.body)));
  app.post('/api/forecast-ledger/:id/evaluate',route(req=>book.evaluate(req.params.id,String(req.body?.portfolio??''))));
}

