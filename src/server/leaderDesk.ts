import type {Express} from 'express';
import type {DatabaseSync} from 'node:sqlite';
import type {InvestmentStore} from './storage.ts';
import type {Pulse} from '../core/leaderPulse.ts';
import {capturePulse,latestBoard,preparePulse} from './leaderPulse.ts';
import {runLeaderResearch} from './leaderResearch.ts';
import {getShanghaiParts} from '../core/calendar.ts';

export function registerLeaderDesk(app:Express,store:InvestmentStore,db:DatabaseSync){
  preparePulse(db);
  const path='/api/market-structure/leaders';
  let phase='',error='',refreshError='',busy:Promise<Pulse>|null=null;
  const reports=()=>db.prepare('SELECT payload FROM pulse_reports ORDER BY at DESC LIMIT 3').all().map(r=>JSON.parse(String(r.payload)));
  function view(){
    return {board:latestBoard(db),reports:reports(),phase,error,refreshError};
  }
  app.get(path,(req,res)=>res.set('Cache-Control','no-store').json(req.query.progress==='1'?{phase,error}:view()));
  app.post(path,async(req,res)=>{
    if(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')return res.sendStatus(403);
    const board=latestBoard(db);
    if(req.body?.action==='research'){
      if(phase||busy||!board||board.id!==req.body.id)return res.status(409).json({error:'已有请求或行情已更新，请重新读取。'});
      const focus=req.body.focus;
      if(focus!==undefined&&!board.stocks.some(x=>x.symbol===focus))return res.status(400).json({error:'所选证券已不在候选中。'});
      const sh=getShanghaiParts(new Date());
      const mins=sh.hour*60+sh.minute;
      const open=store.getTradingCalendarDay(sh.dateStr)?.isOpen&&((mins>=571&&mins<=690)||(mins>=781&&mins<=900));
      const calendar=store.getTradingCalendarDay(sh.dateStr);
      const expected=calendar?.isOpen&&mins>=571?sh.dateStr:calendar?.pretradeDate;
      if(board.date!==expected||!board.hotAt||board.coverage<90||Date.now()-Date.parse(board.hotAt)>600000||
        (open&&Date.now()-Date.parse(board.quoteAt)>300000))
        return res.status(409).json({error:'行情或人气样本已过期或缺失，请更新盘面后再研判。'});
      error='';
      phase='准备研究材料';
      void runLeaderResearch(store,db,board,focus,p=>{phase=p}).catch(e=>{
        const msg=String(e?.message);
        error=/^(V4 Pro|无法确认|缺少同行|个股研究|板块研究|龙头与行业|引用缺失|论证不足|人气榜|DeepSeek )/.test(msg)?msg.slice(0,120):'取证或模型复核失败，未保存研判。';
      }).finally(()=>{phase=''});
      return res.status(202).json({phase});
    }
    if(req.body?.action!=='refresh')return res.status(400).json({error:'未知操作'});
    if(!board||Date.now()-Date.parse(board.asOf)>=45000||refreshError){
      busy??=capturePulse(store,db);
      try{await busy;refreshError=''}
      catch(e){refreshError=String(e).includes('trade_cal')?'trade_cal 交易日历不完整':'Tushare 行情不完整或暂不可用，已保留上批。'}
      finally{busy=null}
    }
    res.set('Cache-Control','no-store').json(view());
  });
}
