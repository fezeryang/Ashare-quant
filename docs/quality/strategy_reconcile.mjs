// Independently reconcile exported trades with raw daily exchange references.
import {DatabaseSync} from 'node:sqlite';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const window=Number(process.argv[2]||60),hold=Number(process.argv[3]||3);
const db=new DatabaseSync('data/strategy-lab.sqlite',{readOnly:true});
const config={window,hold,cost:8,sellExtra:5};
const response=await fetch('http://127.0.0.1:3014/api/strategy/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(config)});
const data=await response.json();
assert.equal(response.status,200,data.error);
const relevant=new Set(data.ranges.flatMap(r=>r.curves.flatMap(c=>c.points.flatMap(p=>p.trades.map(t=>t.symbol)))));
const bars=new Map();
for(const d of data.calendar){
  const {body}=db.prepare('SELECT body FROM sessions WHERE day=?').get(d);
  const rows=JSON.parse(gunzipSync(body).toString()).rows;
  bars.set(d,new Map(rows.filter(r=>relevant.has(r.symbol)).map(r=>[r.symbol,r])));
}
let checks=0,sales=0,events=0;
function close(x,y){checks++;assert.ok(Math.abs(x-y)<1e-8,[x,y])}
for(const range of data.ranges)for(const curve of range.curves){
  let cash=1;
  const book=new Map();
  for(const [i,p] of curve.points.entries()){
    const today=bars.get(p.date);
    for(const tx of p.trades){
      events++;
      const bar=today.get(tx.symbol);
      if(tx.action==='买入'){
        assert.ok(!book.has(tx.symbol)&&bar.open<bar.upper);
        assert.equal(curve.points[i-1].date,tx.signal);
        assert.ok(curve.points[i-1].signals.picks.some(s=>s.symbol===tx.symbol));
        close(tx.price,bar.open);close(tx.fees,tx.value*config.cost/1e4);
        cash-=tx.value+tx.fees;
        book.set(tx.symbol,{cost:tx.value+tx.fees,amount:tx.value,i});
      }else if(tx.action==='卖出'){
        sales++;
        assert.ok(book.has(tx.symbol)&&bar.open>bar.lower);
        const buy=book.get(tx.symbol);
        assert.ok(i-buy.i>=config.hold);
        const raw=curve.points.slice(buy.i,i+1).map(q=>bars.get(q.date).get(tx.symbol)).filter(Boolean);
        const rebase=raw.slice(1).reduce((f,row,j)=>f*raw[j].close/row.preClose,1);
        const gross=buy.amount*bar.open/raw[0].open*rebase;
        close(gross,tx.value);close(tx.fees,gross*(config.cost+config.sellExtra)/1e4);
        cash+=gross-tx.fees;close(tx.result,100*((gross-tx.fees)/buy.cost-1));
        book.delete(tx.symbol);
      }
    }
    let equity=cash;
    for(const [symbol,buy] of book){
      const daily=curve.points.slice(buy.i,i+1).map(q=>bars.get(q.date).get(symbol)).filter(Boolean);
      const gain=daily.reduce((f,row,j)=>f*(row.close/(j?row.preClose:row.open)),1);
      equity+=buy.amount*gain;
    }
    close(cash,p.cash);close(equity,p.nav);assert.equal(book.size,p.positions.length);assert.ok(cash>=-1e-10);
  }
}
db.close();
console.log(JSON.stringify({checks,sales,events,config,start:data.calendar[0],end:data.calendar.at(-1),fingerprint:data.fingerprint,
  results:data.ranges[0].curves.map(c=>[c.id,c.net.toFixed(3),c.drawdown.toFixed(3),c.closed,c.incomplete])}));
