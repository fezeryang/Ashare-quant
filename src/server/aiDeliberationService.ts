import crypto from 'node:crypto';
import {
  applySectorDeliberationOverlay,
  applyShortTermDeliberationOverlay,
  buildMarketSectorDeliberationPrompts,
  buildShortTermRoleDeliberationPrompts,
  parseMarketSectorDeliberationOutput,
  parseShortTermRoleDeliberationOutput,
} from '../core/aiDeliberation.ts';
import { normalizeThinkingEffort } from '../core/harnessGuard.ts';
import type {
  AiDeliberationJobRecord,
  AiDeliberationScope,
  AiDeliberationStageProgress,
  LlmCircuitState,
  LlmProvider,
  LlmProvidersRuntimeMeta,
  LlmResilienceOverview,
  MarketSectorStructureSnapshot,
  ResearchTokenUsage,
  ShortTermRadarSnapshot,
  ThinkingEffort,
} from '../domain/types.ts';
import {
  accumulateUsage,
  callLlmChatCompletions,
  getLlmProvidersRuntimeMeta,
  getServerLlmResilienceOverview,
  type LlmResilienceOptions,
  resolveServerLlmExecution,
} from './aiHarnessService.ts';
import { fetchPublic7x24NewsFlashes } from './shortTermRadarService.ts';
import type { InvestmentStore } from './storage.ts';

const VALID_SCOPES = new Set<AiDeliberationScope>([
  'MARKET_SECTOR_TAXONOMY',
  'SHORT_TERM_ROLES',
]);

interface ActiveJobEntry {
  jobId: string;
  promise: Promise<AiDeliberationJobRecord>;
}

const activeJobsByKey = new Map<string, ActiveJobEntry>();
const activeJobsById = new Map<string, Promise<AiDeliberationJobRecord>>();

export function parseDeliberationScope(raw: unknown): AiDeliberationScope {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!VALID_SCOPES.has(s as AiDeliberationScope)) {
    throw new Error(
      `不支持的后台 AI 研判范围：${s || '(空)'}（仅允许 MARKET_SECTOR_TAXONOMY 或 SHORT_TERM_ROLES）`,
    );
  }
  return s as AiDeliberationScope;
}

function buildInitialStages(modelUsed: string): AiDeliberationStageProgress[] {
  return [
    {
      stageId: 'collect',
      label: '多源证据聚合',
      status: 'PENDING',
      detail: '聚合大盘/板块多日量价、换手、双环反馈与 7×24 快讯',
      durationMs: null,
    },
    {
      stageId: 'think',
      label: `${modelUsed} 深度推演`,
      status: 'PENDING',
      detail: '多源交叉核验并纠偏简单阈值标签，输出思考后定性',
      durationMs: null,
    },
    {
      stageId: 'crosscheck',
      label: '白名单与证伪核验',
      status: 'PENDING',
      detail: '严格过滤幻觉标的/非法枚举并计算初筛修正对照',
      durationMs: null,
    },
    {
      stageId: 'persist',
      label: 'SQLite 持久化落盘',
      status: 'PENDING',
      detail: '原子写入 AI 深度研判结论，供大盘与情报全站复用',
      durationMs: null,
    },
  ];
}

export function enrichMarketSectorSnapshotWithAiDeliberation(
  store: InvestmentStore,
  snapshot: MarketSectorStructureSnapshot,
): MarketSectorStructureSnapshot {
  const { sectorVerdicts, stockVerdicts } = store.getAiDeliberatedVerdicts(
    'MARKET_SECTOR_TAXONOMY',
    snapshot.tradeDate,
  );
  const latestJob = store.getLatestAiDeliberationJob(
    'MARKET_SECTOR_TAXONOMY',
    snapshot.tradeDate,
  );
  return applySectorDeliberationOverlay(snapshot, sectorVerdicts, stockVerdicts, latestJob);
}

export function enrichShortTermRadarSnapshotWithAiDeliberation(
  store: InvestmentStore,
  snapshot: ShortTermRadarSnapshot,
): ShortTermRadarSnapshot {
  const { stockVerdicts } = store.getAiDeliberatedVerdicts('SHORT_TERM_ROLES', snapshot.tradeDate);
  const latestJob = store.getLatestAiDeliberationJob('SHORT_TERM_ROLES', snapshot.tradeDate);
  return applyShortTermDeliberationOverlay(snapshot, stockVerdicts, latestJob);
}

export interface EnqueueDeliberationInput {
  scope: AiDeliberationScope;
  requestedModel?: string | null;
  thinkingEffort?: ThinkingEffort | null;
  triggerSource?: 'MANUAL' | 'AUTO_AFTER_SYNC';
}

export interface DeliberationRuntimeOptions {
  fetchImpl?: typeof fetch;
  apiKeyOverride?: string;
  baseUrlOverride?: string;
  resilience?: LlmResilienceOptions;
}

/**
 * Enqueue a non-blocking background AI deliberation job using the selected model or server default.
 * Supports both DeepSeek and MiniMax Token/Coding Plan with configurable thinking effort.
 * Deduplicates concurrent running jobs per (scope, tradeDate).
 * NEVER fabricates verdicts if server API keys are missing or upstream fails.
 */
export function enqueueAiDeliberationJob(
  store: InvestmentStore,
  input: EnqueueDeliberationInput,
  options?: DeliberationRuntimeOptions,
): { job: AiDeliberationJobRecord; alreadyRunning: boolean } {
  const scope = parseDeliberationScope(input.scope);
  const exec = resolveServerLlmExecution({
    requestedModel: input.requestedModel,
    complexity: 'COMPLEX_MULTI_SOURCE',
    thinkingEffort: normalizeThinkingEffort(input.thinkingEffort, 'high'),
    apiKeyOverride: options?.apiKeyOverride,
    baseUrlOverride: options?.baseUrlOverride,
  });

  // Locate target tradeDate from persisted snapshot
  const marketSnap =
    scope === 'MARKET_SECTOR_TAXONOMY' ? store.getLatestMarketSectorSnapshot() : null;
  const radarSnap = scope === 'SHORT_TERM_ROLES' ? store.getLatestShortTermRadarSnapshot() : null;

  if (scope === 'MARKET_SECTOR_TAXONOMY' && !marketSnap) {
    throw new Error('尚无已落盘的大盘与全板块结构快照，请先点击「同步大盘与全板块」后再启动后台 AI 深度研判。');
  }
  if (scope === 'SHORT_TERM_ROLES' && !radarSnap) {
    throw new Error('尚无已落盘的全市场短线雷达快照，请先点击「同步全市场行情与快讯」后再启动后台 AI 角色研判。');
  }

  const tradeDate =
    scope === 'MARKET_SECTOR_TAXONOMY' ? marketSnap!.tradeDate : radarSnap!.tradeDate;
  const dedupeKey = `${scope}::${tradeDate}`;

  const existingActive = activeJobsByKey.get(dedupeKey);
  if (existingActive) {
    const runningRecord = store.getAiDeliberationJob(existingActive.jobId);
    if (
      runningRecord &&
      runningRecord.status !== 'COMPLETED' &&
      runningRecord.status !== 'FAILED'
    ) {
      return { job: runningRecord, alreadyRunning: true };
    }
  }

  const jobId = `aid-${scope === 'MARKET_SECTOR_TAXONOMY' ? 'ms' : 'st'}-${crypto
    .randomUUID()
    .slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  const job: AiDeliberationJobRecord = {
    jobId,
    scope,
    tradeDate,
    status: 'QUEUED',
    currentStageLabel: `已入队，准备调用 ${exec.model}（思考度 ${exec.thinkingEffort}）进行后台多源深度推演`,
    progressPct: 5,
    stages: buildInitialStages(exec.model),
    providerUsed: exec.provider,
    modelUsed: exec.model,
    thinkingEffort: exec.thinkingEffort,
    reasoningSummary: null,
    liveReasoningText: null,
    liveContentChars: 0,
    queuePosition: null,
    retryCount: 0,
    circuitState: 'CLOSED',
    resilienceNote: null,
    triggerSource: input.triggerSource ?? 'MANUAL',
    inputSummary: `交易日 ${tradeDate}（排队中）`,
    sectorVerdictsCount: 0,
    stockVerdictsCount: 0,
    overrideCount: 0,
    errorMessage: null,
    tokenUsage: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
  };

  store.saveAiDeliberationJob(job);

  const workerPromise = executeDeliberationWorker(
    store,
    job,
    {
      provider: exec.provider,
      protocol: exec.protocol,
      thinkingEffort: exec.thinkingEffort,
      apiKey: exec.apiKey,
      baseUrl: exec.baseUrl,
      marketSnap,
      radarSnap,
      fetchImpl: options?.fetchImpl ?? fetch,
      resilience: options?.resilience,
    },
  ).finally(() => {
    const cur = activeJobsByKey.get(dedupeKey);
    if (cur?.jobId === jobId) {
      activeJobsByKey.delete(dedupeKey);
    }
    activeJobsById.delete(jobId);
  });

  activeJobsByKey.set(dedupeKey, { jobId, promise: workerPromise });
  activeJobsById.set(jobId, workerPromise);

  return { job, alreadyRunning: false };
}

export async function waitForActiveDeliberationJob(
  jobId: string,
): Promise<AiDeliberationJobRecord | null> {
  const p = activeJobsById.get(jobId);
  if (!p) return null;
  return p;
}

async function executeDeliberationWorker(
  store: InvestmentStore,
  initialJob: AiDeliberationJobRecord,
  ctx: {
    provider: LlmProvider;
    protocol: 'openai' | 'anthropic';
    thinkingEffort: ThinkingEffort;
    apiKey: string;
    baseUrl: string;
    marketSnap: MarketSectorStructureSnapshot | null;
    radarSnap: ShortTermRadarSnapshot | null;
    fetchImpl: typeof fetch;
    resilience?: LlmResilienceOptions;
  },
): Promise<AiDeliberationJobRecord> {
  // Yield to event loop so HTTP 202 returns immediately before heavy work starts
  await new Promise<void>((resolve) => setImmediate(resolve));

  const job: AiDeliberationJobRecord = {
    ...initialJob,
    stages: initialJob.stages.map((s) => ({ ...s })),
  };

  const persist = () => {
    job.updatedAt = new Date().toISOString();
    store.saveAiDeliberationJob(job);
  };

  const setStage = (
    stageId: AiDeliberationStageProgress['stageId'],
    patch: Partial<AiDeliberationStageProgress>,
  ) => {
    const target = job.stages.find((s) => s.stageId === stageId);
    if (target) Object.assign(target, patch);
  };

  let currentStageId: AiDeliberationStageProgress['stageId'] = 'collect';

  try {
    // Stage 1: Collect multi-source evidence
    const tCollect = Date.now();
    job.status = 'COLLECTING_EVIDENCE';
    job.progressPct = 18;
    job.currentStageLabel = '阶段 1/4 · 正在聚合多源量价、双环反馈与 7×24 快讯证据';
    setStage('collect', { status: 'RUNNING' });
    persist();

    let newsPool = store.getLatestShortTermRadarSnapshot()?.newsFlashes ?? [];
    if (newsPool.length === 0) {
      try {
        newsPool = await fetchPublic7x24NewsFlashes(ctx.fetchImpl);
      } catch {
        newsPool = [];
      }
    }

    const effectiveRadarSnap =
      ctx.radarSnap && ctx.radarSnap.newsFlashes.length === 0 && newsPool.length > 0
        ? { ...ctx.radarSnap, newsFlashes: newsPool }
        : ctx.radarSnap;

    const prompts =
      job.scope === 'MARKET_SECTOR_TAXONOMY'
        ? buildMarketSectorDeliberationPrompts(ctx.marketSnap!, newsPool)
        : buildShortTermRoleDeliberationPrompts(effectiveRadarSnap!);

    job.inputSummary = prompts.inputSummary;
    setStage('collect', {
      status: 'DONE',
      detail: prompts.inputSummary,
      durationMs: Math.max(1, Date.now() - tCollect),
    });

    // Stage 2: Deep multi-source reasoning via deepseek-v4-pro
    currentStageId = 'think';
    const tThink = Date.now();
    job.status = 'DEEP_THINKING';
    job.progressPct = 42;
    job.currentStageLabel = `阶段 2/4 · ${job.modelUsed} 正在交叉推演并纠偏规则标签`;
    setStage('think', {
      status: 'RUNNING',
      detail: `已将多源结构与快讯送入 ${job.modelUsed} 进行深度研判...`,
    });
    persist();

    const isReasoner = job.modelUsed === 'deepseek-reasoner';
    const reqBody: Record<string, unknown> = {
      model: job.modelUsed,
      messages: [
        { role: 'system', content: prompts.systemPrompt },
        { role: 'user', content: prompts.userPayload },
      ],
    };
    if (!isReasoner) {
      reqBody.temperature = 0.2;
      reqBody.response_format = { type: 'json_object' };
    }

    let latestThinkingChars = 0;
    let latestContentChars = 0;
    let latestThinkingText = '';
    const flushLiveSnapshot = () => {
      const sec = ((Date.now() - tThink) / 1000).toFixed(1);
      const streamHint =
        latestThinkingChars > 0 || latestContentChars > 0
          ? `（已生成思考 ${latestThinkingChars} 字 · 结论 ${latestContentChars} 字）`
          : job.resilienceNote
            ? `（${job.resilienceNote}）`
            : `（流式等待首字分片，${sec}s）`;
      job.progressPct = Math.min(76, 42 + Math.floor((Date.now() - tThink) / 3000));
      job.currentStageLabel = `阶段 2/4 · ${job.modelUsed} 深度推演中 ${streamHint}`;
      job.liveReasoningText = latestThinkingText ? latestThinkingText.slice(-6000) : job.liveReasoningText ?? null;
      job.liveContentChars = latestContentChars;
      setStage('think', {
        status: 'RUNNING',
        detail: `${job.modelUsed}（思考度 ${ctx.thinkingEffort}）正在多维度交叉推理与反方检验（${sec}s ${streamHint}）`,
      });
      persist();
    };

    const heartbeat = setInterval(flushLiveSnapshot, 1800);

    let resp;
    try {
      resp = await callLlmChatCompletions(
        ctx.apiKey,
        ctx.baseUrl,
        reqBody,
        ctx.fetchImpl,
        320_000,
        {
          provider: ctx.provider,
          protocol: ctx.protocol,
          thinkingEffort: ctx.thinkingEffort,
          idleTimeoutMs: 150_000,
          resilience: {
            priority: 'BACKGROUND',
            ...ctx.resilience,
            onResilience: (tel) => {
              ctx.resilience?.onResilience?.(tel);
              job.circuitState = tel.circuitState;
              job.queuePosition = tel.queuePosition ?? null;
              if (tel.phase === 'RETRY_WAIT') {
                job.retryCount = tel.attempt ?? (job.retryCount ?? 0) + 1;
              }
              job.resilienceNote = tel.message ?? null;
              if (tel.phase === 'QUEUED' || tel.phase === 'RETRY_WAIT' || tel.phase === 'CIRCUIT_OPEN') {
                flushLiveSnapshot();
              }
            },
          },
          onDelta: (info) => {
            latestThinkingChars = info.thinkingChars;
            latestContentChars = info.contentChars;
            if (info.thinkingText) {
              latestThinkingText = info.thinkingText;
            }
          },
        },
      );
    } finally {
      clearInterval(heartbeat);
    }

    const usage: ResearchTokenUsage = accumulateUsage(
      { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      resp.usage,
    );
    const rawContent = resp.choices?.[0]?.message?.content?.trim() ?? '';
    if (!rawContent) {
      throw new Error(`${job.modelUsed} 未返回有效的结构化研判内容`);
    }

    const thinkMs = Math.max(1, Date.now() - tThink);
    job.tokenUsage = usage;
    job.reasoningSummary = resp.reasoningSummary ?? null;
    job.liveReasoningText = latestThinkingText ? latestThinkingText.slice(-6000) : null;
    job.liveContentChars = latestContentChars;
    job.queuePosition = null;
    job.circuitState = 'CLOSED';
    setStage('think', {
      status: 'DONE',
      detail: `完成多源深度推演（耗时 ${(thinkMs / 1000).toFixed(1)}s，Tokens ${usage.totalTokens > 0 ? usage.totalTokens.toLocaleString() : '—'}）`,
      durationMs: thinkMs,
    });

    // Stage 3: Strict cross-check & override diff audit
    currentStageId = 'crosscheck';
    const tCheck = Date.now();
    job.status = 'CROSS_CHECKING';
    job.progressPct = 82;
    job.currentStageLabel = '阶段 3/4 · 正在执行代码白名单、枚举规范与初筛纠偏核验';
    setStage('crosscheck', { status: 'RUNNING' });
    persist();

    const deliberatedAt = new Date().toISOString();
    let sectorVerdicts: ReturnType<typeof parseMarketSectorDeliberationOutput>['sectorVerdicts'] = [];
    let stockVerdicts: ReturnType<typeof parseShortTermRoleDeliberationOutput>['stockVerdicts'] = [];
    let overrideCount = 0;

    if (job.scope === 'MARKET_SECTOR_TAXONOMY') {
      const parsed = parseMarketSectorDeliberationOutput(rawContent, ctx.marketSnap!, {
        modelUsed: job.modelUsed,
        jobId: job.jobId,
        deliberatedAt,
      });
      sectorVerdicts = parsed.sectorVerdicts;
      stockVerdicts = parsed.stockVerdicts;
      overrideCount = parsed.overrideCount;
    } else {
      const parsed = parseShortTermRoleDeliberationOutput(rawContent, ctx.radarSnap!, {
        modelUsed: job.modelUsed,
        jobId: job.jobId,
        deliberatedAt,
      });
      stockVerdicts = parsed.stockVerdicts;
      overrideCount = parsed.overrideCount;
    }

    setStage('crosscheck', {
      status: 'DONE',
      detail: `通过白名单核验：${sectorVerdicts.length} 个板块 + ${stockVerdicts.length} 只标的（AI 修正量化初筛 ${overrideCount} 处）`,
      durationMs: Math.max(1, Date.now() - tCheck),
    });

    // Stage 4: Persist verdicts atomically to SQLite
    currentStageId = 'persist';
    const tPersist = Date.now();
    setStage('persist', { status: 'RUNNING' });
    job.progressPct = 95;
    job.currentStageLabel = '阶段 4/4 · 正在将 AI 深度研判结论持久化至 SQLite';
    persist();

    store.upsertAiDeliberatedVerdicts(
      job.scope,
      job.tradeDate,
      job.jobId,
      job.modelUsed,
      sectorVerdicts,
      stockVerdicts,
    );

    const completedAt = new Date().toISOString();
    setStage('persist', {
      status: 'DONE',
      detail: `已落盘至 SQLite，刷新页面不丢失（${completedAt.slice(11, 19)} UTC）`,
      durationMs: Math.max(1, Date.now() - tPersist),
    });

    job.status = 'COMPLETED';
    job.progressPct = 100;
    job.sectorVerdictsCount = sectorVerdicts.length;
    job.stockVerdictsCount = stockVerdicts.length;
    job.overrideCount = overrideCount;
    job.completedAt = completedAt;
    job.queuePosition = null;
    job.circuitState = 'CLOSED';
    job.currentStageLabel = `已完成 ${job.modelUsed} 后台深度研判（${sectorVerdicts.length > 0 ? `${sectorVerdicts.length} 板块 / ` : ''}${stockVerdicts.length} 标的，纠偏初筛 ${overrideCount} 处）`;
    persist();

    return job;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '后台 AI 深度研判执行失败';
    const tripped = /熔断保护/.test(msg);
    const nextCircuit: LlmCircuitState = tripped ? 'OPEN' : job.circuitState ?? 'CLOSED';
    setStage(currentStageId, { status: 'FAILED', detail: msg });
    job.status = 'FAILED';
    job.errorMessage = msg;
    job.queuePosition = null;
    job.circuitState = nextCircuit;
    job.resilienceNote = msg;
    job.currentStageLabel = `后台 AI 研判失败（保持量化初筛标注，未伪造任何结论）`;
    persist();
    return job;
  }
}

export function maybeAutoEnqueueDeliberation(
  store: InvestmentStore,
  scope: AiDeliberationScope,
): AiDeliberationJobRecord | null {
  const meta = getLlmProvidersRuntimeMeta();
  if (!meta.anyConfigured) return null;

  const tradeDate =
    scope === 'MARKET_SECTOR_TAXONOMY'
      ? store.getLatestMarketSectorSnapshot()?.tradeDate
      : store.getLatestShortTermRadarSnapshot()?.tradeDate;
  if (!tradeDate) return null;

  const latest = store.getLatestAiDeliberationJob(scope, tradeDate);
  // If a prior completed job was generated on severely sparse data (e.g. <= 8 sectors or < 5 stocks)
  // while the newly synced snapshot now has full-market coverage, allow re-running deliberation!
  const currentFullSectors =
    scope === 'MARKET_SECTOR_TAXONOMY'
      ? (store.getLatestMarketSectorSnapshot()?.sectorCount ?? 0)
      : 0;
  const currentShortTermUniverse =
    scope === 'SHORT_TERM_ROLES'
      ? (store.getLatestShortTermRadarSnapshot()?.sentiment.universeCount ?? 0)
      : 0;
  const priorWasSparse =
    (scope === 'MARKET_SECTOR_TAXONOMY' &&
      latest?.status === 'COMPLETED' &&
      latest.sectorVerdictsCount < 8 &&
      currentFullSectors >= 20) ||
    (scope === 'SHORT_TERM_ROLES' &&
      latest?.status === 'COMPLETED' &&
      latest.stockVerdictsCount < 5 &&
      currentShortTermUniverse >= 100);

  if (
    latest &&
    !priorWasSparse &&
    (latest.status === 'COMPLETED' ||
      latest.status === 'QUEUED' ||
      latest.status === 'COLLECTING_EVIDENCE' ||
      latest.status === 'DEEP_THINKING' ||
      latest.status === 'CROSS_CHECKING')
  ) {
    return latest;
  }

  try {
    const { job } = enqueueAiDeliberationJob(store, {
      scope,
      requestedModel: meta.defaultComplexModel,
      thinkingEffort: meta.defaultThinkingEffort,
      triggerSource: 'AUTO_AFTER_SYNC',
    });
    return job;
  } catch {
    return null;
  }
}

/**
 * Async entry point for POST /api/ai-deliberation/trigger:
 * If the target scope snapshot has not yet been persisted in SQLite, automatically invokes the real
 * sync callback first (zero fabrication — real public/authorized data only) before enqueueing the job.
 */
export async function ensureSnapshotAndEnqueueDeliberationJob(
  store: InvestmentStore,
  input: EnqueueDeliberationInput,
  syncCallbacks: {
    syncMarketSector?: () => Promise<unknown>;
    syncShortTermRadar?: () => Promise<unknown>;
  },
  options?: DeliberationRuntimeOptions,
): Promise<{ job: AiDeliberationJobRecord; alreadyRunning: boolean; autoSyncedSnapshot: boolean }> {
  const scope = parseDeliberationScope(input.scope);
  let autoSyncedSnapshot = false;

  if (scope === 'MARKET_SECTOR_TAXONOMY' && !store.getLatestMarketSectorSnapshot()) {
    if (syncCallbacks.syncMarketSector) {
      await syncCallbacks.syncMarketSector();
      autoSyncedSnapshot = Boolean(store.getLatestMarketSectorSnapshot());
    }
  } else if (scope === 'SHORT_TERM_ROLES' && !store.getLatestShortTermRadarSnapshot()) {
    if (syncCallbacks.syncShortTermRadar) {
      await syncCallbacks.syncShortTermRadar();
      autoSyncedSnapshot = Boolean(store.getLatestShortTermRadarSnapshot());
    }
  }

  const res = enqueueAiDeliberationJob(store, input, options);
  return { ...res, autoSyncedSnapshot };
}

export function getAiDeliberationStatusSummary(store: InvestmentStore): {
  marketSectorJob: AiDeliberationJobRecord | null;
  shortTermJob: AiDeliberationJobRecord | null;
  recentJobs: AiDeliberationJobRecord[];
  defaultComplexModel: string;
  deepseekConfigured: boolean;
  llmProviders: LlmProvidersRuntimeMeta;
  llmResilience: LlmResilienceOverview;
} {
  const llmProviders = getLlmProvidersRuntimeMeta();
  return {
    marketSectorJob: store.getLatestAiDeliberationJob('MARKET_SECTOR_TAXONOMY'),
    shortTermJob: store.getLatestAiDeliberationJob('SHORT_TERM_ROLES'),
    recentJobs: store.listAiDeliberationJobs(undefined, 10),
    defaultComplexModel: llmProviders.defaultComplexModel,
    deepseekConfigured: llmProviders.anyConfigured,
    llmProviders,
    llmResilience: getServerLlmResilienceOverview(),
  };
}
