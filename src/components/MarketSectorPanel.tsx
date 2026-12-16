import React,{useEffect,useState} from 'react';
import {useAfterClose} from './MarketFeedStatus';
import {LeaderDesk} from './market-structure/LeaderDesk';
import {CrossDesk} from './market-structure/CrossDesk';
import {PullbackDesk} from './market-structure/PullbackDesk';
import {StrategyLab} from './market-structure/StrategyLab';
import {ChartSpline} from 'lucide-react';
import {ThemeLab} from './market-structure/ThemeLab';
import {baskets} from '../core/strategyThemes';
import {ChartNoAxesCombined,Network,Layers,ArrowDownUp,Sparkles,RefreshCw} from 'lucide-react';
import type {MarketSectorAiAnalysisRecord as Analysis, MarketSectorStructureSnapshot as Snapshot, SectorStructureItem as Sector, SectorConstituentMove as Move, ForecastPipelineStep} from '../domain/types';
import {frontRow,strategyModel,topics} from '../core/strategyResearch';
import {Benchmarks,Feedback,Fold,Matrix,Scatter,Stocks,Heat,pct,money,time,type StockActions} from './market-structure/StrategyCharts';
import {Section} from './market-structure/ResearchFinding';
import {Report} from './market-structure/StrategyReport';
import './market-structure/strategy.css';

const tabs=[
  ['overview','主线与龙头',ChartNoAxesCombined],
  ['themes','题材与催化',Network],
  ['sector-detail','板块与个股',Layers],
  ['market-movers','全市场领涨领跌榜',ArrowDownUp],
  ['ai-diagnosis','AI 深度诊断',Sparkles],
  ['backtest','独立回测',ChartSpline],
] as const;
export type MarketSectorSubTab=typeof tabs[number][0];
type Board=Snapshot & {dataStatus?:string};
type Props={
  requestedSubTab:MarketSectorSubTab;
  requestedSector?:string;
  deepseekConfigured:boolean;
  navigate:(view:MarketSectorSubTab,sector:string)=>void;
  actions:StockActions;
};
const defaultQuestion='哪些行业具备主线证据？比较价格、成交容量和连板梯队，检验龙头是否带动同行，复核追涨与抄底样本、双榜异动及其相反解释。';
const ratingQuestion='重点检验领涨与领跌榜。比较行业集中度、个股多日延续与放量分化，结合板块宽度、风险警示与公开消息，辨别个股异动与行业共振。';
const isST=(m:Move)=>/^S?\*?ST/i.test(m.name);

function Movers({s,actions,industry}:{s:Board;actions:StockActions;industry:(name:string)=>void}){
  const [q,filter]=useState(''),[exclude,toggle]=useState(false),[sort,set]=useState('rank');
  const [symbol,inspect]=useState('');
  const all=[...s.marketTopGainers,...s.marketTopLosers];
  const sortRows=(rows:Move[])=>rows.filter(x=>(!exclude||!isST(x))&&(x.name+x.symbol+x.industry).includes(q.trim().toUpperCase()))
    .sort((a,b)=>sort==='money'?b.turnoverCny-a.turnoverCny:sort==='vol'?(b.volExpansionRatio??-1)-(a.volExpansionRatio??-1):0);
  const top=sortRows(s.marketTopGainers),bottom=sortRows(s.marketTopLosers);
  const rows=[...top,...bottom],active=rows.find(x=>x.symbol===symbol)??rows[0];
  const pick=(m:Move)=>inspect(m.symbol);
  const max=Math.max(1,...all.map(x=>Math.abs(x.pctChg)));
  const n=all.filter(isST).length;
  const bins=[...new Set(rows.map(x=>x.industry))].map(name=>({
    name,up:top.filter(x=>x.industry===name).length,down:bottom.filter(x=>x.industry===name).length,
  })).sort((a,b)=>b.up+b.down-a.up-a.down);
  const peak=Math.max(1,...bins.flatMap(x=>[x.up,x.down]));
  return <>
    <div className="st-tools">
      <input value={q} aria-label="搜索榜单" placeholder="名称、代码或行业" onChange={e=>filter(e.target.value)}/>
      <select value={sort} aria-label="榜单排序" onChange={e=>set(e.target.value)}><option value="rank">涨跌幅排序</option><option value="money">成交额排序</option><option value="vol">相对量排序</option></select>
      <button aria-pressed={exclude} onClick={()=>toggle(!exclude)}>排除名称带 ST</button>
      <small>榜内筛选 {rows.length}/{all.length} · 各取最多 12 只，过滤后不补位。AI 分析原榜。</small>
    </div>
    {!!n&&<small className="st-warn">{n} 只名称带 ST 前缀，其中 {all.filter(x=>isST(x)&&x.stStatus==='NORMAL').length} 只状态字段为普通。请核实交易制度与证券状态。</small>}
    <Fold id="scatter" title="量价分布" note="点选气泡或榜单行查看明细">
      <div className="st-balance">
        <div className="st-map"><Scatter rows={rows} active={active} pick={pick}/></div>
        <div>
          <div className="st-tools"><strong>行业上榜家数</strong><small>领跌 ← 行业 → 领涨</small>{q&&<button onClick={()=>filter('')}>清除筛选</button>}</div>
          <div className="st-density">
            {bins.map(x=><button key={x.name} onClick={()=>filter(q===x.name?'':x.name)} aria-label={x.name+' 领跌 '+x.down+' 领涨 '+x.up}>
              <span>{x.down||'·'}</span><i style={{width:100*x.down/peak+'%'}}/><b>{x.name}</b><i style={{width:100*x.up/peak+'%'}}/><span>{x.up||'·'}</span>
            </button>)}
          </div>
        </div>
      </div>
      {active&&<div className="st-tools"><b>{active.name}　{active.symbol}</b><Heat n={active.pctChg}/><span>5 日 {pct(active.fiveDayPctChg)}</span><span>量比 {active.volExpansionRatio??'—'}×</span>
        <span>换手 {active.turnoverRatePct==null?'—':active.turnoverRatePct.toFixed(2)+'%'}</span><span>成交 {money(active.turnoverCny)} 亿</span>
        {s.allSectors.some(a=>a.industry===active.industry)&&<button onClick={()=>industry(active.industry)}>{active.industry} ↗</button>}
        <button onClick={()=>actions.open(active.symbol)}>查看行情 ↗</button></div>}
    </Fold>
    <div className="st-grid st-equal">{[top,bottom].map((side,i)=>{
      const counts=new Map<string,number>();side.forEach(x=>counts.set(x.industry,(counts.get(x.industry)??0)+1));
      return <Fold key={i} id={'board'+i} title={i?'领跌榜':'领涨榜'} note={side.length+' 只 · '+counts.size+' 个行业'}>
        <div className="st-tools">{[...counts].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([name,n])=><button key={name} onClick={()=>filter(q===name?'':name)}>{name} · {n}</button>)}</div>
        <Stocks rows={side} actions={actions} max={max} active={active} select={pick}/>
      </Fold>
    })}</div>
  </>
}

function Industry({s,detail,actions,open,diagnose}:{s:Sector;detail:boolean;actions:StockActions;open:()=>void;diagnose:()=>void}){
  const [chosen,choose]=useState('');
  const front=frontRow(s), rows=[...s.topGainers,...s.topLosers];
  const active=rows.find(x=>x.symbol===chosen)??rows[0];
  const pick=(x:Move)=>choose(x.symbol);
  return <div className="st-stack">
    <Fold id={detail?'deep':'leaders'} title={s.industry+' · 龙头候选'} note={'上涨 '+s.advancingCount+' / '+s.stockCount}>
      <div className="st-metrics">
        <div>行业等权<Heat n={s.avgPctChg}/></div><div>中位数<Heat n={s.medianPctChg}/></div>
        <div>成交额变化<Heat n={s.turnoverDeltaPct}/></div><div>涨停 / 炸板<b>{s.limitUpCount} / {s.brokenLimitUpCount}</b></div>
      </div>
      <div className="st-width" title="上涨、平盘、下跌">{[s.advancingCount,s.flatCount,s.decliningCount].map((v,i)=><i key={i} style={{flexGrow:v,background:['var(--up)','var(--muted)','var(--down)'][i]}}/>)}</div>
      <small>上涨 {s.advancingCount}　平盘 {s.flatCount}　下跌 {s.decliningCount}　·　成交 {money(s.totalTurnoverCny)} 亿</small>
      <Stocks rows={detail?s.topGainers:front} actions={actions} active={active} select={pick}/>
      {active&&<div className="st-tools st-detail"><strong>{active.name}</strong>5 日 {pct(active.fiveDayPctChg)}　换手 {active.turnoverRatePct==null?'—':active.turnoverRatePct.toFixed(2)+'%'}　连续涨停 {active.consecutiveLimitUps} 次 {active.isOneWordLimitUp?' · 一字涨停':''}
      <button onClick={()=>actions.open(active.symbol)}>行情 ↗</button></div>}
      <small>{detail?'行业两端各取最多 8 只，先看连续涨跌停数，再按涨跌幅排序。':'从行业前排取首位、次位、成交额与 3 日涨幅最高者及连板最多者，合并重复项。'}收盘数据无法证明谁先带动同行。</small>
      <div className="st-tools">{!detail&&<button onClick={open}>查看行业图谱 →</button>}<button onClick={diagnose}>研究该行业 →</button></div>
    </Fold>
    {detail&&<Fold id="other" title={s.industry+' · 下跌样本'} note="点选查看个股"><Stocks rows={s.topLosers} actions={actions}/></Fold>}
    {detail&&<Fold id="sectorVol" title="行业量价对照"><Scatter rows={rows} pick={pick} active={active}/></Fold>}
  </div>
}


function parseSseChunks(
  buffer: string,
  onEvent: (eventName: string, dataJson: string) => void,
): string {
  const parts = buffer.split('\n\n');
  const remainder = parts.pop() ?? '';
  for (const chunk of parts) {
    const lines = chunk.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join('\n'));
    }
  }
  return remainder;
}


export function MarketSectorPanel({requestedSubTab:tab,requestedSector:industry='',navigate,deepseekConfigured,actions}:Props){
  const [snapshot,setSnapshot]=useState<Board>(),[analyses,setAnalyses]=useState<Analysis[]>([]);
  const [id,select]=useState(''),[syncing,setSyncing]=useState(false),[error,setError]=useState('');
  const [aiRunning,setAiRunning]=useState(false),[aiError,setAiError]=useState(''),[liveSteps,setLiveSteps]=useState<ForecastPipelineStep[]>([]);
  const [liveElapsedMs,setLiveElapsedMs]=useState(0),[liveDetail,setLiveDetail]=useState('');
  const [question,setQuestion]=useState(defaultQuestion),[focusSectorName,focus]=useState<string|null>(null);
  const [blockedSignals,setBlockedSignals]=useState<string[]>([]);
  const [theme,setTheme]=useState('');
  const [latest,setLatest]=useState(true);
  const [compose,setCompose]=useState(false);
  const themes=tab==='themes';
  const detail=tab==='sector-detail', movers=tab==='market-movers', ai=tab==='ai-diagnosis';
  const load=async(sync=false)=>{
    setError('');setSyncing(true);
    try {
      const r=await fetch('/api/market-structure/'+(sync?'sync':'snapshot'),{method:sync?'POST':'GET'});
      const d=await r.json();
      if(!r.ok||!d.snapshot)throw Error(d.error||'无法读取行情');
      if(sync&&snapshot?.snapshotId===d.snapshot.snapshotId)setError('暂无更新，继续显示原收盘截面。');
      setSnapshot(d.snapshot);setAnalyses(d.analyses??[]);select('');
    } catch(e){setError(e instanceof Error?e.message:'行情读取失败')} finally {setSyncing(false)}
  };
  useAfterClose(snapshot?.tradeDate,syncing||aiRunning||compose,()=>void load());
  useEffect(()=>{void load()},[]);
  useEffect(()=>{document.querySelector('.v4-main')?.scrollTo(0,0)},[tab]);
  const run=async()=>{
    if(!snapshot||aiRunning||syncing||!question.trim())return;
    const q=question.trim(),focus=focusSectorName;
    let completed=false;
    select('');
    setAiRunning(true);

    setAiError('');
    setBlockedSignals([]);
    setLiveElapsedMs(0);
    setLiveDetail('正在建立 DeepSeek 实时推演流...');
    setLiveSteps([
      {
        stepId: 'guard',
        title: '安全护栏与只读核验',
        status: 'RUNNING',
        summary: '检测提示词注入与越权交易指令',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
    ]);

    try {
      const res = await fetch('/api/market-structure/ai-analyze-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          focusSector: focus,
          requestedModel:strategyModel,snapshotId:snapshot.snapshotId,currentSources:latest,theme:latest?theme:undefined,
        }),
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: string;
          blockedInjectionSignals?: string[];
        };
        if (errPayload.blockedInjectionSignals?.length) {
          setBlockedSignals(errPayload.blockedInjectionSignals);
        }
        throw new Error(errPayload.error || `DeepSeek 请求失败 (HTTP ${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('浏览器未提供 SSE 流式读取器');
      }
      const decoder = new TextDecoder();
      let buffer = '';
      let streamErr: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunks(buffer, (eventName, dataJson) => {
          try {
            const parsed = JSON.parse(dataJson) as Record<string, unknown>;
            if (eventName === 'progress') {
              if (Array.isArray(parsed.steps)) {
                setLiveSteps(parsed.steps as ForecastPipelineStep[]);
              }
              if (typeof parsed.elapsedMs === 'number') {
                setLiveElapsedMs(parsed.elapsedMs);
              }
              if (typeof parsed.detail === 'string') {
                setLiveDetail(parsed.detail);
              }
            } else if (eventName === 'complete' && parsed.analysis) {
              const record = parsed.analysis as Analysis;
              completed=true;select(record.analysisId);setCompose(false);
              setLiveSteps(record.pipelineSteps ?? []);
              setAnalyses((prev) => [
                record,
                ...prev.filter((item) => item.analysisId !== record.analysisId),
              ]);
            } else if (eventName === 'error') {
              streamErr = typeof parsed.error === 'string' ? parsed.error : 'DeepSeek 推演失败';
              if (Array.isArray(parsed.blockedInjectionSignals)) {
                setBlockedSignals(parsed.blockedInjectionSignals as string[]);
              }
            }
          } catch {
            // ignore malformed SSE chunk
          }
        });
      }

      if (!completed&&!streamErr) throw Error("连接中断，未收到完整报告，请重新载入核对档案。");
      if (streamErr) {
        setAiError(streamErr);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'DeepSeek 研判调用失败');
    } finally {
      setAiRunning(false);

    }

  };
  const s=snapshot;
  if(tab==='backtest')return <div className="st">
    <header className="st-tools st-header"><h1>机会策略</h1><small>历史截面 · 分策略试算</small></header>
    <nav>{tabs.map(([k,label,Icon])=><button key={k} aria-pressed={tab===k} onClick={()=>navigate(k,industry)}><Icon size={15}/>{label}</button>)}</nav>
    <StrategyLab open={actions.open}/>
  </div>;
  if(!s)return <div className="st">{error?<button onClick={()=>void load()}>读取失败 · 重试</button>:'正在载入行业和行情截面…'}</div>;
  const selected=s.allSectors.find(x=>x.industry===industry)??s.allSectors[0];
  const pick=(x:Sector)=>navigate(tab,x.industry);
  const reports=analyses.filter(a=>a.research?.version===2);
  const current=(a:Analysis)=>a.research?.snapshotId===s.snapshotId;
  const relevant=reports.find(a=>current(a)&&a.focusSector===(detail?selected?.industry??null:null)&&(!a.research?.theme||detail));
  const sameScope=(a:Analysis)=>a.focusSector===focusSectorName&&Boolean(a.research?.study)===latest&&(focusSectorName!=null||(a.research?.theme??'')===theme);
  const active=reports.find(a=>a.analysisId===id)??reports.find(a=>current(a)&&sameScope(a))??
    reports.find(sameScope)??reports[0];
  const editing=compose||!active;
  function prepare(name:string|null){
    if(aiRunning){navigate('ai-diagnosis',industry);return}
    setCompose(!relevant);
    focus(name);setTheme('');setLatest(!relevant||!!relevant.research?.study);select(relevant?.analysisId??'');setAiError('');
    setQuestion(name?'重点研究'+name+'，对照同行业前后排、市场其他主线、成交与连板梯队，检验龙头和反例。':movers?ratingQuestion:defaultQuestion);
    navigate('ai-diagnosis',industry);
  }
  const b=s.marketBreadth;
  return <div className="st">
    <header className="st-tools st-header">
      <h1>机会策略</h1>{tab==='overview'?<small>盘中龙头 · 行业对照 · 收盘复盘</small>:<><span>收盘档案 · {s.tradeDate}</span>
      <span className={s.dataStatus!=='EOD'?'st-warn':''}>{({STALE:'已过期 · 仅供复盘',INCOMPLETE:'覆盖不全',UNAVAILABLE:'暂无数据',EOD:'收盘截面'} as Record<string,string>)[s.dataStatus??'']??'待核验'}</span>
      <small>{s.syncedAt&&time(s.syncedAt)} 同步 · 上海</small></>}
      <button onClick={()=>void load(true)} disabled={syncing||aiRunning}><RefreshCw size={13}/>{syncing?'同步中…':'同步收盘行情'}</button>
    </header>
    <nav>{tabs.map(([k,label,Icon])=><button key={k} aria-pressed={tab===k} onClick={()=>navigate(k,industry)}><Icon size={15}/>{label}</button>)}</nav>
    {error&&<p className="st-warn" role="alert">{error}</p>}
    {(tab==='overview'||themes)&&<CrossDesk key={tab} themes={themes} snapshot={s.snapshotId} open={actions.open} enabled={deepseekConfigured}/>}
    {tab==='overview'&&<LeaderDesk open={actions.open} enabled={deepseekConfigured} close={s}/>}
    {!ai&&!themes&&<div className="st-tools st-strip">
      {tab==='overview'&&<strong>{s.tradeDate} 收盘复盘 {s.dataStatus!=='EOD'&&<small className="st-warn">{s.dataStatus} · 只供回顾</small>}</strong>}
      <strong>行业 {s.sectorCount}</strong><span>上涨 {b.advancingCount} / {b.universeCount}</span><span>成交 {b.totalTurnoverCny==null?'—':money(b.totalTurnoverCny)+' 亿'}</span>
      <span>较前日 <Heat n={b.turnoverDeltaPct}/></span>
      <button className="st-primary" onClick={()=>prepare(detail?selected?.industry??null:null)}><Sparkles size={14}/>{relevant?'查看同批研究':'准备 V4 Pro 研究'}</button>
    </div>}
    {industry&&!s.allSectors.some(x=>x.industry===industry)&&detail&&<p className="st-warn">本批没有「{industry}」的样本，当前显示{selected?.industry??'空列表'}。</p>}
    {aiRunning&&<div role="status" className="st-box st-progress"><b>DeepSeek V4 Pro · {(liveElapsedMs/1000).toFixed(0)} 秒　{liveDetail}</b>
      <div className="st-tools">{liveSteps.map(step=><span key={step.stepId} title={step.summary}>{step.status==='DONE'?'✓ ':step.status==='RUNNING'?'● ':'○ '}{step.title}</span>)}</div></div>}
    {aiError&&<div className="st-warn" role="alert">本次未生成报告 · {aiError} {blockedSignals.join('、')}</div>}
    {themes&&<ThemeLab key={s.snapshotId} snapshot={s.snapshotId} open={actions.open} reports={reports.filter(a=>current(a)&&a.research?.study&&!a.focusSector).map(a=>a.research!)} ask={b=>{
      if(!aiRunning){
        setCompose(true);setTheme(b.id);setLatest(true);focus(null);select('');setAiError('');
        setQuestion('重点检验'+b.name+'主线假设，比较五日领涨与成交排名更替，对照财报、公告、政策与快讯的时间和反证，区分已兑现事实与待验证催化。');
      }
      navigate('ai-diagnosis',industry)
    }}/>}
    {!ai&&!themes&&!movers&&<div className="st-grid">
      <Matrix key={tab} rows={s.allSectors} selected={selected} pick={pick} all={detail}/>
      {selected&&<Industry s={selected} detail={detail} actions={actions} open={()=>navigate('sector-detail',selected.industry)} diagnose={()=>prepare(selected.industry)}/>}
    </div>}
    {movers&&<div className="st-tools"><button onClick={()=>document.querySelector('.pb-desk')?.scrollIntoView()}>深度回撤与修复观察 ↓</button><small>独立样本 · 量价初筛与 V4 Pro 逐股复核</small></div>}
    {movers&&<Movers key={s.snapshotId} s={s} actions={actions} industry={name=>navigate('sector-detail',name)}/>}
    {movers&&<PullbackDesk key={'pullback'+s.snapshotId} snapshot={s} open={actions.open} enabled={deepseekConfigured&&!aiRunning&&!syncing}/>}
    {tab==='overview'&&<Feedback snap={s}/>}
    {!ai&&!themes&&<Fold id={'read'+tab} title={movers?'双榜解读':detail?'行业研判':'市场、主线与龙头研判'} note={relevant?'同批 · DeepSeek V4 Pro · 两轮研究':'尚无同批复核报告'}>
      {relevant?<>{relevant.research!.findings.filter(f=>(movers?topics.slice(3):detail?topics.slice(1,3):topics.slice(0,3)).some(x=>x===f.topic)).map(f=>
        <Fold id={tab+f.topic} key={f.topic} title={f.topic} note="模型推断 · 含反证与来源" closed={!(movers||f.topic==='行业主线')}>
          <Section finding={f} packet={relevant.research!}/></Fold>)}</>:<p>仅展示样本数据。主线、龙头、情绪与异动原因仍待研究。</p>}
      <button onClick={()=>prepare(detail?selected?.industry??null:null)}>{relevant?'查看完整报告 →':'进入 AI 深度诊断 →'}</button>
    </Fold>}
    {tab==='overview'&&<Benchmarks snap={s}/>}
    {ai&&<>
      <div className="st-tools sr-archive">
        <strong>研究档案</strong>
        <select aria-label="研究档案" disabled={!reports.length} value={active?.analysisId??''} onChange={e=>{select(e.target.value);setCompose(false)}}>
          {!active&&<option value="">暂无两轮复核报告</option>}{reports.map(a=><option key={a.analysisId} value={a.analysisId}>{a.tradeDate} · {a.research?.study?'六项':'五项'} · {a.focusSector??baskets.find(b=>b.id===a.research?.theme)?.name??'全市场'} · {time(a.createdAt)}</option>)}
        </select>
        {active&&<span className={current(active)?'':'st-warn'}>{current(active)?'同批收盘研究':'历史报告 · 非当前快照'} · {active.modelUsed}</span>}
        <button className="st-primary" aria-expanded={editing} aria-controls="sr-compose" disabled={!active||aiRunning}
          onClick={()=>setCompose(!editing)}><Sparkles size={15}/>{editing&&active?'收起提问':'新建研究'}</button>
      </div>
      <section id="sr-compose" className="st-body sr-compose" hidden={!editing}>
        <strong>DeepSeek V4 Pro · 初研与复核</strong>
        <div className="st-tools">
          <button disabled={aiRunning} aria-pressed={latest} onClick={()=>{setLatest(true);select('')}}>最新材料 · 六项研究</button>
          <button disabled={aiRunning} aria-pressed={!latest} onClick={()=>{setLatest(false);select('');setTheme('');setQuestion(defaultQuestion)}}>仅快照时点 · 五项复盘</button>
          {latest&&<select aria-label="研究题材" disabled={aiRunning} value={theme} onChange={e=>{setTheme(e.target.value);focus(null);select('');setQuestion(defaultQuestion)}}>
            <option value="">横向比较题材</option>{baskets.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>}
          <small>{latest?'冻结请求时可用的财报、公告、政策与新闻。后续消息单独核对。':'仅使用当时可用材料。'}</small>
        </div>
        <textarea value={question} maxLength={1500} disabled={aiRunning} aria-label="研究问题" onChange={e=>setQuestion(e.target.value)}/>
        <div className="st-tools">
          <select aria-label="聚焦行业" value={focusSectorName??''} disabled={aiRunning} onChange={e=>{focus(e.target.value||null);setTheme('');select('');setQuestion(defaultQuestion)}}>
            <option value="">全市场</option>{s.allSectors.map(x=><option key={x.industry}>{x.industry}</option>)}</select>
          <button disabled={aiRunning} onClick={()=>setQuestion(ratingQuestion)}>双榜异动</button>
          <button disabled={aiRunning} onClick={()=>setQuestion(defaultQuestion)}>主线研究提纲</button>
          <small>每次研究调用两轮，按用量计费。</small>
          <button className="st-primary" disabled={!deepseekConfigured||aiRunning||syncing||question.trim().length<2||!s.allSectors.length} onClick={()=>void run()}>
            <Sparkles size={14}/>{aiRunning?'正在研究…':!deepseekConfigured?'模型未配置':'开始两轮研究'}</button>
        </div>
      </section>
      {active&&<Report key={active.analysisId} record={active} openStock={actions.open}/>}
    </>}
    <Fold id="coverage" title="行情来源与样本口径" note="Tushare · 收盘截面" closed><p>{s.coverageNote}</p>
      <small>{s.snapshotId} · {s.recentTradeDates.join(' / ')} · 3 日和 5 日为可用窗口累计涨跌。量比为当日成交量相对窗口内此前均量。缺失以 — 显示。</small></Fold>
  </div>
}
