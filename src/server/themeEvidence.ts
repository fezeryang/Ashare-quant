import type {ThemeStudy} from '../core/strategyThemes.ts';
import type {SourceRow} from '../core/strategyResearch.ts';

export function freezeStudy(study:ThemeStudy,focus:string|null,theme:string|undefined,movers:string[]=[]){
  const tracks=study.baskets;
  const chosen=theme?tracks.find(b=>b.id===theme):tracks.find(b=>b.sectors.includes(focus??''));
  if(theme&&!chosen)throw Error('所选题材的五日数据缺失，请同步后重试。');
  const priority=[...new Set([...(chosen?[chosen]:[]),...tracks.slice(0,5),...tracks.slice(-2)])];
  const ids=priority.map(b=>b.id);
  const stocks=[...new Set(priority.flatMap(b=>{
    const d=b.days.at(-1)!;
    return [d.top,...b.leaders.filter(x=>x.track.at(-1)?.cashRank===1).map(x=>x.symbol),
      ...b.leaders.filter(x=>x.track.some(t=>t?.rank===1)).map(x=>x.symbol)];
  }))];
  const featured=[...new Set([...(chosen?[chosen.days.at(-1)!.top]:[]),...priority.map(b=>b.days.at(-1)!.top),...movers,...stocks])];
  const accounts=[...study.accounts].sort((a,b)=>{
    const rank=(x:typeof a)=>x.industry===focus?-2:featured.includes(x.symbol)?featured.indexOf(x.symbol):1000;
    return rank(a)-rank(b);
  }).slice(0,18);
  // Compact local references stay fixed in the archived evidence and views.
  const events=study.events;
  const selected=([['公告',10],['政策',5],['新闻',10],['统计',3]] as const).flatMap(([kind,count])=>{
    const matches=events.filter(x=>x.kind===kind);
    const score=(x:typeof matches[number])=>
      (chosen&&x.themes.includes(chosen.id)?12:0)+(x.themes.some(t=>ids.includes(t))?3:0)+
      (x.symbol&&movers.includes(x.symbol)?3:0)+
      (x.symbol&&accounts.some(a=>a.symbol===x.symbol)?4:0)+(x.excerpt&&x.symbol?4:0)+
      (x.flag==='反证待核'||x.flag==='业务线索'?2:x.flag==='行情复述'?-3:0);
    const ordered=[...matches].sort((a,b)=>score(b)-score(a));
    return [...new Set([...(kind==='新闻'?matches.slice(0,2):[]),...ordered])].slice(0,count);
  });
  const serial=new Map<string,number>();
  const compact=selected.map(x=>{
    const category=x.id[0];
    const number=(serial.get(category)??0)+1;
    serial.set(category,number);
    return {...x,id:category+number};
  });
  const sources:SourceRow[]=tracks.map(b=>({
    id:b.id,label:b.name,source:'Tushare daily · 行业代理组合',available:study.received??undefined,
    details:b.sectors.join('、')+'。每日等权涨幅% / 题材排名 / 上涨数与样本数 / 成交亿 / 涨幅第一 / 成交第一\n'+
      b.days.map(d=>[d.date,d.average,d.rank,d.advance+'/'+d.count,d.amount,d.lead,d.cash].join(' / ')).join('\n')+
      (ids.includes(b.id)?'\n代表证券五日涨幅排名（从早到晚）及最后一日成交额（亿）\n'+b.leaders.map(x=>
        x.name+' '+x.symbol+' '+x.track.map(t=>t?.rank??'缺').join('→')+' · '+(x.track.at(-1)?.amount??'缺')).join('\n'):'')
  }));
  for(const f of accounts)sources.push({
    id:f.id,label:f.name+' · '+f.report,source:f.source,available:f.available,published:f.disclosed,
    details:f.symbol+' '+f.name+' '+f.industry+' 披露 '+f.disclosed+' 修订 '+(f.revised??'无记录')+' 同期 '+(f.priorReport??'缺')+
      '\n'+f.metrics.map(m=>m.name+' 本期元 '+(m.current??'缺')+' 同期元 '+(m.prior??'缺')+' 同比% '+(m.yoy?.toFixed(2)??'不可比')).join('\n')
  });
  compact.forEach(x=>sources.push({
    id:x.id,label:x.kind+' · '+(x.symbol??x.source),source:x.source,available:x.available,published:x.published,url:x.url,hash:x.hash,
    details:[x.title,x.basis,x.flag,x.excerpt??'仅标题'].join(' · ')
  }));
  const industryEvidence=(study.industryEvidence??[]).filter(v=>ids.includes(v.theme)||featured.includes(v.symbol))
    .sort((a,b)=>Number(b.theme===chosen?.id)-Number(a.theme===chosen?.id)||Number(b.kind==='反证待核')-Number(a.kind==='反证待核')).slice(0,12);
  industryEvidence.forEach((e,i)=>sources.push({
    id:'R'+(i+1),label:e.name+' · '+e.kind,available:e.available,published:e.published,hash:e.hash,url:e.url,
    source:e.sales?'Tushare fina_mainbz · 产品分项':'巨潮资讯 · PDF 第 '+e.page+' 页',
    details:[e.symbol,e.theme,e.term,e.title,e.sales?e.period+' 报告期产品收入 '+e.sales+' 元，不代表题材收入占比或历史已知敞口':e.excerpt].join(' · '),
  }));
  return {sources,study:{...study,events:compact,accounts,industryEvidence},theme:chosen?.id,coverage:{
    financial:study.accounts.length,monitored:study.monitored.length,events:study.events.length,
    notices:study.events.filter(x=>x.symbol).length,pdf:study.events.filter(x=>x.symbol&&x.excerpt).length,
  }};
}

export const supplement=`
R 类给出产品名命中与公告候选。区分产品收入、业务线索和反证，禁止把匹配结果等同于已核实的题材占比或盈利贡献。提及 R 类事实必须引用对应来源。
新增独立的第六项「题材与催化」，与前五项放在同一个 findings 数组，最终必须恰好六项。所有引用使用材料的原始 id，保持大小写。该项要求逐项核对：
1. T 仅为按当前行业编制的候选组合。比较两组五日排名、上涨比例、涨幅第一与成交第一是否换位、持续性或冲突。若指定题材，必须优先核对并引用指定 T。不能将行业映射当作公司参与具体项目的证据。
2. 对照 F 财报的报告期、同比、经营净现金流与归母净利润，亏损或负基期不能计算增长率。用 A 公告标题或有页码的节选核实业务线索，未阅读全文必须说明。政策 P、统计 B、新闻 N 分开，逐项说明是否支持题材，弱相关或无关必须明确写不能支持，不可硬套。按发布和获取时间区分行情之前与之后，任何后续材料只能用于跟踪，严禁用作对过往涨跌的因果归因。
3. 第六项 judgment 约350至550字，evidence 对 T、F、A、P、N 每个有提供的类别至少引用一个准确编号，必要时以反证或排除不相关材料的方式引用。每项提及的完整证券代码必须出现在该项所引原始证据中，避免无必要的代码。不得自行编造证券代码、公告或数值。避免以成交额臆测资金意图。只核查与判断相关的代表样本，避免穷举，控制推理篇幅，确保留足输出 JSON 的空间。第二轮仍需返回完整六项和 review。`;
