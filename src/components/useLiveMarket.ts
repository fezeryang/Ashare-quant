import {useEffect,useState} from 'react';
import {getShanghaiParts} from '../core/calendar';
import type {LivePacket} from '../server/liveMarket';

export function useLiveMarket(symbols:string,revision=0){
  const [value,set]=useState<{key:string;data?:LivePacket;error?:string}>();
  useEffect(()=>{
    if(!symbols)return;
    const controller=new AbortController();
    let timer:number|undefined,pending=false,recheck=false;
    function retain(error:string,incoming?:LivePacket){
      set(previous=>{
        const prior=previous?.key===symbols?previous.data:undefined;
        const now=getShanghaiParts(new Date());
        const sameDay=prior?.session.day===now.dateStr;
        const minutes=now.hour*60+now.minute;
        const retainable=sameDay&&prior&&(!prior.session.active||(minutes>=570&&minutes<905));
        // The board's quotes are indices, independently valid even when stock breadth fails.
        // Never label cached indices as live when that source or the connection is down.
        const quotes=symbols==='board'?incoming?.quotes??[]:incoming?.quotes.length?incoming.quotes:prior?.quotes??[];
        const data=retainable?{...prior,session:incoming?.session??prior.session,quotes,
          indexError:incoming?.indexError}:incoming;
        return {key:symbols,data,error};
      });
    }
    async function read(){
      if(pending||document.hidden||controller.signal.aborted)return;
      pending=true;
      window.clearTimeout(timer);
      let delay=symbols==='board'?5000:3000;
      try{
        const params=symbols==='board'?'board=1':'symbols='+encodeURIComponent(symbols);
        const res=await fetch('/api/terminal/live?'+params,{cache:'no-store',
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(symbols==='board'?23000:14000)])});
        if(!res.ok)throw Error();
        const data:LivePacket=await res.json();
        if(controller.signal.aborted)return;
        if(!data.session.active||data.session.quiet)delay=10000;
        if(data.error&&data.session.active)retain(data.error,data);
        else set(prev=>{
          const old=prev?.key===symbols?prev.data:undefined;
          if(old&&data.session.active&&old.session.day===data.session.day){
            const oldTime=old.board?.last??(symbols.includes(',')?undefined:old.quotes[0]?.eventTime);
            const nextTime=data.board?.last??data.quotes[0]?.eventTime;
            if(oldTime&&nextTime&&nextTime<oldTime)return {...prev!,error:'源时间回退，已保留较新报价'};
          }
          return {key:symbols,data,error:data.error};
        });
      }catch{
        if(!controller.signal.aborted)retain('Tushare 盘中请求失败');
      }finally{
        pending=false;
        if(!controller.signal.aborted)timer=window.setTimeout(read,recheck?0:delay);
        recheck=false;
      }
    }
    const visible=()=>{
      if(!document.hidden){
        set(prev=>prev?.key===symbols&&prev.data?.session.active?{...prev,error:'正在重新核对行情'}:prev);
        if(pending)recheck=true;
        else void read();
      }
    };
    timer=window.setTimeout(read,150);
    const offline=()=>retain('网络已断开，等待重新连接');
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('pageshow',visible);
    window.addEventListener('online',visible);
    window.addEventListener('offline',offline);
    return ()=>{
      controller.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',visible);
      window.removeEventListener('pageshow',visible);window.removeEventListener('online',visible);window.removeEventListener('offline',offline);
    };
  },[symbols,revision]);
  const current=value?.key===symbols?value:undefined;
  return {packet:current?.data,error:current?.error,pending:!current};
}

export function useLiveQuote(symbol:string,revision=0){
  const {packet,error,pending}=useLiveMarket(symbol,revision);
  const quote=packet?.quotes.find(v=>v.symbol===symbol);
  const label=quote?(error?'STALE · 上次报价':packet?.session.phase==='午间休市'?'午间休市':packet?.session.phase==='盘后已收盘'?'收盘核对':'盘中报价'):undefined;
  const closing=packet?.closing?.symbol===symbol&&!packet.session.active?packet.closing:undefined;
  return {quote,closing,label,error,pending};
}
