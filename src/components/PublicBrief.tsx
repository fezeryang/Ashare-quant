import type {StockPublicBrief} from '../domain/types';

export function PublicBrief({data,archived=false}:{data?:StockPublicBrief;archived?:boolean}){
  if(!data)return <p className="text-xs">未获取公开情报快照。</p>;
  const {opinion:o}=data;
  return <details className="text-xs leading-6" style={{color:'var(--ink)',padding:'8px 12px',border:'1px solid var(--line)'}}>
    <summary style={{cursor:'pointer'}}>{archived?'本次推演已用':'当前公开线索'} · {data.items.length} 条新闻与政策 ·
      {o?' 股吧 '+(o.positive+o.negative+o.unknown)+' 条标题':' 股吧样本不可用'} · {new Date(data.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</summary>
    <p>与收盘行情分别取时。{!archived&&'启动推演时重新核对并保存输入。'}行业传导待核，讨论只使用汇总，不改变五维评分。</p>
    {data.items.map(row=><div key={row.hash}><a href={row.url} target="_blank" rel="noreferrer" style={{color:'var(--accent)'}}>{row.source} · {row.published.slice(0,10)} · {row.title} ↗</a>　{row.basis} · {row.tier}</div>)}
    {o&&<p>{o.source}　偏积极 {o.positive}　未判定 {o.unknown}　偏消极 {o.negative}</p>}
    {!!data.gaps.length&&<p>未纳入或延迟　{data.gaps.join('、')}</p>}
  </details>;
}
