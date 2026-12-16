import {LeaderClose} from './LeaderClose';
import type {MarketSectorStructureSnapshot} from '../../domain/types';
import React,{useState,useEffect,useRef} from 'react';
import {RefreshCw,ChevronDown,Sparkles,ArrowUpRight,Radio} from 'lucide-react';
import {supplementary,discussion} from '../../core/leaderPulse';
import type {Pulse,PulseStock,PulseGroup,PulseView,LeaderReport,Callout} from '../../core/leaderPulse';
import {Fold,color,pct,time} from './StrategyCharts';
import './leaderDesk.css';

const api='/api/market-structure/leaders';
const fmt=(n:number|null|undefined,unit='')=>n==null?'—':n.toFixed(2)+unit;
const clock=(x:string)=>time(x).split(' ').at(-1);
const rank=(n?:number|null)=>n?'#'+n:'—';
const cash=(n:number|null)=><span style={{color:color(n)}}>{n==null?'—':(n>0?'+':'')+fmt(n)}</span>;
const rate=(n:number)=><strong style={{color:color(n)}}>{pct(n)}</strong>;
const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
const views=['人气','成交额','涨幅','此前连板','量倍'];
function byMode(mode:string){
  const score=(s:PulseStock)=>mode==='人气'?-(s.attention??9999):mode==='此前连板'?s.board??0:
    mode==='涨幅'?s.pct:mode==='量倍'?s.relative??0:s.amount;
  return (a:PulseStock,b:PulseStock)=>score(b)-score(a)||a.amountRank-b.amountRank;
}
function Shift({s}:{s:PulseStock}){
  if(!s.priorRank||!s.attention)return null;
  const diff=s.priorRank-s.attention;
  return <small style={{color:color(diff)}} title={'上次第 '+s.priorRank+' 名'}>{diff?(diff>0?'↑':'↓')+Math.abs(diff):'·'}</small>;
}
function Meter({value,total,fill='var(--accent)'}:{value:number;total:number;fill?:string}){
  return <span className="ld-meter"><i style={{width:Math.min(100,total>0?100*value/total:0)+'%',background:fill}}/></span>;
}
function Breadth({g}:{g:PulseGroup}){
  return <span className="ld-breadth" title={'上涨 '+g.up+' 平盘 '+(g.count-g.up-g.down)+' 下跌 '+g.down}>
    <i style={{width:100*g.up/g.count+'%'}}/><i style={{width:100*g.down/g.count+'%'}}/></span>;
}
function StockChart({stock:s,date}:{stock:PulseStock;date:string}){
  const data=[...s.path,{date,pct:s.pct,vol:s.vol,amount:s.amount}];
  const max=Math.max(1,...data.map(d=>d.vol));
  return <div className="ld-volume" role="img" aria-label="每日成交量，单位万手">
    {data.map((d,i)=><div key={d.date} title={d.date+'　'+fmt(d.vol,' 万手')+'　'+fmt(d.amount,' 亿')+'　'+pct(d.pct)}>
      <span>{fmt(d.vol)}</span><i><i style={{height:(d.vol/max*100)+'%',background:color(d.pct),opacity:i===data.length-1?1:.58}}/></i>
      <small>{d.date.slice(5)}</small>
    </div>)}
  </div>;
}
function StockDetail({s,b,g,open,turn}:{turn?:number|null;s:PulseStock;b:Pulse;g:PulseGroup;open:(s:string)=>void}){
  const q=s.book,bid=q&&sum(q.bids),ask=q&&sum(q.asks);
  const location=s.high===s.low?null:100*(s.price-s.low)/(s.high-s.low);
  return <div className="st-box ld-profile">
    <div className="ld-title"><div><b>{s.name}</b>　<small>{s.symbol} · {s.industry}</small></div>
      <button onClick={()=>open(s.symbol)}>行情 <ArrowUpRight size={13}/></button></div>
    <div className="ld-content">
      <div className="ld-price"><b>{fmt(s.price)}</b>{rate(s.pct)}<small>距最高 {pct((s.price/s.high-1)*100)} · {clock(s.at)}</small></div>
      <div className="ld-range"><span>{fmt(s.low)}</span><i>{location!=null&&<i style={{left:location+'%'}}/>}</i><span>{fmt(s.high)}</span></div>
      {s.limits&&<div className="ld-line"><small>当日限价</small><span style={{color:color(-1)}}>跌 {fmt(s.limits.lower)}</span>
        <span style={{color:color(1)}}>涨 {fmt(s.limits.upper)}</span><small>开盘 {fmt(s.open)}</small></div>}
      <div className="ld-metrics">{[
        ['成交额',fmt(s.amount,' 亿')],['成交量',fmt(s.vol,' 万手')],[turn!=null?'自由流通换手':'换手率',fmt(turn??q?.turn,'%')],
        ['量 / 前五日均',fmt(s.relative,'×')],['行业成交占比',g.amount?fmt(100*s.amount/g.amount,'%'):'—'],['东财人气',rank(s.attention)]
      ].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
      <div className="ld-line"><span>成交量 · 万手</span><small>柱色随涨跌 · 末柱为当日累计</small></div>
      <StockChart stock={s} date={b.date}/>
      {q?<div className="ld-depth">
        <div className="ld-line"><span>五档挂单 · 万元</span><small>腾讯 {clock(q.at)} · 可撤单</small></div>
        <div className="ld-split"><b>买 {fmt(bid)}</b><b>卖 {fmt(ask)}</b></div>
        <Meter value={bid!} total={bid!+ask!} fill="var(--up)"/>
        <details><summary>查看各档金额</summary>{q.bids.map((x,i)=><div className="ld-line" key={i}><span>买 {i+1}　{fmt(x)}</span><span>{fmt(q.asks[i])}　卖 {i+1}</span></div>)}</details>
      </div>:<small>{b.source==='daily'?'收盘无可核验挂单，盘中五档见研究快照。':'五档快照不可用或未抽样'}</small>}
      <div className="ld-line"><small>{b.baseline.slice(5)} 主动净额</small><strong>{cash(s.net)} 亿</strong>
      <small>{b.baseline===b.date?'收盘连板':'此前连板'}</small><b>{s.board??'—'}</b></div>
    </div>
  </div>;
}

function EvidenceText({x}:{x:LeaderReport['sources'][number]}){
  return <div className="st-source"><small>{x.source} · {time(x.at)}　{x.url&&<a href={x.url} target="_blank" rel="noreferrer">原文 ↗</a>}</small><p>{x.text}</p></div>;
}
function Proof({report,refs}:{report:LeaderReport;refs:string[]}){
  const [id,set]=useState('');
  const x=report.sources.find(r=>r.id===id&&refs.includes(id));
  const rows=report.sources.filter(s=>refs.includes(s.id));
  return <details className="ld-proof"><summary>核查 {rows.length} 组证据</summary>
    <div className="st-tools">{rows.map(r=><button key={r.id} aria-pressed={id===r.id} onClick={()=>set(id===r.id?'':r.id)}>{r.id} · {r.label}</button>)}</div>
    {x&&<EvidenceText x={x}/>}</details>;
}
function Materials({report,stock}:{report:LeaderReport;stock?:PulseStock}){
  const [active,setActive]=useState('');
  const v=report.verdict;
  const cited=new Set(stock?v.stocks.find(x=>x.id===stock.id)?.refs??[]:
    [...v.refs,...v.stocks.flatMap(x=>x.refs),...v.groups.flatMap(x=>x.refs)]);
  const code=stock?.symbol.slice(0,6);
  const categories=[['F','财报'],['A','公告'],['N','个股新闻'],['H','讨论'],['Q','盘口']];
  if(!stock)categories.push(['政策','政策'],['新闻','相关快讯'],['统计','统计']);
  const rows=categories.map(([kind,label])=>{
    const items=report.sources.filter(x=>kind.length>1?x.id.startsWith('E')&&x.label.startsWith(kind+' · '):
      code?x.id.split('_')[0]===kind+code:x.id.startsWith(kind));
    return {kind,label,items,count:items.filter(x=>cited.has(x.id)).length};
  });
  const chosen=rows.find(x=>x.kind===active);
  return <div className="ld-materials">
    <div className="st-tools">
      <small>{stock?stock.name+' · 个股判断':'整份报告'}　引用 / 入模</small>
      {rows.map(({kind,label,items,count})=><button key={kind} disabled={!items.length}
        aria-pressed={active===kind} onClick={()=>setActive(active===kind?'':kind)}>
        {label} {items.length?count+' / '+items.length:'未入模'}
      </button>)}
    </div>
    {!!chosen?.items.length&&<div className="ld-evidence">
      <small>按材料编号统计，点击已选分类可收起。未引用的材料仅供核对，未入模不代表没有相关披露。</small>
      {chosen.items.map(x=><div key={x.id}><b>{x.label}</b>　<small>{x.id} · {cited.has(x.id)?'已引用':'已入模，未引用'}</small><EvidenceText x={x}/></div>)}
    </div>}
  </div>;
}
function explain(text:string,r:LeaderReport){
  return text.replace(/(G\d+|E\d+)/g,(id,pos)=>{
    const source=r.sources.find(x=>x.id===id);
    if(!source)return id;
    if(id.startsWith('E'))return source.source+'快讯（'+id+'）';
    return text.slice(pos+id.length).startsWith(source.label)?'':source.label;
  }).replace(/，不宜追(?=。|$)/g,'〔操作性措辞已隐藏〕');
}

function Compare({report,pick}:{report:LeaderReport;pick:(symbol:string)=>void}){
  const rows=report.verdict.stocks.map(note=>{
    const stock=report.board.stocks.find(s=>s.id===note.id)!;
    const g=report.board.groups.find(g=>g.id===stock.group)!;
    return {stock,g,note,sample:discussion(report,stock)};
  });
  const maxCash=Math.max(...rows.map(x=>x.stock.amount));
  const maxVol=Math.max(...rows.map(x=>x.stock.relative??0));
  const maxPosts=Math.max(...rows.map(x=>x.sample??0));
  const hasBook=rows.some(x=>x.stock.book);
  const maxNet=Math.max(.01,...rows.map(x=>Math.abs(x.stock.net??0)));
  return <div className="ld-comparison">
    <div className="ld-line"><b>入选个股 · 关注与成交对照</b><small>研究原始盘面 · 各列独立刻度 · 点击行回看量价</small></div>
    <div className="ld-compare ld-label">{['个股','V4 Pro 判断','人气','股吧样本','成交亿','量倍','行业上涨',hasBook?'五档买 / 卖':'主动净额亿'].map(k=><span key={k}>{k}</span>)}</div>
    {rows.map(({stock:s,g,note,sample})=>{
      const buy=sum(s.book?.bids??[]),sell=sum(s.book?.asks??[]);
      return <button className="ld-compare st-row" key={s.id} onClick={()=>pick(s.symbol)}>
        <strong>{s.name}</strong><span>{note.state}</span><b>{rank(s.attention)}</b>
        <span>{sample??'—'}<Meter value={sample??0} total={maxPosts} fill="#669ce0"/></span>
        <span>{fmt(s.amount)}<Meter value={s.amount} total={maxCash}/></span>
        <span>{fmt(s.relative)}<Meter value={s.relative??0} total={maxVol}/></span>
        <span>{g.up}/{g.count}<Breadth g={g}/></span>
        {hasBook?<span title={'买 '+fmt(buy)+' / 卖 '+fmt(sell)+' 万元'}>{buy+sell?Math.round(buy/(buy+sell)*100)+'% 买':'—'}
          {buy+sell>0&&<span className="ld-split-meter"><Meter value={buy} total={buy+sell} fill="var(--up)"/></span>}</span>:<span>{cash(s.net)}
            <Meter value={Math.abs(s.net??0)} total={maxNet} fill={color(s.net)}/></span>}
      </button>;
    })}
    <small>成交排名按成交额计算，成交量另列于右侧个股卡。股吧仅统计近 24 小时首页可见标题条数，样本截断。{hasBook?'五档为瞬时挂单比例，不能代表成交或下一步操作。':report.board.baseline+' 主动净额取自 Tushare，缺失不填零。'}涨跌停、炸板为模型描述，需用当日限价及盘后记录复核。</small>
  </div>
}
function Note({note,report}:{note:Callout;report:LeaderReport}){
  return <div className="ld-note">
    <strong>{note.state}</strong><p>{explain(note.reason,report)}</p><small>反证与核查　{explain(note.counter,report)}</small>
    <Proof report={report} refs={note.refs}/>
  </div>;
}
function ReportBody({report:r,pick}:{report:LeaderReport;pick:(symbol:string)=>void}){
  const v=r.verdict,more=supplementary(r);
  return <Fold id="leadReview" title="V4 Pro · 龙头与参与意愿" note={time(r.board.quoteAt)+' 行情 · '+r.tokens.toLocaleString()+' tokens'}>
    <Materials report={r} key={r.id}/>
    <div className="ld-reasons">{[['市场结构',v.market],['场内参与',v.intent],['场外关注',v.outside]].map(([label,value])=>
      <div key={label}><strong>{label}</strong><p>{explain(value,r)}</p></div>)}</div>
    <div className="st-notice">下一步核查　{explain(v.verify,r)}</div>
    <Proof report={r} refs={v.refs}/>
    {more.length>0&&<div><small>补充核对 · 正文编号及提及公司的行情、讨论和挂单样本，未计入全局正式引用。媒体资金统计与 Tushare 主动净额口径不同。</small><Proof report={r} refs={more}/></div>}
    <Compare report={r} pick={pick}/>
    <div className="st-grid">
      {([v.stocks,v.groups] as const).map((list,i)=><div className="ld-notes" key={i}><b>{i?'板块扩散':'龙头与竞争者'} · {list.length}</b>
        {list.map(x=>{
          const s=r.board.stocks.find(s=>s.id===x.id),g=r.board.groups.find(g=>g.id===(s?.group??x.id))!;
          return <details key={x.id}><summary><b>{s?.name??g.industry}</b><span>{x.state}</span>{rate(s?.pct??g.avg)}<ChevronDown size={14}/></summary>
            <Note note={x} report={r}/>
            <button onClick={()=>pick(s?.symbol??g.mostTraded)}>查看研究时点量价 ↑</button>
          </details>
        })}
      </div>)}
    </div>
    <small>第二轮复核　{explain(v.review,r)}</small>
    <details><summary>当次入模材料 · {r.sources.length} 组</summary>
      <small>材料截至 {time(r.inputAt)} · 归档 {time(r.at)} · SHA-256 {r.hash}</small>
      <Proof report={r} refs={r.sources.map(x=>x.id)}/>
    </details>
  </Fold>;
}

function AttentionHistory({b,stock,reports}:{b:Pulse;stock?:PulseStock;reports:LeaderReport[]}){
  // A quote date and a popularity sampling date can differ after the close or over a holiday.
  const stamp=(at:string)=>Date.parse(at);
  const day=(at:string)=>new Date(stamp(at)+8*3600000).toISOString().slice(0,10);
  const cutoff=b.hotAt??b.asOf;
  const samples=new Map<number,{at:string;label:string;position?:number|null}>();
  const observe=(board:Pulse,label:string)=>{
    const at=board.hotAt;
    if(!at||day(at)!==day(cutoff)||stamp(at)>stamp(cutoff))return;
    const row=board.stocks.find(x=>x.symbol===stock?.symbol);
    samples.set(stamp(at),{at,label,position:row?.attention});
  };
  for(const report of reports)observe(report.board,'报告快照');
  if(b.priorAt&&day(b.priorAt)===day(cutoff)&&stamp(b.priorAt)<stamp(cutoff)&&!samples.has(stamp(b.priorAt))){
    samples.set(stamp(b.priorAt),{at:b.priorAt,label:'上次采集',position:stock?.priorRank});
  }
  observe(b,'所选盘面');
  const points=[...samples.values()].sort((a,c)=>stamp(a.at)-stamp(c.at));
  const end=Math.ceil(Math.max(10,...points.map(x=>x.position??0))/10)*10;
  const previous=stock?.priorRank,current=stock?.attention;
  const diff=previous&&current?previous-current:null;
  return <details className="ld-attention">
    <summary><b>人气口径</b> · 东方财富前 100 名　{stock&&<>{stock.name} {rank(current)}　{diff==null?'无可比名次':diff===0?'较上次持平':(diff>0?'较上次上升 ':'较上次下降 ')+Math.abs(diff)+' 位'}　</>}采样对照</summary>
    <div className="ld-attention-grid">
      <div>
        <strong>名次从哪里来</strong>
        <p>直接采用东方财富个股人气榜返回的名次（rk），按证券代码匹配本批有效行情。平台未在此接口提供算法权重。本系统和 AI 不重新打分。</p>
        <p>行业「入榜」为该行业匹配到前百的证券家数。人气反映平台关注度，不能据此推算成交、场外资金或买卖意愿。</p>
        <small>本机获取 {b.hotAt?time(b.hotAt)+' · 匹配 '+b.coverage+'/100':'失败'}。榜单箭头对比{b.priorAt?time(b.priorAt):'上一次采集'}，仅两次均有名次时计算。</small>
      </div>
      <div>
        <strong>{stock?stock.name+' · '+stock.symbol:'请选择个股'}　{day(cutoff)} 人气快照</strong>
        {stock&&points.length>0?<div className="ld-ranks" aria-label="东财前百名次对照">
          <div><small>采集时间</small><small>来源</small><span><small>第 {end} 名</small><small>第 1 名</small></span><small>名次</small></div>
          {points.map(x=><div key={x.at} data-at={x.at}>
            <time dateTime={x.at}>{clock(x.at)}</time><small>{x.label}</small>
            <span className="ld-rank-track">{x.position!=null&&<i style={{left:(end-x.position)*100/(end-1)+'%'}}/>}</span>
            <b>{rank(x.position)}</b>
          </div>)}
        </div>:<p>暂无可展示的人气采样。</p>}
        <small>仅列所选时点及之前的同日人气快照，按采集时间去重，未连续跟踪。— 表示未入前百或未匹配，具体名次未知。</small>
      </div>
    </div>
  </details>;
}

function Dashboard({b,report,reports,chooseArchive,open,request,busy,initial,turns,after}:{b:Pulse;reports:LeaderReport[];turns?:Map<string,number|null>;after?:React.ReactNode;initial:string;report?:LeaderReport;
  chooseArchive:(s:string)=>void;open:(s:string)=>void;request:(s?:string)=>void;busy:boolean}){
  const [reviewOnly,limit]=useState(false);
  const [mode,order]=useState(b.hotAt?'人气':'成交额'),[industry,filter]=useState(''),[code,pick]=useState(initial),[q,query]=useState('');
  const [byGroup,sort]=useState(b.hotAt?'人气入榜':'成交额');
  const list=useRef<HTMLDivElement>(null);
  const chart=useRef<HTMLDivElement>(null);
  const v=report?.verdict,rb=report?.board;
  const leader=rb?.stocks.find(x=>x.id===v?.leader),sector=rb?.groups.find(x=>x.id===v?.sector);
  const shortState=(name:string,state:string)=>state.startsWith(name)?state.slice(name.length):state;
  const rows=b.stocks.filter(x=>(!reviewOnly||v?.stocks.some(y=>y.id===x.id))&&(!industry||industry===x.industry)&&
    (x.symbol+x.name+x.industry).includes(q.trim().toUpperCase())).sort(byMode(mode));
  const stock=rows.find(x=>x.symbol===code)??rows[0];
  const selectedGroup=b.groups.find(g=>g.id===stock?.group);
  const score=(g:PulseGroup)=>byGroup==='成交额'?g.amount:byGroup==='人气入榜'?g.hot:byGroup==='上涨比例'?g.up/g.count:g.avg;
  const groups=[...b.groups].sort((a,b)=>score(b)-score(a)||b.amount-a.amount);
  const same=report?.board.id===b.id;
  const hottest=b.stocks.find(s=>s.attention===1);
  const mostTraded=b.stocks.find(s=>s.amountRank===1);
  const largestGroup=b.groups[0]; // groups are ordered by traded amount before any UI sort
  const liveLead=b.stocks.find(s=>s.symbol===leader?.symbol);
  const calls=new Map(v?.stocks.map(x=>[x.id,x]));
  const sectorCalls=new Map(v?.groups.map(x=>[rb?.groups.find(g=>g.id===x.id)?.industry,x]));
  const groupCall=sectorCalls.get(stock?.industry);
  const call=report?.verdict.stocks.find(s=>s.id===stock?.id);
  useEffect(()=>{
    const box=list.current;
    if(!code)box?.scrollTo(0,0);
    if(code&&box){
      const el=box.querySelector<HTMLElement>('[aria-pressed=true]');
      if(el){
        const offset=el.getBoundingClientRect().top-box.getBoundingClientRect().top;
        if(offset<32||offset+el.clientHeight>box.clientHeight)box.scrollTop+=offset-36;
      }
    }
  },[code,industry,mode,q,reviewOnly]);
  function select(symbol=''){
    limit(false);query('');filter('');pick(symbol);list.current?.scrollTo(0,0);
  }
  return <>
    <div className="ld-leads" aria-label="行情榜首">
      <button disabled={!hottest} onClick={()=>{order('人气');select(hottest?.symbol)}}>
        <small>东财人气第一</small>{hottest?<><b>{hottest.name}</b>{rate(hottest.pct)}<span>{fmt(hottest.amount)} 亿</span></>:'未匹配'}
      </button>
      <button disabled={!mostTraded} onClick={()=>{order('成交额');select(mostTraded?.symbol)}}>
        <small>个股成交额第一</small>{mostTraded?<><b>{mostTraded.name}</b>{rate(mostTraded.pct)}<span>{fmt(mostTraded.amount)} 亿</span></>:'未匹配'}
      </button>
      <button disabled={!largestGroup} onClick={()=>{sort('成交额');order('成交额');select();filter(largestGroup.industry)}}>
        <small>行业成交额第一</small>{largestGroup?<><b>{largestGroup.industry}</b>{rate(largestGroup.avg)}<span>{fmt(largestGroup.amount)} 亿</span></>:'未匹配'}
      </button>
    </div>
    {report&&leader&&sector&&v&&<div className="ld-brief">
      <div className="ld-focus"><small>V4 PRO　{report.board.source==='daily'?'收盘':'盘中'}首要观察 · {report.board.date.slice(5)} {clock(report.board.quoteAt)}</small>
        <button onClick={()=>{if(liveLead)select(liveLead.symbol);else chooseArchive(leader.symbol)}}>{leader.name}<ArrowUpRight size={16}/></button>
        <strong>{v.stocks.find(x=>x.id===leader.id)?.state}</strong>
        <div>{sector.industry}　{shortState(sector.industry,v.groups.find(x=>x.id===sector.id)?.state??'')}</div>
        {leader.attention&&<small>东财人气　研究时 {rank(leader.attention)}{!same&&<> → 本次 {rank(liveLead?.attention)}</>}</small>}
      </div>
      <div><strong>场内参与意愿</strong><p>{explain(v.intent,report)}</p></div>
      <div><strong>场外关注与转化</strong>{rb?.hotAt&&<small>　人气采于 {clock(rb.hotAt)}</small>}<p>{explain(v.outside,report)}</p></div>
      <small>{same?'与表格同一批行情':'表格已更新 · 判断仅对应研究时点'}　材料截至 {time(report.inputAt)} · 报告生成 {time(report.at)}　无法直接观测待入场资金或个人动机。　
        <button onClick={()=>chooseArchive(leader.symbol)}>回看原始盘面</button> <button onClick={()=>chart.current?.scrollIntoView()}>完整研判与反证 ↓</button></small>
    </div>}
    {report&&<div className="ld-tags"><small>AI 行业研判 · {clock(report.board.quoteAt)}</small>
      {v?.groups.map(x=>{
        const g=rb?.groups.find(g=>g.id===x.id);
        return g&&<button key={x.id} title={x.reason} aria-pressed={industry===g.industry} onClick={()=>{select();if(industry!==g.industry)filter(g.industry)}}>
          <b>{g.industry}</b>{shortState(g.industry,x.state)}</button>;
      })}</div>}
    <AttentionHistory b={b} stock={stock} reports={reports}/>
    <div className="ld-lists">
      <div className="st-box ld-primary">
        <div className="ld-title"><b>热门个股</b><input value={q} aria-label="筛选龙头候选" onChange={e=>{query(e.target.value);pick('')}} placeholder="名称、代码、行业"/></div>
        <div className="st-tools">{views.map(m=><button key={m} aria-pressed={m===mode} onClick={()=>{order(m);pick('')}}>{m==='此前连板'&&b.date===b.baseline?'收盘连板':m}</button>)}
          {report&&<button aria-pressed={reviewOnly} onClick={()=>{limit(!reviewOnly);filter('');query('');pick('')}}>仅已研判</button>}
          {industry&&<button onClick={()=>select()}>清除 {industry} ×</button>}
        </div>
        <div className="ld-scroll" ref={list}>
          <div className="ld-row ld-label"><span>股票 / 行业</span><span>人气</span><span>涨跌</span><span>成交亿</span><span>量倍</span><span>{b.date===b.baseline?'连板':'此前板'}</span></div>
          {rows.map(x=><button key={x.symbol} className="ld-row st-row" aria-pressed={x===stock} onClick={()=>pick(x.symbol)}>
            <span><strong>{x.name}</strong><small>{x.industry}{calls.has(x.id)&&<em title={calls.get(x.id)?.state}> AI</em>}</small></span>
            <span>{rank(x.attention)} <Shift s={x}/></span>{rate(x.pct)}
            <span>{fmt(x.amount)}<Meter value={x.amount} total={b.stocks[0].amount}/></span>
            <span>{fmt(x.relative)}</span><span>{x.board??'—'}</span>
          </button>)}
          {!rows.length&&<p>当前候选无匹配项。</p>}
        </div>
        <small className="ld-foot">量倍按前五日全天均量计算 · 连板截至 {b.baseline} · {rows.length} 只候选</small>
      </div>
      <div className="st-box ld-groups">
        <div className="ld-title"><b>龙头板块候选</b><select value={byGroup} aria-label="龙头行业排序" onChange={e=>sort(e.target.value)}>
          {['人气入榜','成交额','涨幅','上涨比例'].map(m=><option key={m}>{m}</option>)}</select></div>
        <div className="ld-scroll">
          <div className="ld-gr ld-label"><span>行业 / 上涨</span><span>入榜</span><span>均涨幅</span><span>成交亿</span></div>
          {groups.map(g=><button key={g.id} className="ld-gr st-row" aria-pressed={industry===g.industry}
            title={g.industry+' · 占市场 '+g.share+'% · '+b.baseline+' 主动净额 '+fmt(g.net)+' 亿，覆盖 '+g.netCount+' 家'}
            onClick={()=>{select();filter(industry===g.industry?'':g.industry)}}>
            <span><strong>{g.industry}</strong> <small>{g.up}/{g.count}</small>{sectorCalls.has(g.industry)&&<em title={sectorCalls.get(g.industry)?.state}> AI</em>}<Breadth g={g}/></span>
            <b>{b.hotAt?g.hot:'—'}</b>{rate(g.avg)}<span>{fmt(g.amount)}</span>
          </button>)}
        </div>
        <small className="ld-foot">东财前百家数 · 红涨绿跌 · 点行业联动左表</small>
      </div>
      {stock&&selectedGroup?<StockDetail s={stock} g={selectedGroup} b={b} open={open} turn={turns?.get(stock.symbol)}/>:<div className="st-box ld-content">请选择个股</div>}
    </div>
    {stock&&selectedGroup&&<div className="ld-selection">
      <div className="ld-line"><b>{stock.name} · 个股与行业对照</b><button disabled={busy} onClick={()=>request(stock.symbol)}>两轮研究此股 · 计费</button></div>
      <div className="ld-line"><span>{stock.industry} 成交 {fmt(selectedGroup.amount)} 亿　上涨 {selectedGroup.up}/{selectedGroup.count}　{stock.name} 成交排名 #{stock.sectorRank}</span>
        <span>{b.baseline} 行业主动净额 {cash(selectedGroup.net)} 亿 · 覆盖 {selectedGroup.netCount} 家</span></div>
      {report&&<small>行情 {time(report.board.quoteAt)} · 材料截至 {time(report.inputAt)} · V4 Pro 报告生成 {time(report.at)}</small>}
      {report&&call&&<Materials report={report} stock={stock} key={report.id+stock.id}/>}
      <div className="st-grid st-equal">
      {call&&report?<Note note={call} report={report}/>:
        <small>该股尚无本份报告的独立判断。表格按观测指标排序。</small>}
      {groupCall&&report&&<Note note={groupCall} report={report}/>}
      </div>
    </div>}
    {after}
    <div ref={chart}>{report&&<ReportBody report={report} pick={chooseArchive}/>}</div>
  </>;
}

export function LeaderDesk({open,enabled,close}:{close:MarketSectorStructureSnapshot&{dataStatus?:string};open:(s:string)=>void;enabled:boolean}){
  const [age,update]=useState(Date.now());
  const [data,set]=useState<PulseView>(),[loading,wait]=useState(false),[error,fail]=useState('');
  const [archive,select]=useState(''),[focus,choose]=useState(''),[auto,tick]=useState(true),[version,reset]=useState(0);
  const anchor=useRef<HTMLDivElement>(null),reading=useRef(false);
  const report=archive?data?.reports.find(x=>x.id===archive):data?.reports.find(x=>x.board.date===data.board?.date);
  const earlier=data?.reports.find(r=>r.board.date===data.board?.date&&r.board.source==='rt_k');
  const closing=data?.reports.find(r=>r.board.date===data.board?.date&&r.board.source==='daily');
  const turnover=React.useMemo(()=>new Map([...close.marketTopLosers,...close.marketTopGainers,...close.allSectors.flatMap(g=>[...g.topGainers,...g.topLosers])].map(x=>[x.symbol,x.turnoverRatePct])),[close]);
  const board=archive?report?.board:data?.board;
  const load=async(refresh=false)=>{
    if(reading.current)return;
    reading.current=true;
    if(refresh)wait(true);
    try{
      const res=await fetch(api,refresh?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'refresh'})}:{});
      if(!res.ok)throw Error();
      const v:PulseView=await res.json();
      set(v);fail('');
      return v;
    }catch{fail('盘面读取失败，请稍后重试。')}finally{reading.current=false;wait(false)}
  };
  useEffect(()=>{
    let active=true;
    void load().then(v=>{if(active&&(!v?.board||Date.now()-Date.parse(v.board.asOf)>90000))void load(true)});
    return ()=>{active=false};
  },[]);
  useEffect(()=>{
    const refresh=()=>{
      if(document.hidden||archive||!auto||data?.phase)return;
      const sh=new Date(Date.now()+28800000),min=sh.getUTCHours()*60+sh.getUTCMinutes();
      if(sh.getUTCDay()%6&&(min>=571&&min<=692||min>=781&&min<=902))void load(true);
    };
    const timer=setInterval(refresh,90000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
  },[auto,archive,data?.phase]);
  useEffect(()=>{
    if(!data?.phase)return;
    const controller=new AbortController();
    const id=setInterval(async()=>{
      try{
        const res=await fetch(api+'?progress=1',{signal:controller.signal});
        if(!res.ok)throw Error();
        const {phase}=await res.json();
        if(!phase)await load();
        else set(old=>old&&{...old,phase});
      }catch{if(!controller.signal.aborted)fail('进度连接中断，正在重试。')}
    },4000);
    return ()=>{clearInterval(id);controller.abort()};
  },[data?.phase]);
  const request=async(symbol?:string)=>{
    if(!board||loading||archive||data?.phase)return;
    wait(true);fail('');
    try{
      const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'research',id:board.id,focus:symbol})});
      const v=await r.json();
      if(!r.ok){fail(v.error||'请求未启动');return}
      set(old=>old&&{...old,phase:v.phase,error:''});
    }catch{fail('研究请求中断，请重新读取进度。')}finally{wait(false)}
  };
  useEffect(()=>{const t=setInterval(()=>update(Date.now()),30000);return ()=>clearInterval(t)},[]);
  const stale=board&&age-Date.parse(board.quoteAt)>180000;
  const daily=board?.source==='daily';
  const aligned=daily&&close.tradeDate===board?.date;
  const toggle=(id:string,stock='')=>{select(id);choose(stock);reset(n=>n+1)};
  return <div ref={anchor} className="ld">
    <Fold id="leaderDesk" title="市场龙头" note={board?(archive?'研究快照 · ':daily?'日线收盘 · ':stale?'历史行情 · ':'行情快照 · ')+time(board.quoteAt)+'　上海':'读取行情与人气榜'}>
      <div className="st-tools ld-controls">
        {board&&<><Radio size={14}/><strong title={daily?'当日有效日线':('无报价、过期或未通过校验 '+(board.excluded??'未统计')+' 家')}>有效 {board.total} 家</strong><span style={{color:color(1)}}>涨 {board.up}</span><span style={{color:color(-1)}}>跌 {board.down}</span>
          <b>成交 {fmt(board.amount)} 亿</b><small>东财人气 {board.hotAt?time(board.hotAt).replace(/^\d+\//,''):'不可用'} · {board.coverage}/100</small></>}
        <select aria-label="龙头盘面版本" value={archive} onChange={e=>toggle(e.target.value)}>
          <option value="">最新盘面</option>
          {data?.reports.map(r=><option value={r.id} key={r.id}>{r.board.source==='daily'?'收盘':'盘中'} {r.board.date.slice(5)} · 研究 {clock(r.inputAt)}</option>)}
        </select>
        {!archive&&<><button aria-pressed={auto} onClick={()=>tick(!auto)}>{auto?'盘中 90 秒':'自动刷新已停'}</button>
          <button disabled={loading} onClick={()=>void load(true)}><RefreshCw size={13}/>{loading?'更新中':'更新盘面'}</button></>}
        {archive?<button className="st-primary" onClick={()=>toggle('')}>返回最新盘面</button>:
          <button className="st-primary" disabled={!enabled||!board||!!data?.phase||loading} onClick={()=>void request()}><Sparkles size={14}/>V4 Pro 两轮研判 · 计费</button>}
      </div>
      {!archive&&aligned&&close.dataStatus==='INCOMPLETE'&&<small className="st-warn">收盘覆盖不完整 · {close.coverageNote.split('。')[0]}。未覆盖证券不参与排名。</small>}
      {data?.phase&&<p role="status">{data.phase} · 进行中，以下保留此前归档</p>}
      {[error,data?.refreshError,data?.error,...board?.issues??[]].filter(Boolean).map(x=><small key={x} className="st-warn">{x}</small>)}
      {!board&&!error&&!data?.refreshError&&<small>正在核对盘面，首次载入需读取五日行情…</small>}
      {!report&&board&&<small>尚无经 V4 Pro 复核的龙头判断。下方展示成交与关注度事实，更新盘面不会调用模型。</small>}
      {board&&<Dashboard key={archive+focus+version} b={board} report={report} reports={data?.reports??[]} open={open} initial={focus}
        turns={!archive&&aligned?turnover:undefined}
        after={!archive&&daily&&earlier&&<LeaderClose close={board} intraday={earlier} review={closing}
          show={symbol=>{toggle(earlier.id,symbol);anchor.current?.scrollIntoView()}}/>}
        chooseArchive={symbol=>{if(report){toggle(report.id,symbol);anchor.current?.scrollIntoView()}}}
        request={request} busy={!enabled||!!archive||loading||!!data?.phase}/>}
      <details className="ld-method"><summary>统计口径、数据时点与覆盖范围</summary>
        {board&&<p>行情来自 Tushare {board.source}，本批采集结束于 {time(board.asOf)}。{!daily&&board.excluded!=null&&<>缺失、过期或未通过校验 {board.excluded} 家。</>}限价取同日 stk_limit 且核对最高最低价。排名仅覆盖有效且匹配行业的上市证券，含风险警示股。板块按当前行业等权，上涨率以有成交的股票为分母。个股池取各行业成交前三及涨幅首位、全市场成交前二十、涨幅前十五、人气前百和此前连板样本的并集。量倍为当日累计量除以前五个完整交易日平均量，盘中不能凭该指标认定缩量。成交额为已撮合交易的金额，不能视为净流入。收盘换手取同日 Tushare daily_basic 的自由流通换手率，仅用于最新盘面的同日已匹配证券，不追加入模。</p>}
        <p>东财人气榜为平台样本，时间为本机获取时点。箭头对比{board?.priorAt?time(board.priorAt):'上次采集'}的榜内名次。缺失用 — 表示。腾讯五档为人气前百等样本的公开快照，允许与行情相差 3 分钟，可能延迟。撤单和隐藏需求无法观测。主动净额取 Tushare moneyflow，涨停取 limit_list_d，均按所标日期。讨论数为股吧首页截断样本。材料更新不触发付费研究。页面列出最近三份研究快照，两轮均为同一模型，引用存在不等于语义完全准确。</p>
      </details>
    </Fold>
  </div>
}
