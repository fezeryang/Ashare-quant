import type {DiscoveryState,DiscoveryTask,Provider} from '../server/intelligenceGatewayTypes';

export const stamp=(s?:string|null)=>s?new Date(s).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}):'未知';
export const problem=(e:unknown)=>e instanceof Error?e.message:'服务暂不可用';
export async function api<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
  const res=await fetch('/api/discovery/'+path,{signal,...body&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}});
  if(!res.headers.get('content-type')?.includes('application/json'))throw Error('情报服务未响应，请核对服务版本');
  const value=await res.json();
  if(!res.ok)throw Error(value.error||'读取失败');
  return value;
}
export function sources(symbol:string,signal?:AbortSignal,disclosure?:string){
  return api<DiscoveryState>('?symbol='+symbol+(disclosure?'&disclosure='+disclosure:''),undefined,signal);
}
export async function runSource(symbol:string,provider:Provider,query:string,signal:AbortSignal,progress:(task:DiscoveryTask)=>void){
  signal.throwIfAborted();
  let task=await api<DiscoveryTask>('run',{symbol,provider,query});
  const cancel=()=>{if(task.status==='running'&&task.trigger==='manual')void api('cancel',{id:task.id,symbol}).catch(()=>{})};
  if(signal.aborted){cancel();signal.throwIfAborted()}
  signal.addEventListener('abort',cancel,{once:true});
  try{
    for(let i=0;task.status==='running';i++){
      if(i>=90){cancel();throw Error('查询超时，请核对任务记录')}
      progress(task);
      await new Promise(resolve=>setTimeout(resolve,650));
      const data=await sources(symbol,signal);
      const next=data.runs.find(r=>r.id===task.id);
      if(!next)throw Error('未找到来源任务');
      task=next;
    }
    progress(task);
    return task;
  }finally{signal.removeEventListener('abort',cancel)}
}
