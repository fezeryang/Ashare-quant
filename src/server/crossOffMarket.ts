import type {OffMarket} from '../core/crossThemes.ts';
import {round} from '../core/crossThemes.ts';
import type {DatabaseSync} from 'node:sqlite';

const sample=[
  ['110020','易方达沪深300ETF联接A'],['000051','华夏沪深300ETF联接A'],
  ['110026','易方达创业板ETF联接A'],['001051','华夏上证50ETF联接A']
];
export function parseQuarterly(raw:string,asOf:string){
  // The endpoint wraps an HTML table in JavaScript. Never evaluate external code.
  const header=raw.match(/<thead>(.*?)<\/thead>/s)?.[1].replace(/<[^>]+>|\s/g,'');
  if(header!=='日期期间申购（亿份）期间赎回（亿份）期末总份额（亿份）期末净资产（亿元）净资产变动率')throw Error('份额单位异常');
  const body=raw.match(/<tbody>(.*?)<\/tbody>/s)?.[1]??'';
  const values=[...body.matchAll(/<tr>(.*?)<\/tr>/gs)].slice(0,4).map(row=>{
    const [end,...numbers]=[...row[1].matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(cell=>cell[1].trim());
    if(!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(end)||end>=asOf||numbers.length!==5||
      !numbers.slice(0,4).every(n=>/^\d+(?:\.\d+)?$/.test(n)))throw Error('季度记录异常');
    const [buy,redeem,units,assets]=numbers.map(Number);
    return {end,buy,redeem,net:round(buy-redeem),units,assets};
  });
  if(!values.length||values.some((q,i)=>i>0&&q.end>=values[i-1].end))throw Error('季度顺序异常');
  return values;
}
export async function getOffMarket(db:DatabaseSync):Promise<OffMarket>{
  const key='public-feeders-v1';
  const saved=db.prepare('SELECT body FROM cross_data WHERE k=?').get(key);
  const prior:OffMarket|null=saved?JSON.parse(String(saved.body)):null;
  if(prior&&Date.now()-Date.parse(prior.at)<(prior.issues.length?300000:21600000))return prior;
  const results=await Promise.allSettled(sample.map(async([code,name])=>{
    const url='https://fundf10.eastmoney.com/gmbd_'+code+'.html';
    const res=await fetch('https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=gmbd&mode=0&code='+code+'&rt='+Math.random(),
      {headers:{Referer:url},signal:AbortSignal.timeout(11000),redirect:'error'});
    if(!res.ok)throw Error('HTTP '+res.status);
    return {code,name,url,quarters:parseQuarterly(await res.text(),new Date().toISOString().slice(0,10))};
  }));
  const at=new Date().toISOString();
  const data={at,funds:results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]),
    issues:results.flatMap((r,i)=>r.status==='rejected'?[sample[i][0]+' UNAVAILABLE · '+(/^(HTTP \d{3}|季度|份额)/.test(r.reason.message)?r.reason.message:'请求失败')]:[])};
  db.prepare('INSERT OR REPLACE INTO cross_data VALUES(?,?,?)').run(key,at.slice(0,10),JSON.stringify(data));
  return data;
}
