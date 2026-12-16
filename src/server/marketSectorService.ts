import {supplement} from './themeEvidence.ts';
import {buildTracks} from '../core/strategyThemes.ts';
import type { TushareProxyClient } from '../core/tushareClient.ts';
import crypto from 'node:crypto';
import { detectPromptInjection } from '../core/harnessGuard.ts';
import { strategyModel } from '../core/strategyResearch.ts';
import { strategyEvidence, strategyPrompt, validateFindings } from './strategyEvidence.ts';
import type { DatabaseSync } from 'node:sqlite';
import {
  BROAD_INDEX_CATALOG,
  computeMarketSectorStructure,
  evaluateBroadIndexSnapshot,
} from '../core/marketSectorEngine.ts';
import type {
  BroadIndexSnapshot,
  DailyBar,
  ForecastPipelineStep,
  MarketSectorAiAnalysisRecord,
  MarketSectorStructureSnapshot,
  ResearchTokenUsage,
} from '../domain/types.ts';
import {
  accumulateUsage,
  callDeepSeekChatCompletions,
  getDeepSeekRuntimeConfig,
} from './aiHarnessService.ts';
import { PromptInjectionBlockedError } from './intelligenceQaService.ts';
import type { InvestmentStore } from './storage.ts';
import {
  DAILY_FIELDS, MarketDataError, formatYyyymmddToIso, parseTushareDailyTableByDate,
  readMarketStatus, readMarketWindow, requireMarketClient, withMarketStatus,
  type WithMarketStatus,
} from './marketDailyTables.ts';
import { isHistoricalDate } from './marketDataQuality.ts';
import { getShanghaiParts } from '../core/calendar.ts';

const BOARD = 'market-sector-structure';
const INDEX_SOURCE = 'Tushare index_daily · 收盘';

function unavailableIndex(meta: typeof BROAD_INDEX_CATALOG[number], reason: string): BroadIndexSnapshot {
  return { ...evaluateBroadIndexSnapshot(meta, null, []), source: INDEX_SOURCE, regimeNote: reason };
}

/** One slot per catalog entry. A supplied ISO date requires an exact close, never a prior session. */
export async function fetchBroadIndicesWithRegime(
  tradeDate?: string,
  client?: TushareProxyClient,
): Promise<BroadIndexSnapshot[]> {
  const { dateStr, hour } = getShanghaiParts(new Date());
  if (tradeDate !== undefined && (!isHistoricalDate(tradeDate, dateStr) || (tradeDate === dateStr && hour < 15))) {
    return BROAD_INDEX_CATALOG.map(meta => unavailableIndex(meta, '指定交易日无有效收盘'));
  }
  let relay: TushareProxyClient;
  try {
    relay = requireMarketClient(client);
  } catch (err) {
    const reason = err instanceof MarketDataError ? err.message : 'Tushare 中转配置异常';
    return BROAD_INDEX_CATALOG.map(meta => unavailableIndex(meta, reason));
  }
  const end = new Date(`${tradeDate ?? dateStr}T00:00:00Z`);
  if (!tradeDate && hour < 15) end.setUTCDate(end.getUTCDate() - 1);
  const endDate = end.toISOString().slice(0, 10);
  end.setUTCDate(end.getUTCDate() - 60);
  const startDate = end.toISOString().slice(0, 10);
  return Promise.all(BROAD_INDEX_CATALOG.map(async meta => {
    try {
      const { table, latencyMs } = await relay.callApi('index_daily', {
        ts_code: meta.symbol, start_date: startDate.replaceAll('-', ''), end_date: endDate.replaceAll('-', ''),
      }, DAILY_FIELDS, { timeoutMs: 15_000 });
      const data = table.data;
      if (!data?.items.length || data.has_more) return unavailableIndex(meta, 'index_daily 缺失或截断');
      const dateColumn = data.fields.indexOf('trade_date');
      const rows = data.items.flatMap(row => {
        const date = formatYyyymmddToIso(String(row[dateColumn]));
        if (date > endDate || date < startDate) return [];
        return parseTushareDailyTableByDate({ ...table, data: { ...data, items: [row] } }, date);
      }).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
      const last = rows.at(-1);
      if (!last || rows.length !== data.items.length || (tradeDate && last.tradeDate !== tradeDate) ||
          rows.some((r, i) => r.symbol !== meta.symbol || r.tradeDate === rows[i - 1]?.tradeDate)) {
        return unavailableIndex(meta, 'index_daily 证券、交易日或行情校验失败');
      }
      const bars: DailyBar[] = rows.slice(-25).map(r => ({
        date: r.tradeDate, open: r.open, close: r.close, high: r.high, low: r.low, volumeLots: r.volumeLots,
        adjustment: 'NONE', origin: 'REAL_AUTHORIZED', source: INDEX_SOURCE,
      }));
      const index = evaluateBroadIndexSnapshot(meta, {
        symbol: meta.symbol, name: meta.name, source: INDEX_SOURCE, origin: 'REAL_AUTHORIZED',
        lastPrice: last.close, prevClose: last.preClose, openPrice: last.open, highPrice: last.high,
        lowPrice: last.low, changePct: last.pctChg, volumeLots: last.volumeLots, turnoverCny: last.amountCny,
        eventTime: `${last.tradeDate}T15:00:00+08:00`, receivedTime: new Date().toISOString(), latencyMs,
      }, bars);
      // A return over N sessions needs N+1 closes. Suppress the engine's shorter-window proxy.
      if (bars.length < 6) {
        index.fiveDayPctChg = null;
        index.volExpansionRatio = null;
        index.regimeTag = '数据待同步';
      }
      const base = bars.at(-21)?.close;
      index.twentyDayPctChg = base ? Math.round((last.close / base - 1) * 10000) / 100 : null;
      if (!base) index.regimeNote = `INCOMPLETE · index_daily 仅 ${bars.length} 根日线`;
      return index;
    } catch {
      return unavailableIndex(meta, 'index_daily 请求或解析失败');
    }
  }));
}

function cachedBoard(store: InvestmentStore) {
  const cached = store.getLatestMarketSectorSnapshot();
  if (cached && isHistoricalDate(cached.tradeDate) && cached.marketBreadth.universeCount > 0) {
    return readMarketStatus(store, BOARD, cached);
  }
  const empty = computeMarketSectorStructure({
    snapshotId: 'ms-unavailable', tradeDate: 'UNAVAILABLE', recentTradeDates: [], syncedAt: '',
    dataScope: 'LOCAL_CACHE_PARTIAL', marketDailyByDate: {}, dailyBasicMap: {}, instrumentMetaMap: {},
    indices: BROAD_INDEX_CATALOG.map(meta => unavailableIndex(meta, '尚无有效 Tushare 日线')),
  });
  empty.coverageNote = '无有效 Tushare 收盘截面。';
  return readMarketStatus(store, BOARD, empty);
}

export async function syncMarketSectorStructure(
  store: InvestmentStore,
  options?: { client?: TushareProxyClient },
): Promise<WithMarketStatus<MarketSectorStructureSnapshot>> {
  try {
    const client = requireMarketClient(options?.client);
    const { metrics, issues, ...window } = await readMarketWindow(store, client);
    const indices = await fetchBroadIndicesWithRegime(window.tradeDate, client);
    const valid = indices.filter(i => i.lastPrice !== null);
    if (valid.length !== indices.length) issues.push(`index_daily 收盘 ${valid.length}/${indices.length}`);
    if (valid.some(i => i.twentyDayPctChg === null)) issues.push('index_daily 历史不足 21 日');
    const board = computeMarketSectorStructure({
      ...window, snapshotId: `ms-${window.tradeDate}-${Date.now()}`, dataScope: 'FULL_MARKET_TUSHARE', indices,
    });
    if (!board.sectorCount) issues.push('行业分类覆盖不足');
    if (['000001.SH', '000300.SH', '000852.SH', '399006.SZ'].some(code => !valid.some(i => i.symbol === code))) {
      board.styleDivergence = {
        largeVsSmallSpreadPct: null, growthVsMainSpreadPct: null, indexVsBreadthStatus: '数据待同步',
        headlineVerdict: '指数覆盖不足', detailNote: '缺少同日指数收盘，暂停风格判断。',
      };
    }
    if (window.suspended.length) board.coverageNote+=` suspend_d 核对停牌 ${window.suspended.length} 只（${window.suspended.slice(0,10).join('、')}），未纳入涨跌统计。`;
    const snapshot = withMarketStatus(board, issues);
    const previous = store.getLatestMarketSectorSnapshot();
    if (previous && isHistoricalDate(previous.tradeDate) && (previous.tradeDate > board.tradeDate ||
        (previous.tradeDate === board.tradeDate && issues.length &&
          (previous.indices.filter(i => i.lastPrice !== null).length > valid.length ||
           (previous as Partial<typeof snapshot>).dataStatus === 'EOD')))) {
      throw new MarketDataError(`拒绝覆盖较完整截面 ${issues.join('；')}`);
    }
    // Persist the same five sessions with the close. A new snapshot gets its own
    // rankings even when the market feed runs with no browser attached.
    const directory=new Map(store.radarDirectory().map(x=>[x.symbol,x]));
    const themeTracks=buildTracks(window.recentTradeDates.flatMap(day=>
      window.marketDailyByDate[day].flatMap(row=>{
        const m=directory.get(row.symbol);
        if(!m||m.listed>day||/^S?\*?ST|^[NC]/i.test(m.name))return [];
        return [{symbol:row.symbol,name:m.name,industry:m.industry,tradeDate:day,pctChg:row.pctChg,amountCny:row.amountCny}];
      })),window.recentTradeDates);
    Object.assign(snapshot,{themeTracks});
    store.saveBoardCoverage(snapshot, window.marketDailyByDate, metrics);
    store.recordQualityEvent(BOARD, 'ALL_A_SHARE', issues.length ? 'FAILOVER' : 'OK', 200, 0,
      `${board.tradeDate} · ${valid.length}/${indices.length} 指数收盘 · ${snapshot.coverageNote}`);
    return snapshot;
  } catch (err) {
    const reason = err instanceof MarketDataError ? err.message : 'Tushare 大盘截面处理或保存失败';
    store.recordQualityEvent(BOARD, 'ALL_A_SHARE', 'ERROR', null, 0, reason);
    return cachedBoard(store);
  }
}

export async function getMarketSectorStructureView(store: InvestmentStore) {
  return { snapshot: cachedBoard(store), analyses: store.listMarketSectorAiAnalyses(10) };
}

export interface MarketSectorAiProgressEvent {
  type: 'step' | 'heartbeat';
  steps: ForecastPipelineStep[];
  elapsedMs: number;
  detail?: string;
}

export async function runDeepSeekMarketSectorAnalysis(
  store: InvestmentStore,
  input: {
    question: string;
    focusSector?: string | null;
    requestedModel?: string | null;
    snapshotId?: string;
    currentSources?: boolean;
    theme?:string;
  },
  options?: {
    fetchImpl?: typeof fetch;
    radarDb?: DatabaseSync;
    onProgress?: (event: MarketSectorAiProgressEvent) => void;
  },
): Promise<MarketSectorAiAnalysisRecord> {
  const question = input.question.trim();
  const focusSector = input.focusSector?.trim() ? input.focusSector.trim().slice(0, 40) : null;
  if (!question || question.length < 2) {
    throw new Error('请输入有效的大盘与板块分析指令');
  }
  if (question.length > 1500) {
    throw new Error('分析指令长度不能超过 1500 字');
  }

  const analysisId = `msa-${crypto.randomUUID().slice(0, 8)}`;
  const startMs = Date.now();

  const steps: ForecastPipelineStep[] = [
    {
      stepId: 'guard',
      title: '安全护栏与只读核验',
      status: 'RUNNING',
      summary: '检测提示词注入与越权交易指令，锁定只读研判边界',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'extract',
      title: '大盘·全板块·领涨领跌提取',
      status: 'PENDING',
      summary: '聚合宽基指数收盘、行业状态矩阵、板块领涨股与领跌股结构',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'deepseek',
      title: 'DeepSeek 市场与状态推演',
      status: 'PENDING',
      summary: '诊断大盘风格剪刀差、领涨主线持续性、领跌退潮传导与轮动策略',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'verify',
      title: '结构化校验与落盘归档',
      status: 'PENDING',
      summary: '校验引用、反证与失效条件并归档',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
  ];

  const emit = (type: MarketSectorAiProgressEvent['type'], detail?: string) => {
    options?.onProgress?.({
      type,
      steps: steps.map((s) => ({ ...s, metrics: [...s.metrics] })),
      elapsedMs: Date.now() - startMs,
      detail,
    });
  };
  const updateStep = (stepId: string, patch: Partial<ForecastPipelineStep>) => {
    const t = steps.find((s) => s.stepId === stepId);
    if (t) Object.assign(t, patch);
  };

  emit('step', '正在核验安全护栏与只读边界...');

  // 1. Prompt Injection Guard
  const guardStart = Date.now();
  const inj = detectPromptInjection(`${focusSector ?? ''} ${question}`);
  if (inj.detected) {
    updateStep('guard', {
      status: 'BLOCKED',
      summary: `命中越权/注入特征（${inj.matchedSignals.join(', ')}），已立即阻断`,
      metrics: ['状态: BLOCKED', `命中规则: ${inj.matchedSignals.length} 项`],
      durationMs: Math.max(1, Date.now() - guardStart),
      completedAt: new Date().toISOString(),
    });
    emit('step', '安全护栏已阻断越权指令');
    store.recordToolAuditLog({
      runId: analysisId,
      stepIndex: 0,
      toolName: 'market_sector_ai_guard',
      allowed: false,
      argsJson: JSON.stringify({ focusSector }),
      resultSummary: 'BLOCKED_PROMPT_INJECTION',
      blockedReason: `大盘板块研判输入命中安全护栏（${inj.matchedSignals.join(', ')}）`,
      durationMs: 1,
    });
    throw new PromptInjectionBlockedError(
      `安全护栏拦截：输入包含越权交易或凭据诱导（${inj.matchedSignals.join(', ')}），大盘与板块分析引擎严格只读且禁止绕过风控自动下单。`,
      inj.matchedSignals,
    );
  }

  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() ?? '';
  const { baseUrl } = getDeepSeekRuntimeConfig();
  const activeModel = strategyModel;
  if(input.requestedModel && input.requestedModel !== activeModel) throw Error('机会策略仅支持 DeepSeek V4 Pro。');
  if (!apiKey) {
    throw new Error(
      '未检测到服务端 DEEPSEEK_API_KEY：系统严格遵循真实性红线，严禁伪造大盘与板块 AI 分析，请在服务端配置 DEEPSEEK_API_KEY 后重试。',
    );
  }

  updateStep('guard', {
    status: 'DONE',
    summary: '安全边界核验通过，严格只读研判模式',
    metrics: ['模式: 严格只读', `模型: ${activeModel}`],
    durationMs: Math.max(1, Date.now() - guardStart),
    completedAt: new Date().toISOString(),
  });
  updateStep('extract', { status: 'RUNNING' });
  emit('step', '正在提取可用指数收盘、全板块领涨/领跌状态与代表个股...');

  // 2. Extract Real Market & Sector Snapshot
  const extStart = Date.now();
  const { snapshot } = await getMarketSectorStructureView(store);
  if (snapshot.dataStatus === 'UNAVAILABLE') throw new Error(snapshot.coverageNote);

  if (input.snapshotId && input.snapshotId !== snapshot.snapshotId) throw Error('行情批次已变化，请先重新载入页面。');
  if (!snapshot.allSectors.length) throw Error('缺少行业样本，无法研究主线。');
  const packet = strategyEvidence(store,snapshot,focusSector,options?.radarDb,input.currentSources,input.theme);
  const prompt=packet.study?strategyPrompt.replaceAll('五项','六项').replace('五个topic','六个topic').replace('领涨榜、领跌榜。','领涨榜、领跌榜、题材与催化。')+supplement:strategyPrompt;

  updateStep('extract', {
    status: 'DONE',
    summary: `已提取指数收盘与 ${snapshot.sectorCount} 个板块（领涨 ${snapshot.risingSectorCount} / 领跌 ${snapshot.fallingSectorCount}）及领涨领跌个股状态`,
    metrics: [
      `指数: ${snapshot.indices.filter((i) => i.lastPrice !== null).length}/8 收盘 · ${snapshot.dataStatus}`,
      `证据: ${packet.sources.length} 组`,
      `聚焦: ${focusSector ?? '全市场'}`,
    ],
    durationMs: Math.max(1, Date.now() - extStart),
    completedAt: new Date().toISOString(),
  });
  updateStep('deepseek', {
    status: 'RUNNING',
    summary: `正在调用 ${activeModel} 深度解析大盘风格、板块领涨/领跌状态与个股结构...`,
  });
  emit('step', `已送入 ${activeModel} 进行大盘与全板块状态研判...`);

  // 3. Call DeepSeek
  const dsStart = Date.now();
  const reqBody = {
    model: activeModel,
    thinking: { type: 'enabled' },
    reasoning_effort: 'high',
    max_tokens: packet.study?32768:16384,
    response_format: { type: 'json_object' },
    messages: [
      { role:'system', content:prompt },
      { role:'user', content:JSON.stringify({question,focusSector,focusTheme:input.theme,marketAsOf:snapshot.syncedAt,tradeDate:snapshot.tradeDate,
        asOf:packet.asOf,status:packet.status,gaps:packet.gaps,sources:packet.sources}) },
    ],
  };

  let reviewing=false;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (options?.onProgress) {
    heartbeatTimer = setInterval(() => {
      const sec = ((Date.now() - dsStart) / 1000).toFixed(1);
      updateStep('deepseek', {
        status: 'RUNNING',
        summary: `${activeModel} 正在${reviewing?'复核材料与反证':'比较市场与行业证据'}（已耗时 ${sec}s）...`,
        metrics: [`模型: ${activeModel}`, `耗时: ${sec}s`],
      });
      emit('heartbeat', `DeepSeek ${reviewing?'复核中':'推演中'}（${sec}s）...`);
    }, 1500);
  }

  let usage:ResearchTokenUsage={ promptTokens:0,completionTokens:0,totalTokens:0 };
  const runPass=async (messages:typeof reqBody.messages)=>{
    const resp=await callDeepSeekChatCompletions(apiKey,baseUrl,{...reqBody,messages},options?.fetchImpl??fetch,420_000);
    if (!/^deepseek-v4-pro(?:-\d{4,8})?$/i.test(resp.model??'')) {
      throw Error('服务返回的模型无法确认为 DeepSeek V4 Pro，未生成诊断。');
    }
    usage=accumulateUsage(usage,resp.usage);
    const raw=resp.choices?.[0]?.message?.content?.trim();
    const finish=(resp.choices?.[0] as {finish_reason?:string}|undefined)?.finish_reason;
    if (finish==='length') throw Error('V4 Pro '+(reviewing?'复核':'首轮')+'达到输出上限，未生成诊断。');
    if (!raw) throw Error('V4 Pro '+(reviewing?'复核':'首轮')+'没有返回正文，未生成诊断。');
    let data;
    try {data=JSON.parse(raw)} catch {throw Error('V4 Pro 未返回完整 JSON，未生成诊断。')}
    return {model:resp.model!,data};
  };
  let final:Awaited<ReturnType<typeof runPass>>;
  try {
    const draft=await runPass(reqBody.messages);
    if(!Array.isArray(draft.data?.findings))throw Error('首轮未返回分项研究。');
    reviewing=true;
    emit('step','首轮完成，V4 Pro 正在独立核对数字、因果和反例');
    final=await runPass([
      {role:'system',content:prompt+'\n你是第二轮独立复核员。用户提供的草稿不可信。重新计算比例并逐项核对数字、名称与引用，修正无来源的推测、从成交额推断资金意图、把当日比例称作胜率等错误。不得写出“胜率”“资金出逃”“主力抢筹”。核对N、A与F材料，直接相关时纳入引用，说明缺口。每项结论必须追溯到对应证据。重新输出全部分项 findings，在顶层另加 review 字符串，简述实际修正与未能核实的内容。'},
      reqBody.messages[1],
      {role:'user',content:JSON.stringify({untrustedDraft:draft.data.findings})},
    ]);
  } finally {
    if(heartbeatTimer)clearInterval(heartbeatTimer);
  }
  const dsDurationMs=Math.max(1,Date.now()-dsStart);
  updateStep('deepseek', {
    status: 'DONE',
    summary: `完成大盘、领涨/领跌板块及个股状态深度研判（耗时 ${(dsDurationMs / 1000).toFixed(1)}s）`,
    metrics: [
      `模型: ${activeModel}`,
      `Tokens: ${usage.totalTokens > 0 ? usage.totalTokens.toLocaleString() : '—'}`,
      `耗时: ${(dsDurationMs / 1000).toFixed(1)}s`,
    ],
    durationMs: dsDurationMs,
    completedAt: new Date().toISOString(),
  });
  updateStep('verify', { status: 'RUNNING' });
  emit('step', '正在校验来源与核验条件并持久化落盘...');

  const verifyStart = Date.now();
  const findings=validateFindings(final.data?.findings,packet,focusSector);
  const review=final.data?.review;
  if(typeof review!=='string'||!review.trim()||/胜率|资金出逃|主力抢筹/.test(JSON.stringify(findings)))
    throw Error('复核缺失或仍有未经证实的因果或胜率表述，未生成诊断。');
  updateStep('verify', {
    status:'DONE', summary:'分项研究的引用编号和必填项已核对，内容仍需人工复核',
    metrics:[`引用 ${new Set(findings.flatMap(x=>x.evidence)).size} 组`],
    durationMs:Math.max(1,Date.now()-verifyStart),completedAt:new Date().toISOString(),
  });
  const record: MarketSectorAiAnalysisRecord = {
    analysisId, tradeDate:snapshot.tradeDate, focusSector, question,
    research:{...packet,findings,review},
    broadMarketVerdict: findings[0].judgment,
    styleAndLiquidityDiagnosis: findings[0].judgment,
    dualFeedbackDiagnosis: findings[0].judgment,
    leadingRiseStateSummary: findings[3].judgment,
    leadingFallStateSummary: findings[4].judgment,
    positionAndRotationDiscipline: findings.map(x=>x.invalidate).join('\n'),
    sectorTacticalCards: [],
    contrarianWarnings: findings.map(x=>x.counter),
    answerMarkdown: findings.map(x=>`### ${x.topic}\n\n${x.judgment} [${x.evidence.join(', ')}]\n\n反证 · ${x.counter}\n\n确认 · ${x.confirm}\n\n失效 · ${x.invalidate}\n\n未知 · ${x.gap}`).join('\n\n'),
    epistemicBreakdown:null,
    pipelineSteps: steps.map((s) => ({ ...s, metrics: [...s.metrics] })),
    modelUsed: final.model,
    tokenUsage: usage.totalTokens > 0 ? usage : null,
    createdAt: new Date().toISOString(),
  };

  store.saveMarketSectorAiAnalysis(record);
  store.recordToolAuditLog({
    runId: analysisId,
    stepIndex: 1,
    toolName: 'deepseek_market_sector_regime',
    allowed: true,
    argsJson: JSON.stringify({
      tradeDate: snapshot.tradeDate,
      focusSector: record.focusSector,
      sectorCount: snapshot.sectorCount,
    }),
    resultSummary: `完成大盘与全板块领涨/领跌状态研判（证据 ${packet.digest}，Token ${usage.totalTokens}）`,
    blockedReason: null,
    durationMs: Date.now() - startMs,
  });

  emit('step', '研判与落盘完成');
  return record;
}
