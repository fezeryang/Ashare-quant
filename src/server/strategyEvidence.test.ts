import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { radarAt, validateFindings } from './strategyEvidence.ts';
import { topics } from '../core/strategyResearch.ts';

test('strategy evidence requires five specific topics, matching citations and a countercase',()=>{
  const packet={sources:['M','I','D','G','L','S1','S2'].map(id=>({id,label:id==='S1'?'行业甲':'行业乙',details:'',source:''}))};
  const valid=topics.map((topic,i)=>({topic,evidence:['M',['D','S1','S1','G','L'][i]],
    judgment:'当日样本中领涨股与同业广度存在差异，当前只能观察到单日价格变化，不能推断后续走势，还需要更多交易日的同业成交数据。',
    counter:'样本可能不全',confirm:'跟踪次日扩散',invalidate:'同业涨幅回落',gap:'盘中数据缺失'}));
  assert.equal(validateFindings(valid,packet,'行业甲').length,5);
  for (const bad of [
    valid.slice(0,4),[...valid.slice(0,4),valid[2]],
    valid.map((x,i)=>i?x:{...x,evidence:['M','D','FAKE']}),
    valid.map((x,i)=>i?x:{...x,evidence:['D','D']}),
    valid.map((x,i)=>i?x:{...x,counter:'未引用 600519.SH'}),
    valid.map((x,i)=>i?x:{...x,counter:''}),
    valid.map((x,i)=>i?x:{...x,judgment:'强势'}),
    valid.map((x,i)=>i===3?{...x,evidence:['M','L']}:x)
  ])assert.throws(()=>validateFindings(bad,packet,'行业甲'));
  assert.throws(()=>validateFindings(valid,packet,'行业乙'));
});

test('strategy radar uses only versions available by snapshot time and excludes blocked and untrusted items',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE radar_items(source TEXT,url TEXT,version INTEGER,available TEXT,evidence TEXT)');
    const add=(url:string,title:string,version=1,available='2026-12-14T02:00:00Z',blocked=false)=>{
      const e={source:'yicai',url:'https://www.yicai.com/'+url,title,version,available,blocked,published:'2026-12-14T01:00:00Z'};
      db.prepare('INSERT INTO radar_items VALUES(?,?,?,?,?)').run(e.source,e.url,version,available,JSON.stringify(e));
    };
    add('1','汽车产量');add('1','汽车修订',2,'2026-12-15T02:00:00Z');add('2','汽车受限',1,undefined,true);
    add('3','汽车 DEEPSEEK_API_KEY');add('4','无关材料');add('5','汽车无效时点',1,'2026-12-14T00:00:00Z');
    const selected=radarAt(db,'2026-12-14T10:00:00Z',['汽车']);
    assert.deepEqual(selected.map(x=>x.details),['汽车产量']);
  }finally{db.close()}
});
