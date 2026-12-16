import React, { useRef, useState } from 'react';
import { BookOpen, ChartNoAxesCombined, ClipboardCheck, Download, Files, Search } from 'lucide-react';
import { auditFinding } from '../../core/strategyResearch';
import type { MarketSectorAiAnalysisRecord as RecordItem } from '../../domain/types';
import { Section, SourceDetail, readingParagraphs } from './ResearchFinding';
import { ThemeViews } from './ThemeLab';
import { time } from './StrategyCharts';
import { useReadingSize } from '../ReadingTools';
import { ReportCharts } from './ReportCharts';
import './report.css';

const categories=[['全部',''],['行情','MIDGLS'],['新闻','N'],['公告','AX'],['财报','F'],['政策','P'],['统计','B'],['题材','T'],['产业','R']];
const sections=[['研究结论',BookOpen],['图表对照',ChartNoAxesCombined],['证据库',Files],['两轮复核',ClipboardCheck]] as const;
type Page=typeof sections[number][0];

export function Report({record,openStock}:{record:RecordItem; openStock:(code:string)=>void}){
  const r=record.research!;
  const ordered=[...r.findings].sort((a,b)=>Number(b.topic==='题材与催化')-Number(a.topic==='题材与催化'));
  const [index,choose]=useState(0);
  const [page,setPage]=useState<Page>('研究结论');
  const [selected,select]=useState('');
  const [group,filter]=useState('');
  const [query,search]=useState('');
  const [only,restrict]=useState(false);
  const {tools,style}=useReadingSize();
  const root=useRef<HTMLElement>(null);
  const side=useRef<HTMLElement>(null);
  const finding=ordered[index];
  const refs=new Set(r.findings.flatMap(f=>f.evidence));
  const cited=r.sources.filter(x=>refs.has(x.id));
  const matched=r.sources.filter(s=>(!group||group.includes(s.id[0]))&&(!only||refs.has(s.id))&&
    [s.source,s.label,s.id,s.details].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())));
  const entry=r.sources.find(x=>x.id===selected);
  const selectedLibrary=matched.find(x=>x===entry)??matched[0];
  const scope=record.focusSector||r.study?.baskets.find(x=>x.id===r.theme)?.name||'全市场';
  const download=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({...record,verificationNotes:r.findings.map(f=>auditFinding(f,r))},null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.download=record.analysisId+'.json';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const jump=(next:Page,n=index)=>{
    select(''); choose(n); setPage(next);
    if(root.current&&root.current.getBoundingClientRect().top<50) root.current.scrollIntoView({block:'start'});
  };
  const inspect=(id:string)=>{
    select(id);
    requestAnimationFrame(()=>{
      const el=side.current;
      if(!el)return;
      el.scrollTop=0;
      if(el.getBoundingClientRect().top>window.innerHeight-140)el.scrollIntoView({block:'center'});
    });
  };
  return <article className="sr-report" style={style} ref={root} aria-label="策略研究报告">
    <div className="sr-menu">
      {sections.map(([title,Icon])=><button key={title} aria-pressed={page===title} onClick={()=>jump(title)}>
        <Icon size={16}/>{title}{title==='证据库'&&<span>{cited.length}/{r.sources.length}</span>}
      </button>)}
      {tools}
      <button onClick={download} title="导出报告与证据"><Download size={16}/>导出报告与证据</button>
    </div>
    <div className="sr-origin">
      <strong>{scope} · {record.tradeDate} 收盘</strong><span>材料截至 {time(r.asOf)} 上海时间</span>
      <span>报告生成于 {time(record.createdAt)}</span>
      <button onClick={()=>jump('两轮复核')}>{r.gaps.length} 项数据限制</button>
    </div>
    {page==='研究结论'&&finding&&<>
      <div className="sr-topics" role="group" aria-label="研究章节">
        {ordered.map((f,i)=><button key={f.topic} aria-pressed={i===index} onClick={()=>jump(page,i)}>
          {f.topic}<span>{f.evidence.length}</span>
        </button>)}
      </div>
      <div className="sr-split">
        <div className="sr-copy">
          <header><h2>{finding.topic}</h2><span>模型判断 · {finding.evidence.length} 组引用</span></header>
          {ordered.map((f,i)=><div key={f.topic} hidden={i!==index}>
            <Section finding={f} packet={r} inspect={inspect} selected={selected}/>
          </div>)}
        </div>
        <aside className="sr-aside" aria-label="本节图表与原始材料" ref={side} onKeyDown={e=>{if(e.key==='Escape')select('')}}>
          {entry?<><div className="sr-kicker">{finding.evidence.includes(entry.id)?'本节正式引用':'本节未列入正式引用'}</div>
            <SourceDetail entry={entry} close={()=>select('')}/></>:
            <ReportCharts key={finding.topic} packet={r} finding={finding} inspect={inspect} openStock={openStock} expand={()=>jump('图表对照')}/>}
        </aside>
      </div>
    </>}
    {page==='图表对照'&&<div className="sr-figures">
      <ReportCharts packet={r} finding={finding} openStock={openStock} inspect={id=>{filter('');restrict(false);search('');select(id);setPage('证据库')}}/>
      {r.study&&<ThemeViews study={r.study} initial={r.theme??finding?.evidence.find(id=>id.startsWith('T'))} open={openStock} frozen/>}
    </div>}
    {page==='证据库'&&<div className="sr-library">
      <div className="sr-groups">{categories.map(([name,key])=>{
        const list=r.sources.filter(s=>!key||key.includes(s.id[0]));
        const n=list.filter(s=>refs.has(s.id)).length;
        return <button className="th-count" key={name} disabled={!list.length} aria-pressed={group===key}
          onClick={()=>{filter(key);select('')}}><span>{name}　{n} / {list.length}</span><i><i style={{width:100*n/(list.length||1)+'%'}}/></i></button>
      })}</div>
      <div className="st-tools">
        <label><Search size={15}/><input type="search" aria-label="检索来源" placeholder="编号、来源、证券、全文" value={query} onChange={e=>search(e.target.value)}/></label>
        <label><input type="checkbox" checked={only} onChange={e=>restrict(e.target.checked)}/>只看已引用</label>
        <small>匹配 {matched.length} 组 · 正式引用 {cited.length} / 入模 {r.sources.length}</small>
      </div>
      {matched.length?<div className="sr-library-body">
        <div className="sr-hits" key={query+group+only}>{matched.map(item=><button key={item.id} aria-pressed={item===selectedLibrary} onClick={()=>select(item.id)}>
          <b>{item.id}</b><span>{item.label}</span><small>{refs.has(item.id)?'已引用':'未引用'}</small>
        </button>)}</div>
        <div key={selectedLibrary.id}>
          <SourceDetail entry={selectedLibrary}/>
          <div className="st-tools">{ordered.map((f,i)=>f.evidence.includes(selectedLibrary.id)&&<button key={f.topic} onClick={()=>{choose(i);setPage('研究结论');select(selectedLibrary.id)}}><BookOpen size={15}/>{f.topic}</button>)}</div>
        </div>
      </div>:<p>没有匹配的材料。<button onClick={()=>{filter('');restrict(false);search('')}}>清空筛选</button></p>}
    </div>}
    {page==='两轮复核'&&<div className="sr-log">
      <div><h3>研究问题</h3><p>{record.question}</p>
        <h3>第二轮复核</h3>{readingParagraphs(r.review).map((part,i)=><p key={i}>{part}</p>)}
        <h3>数据限制</h3><ul>{r.gaps.map((gap,i)=><li key={i}>{gap}</li>)}</ul>
      </div>
      <div><h3>证据范围</h3>
        {r.study&&r.coverage&&<p>材料池共 {r.coverage.events} 条事件，含公司公告 {r.coverage.notices} 条、PDF 节选 {r.coverage.pdf} 条。实际选入 {r.study.events.length} 条事件、{r.study.accounts.length} 家财报。</p>}
        <p>正式引用 {cited.length} / {r.sources.length} 组。两轮均由同一模型生成，事实准确性和预测效果仍待验证。</p>
        <dl>{[['模型',record.modelUsed],['消耗',record.tokenUsage?.totalTokens?.toLocaleString()??'未知'],['行情状态',r.status],['快照',r.snapshotId],['研究编号',record.analysisId],['SHA-256',r.digest]].map(([label,value])=><React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl>
      </div>
    </div>}
  </article>;
}
