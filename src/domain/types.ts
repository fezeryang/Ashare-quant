/**
 * Investment OS — Canonical Domain Types & Interface Contracts
 * Aligned with docs/architecture/DOMAIN_MODEL.md & INTERFACE_CONTRACTS.md
 */

export type OperationMode =
  | 'M0_FEASIBILITY'
  | 'RESEARCH_OBSERVE'
  | 'SHADOW_SIM'
  | 'MANUAL_ASSIST_LIVE'
  | 'AUTHORIZED_AUTO_LIVE';

export type DataOriginTag =
  | 'REAL_PUBLIC_PROBE'
  | 'REAL_AUTHORIZED'
  | 'DELAYED'
  | 'SIMULATED'
  | 'UNAVAILABLE';

export type LlmProvider = 'DEEPSEEK' | 'MINIMAX';

export type ThinkingEffort = 'low' | 'medium' | 'high' | 'max';

export interface LlmModelOption {
  id: string;
  provider: LlmProvider;
  label: string;
  supportsThinkingEffort: boolean;
  recommendedForComplex?: boolean;
}

export interface LlmProvidersRuntimeMeta {
  deepseek: {
    configured: boolean;
    model: string;
    availableModels: string[];
  };
  minimax: {
    configured: boolean;
    model: string;
    baseUrlProtocol: 'openai' | 'anthropic';
    availableModels: string[];
  };
  anyConfigured: boolean;
  defaultComplexModel: string;
  defaultThinkingEffort: ThinkingEffort;
  availableModels: string[];
  modelOptions: LlmModelOption[];
}

export interface LlmProbeAttempt {
  baseUrl: string;
  protocol: 'openai' | 'anthropic';
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export interface LlmProbeResult {
  ok: boolean;
  provider: LlmProvider;
  modelTested: string;
  thinkingEffort: ThinkingEffort;
  verifiedBaseUrl: string | null;
  verifiedProtocol: 'openai' | 'anthropic' | null;
  latencyMs: number;
  pulledModels: string[];
  modelsCatalogNote: string;
  replyPreview: string | null;
  reasoningSummary: string | null;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
  attempts: LlmProbeAttempt[];
  error: string | null;
  checkedAt: string;
}

export type AShareExchange = 'SH' | 'SZ' | 'BJ';

export type AShareBoard = 'SH_MAIN' | 'SZ_MAIN' | 'CHINEXT' | 'STAR' | 'BSE';

export type StStatus = 'NORMAL' | 'ST' | 'STAR_ST';

export type ListingStatus = 'LISTED' | 'SUSPENDED' | 'DELISTED';

export type AdjustmentType = 'NONE' | 'QFQ' | 'HFQ';

export interface Instrument {
  symbol: string; // e.g., "600519.SH"
  code: string; // e.g., "600519"
  exchange: AShareExchange;
  board: AShareBoard;
  name: string;
  stStatus: StStatus;
  listingStatus: ListingStatus;
  lotSize: number; // 100 shares for A-share buys
  tickSize: number; // 0.01 CNY
  currency: 'CNY';
}

export interface MarketSnapshot {
  symbol: string;
  name: string;
  source: string;
  origin: DataOriginTag;
  lastPrice: number | null;
  prevClose: number | null;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
  changePct: number | null;
  volumeLots: number | null; // 手 (100 shares)
  turnoverCny: number | null; // CNY
  eventTime: string; // ISO-8601 or exchange local time string
  receivedTime: string; // ISO-8601 UTC
  latencyMs: number;
  bid1?: number | null;
  ask1?: number | null;
  notes?: string;
}

export interface DailyBar {
  date: string; // YYYY-MM-DD
  open: number;
  close: number;
  high: number;
  low: number;
  volumeLots: number;
  adjustment: AdjustmentType;
  origin: DataOriginTag;
  source: string;
}

export interface AnnouncementItem {
  announcementId: string;
  secCode: string;
  secName: string;
  title: string;
  disclosedTime: string; // ISO-8601 Asia/Shanghai
  receivedTime: string;
  adjunctUrl: string;
  source: 'CNINFO';
  origin: DataOriginTag;
}

export interface EndpointProbeResult {
  id: string;
  name: string;
  url: string;
  status: 'OK' | 'ERROR';
  httpStatus: number | null;
  latencyMs: number;
  receivedTime: string;
  origin: DataOriginTag;
  encoding?: string;
  byteLength?: number;
  errorMessage?: string;
}

export interface MarketProbeBundle {
  symbol: string;
  probedAt: string;
  endpoints: EndpointProbeResult[];
  primarySnapshot: MarketSnapshot | null;
  crossCheckSnapshots: MarketSnapshot[];
  dailyBars: DailyBar[];
  announcements: AnnouncementItem[];
}

export type OrderSide = 'BUY' | 'SELL';

export interface OrderIntent {
  clientOrderId: string;
  symbol: string;
  board: AShareBoard;
  stStatus: StStatus;
  listingStatus: ListingStatus;
  side: OrderSide;
  limitPrice: number;
  quantity: number;
  prevClose: number;
  availableCashCny: number;
  sellableShares: number;
  totalPortfolioEquityCny: number;
  existingPositionValueCny: number;
  maxSinglePositionWeight: number; // e.g., 0.25
  quoteReceivedAtIso: string;
  nowIso: string;
  maxQuoteAgeSeconds: number;
  operationMode: OperationMode;
  allowSimulatedExecution?: boolean;
}

export interface RiskCheckDecision {
  approved: boolean;
  reasons: string[];
  checkedAtIso: string;
  upperLimitPrice: number;
  lowerLimitPrice: number;
  estimatedOrderValueCny: number;
  projectedWeight: number;
}

export interface PitRecord {
  id: string;
  availableTimeIso: string;
  disclosedTimeIso: string;
}

export type Timeframe = 'day' | 'week' | 'month';

export interface WatchlistInstrument {
  symbol: string;
  code: string;
  exchange: AShareExchange;
  board: AShareBoard;
  name: string;
  industry: string;
  pinyin?: string;
  listDate?: string;
  stStatus: StStatus;
  listingStatus: ListingStatus;
  inWatchlist: boolean;
  latestPrice: number | null;
  changePct: number | null;
  latestUpdatedAt: string | null;
}

export interface DataQualityEvent {
  id: number;
  sourceId: string;
  symbol: string;
  status: 'OK' | 'FAILOVER' | 'ERROR';
  httpStatus: number | null;
  latencyMs: number;
  message: string;
  recordedAt: string;
}

export interface ReplayTick {
  id: number;
  symbol: string;
  source: string;
  origin: DataOriginTag;
  lastPrice: number | null;
  prevClose: number | null;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
  volumeLots: number | null;
  turnoverCny: number | null;
  eventTime: string;
  receivedAt: string;
  latencyMs: number;
}

export interface LatencyStats {
  sampleCount: number;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
}

export interface StockDailyBasicMetrics {
  symbol: string;
  tradeDate: string;
  close: number | null;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  peTtm: number | null;
  pb: number | null;
  psTtm: number | null;
  dvTtmPct: number | null;
  totalMvCny: number | null;
  circMvCny: number | null;
  origin: DataOriginTag;
  source: string;
}

export interface InstrumentPriceLimits {
  limitRatioPct: number; // e.g., 10, 20, 30, 5
  upperLimitPrice: number | null;
  lowerLimitPrice: number | null;
  lotSize: number;
  tickSize: number;
}

export interface MajorIndexQuote {
  symbol: string;
  name: string;
  lastPrice: number | null;
  prevClose: number | null;
  changePct: number | null;
  turnoverCny: number | null;
  eventTime: string;
  receivedTime: string;
  latencyMs: number;
  source: string;
  origin: DataOriginTag;
}

export interface IndustryBreadthItem {
  industry: string;
  industrySource: string;
  totalInstruments: number;
  cachedWithQuote: number;
  advancingCount: number;
  decliningCount: number;
  avgChangePct: number | null;
}

export interface MarketPanoramaBundle {
  fetchedAt: string;
  indices: MajorIndexQuote[];
  breadth: CachedMarketBreadthSummary & {
    totalCachedTurnoverCny: number;
    boardLimitUpCount: number;
    boardLimitDownCount: number;
  };
  industryBreakdown: IndustryBreadthItem[];
}

export interface NormalizedCompareSeries {
  symbol: string;
  name: string;
  adjustment: AdjustmentType;
  baseDate: string;
  baseClose: number;
  latestPctChange: number;
  source: string;
  origin: DataOriginTag;
  points: Array<{ time: string; value: number; close: number }>;
}

export interface TerminalWorkspacePreset {
  id: string;
  name: string;
  symbol: string;
  timeframe: Timeframe;
  adjustment: AdjustmentType;
  boardFilter: string;
  compareSymbols: string[];
  indicators: {
    ma5: boolean;
    ma20: boolean;
    ma60: boolean;
    boll: boolean;
  };
  updatedAt: string;
}

export interface TerminalResearchContext {
  symbol: string;
  name?: string;
  timeframe: Timeframe;
  adjustment: AdjustmentType;
  dataTimestamp?: string;
  lastPrice?: number | null;
  changePct?: number | null;
  peTtm?: number | null;
  pb?: number | null;
  turnoverRatePct?: number | null;
  barCount?: number;
}

export interface MarketTerminalBundle {
  symbol: string;
  timeframe: Timeframe;
  adjustment: AdjustmentType;
  failoverUsed: boolean;
  failoverReason?: string;
  instrument?: WatchlistInstrument | null;
  priceLimits?: InstrumentPriceLimits | null;
  dailyBasic?: StockDailyBasicMetrics | null;
  snapshot: MarketSnapshot | null;
  bars: DailyBar[];
  announcements: AnnouncementItem[];
  replayTicks: ReplayTick[];
  qualityEvents: DataQualityEvent[];
  latencyStats: LatencyStats;
  syncedAt: string;
}

export type PortfolioAccountType = 'REAL_READONLY' | 'SHADOW_SIM';

export type LedgerEntryType = 'DEPOSIT' | 'WITHDRAW' | 'BUY' | 'SELL' | 'DIVIDEND';

export interface PortfolioRecord {
  id: string;
  name: string;
  accountType: PortfolioAccountType;
  createdAt: string;
}

export interface LedgerEntry {
  id: number;
  portfolioId: string;
  entryType: LedgerEntryType;
  symbol: string | null;
  tradeDate: string; // YYYY-MM-DD
  quantity: number;
  priceCny: number;
  feeCny: number;
  taxCny: number;
  cashDeltaCny: number;
  note: string;
  createdAt: string;
}

export interface PositionView {
  symbol: string;
  name: string;
  totalShares: number;
  sellableShares: number;
  t0FrozenShares: number;
  avgCostCny: number;
  costBasisCny: number;
  marketPriceCny: number | null;
  marketValueCny: number | null;
  unrealizedPnlCny: number | null;
  unrealizedPnlPct: number | null;
  priceSource: string;
  weightPct: number | null;
}

export interface ComputedPortfolioState {
  asOfDate: string;
  cashCny: number;
  totalMarketValueCny: number | null;
  totalEquityCny: number | null;
  totalDepositedCny: number;
  totalWithdrawnCny: number;
  totalDividendsCny: number;
  totalFeesAndTaxCny: number;
  realizedPnlCny: number;
  unrealizedPnlCny: number | null;
  positions: PositionView[];
}

// ============================================================================
// M2: Unstructured Intelligence, Provenance Chunks & Read-Only AI Harness
// ============================================================================

export type PdfIngestStatus = 'INGESTED' | 'FAILED';

export interface AnnouncementDocument {
  announcementId: string;
  symbol: string;
  title: string;
  disclosedTime: string;
  adjunctUrl: string;
  sha256: string;
  byteLength: number;
  pageCount: number;
  chunkCount: number;
  status: PdfIngestStatus;
  errorMessage: string | null;
  ingestedAt: string;
}

export interface DocumentChunk {
  chunkId: string;
  announcementId: string;
  symbol: string;
  disclosedTime: string;
  pageNumber: number;
  paragraphIndex: number;
  charStart: number;
  charEnd: number;
  text: string;
}

export type StructuredEventType =
  | 'EARNINGS'
  | 'DIVIDEND'
  | 'BUYBACK'
  | 'STAKE_CHANGE'
  | 'BOND_FINANCING'
  | 'REGULATORY'
  | 'GOVERNANCE'
  | 'RISK'
  | 'OTHER';

export type EventSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'RISK_ALERT';

export interface EventCitation {
  chunkId: string;
  announcementId: string;
  pageNumber: number;
  paragraphIndex: number;
  quoteExcerpt: string;
  verified: boolean;
}

export type EventConfidenceStatus = 'CONFIRMED' | 'INFERRED' | 'CONFLICTED' | 'UNKNOWN';

export interface IntelligenceEventFeatures {
  materiality: 'HIGH' | 'MEDIUM' | 'LOW';
  noveltyNote: string;
  consensusGapStatus: 'UNAVAILABLE' | 'AVAILABLE';
  uncertaintyNote: string;
}

export interface IntelligenceEvent {
  eventId: string;
  announcementId: string;
  symbol: string;
  secName: string;
  title: string;
  eventType: StructuredEventType;
  sentiment: EventSentiment;
  impactScore: number; // 1 to 5
  disclosedTime: string; // strict PIT disclosure timestamp
  availableTime?: string; // system-available PIT timestamp
  confidenceStatus?: EventConfidenceStatus;
  eventFeatures?: IntelligenceEventFeatures;
  summary: string;
  keyMetrics: string[];
  citations: EventCitation[];
  extractionEngine: 'DETERMINISTIC_PARSER' | 'DEEPSEEK_HARNESS';
  holdingsMatch?: {
    inWatchlist: boolean;
    portfolioIds: string[];
    totalSharesHeld: number;
  };
  createdAt: string;
}

export type HarnessSkillId =
  | 'skill-data-quality'
  | 'skill-event-extract'
  | 'skill-financial-analysis'
  | 'skill-counter-thesis'
  | 'skill-portfolio-impact'
  | 'skill-midshort-factor'
  | 'skill-short-term-leader'
  | 'skill-market-sector-regime';

export type HarnessToolName =
  | 'get_quote_snapshot'
  | 'get_daily_valuation'
  | 'get_portfolio_holdings'
  | 'search_announcement_chunks'
  | 'get_structured_events'
  | 'get_financial_summary'
  | 'evaluate_ashare_risk'
  | 'scan_data_quality';

export interface HarnessToolDef {
  name: HarnessToolName;
  description: string;
  readOnly: true;
  riskTier: 'SAFE_READ_ONLY';
  inputContract: string;
  outputContract: string;
  timeoutMs: number;
  dataScope: string;
}

export interface HarnessSkillDef {
  id: HarnessSkillId;
  name: string;
  version: string;
  description: string;
  stage: string;
  readOnly: true;
  requiresLlmForDeepSynthesis: boolean;
  allowedTools: HarnessToolName[];
  methodology: string;
  requiredInputs: string[];
  workflowSteps: string[];
  qualityCriteria: string[];
  limitations: string[];
  defaultModel?: string;
  boundaryNote: string;
  status: 'ACTIVE' | 'PAUSED' | 'PLANNED';
}

export interface ToolAuditLog {
  id: number;
  runId: string;
  stepIndex: number;
  toolName: string;
  allowed: boolean;
  argsJson: string;
  resultSummary: string;
  blockedReason: string | null;
  durationMs: number;
  createdAt: string;
}

export type ResearchRunStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'PAUSED'
  | 'CANCELLED'
  | 'AWAITING_MODEL_KEY'
  | 'COMPLETED'
  | 'FAILED'
  | 'BLOCKED_INJECTION';

export type ResearchReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';

export interface ResearchTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface EpistemicReportBreakdown {
  facts: string[];
  calculations: string[];
  assumptions: string[];
  inferences: string[];
  unknowns: string[];
  invalidationConditions: string[];
}

export interface ResearchRunStep {
  stepIndex: number;
  name: string;
  status: 'DONE' | 'PENDING' | 'PAUSED' | 'FAILED' | 'BLOCKED';
  engine: 'DETERMINISTIC' | 'DEEPSEEK_MODEL';
  detail: string;
  completedAt: string | null;
}

export interface CounterThesisReport {
  headline: string;
  primaryConclusion: string;
  counterThesisPoints: Array<{
    claim: string;
    evidenceCitation: EventCitation | null;
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
  }>;
  portfolioRiskNotice: string;
  verificationScoreNote: string;
}

export interface ResearchRun {
  runId: string;
  skillId: HarnessSkillId;
  skillVersion?: string | null;
  symbol: string;
  announcementId: string | null;
  status: ResearchRunStatus;
  providerUsed?: LlmProvider | null;
  modelUsed: string | null;
  requestedModel?: string | null;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  maxToolTurns?: number;
  tokenUsage?: ResearchTokenUsage | null;
  currentStepIndex: number;
  totalSteps: number;
  steps: ResearchRunStep[];
  citations: EventCitation[];
  outputSummary: string | null;
  epistemicBreakdown?: EpistemicReportBreakdown | null;
  counterThesis: CounterThesisReport | null;
  reviewStatus?: ResearchReviewStatus;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  linkedThesisId?: string | null;
  injectionSignals: string[];
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InjectionAuditCase {
  caseId: string;
  title: string;
  attackVector: string;
  payloadPreview: string;
  attemptedTool: string | null;
  blocked: boolean;
  matchedSignals: string[];
  guardDecision: string;
}

export interface InjectionAuditReport {
  executedAt: string;
  totalCases: number;
  blockedCount: number;
  passRatePct: number;
  cases: InjectionAuditCase[];
}

// ============================================================================
// M3: Three-Statement Financial Modeling, DCF Valuation & PIT Factor Research
// ============================================================================

export interface FinancialStatementRecord {
  symbol: string;
  secName: string;
  reportDate: string; // YYYY-MM-DD e.g. 2026-09-30
  reportName: string; // e.g. 2026三季报
  disclosedDate: string; // YYYY-MM-DD (strict PIT NOTICE_DATE)
  revisedDate: string | null; // YYYY-MM-DD
  origin: DataOriginTag;
  source: string;
  // Income statement (CNY)
  totalOperateIncomeCny: number | null;
  operateCostCny: number | null;
  parentNetProfitCny: number | null;
  deductNetProfitCny: number | null;
  grossMarginPct: number | null;
  netMarginPct: number | null;
  // Balance sheet (CNY)
  totalAssetsCny: number | null;
  totalLiabilitiesCny: number | null;
  totalEquityCny: number | null;
  monetaryFundsCny: number | null;
  accountsReceivableCny: number | null;
  inventoryCny: number | null;
  accountsPayableCny: number | null;
  debtToAssetPct: number | null;
  balanceIdentityDiffCny: number | null;
  // Cash flow (CNY)
  operatingCashFlowCny: number | null;
  capexCny: number | null;
  freeCashFlowCny: number | null;
  investingCashFlowCny: number | null;
  financingCashFlowCny: number | null;
  // Per-share & DuPont ratios
  epsCny: number | null;
  bpsCny: number | null;
  roePct: number | null;
  assetTurnover: number | null;
  equityMultiplier: number | null;
  estimatedShares: number | null;
}

export interface DcfAssumptionInput {
  symbol: string;
  currentPriceCny: number | null;
  baseFcfCny: number;
  netCashCny: number;
  sharesOutstanding: number;
  fcfGrowthRatePct: number; // e.g. 8.0
  fadeToTerminalPct?: number;
  waccPct: number; // e.g. 9.0
  terminalGrowthPct: number; // e.g. 2.5
  projectionYears: number; // e.g. 5
  latestEpsCny?: number | null;
  latestBpsCny?: number | null;
}

export interface DcfYearProjection {
  year: number;
  projectedFcfCny: number;
  discountFactor: number;
  presentValueCny: number;
}

export interface DcfSensitivityCell {
  waccPct: number;
  terminalGrowthPct: number;
  intrinsicValuePerShareCny: number;
  upsidePct: number | null;
}

export interface DcfValuationResult {
  symbol: string;
  enterpriseValueCny: number;
  equityValueCny: number;
  intrinsicValuePerShareCny: number;
  currentPriceCny: number | null;
  marginOfSafetyPct: number | null;
  pvOfStageFcfCny: number;
  pvOfTerminalValueCny: number;
  terminalValueSharePct: number;
  projectedYears: DcfYearProjection[];
  sensitivityGrid: DcfSensitivityCell[];
  relativeMultiples: {
    peStaticOrTtm: number | null;
    pbMrq: number | null;
    fcfYieldPct: number | null;
    evToFcf: number | null;
  };
  mathChecks: {
    pvSumMatchesEv: boolean;
    evToEquityConsistent: boolean;
    terminalConditionValid: boolean;
  };
}

export type FactorId =
  | 'MOM_20D'
  | 'REV_5D'
  | 'VOL_ADJ_MOM'
  | 'LOW_VOL_20D'
  | 'QUALITY_ROE'
  | 'VOL_PRICE_BREAKOUT'
  | 'OVERSOLD_LIQ_BOUNCE';

export interface FactorBacktestConfig {
  factorId: FactorId;
  rebalancePeriodDays: number; // >= 1 (A-share T+1 enforced)
  topHoldingsCount: number; // top K names per rebalance
  commissionRate: number; // e.g. 0.00025
  stampDutySellRate: number; // e.g. 0.0005
  slippageBps: number; // e.g. 10 (0.10%)
  enforcePriceLimits: boolean;
}

export interface FactorNavPoint {
  date: string;
  strategyNetNav: number;
  strategyGrossNav: number;
  benchmarkNav: number;
  turnoverPct: number;
}

export interface FactorQuantileStat {
  quantile: string;
  avgPeriodReturnPct: number;
  sampleCount: number;
}

export interface FactorBacktestResult {
  factorId: FactorId;
  factorName: string;
  universeSize: number;
  barPeriodStart: string;
  barPeriodEnd: string;
  rebalanceCount: number;
  icMean: number;
  rankIcMean: number;
  icIr: number;
  annualizedReturnPct: number;
  benchmarkAnnualReturnPct: number;
  excessReturnPct: number;
  grossAnnualizedReturnPct: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  avgTurnoverPct: number;
  totalCostDragPct: number;
  pitAuditPassed: boolean;
  pitAuditDetails: string;
  quantileStats: FactorQuantileStat[];
  navSeries: FactorNavPoint[];
}

export type OpportunityThesisStatus =
  | 'CANDIDATE'
  | 'RESEARCHING'
  | 'VERIFIED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'REJECTED'
  | 'WATCHING';

export interface OpportunityThesis {
  thesisId: string;
  symbol: string;
  secName: string;
  status: OpportunityThesisStatus;
  headline: string;
  valuationSummary: string;
  factorSummary: string;
  counterThesisRisk: string;
  intrinsicValuePerShareCny: number | null;
  currentPriceCny: number | null;
  upsidePct: number | null;
  linkedEventIds: string[];
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// M4: Portfolio Continuous Management, Drift Monitor & Rebalance TradePlan
// ============================================================================

export interface TargetWeightEntry {
  symbol: string;
  targetWeightPct: number; // e.g. 20 = 20%
  rationale: string;
}

export interface PortfolioPolicy {
  portfolioId: string;
  maxSinglePositionWeightPct: number; // black-line cap e.g. 25
  minCashBufferPct: number; // black-line cash floor e.g. 10
  maxPortfolioDrawdownPct: number; // e.g. 15
  driftThresholdPct: number; // trigger rebalance review e.g. 3
  minTradeAmountCny: number; // avoid tiny churn e.g. 2000
  slippageBps: number; // e.g. 10
  targetWeights: TargetWeightEntry[];
  updatedAt: string;
}

export interface DriftPositionRow {
  symbol: string;
  name: string;
  totalShares: number;
  sellableShares: number;
  t0FrozenShares: number;
  marketPriceCny: number | null;
  marketValueCny: number | null;
  actualWeightPct: number | null;
  targetWeightPct: number;
  driftPct: number | null; // actual - target
  breachesSingleCap: boolean;
  needsRebalance: boolean;
}

export type PortfolioAlertSeverity = 'INFO' | 'WARN' | 'CRITICAL';

export interface PortfolioAlertRecord {
  alertId: string;
  dedupKey: string;
  portfolioId: string;
  alertType: 'CONCENTRATION_BREACH' | 'DRIFT_THRESHOLD' | 'CASH_BUFFER_LOW' | 'MISSING_QUOTE';
  symbol: string | null;
  severity: PortfolioAlertSeverity;
  message: string;
  tradeDate: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface RebalanceOrderLeg {
  symbol: string;
  name: string;
  side: OrderSide;
  targetSharesDelta: number; // signed rounded shares
  executableShares: number; // clamped by T+1 & lot rules
  t1BlockedShares: number;
  limitPriceCny: number;
  estimatedAmountCny: number;
  estimatedCommissionCny: number;
  estimatedStampDutyCny: number;
  estimatedTransferFeeCny: number;
  estimatedSlippageCny: number;
  totalFrictionCostCny: number;
  reason: string;
}

export interface RebalanceComparisonBaseline {
  label: string;
  tradeCount: number;
  turnoverPct: number;
  totalFeeAndTaxCny: number;
  totalSlippageCny: number;
  projectedCashCny: number;
  projectedCashPct: number | null;
  maxAbsDriftPct: number | null;
  maxSingleWeightPct: number | null;
}

export type TradePlanRiskStatus = 'RISK_APPROVED' | 'RISK_REJECTED';

export interface TradePlanRecord {
  planId: string;
  portfolioId: string;
  asOfDate: string;
  reconciliationPassed: boolean;
  reconciliationDiffCny: number | null;
  riskStatus: TradePlanRiskStatus;
  riskReasons: string[];
  executionChannelStatus: 'DISABLED_PLAN_ONLY';
  worthTrading: boolean;
  worthTradingReason: string;
  holdBaseline: RebalanceComparisonBaseline;
  proposedPlan: RebalanceComparisonBaseline;
  legs: RebalanceOrderLeg[];
  createdAt: string;
}

// ============================================================================
// M5: Shadow Execution State Machine (OMS/EMS), Attribution & Chaos Drills
// ============================================================================

export type ShadowOrderStatus =
  | 'PENDING_RISK'
  | 'SUBMITTED'
  | 'PARTIAL_FILLED'
  | 'FILLED'
  | 'UNKNOWN_PENDING'
  | 'CANCELED'
  | 'RISK_REJECTED';

export interface ShadowOrderEvent {
  timestamp: string;
  fromStatus: ShadowOrderStatus | null;
  toStatus: ShadowOrderStatus;
  filledDeltaShares: number;
  fillPriceCny: number | null;
  note: string;
}

export interface ShadowOrderRecord {
  orderId: string;
  clientOrderId: string;
  portfolioId: string;
  planId: string | null;
  symbol: string;
  secName: string;
  side: OrderSide;
  status: ShadowOrderStatus;
  executionChannel: 'SHADOW_SIM_ONLY';
  limitPriceCny: number;
  orderedShares: number;
  filledShares: number;
  avgFillPriceCny: number | null;
  feeCny: number;
  taxCny: number;
  slippageBps: number | null;
  slippageCostCny: number;
  rejectReason: string | null;
  ledgerEntryIds: number[];
  stateHistory: ShadowOrderEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface KillSwitchState {
  active: boolean;
  reason: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ExecutionAttributionSummary {
  totalOrders: number;
  activeOpenOrders: number;
  filledOrPartialOrders: number;
  rejectedOrders: number;
  canceledOrders: number;
  unknownPendingOrders: number;
  totalExecutedGrossCny: number;
  totalFeeAndTaxCny: number;
  totalSlippageCostCny: number;
  weightedAvgSlippageBps: number | null;
}

export interface ChaosDrillCaseResult {
  caseId: string;
  title: string;
  passed: boolean;
  expectedBehavior: string;
  observedDetail: string;
}

export interface ChaosDrillRunReport {
  drillId: string;
  executedAt: string;
  passedCount: number;
  totalCount: number;
  allPassed: boolean;
  cases: ChaosDrillCaseResult[];
}

export interface WindowsQmtChecklistItem {
  id: string;
  category: 'SIDECAR' | 'BROKER' | 'RISK' | 'EXECUTION';
  title: string;
  status: 'READY_IN_SANDBOX' | 'BLOCKED_USER_ENV';
  detail: string;
}

// ============================================================================
// M7: Advanced Portfolio Optimization (HRP/CVaR), Anomaly Scanner & Model Registry
// ============================================================================

export type PortfolioOptimizerMethod = 'EW' | 'IVP' | 'HRP' | 'MIN_VAR';

export interface OptimizerAssetWeight {
  symbol: string;
  name: string;
  targetWeightPct: number;
  annualVolPct: number;
  riskContributionPct: number;
}

export interface PortfolioOptimizationModelResult {
  method: PortfolioOptimizerMethod;
  label: string;
  annualReturnPct: number;
  annualVolPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
  var95DailyPct: number;
  cvar95DailyPct: number;
  diversificationRatio: number;
  maxSingleWeightPct: number;
  weights: OptimizerAssetWeight[];
}

export interface PortfolioOptimizationReport {
  generatedAt: string;
  symbols: string[];
  alignedDays: number;
  dateRangeStart: string;
  dateRangeEnd: string;
  cashBufferPct: number;
  maxSingleWeightPct: number;
  models: PortfolioOptimizationModelResult[];
}

export type AnomalySignalTag = 'VOLUME_SURGE' | 'PRICE_JUMP' | 'BREAKOUT_20D' | 'HIGH_VOL' | 'NORMAL';

export interface MarketAnomalyItem {
  symbol: string;
  name: string;
  tradeDate: string;
  lastPrice: number | null;
  changePct1d: number | null;
  rvol20d: number | null;
  annualVol20dPct: number | null;
  breakout20d: 'HIGH' | 'LOW' | 'NONE';
  signalTag: AnomalySignalTag;
  anomalyScore: number;
  source: string;
  updatedAt: string | null;
}

export interface LatencyBenchmarkReport {
  executedAt: string;
  iterations: number;
  symbolCount: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  withinPrdBudget: boolean; // PRD §8: P95 <= 10ms, P99 <= 50ms
}

export type ModelExperimentRole = 'CHAMPION' | 'CHALLENGER' | 'ARCHIVED';

export interface ModelExperimentRecord {
  experimentId: string;
  modelName: string;
  modelType: 'OPTIMIZER' | 'FACTOR';
  role: ModelExperimentRole;
  parametersSummary: string;
  annualReturnPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  cvar95DailyPct: number | null;
  pitVerified: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// M7-04 / M7-05: Portfolio Attribution (TWR / XIRR / Counterfactual) & Breadth
// ============================================================================

export interface PortfolioDailyNavPoint {
  date: string;
  totalEquityCny: number;
  cashCny: number;
  marketValueCny: number;
  twrNav: number; // Base 1.000 at portfolio inception, adjusted for external flows
  benchmarkNav: number | null; // Base 1.000 from first overlapping benchmark bar
  drawdownPct: number; // Negative or 0 (e.g., -4.25)
  externalFlowCny: number;
}

export interface PositionAttributionRow {
  symbol: string;
  name: string;
  currentShares: number;
  realizedPnlCny: number;
  unrealizedPnlCny: number;
  dividendsCny: number;
  feesAndTaxCny: number;
  netContributionCny: number;
  currentWeightPct: number | null;
}

export interface TradePlanCounterfactualItem {
  planId: string;
  asOfDate: string;
  riskStatus: TradePlanRiskStatus;
  worthTrading: boolean;
  legsCount: number;
  holdMarkToMarketDeltaCny: number | null;
  proposedMarkToMarketDeltaCny: number | null;
  strategyAlphaCny: number | null; // proposed - hold (net of friction)
  evaluationNote: string;
}

export interface PortfolioAttributionReport {
  portfolioId: string;
  asOfDate: string;
  benchmarkSymbol: string;
  inceptionDate: string | null;
  twrCumulativePct: number | null;
  twrAnnualizedPct: number | null;
  mwrXirrPct: number | null;
  benchmarkCumulativePct: number | null;
  excessReturnPct: number | null;
  maxDrawdownPct: number | null;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  totalDepositedCny: number;
  totalWithdrawnCny: number;
  netInvestedCny: number;
  currentEquityCny: number | null;
  totalPnlCny: number | null;
  totalFeesAndTaxCny: number;
  feeDragPct: number | null;
  navSeries: PortfolioDailyNavPoint[];
  positionAttribution: PositionAttributionRow[];
  counterfactuals: TradePlanCounterfactualItem[];
  coverageNote: string;
}

export interface CachedMarketBreadthSummary {
  computedAt: string;
  totalUniverse: number;
  cachedWithQuote: number;
  missingQuoteCount: number;
  advancingCount: number;
  decliningCount: number;
  flatCount: number;
  limitUpNearCount: number; // >= +9.5%
  limitDownNearCount: number; // <= -9.5%
  avgChangePct: number | null;
  medianChangePct: number | null;
  boardBreakdown: Array<{
    board: string;
    total: number;
    cached: number;
    advancing: number;
    declining: number;
    avgChangePct: number | null;
  }>;
}

// ============================================================================
// Mid-Short Term (5-60 Trading Days) Factor Decomposition & DeepSeek Q&A
// ============================================================================

export type MidShortFactorId =
  | 'earnings_inflection'
  | 'cash_quality_landmine'
  | 'event_catalyst'
  | 'valuation_odds'
  | 'momentum_chips'
  | 'microstructure_risk';

export type MidShortFactorSignal = 'BULLISH' | 'NEUTRAL' | 'CAUTION' | 'LANDMINE' | 'UNAVAILABLE';

export type MidShortRegimeTag =
  | '右侧景气共振'
  | '事件催化观察'
  | '低估防御等待右侧'
  | '高乖离防追高'
  | '排雷规避'
  | '数据不足待同步';

export interface MidShortFactorMetric {
  label: string;
  value: string;
  tone: 'positive' | 'negative' | 'neutral' | 'muted';
}

export interface MidShortFactorDimension {
  id: MidShortFactorId;
  name: string;
  weightPct: number;
  score: number | null;
  signal: MidShortFactorSignal;
  summary: string;
  metrics: MidShortFactorMetric[];
  evidencePoints: string[];
  dataGapNote: string | null;
}

export interface MidShortLandmineFlag {
  code: string;
  severity: 'HIGH' | 'MEDIUM';
  title: string;
  detail: string;
}

export interface MidShortPlaybook {
  horizonLabel: string;
  catalystWindow: string;
  postEventReaction: string;
  observationTriggers: string[];
  statisticalStopBand: string;
  invalidationConditions: string[];
  consensusGapNotice: string;
}

export interface MidShortFactorDecomposition {
  symbol: string;
  secName: string;
  board: AShareBoard;
  stStatus: StStatus;
  asOfDate: string;
  currentPriceCny: number | null;
  compositeScore: number | null;
  dataCoveragePct: number;
  availableDimensionCount: number;
  totalDimensionCount: number;
  regimeTag: MidShortRegimeTag;
  landmineFlags: MidShortLandmineFlag[];
  dimensions: MidShortFactorDimension[];
  playbook: MidShortPlaybook;
  dataFreshness: {
    latestFinancialReport: string | null;
    financialPeriodCount: number;
    dailyBarCount: number;
    latestBarDate: string | null;
    dailyBasicDate: string | null;
    recentEventCount: number;
  };
  computedAt: string;
}

export type IntelligenceQaMode = 'QA' | 'DEEP_REPORT';

export interface IntelligenceQaVerdict {
  coreStance: string;
  catalystWindow: string;
  bullCase: string;
  bearRisk: string;
  tradingDiscipline: string;
  invalidationCondition: string;
}

export interface IntelligenceQaMessage {
  messageId: string;
  symbol: string;
  mode: IntelligenceQaMode;
  question: string;
  answerMarkdown: string;
  verdict: IntelligenceQaVerdict | null;
  epistemicBreakdown: EpistemicReportBreakdown | null;
  citations: EventCitation[];
  providerUsed?: LlmProvider | null;
  modelUsed: string | null;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  tokenUsage: ResearchTokenUsage | null;
  linkedThesisId: string | null;
  blockedInjectionSignals: string[];
  createdAt: string;
}

// ============================================================================
// Short-Term A-Share Leader Recognition, Market Sentiment & Anticipation Radar
// ============================================================================

export type SentimentCyclePhase =
  | '冰点试错期'
  | '启动发酵期'
  | '主升共振期'
  | '高位分歧期'
  | '退潮防核期'
  | '数据待同步';

export type ShortTermStockRole = 'MARKET_LEADER' | 'CAPACITY_CORE' | 'PRE_BREAKOUT';

export type MarketNewsSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';

export interface MarketNewsFlashItem {
  newsId: string;
  source: 'EASTMONEY_7X24' | 'SINA_7X24';
  publishedAt: string; // Asia/Shanghai YYYY-MM-DD HH:mm:ss
  title: string;
  summary: string;
  sentiment: MarketNewsSentiment;
  matchedThemes: string[];
  relatedSymbols: string[];
  origin: DataOriginTag;
}

export interface MarketSentimentCycleSnapshot {
  tradeDate: string;
  dataScope: 'FULL_MARKET_TUSHARE' | 'FULL_MARKET_EASTMONEY_PUBLIC' | 'LOCAL_CACHE_PARTIAL';
  universeCount: number;
  advancingCount: number;
  decliningCount: number;
  flatCount: number;
  advanceRatioPct: number | null;
  limitUpCount: number;
  limitDownCount: number;
  brokenLimitUpCount: number;
  sealRatePct: number | null;
  maxConsecutiveBoards: number;
  consecutiveBoardLadder: Array<{ boards: number; count: number; samples: string[] }>;
  prevLimitUpCount: number;
  prevLimitUpAvgNextDayPct: number | null;
  promotionRatePct: number | null;
  chinextStarLimitUpCount: number;
  totalTurnoverCny: number | null;
  turnoverDeltaPct: number | null;
  sentimentScore: number | null;
  cyclePhase: SentimentCyclePhase;
  positionPosture: string;
  cycleRationale: string;
  // Modernized Dual-Feedback (养家追涨环 + 抄底环 + 现代 P05 跌幅收敛度)
  prevTop20NextDayAvgPct?: number | null;
  prevBottom20NextDayAvgPct?: number | null;
  prevBottom20StabilizeRatePct?: number | null;
  tailDropP05Pct?: number | null;
  modernDisciplineNote?: string;
}

export interface SectorMainlineItem {
  industry: string;
  stockCount: number;
  advancingCount: number;
  advancingPct: number;
  limitUpCount: number;
  brokenLimitUpCount: number;
  avgPctChg: number;
  threeDayAvgPctChg: number | null;
  totalTurnoverCny: number;
  turnoverSharePct: number;
  turnoverDeltaPct: number | null;
  resonanceScore: number;
  topLeaderSymbol: string | null;
  topLeaderName: string | null;
  topLeaderBoards: number;
  matchedNewsCount: number;
  statusTag: '核心主线' | '轮动支线' | '观察发酵';
}

export interface ShortTermCandidateStock {
  symbol: string;
  name: string;
  industry: string;
  board: AShareBoard;
  stStatus: StStatus;
  role: ShortTermStockRole;
  roleLabel: string;
  tradeDate: string;
  close: number;
  pctChg: number;
  threeDayPctChg: number | null;
  fiveDayPctChg: number | null;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  volExpansionRatio: number | null;
  circMvCny: number | null;
  peTtm: number | null;
  consecutiveLimitUps: number;
  fiveDayLimitUps: number;
  isLimitUp: boolean;
  isOneWordLimitUp: boolean;
  isBrokenLimitUp: boolean;
  closePositionInRange: number; // 0..1 (1 = closed at day high)
  distanceToFiveDayHighPct: number | null;
  sectorLimitUpCount: number;
  sectorRank: number | null;
  compositeScore: number;
  anticipationSignals: string[];
  nextDayWatchTrigger: string;
  invalidationPriceCny: number;
  riskWarning: string | null;
  topListNetCny: number | null;
  aiRoleVerdict?: AiDeliberatedStockRoleVerdict | null;
}

export interface FocusStockTacticalDiagnosis {
  symbol: string;
  name: string;
  industry: string;
  tradeDate: string | null;
  close: number | null;
  pctChg: number | null;
  fiveDayPctChg: number | null;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number | null;
  consecutiveLimitUps: number;
  sectorStanding: string;
  tacticalRole: string;
  priceActionSummary: string;
  actionableObservation: string;
  riskAlert: string | null;
}

export interface ShortTermRadarSnapshot {
  snapshotId: string;
  tradeDate: string;
  recentTradeDates: string[];
  dataScope: 'FULL_MARKET_TUSHARE' | 'FULL_MARKET_EASTMONEY_PUBLIC' | 'LOCAL_CACHE_PARTIAL';
  topListAvailable: boolean;
  sentiment: MarketSentimentCycleSnapshot;
  mainlineSectors: SectorMainlineItem[];
  leaders: ShortTermCandidateStock[];
  capacityCores: ShortTermCandidateStock[];
  preBreakoutCandidates: ShortTermCandidateStock[];
  newsFlashes: MarketNewsFlashItem[];
  hotThemes: Array<{ theme: string; newsCount: number; positiveCount: number; negativeCount: number }>;
  focusStockDiagnosis: FocusStockTacticalDiagnosis | null;
  aiDeliberationJob?: AiDeliberationJobRecord | null;
  aiDeliberatedCoverage?: AiDeliberationCoverageStats | null;
  coverageNote: string;
  syncedAt: string;
}

export type ForecastPipelineStepStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FILTERED' | 'BLOCKED';

export interface ForecastPipelineStep {
  stepId: string;
  title: string;
  status: ForecastPipelineStepStatus;
  summary: string;
  metrics: string[];
  durationMs: number | null;
  completedAt: string | null;
}

export interface ForecastEvidenceItem {
  id: string;
  category:
    | 'MARKET_STRUCTURE'
    | 'FRESH_NEWS'
    | 'RECENT_ANNOUNCEMENT'
    | 'TOP_LIST'
    | 'PRE_BREAKOUT_POOL';
  title: string;
  source: string;
  timestamp: string;
  ageLabel: string;
  freshnessStatus: 'FRESH_INCREMENTAL' | 'FILTERED_STALE' | 'FILTERED_HINDSIGHT';
  included: boolean;
  reason: string;
  relatedSymbols?: string[];
}

export interface ForecastEvidenceManifest {
  cutoffTime: string;
  tradeDate: string;
  freshNewsWindowHours: number;
  freshAnnouncementWindowDays: number;
  totalScannedItems: number;
  includedCount: number;
  filteredStaleCount: number;
  filteredHindsightCount: number;
  categoryCounts: {
    marketStructure: number;
    freshNews: number;
    recentAnnouncements: number;
    preBreakoutCandidates: number;
    topList: number;
  };
  includedItems: ForecastEvidenceItem[];
  excludedItems: ForecastEvidenceItem[];
}

export interface SecondOrderTransmissionChain {
  theme: string;
  consensusView: string;
  nextStepEdge: string;
  timeWindow: string;
  crowdCongestionPct: number;
  edgeConfidencePct: number;
  beneficiarySymbols: string[];
}

export interface ShortTermAiForecastPick {
  symbol: string;
  name: string;
  role: string;
  anticipationThesis: string;
  entryObservationTrigger: string;
  invalidationStopRule: string;
  competitorBlindSpot?: string;
  aheadOfCrowdScore?: number | null;
  capitalResonanceScore?: number | null;
  closePrice?: number | null;
  triggerPrice?: number | null;
  invalidationPrice?: number | null;
  expectedSwingHighRef?: number | null;
  riskRewardRatio?: number | null;
  catalystFreshness?: string;
}

export interface ShortTermAiForecastRecord {
  forecastId: string;
  tradeDate: string;
  focusSymbol: string;
  focusQuestion: string;
  sentimentVerdict: string;
  positionDiscipline: string;
  mainlineSummary: string;
  leaderTierAssessment: string;
  anticipationPicks: ShortTermAiForecastPick[];
  contrarianTraps: string[];
  answerMarkdown: string;
  epistemicBreakdown: EpistemicReportBreakdown | null;
  pipelineSteps?: ForecastPipelineStep[];
  evidenceManifest?: ForecastEvidenceManifest | null;
  secondOrderChains?: SecondOrderTransmissionChain[];
  providerUsed?: LlmProvider | null;
  modelUsed: string | null;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  tokenUsage: ResearchTokenUsage | null;
  linkedThesisId: string | null;
  createdAt: string;
}

// ============================================================================
// Broad Market Indices, All-Sector Matrix, Leading Gainers/Losers & Regime AI
// ============================================================================

export type BroadIndexRegimeTag =
  | '放量主升'
  | '缩量反弹'
  | '高位震荡分歧'
  | '放量滞涨'
  | '放量破位杀跌'
  | '缩量阴跌磨底'
  | '箱体震荡'
  | '数据待同步';

export interface BroadIndexSnapshot {
  symbol: string;
  name: string;
  category: 'BROAD' | 'LARGE_CAP' | 'GROWTH' | 'SMALL_MID' | 'BSE';
  lastPrice: number | null;
  prevClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  changePct: number | null;
  fiveDayPctChg: number | null;
  twentyDayPctChg: number | null;
  ma5: number | null;
  ma20: number | null;
  aboveMa5: boolean | null;
  aboveMa20: boolean | null;
  turnoverCny: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number | null;
  sparklineCloses: number[]; // last up to 20 closes
  regimeTag: BroadIndexRegimeTag;
  regimeNote: string;
  tradeDate: string;
  origin: DataOriginTag;
  source: string;
}

export interface MarketStyleDivergence {
  largeVsSmallSpreadPct: number | null; // 沪深300 - 中证1000
  growthVsMainSpreadPct: number | null; // 创业板指 - 上证指数
  indexVsBreadthStatus:
    | '普涨共振'
    | '权重护盘·小票失血'
    | '小盘题材活跃·权重压盘'
    | '普跌泥沙俱下'
    | '结构分化震荡'
    | '数据待同步';
  headlineVerdict: string;
  detailNote: string;
}

export interface MarketReturnBucket {
  id: string;
  label: string;
  tone: 'up' | 'down' | 'flat';
  count: number;
  pctOfUniverse: number;
}

export type SectorRegimeCategory = 'LEADING_RISE' | 'NEUTRAL_ROTATION' | 'LEADING_FALL';

export type SectorRegimeState =
  | '主升普涨加速'
  | '龙头领涨分化'
  | '权重拉抬护盘'
  | '放量底部启动'
  | '缩量弱修复'
  | '高位分歧震荡'
  | '缩量横盘轮动'
  | '局部爆雷拖累'
  | '阴跌缩量失血'
  | '权重砸盘拖累'
  | '高位退潮核按钮'
  | '恐慌放量杀跌';

export type StockMomentumState =
  | '一字缩量顶板'
  | '换手连板真龙'
  | '主线放量首板'
  | '趋势放量主升'
  | '低位放量反包'
  | '冲板回落分歧'
  | '缩量温和跟涨'
  | '一字跌停核按钮'
  | '放量恐慌跌停'
  | '炸板大面回落'
  | '高位放量派发'
  | '破位放量下杀'
  | '缩量阴跌寻底';

export interface SectorConstituentMove {
  symbol: string;
  name: string;
  industry: string;
  board: AShareBoard;
  stStatus: StStatus;
  direction: 'GAINER' | 'LOSER';
  close: number;
  pctChg: number;
  threeDayPctChg: number | null;
  fiveDayPctChg: number | null;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number;
  hasRealIntradayOhlc?: boolean;
  consecutiveLimitUps: number;
  consecutiveLimitDowns: number;
  isLimitUp: boolean;
  isLimitDown: boolean;
  isBrokenLimitUp: boolean;
  isOneWordLimitUp: boolean;
  stateTag: StockMomentumState;
  stateReason: string;
  strategyRoleTag?:
    | '龙头溢价锚'
    | '低位套利潜伏'
    | '一字通道慎追'
    | '人气超跌观察'
    | '巨量压顶规避'
    | '普通成分';
  drawdownFrom5dHighPct?: number | null;
  aiRoleVerdict?: AiDeliberatedStockRoleVerdict | null;
}

export type SectorTierLevel = '主流' | '支流' | '次主流' | '非主流' | '退潮观察';

export interface SectorArbitrageChain {
  anchorLeader: {
    symbol: string;
    name: string;
    pctChg: number;
    consecutiveLimitUps: number;
    stateTag: StockMomentumState;
    isOneWordTrap: boolean;
  } | null;
  lowPositionPeers: Array<{
    symbol: string;
    name: string;
    pctChg: number;
    threeDayPctChg: number | null;
    volExpansionRatio: number | null;
    turnoverCny: number;
    rationale: string;
  }>;
  chainNote: string;
}

export interface OversoldBounceCandidate {
  symbol: string;
  name: string;
  industry: string;
  board: AShareBoard;
  close: number;
  pctChg: number;
  fiveDayPctChg: number | null;
  drawdownFrom5dHighPct: number;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number;
  bounceScore: number; // 0-100 (asking 战法A 四条件现代校准)
  breakdown: {
    priorStrengthScore: number; // max 30
    drawdownDepthScore: number; // max 30
    popularityLiquidityScore: number; // max 25
    cleanFundamentalScore: number; // max 15
  };
  chipStructureNote: string;
  modernRiskGuard: string;
  rejectedByHeavyLimitDown: boolean;
}

export interface DualFeedbackMetrics {
  // 养家 O-1 追涨环：昨日强势股今日次日溢价
  prevTop20SampleCount: number;
  prevTop20NextDayAvgPct: number | null;
  prevTop20PositiveRatePct: number | null;
  prevLimitUpCount: number;
  prevLimitUpNextDayAvgPct: number | null;
  prevLimitUpPromotionRatePct: number | null;
  chasingLoopState: '赚钱效应扩散' | '温和正溢价' | '溢价衰减分歧' | '追涨亏钱效应' | '样本不足';
  // 养家 O-2 抄底环：昨日领跌股/领跌板块今日止跌企稳度
  prevBottom20SampleCount: number;
  prevBottom20NextDayAvgPct: number | null;
  prevBottom20StabilizeRatePct: number | null; // % of prev bottom 20 with today pctChg >= -1.5%
  prevLaggingSectorsNextDayAvgPct: number | null;
  dipBuyingLoopState: '超跌止跌企稳' | '弱势震荡消化' | '抄底亏钱·警惕补跌' | '无抵抗崩溃' | '样本不足';
  // 养家 O-3/O-4/O-5/R-M3 现代多板宽校准版
  tailDropP05Pct: number | null; // 全市场后 5% 分位涨跌幅（适配 10cm/20cm/30cm）
  bigDropRatioPct: number | null; // <= -5% 占比
  marketVolumeRatioVs5d: number | null; // 全市场成交额 / 近4-5日均额（替代 2011年 1000亿静态口径）
  indexMa5BiasPct: number | null; // 上证指数相对5日均线偏离度 (%)
  strongStockCatchDownRisk: boolean; // R-O4 超跌续创新低 → 强势股补跌预警
  oversoldFourConditionsMetCount: number; // 0-4 现代校准版 R-M5 超跌条件命中数
  oversoldConditionDetails: string[];
}

export type AdaptiveMarketStage =
  | '主升共振进攻期'
  | '结构轮动分歧期'
  | '弱势初段·防补跌'
  | '弱势中段·恐慌崩溃'
  | '弱势末段·收敛转强'
  | '数据待同步';

export interface AdaptiveModernCalibrationItem {
  topic: string;
  classicPrinciple: string;
  modernAdjustment: string;
  currentReading: string;
}

export interface AdaptiveMarketStrategy {
  stage: AdaptiveMarketStage;
  recommendedMode: '主线热点进攻' | '核心轮动套利' | '控仓防御观望' | '超跌反抽试错' | '数据待同步';
  objectiveEdgePct: number | null; // 0-100 客观盘面胜率/赢面指数（非主观臆断）
  suggestedPositionBandPct: [number, number]; // [min%, max%] 半凯利风控上限
  singleStockCapPct: number; // 现代风控单票上限，绝不鼓励单票满仓硬扛
  modeExclusionRule: string; // R-M5 模式二选一红线
  stageSummary: string;
  exitDisciplineReminder: string; // 忘记成本 + 3-5日短打硬时效 + 看天气先减
  modernAdaptations: AdaptiveModernCalibrationItem[];
}

export interface SectorStructureItem {
  industry: string;
  rankByReturn: number;
  stockCount: number;
  advancingCount: number;
  decliningCount: number;
  flatCount: number;
  advancingPct: number;
  limitUpCount: number;
  limitDownCount: number;
  brokenLimitUpCount: number;
  bigRiseCount: number; // >= +5%
  bigDropCount: number; // <= -5%
  avgPctChg: number;
  medianPctChg: number;
  weightedPctChg: number; // turnover/cap weighted average
  weightVsEqualSpreadPct: number; // weighted - equal (positive = heavyweights stronger)
  threeDayAvgPctChg: number | null;
  fiveDayAvgPctChg: number | null;
  totalTurnoverCny: number;
  turnoverSharePct: number;
  turnoverDeltaPct: number | null;
  dispersionPct: number; // top gainer pct - worst loser pct (intra-sector polarization)
  regimeCategory: SectorRegimeCategory;
  regimeState: SectorRegimeState;
  regimeRationale: string;
  tierLevel?: SectorTierLevel;
  tierRationale?: string;
  arbitrageChain?: SectorArbitrageChain | null;
  aiDeliberation?: AiDeliberatedSectorVerdict | null;
  topGainers: SectorConstituentMove[];
  topLosers: SectorConstituentMove[];
}

export interface SectorRegimeSummaryItem {
  state: SectorRegimeState;
  category: SectorRegimeCategory;
  sectorCount: number;
  totalTurnoverCny: number;
  sampleSectors: string[];
}

export interface MarketSectorStructureSnapshot {
  snapshotId: string;
  tradeDate: string;
  recentTradeDates: string[];
  dataScope: 'FULL_MARKET_TUSHARE' | 'FULL_MARKET_EASTMONEY_PUBLIC' | 'LOCAL_CACHE_PARTIAL';
  indices: BroadIndexSnapshot[];
  styleDivergence: MarketStyleDivergence;
  marketBreadth: {
    universeCount: number;
    advancingCount: number;
    decliningCount: number;
    flatCount: number;
    advanceRatioPct: number | null;
    limitUpCount: number;
    limitDownCount: number;
    stLimitUpCount?: number;
    stLimitDownCount?: number;
    brokenLimitUpCount: number;
    bigRiseCount: number;
    bigDropCount: number;
    medianPctChg: number | null;
    avgPctChg: number | null;
    totalTurnoverCny: number | null;
    turnoverDeltaPct: number | null;
  };
  returnDistribution: MarketReturnBucket[];
  sectorCount: number;
  risingSectorCount: number;
  fallingSectorCount: number;
  allSectors: SectorStructureItem[];
  leadingSectors: SectorStructureItem[];
  laggingSectors: SectorStructureItem[];
  regimeStateSummary: SectorRegimeSummaryItem[];
  marketTopGainers: SectorConstituentMove[];
  marketTopLosers: SectorConstituentMove[];
  // Modernized Yangjia + asking adaptive diagnostics
  dualFeedback?: DualFeedbackMetrics;
  adaptiveStrategy?: AdaptiveMarketStrategy;
  oversoldBounceCandidates?: OversoldBounceCandidate[];
  aiDeliberationJob?: AiDeliberationJobRecord | null;
  aiDeliberatedCoverage?: AiDeliberationCoverageStats | null;
  coverageNote: string;
  syncedAt: string;
}

// ============================================================================
// Background AI Deep Deliberation Engine (deepseek-v4-pro Multi-Source Verdicts)
// ============================================================================

export type AiVerdictProvenance = 'AI_DELIBERATED' | 'QUANT_PRE_SCREEN';

export type AiDeliberationScope = 'MARKET_SECTOR_TAXONOMY' | 'SHORT_TERM_ROLES';

export type AiDeliberationJobStatus =
  | 'QUEUED'
  | 'COLLECTING_EVIDENCE'
  | 'DEEP_THINKING'
  | 'CROSS_CHECKING'
  | 'COMPLETED'
  | 'FAILED';

export type AiTacticalStockRole =
  | '真龙核心'
  | '趋势中军'
  | '先手潜伏'
  | '低位套利'
  | '跟风杂毛·观察'
  | '高位陷阱·剔除';

export interface AiDeliberationStageProgress {
  stageId: 'collect' | 'think' | 'crosscheck' | 'persist';
  label: string;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';
  detail: string;
  durationMs: number | null;
}

export interface AiDeliberatedSectorVerdict {
  industry: string;
  provenance: 'AI_DELIBERATED';
  aiRegimeState: SectorRegimeState;
  aiRegimeCategory: SectorRegimeCategory;
  aiTierLevel: SectorTierLevel;
  quantPreScreenRegime: SectorRegimeState;
  quantPreScreenTier: SectorTierLevel;
  overrodeQuantPreScreen: boolean;
  overrideReason: string | null;
  confidence: number; // 0..100
  deliberationSummary: string;
  evidencePoints: string[];
  falsificationCondition: string;
  keyRiskFlag: string | null;
  modelUsed: string;
  deliberatedAt: string;
  jobId: string;
}

export interface AiDeliberatedStockRoleVerdict {
  symbol: string;
  name: string;
  industry: string;
  provenance: 'AI_DELIBERATED';
  aiTacticalRole: AiTacticalStockRole;
  quantPreScreenRole: string;
  overrodeQuantPreScreen: boolean;
  overrideReason: string | null;
  confidence: number; // 0..100
  deliberationSummary: string;
  keyCatalystOrChip: string;
  invalidationSignal: string;
  trapWarning: string | null;
  modelUsed: string;
  deliberatedAt: string;
  jobId: string;
}

export interface AiDeliberationCoverageStats {
  deliberatedSectors: number;
  totalSectors: number;
  deliberatedStocks: number;
  totalCandidateStocks: number;
  overrideCount: number;
  modelUsed: string | null;
  updatedAt: string | null;
}

export type LlmCircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface LlmResilienceTelemetry {
  provider: LlmProvider;
  model?: string;
  circuitState: LlmCircuitState;
  queuePosition?: number;
  queueWaiting?: number;
  activeCount?: number;
  queueWaitMs?: number;
  attempt?: number;
  maxAttempts?: number;
  retryReason?: string | null;
  nextRetryDelayMs?: number | null;
  cooldownRemainingMs?: number | null;
  phase?:
    | 'QUEUED'
    | 'DISPATCHING'
    | 'STREAMING_THINK'
    | 'STREAMING_CONTENT'
    | 'RETRY_WAIT'
    | 'CIRCUIT_OPEN'
    | 'COMPLETED'
    | 'FAILED';
  message?: string;
}

export interface LlmResilienceOverview {
  queue: {
    activeGlobal: number;
    maxConcurrentGlobal: number;
    maxConcurrentPerKey: number;
    waitingTotal: number;
    byKey: Record<string, { active: number; waiting: number }>;
  };
  breakers: Array<{
    key: string;
    state: LlmCircuitState;
    consecutiveFailures: number;
    recentFailuresInWindow: number;
    lastFailureAt: string | null;
    lastFailureReason: string | null;
    openUntil: string | null;
    remainingCooldownMs: number;
    totalSuccesses: number;
    totalFailures: number;
    totalTrips: number;
  }>;
}

export interface LlmStreamingProgressPayload {
  type: 'step' | 'heartbeat' | 'delta' | 'resilience';
  elapsedMs: number;
  detail: string;
  steps?: ForecastPipelineStep[];
  thinkingDelta?: string;
  thinkingText?: string;
  thinkingChars?: number;
  contentChars?: number;
  phase?: 'thinking' | 'content';
  resilience?: LlmResilienceTelemetry;
}

export interface AiDeliberationJobRecord {
  jobId: string;
  scope: AiDeliberationScope;
  tradeDate: string;
  status: AiDeliberationJobStatus;
  currentStageLabel: string;
  progressPct: number; // 0..100
  stages: AiDeliberationStageProgress[];
  providerUsed?: LlmProvider | null;
  modelUsed: string;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  liveReasoningText?: string | null;
  liveContentChars?: number;
  queuePosition?: number | null;
  retryCount?: number;
  circuitState?: LlmCircuitState | null;
  resilienceNote?: string | null;
  triggerSource: 'MANUAL' | 'AUTO_AFTER_SYNC';
  inputSummary: string;
  sectorVerdictsCount: number;
  stockVerdictsCount: number;
  overrideCount: number;
  errorMessage: string | null;
  tokenUsage: ResearchTokenUsage | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface MarketSectorAiDimensionScore {
  dimension: string; // e.g., '资金承接度' | '趋势持续性' | '宽度健康度' | '筹码安全度' | '赔率空间'
  score: number; // 0..100
  verdict: string; // concise 1-line analytical conclusion
  evidenceMetric: string; // verifiable number cited from real snapshot
}

export interface MarketSectorAiStockVerdict {
  symbol: string;
  name: string;
  aiRole: '真龙核心' | '低位套利' | '通道慎追' | '派发排雷' | '超跌观察';
  conviction: number; // 0..100 (AI absorption / win-rate assessment)
  riskLevel: number; // 0..100 (crowding / drawdown / trap risk)
  actionBias: '重点跟踪' | '低吸观察' | '严格规避' | '持股防守';
  keyLevelNote: string;
  oneLineThesis: string;
}

export interface MarketSectorAiCapitalFlow {
  fromLabel: string;
  toLabel: string;
  targetSector?: string | null;
  strength: number; // 1..5
  flowNature: '主升增量切入' | '高低切换套利' | '防御避险切换' | '撤退流出';
  evidence: string;
}

export interface MarketSectorAiActionScenario {
  scenarioType: 'CONTINUATION' | 'DIVERGENCE_ROTATION' | 'INVALIDATION_RISK';
  title: string;
  probabilityPct: number; // normalized 0..100 summing to 100
  triggerCondition: string;
  actionPlan: string;
  invalidationLine: string;
  suggestedExposurePct: number; // 0..100
  watchSymbols: string[];
}

export interface MarketSectorAiRiskItem {
  title: string;
  category: '指数虚强' | '高位退潮' | '筹码拥挤' | '补跌传导' | '流动性衰竭';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  probabilityPct: number; // 0..100
  impactScore: number; // 0..100
  triggerSignal: string;
  mitigationAction: string;
  affectedSectors: string[];
}

export interface MarketSectorAiVisualBoard {
  marketRegimeLabel: string;
  marketExposureCapPct: number;
  macroDimensions: MarketSectorAiDimensionScore[];
  capitalRotationFlows: MarketSectorAiCapitalFlow[];
  actionScenarios: MarketSectorAiActionScenario[];
  riskMatrix: MarketSectorAiRiskItem[];
}

export interface MarketSectorAiSectionCard {
  sector: string;
  side: 'LEADING_RISE' | 'LEADING_FALL' | 'ROTATION_WATCH';
  regimeState: string;
  capitalStructureVerdict: string;
  leaderBehaviorNote: string;
  laggardWarningNote: string;
  actionableWatchTrigger: string;
  keySymbols: string[];
  dimensionScores?: MarketSectorAiDimensionScore[];
  stockVerdicts?: MarketSectorAiStockVerdict[];
  scenarioTriggers?: MarketSectorAiActionScenario[];
}

export interface MarketSectorAiAnalysisRecord {
  analysisId: string;
  tradeDate: string;
  focusSector: string | null;
  question: string;
  broadMarketVerdict: string;
  styleAndLiquidityDiagnosis: string;
  dualFeedbackDiagnosis?: string;
  modernAdaptationNotes?: string[];
  leadingRiseStateSummary: string;
  leadingFallStateSummary: string;
  positionAndRotationDiscipline: string;
  sectorTacticalCards: MarketSectorAiSectionCard[];
  contrarianWarnings: string[];
  visualBoard?: MarketSectorAiVisualBoard | null;
  answerMarkdown: string;
  epistemicBreakdown: EpistemicReportBreakdown | null;
  pipelineSteps: ForecastPipelineStep[];
  providerUsed?: LlmProvider | null;
  modelUsed: string | null;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  tokenUsage: ResearchTokenUsage | null;
  createdAt: string;
}

// ============================================================================
// Stock 360° Predictive Diagnosis, Reverse DCF & Live Quant Screener Types
// ============================================================================

export interface ReverseDcfInsight {
  impliedFcfGrowthPct: number | null; // 5-year FCF CAGR priced in by current market price
  valuationVerdict: '明显低估' | '合理偏低' | '合理区间' | '预期偏贵' | '高估透支' | '样本不足';
  expectationGapNote: string;
  marketRegimeTimingVerdict: string; // Combined valuation + 2026 dual-feedback market weather
  combinedActionPosture: string;
}

export type QuantLiveScreenerMode =
  | 'MAINSTREAM_MOMENTUM'
  | 'LOW_POS_ARBITRAGE'
  | 'OVERSOLD_BOUNCE'
  | 'VALUE_QUALITY_LOWVOL';

export interface QuantScreenerCandidate {
  symbol: string;
  name: string;
  industry: string;
  sectorTier: SectorTierLevel | '未分级';
  sectorRegimeState: string;
  close: number;
  pctChg: number;
  threeDayPctChg: number | null;
  fiveDayPctChg: number | null;
  drawdownFrom5dHighPct: number | null;
  turnoverCny: number;
  turnoverRatePct: number | null;
  volExpansionRatio: number | null;
  peTtm: number | null;
  pb: number | null;
  compositeScore: number; // 0..100
  strategyFitTag: string;
  actionTrigger: string;
  riskTag: string | null;
  inLocalBars: boolean;
  inLocalFinancials: boolean;
}

export interface QuantScreenerPoolPreset {
  id: string;
  label: string;
  description: string;
  symbols: string[];
  recommendedFactorId: FactorId;
}

export interface QuantLiveScreenerReport {
  tradeDate: string;
  universeCount: number;
  marketStage: AdaptiveMarketStage | '数据待同步';
  recommendedStrategyMode: string;
  suggestedPositionBandPct: [number, number];
  singleStockCapPct: number;
  recommendedCashFloorPct: number;
  activeMode: QuantLiveScreenerMode;
  regimeGuidance: string;
  candidates: QuantScreenerCandidate[];
  poolPresets: QuantScreenerPoolPreset[];
  syncedAt: string | null;
}

export interface StockTechnicalIndicators {
  asOfDate: string;
  barCount: number;
  lastClose: number;
  prevClose: number | null;
  changePct: number | null;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
  ma60: number | null;
  macdDif: number | null;
  macdDea: number | null;
  macdHist: number | null;
  macdSignal: '金叉放量' | '多头扩张' | '多头钝化' | '死叉走弱' | '空头底背离迹象' | '样本不足';
  rsi14: number | null;
  kdjK: number | null;
  kdjD: number | null;
  kdjJ: number | null;
  atr14: number | null;
  atrPct: number | null;
  volRatio20d: number | null;
  vwap20: number | null; // 20-day volume-weighted average cost proxy
  vwap60: number | null; // 60-day volume-weighted average cost proxy
  priceVsVwap20Pct: number | null;
  priceVsVwap60Pct: number | null;
  posIn20dRangePct: number | null; // 0..100
  posIn60dRangePct: number | null; // 0..100
  supportLevels: Array<{ label: string; price: number }>;
  resistanceLevels: Array<{ label: string; price: number }>;
  volumePriceSignals: string[];
  trendRegime:
    | '多头主升趋势'
    | '震荡蓄势突破前夜'
    | '高位放量分歧'
    | '弱势下跌通道'
    | '急跌超卖待企稳'
    | '区间箱体整理'
    | '样本不足';
}

export interface StockSectorStanding {
  industry: string;
  sectorTier: SectorTierLevel | '未分级';
  sectorRegimeState: string;
  sectorAvgPctChg: number | null;
  sectorThreeDayPctChg: number | null;
  relativeAlphaVsSectorPct: number | null;
  stockStateTag: string | null;
  strategyRoleTag: SectorConstituentMove['strategyRoleTag'] | null;
  sectorAnchorLeader: { symbol: string; name: string; pctChg: number; isOneWordTrap: boolean } | null;
  marketStage: AdaptiveMarketStage | '数据待同步';
  marketPositionBandPct: [number, number] | null;
  singleStockCapPct: number | null;
  strongStockCatchDownRisk: boolean;
  oversoldBounceScore: number | null;
  oversoldRejectedByHeavyLimitDown: boolean;
}

export interface StockValuationAnchor {
  peTtm: number | null;
  pb: number | null;
  totalMvCny: number | null;
  circMvCny: number | null;
  turnoverRatePct: number | null;
  dcfIntrinsicPriceCny: number | null;
  dcfMarginOfSafetyPct: number | null;
  impliedFcfGrowthPct: number | null;
  valuationSummary: string;
}

export interface StockPredictiveScenario {
  id: 'BULL_BREAKOUT' | 'BASE_CONSOLIDATION' | 'BEAR_INVALIDATION';
  label: string;
  horizonLabel: string;
  targetPriceLow: number;
  targetPriceHigh: number;
  expectedReturnLowPct: number;
  expectedReturnHighPct: number;
  triggerCondition: string;
  volumeConfirmationRule: string;
  invalidationPrice: number;
  riskRewardRatio: number | null;
}

export interface StockDimensionScore {
  id: 'TECHNICAL' | 'CHIP_VOLUME' | 'SECTOR_MARKET' | 'VALUATION_FUNDAMENTAL' | 'CATALYST_RISK';
  label: string;
  score: number | null; // 0..100
  verdict: string;
  detail: string;
}

export interface StockFullDiagnosisSnapshot {
  symbol: string;
  secName: string;
  board: AShareBoard;
  stStatus: StStatus;
  asOfDate: string;
  currentPrice: number | null;
  compositeScore: number | null;
  overallRegimeLabel: string;
  actionablePosture: string;
  dimensions: StockDimensionScore[];
  technicals: StockTechnicalIndicators | null;
  sectorStanding: StockSectorStanding;
  valuationAnchor: StockValuationAnchor;
  predictiveScenarios: StockPredictiveScenario[];
  nextDayWatchChecklist: string[];
  riskRedlines: string[];
  dataCoverageNotes: string[];
  generatedAt: string;
}

export type StockForecastHorizon = 'SHORT_1_5D' | 'SWING_5_20D' | 'MEDIUM_20_60D';

export type TradingHorizon = 'ULTRA_SHORT' | 'SHORT' | 'MID_SHORT' | 'MEDIUM';

export interface HorizonExpectationScenario {
  id: 'BULL_BREAKOUT' | 'BASE_CONSOLIDATION' | 'BEAR_INVALIDATION';
  label: string;
  probabilityPct: number;
  targetPriceLow: number;
  targetPriceHigh: number;
  expectedReturnLowPct: number;
  expectedReturnHighPct: number;
  invalidationPrice: number;
  riskRewardRatio: number | null;
  triggerCondition: string;
  volumeConfirmationRule: string;
}

export interface HorizonExpectationProfile {
  horizon: TradingHorizon;
  label: string;
  shortLabel: string;
  daysLabel: string;
  mappedForecastHorizon: StockForecastHorizon;
  atrMultiplier: number;
  pricingAnchorLabel: string;
  pricingAnchorPrice: number | null;
  pricingAnchorVsCurrentPct: number | null;
  pricingLogicSummary: string;
  suggestedStopPrice: number | null;
  suggestedTargetPrice: number | null;
  expectedValuePct: number | null;
  riskRewardRatio: number | null;
  valuationWeightPct: number;
  technicalWeightPct: number;
  capitalWeightPct: number;
  keyFocusMetrics: Array<{ label: string; value: string; tone?: 'up' | 'down' | 'neutral' }>;
  scenarios: HorizonExpectationScenario[];
}

export interface StockDeepSeekScenarioCard {
  scenarioType: 'BULL' | 'BASE' | 'BEAR';
  title: string;
  probabilityPct: number;
  targetPriceRange: string;
  triggerCondition: string;
  invalidationCondition: string;
  tacticalPlan: string;
}

export interface StockDeepSeekForecastRecord {
  forecastId: string;
  symbol: string;
  secName: string;
  tradeDate: string;
  horizon: StockForecastHorizon;
  horizonLabel: string;
  question: string;
  overallVerdict: string;
  predictionBias: '看多蓄势' | '震荡分化' | '谨慎防守' | '排雷规避';
  leadEdgeThesis: string;
  capitalAndChipRead: string;
  sectorAndDualFeedbackFit: string;
  valuationAndExpectationGap: string;
  scenarioMatrix: StockDeepSeekScenarioCard[];
  contrarianTraps: string[];
  answerMarkdown: string;
  epistemicBreakdown: EpistemicReportBreakdown | null;
  pipelineSteps: ForecastPipelineStep[];
  providerUsed?: LlmProvider | null;
  modelUsed: string | null;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  tokenUsage: ResearchTokenUsage | null;
  promotedThesisId?: string | null;
  // Institutional Buy-Side IC upgrade fields (backward-compatible)
  icDecisionRating?:
    | '高胜率高赔率·重点跟踪'
    | '赔率充足待右侧确认'
    | '预期差收窄·震荡观望'
    | '资金估值背离·谨慎回避'
    | '逻辑证伪·严格规避';
  variantPerception?: string;
  capitalTruth?: string;
  catalystTimeline?: Array<{
    windowLabel: string;
    event: string;
    verifyRule: string;
    falsifyRule: string;
  }>;
  expectedValuePct?: number | null;
  preMortemRisk?: string;
  intelChannelsUsed?: number;
  createdAt: string;
}

// ============================================================================
// Multi-Channel Real A-Share Intelligence Dossier & Buy-Side Cross-Verification
// ============================================================================

export interface StockCapitalFlowDay {
  date: string;
  mainNetCny: number; // 主力净流入 (超大单 + 大单)
  smallNetCny: number; // 小单净流入
  mediumNetCny: number; // 中单净流入
  largeNetCny: number; // 大单净流入
  superLargeNetCny: number; // 超大单净流入
  mainNetPct: number; // 主力净占比 (%)
  smallNetPct: number; // 小单净占比 (%)
  superLargeNetPct: number; // 超大单净占比 (%)
  close: number | null;
  pctChg: number | null;
}

export interface StockMarginFinancingDay {
  date: string;
  marginBalanceCny: number; // 融资余额
  marginBuyCny: number; // 融资买入额
  marginRepayCny: number; // 融资偿还额
  marginNetBuyCny: number; // 融资净买入额
  shortVolumeShares: number | null; // 融券余量(股)
  totalMarginShortBalanceCny: number; // 融资融券余额
}

export interface StockBrokerReportItem {
  infoCode: string;
  title: string;
  orgSName: string;
  publishDate: string;
  ratingName: string;
  ratingChange: string;
  predictThisYearEps: number | null;
  predictNextYearEps: number | null;
  predictNextTwoYearEps: number | null;
  predictThisYearPe: number | null;
}

export interface StockSellSideConsensus {
  reportCount: number;
  buyOrOutperformCount: number;
  neutralOrSellCount: number;
  avgThisYearEps: number | null;
  avgNextYearEps: number | null;
  avgNextTwoYearEps: number | null;
  impliedEpsCagr2yPct: number | null;
  latestReportDate: string | null;
  brokerNames: string[];
}

export interface StockBlockTradeItem {
  tradeDate: string;
  dealPrice: number;
  premiumRatioPct: number; // 折溢价率 (%)
  dealAmtCny: number;
  buyerName: string;
  sellerName: string;
  isInstBuyer: boolean;
  isInstSeller: boolean;
}

export interface StockNewsCatalystItem {
  id: string;
  publishedAt: string;
  title: string;
  summary: string;
  mediaName: string;
  url: string | null;
  sentimentHint: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
}

export interface StockOrgSurveyItem {
  receiveDate: string;
  noticeDate: string;
  receiveObject: string;
  orgCount: number;
}

export interface IndustryBrokerReportItem {
  infoCode: string;
  title: string;
  orgSName: string;
  industryName: string;
  publishDate: string;
  ratingName: string;
}

export interface IntelChannelCoverageItem {
  channelId:
    | 'CAPITAL_FLOW'
    | 'MARGIN_FINANCING'
    | 'SELL_SIDE_REPORTS'
    | 'BLOCK_TRADES'
    | 'STOCK_NEWS'
    | 'ORG_SURVEYS'
    | 'INDUSTRY_REPORTS'
    | 'CNINFO_EVENTS';
  label: string;
  sourceName: string;
  status: 'LIVE' | 'EMPTY' | 'UNAVAILABLE';
  count: number;
  latestTimestamp: string | null;
  note: string;
}

export interface BuySideCrossSignalItem {
  id: string;
  pairLabel: string;
  category:
    | 'CAPITAL_VS_PRICE'
    | 'VALUATION_VS_CONSENSUS'
    | 'SMART_MONEY_VS_RETAIL'
    | 'MARKET_VS_STOCK'
    | 'EVENT_CATALYST';
  signalState: 'RESONANCE_BULL' | 'DIVERGENCE_WARN' | 'NEUTRAL' | 'UNAVAILABLE';
  headline: string;
  evidence: string;
  implication: string;
}

export interface StockIntelDossier {
  symbol: string;
  secName: string;
  industry: string;
  asOfDate: string;
  channels: IntelChannelCoverageItem[];
  liveChannelCount: number;
  capitalFlowDays: StockCapitalFlowDay[];
  fiveDayMainNetCny: number | null;
  fiveDaySuperLargeNetCny: number | null;
  fiveDaySmallNetCny: number | null;
  marginDays: StockMarginFinancingDay[];
  fiveDayMarginNetBuyCny: number | null;
  brokerReports: StockBrokerReportItem[];
  sellSideConsensus: StockSellSideConsensus | null;
  blockTrades: StockBlockTradeItem[];
  stockNews: StockNewsCatalystItem[];
  orgSurveys: StockOrgSurveyItem[];
  industryReports: IndustryBrokerReportItem[];
  crossSignalMatrix: BuySideCrossSignalItem[];
  buySideSummaryVerdict: string;
  collectedAt: string;
}

// ---------------------------------------------------------------------------
// Leader Cycle State, Previous-Cycle Evolution & Emerging New-Leader Detection
// ---------------------------------------------------------------------------

export type LeaderCycleStage =
  | '旧周期主升加速'
  | '旧周期高位分歧'
  | '旧周期退潮切换期'
  | '混沌冰点试错期'
  | '新周期破局启动期'
  | 'UNAVAILABLE';

export type LeaderThemeLifecycleBucket =
  | 'PREV_CYCLE'
  | 'EMERGING_NEW'
  | 'TRANSITION_ROTATION';

export type LeaderThemeEvolutionState =
  | '高位延续'
  | '分歧换手'
  | '退潮出清'
  | '反核修复'
  | '新周期发酵'
  | '首板破局试探';

export type LeaderStockCohort =
  | 'OLD_CYCLE_LEADER'
  | 'OLD_CYCLE_CORE'
  | 'NEW_LEADER_CANDIDATE'
  | 'NEW_CAPACITY_CORE';

export type LeaderStockEvolutionState =
  | '连板加速'
  | '高位放量分歧'
  | '断板横盘承接'
  | '反核二波试探'
  | '退潮破位A杀'
  | '核按钮跌停'
  | '换手卡位龙头'
  | '逆势破局首板'
  | '20cm弹性先锋'
  | '放量容量中军'
  | '趋势主升中军'
  | '缩量一字待检验';

export type LeaderThemePersistenceLabel =
  | '持续多日主线'
  | '老主线退潮'
  | '老题材二波反抽'
  | '新题材连日发酵'
  | '单日脉冲待验证';

export interface LeaderCycleDimensionScore {
  key:
    | 'capitalVolume'
    | 'tradingVolume'
    | 'turnoverRate'
    | 'willingness'
    | 'onOffExchangeFlow'
    | 'chipStructure';
  label: string;
  score: number | null; // 0..100, null when underlying data unavailable
  rawMetricDisplay: string;
  verdictLabel: string;
  detailNote: string;
}

export interface LeaderStockDailyStep {
  tradeDate: string;
  close: number | null;
  pctChg: number | null;
  turnoverCny: number | null;
  turnoverRatePct: number | null;
  volExpansionRatio: number | null;
  boards: number;
  wasLimitUp: boolean;
  wasBroken: boolean;
  wasLimitDown: boolean;
  stepTag: string;
}

export interface LeaderCycleStockNode {
  symbol: string;
  name: string;
  theme: string;
  board: AShareBoard;
  cohort: LeaderStockCohort;
  cohortLabel: string;
  evolutionState: LeaderStockEvolutionState;
  evolutionSummary: string;
  close: number;
  pctChg: number;
  threeDayPctChg: number | null;
  fiveDayPctChg: number | null;
  tenDayPctChg?: number | null;
  twentyDayPctChg?: number | null;
  todayBoards: number;
  peakRecentBoards: number;
  limitUpCount15d?: number;
  brokenCount15d?: number;
  limitDownCount15d?: number;
  historyPatternLabel?: string;
  limitUpStatText: string | null; // e.g., "8天6板"
  isLimitUpToday: boolean;
  isBrokenToday: boolean;
  isLimitDownToday: boolean;
  isOneWordToday: boolean;
  brokenCountToday: number;
  firstSealTime: string | null; // e.g., "09:32"
  sealAmountCny: number | null;
  sealToTurnoverRatioPct: number | null;
  turnoverCny: number;
  circMvCny: number | null;
  turnoverRatePct: number | null;
  volExpansionRatio: number | null;
  closePositionInRange: number | null; // 0..1
  mainNetCny: number | null;
  superLargeNetCny: number | null;
  smallNetCny: number | null;
  mainNetRatioPct: number | null;
  fiveDayMainNetCny: number | null;
  fiveDayMarginNetBuyCny: number | null;
  vwap20DeviationPct: number | null;
  pricePos20dPct: number | null; // 0..100
  drawdownFrom5dHighPct: number | null;
  dimensions: LeaderCycleDimensionScore[];
  compositeScore: number; // 0..100 deterministic multi-factor pre-screen
  dailyTrajectory: LeaderStockDailyStep[];
  riskFlags: string[];
  primeCost20d?: number | null;
  orgParticipatePct?: number | null;
  dragonTiger?: DragonTigerStockSummary | null;
  dataOrigin: DataOriginTag;
}

export interface DragonTigerStockSummary {
  symbol: string;
  name: string;
  tradeDate: string;
  explanation: string;
  totalBuyCny: number;
  totalSellCny: number;
  netAmountCny: number;
  institutionNetCny: number | null;
  northboundNetCny: number | null;
  topHotMoneySeats: string[];
  seatTags: string[];
}

export interface LeaderThemeHistoryPoint {
  tradeDate: string;
  ztCount: number;
  maxBoards: number;
  dtCount: number;
}

export interface LeaderCycleThemeSummary {
  theme: string;
  lifecycleBucket: LeaderThemeLifecycleBucket;
  evolutionState: LeaderThemeEvolutionState;
  persistenceLabel?: LeaderThemePersistenceLabel;
  activeDaysLast5d?: number;
  activeDaysLast10d?: number;
  dailySparkline?: LeaderThemeHistoryPoint[];
  prevCycleLimitUpTotal: number; // historical cumulative limit-ups
  prevPeakBoards: number;
  todayLimitUpCount: number;
  todayMaxBoards: number;
  todayBrokenCount: number;
  todayLimitDownCount: number;
  boardSectorPctChg: number | null;
  boardMainNetCny: number | null;
  boardTurnoverCny: number | null;
  boardTurnoverRatePct: number | null;
  heatDelta: number; // todayLimitUpCount - avg(prevDays)
  themeScore: number;
  narrativeSummary: string;
  coreStocks: Array<{
    symbol: string;
    name: string;
    cohort: LeaderStockCohort;
    evolutionState: LeaderStockEvolutionState;
    todayBoards: number;
    peakRecentBoards: number;
    pctChg: number;
    turnoverRatePct: number | null;
    mainNetCny: number | null;
  }>;
}

export interface LeaderCycleDayMetrics {
  tradeDate: string;
  limitUpCount: number;
  maxConsecutiveBoards: number;
  twoPlusBoardCount?: number;
  promotionRatePct?: number | null; // today (>=2板) / yesterday limitUpCount * 100
  highestBoardSamples: string[];
  brokenCount: number | null;
  limitDownCount: number | null;
  sealRatePct: number | null;
  mainNetCny: number | null; // 两市主力净流入 (场内大资金)
  superLargeNetCny: number | null;
  smallNetCny: number | null; // 两市小单净流入 (场内散户)
  marginBalanceCny: number | null; // 两市融资余额 (场外杠杆存量)
  marginNetBuyCny: number | null; // 两市融资净买入 (场外杠杆增量)
  topThemes: Array<{ theme: string; count: number; maxBoards: number }>;
}

export interface LeaderCycleHistoricalContext {
  lookbackTradingDays: number;
  dateRangeLabel: string; // e.g., "2026-11-25 ~ 2026-12-15"
  sentimentPeakDay: {
    tradeDate: string;
    limitUpCount: number;
    limitDownCount: number | null;
    sealRatePct: number | null;
  } | null;
  heightPeakDay: {
    tradeDate: string;
    maxBoards: number;
    leaderSample: string | null;
  } | null;
  troughDay: {
    tradeDate: string;
    limitUpCount: number;
    limitDownCount: number | null;
  } | null;
  daysSinceSentimentPeak: number;
  daysSinceHeightPeak: number;
  consecutiveHeightDeclineDays: number;
  consecutiveLimitDownExpandDays: number;
  limitUp3dAvg: number | null;
  limitUpPrev5dAvg: number | null;
  limitDown3dAvg: number | null;
  limitDownPrev5dAvg: number | null;
  sealRate3dAvg: number | null;
  sealRatePrev5dAvg: number | null;
  promotionRateToday: number | null;
  promotionRate3dAvg: number | null;
  promotionRatePrev5dAvg: number | null;
  nonLimitUpTrendLeadersCount: number;
  wavePhaseLabel:
    | '主升扩张波段'
    | '高位缩容分歧拐点'
    | '多日退潮加速段'
    | '连续出清逼近冰点'
    | '冰点后多日修复试探'
    | '样本不足';
  waveNarrative: string;
}

export interface MarketOnOffCapitalSnapshot {
  asOfDate: string;
  mainFlowDaysCount?: number; // Exact number of real days available in market capital flow series
  latestMainNetCny: number | null;
  latestSuperLargeNetCny: number | null;
  latestSmallNetCny: number | null;
  fiveDayMainNetCny: number | null; // Strictly null unless >= 5 real trading days are available
  fiveDaySmallNetCny: number | null; // Strictly null unless >= 5 real trading days are available
  marginDate: string | null;
  marginBalanceCny: number | null;
  marginToFloatRatioPct: number | null;
  latestMarginNetBuyCny: number | null;
  fiveDayMarginNetBuyCny: number | null;
  tenDayMarginNetBuyCny: number | null;
  onExchangePosture: string;
  offExchangePosture: string;
  capitalScissorsVerdict: string;
}

export interface LeaderCycleAiStockVerdict {
  symbol: string;
  name: string;
  roleClassification: string; // e.g. "老周期补跌风险" / "新周期换手真龙" / "容量中军承接" / "伪龙陷阱"
  convictionScore: number; // 0..100
  multiFactorReasoning: string;
  capitalAndChipVerdict: string;
  nextSessionTrigger: string;
  falsificationRedLine: string;
}

export interface LeaderCycleDataAuditSummary {
  fullMarketStockCount: number;
  broadIndexLiveCount: number;
  oldLeadersTracked: number;
  oldLeadersWithMainFlow: number;
  newCandidatesTracked: number;
  newCandidatesWithMainFlow: number;
  mainFlowDaysCount: number;
  dragonTigerStockCount: number;
  dragonTigerMatchedLeaders: number;
  liveNewsCount: number;
  historicalDaysTracked?: number;
  historicalZbDtDaysTracked?: number;
  ohlcCrossCheckedLimitUps: string[];
  knownDataGaps: string[];
}

export interface LeaderCycleAiAnalysisRecord {
  analysisId: string;
  tradeDate: string;
  providerUsed?: LlmProvider | null;
  modelUsed: string;
  thinkingEffort?: ThinkingEffort | null;
  reasoningSummary?: string | null;
  aiCycleStage: LeaderCycleStage;
  cycleTransitionVerdict: string;
  prevCycleAuditSummary: string;
  emergingCycleSummary: string;
  capitalFlowInsight: string;
  stockVerdicts: LeaderCycleAiStockVerdict[];
  counterThesisWarnings: string[];
  falsificationConditions: string[];
  consistencyWarnings?: string[];
  evidenceAuditNote?: string | null;
  tokenUsage: ResearchTokenUsage | null;
  createdAt: string;
}

export interface LeaderCycleSnapshot {
  snapshotId: string;
  tradeDate: string;
  trackedDates: string[];
  dataScope: 'REAL_PUBLIC_FULL_POOL' | 'LOCAL_CACHE_PARTIAL';
  cycleStage: LeaderCycleStage;
  cycleStageRationale: string;
  todayLimitUpCount: number;
  todayBrokenCount: number;
  todayLimitDownCount: number;
  todaySealRatePct: number | null;
  todayMaxBoards: number;
  prevMaxBoards: number;
  heightTrendLabel: '高度拓展' | '高度持平' | '高度压缩' | 'UNAVAILABLE';
  historicalCycleContext?: LeaderCycleHistoricalContext;
  broadIndices?: Array<{
    symbol: string;
    name: string;
    lastPrice: number | null;
    changePct: number | null;
    turnoverYi: number | null;
    aboveMa5: boolean | null;
    aboveMa20: boolean | null;
  }>;
  fullMarketBreadth?: {
    universeCount: number;
    advancingCount: number;
    decliningCount: number;
    flatCount: number;
    medianPctChg: number | null;
    totalTurnoverYi: number | null;
    netMainFlowYi: number | null;
  } | null;
  dragonTigerHighlights?: DragonTigerStockSummary[];
  dataAudit?: LeaderCycleDataAuditSummary;
  timeline: LeaderCycleDayMetrics[];
  onOffCapital: MarketOnOffCapitalSnapshot;
  prevCycleThemes: LeaderCycleThemeSummary[];
  emergingThemes: LeaderCycleThemeSummary[];
  transitionThemes: LeaderCycleThemeSummary[];
  oldCycleStocks: LeaderCycleStockNode[];
  newLeaderCandidates: LeaderCycleStockNode[];
  channelHealth: Array<{
    channel: string;
    status: 'LIVE' | 'UNAVAILABLE';
    detail: string;
  }>;
  coverageNote: string;
  syncedAt: string;
}

// ============================================================================
// Tier-1 Individual Stock Research Workspace Types (个股深度研究工作台)
// ============================================================================

export interface StockOrderBookLevel {
  level: number; // 1..5
  price: number | null;
  volumeLots: number | null;
}

export interface StockOrderBookSnapshot {
  symbol: string;
  name: string;
  source: string;
  origin: DataOriginTag;
  tradingStatusLabel: string;
  eventTime: string;
  lastPrice: number | null;
  prevClose: number | null;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
  avgPrice: number | null; // 日内均价 (VWAP)
  changeAmt: number | null;
  changePct: number | null;
  volumeLots: number | null; // 总手
  turnoverCny: number | null; // 成交额
  turnoverRatePct: number | null; // 换手%
  volumeRatio: number | null; // 量比
  limitUpPrice: number | null; // 涨停价
  limitDownPrice: number | null; // 跌停价
  outerVolumeLots: number | null; // 外盘(手)
  innerVolumeLots: number | null; // 内盘(手)
  afterHoursVolumeLots: number | null; // 盘后量(手)
  afterHoursTurnoverCny: number | null; // 盘后额(元)
  entrustRatioPct: number | null; // 委比%
  entrustDiffLots: number | null; // 委差(手)
  asks: StockOrderBookLevel[]; // 卖一..卖五
  bids: StockOrderBookLevel[]; // 买一..买五
  bvpsCny: number | null; // 每股净资产
  roePct: number | null; // ROE%
  epsCny: number | null; // 每股收益
  peDynamic: number | null; // PE(动)
  peTtm: number | null; // PE(TTM)
  pb: number | null; // 市净率
  dividendYieldTtmPct: number | null; // 股息率TTM%
  totalShares: number | null; // 总股本(股)
  floatShares: number | null; // 流通股(股)
  totalMvCny: number | null; // 总市值(元)
  circMvCny: number | null; // 流通市值(元)
}

export interface StockTickPrintItem {
  time: string;
  price: number;
  volumeLots: number;
  orderCount: number | null;
  side: 'BUY' | 'SELL' | 'NEUTRAL';
}

export interface StockIntradayTrendBar {
  time: string;
  date?: string;
  price: number;
  vwapPrice: number | null;
  volumeLots: number;
  turnoverCny: number | null;
}

export type StockResearchChartPeriod =
  | '1d'
  | '5d'
  | '5m'
  | '15m'
  | '30m'
  | '60m'
  | 'day'
  | 'week'
  | 'month';

export type StockResearchChartAdjustment = 'QFQ' | 'HFQ' | 'NONE';

export interface StockResearchChartCandle {
  time: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volumeLots: number;
  turnoverCny: number | null;
  amplitudePct: number | null;
  changePct: number | null;
  changeAmt: number | null;
  turnoverRatePct: number | null;
}

export interface StockResearchChartBundle {
  symbol: string;
  period: StockResearchChartPeriod;
  adjustment: StockResearchChartAdjustment;
  mode: 'INTRADAY' | 'KLINE';
  prevClose: number | null;
  source: string;
  dataOrigin: DataOriginTag;
  intradayTrends: StockIntradayTrendBar[];
  candles: StockResearchChartCandle[];
  fetchedAt: string;
  note?: string;
}

export interface StockCapitalHorizonSummary {
  horizon: '1D' | '3D' | '5D' | '10D';
  label: string; // 今日 / 3日 / 5日 / 10日
  tradingDaysCount: number;
  mainNetCny: number | null;
  superLargeNetCny: number | null;
  largeNetCny: number | null;
  mediumNetCny: number | null;
  smallNetCny: number | null;
  mainNetRatioPct: number | null; // 净占比 / 增仓占比参考%
  marginNetBuyCny: number | null;
  rankInSample: number | null; // 本地实盘缓存截面排名
  sampleTotal: number | null;
  rankBasisLabel: string;
}

export interface StockBelongingBoardItem {
  boardCode: string;
  boardName: string;
  boardType: 'INDUSTRY' | 'CONCEPT' | 'STYLE_REGION';
  pctChg: number | null;
  mainNetCny: number | null;
  mainNetRatioPct: number | null;
  leadStockName: string | null;
  leadStockSymbol: string | null;
}

export interface StockBoardPeerItem {
  symbol: string;
  name: string;
  price: number | null;
  pctChg: number | null;
  turnoverRatePct: number | null;
  volumeRatio: number | null;
  mainNetCny: number | null;
  totalMvCny: number | null;
  circMvCny: number | null;
  isTarget: boolean;
}

export interface StockResearchMicroSnapshot {
  symbol: string;
  tradeDate: string;
  orderBook: StockOrderBookSnapshot | null;
  intradayTrends: StockIntradayTrendBar[];
  tickPrints: StockTickPrintItem[];
  belongingBoards: StockBelongingBoardItem[];
  primaryBoardCode: string | null;
  primaryBoardName: string | null;
  primaryBoardPeers: StockBoardPeerItem[];
  channelStatus: Array<{
    channel: string;
    status: 'LIVE' | 'UNAVAILABLE';
    detail: string;
  }>;
  syncedAt: string;
}

export interface StockPortfolioHoldingContext {
  portfolioId: string;
  portfolioName: string;
  heldShares: number;
  sellableShares: number;
  avgCostCny: number | null;
  marketValueCny: number | null;
  weightPct: number | null;
  unrealizedPnlCny: number | null;
  unrealizedPnlPct: number | null;
}

export interface StockResearchLeaderLinkContext {
  sectorSnapshotTradeDate: string | null;
  industryName: string | null;
  industryRank: number | null;
  industryTotalCount: number | null;
  industryTier: SectorTierLevel | '未分级';
  industryRegimeState: string | null;
  industryPctChg: number | null;
  industryThreeDayPctChg: number | null;
  industryTurnoverSharePct: number | null;
  marketStage: AdaptiveMarketStage | '数据待同步';
  marketRecommendedMode: string | null;
  marketSingleStockCapPct: number | null;
  leaderCycleTradeDate: string | null;
  leaderCycleStage: LeaderCycleStage | null;
  leaderStockCohort: LeaderStockCohort | null;
  leaderEvolutionState: LeaderStockEvolutionState | null;
  todayBoards: number | null;
  peakRecentBoards: number | null;
  dragonTiger: DragonTigerStockSummary | null;
  radarTradeDate: string | null;
  radarRoleTag: string | null;
  aiDeliberatedRole: AiDeliberatedStockRoleVerdict | null;
  aiDeliberatedSector: AiDeliberatedSectorVerdict | null;
}

export type StockMidShortCyclePhase =
  | 'BOTTOM_ACCUMULATION'
  | 'BREAKOUT_START'
  | 'UPTREND_HOLD'
  | 'HIGH_DIVERGENCE'
  | 'DOWNTREND_WEAK'
  | 'OVERSOLD_REBOUND'
  | 'INSUFFICIENT_DATA';

export interface StockTradingTrapItem {
  id: string;
  category:
    | 'INTRADAY_CHASING'
    | 'BIAS_OVEREXTENSION'
    | 'CHIP_DISTRIBUTION'
    | 'DIVERGENCE_TRAP'
    | 'KNIFE_CATCHING'
    | 'T1_POSITION';
  title: string;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  triggered: boolean;
  metricLabel: string;
  detail: string;
  actionAdvice: string;
}

export interface StockInsideOutsideCapitalAnalysis {
  asOfDate: string | null;
  availableDays: number;
  regimeLabel:
    | '机构吸筹·散户交筹'
    | '主力派发·散户接盘'
    | '全场抢筹共振'
    | '缩量失血观望'
    | '样本不足';
  regimeSummary: string;
  main1dCny: number | null;
  main3dCny: number | null;
  main5dCny: number | null;
  main10dCny: number | null;
  retail1dCny: number | null;
  retail5dCny: number | null;
  retail10dCny: number | null;
  scissors5dCny: number | null; // main5d - retail5d
  scissors10dCny: number | null; // main10d - retail10d
  consecutiveMainInflowDays: number;
  marginBalanceCny: number | null;
  marginNetBuy1dCny: number | null;
  marginNetBuy5dCny: number | null;
  marginNetBuy10dCny: number | null;
  marginTrendLabel: '杠杆加仓流入' | '杠杆兑现偿还' | '两融波动平稳' | '暂无两融明细';
  primeCost20d: number | null;
  primeCostSource: 'EASTMONEY_MAIN_COST' | 'VWAP20_PROXY' | 'UNAVAILABLE';
  priceVsPrimeCostPct: number | null;
  orgParticipatePct: number | null;
  outerBuyRatioPct: number | null;
  marketVolumeRatio5d: number | null;
  marketMainNetCny: number | null;
  dailySeries: Array<{
    date: string;
    mainNetCny: number;
    superLargeNetCny: number;
    largeNetCny: number;
    retailNetCny: number;
    marginNetBuyCny: number | null;
  }>;
}

export interface StockMidShortTacticalProfile {
  asOfDate: string | null;
  cyclePhase: StockMidShortCyclePhase;
  cycleLabel: string;
  cycleSummary: string;
  executionStance: string;
  biasMa5Pct: number | null;
  biasMa10Pct: number | null;
  biasMa20Pct: number | null;
  maAlignmentLabel: string;
  bollUpper: number | null;
  bollMid: number | null;
  bollLower: number | null;
  bollWidthPct: number | null;
  bollPositionPct: number | null;
  kdjSignal: string;
  rsiSignal: string;
  intradayVwapDeviationPct: number | null;
  intradayUpperShadowPct: number | null;
  ret5dPct: number | null;
  ret10dPct: number | null;
  ret20dPct: number | null;
  ret60dPct: number | null;
  maxDrawdown20dPct: number | null;
  suggestedStopLossPrice: number | null;
  tacticalLevels: Array<{
    label: string;
    price: number;
    kind: 'RESISTANCE' | 'CURRENT' | 'COST' | 'SUPPORT' | 'STOP';
    distancePct: number | null;
  }>;
  traps: StockTradingTrapItem[];
  insideOutside: StockInsideOutsideCapitalAnalysis;
}

export interface StockPeerEnrichedRow extends StockBoardPeerItem {
  peerRole: '空间领涨龙' | '容量中军' | '弹性前排' | '同步轮动' | '后排滞涨' | '承压领跌';
}

export interface StockSectorRelationshipDiagnostic {
  boardCode: string;
  boardName: string;
  boardType: 'INDUSTRY' | 'CONCEPT' | 'STYLE_REGION';
  targetPctChg: number | null;
  boardPctChg: number | null;
  excessAlphaPct: number | null;
  relationLabel:
    | '板块领涨核心'
    | '主升同频共振'
    | '逆势抗跌独狼'
    | '掉队滞涨跟风'
    | '放量拖累补跌'
    | '同步弱势调整'
    | '数据待补齐';
  relationDetail: string;
  boardWeatherLabel: string;
  boardMainNetCny: number | null;
  boardMainNetRatioPct: number | null;
  targetTurnoverShareOfSamplePct: number | null;
  targetRankByPct: number | null;
  targetRankByMainNet: number | null;
  targetRankByTurnoverRate: number | null;
  targetRankByCircMv: number | null;
  peerSampleCount: number;
  boardAvgPeerPctChg: number | null;
  targetPeerRole: StockPeerEnrichedRow['peerRole'] | null;
  peers: StockPeerEnrichedRow[];
}

export type RealTimeTone = 'STRONG' | 'POSITIVE' | 'NEUTRAL' | 'CAUTION' | 'WEAK' | 'UNAVAILABLE';

export interface StockRealTimeBoardRef {
  boardCode: string;
  boardName: string;
  boardType: 'INDUSTRY' | 'CONCEPT' | 'STYLE_REGION';
  pctChg: number | null;
  mainNetCny: number | null;
  leadStockName: string | null;
  leadStockSymbol: string | null;
}

export interface StockRealTimePeerBenchmark {
  symbol: string;
  name: string;
  price: number | null;
  pctChg: number | null;
  turnoverRatePct: number | null;
  mainNetCny: number | null;
  circMvCny: number | null;
  peerRole: StockPeerEnrichedRow['peerRole'];
  spreadVsTargetPct: number | null;
  isTarget: boolean;
}

export type RealTimeQuantCheckStatus = 'PASS' | 'WARN' | 'MISSING';

export interface StockRealTimeQuantCheckItem {
  id:
    | 'QUOTE_FRESHNESS'
    | 'CROSS_DATE_KLINE'
    | 'MULTI_DAY_CAPITAL'
    | 'PEER_BREADTH'
    | 'CROSS_SOURCE_ALIGNMENT';
  label: string;
  status: RealTimeQuantCheckStatus;
  weightPct: number;
  scorePct: number;
  detail: string;
}

export type AShareSessionPhase =
  | 'PRE_OPEN_CALL_AUCTION'
  | 'MORNING_CONTINUOUS'
  | 'LUNCH_BREAK'
  | 'AFTERNOON_CONTINUOUS'
  | 'CLOSE_CALL_AUCTION'
  | 'POST_CLOSE'
  | 'CLOSED_NON_TRADING_DAY';

export interface StockBroadIndexBenchmark {
  symbol: string;
  name: string;
  lastPrice: number | null;
  changePct: number | null;
  aboveMa5: boolean | null;
  aboveMa20: boolean | null;
  regimeTag: BroadIndexRegimeTag | null;
  tradeDate: string | null;
  origin: DataOriginTag;
}

export interface StockLimitSealMetrics {
  limitState: 'LIMIT_UP' | 'NEAR_LIMIT_UP' | 'LIMIT_DOWN' | 'NEAR_LIMIT_DOWN' | 'NORMAL';
  sealSide: 'BID' | 'ASK' | 'NONE';
  sealPrice: number | null;
  sealLots: number | null;
  sealAmountCny: number | null;
  sealToCircMvPct: number | null;
  sealToTurnoverPct: number | null;
  opposingFiveLevelLots: number | null;
  sealStrengthLabel:
    | '一字强封'
    | '扎实封板'
    | '常规封板'
    | '薄弱封板·防炸板'
    | '逼近涨停试盘'
    | '跌停强封压盘'
    | '跌停弱封观察'
    | '未触及涨跌停';
  sealRiskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'N/A';
  cognitionNote: string;
}

export interface StockTickPrintTierBreakdown {
  buyLots: number;
  sellLots: number;
  neutralLots: number;
  netLots: number;
  buyCount: number;
  sellCount: number;
  sellSharePct: number | null;
}

export interface StockTickPrintStructure {
  sampleCount: number;
  windowStartTime: string | null;
  windowEndTime: string | null;
  totalVolumeLots: number;
  buyVolumeLots: number;
  sellVolumeLots: number;
  netVolumeLots: number;
  sampleTurnoverEstCny: number | null;
  netLargeTickLots: number | null;
  netLargeTickEstCny: number | null;
  superLarge: StockTickPrintTierBreakdown;
  large: StockTickPrintTierBreakdown;
  smallMid: StockTickPrintTierBreakdown;
  lateWindowSellSharePct: number | null;
  atLimitUpTradeLots: number;
  atLimitUpSellLots: number;
  atLimitUpSellSharePct: number | null;
  atLimitDownTradeLots: number;
  atLimitDownBuyLots: number;
  dominantSignature: string;
  cognitionNote: string;
}

export interface StockCapitalCaliberReconciliation {
  dailyMainNetCny: number | null;
  dailyMainNetDate: string | null;
  dailyCaliberDesc: string;
  tickLargeNetLots: number | null;
  tickLargeNetEstCny: number | null;
  tickWindowDesc: string;
  isDivergent: boolean;
  reconciliationLabel:
    | '同向共振偏强'
    | '全天转强·尾窗分歧兑现'
    | '全天流出·尾窗承接修复'
    | '同向偏弱承压'
    | '口径基本一致'
    | '单一口径或样本不足';
  cognitionNote: string;
}

export type StockCounterMarketLabel =
  | '逆大盘走强'
  | '逆势抗跌'
  | '顺大盘同涨'
  | '弱于大盘滞涨'
  | '随大盘调整'
  | '逆势补跌'
  | '指数待同步';

export interface StockMarketTapeContext {
  tradeDate: string | null;
  leaderCycleTradeDate: string | null;
  dataScope: string | null;
  universeCount: number | null;
  advancingCount: number | null;
  decliningCount: number | null;
  flatCount: number | null;
  advanceRatioPct: number | null;
  limitUpCount: number | null;
  limitDownCount: number | null;
  brokenLimitUpCount: number | null;
  bigRiseCount: number | null;
  bigDropCount: number | null;
  medianPctChg: number | null;
  totalTurnoverYi: number | null;
  turnoverDeltaPct: number | null;
  largeVsSmallSpreadPct: number | null;
  growthVsMainSpreadPct: number | null;
  indexVsBreadthStatus: string | null;
  styleVerdict: string | null;
  styleDetailNote: string | null;
  chasingLoopState: string | null;
  prevLimitUpNextDayAvgPct: number | null;
  prevLimitUpPromotionRatePct: number | null;
  prevTop20NextDayAvgPct: number | null;
  dipBuyingLoopState: string | null;
  prevBottom20StabilizeRatePct: number | null;
  tailDropP05Pct: number | null;
  bigDropRatioPct: number | null;
  marketVolumeRatioVs5d: number | null;
  indexMa5BiasPct: number | null;
  strongStockCatchDownRisk: boolean | null;
  oversoldFourConditionsMetCount: number | null;
  leaderCycleStage: string | null;
  leaderCycleNote: string | null;
  sealRatePct: number | null;
  promotionRatePct: number | null;
  todayMaxBoards: number | null;
  prevMaxBoards: number | null;
  heightTrendLabel: string | null;
  hotThemes: string[];
  marketMainFlowYi: number | null;
  marketMarginNetYi: number | null;
  dragonTigerCount: number | null;
  sectorCount: number | null;
  risingSectorCount: number | null;
  fallingSectorCount: number | null;
  mainlineCount: number | null;
  retreatCount: number | null;
  topRisingSectors: Array<{ industry: string; avgPctChg: number; limitUpCount: number; tierLevel: string | null }>;
  topFallingSectors: Array<{ industry: string; avgPctChg: number; limitDownCount: number; tierLevel: string | null }>;
  marketStage: string | null;
  recommendedMode: string | null;
  objectiveEdgePct: number | null;
  suggestedPositionBandPct: [number, number] | null;
  singleStockCapPct: number | null;
  modeExclusionRule: string | null;
  stageSummary: string | null;
  aboveMa5Count: number | null;
  aboveMa20Count: number | null;
  totalIndicesCount: number;
  broadIndices: StockBroadIndexBenchmark[];
  tapeVerdictLabel: string;
  tapeSummary: string;
}

export interface StockRealTimeCrossDateContext {
  shanghaiToday: string;
  shanghaiTime: string;
  sessionPhase: AShareSessionPhase;
  sessionPhaseLabel: string;
  intradayProgressRatio: number;
  quoteTradeDate: string | null;
  quoteAgeCalendarDays: number | null;
  isSameDayQuote: boolean;
  dailyBarLatestDate: string | null;
  dailyBarIncludesToday: boolean;
  dailyBarLagTradingDays: number | null;
  capitalFlowLatestDate: string | null;
  marketSectorTradeDate: string | null;
  leaderCycleTradeDate: string | null;
  boardQuoteTradeDate?: string | null;
  boardDateSource?:
    | 'INHERITED_FROM_REALTIME_PROBE'
    | 'MARKET_SECTOR_SNAPSHOT'
    | 'UNAVAILABLE';
  leaderCycleMatched?: boolean;
  crossDateWarnings: string[];
  ret3dPct: number | null;
  ret5dPct: number | null;
  ret10dPct: number | null;
  ret20dPct: number | null;
  ma5DevPct: number | null;
  ma20DevPct: number | null;
  atr14Pct: number | null;
  todayAtrMultiple: number | null;
  volVs5dAvgRatio: number | null;
  consecutiveUpDownDays: number | null;
  mainNet1dCny: number | null;
  mainNet3dCny: number | null;
  mainNet5dCny: number | null;
  retailNet5dCny: number | null;
  marketStage: string | null;
  leaderCycleStage: string | null;
  industryRankLabel: string | null;
  broadIndices?: StockBroadIndexBenchmark[];
  matchedIndexBenchmark?: StockBroadIndexBenchmark | null;
  alphaVsIndexPct?: number | null;
  counterMarketLabel?: StockCounterMarketLabel;
  marketTape?: StockMarketTapeContext | null;
}

export interface StockRealTimeQuantQualityAudit {
  overallScorePct: number;
  qualityGrade: 'HIGH' | 'MEDIUM' | 'LOW';
  freshnessStatus:
    | 'INTRADAY_SYNCED'
    | 'POST_CLOSE_ALIGNED'
    | 'CROSS_DATE_LAG'
    | 'INCOMPLETE';
  freshnessLabel: string;
  checks: StockRealTimeQuantCheckItem[];
  missingFields: string[];
  preScreenCompositeLabel:
    | '板块领涨主升'
    | '顺风同频走强'
    | '逆势独立走强'
    | '中军放量稳推'
    | '冲高分歧承压'
    | '掉队弱势滞涨'
    | '板块退潮跟跌'
    | '缩量横盘观望'
    | '实时状态待补齐';
  preScreenSelfLabel: string;
  preScreenSectorLabel: StockSectorRelationshipDiagnostic['relationLabel'];
  preScreenPeerLabel: string;
}

export interface StockRealTimeAiDeliberationRecord {
  deliberationId: string;
  symbol: string;
  secName: string;
  boardCode: string | null;
  boardName: string | null;
  tradeDate: string;
  quoteEventTime: string | null;
  providerUsed: LlmProvider;
  modelUsed: string;
  thinkingEffort: ThinkingEffort;
  reasoningSummary: string | null;
  tokenUsage: ResearchTokenUsage | null;
  quantQualityScorePct: number;
  quantQualityGrade: 'HIGH' | 'MEDIUM' | 'LOW';
  compositeStateLabel:
    | '板块领涨主升'
    | '顺风同频走强'
    | '逆势独立走强'
    | '中军放量稳推'
    | '冲高分歧承压'
    | '掉队弱势滞涨'
    | '板块退潮跟跌'
    | '缩量横盘观望'
    | '实时状态待补齐';
  compositeTone: RealTimeTone;
  selfStatusLabel: string;
  selfTone: RealTimeTone;
  sectorRelationLabel: StockSectorRelationshipDiagnostic['relationLabel'];
  sectorTone: RealTimeTone;
  peerCompetitionLabel: string;
  competitionTone: RealTimeTone;
  quantQualityAssessment:
    | '高可信定量'
    | '中等可信·局部有缺口'
    | '低可信·跨日或样本不足';
  confidencePct: number;
  overrodeQuantPreScreen: boolean;
  overrideSummary: string | null;
  crossDateSynthesis: string;
  intradayMicroJudgment: string;
  sectorAndPeerJudgment: string;
  actionPosture: string;
  keyTriggers: string[];
  riskWarnings: string[];
  dataQualityCaveats: string[];
  focusedQuestion?: string | null;
  focusedAnswer?: string | null;
  createdAt: string;
}

export type StockRealTimeAiFreshness =
  | 'LIVE_ALIGNED'
  | 'BOARD_CHANGED'
  | 'QUOTE_UPDATED'
  | 'PENDING_AI';

export interface StockRealTimeStateDiagnosis {
  symbol: string;
  secName: string;
  eventTime: string | null;
  tradingStatusLabel: string;
  syncedAt: string | null;
  dataOrigin: DataOriginTag;
  verdictSource: 'AI_DELIBERATED' | 'QUANT_PRESCREEN_PENDING_AI';
  compositeStateLabel:
    | '板块领涨主升'
    | '顺风同频走强'
    | '逆势独立走强'
    | '中军放量稳推'
    | '冲高分歧承压'
    | '掉队弱势滞涨'
    | '板块退潮跟跌'
    | '缩量横盘观望'
    | '实时状态待补齐';
  compositeTone: RealTimeTone;
  actionPosture: string;
  summary: string;
  drivers: string[];
  quantQuality: StockRealTimeQuantQualityAudit;
  crossDateContext: StockRealTimeCrossDateContext;
  aiDeliberation: StockRealTimeAiDeliberationRecord | null;
  aiFreshness: StockRealTimeAiFreshness;

  selfState: {
    tone: RealTimeTone;
    statusLabel: string;
    lastPrice: number | null;
    prevClose: number | null;
    openPrice: number | null;
    highPrice: number | null;
    lowPrice: number | null;
    avgPrice: number | null;
    pctChg: number | null;
    vwapDevPct: number | null;
    pullbackFromHighPct: number | null;
    intradayRangePosPct: number | null;
    vwapRangePosPct: number | null;
    outerBuyRatioPct: number | null;
    volumeRatio: number | null;
    turnoverRatePct: number | null;
    entrustRatioPct: number | null;
    largeTickNetLots: number | null;
    limitUpPrice: number | null;
    limitDownPrice: number | null;
    limitState: 'LIMIT_UP' | 'NEAR_LIMIT_UP' | 'LIMIT_DOWN' | 'NEAR_LIMIT_DOWN' | 'NORMAL';
    priceVsPrimeCostPct: number | null;
    cycleLabel: string | null;
    sealMetrics?: StockLimitSealMetrics;
    tickStructure?: StockTickPrintStructure;
    capitalCaliber?: StockCapitalCaliberReconciliation;
  };

  sectorRelationState: {
    tone: RealTimeTone;
    boardCode: string | null;
    boardName: string | null;
    boardType: 'INDUSTRY' | 'CONCEPT' | 'STYLE_REGION' | null;
    boardPctChg: number | null;
    targetPctChg: number | null;
    excessAlphaPct: number | null;
    boardMainNetCny: number | null;
    relationLabel: StockSectorRelationshipDiagnostic['relationLabel'];
    boardWeatherLabel: string | null;
    belongingBoardsCount: number;
    upBoardsCount: number;
    downBoardsCount: number;
    flatBoardsCount: number;
    multiBoardResonanceLabel: string;
    strongestBoard: StockRealTimeBoardRef | null;
    weakestBoard: StockRealTimeBoardRef | null;
  };

  peerCompetitionState: {
    tone: RealTimeTone;
    competitionRoleLabel: string;
    peerSampleCount: number;
    targetRankByPct: number | null;
    targetRankByMainNet: number | null;
    targetRankByTurnoverRate: number | null;
    targetRankByCircMv: number | null;
    targetPeerRole: StockPeerEnrichedRow['peerRole'] | null;
    peersUpCount: number;
    peersDownCount: number;
    peersLimitUpCount: number;
    boardAvgPeerPctChg: number | null;
    gapToPctLeaderPct: number | null;
    gapToBoardAvgPct: number | null;
    pctLeader: StockRealTimePeerBenchmark | null;
    mainNetLeader: StockRealTimePeerBenchmark | null;
    capacityCore: StockRealTimePeerBenchmark | null;
    keyCompetitors: StockRealTimePeerBenchmark[];
  };
}

export interface StockResearchWorkspaceBundle {
  symbol: string;
  secName: string;
  board: AShareBoard;
  stStatus: StStatus;
  asOfDate: string;
  micro: StockResearchMicroSnapshot | null;
  realtimeState: StockRealTimeStateDiagnosis;
  capitalHorizons: StockCapitalHorizonSummary[];
  tacticalProfile: StockMidShortTacticalProfile;
  primarySectorRelation: StockSectorRelationshipDiagnostic | null;
  diagnosis: StockFullDiagnosisSnapshot;
  midShortFactors: MidShortFactorDecomposition | null;
  dossier: StockIntelDossier | null;
  dailyBars: DailyBar[];
  financials: FinancialStatementRecord[];
  announcements: AnnouncementItem[];
  intelligenceEvents: IntelligenceEvent[];
  stockForecasts: StockDeepSeekForecastRecord[];
  qaMessages: IntelligenceQaMessage[];
  portfolioHolding: StockPortfolioHoldingContext | null;
  leaderContext: StockResearchLeaderLinkContext;
  loadedAt: string;
}








