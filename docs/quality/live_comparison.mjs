// Opt-in paid test. Run from repository root with node --import tsx, key in server environment only.
import {InvestmentStore} from '../../src/server/storage.ts';
import {runDeepSeekStockForecast,normalizeScenarioMatrix} from '../../src/server/stockPredictiveService.ts';
import {callDeepSeekChatCompletions} from '../../src/server/aiHarnessService.ts';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
if(!process.argv.includes('--paid')||!process.env.DEEPSEEK_API_KEY)throw Error('Explicit --paid and DeepSeek server key required');
const base='https://api.deepseek.com';
process.env.DEEPSEEK_BASE_URL=base;
const dir='../.acceptance/deep-live/';
fs.mkdirSync(dir,{recursive:true});
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const store=new InvestmentStore('data/investment_os.db',true);
try {
 for(const symbol of ['000001.SZ','300750.SZ','600519.SH']){
  const file=dir+'pair-'+symbol+'.json';
  if(fs.existsSync(file))continue;
  const question='请对该股做未来1至5个交易日的情景分析。分别核查新闻、政策或官方数据及讨论样本，哪些改变判断，哪些不采用，说明业务传导、反证、触发与失效条件，标出来源与日期。无证据不推断，无需给出交易指令。';
  const diagnosis=(await (await fetch('http://127.0.0.1:3014/api/terminal/stock-diagnosis?symbol='+symbol+'&sync=1')).json()).diagnosis;
  if(!diagnosis?.publicBrief?.items.length||diagnosis.publicBrief.symbol!==symbol)throw Error('No public sample');
  let sent;
  const full=await runDeepSeekStockForecast(store,{symbol,question,requestedModel:'deepseek-flash',horizon:'SHORT_1_5D'},{
    stockBrief:()=>diagnosis.publicBrief,
    fetchImpl:async(url,init)=>{
      if(url!==base+'/chat/completions')throw Error('unexpected endpoint');
      sent=JSON.parse(init.body);
      return fetch(url,init);
    }
  });
  if(hash(sent.messages)!==full.requestHash)throw Error('Request mismatch');
  const control=structuredClone(sent);
  control.messages[1].content=sent.messages[1].content.replace(/<untrusted_stock_news>[\s\S]*?<\/untrusted_stock_news>/,'<untrusted_stock_news>UNAVAILABLE</untrusted_stock_news>');
  if(hash(control.messages)===full.requestHash)throw Error('No intervention');
  const result=await callDeepSeekChatCompletions(process.env.DEEPSEEK_API_KEY,base,control,fetch,90000);
  const parsed=JSON.parse(result.choices[0].message.content);
  const baseline={model:result.model,usage:result.usage,requestHash:hash(control.messages),scenarioMatrix:normalizeScenarioMatrix(parsed.scenarioMatrix),overallVerdict:parsed.overallVerdict,predictionBias:parsed.predictionBias};
  fs.writeFileSync(file,JSON.stringify({full,baseline,onlyChanged:'untrusted_stock_news',temperature:control.temperature},null,2));
  console.log(symbol,full.forecastId,full.tokenUsage.totalTokens,baseline.usage.total_tokens);
 }
}finally{store.close()}
