// Industry baskets are research proxies. Individual issuers still require direct evidence.
export const baskets=[
  ['电网与储能','电气设备,电器仪表','电网,储能,电力设备,锂电,电池,变压器,特高压,新能源消纳'],
  ['电力供应','火力发电,水力发电,新型电力,供气供热','发电,电力市场,电价,用电量,煤价,绿电,能源生产'],
  ['汽车产业链','汽车整车,汽车配件,汽车服务','汽车,智能驾驶,动力电池,充电桩,车企,新能源车,车联网'],
  ['算力与通信','IT设备,通信设备,电信运营','算力,数据中心,光模块,通信设备,智算,光通信,服务器'],
  ['人工智能应用','软件服务,互联网','人工智能,大模型,智能体,软件产业,生成式,AI应用'],
  ['芯片与电子','半导体,元器件','芯片,半导体,存储器,晶圆,光刻,集成电路,电子元件'],
  ['高端装备','专用机械,机械基件,机床制造,工程机械','高端装备,机器人,数控机床,人形机器人,工业母机,工程机械'],
  ['航天航空','航空,运输设备','卫星,低空经济,航空装备,商业航天,无人机,航天产业'],
  ['医药与医疗','生物制药,中成药,化学制药,医疗保健','创新药,医保,集采,药品,医疗器械,临床试验'],
  ['出行消费','旅游景点,旅游服务,酒店餐饮,空运,机场','文旅,旅游,出入境,餐饮,酒店,航空客运,航班,假日消费'],
  ['地产与建材','全国地产,区域地产,房产服务,水泥,其他建材','房地产,楼市,商品住宅,房贷,地产,城中村,城市更新'],
  ['金融与信贷','银行,保险,证券,多元金融','金融市场,银行,利率,信贷,贷款,货币政策,降准,券商,逆回购'],
  ['有色资源','铜,铝,小金属,黄金,铅锌','铜价,铝价,黄金,稀土,有色金属,白银,矿产,锂价'],
  ['煤炭与钢铁','煤炭开采,焦炭加工,普钢,特种钢','钢铁,焦煤,煤炭,焦炭,粗钢,螺纹钢,铁矿石'],
  ['农业与食品','种植业,农业综合,渔业,饲料,食品,乳制品','农业,粮食,农产品,种业,农作物,生猪,乳制品,水产'],
  ['跨境物流','港口,水运,仓储物流,船舶','海运,外贸,港口,物流,集装箱,出口,航运,造船'],
  ['消费电子与家电','家用电器,电器连锁,家居用品','以旧换新,消费电子,家电,智能家居,消费品补贴'],
  ['文化传媒','影视音像,出版业,文教休闲,广告包装','电影,传媒,游戏,出版,文化产业,体育消费'],
].map(([name,sectorList,terms],i)=>({name,id:'T'+(i+1),sectors:sectorList.split(','),terms:terms.split(',')}));
export type BarRow={symbol:string;tradeDate:string;pctChg:number;amountCny:number;industry:string;name:string};
type Rank={pct:number;rank:number;amount:number;cashRank:number};
export type Leader={name:string;symbol:string;industry:string;track:(Rank|null)[]};
export type Session={date:string;average:number;advance:number;count:number;amount:number;lead:string;cash:string;top:string;rank:number};
export type Basket={id:string;name:string;sectors:string[];days:Session[];leaders:Leader[]};
export type EventKind='政策'|'新闻'|'公告'|'统计';
export type Driver={
  id:string;kind:EventKind;title:string;source:string;url:string;published:string;available:string;
  symbol?:string;excerpt?:string;hash?:string;basis:string;flag:string;themes:string[];
};
export type Accounts={
  id:string;symbol:string;name:string;industry:string;report:string;disclosed:string;revised:string|null;available:string;source:string;
  priorReport?:string;metrics:{name:string;current:number|null;prior:number|null;yoy:number|null}[];
};
export type IndustryEvidence={
  kind:'产品收入'|'业务线索'|'反证待核';symbol:string;name:string;theme:string;term:string;title:string;
  available:string;published?:string;url?:string;hash:string;page?:number;excerpt?:string;period?:string;sales?:number;
};
export type ThemeStudy={
  industryEvidence?:IndustryEvidence[];
  snapshotId:string;asOf:string;closeDate:string;received:string|null;
  baskets:Basket[];events:Driver[];accounts:Accounts[];population:number;
  monitored:string[];latestNews:string|null;latestPoll:string|null;issues:string[];
};
const rounded=(x:number)=>+x.toFixed(2);
export function buildTracks(rows:BarRow[],dates:string[]):Basket[]{
  const byIndustry=new Map<string,BarRow[]>();
  for(const row of rows){
    if(!byIndustry.has(row.industry))byIndustry.set(row.industry,[]);
    byIndustry.get(row.industry)!.push(row);
  }
  const tracks=baskets.map(def=>{
    const pool=def.sectors.flatMap(s=>byIndustry.get(s)??[]);
    const candidates=new Map<string,Leader>();
    const selected=new Set<string>();
    const days:Session[]=[];
    dates.forEach((date,i)=>{
      const day=pool.filter(x=>x.tradeDate===date&&Number.isFinite(x.pctChg)&&x.amountCny>0)
        .sort((a,b)=>b.pctChg-a.pctChg||b.amountCny-a.amountCny||a.symbol.localeCompare(b.symbol));
      if(!day.length)return;
      const cash=[...day].sort((a,b)=>b.amountCny-a.amountCny);
      const byCash=new Map(cash.map((x,j)=>[x.symbol,j+1]));
      for(const [j,x] of day.entries()){
        let c=candidates.get(x.symbol);
        if(!c){
          c={name:x.name,symbol:x.symbol,industry:x.industry,track:dates.map(()=>null)};
          candidates.set(x.symbol,c);
        }
        c.track[i]={rank:j+1,pct:rounded(x.pctChg),amount:rounded(x.amountCny/1e8),cashRank:byCash.get(x.symbol)!};
      }
      selected.add(day[0].symbol);
      selected.add(cash[0].symbol);
      days.push({date,average:rounded(day.reduce((a,x)=>a+x.pctChg,0)/day.length),
        count:day.length,advance:day.filter(x=>x.pctChg>0).length,amount:rounded(day.reduce((a,x)=>a+x.amountCny,0)/1e8),
        lead:day[0].name,top:day[0].symbol,cash:cash[0].name,rank:0});
    });
    const leaders=[...selected].map(x=>candidates.get(x)!).sort((a,b)=>(a.track.at(-1)?.rank??Infinity)-(b.track.at(-1)?.rank??Infinity));
    return {name:def.name,id:def.id,sectors:def.sectors,days,leaders};
  }).filter(t=>t.days.length===dates.length&&dates.length>0);
  dates.forEach((_,i)=>[...tracks].sort((a,b)=>b.days[i].average-a.days[i].average)
    .forEach((t,j)=>t.days[i].rank=j+1));
  return tracks.sort((a,b)=>a.days.at(-1)!.rank-b.days.at(-1)!.rank);
}
export function driverFlag(title:string){
  if(/终止|减持|警示|问询|更正|澄清|撤回|处罚|立案|取消|风险|不属实|否认|延期/.test(title))return '反证待核';
  if(/传闻|据悉|或将|预计|有望|消息人士|拟|计划/.test(title))return '尚待确认';
  if(/涨停|连板|股价|涨幅|收盘|龙虎榜|午评|早盘/.test(title))return '行情复述';
  if(/合同|中标|获批|订单|投产|业绩|分红|回购|签署|收购|重组|增持|获准|补贴/.test(title))return '业务线索';
  return '背景材料';
}
