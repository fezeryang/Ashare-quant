import type {DatabaseSync} from 'node:sqlite';
import type {Express} from 'express';
import type {InvestmentStore} from './storage.ts';
import type {CrossScan} from '../core/crossThemes.ts';
import {prepareCross} from './crossData.ts';
import {collectCross} from './crossCollect.ts';
import {runCross} from './crossResearch.ts';
export function registerCrossThemes(app:Express,store:InvestmentStore,db:DatabaseSync){
  prepareCross(db);
  const url='/api/market-structure/cross-themes';
  let phase='',error='';
  const latest=()=>db.prepare('SELECT body FROM cross_scans ORDER BY at DESC LIMIT 1').get();
  const parse=(r?:Record<string,unknown>)=>r?JSON.parse(String(r.body)):null;
  app.get(url,(req,res)=>{
    res.set('Cache-Control','no-store');
    if(req.query.progress==='1')return res.json({phase,error});
    const scan:CrossScan|null=parse(latest());
    const report=parse(db.prepare('SELECT body FROM cross_reports WHERE scan=? ORDER BY at DESC LIMIT 1').get(scan?.id??''));
    const prior=report?null:parse(db.prepare('SELECT body FROM cross_reports ORDER BY at DESC LIMIT 1').get());
    const previous=prior?parse(db.prepare('SELECT body FROM cross_scans WHERE id=?').get(prior.scanId)):null;
    const off=scan?.off??parse(db.prepare("SELECT body FROM cross_data WHERE k='public-feeders-v1'").get());
    res.json({scan,phase,error,report:report??prior,prior:previous,off});
  });
  app.post(url,(req,res)=>{
    if(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')return res.sendStatus(403);
    if(phase)return res.status(409).json({error:'任务正在运行'});
    const scan:CrossScan|null=parse(latest());
    const action=req.body?.action;
    const focus=req.body?.focus??null;
    if(action==='research'){
      if(!scan||scan.id!==req.body?.id||scan.snapshot!==store.getLatestMarketSectorSnapshot()?.snapshotId||
        scan.date!==store.expectedCloseDay()||Date.now()-Date.parse(scan.at)>900000||
        (focus!==null&&!scan.topics.some(t=>t.id===focus)))return res.status(409).json({error:'采集已过期或题材已变更，请更新数据后再研究'});
      if(!scan.eastAt||!scan.hot.some(s=>s.ths)||!scan.news.length)return res.status(409).json({error:'双榜或事件不足，暂不提交模型'});
    }else if(action!=='refresh')return res.sendStatus(400);
    else if(scan&&Date.now()-Date.parse(scan.at)<30000)return res.status(409).json({error:'采集间隔至少 30 秒'});
    phase='准备公开材料';error='';
    const progress=(p:string)=>{phase=p};
    const job=action==='research'?runCross(scan!,store,db,focus,progress):collectCross(store,db,progress);
    void job.catch(e=>{
      const message=String(e?.message);
      error=/^(V4 Pro |需要同步|收盘覆盖|概念成分|材料校验)/.test(message)?message.slice(0,90):
        action==='research'?'模型调用或格式校验失败，未发布本次研究。':'采集未完成，请检查行情与数据源。';
    }).finally(()=>{phase=''});
    return res.status(202).json({phase});
  });
}
