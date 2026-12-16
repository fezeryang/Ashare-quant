import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseAShareSymbol } from '../core/ashareRules.ts';
import {getShanghaiParts} from '../core/calendar.ts';
import type {LivePacket} from './liveMarket.ts';
import { usableMark, marketTimestamp, type PriceMark } from '../core/quoteTime.ts';
import { computePortfolioState } from '../core/ledger.ts';
import type {
  AdjustmentType,
  AnnouncementDocument,
  AnnouncementItem,
  ChaosDrillRunReport,
  CounterThesisReport,
  DailyBar,
  DataQualityEvent,
  DocumentChunk,
  EpistemicReportBreakdown,
  EventCitation,
  EventConfidenceStatus,
  EventSentiment,
  FinancialStatementRecord,
  HarnessSkillId,
  IntelligenceEvent,
  IntelligenceEventFeatures,
  IntelligenceQaMessage,
  IntelligenceQaMode,
  IntelligenceQaVerdict,
  KillSwitchState,
  LatencyStats,
  LedgerEntry,
  LedgerEntryType,
  MarketSectorAiAnalysisRecord,
  MarketSectorStructureSnapshot,
  MarketSnapshot,
  ModelExperimentRecord,
  ModelExperimentRole,
  OpportunityThesis,
  OpportunityThesisStatus,
  OrderSide,
  PdfIngestStatus,
  PortfolioAccountType,
  PortfolioAlertRecord,
  PortfolioAlertSeverity,
  PortfolioPolicy,
  PortfolioRecord,
  ReplayTick,
  ResearchReviewStatus,
  ResearchRun,
  ResearchRunStatus,
  ResearchRunStep,
  ResearchTokenUsage,
  ShadowOrderEvent,
  ShadowOrderRecord,
  ShadowOrderStatus,
  ShortTermAiForecastRecord,
  ShortTermRadarSnapshot,
  StockDailyBasicMetrics,
  StockDeepSeekForecastRecord,
  StructuredEventType,
  TargetWeightEntry,
  TerminalWorkspacePreset,
  Timeframe,
  ToolAuditLog,
  TradePlanRecord,
  WatchlistInstrument,
} from '../domain/types.ts';
import { buildDefaultPortfolioPolicy } from '../core/rebalanceEngine.ts';

const CORE_UNIVERSE_SEEDS: Array<{
  symbol: string;
  name: string;
  industry: string;
  inWatchlist: boolean;
}> = [
  { symbol: '600519.SH', name: '贵州茅台', industry: '白酒/消费', inWatchlist: true },
  { symbol: '000001.SZ', name: '平安银行', industry: '银行/金融', inWatchlist: true },
  { symbol: '300750.SZ', name: '宁德时代', industry: '动力电池/新能源', inWatchlist: true },
  { symbol: '688981.SH', name: '中芯国际', industry: '半导体代工', inWatchlist: true },
  { symbol: '601318.SH', name: '中国平安', industry: '保险/金融', inWatchlist: true },
  { symbol: '600036.SH', name: '招商银行', industry: '银行/金融', inWatchlist: true },
  { symbol: '000858.SZ', name: '五粮液', industry: '白酒/消费', inWatchlist: false },
  { symbol: '002594.SZ', name: '比亚迪', industry: '新能源汽车', inWatchlist: true },
  { symbol: '601899.SH', name: '紫金矿业', industry: '有色金属', inWatchlist: false },
  { symbol: '600900.SH', name: '长江电力', industry: '公用事业/水电', inWatchlist: false },
  { symbol: '300059.SZ', name: '东方财富', industry: '证券/金融科技', inWatchlist: false },
  { symbol: '688111.SH', name: '金山办公', industry: '基础软件', inWatchlist: false },
  { symbol: '920799.BJ', name: '艾融软件', industry: '金融软件/北交所', inWatchlist: true },
  { symbol: '000001.SH', name: '上证指数', industry: '市场基准指数', inWatchlist: true },
  { symbol: '399001.SZ', name: '深证成指', industry: '市场基准指数', inWatchlist: false },
  { symbol: '399006.SZ', name: '创业板指', industry: '市场基准指数', inWatchlist: false },
];

export function computePercentile(sortedNums: readonly number[], p: number): number | null {
  if (sortedNums.length === 0) return null;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1));
  return sortedNums[idx];
}

function resolveRiskStatus(
  name?: string, reported?: WatchlistInstrument['stStatus'], previous?: WatchlistInstrument['stStatus'],
): WatchlistInstrument['stStatus'] {
  if (reported === 'ST' || reported === 'STAR_ST' || reported === 'REVIEW') return reported;
  if (!reported && previous && previous !== 'NORMAL') return previous;
  return /^S?\*?ST/i.test(name?.trim() ?? '') ? 'REVIEW' : 'NORMAL';
}

export class InvestmentStore {
  private marketReader?:()=>ReadonlyMap<string,MarketSnapshot>|undefined;
  private marketBoard?:()=>LivePacket;
  attachMarketFeed(reader:()=>ReadonlyMap<string,MarketSnapshot>|undefined,board:()=>LivePacket){
    this.marketReader=reader;
    this.marketBoard=board;
  }
  getCurrentMarket(){return this.marketReader?.()}
  getCurrentBoard(){return this.marketBoard?.()}
  expectedCloseDay(now=new Date()){
    const {dateStr,hour}=getShanghaiParts(now);
    const cal=this.getTradingCalendarDay(dateStr);
    return cal?.isOpen&&hour>=15?dateStr:cal?.pretradeDate??undefined;
  }
  latestCloseDay(){
    const day=this.db.prepare('SELECT max(trade_date) as day FROM board_closes').get()?.day;
    return typeof day==='string'?day:undefined;
  }
  private readonly db: DatabaseSync;

  constructor(dbPath: string, private readonly relayOnly = false) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    this.initSchema();
    // Preserve the original normalized payload and actual DB observation time, including revisions.
    this.db.exec(`CREATE TABLE IF NOT EXISTS financial_statement_versions (
      id INTEGER PRIMARY KEY, symbol TEXT NOT NULL, report_date TEXT NOT NULL,
      recorded_at TEXT NOT NULL, payload_json TEXT NOT NULL, UNIQUE(symbol,report_date,recorded_at,payload_json));
      CREATE INDEX IF NOT EXISTS financial_versions_asof ON financial_statement_versions(symbol,recorded_at,report_date);
      INSERT OR IGNORE INTO financial_statement_versions(symbol,report_date,recorded_at,payload_json)
        SELECT symbol,report_date,updated_at,payload_json FROM financial_statements
        WHERE NOT EXISTS (SELECT 1 FROM financial_statement_versions v WHERE v.symbol=financial_statements.symbol AND v.report_date=financial_statements.report_date);`);
    for (const action of ['INSERT','UPDATE']) this.db.exec(`
      CREATE TRIGGER IF NOT EXISTS version_financial_${action} AFTER ${action} ON financial_statements
      WHEN (SELECT payload_json FROM financial_statement_versions WHERE symbol=NEW.symbol AND report_date=NEW.report_date ORDER BY id DESC LIMIT 1) IS NOT NEW.payload_json
      BEGIN INSERT INTO financial_statement_versions(symbol,report_date,recorded_at,payload_json)
        VALUES(NEW.symbol,NEW.report_date,NEW.updated_at,NEW.payload_json); END;
`);
    for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS lock_financial_versions_${op} BEFORE ${op} ON financial_statement_versions BEGIN SELECT RAISE(ABORT,'immutable financial version'); END;`);
    this.db.exec('CREATE TABLE IF NOT EXISTS current_listings(symbol TEXT PRIMARY KEY)');
    this.seedDefaults();
    // Connection-local read views isolate old vendor history without deleting archived ticks or account facts.
    if (relayOnly) this.db.exec(`
      CREATE TEMP VIEW relay_directory AS SELECT * FROM main.instruments WHERE list_date <> ''
        AND (NOT EXISTS(SELECT 1 FROM main.current_listings) OR symbol IN (SELECT symbol FROM main.current_listings));
      CREATE TEMP VIEW relay_ticks AS SELECT * FROM main.snapshot_ticks WHERE source LIKE 'Tushare %';
      CREATE TEMP VIEW relay_bars AS SELECT * FROM main.daily_bars WHERE source LIKE 'Tushare %' AND origin='REAL_AUTHORIZED';
    `);
  }

  getForecastConnection(): DatabaseSync { return this.db; }

  close() {
    this.db.close();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS instruments (
        symbol TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        exchange TEXT NOT NULL,
        board TEXT NOT NULL,
        name TEXT NOT NULL,
        industry TEXT NOT NULL DEFAULT '未分类',
        pinyin TEXT NOT NULL DEFAULT '',
        list_date TEXT NOT NULL DEFAULT '',
        st_status TEXT NOT NULL DEFAULT 'NORMAL',
        listing_status TEXT NOT NULL DEFAULT 'LISTED',
        in_watchlist INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_instruments_code_name
        ON instruments(code, name);

      CREATE TABLE IF NOT EXISTS trading_calendar (
        exchange TEXT NOT NULL,
        cal_date TEXT NOT NULL,
        is_open INTEGER NOT NULL,
        pretrade_date TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (exchange, cal_date)
      );

      CREATE TABLE IF NOT EXISTS stock_daily_basic (
        symbol TEXT PRIMARY KEY,
        trade_date TEXT NOT NULL,
        close REAL,
        turnover_rate_pct REAL,
        volume_ratio REAL,
        pe_ttm REAL,
        pb REAL,
        ps_ttm REAL,
        dv_ttm_pct REAL,
        total_mv_cny REAL,
        circ_mv_cny REAL,
        origin TEXT NOT NULL,
        source TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_bars (
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        adjustment TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        open REAL NOT NULL,
        close REAL NOT NULL,
        high REAL NOT NULL,
        low REAL NOT NULL,
        volume_lots REAL NOT NULL,
        source TEXT NOT NULL,
        origin TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (symbol, timeframe, adjustment, trade_date)
      );

      CREATE TABLE IF NOT EXISTS board_closes (
        symbol TEXT PRIMARY KEY, trade_date TEXT NOT NULL, close REAL NOT NULL, pre_close REAL NOT NULL, received_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS snapshot_ticks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        symbol TEXT NOT NULL,
        source TEXT NOT NULL,
        origin TEXT NOT NULL,
        last_price REAL,
        prev_close REAL,
        open_price REAL,
        high_price REAL,
        low_price REAL,
        volume_lots REAL,
        turnover_cny REAL,
        event_time TEXT NOT NULL,
        received_at TEXT NOT NULL,
        latency_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_snapshot_symbol_time
        ON snapshot_ticks(symbol, id DESC);

      CREATE TABLE IF NOT EXISTS terminal_workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        adjustment TEXT NOT NULL,
        board_filter TEXT NOT NULL DEFAULT 'ALL',
        compare_symbols_json TEXT NOT NULL DEFAULT '[]',
        indicators_json TEXT NOT NULL DEFAULT '{"ma5":true,"ma20":true,"ma60":false,"boll":false}',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS announcements (
        announcement_id TEXT PRIMARY KEY,
        sec_code TEXT NOT NULL,
        symbol TEXT NOT NULL,
        sec_name TEXT NOT NULL,
        title TEXT NOT NULL,
        disclosed_time TEXT NOT NULL,
        received_at TEXT NOT NULL,
        adjunct_url TEXT NOT NULL,
        source TEXT NOT NULL,
        origin TEXT NOT NULL,
        content_hash TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS data_quality_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        status TEXT NOT NULL,
        http_status INTEGER,
        latency_ms INTEGER NOT NULL,
        message TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS portfolios (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        account_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ledger_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        portfolio_id TEXT NOT NULL,
        entry_type TEXT NOT NULL,
        symbol TEXT,
        trade_date TEXT NOT NULL,
        quantity REAL NOT NULL,
        price_cny REAL NOT NULL,
        fee_cny REAL NOT NULL,
        tax_cny REAL NOT NULL,
        cash_delta_cny REAL NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS external_statements (
        id INTEGER PRIMARY KEY AUTOINCREMENT, portfolio_id TEXT NOT NULL, trade_date TEXT NOT NULL,
        cash_cny REAL NOT NULL, positions_json TEXT NOT NULL, recorded_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS external_by_portfolio_day ON external_statements (portfolio_id, trade_date, id DESC);
      CREATE TABLE IF NOT EXISTS ledger_reversals (
        entry_id INTEGER PRIMARY KEY REFERENCES ledger_entries(id),
        portfolio_id TEXT NOT NULL, reason TEXT NOT NULL,
        actor TEXT NOT NULL, reversed_at TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS ledger_entry_preserve_delete BEFORE DELETE ON ledger_entries
        BEGIN SELECT RAISE(ABORT, 'ledger entries are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS ledger_entry_preserve_update BEFORE UPDATE ON ledger_entries
        BEGIN SELECT RAISE(ABORT, 'ledger entries are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS ledger_reversal_preserve_delete BEFORE DELETE ON ledger_reversals
        BEGIN SELECT RAISE(ABORT, 'ledger reversals are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS ledger_reversal_preserve_update BEFORE UPDATE ON ledger_reversals
        BEGIN SELECT RAISE(ABORT, 'ledger reversals are append-only'); END;

      CREATE TABLE IF NOT EXISTS announcement_documents (
        announcement_id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        title TEXT NOT NULL,
        disclosed_time TEXT NOT NULL,
        adjunct_url TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        byte_length INTEGER NOT NULL,
        page_count INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        status TEXT NOT NULL,
        error_message TEXT,
        ingested_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS announcement_chunks (
        chunk_id TEXT PRIMARY KEY,
        announcement_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        disclosed_time TEXT NOT NULL,
        page_number INTEGER NOT NULL,
        paragraph_index INTEGER NOT NULL,
        char_start INTEGER NOT NULL,
        char_end INTEGER NOT NULL,
        text TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chunks_ann
        ON announcement_chunks(announcement_id, page_number, paragraph_index);

      CREATE TABLE IF NOT EXISTS intelligence_events (
        event_id TEXT PRIMARY KEY,
        announcement_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        sec_name TEXT NOT NULL,
        title TEXT NOT NULL,
        event_type TEXT NOT NULL,
        sentiment TEXT NOT NULL,
        impact_score INTEGER NOT NULL,
        disclosed_time TEXT NOT NULL,
        summary TEXT NOT NULL,
        key_metrics_json TEXT NOT NULL,
        citations_json TEXT NOT NULL,
        extraction_engine TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_symbol_time
        ON intelligence_events(symbol, disclosed_time DESC);

      CREATE TABLE IF NOT EXISTS research_runs (
        run_id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        announcement_id TEXT,
        status TEXT NOT NULL,
        model_used TEXT,
        current_step_index INTEGER NOT NULL,
        total_steps INTEGER NOT NULL,
        steps_json TEXT NOT NULL,
        citations_json TEXT NOT NULL,
        output_summary TEXT,
        counter_thesis_json TEXT,
        injection_signals_json TEXT NOT NULL,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tool_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        step_index INTEGER NOT NULL,
        tool_name TEXT NOT NULL,
        allowed INTEGER NOT NULL,
        args_json TEXT NOT NULL,
        result_summary TEXT NOT NULL,
        blocked_reason TEXT,
        duration_ms INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tool_audit_run
        ON tool_audit_logs(run_id, id DESC);

      CREATE TABLE IF NOT EXISTS financial_statements (
        symbol TEXT NOT NULL,
        report_date TEXT NOT NULL,
        report_name TEXT NOT NULL,
        disclosed_date TEXT NOT NULL,
        revised_date TEXT,
        origin TEXT NOT NULL,
        source TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (symbol, report_date)
      );

      CREATE INDEX IF NOT EXISTS idx_fin_symbol_pit
        ON financial_statements(symbol, disclosed_date DESC, report_date DESC);

      CREATE TABLE IF NOT EXISTS opportunity_theses (
        thesis_id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        sec_name TEXT NOT NULL,
        status TEXT NOT NULL,
        headline TEXT NOT NULL,
        valuation_summary TEXT NOT NULL,
        factor_summary TEXT NOT NULL,
        counter_thesis_risk TEXT NOT NULL,
        intrinsic_value REAL,
        current_price REAL,
        upside_pct REAL,
        linked_events_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_thesis_symbol_time
        ON opportunity_theses(symbol, updated_at DESC);

      CREATE TABLE IF NOT EXISTS portfolio_policies (
        portfolio_id TEXT PRIMARY KEY,
        max_single_weight_pct REAL NOT NULL,
        min_cash_buffer_pct REAL NOT NULL,
        max_drawdown_pct REAL NOT NULL,
        drift_threshold_pct REAL NOT NULL,
        min_trade_amount_cny REAL NOT NULL,
        slippage_bps REAL NOT NULL,
        target_weights_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS portfolio_alerts (
        alert_id TEXT PRIMARY KEY,
        dedup_key TEXT UNIQUE NOT NULL,
        portfolio_id TEXT NOT NULL,
        alert_type TEXT NOT NULL,
        symbol TEXT,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        acknowledged INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_alerts_port_date
        ON portfolio_alerts(portfolio_id, trade_date DESC, created_at DESC);

      CREATE TABLE IF NOT EXISTS trade_plans (
        plan_id TEXT PRIMARY KEY,
        portfolio_id TEXT NOT NULL,
        as_of_date TEXT NOT NULL,
        risk_status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plans_port_time
        ON trade_plans(portfolio_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS execution_controls (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shadow_orders (
        order_id TEXT PRIMARY KEY,
        client_order_id TEXT UNIQUE NOT NULL,
        portfolio_id TEXT NOT NULL,
        plan_id TEXT,
        symbol TEXT NOT NULL,
        sec_name TEXT NOT NULL,
        side TEXT NOT NULL,
        status TEXT NOT NULL,
        execution_channel TEXT NOT NULL,
        limit_price_cny REAL NOT NULL,
        ordered_shares INTEGER NOT NULL,
        filled_shares INTEGER NOT NULL,
        avg_fill_price_cny REAL,
        fee_cny REAL NOT NULL,
        tax_cny REAL NOT NULL,
        slippage_bps REAL,
        slippage_cost_cny REAL NOT NULL,
        reject_reason TEXT,
        ledger_entry_ids_json TEXT NOT NULL,
        state_history_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_shadow_orders_port_time
        ON shadow_orders(portfolio_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS chaos_drill_runs (
        drill_id TEXT PRIMARY KEY,
        executed_at TEXT NOT NULL,
        passed_count INTEGER NOT NULL,
        total_count INTEGER NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS model_experiments (
        experiment_id TEXT PRIMARY KEY,
        model_name TEXT NOT NULL,
        model_type TEXT NOT NULL,
        role TEXT NOT NULL,
        parameters_summary TEXT NOT NULL,
        annual_return_pct REAL NOT NULL,
        sharpe_ratio REAL NOT NULL,
        max_drawdown_pct REAL NOT NULL,
        cvar_95_daily_pct REAL,
        pit_verified INTEGER NOT NULL DEFAULT 1,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS harness_skill_states (
        skill_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS intelligence_qa_messages (
        message_id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        mode TEXT NOT NULL,
        question TEXT NOT NULL,
        answer_markdown TEXT NOT NULL,
        verdict_json TEXT,
        epistemic_json TEXT,
        citations_json TEXT NOT NULL,
        model_used TEXT,
        token_usage_json TEXT,
        linked_thesis_id TEXT,
        blocked_signals_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_intelligence_qa_symbol_time
        ON intelligence_qa_messages(symbol, created_at DESC);

      CREATE TABLE IF NOT EXISTS short_term_radar_snapshots (
        snapshot_id TEXT PRIMARY KEY,
        trade_date TEXT NOT NULL,
        data_scope TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        synced_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_short_term_radar_synced
        ON short_term_radar_snapshots(synced_at DESC);

      CREATE TABLE IF NOT EXISTS short_term_ai_forecasts (
        forecast_id TEXT PRIMARY KEY,
        trade_date TEXT NOT NULL,
        focus_symbol TEXT NOT NULL,
        focus_question TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        linked_thesis_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_short_term_forecasts_created
        ON short_term_ai_forecasts(created_at DESC);

      CREATE TABLE IF NOT EXISTS market_sector_snapshots (
        snapshot_id TEXT PRIMARY KEY,
        trade_date TEXT NOT NULL,
        data_scope TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        synced_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_market_sector_snapshots_synced
        ON market_sector_snapshots(synced_at DESC);

      CREATE TABLE IF NOT EXISTS market_sector_ai_analyses (
        analysis_id TEXT PRIMARY KEY,
        trade_date TEXT NOT NULL,
        focus_sector TEXT,
        question TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_market_sector_ai_created
        ON market_sector_ai_analyses(created_at DESC);

      CREATE TABLE IF NOT EXISTS stock_ai_forecasts (
        forecast_id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        horizon TEXT NOT NULL,
        model TEXT,
        payload_json TEXT NOT NULL,
        linked_thesis_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_stock_ai_forecasts_symbol_created
        ON stock_ai_forecasts(symbol, created_at DESC);
    `);

    const ensureColumns = (table: string, defs: Array<{ name: string; sql: string }>) => {
      const existingCols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      const existingNames = new Set(existingCols.map((c) => c.name));
      for (const def of defs) {
        if (!existingNames.has(def.name)) {
          this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${def.sql};`);
        }
      }
    };

    ensureColumns('instruments', [
      { name: 'pinyin', sql: "pinyin TEXT NOT NULL DEFAULT ''" },
      { name: 'list_date', sql: "list_date TEXT NOT NULL DEFAULT ''" },
    ]);

    ensureColumns('intelligence_events', [
      { name: 'available_time', sql: 'available_time TEXT' },
      { name: 'confidence_status', sql: 'confidence_status TEXT' },
      { name: 'event_features_json', sql: 'event_features_json TEXT' },
    ]);

    ensureColumns('intelligence_qa_messages', [
      {name:'portfolio_id',sql:'portfolio_id TEXT'},
      {name:'disclosure_json',sql:'disclosure_json TEXT'},
    ]);
    ensureColumns('research_runs', [
      {name:'portfolio_id',sql:'portfolio_id TEXT'},
      {name:'evidence_json',sql:'evidence_json TEXT'},
      {name:'evidence_use_json',sql:'evidence_use_json TEXT'},
      { name: 'skill_version', sql: 'skill_version TEXT' },
      { name: 'requested_model', sql: 'requested_model TEXT' },
      { name: 'max_tool_turns', sql: 'max_tool_turns INTEGER' },
      { name: 'token_usage_json', sql: 'token_usage_json TEXT' },
      { name: 'epistemic_json', sql: 'epistemic_json TEXT' },
      { name: 'review_status', sql: "review_status TEXT DEFAULT 'PENDING_REVIEW'" },
      { name: 'review_note', sql: 'review_note TEXT' },
      { name: 'reviewed_at', sql: 'reviewed_at TEXT' },
      { name: 'linked_thesis_id', sql: 'linked_thesis_id TEXT' },
    ]);
  }

  private seedDefaults() {
    this.db.exec(`UPDATE instruments SET st_status = 'REVIEW'
      WHERE st_status = 'NORMAL' AND (
        upper(trim(name)) LIKE 'ST%' OR upper(trim(name)) LIKE '*ST%' OR
        upper(trim(name)) LIKE 'S*ST%' OR upper(trim(name)) LIKE 'SST%')`);
    const now = new Date().toISOString();
    const insertInst = this.db.prepare(`
      INSERT OR IGNORE INTO instruments
        (symbol, code, exchange, board, name, industry, st_status, listing_status, in_watchlist, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'NORMAL', 'LISTED', ?, ?)
    `);

    for (const seed of CORE_UNIVERSE_SEEDS) {
      const parsed = parseAShareSymbol(seed.symbol);
      insertInst.run(
        parsed.symbol,
        parsed.code,
        parsed.exchange,
        parsed.board,
        seed.name,
        seed.industry,
        seed.inWatchlist ? 1 : 0,
        now,
      );
    }

    const insertPort = this.db.prepare(`
      INSERT OR IGNORE INTO portfolios (id, name, account_type, created_at)
      VALUES (?, ?, ?, ?)
    `);
    insertPort.run('p-readonly-main', '个人实盘主账簿', 'REAL_READONLY', now);
    this.db
      .prepare(
        `UPDATE portfolios
         SET name = '个人实盘主账簿'
         WHERE id = 'p-readonly-main'
           AND name IN ('个人只读主账簿 (手工/CSV 对账)', '个人只读主账簿（手工/CSV 对账）')`,
      )
      .run();

    // Preserve legacy shadow portfolios and drill history. Never erase ledger facts during startup.
  }

  upsertInstrument(
    symbol: string,
    name?: string,
    inWatchlist?: boolean,
    extra?: { industry?: string; pinyin?: string; listDate?: string; stStatus?: WatchlistInstrument['stStatus'] },
  ) {
    const parsed = parseAShareSymbol(symbol);
    const now = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT st_status, name, industry, in_watchlist, pinyin, list_date FROM instruments WHERE symbol = ?')
      .get(parsed.symbol) as
      | { st_status: WatchlistInstrument['stStatus']; name: string; industry: string; in_watchlist: number; pinyin: string; list_date: string }
      | undefined;
    const status = resolveRiskStatus(name ?? existing?.name, extra?.stStatus, existing?.st_status);
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO instruments
            (symbol, code, exchange, board, name, industry, pinyin, list_date, st_status, listing_status, in_watchlist, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'LISTED', ?, ?)`,
        )
        .run(
          parsed.symbol,
          parsed.code,
          parsed.exchange,
          parsed.board,
          name || parsed.symbol,
          extra?.industry || '待分类',
          extra?.pinyin?.toLowerCase() || '',
          extra?.listDate || '',
          status,
          inWatchlist ? 1 : 0,
          now,
        );
    } else {
      this.db
        .prepare(
          `UPDATE instruments
           SET name = COALESCE(?, name),
               industry = COALESCE(?, industry),
               pinyin = CASE WHEN ? != '' THEN ? ELSE pinyin END,
               list_date = CASE WHEN ? != '' THEN ? ELSE list_date END,
               in_watchlist = COALESCE(?, in_watchlist),
               st_status = ?,
               updated_at = ?
           WHERE symbol = ?`,
        )
        .run(
          name && name !== parsed.symbol ? name : null,
          extra?.industry && extra.industry !== '待分类' ? extra.industry : null,
          extra?.pinyin?.toLowerCase() || '',
          extra?.pinyin?.toLowerCase() || '',
          extra?.listDate || '',
          extra?.listDate || '',
          inWatchlist === undefined ? null : inWatchlist ? 1 : 0,
          status,
          now,
          parsed.symbol,
        );
    }
  }

  bulkUpsertInstruments(
    items: ReadonlyArray<{
      symbol: string;
      code: string;
      exchange: string;
      board: string;
      name: string;
      industry?: string;
      pinyin?: string;
      listDate?: string;
      stStatus?: WatchlistInstrument['stStatus'];
    }>,
    completeDirectory=false,
  ): number {
    if (items.length === 0) return 0;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO instruments
        (symbol, code, exchange, board, name, industry, pinyin, list_date, st_status, listing_status, in_watchlist, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'LISTED', 0, ?)
      ON CONFLICT(symbol) DO UPDATE SET
        name = CASE WHEN excluded.name != excluded.symbol THEN excluded.name ELSE instruments.name END,
        industry = CASE WHEN excluded.industry != '' AND excluded.industry != '待分类' THEN excluded.industry ELSE instruments.industry END,
        pinyin = CASE WHEN excluded.pinyin != '' THEN excluded.pinyin ELSE instruments.pinyin END,
        list_date = CASE WHEN excluded.list_date != '' THEN excluded.list_date ELSE instruments.list_date END,
        st_status = CASE WHEN ? OR instruments.st_status = 'NORMAL' THEN excluded.st_status
                         ELSE instruments.st_status END,
        updated_at = excluded.updated_at
    `);
    this.db.exec('BEGIN');
    try {
      for (const item of items) {
        stmt.run(
          item.symbol,
          item.code,
          item.exchange,
          item.board,
          item.name || item.symbol,
          item.industry || '未分类',
          (item.pinyin || '').toLowerCase(),
          item.listDate || '',
          resolveRiskStatus(item.name, item.stStatus),
          now,
          item.stStatus ? 1 : 0,
        );
      }
      // Membership in today's complete stock_basic list is independent of
      // archived metadata. A missing row never implies a confirmed delisting.
      if(completeDirectory){
        this.db.exec('DELETE FROM current_listings');
        const add=this.db.prepare('INSERT INTO current_listings VALUES(?)');
        for(const item of items)add.run(item.symbol);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return items.length;
  }

  saveTradingCalendar(
    rows: ReadonlyArray<{
      exchange: string;
      calDate: string;
      isOpen: boolean;
      pretradeDate: string | null;
    }>,
  ): number {
    if (rows.length === 0) return 0;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO trading_calendar (exchange, cal_date, is_open, pretrade_date, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(exchange, cal_date) DO UPDATE SET
        is_open = excluded.is_open,
        pretrade_date = excluded.pretrade_date,
        updated_at = excluded.updated_at
      WHERE trading_calendar.is_open IS NOT excluded.is_open
         OR trading_calendar.pretrade_date IS NOT excluded.pretrade_date
    `);
    this.db.exec('BEGIN');
    try {
      for (const r of rows) {
        stmt.run(r.exchange, r.calDate, r.isOpen ? 1 : 0, r.pretradeDate, now);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return rows.length;
  }

  getTradingCalendarDay(calDate: string, exchange = 'SSE'): { isOpen: boolean; pretradeDate: string | null } | null {
    const row = this.db
      .prepare('SELECT is_open, pretrade_date FROM trading_calendar WHERE exchange = ? AND cal_date = ?')
      .get(exchange, calDate) as { is_open: number; pretrade_date: string | null } | undefined;
    if (!row) return null;
    return {
      isOpen: Number(row.is_open) === 1,
      pretradeDate: row.pretrade_date ?? null,
    };
  }

  getTradingCalendarCount(exchange = 'SSE'): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM trading_calendar WHERE exchange = ?')
      .get(exchange) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  saveDailyBasic(metrics: StockDailyBasicMetrics): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO stock_daily_basic
          (symbol, trade_date, close, turnover_rate_pct, volume_ratio, pe_ttm, pb, ps_ttm, dv_ttm_pct, total_mv_cny, circ_mv_cny, origin, source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(symbol) DO UPDATE SET
           trade_date = excluded.trade_date,
           close = excluded.close,
           turnover_rate_pct = excluded.turnover_rate_pct,
           volume_ratio = excluded.volume_ratio,
           pe_ttm = excluded.pe_ttm,
           pb = excluded.pb,
           ps_ttm = excluded.ps_ttm,
           dv_ttm_pct = excluded.dv_ttm_pct,
           total_mv_cny = excluded.total_mv_cny,
           circ_mv_cny = excluded.circ_mv_cny,
           origin = excluded.origin,
           source = excluded.source,
           updated_at = excluded.updated_at`,
      )
      .run(
        metrics.symbol,
        metrics.tradeDate,
        metrics.close,
        metrics.turnoverRatePct,
        metrics.volumeRatio,
        metrics.peTtm,
        metrics.pb,
        metrics.psTtm,
        metrics.dvTtmPct,
        metrics.totalMvCny,
        metrics.circMvCny,
        metrics.origin,
        metrics.source,
        now,
      );
  }

  getDailyBasic(symbol: string): StockDailyBasicMetrics | null {
    const parsed = parseAShareSymbol(symbol);
    const row = this.db
      .prepare('SELECT * FROM stock_daily_basic WHERE symbol = ?')
      .get(parsed.symbol) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      symbol: String(row.symbol),
      tradeDate: String(row.trade_date),
      close: typeof row.close === 'number' ? row.close : null,
      turnoverRatePct: typeof row.turnover_rate_pct === 'number' ? row.turnover_rate_pct : null,
      volumeRatio: typeof row.volume_ratio === 'number' ? row.volume_ratio : null,
      peTtm: typeof row.pe_ttm === 'number' ? row.pe_ttm : null,
      pb: typeof row.pb === 'number' ? row.pb : null,
      psTtm: typeof row.ps_ttm === 'number' ? row.ps_ttm : null,
      dvTtmPct: typeof row.dv_ttm_pct === 'number' ? row.dv_ttm_pct : null,
      totalMvCny: typeof row.total_mv_cny === 'number' ? row.total_mv_cny : null,
      circMvCny: typeof row.circ_mv_cny === 'number' ? row.circ_mv_cny : null,
      origin: String(row.origin) as StockDailyBasicMetrics['origin'],
      source: String(row.source),
    };
  }

  private mapInstrumentRow(r: Record<string, unknown>,market=this.getCurrentMarket(),expected=this.marketReader?this.expectedCloseDay():undefined): WatchlistInstrument {
    const live=market?.get(String(r.symbol));
    if(market||this.marketReader&&(!expected||String(r.latest_updated_at).slice(0,10)!==expected)){
      r.latest_price=live?.lastPrice??null;
      r.latest_prev_close=live?.prevClose??null;
      r.latest_updated_at=live?.eventTime??null;
    }
    const latestPrice = typeof r.latest_price === 'number' ? r.latest_price : null;
    const prevClose = typeof r.latest_prev_close === 'number' ? r.latest_prev_close : null;
    const changePct =
      latestPrice !== null && prevClose !== null && prevClose > 0
        ? Number((((latestPrice - prevClose) / prevClose) * 100).toFixed(2))
        : null;
    return {
      symbol: String(r.symbol),
      code: String(r.code),
      exchange: String(r.exchange) as WatchlistInstrument['exchange'],
      board: String(r.board) as WatchlistInstrument['board'],
      name: String(r.name),
      industry: String(r.industry),
      pinyin: typeof r.pinyin === 'string' && r.pinyin ? r.pinyin : undefined,
      listDate: typeof r.list_date === 'string' && r.list_date ? r.list_date : undefined,
      stStatus: String(r.st_status) as WatchlistInstrument['stStatus'],
      listingStatus: String(r.listing_status) as WatchlistInstrument['listingStatus'],
      inWatchlist: Number(r.in_watchlist) === 1,
      latestPrice,
      changePct,
      latestUpdatedAt: typeof r.latest_updated_at === 'string' ? r.latest_updated_at : null,
    };
  }

  // Mapping uses the dated directory, never demo seeds or intraday ticks.
  radarDirectory() {
    return this.db.prepare(`SELECT i.symbol, i.name, i.industry, i.list_date AS listed,
      c.trade_date AS day, c.close, c.pre_close AS previous, c.received_at AS received
      FROM ${this.relayOnly?'relay_directory':'instruments'} i LEFT JOIN board_closes c ON c.symbol=i.symbol
      WHERE i.list_date <> '' AND i.industry <> '市场基准指数' AND i.listing_status='LISTED'
      ORDER BY i.symbol`).all() as unknown as Array<{
        symbol:string; name:string; industry:string; listed:string; day:string|null;
        close:number|null; previous:number|null; received:string|null;
      }>;
  }

  closingHeader(symbol:string,now=new Date()):MarketSnapshot|undefined{
    const day=this.expectedCloseDay(now);
    if(!day)return;
    const r=this.db.prepare(`SELECT b.close,b.pre_close,b.received_at,i.name FROM board_closes b
      JOIN current_listings l ON l.symbol=b.symbol JOIN instruments i ON i.symbol=b.symbol
      WHERE b.symbol=? AND b.trade_date=?`).get(symbol,day);
    if(!r)return;
    const lastPrice=Number(r.close),prevClose=Number(r.pre_close);
    const eventTime=day+'T15:00:00+08:00',receivedTime=String(r.received_at);
    if(!(lastPrice>0&&prevClose>0&&Date.parse(eventTime)<=Date.parse(receivedTime)&&Date.parse(receivedTime)<=+now))return;
    return {symbol,name:String(r.name),eventTime,receivedTime,source:'Tushare daily · 收盘',origin:'DELAYED',
      lastPrice,prevClose,changePct:(lastPrice/prevClose-1)*100,latencyMs:0,
      openPrice:null,lowPrice:null,highPrice:null,volumeLots:null,turnoverCny:null};
  }

  pendingAdjusted(day:string){
    return this.db.prepare(`SELECT i.symbol, b.close, min(d.trade_date) AS first, max(d.received_at) AS lastRead
      FROM current_listings l JOIN instruments i ON i.symbol=l.symbol
      JOIN board_closes b ON b.symbol=i.symbol AND b.trade_date=?
      LEFT JOIN daily_bars d ON d.symbol=i.symbol AND d.timeframe='day' AND d.adjustment='QFQ'
        AND d.source LIKE 'Tushare %' AND d.origin='REAL_AUTHORIZED'
      GROUP BY i.symbol
      HAVING (i.in_watchlist OR count(d.trade_date)>0)
        AND (max(d.trade_date) IS NULL OR max(d.trade_date)<?)
      ORDER BY i.in_watchlist DESC,lastRead DESC,i.symbol`).all(day,day) as unknown as
      Array<{symbol:string;close:number;first:string|null}>;
  }

  // One cross-section for both the panorama and the portfolio breadth widget.
  marketBreadthRows(){
    const market=this.getCurrentMarket();
    const expected=this.expectedCloseDay();
    const sql=this.db.prepare(`SELECT i.symbol,i.industry,i.board,i.st_status,c.close,c.pre_close,c.trade_date
      FROM ${this.relayOnly?'relay_directory':'instruments'} i LEFT JOIN board_closes c ON i.symbol=c.symbol
      WHERE i.listing_status='LISTED' AND i.list_date<>'' AND i.industry<>'市场基准指数' AND i.list_date<=?`);
    return sql.all(getShanghaiParts(new Date()).dateStr).map(r=>{
      const symbol=String(r.symbol),q=market?.get(symbol);
      const closed=!market&&expected&&r.trade_date===expected;
      const latestPrice=q?.lastPrice??(closed?Number(r.close):null);
      const prevClose=q?.prevClose??(closed?Number(r.pre_close):null);
      const changePct=q?.changePct??(prevClose&&latestPrice?Number(((latestPrice/prevClose-1)*100).toFixed(4)):null);
      return {symbol,industry:String(r.industry),board:r.board as WatchlistInstrument['board'],
        stStatus:r.st_status as WatchlistInstrument['stStatus'],latestPrice,prevClose,changePct};
    });
  }

  getInstrument(symbol: string): WatchlistInstrument | null {
    const parsed = parseAShareSymbol(symbol);
    const row = this.db
      .prepare(
        `SELECT i.symbol, i.code, i.exchange, i.board, i.name, i.industry, i.pinyin, i.list_date, i.st_status, i.listing_status, i.in_watchlist,
          CASE WHEN substr(t.event_time,1,10) >= c.trade_date OR c.trade_date IS NULL THEN t.last_price ELSE c.close END AS latest_price,
          CASE WHEN substr(t.event_time,1,10) >= c.trade_date OR c.trade_date IS NULL THEN t.prev_close ELSE c.pre_close END AS latest_prev_close,
          CASE WHEN substr(t.event_time,1,10) >= c.trade_date OR c.trade_date IS NULL THEN t.event_time ELSE c.trade_date END AS latest_updated_at
         FROM ${this.relayOnly?'relay_directory':'instruments'} i LEFT JOIN board_closes c ON c.symbol=i.symbol
         LEFT JOIN snapshot_ticks t ON t.id=(SELECT s.id FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} s WHERE s.symbol=i.symbol ORDER BY s.id DESC LIMIT 1)
         WHERE i.symbol = ?`,
      )
      .get(parsed.symbol) as Record<string, unknown> | undefined;
    return row ? this.mapInstrumentRow(row) : null;
  }

  setWatchlist(symbol: string, inWatchlist: boolean) {
    this.upsertInstrument(symbol, undefined, inWatchlist);
  }

  listInstruments(
    search?: string,
    limit = 120,
    options?: { board?: string; watchlistOnly?: boolean },
  ): WatchlistInstrument[] {
    const q = (search || '').trim().toLowerCase();
    const cappedLimit = Math.max(1, Math.min(300, limit));
    const board = (options?.board || '').trim().toUpperCase();
    const watchlistOnly = Boolean(options?.watchlistOnly);

    const conditions: string[] = this.relayOnly ? ["i.list_date <> ''"] : [];
    const params: Array<string | number> = [];

    if (watchlistOnly) {
      conditions.push('i.in_watchlist = 1');
    }
    if (board && board !== 'ALL') {
      conditions.push('i.board = ?');
      params.push(board);
    }
    if (q) {
      conditions.push(
        '(LOWER(i.symbol) LIKE ? OR LOWER(i.code) LIKE ? OR LOWER(i.name) LIKE ? OR LOWER(i.pinyin) LIKE ? OR LOWER(i.industry) LIKE ?)',
      );
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderClause = q
      ? `ORDER BY
           CASE WHEN LOWER(i.code) = ? OR LOWER(i.symbol) = ? THEN 0
                WHEN LOWER(i.code) LIKE ? OR LOWER(i.name) LIKE ? THEN 1
                ELSE 2 END ASC,
           i.in_watchlist DESC,
           i.symbol ASC`
      : `ORDER BY i.in_watchlist DESC,
           CASE WHEN EXISTS (SELECT 1 FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} s WHERE s.symbol = i.symbol) THEN 0 ELSE 1 END ASC,
           i.symbol ASC`;

    if (q) {
      params.push(q, q, `${q}%`, `${q}%`);
    }
    params.push(cappedLimit);

    const rows = this.db
      .prepare(
        `SELECT i.symbol, i.code, i.exchange, i.board, i.name, i.industry, i.pinyin, i.list_date, i.st_status, i.listing_status, i.in_watchlist,
          CASE WHEN substr(t.event_time,1,10) >= c.trade_date OR c.trade_date IS NULL THEN t.last_price ELSE c.close END AS latest_price,
          CASE WHEN substr(t.event_time,1,10) >= c.trade_date OR c.trade_date IS NULL THEN t.prev_close ELSE c.pre_close END AS latest_prev_close,
          CASE WHEN substr(t.event_time,1,10) >= c.trade_date OR c.trade_date IS NULL THEN t.event_time ELSE c.trade_date END AS latest_updated_at
         FROM ${this.relayOnly?'relay_directory':'instruments'} i LEFT JOIN board_closes c ON c.symbol=i.symbol
         LEFT JOIN snapshot_ticks t ON t.id=(SELECT s.id FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} s WHERE s.symbol=i.symbol ORDER BY s.id DESC LIMIT 1)
         ${whereClause}
         ${orderClause}
         LIMIT ?`,
      )
      .all(...params) as Array<Record<string, unknown>>;

    const market=this.getCurrentMarket(),expected=this.marketReader?this.expectedCloseDay():undefined;
    return rows.map(r=>this.mapInstrumentRow(r,market,expected));
  }

  saveDailyBars(symbol: string, timeframe: Timeframe, bars: readonly DailyBar[]): number {
    if (bars.length === 0) return 0;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO daily_bars
        (symbol, timeframe, adjustment, trade_date, open, close, high, low, volume_lots, source, origin, content_hash, received_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol, timeframe, adjustment, trade_date) DO UPDATE SET
        open = excluded.open,
        close = excluded.close,
        high = excluded.high,
        low = excluded.low,
        volume_lots = excluded.volume_lots,
        source = excluded.source,
        origin = excluded.origin,
        content_hash = excluded.content_hash,
        received_at = excluded.received_at
        WHERE daily_bars.content_hash != excluded.content_hash OR daily_bars.source != excluded.source
    `);
    for (const bar of bars) {
      const hash = crypto
        .createHash('sha256')
        .update(`${symbol}|${timeframe}|${bar.adjustment}|${bar.date}|${bar.open}|${bar.close}|${bar.high}|${bar.low}|${bar.volumeLots}`)
        .digest('hex')
        .slice(0, 16);
      stmt.run(
        symbol,
        timeframe,
        bar.adjustment,
        bar.date,
        bar.open,
        bar.close,
        bar.high,
        bar.low,
        bar.volumeLots,
        bar.source,
        bar.origin,
        hash,
        now,
      );
    }
    return bars.length;
  }

  getDailyBars(symbol: string, timeframe: Timeframe, adjustment: AdjustmentType): DailyBar[] {
    const rows = this.db
      .prepare(
        `SELECT trade_date, open, close, high, low, volume_lots, adjustment, origin, source
         FROM ${this.relayOnly ? 'relay_bars' : 'daily_bars'}
         WHERE symbol = ? AND timeframe = ? AND adjustment = ?
         ORDER BY trade_date ASC`,
      )
      .all(symbol, timeframe, adjustment) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      date: String(r.trade_date),
      open: Number(r.open),
      close: Number(r.close),
      high: Number(r.high),
      low: Number(r.low),
      volumeLots: Number(r.volume_lots),
      adjustment: String(r.adjustment) as AdjustmentType,
      origin: String(r.origin) as DailyBar['origin'],
      source: String(r.source),
    }));
  }

  saveSnapshotTick(snap: MarketSnapshot) {
    this.upsertInstrument(snap.symbol, snap.name);
    this.db
      .prepare(
        `INSERT INTO snapshot_ticks
          (symbol, source, origin, last_price, prev_close, open_price, high_price, low_price, volume_lots, turnover_cny, event_time, received_at, latency_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        snap.symbol,
        snap.source,
        snap.origin,
        snap.lastPrice,
        snap.prevClose,
        snap.openPrice,
        snap.highPrice,
        snap.lowPrice,
        snap.volumeLots,
        snap.turnoverCny,
        snap.eventTime,
        snap.receivedTime,
        snap.latencyMs,
      );
  }

  getReplayTicks(symbol: string, limit = 50): ReplayTick[] {
    const rows = this.db
      .prepare(
        `SELECT id, symbol, source, origin, last_price, prev_close, open_price, high_price, low_price,
                volume_lots, turnover_cny, event_time, received_at, latency_ms
         FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'}
         WHERE symbol = ?
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(symbol, limit) as Array<Record<string, unknown>>;

    return rows
      .map((r) => ({
        id: Number(r.id),
        symbol: String(r.symbol),
        source: String(r.source),
        origin: String(r.origin) as ReplayTick['origin'],
        lastPrice: typeof r.last_price === 'number' ? r.last_price : null,
        prevClose: typeof r.prev_close === 'number' ? r.prev_close : null,
        openPrice: typeof r.open_price === 'number' ? r.open_price : null,
        highPrice: typeof r.high_price === 'number' ? r.high_price : null,
        lowPrice: typeof r.low_price === 'number' ? r.low_price : null,
        volumeLots: typeof r.volume_lots === 'number' ? r.volume_lots : null,
        turnoverCny: typeof r.turnover_cny === 'number' ? r.turnover_cny : null,
        eventTime: String(r.event_time),
        receivedAt: String(r.received_at),
        latencyMs: Number(r.latency_ms),
      }))
      .reverse();
  }

  // Current valuation and historical "as of" differ when a close arrives a day late.
  private closingMarks(day:string,now:number,strictCutoff:boolean,maxAgeSeconds?:number){
    const marks:Record<string,PriceMark>={};
    const eventTime=day+'T15:00:00+08:00',event=Date.parse(eventTime);
    const cutoff=strictCutoff?Math.min(now,Date.parse(day+'T23:59:59.999+08:00')):now;
    if(!(event<=cutoff))return marks;
    const rows=this.db.prepare('SELECT b.symbol,i.name,b.close,b.received_at FROM board_closes b JOIN instruments i ON b.symbol=i.symbol WHERE b.trade_date=?');
    for(const r of rows.iterate(day)){
      const receivedAt=String(r.received_at),received=Date.parse(receivedAt);
      const mark={price:Number(r.close),name:String(r.name),source:'Tushare daily · 收盘',origin:'DELAYED',eventTime,receivedAt};
      if(received>=event&&received<=cutoff&&mark.price>0&&Number.isFinite(mark.price)&&
        (maxAgeSeconds===undefined||usableMark(mark,day,now,maxAgeSeconds)))marks[String(r.symbol)]=mark;
    }
    return marks;
  }

  getPriceMarksAt(day: string, now = Date.now(), maxAgeSeconds?: number): Record<string, PriceMark> {
    const market=this.getCurrentMarket();
    if(market&&day===getShanghaiParts(new Date()).dateStr){
      const marks: Record<string, PriceMark> = {};
      for(const [symbol,q] of market){
        if(q.lastPrice===null)continue;
        const mark={price:q.lastPrice,name:q.name,origin:q.origin,source:q.source,eventTime:q.eventTime,receivedAt:q.receivedTime};
        // MarketFeed enforces exchange-session age. Order checks also need a wall-clock TTL.
        if(maxAgeSeconds===undefined?Date.parse(mark.receivedAt)<=now&&Date.parse(mark.eventTime)<=now:
          usableMark(mark,day,now,maxAgeSeconds))marks[symbol]=mark;
      }
      return marks;
    }
    const marks: Record<string, PriceMark> = this.marketReader?this.closingMarks(day,now,true,maxAgeSeconds):{};
    const rows = this.db.prepare(`
      SELECT s.symbol, i.name, s.last_price, s.source, s.origin, s.event_time, s.received_at
      FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} s
      JOIN instruments i ON i.symbol = s.symbol
      WHERE substr(s.event_time,1,10) BETWEEN date(?, '-1 day') AND ?
      ORDER BY s.id DESC`).iterate(day, day);
    for (const row of rows) {
      const symbol = String(row.symbol);
      const mark = {
        price: Number(row.last_price), name: String(row.name), origin: String(row.origin),
        source: String(row.source), eventTime: String(row.event_time), receivedAt: String(row.received_at),
      };
      if (!usableMark(mark, day, now, maxAgeSeconds)) continue;
      if (!marks[symbol] || marketTimestamp(mark.eventTime) > marketTimestamp(marks[symbol].eventTime)) {
        marks[symbol] = mark;
      }
    }
    return marks;
  }

  getLatestPricesMap(): Record<string, { price: number; name?: string; source?: string; eventTime?: string; receivedAt?:string }> {
    if(this.marketReader){
      const market=this.getCurrentMarket();
      if(market)return this.getPriceMarksAt(getShanghaiParts(new Date()).dateStr);
      const day=this.expectedCloseDay();
      if(!day)return {};
      return {...this.getPriceMarksAt(day),...this.closingMarks(day,Date.now(),false)};
    }
    const rows = this.db
      .prepare(
        `SELECT i.symbol, i.name, s.last_price, s.source
         FROM instruments i
         JOIN snapshot_ticks s ON s.id = (
           SELECT id FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} WHERE symbol = i.symbol AND last_price IS NOT NULL ORDER BY id DESC LIMIT 1
         )`,
      )
      .all() as Array<Record<string, unknown>>;
    const map: Record<string, { price: number; name?: string; source?: string }> = {};
    for (const r of rows) {
      if (typeof r.last_price === 'number') {
        map[String(r.symbol)] = {
          price: r.last_price,
          name: String(r.name),
          source: String(r.source),
        };
      }
    }
    return map;
  }

  saveAnnouncements(symbol: string, items: readonly AnnouncementItem[]) {
    if (items.length === 0) return;
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO announcements
        (announcement_id, sec_code, symbol, sec_name, title, disclosed_time, received_at, adjunct_url, source, origin, content_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of items) {
      const hash = crypto
        .createHash('sha256')
        .update(`${a.announcementId}|${a.title}|${a.disclosedTime}|${a.adjunctUrl}`)
        .digest('hex')
        .slice(0, 16);
      stmt.run(
        a.announcementId,
        a.secCode,
        symbol,
        a.secName,
        a.title,
        a.disclosedTime,
        a.receivedTime,
        a.adjunctUrl,
        a.source,
        a.origin,
        hash,
      );
    }
  }

  getAnnouncements(symbol: string, limit = 15): AnnouncementItem[] {
    const rows = this.db
      .prepare(
        `SELECT announcement_id, sec_code, sec_name, title, disclosed_time, received_at, adjunct_url, source, origin
         FROM announcements
         WHERE symbol = ?
         ORDER BY disclosed_time DESC
         LIMIT ?`,
      )
      .all(symbol, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      announcementId: String(r.announcement_id),
      secCode: String(r.sec_code),
      secName: String(r.sec_name),
      title: String(r.title),
      disclosedTime: String(r.disclosed_time),
      receivedTime: String(r.received_at),
      adjunctUrl: String(r.adjunct_url),
      source: 'CNINFO',
      origin: String(r.origin) as AnnouncementItem['origin'],
    }));
  }

  recordQualityEvent(
    sourceId: string,
    symbol: string,
    status: 'OK' | 'FAILOVER' | 'ERROR',
    httpStatus: number | null,
    latencyMs: number,
    message: string,
  ) {
    this.db
      .prepare(
        `INSERT INTO data_quality_events (source_id, symbol, status, http_status, latency_ms, message, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(sourceId, symbol, status, httpStatus, latencyMs, message, new Date().toISOString());
  }

  getQualityEvents(symbol?: string, limit = 25): DataQualityEvent[] {
    const rows = (
      symbol
        ? this.db
            .prepare(
              `SELECT id, source_id, symbol, status, http_status, latency_ms, message, recorded_at
               FROM data_quality_events WHERE symbol = ? ORDER BY id DESC LIMIT ?`,
            )
            .all(symbol, limit)
        : this.db
            .prepare(
              `SELECT id, source_id, symbol, status, http_status, latency_ms, message, recorded_at
               FROM data_quality_events ORDER BY id DESC LIMIT ?`,
            )
            .all(limit)
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      sourceId: String(r.source_id),
      symbol: String(r.symbol),
      status: String(r.status) as DataQualityEvent['status'],
      httpStatus: typeof r.http_status === 'number' ? r.http_status : null,
      latencyMs: Number(r.latency_ms),
      message: String(r.message),
      recordedAt: String(r.recorded_at),
    }));
  }

  getLatencyStats(symbol?: string): LatencyStats {
    const rows = (
      symbol
        ? this.db
            .prepare(
              `SELECT latency_ms FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} WHERE symbol = ? ORDER BY id DESC LIMIT 200`,
            )
            .all(symbol)
        : this.db
            .prepare(`SELECT latency_ms FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} ORDER BY id DESC LIMIT 200`)
            .all()
    ) as Array<{ latency_ms: number }>;

    const nums = rows.map((r) => Number(r.latency_ms)).filter(Number.isFinite).sort((a, b) => a - b);
    return {
      sampleCount: nums.length,
      p50Ms: computePercentile(nums, 50),
      p95Ms: computePercentile(nums, 95),
      p99Ms: computePercentile(nums, 99),
    };
  }

  listPortfolios(): PortfolioRecord[] {
    const rows = this.db
      .prepare('SELECT id, name, account_type, created_at FROM portfolios ORDER BY created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      accountType: String(r.account_type) as PortfolioAccountType,
      createdAt: String(r.created_at),
    }));
  }

  createPortfolio(id: string, name: string, accountType: PortfolioAccountType): PortfolioRecord {
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO portfolios (id, name, account_type, created_at) VALUES (?, ?, ?, ?)')
      .run(id, name, accountType, createdAt);
    return { id, name, accountType, createdAt };
  }

  getLedgerEntries(portfolioId: string): LedgerEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, portfolio_id, entry_type, symbol, trade_date, quantity, price_cny, fee_cny, tax_cny, cash_delta_cny, note, created_at
         FROM ledger_entries
         WHERE portfolio_id = ? AND NOT EXISTS
           (SELECT 1 FROM ledger_reversals r WHERE r.entry_id = ledger_entries.id)
         ORDER BY trade_date ASC, id ASC`,
      )
      .all(portfolioId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      portfolioId: String(r.portfolio_id),
      entryType: String(r.entry_type) as LedgerEntryType,
      symbol: typeof r.symbol === 'string' ? r.symbol : null,
      tradeDate: String(r.trade_date),
      quantity: Number(r.quantity),
      priceCny: Number(r.price_cny),
      feeCny: Number(r.fee_cny),
      taxCny: Number(r.tax_cny),
      cashDeltaCny: Number(r.cash_delta_cny),
      note: String(r.note),
      createdAt: String(r.created_at),
    }));
  }

  appendLedgerEntry(input: Omit<LedgerEntry, 'id' | 'createdAt'>): LedgerEntry {
    const createdAt = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO ledger_entries
          (portfolio_id, entry_type, symbol, trade_date, quantity, price_cny, fee_cny, tax_cny, cash_delta_cny, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.portfolioId,
        input.entryType,
        input.symbol,
        input.tradeDate,
        input.quantity,
        input.priceCny,
        input.feeCny,
        input.taxCny,
        input.cashDeltaCny,
        input.note,
        createdAt,
      );
    return {
      ...input,
      id: Number(res.lastInsertRowid),
      createdAt,
    };
  }

  listLedgerReversals(portfolioId: string) {
    return this.db.prepare(`
      SELECT e.id, e.entry_type AS entryType, e.symbol, e.trade_date AS tradeDate,
        e.quantity, e.price_cny AS priceCny, e.cash_delta_cny AS cashDeltaCny, e.note,
        e.created_at AS createdAt, r.reversed_at AS reversedAt, r.actor, r.reason
      FROM ledger_reversals r JOIN ledger_entries e ON e.id = r.entry_id
      WHERE e.portfolio_id = ? AND r.portfolio_id = ? ORDER BY r.reversed_at DESC
    `).all(portfolioId, portfolioId);
  }

  reverseLedgerEntry(portfolioId: string, entryId: number, reason: string): void {
    if (!reason.trim() || reason.length > 300) throw new Error('冲销原因须为 1 至 300 字');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const entries = this.getLedgerEntries(portfolioId);
      if (!entries.some((e) => e.id === entryId)) throw new Error('未找到有效流水，可能已冲销');
      computePortfolioState(entries.filter((e) => e.id !== entryId), {}, '9999-12-31');
      this.db.prepare(`INSERT INTO ledger_reversals(entry_id, portfolio_id, reason, actor, reversed_at)
        VALUES (?, ?, ?, 'local-user', ?)`).run(entryId, portfolioId, reason.trim(), new Date().toISOString());
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ==========================================================================
  // M2 Storage Methods: PDF Documents, Provenance Chunks, Events & AI Harness
  // ==========================================================================

  getAnnouncementById(announcementId: string): (AnnouncementItem & { symbol: string }) | null {
    const row = this.db
      .prepare(
        `SELECT announcement_id, sec_code, symbol, sec_name, title, disclosed_time, received_at, adjunct_url, source, origin
         FROM announcements
         WHERE announcement_id = ?`,
      )
      .get(announcementId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      announcementId: String(row.announcement_id),
      secCode: String(row.sec_code),
      symbol: String(row.symbol),
      secName: String(row.sec_name),
      title: String(row.title),
      disclosedTime: String(row.disclosed_time),
      receivedTime: String(row.received_at),
      adjunctUrl: String(row.adjunct_url),
      source: 'CNINFO',
      origin: String(row.origin) as AnnouncementItem['origin'],
    };
  }

  listRecentAnnouncements(
    symbol?: string,
    limit = 30,
  ): Array<
    AnnouncementItem & {
      symbol: string;
      ingestedStatus: PdfIngestStatus | 'NOT_INGESTED';
      pageCount: number | null;
      chunkCount: number | null;
    }
  > {
    const sql = symbol
      ? `SELECT a.announcement_id, a.sec_code, a.symbol, a.sec_name, a.title, a.disclosed_time, a.received_at, a.adjunct_url, a.origin,
                d.status AS doc_status, d.page_count, d.chunk_count
         FROM announcements a
         LEFT JOIN announcement_documents d ON d.announcement_id = a.announcement_id
         WHERE a.symbol = ?
         ORDER BY a.disclosed_time DESC
         LIMIT ?`
      : `SELECT a.announcement_id, a.sec_code, a.symbol, a.sec_name, a.title, a.disclosed_time, a.received_at, a.adjunct_url, a.origin,
                d.status AS doc_status, d.page_count, d.chunk_count
         FROM announcements a
         LEFT JOIN announcement_documents d ON d.announcement_id = a.announcement_id
         ORDER BY a.disclosed_time DESC
         LIMIT ?`;
    const rows = (
      symbol ? this.db.prepare(sql).all(symbol, limit) : this.db.prepare(sql).all(limit)
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      announcementId: String(r.announcement_id),
      secCode: String(r.sec_code),
      symbol: String(r.symbol),
      secName: String(r.sec_name),
      title: String(r.title),
      disclosedTime: String(r.disclosed_time),
      receivedTime: String(r.received_at),
      adjunctUrl: String(r.adjunct_url),
      source: 'CNINFO',
      origin: String(r.origin) as AnnouncementItem['origin'],
      ingestedStatus:
        typeof r.doc_status === 'string'
          ? (r.doc_status as PdfIngestStatus)
          : 'NOT_INGESTED',
      pageCount: typeof r.page_count === 'number' ? r.page_count : null,
      chunkCount: typeof r.chunk_count === 'number' ? r.chunk_count : null,
    }));
  }

  saveAnnouncementDocument(doc: AnnouncementDocument, chunks: readonly DocumentChunk[]) {
    this.db
      .prepare(
        `INSERT INTO announcement_documents
          (announcement_id, symbol, title, disclosed_time, adjunct_url, sha256, byte_length, page_count, chunk_count, status, error_message, ingested_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(announcement_id) DO UPDATE SET
           sha256 = excluded.sha256,
           byte_length = excluded.byte_length,
           page_count = excluded.page_count,
           chunk_count = excluded.chunk_count,
           status = excluded.status,
           error_message = excluded.error_message,
           ingested_at = excluded.ingested_at`,
      )
      .run(
        doc.announcementId,
        doc.symbol,
        doc.title,
        doc.disclosedTime,
        doc.adjunctUrl,
        doc.sha256,
        doc.byteLength,
        doc.pageCount,
        doc.chunkCount,
        doc.status,
        doc.errorMessage,
        doc.ingestedAt,
      );

    if (chunks.length > 0) {
      this.db
        .prepare('DELETE FROM announcement_chunks WHERE announcement_id = ?')
        .run(doc.announcementId);
      const stmt = this.db.prepare(`
        INSERT INTO announcement_chunks
          (chunk_id, announcement_id, symbol, disclosed_time, page_number, paragraph_index, char_start, char_end, text)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of chunks) {
        stmt.run(
          c.chunkId,
          c.announcementId,
          c.symbol,
          c.disclosedTime,
          c.pageNumber,
          c.paragraphIndex,
          c.charStart,
          c.charEnd,
          c.text,
        );
      }
    }
  }

  getAnnouncementDocumentBundle(announcementId: string): {
    document: AnnouncementDocument | null;
    chunks: DocumentChunk[];
  } {
    const docRow = this.db
      .prepare(
        `SELECT announcement_id, symbol, title, disclosed_time, adjunct_url, sha256, byte_length, page_count, chunk_count, status, error_message, ingested_at
         FROM announcement_documents
         WHERE announcement_id = ?`,
      )
      .get(announcementId) as Record<string, unknown> | undefined;

    if (!docRow) {
      return { document: null, chunks: [] };
    }

    const chunkRows = this.db
      .prepare(
        `SELECT chunk_id, announcement_id, symbol, disclosed_time, page_number, paragraph_index, char_start, char_end, text
         FROM announcement_chunks
         WHERE announcement_id = ?
         ORDER BY page_number ASC, paragraph_index ASC, char_start ASC`,
      )
      .all(announcementId) as Array<Record<string, unknown>>;

    return {
      document: {
        announcementId: String(docRow.announcement_id),
        symbol: String(docRow.symbol),
        title: String(docRow.title),
        disclosedTime: String(docRow.disclosed_time),
        adjunctUrl: String(docRow.adjunct_url),
        sha256: String(docRow.sha256),
        byteLength: Number(docRow.byte_length),
        pageCount: Number(docRow.page_count),
        chunkCount: Number(docRow.chunk_count),
        status: String(docRow.status) as PdfIngestStatus,
        errorMessage: typeof docRow.error_message === 'string' ? docRow.error_message : null,
        ingestedAt: String(docRow.ingested_at),
      },
      chunks: chunkRows.map((c) => ({
        chunkId: String(c.chunk_id),
        announcementId: String(c.announcement_id),
        symbol: String(c.symbol),
        disclosedTime: String(c.disclosed_time),
        pageNumber: Number(c.page_number),
        paragraphIndex: Number(c.paragraph_index),
        charStart: Number(c.char_start),
        charEnd: Number(c.char_end),
        text: String(c.text),
      })),
    };
  }

  searchAnnouncementChunks(params: {
    symbol?: string;
    announcementId?: string;
    keyword?: string;
    asOf?:number;
    limit?: number;
  }): DocumentChunk[] {
    const conditions: string[] = [];
    const args: Array<string | number> = [];

    if (params.announcementId) {
      conditions.push('announcement_id = ?');
      args.push(params.announcementId);
    }
    if (params.symbol) {
      conditions.push('symbol = ?');
      args.push(params.symbol);
    }
    if (params.asOf!==undefined) {
      conditions.push(`EXISTS (SELECT 1 FROM announcement_documents d WHERE d.announcement_id=announcement_chunks.announcement_id
        AND d.symbol=announcement_chunks.symbol AND d.status='INGESTED' AND d.disclosed_time=announcement_chunks.disclosed_time
        AND julianday(d.disclosed_time)<=julianday(d.ingested_at) AND julianday(d.ingested_at)<=julianday(?))`);
      args.push(new Date(params.asOf).toISOString());
    }
    if (params.keyword?.trim()) {
      conditions.push('text LIKE ?');
      args.push(`%${params.keyword.trim()}%`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.min(40, Math.max(1, params.limit ?? 12));
    args.push(limit);

    const rows = this.db
      .prepare(
        `SELECT chunk_id, announcement_id, symbol, disclosed_time, page_number, paragraph_index, char_start, char_end, text
         FROM announcement_chunks
         ${where}
         ORDER BY disclosed_time DESC, page_number ASC, paragraph_index ASC
         LIMIT ?`,
      )
      .all(...args) as Array<Record<string, unknown>>;

    return rows.map((c) => ({
      chunkId: String(c.chunk_id),
      announcementId: String(c.announcement_id),
      symbol: String(c.symbol),
      disclosedTime: String(c.disclosed_time),
      pageNumber: Number(c.page_number),
      paragraphIndex: Number(c.paragraph_index),
      charStart: Number(c.char_start),
      charEnd: Number(c.char_end),
      text: String(c.text),
    }));
  }

  saveIntelligenceEvent(evt: IntelligenceEvent) {
    this.db
      .prepare(
        `INSERT INTO intelligence_events
          (event_id, announcement_id, symbol, sec_name, title, event_type, sentiment, impact_score, disclosed_time, available_time, confidence_status, event_features_json, summary, key_metrics_json, citations_json, extraction_engine, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(event_id) DO UPDATE SET
           event_type = excluded.event_type,
           sentiment = excluded.sentiment,
           impact_score = excluded.impact_score,
           available_time = excluded.available_time,
           confidence_status = excluded.confidence_status,
           event_features_json = excluded.event_features_json,
           summary = excluded.summary,
           key_metrics_json = excluded.key_metrics_json,
           citations_json = excluded.citations_json,
           extraction_engine = excluded.extraction_engine`,
      )
      .run(
        evt.eventId,
        evt.announcementId,
        evt.symbol,
        evt.secName,
        evt.title,
        evt.eventType,
        evt.sentiment,
        evt.impactScore,
        evt.disclosedTime,
        evt.availableTime ?? evt.createdAt,
        evt.confidenceStatus ?? 'INFERRED',
        evt.eventFeatures ? JSON.stringify(evt.eventFeatures) : null,
        evt.summary,
        JSON.stringify(evt.keyMetrics),
        JSON.stringify(evt.citations),
        evt.extractionEngine,
        evt.createdAt,
      );
  }

  listIntelligenceEvents(params: {
    symbol?: string;
    eventType?: string;
    announcementId?:string;
    asOf?:number;
    limit?: number;
  } = {}): IntelligenceEvent[] {
    // An updated classifier can produce another event ID for the same PDF.
    // Keep the previous record for audit, but only count the latest extraction.
    const conditions: string[] = [`rowid IN (
      SELECT rowid FROM (
        SELECT rowid, ROW_NUMBER() OVER (PARTITION BY symbol,announcement_id ORDER BY julianday(available_time) DESC,rowid DESC) AS rn
        FROM intelligence_events ${params.asOf===undefined?'':`WHERE julianday(available_time)<=julianday(?)
          AND julianday(disclosed_time)<=julianday(available_time) AND julianday(created_at)<=julianday(?)`}
      ) WHERE rn=1
    )`];
    const args: Array<string | number> = [];

    if (params.symbol) {
      conditions.push('symbol = ?');
      args.push(params.symbol);
    }
    if(params.asOf!==undefined){const iso=new Date(params.asOf).toISOString();args.unshift(iso,iso)}
    if(params.announcementId){conditions.push('announcement_id = ?');args.push(params.announcementId)}
    if (params.eventType && params.eventType !== 'ALL') {
      conditions.push('event_type = ?');
      args.push(params.eventType);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.min(100, Math.max(1, params.limit ?? 30));
    args.push(limit);

    const rows = this.db
      .prepare(
        `SELECT event_id, announcement_id, symbol, sec_name, title, event_type, sentiment, impact_score, disclosed_time, available_time, confidence_status, event_features_json, summary, key_metrics_json, citations_json, extraction_engine, created_at
         FROM intelligence_events
         ${where}
         ORDER BY disclosed_time DESC, created_at DESC
         LIMIT ?`,
      )
      .all(...args) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const keyMetrics = JSON.parse(String(r.key_metrics_json)) as string[];
      const citations = JSON.parse(String(r.citations_json)) as EventCitation[];
      const impactScore = Number(r.impact_score);
      const parsedFeatures =
        typeof r.event_features_json === 'string' && r.event_features_json
          ? (JSON.parse(r.event_features_json) as IntelligenceEventFeatures)
          : {
              materiality: (impactScore >= 4 ? 'HIGH' : impactScore === 3 ? 'MEDIUM' : 'LOW') as
                | 'HIGH'
                | 'MEDIUM'
                | 'LOW',
              noveltyNote:
                keyMetrics.length > 0
                  ? `原文提取到 ${keyMetrics.length} 项量化数值`
                  : '仅完成文本事件分类，原文未提取到标准化量化金额',
              consensusGapStatus: 'UNAVAILABLE' as const,
              uncertaintyNote: '未接入真实事前一致预期数据（UNAVAILABLE），禁止计算或伪造超预期幅度',
            };

      const confidenceStatus: EventConfidenceStatus =
        typeof r.confidence_status === 'string' && r.confidence_status
          ? (r.confidence_status as EventConfidenceStatus)
          : citations.some((c) => c.verified) && keyMetrics.length > 0
            ? 'CONFIRMED'
            : citations.length > 0
              ? 'INFERRED'
              : 'UNKNOWN';

      return {
        eventId: String(r.event_id),
        announcementId: String(r.announcement_id),
        symbol: String(r.symbol),
        secName: String(r.sec_name),
        title: String(r.title),
        eventType: String(r.event_type) as StructuredEventType,
        sentiment: String(r.sentiment) as EventSentiment,
        impactScore,
        disclosedTime: String(r.disclosed_time),
        availableTime:
          typeof r.available_time === 'string' && r.available_time
            ? r.available_time
            : String(r.created_at),
        confidenceStatus,
        eventFeatures: parsedFeatures,
        summary: String(r.summary),
        keyMetrics,
        citations,
        extractionEngine: String(r.extraction_engine) as IntelligenceEvent['extractionEngine'],
        createdAt: String(r.created_at),
      };
    });
  }

  getSkillStatusOverrides(): Record<string, 'ACTIVE' | 'PAUSED'> {
    const rows = this.db
      .prepare('SELECT skill_id, status FROM harness_skill_states')
      .all() as Array<{ skill_id: string; status: string }>;
    const map: Record<string, 'ACTIVE' | 'PAUSED'> = {};
    for (const r of rows) {
      if (r.status === 'ACTIVE' || r.status === 'PAUSED') {
        map[r.skill_id] = r.status;
      }
    }
    return map;
  }

  setSkillStatusOverride(skillId: HarnessSkillId, status: 'ACTIVE' | 'PAUSED') {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO harness_skill_states (skill_id, status, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(skill_id) DO UPDATE SET
           status = excluded.status,
           updated_at = excluded.updated_at`,
      )
      .run(skillId, status, now);
  }

  saveResearchRun(run: ResearchRun) {
    this.db
      .prepare(
        `INSERT INTO research_runs
          (portfolio_id, evidence_json, evidence_use_json, run_id, skill_id, skill_version, symbol, announcement_id, status, model_used, requested_model, max_tool_turns, token_usage_json, current_step_index, total_steps, steps_json, citations_json, output_summary, epistemic_json, counter_thesis_json, review_status, review_note, reviewed_at, linked_thesis_id, injection_signals_json, error_message, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET
           evidence_use_json = excluded.evidence_use_json,
           evidence_json = COALESCE(research_runs.evidence_json, excluded.evidence_json),
           skill_version = excluded.skill_version,
           status = excluded.status,
           model_used = excluded.model_used,
           requested_model = excluded.requested_model,
           max_tool_turns = excluded.max_tool_turns,
           token_usage_json = excluded.token_usage_json,
           current_step_index = excluded.current_step_index,
           steps_json = excluded.steps_json,
           citations_json = excluded.citations_json,
           output_summary = excluded.output_summary,
           epistemic_json = excluded.epistemic_json,
           counter_thesis_json = excluded.counter_thesis_json,
           review_status = excluded.review_status,
           review_note = excluded.review_note,
           reviewed_at = excluded.reviewed_at,
           linked_thesis_id = excluded.linked_thesis_id,
           injection_signals_json = excluded.injection_signals_json,
           error_message = excluded.error_message,
           updated_at = excluded.updated_at`,
      )
      .run(
        run.portfolioId ?? null, run.evidence ? JSON.stringify(run.evidence) : null,
        run.evidenceUse ? JSON.stringify(run.evidenceUse) : null,
        run.runId,
        run.skillId,
        run.skillVersion ?? 'v1.1.0',
        run.symbol,
        run.announcementId,
        run.status,
        run.modelUsed,
        run.requestedModel ?? null,
        run.maxToolTurns ?? 3,
        run.tokenUsage ? JSON.stringify(run.tokenUsage) : null,
        run.currentStepIndex,
        run.totalSteps,
        JSON.stringify(run.steps),
        JSON.stringify(run.citations),
        run.outputSummary,
        run.epistemicBreakdown ? JSON.stringify(run.epistemicBreakdown) : null,
        run.counterThesis ? JSON.stringify(run.counterThesis) : null,
        run.reviewStatus ?? 'PENDING_REVIEW',
        run.reviewNote ?? null,
        run.reviewedAt ?? null,
        run.linkedThesisId ?? null,
        JSON.stringify(run.injectionSignals),
        run.errorMessage,
        run.createdAt,
        run.updatedAt,
      );
  }

  private mapResearchRunRow(r: Record<string, unknown>): ResearchRun {
    return {
      portfolioId: typeof r.portfolio_id === 'string' ? r.portfolio_id : null,
      evidenceUse: r.evidence_use_json ? JSON.parse(String(r.evidence_use_json)) : undefined,
      evidence: r.evidence_json ? JSON.parse(String(r.evidence_json)) : undefined,
      runId: String(r.run_id),
      skillId: String(r.skill_id) as HarnessSkillId,
      skillVersion: typeof r.skill_version === 'string' ? r.skill_version : 'v1.1.0',
      symbol: String(r.symbol),
      announcementId: typeof r.announcement_id === 'string' ? r.announcement_id : null,
      status: String(r.status) as ResearchRunStatus,
      modelUsed: typeof r.model_used === 'string' ? r.model_used : null,
      requestedModel: typeof r.requested_model === 'string' ? r.requested_model : null,
      maxToolTurns: typeof r.max_tool_turns === 'number' ? r.max_tool_turns : 3,
      tokenUsage:
        typeof r.token_usage_json === 'string' && r.token_usage_json
          ? (JSON.parse(r.token_usage_json) as ResearchTokenUsage)
          : null,
      currentStepIndex: Number(r.current_step_index),
      totalSteps: Number(r.total_steps),
      steps: JSON.parse(String(r.steps_json)) as ResearchRunStep[],
      citations: JSON.parse(String(r.citations_json)) as EventCitation[],
      outputSummary: typeof r.output_summary === 'string' ? r.output_summary : null,
      epistemicBreakdown:
        typeof r.epistemic_json === 'string' && r.epistemic_json
          ? (JSON.parse(r.epistemic_json) as EpistemicReportBreakdown)
          : null,
      counterThesis:
        typeof r.counter_thesis_json === 'string'
          ? (JSON.parse(r.counter_thesis_json) as CounterThesisReport)
          : null,
      reviewStatus:
        r.review_status === 'APPROVED' || r.review_status === 'REJECTED'
          ? (r.review_status as ResearchReviewStatus)
          : 'PENDING_REVIEW',
      reviewNote: typeof r.review_note === 'string' ? r.review_note : null,
      reviewedAt: typeof r.reviewed_at === 'string' ? r.reviewed_at : null,
      linkedThesisId: typeof r.linked_thesis_id === 'string' ? r.linked_thesis_id : null,
      injectionSignals: JSON.parse(String(r.injection_signals_json)) as string[],
      errorMessage: typeof r.error_message === 'string' ? r.error_message : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  getResearchRun(runId: string): ResearchRun | null {
    const row = this.db
      .prepare('SELECT * FROM research_runs WHERE run_id = ?')
      .get(runId) as Record<string, unknown> | undefined;
    return row ? this.mapResearchRunRow(row) : null;
  }

  listResearchRuns(limit = 20, portfolioId:string|null=null,symbol:string|null=null): ResearchRun[] {
    const rows = this.db
      .prepare('SELECT * FROM research_runs WHERE portfolio_id IS ? AND (? IS NULL OR symbol=?) ORDER BY updated_at DESC LIMIT ?')
      .all(portfolioId,symbol,symbol,limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapResearchRunRow(r));
  }

  recordToolAuditLog(input: Omit<ToolAuditLog, 'id' | 'createdAt'>): ToolAuditLog {
    const createdAt = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO tool_audit_logs
          (run_id, step_index, tool_name, allowed, args_json, result_summary, blocked_reason, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.runId,
        input.stepIndex,
        input.toolName,
        input.allowed ? 1 : 0,
        input.argsJson,
        input.resultSummary,
        input.blockedReason,
        input.durationMs,
        createdAt,
      );
    return {
      ...input,
      id: Number(res.lastInsertRowid),
      createdAt,
    };
  }

  getToolAuditLogs(runId?: string, limit = 60): ToolAuditLog[] {
    const rows = (
      runId
        ? this.db
            .prepare('SELECT * FROM tool_audit_logs WHERE run_id = ? ORDER BY id DESC LIMIT ?')
            .all(runId, limit)
        : this.db
            .prepare('SELECT * FROM tool_audit_logs ORDER BY id DESC LIMIT ?')
            .all(limit)
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      runId: String(r.run_id),
      stepIndex: Number(r.step_index),
      toolName: String(r.tool_name),
      allowed: Number(r.allowed) === 1,
      argsJson: String(r.args_json),
      resultSummary: String(r.result_summary),
      blockedReason: typeof r.blocked_reason === 'string' ? r.blocked_reason : null,
      durationMs: Number(r.duration_ms),
      createdAt: String(r.created_at),
    }));
  }

  private mapIntelligenceQaRow(r: Record<string, unknown>): IntelligenceQaMessage {
    return {
      portfolioId:typeof r.portfolio_id==='string'?r.portfolio_id:null,
      disclosure:r.disclosure_json ? JSON.parse(String(r.disclosure_json)):undefined,
      messageId: String(r.message_id),
      symbol: String(r.symbol),
      mode: r.mode === 'DEEP_REPORT' ? 'DEEP_REPORT' : ('QA' as IntelligenceQaMode),
      question: String(r.question),
      answerMarkdown: String(r.answer_markdown),
      verdict:
        typeof r.verdict_json === 'string' && r.verdict_json
          ? (JSON.parse(r.verdict_json) as IntelligenceQaVerdict)
          : null,
      epistemicBreakdown:
        typeof r.epistemic_json === 'string' && r.epistemic_json
          ? (JSON.parse(r.epistemic_json) as EpistemicReportBreakdown)
          : null,
      citations: JSON.parse(String(r.citations_json || '[]')) as EventCitation[],
      modelUsed: typeof r.model_used === 'string' ? r.model_used : null,
      tokenUsage:
        typeof r.token_usage_json === 'string' && r.token_usage_json
          ? (JSON.parse(r.token_usage_json) as ResearchTokenUsage)
          : null,
      linkedThesisId: typeof r.linked_thesis_id === 'string' ? r.linked_thesis_id : null,
      blockedInjectionSignals: JSON.parse(String(r.blocked_signals_json || '[]')) as string[],
      createdAt: String(r.created_at),
    };
  }

  saveIntelligenceQaMessage(msg: IntelligenceQaMessage): IntelligenceQaMessage {
    this.db
      .prepare(
        `INSERT INTO intelligence_qa_messages
          (portfolio_id, disclosure_json, message_id, symbol, mode, question, answer_markdown, verdict_json, epistemic_json, citations_json, model_used, token_usage_json, linked_thesis_id, blocked_signals_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(message_id) DO UPDATE SET
           answer_markdown = excluded.answer_markdown,
           verdict_json = excluded.verdict_json,
           epistemic_json = excluded.epistemic_json,
           citations_json = excluded.citations_json,
           model_used = excluded.model_used,
           token_usage_json = excluded.token_usage_json,
           linked_thesis_id = excluded.linked_thesis_id,
           blocked_signals_json = excluded.blocked_signals_json`,
      )
      .run(
        msg.portfolioId ?? null, msg.disclosure ? JSON.stringify(msg.disclosure):null,
        msg.messageId,
        msg.symbol,
        msg.mode,
        msg.question,
        msg.answerMarkdown,
        msg.verdict ? JSON.stringify(msg.verdict) : null,
        msg.epistemicBreakdown ? JSON.stringify(msg.epistemicBreakdown) : null,
        JSON.stringify(msg.citations),
        msg.modelUsed,
        msg.tokenUsage ? JSON.stringify(msg.tokenUsage) : null,
        msg.linkedThesisId,
        JSON.stringify(msg.blockedInjectionSignals ?? []),
        msg.createdAt,
      );
    return msg;
  }

  getIntelligenceQaMessage(messageId: string): IntelligenceQaMessage | null {
    const row = this.db
      .prepare('SELECT * FROM intelligence_qa_messages WHERE message_id = ?')
      .get(messageId) as Record<string, unknown> | undefined;
    return row ? this.mapIntelligenceQaRow(row) : null;
  }

  listIntelligenceQaMessages(symbol: string, limit = 30, portfolioId:string|null=null): IntelligenceQaMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM intelligence_qa_messages
         WHERE symbol = ? AND portfolio_id IS ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(symbol, portfolioId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapIntelligenceQaRow(r));
  }

  clearIntelligenceQaMessages(symbol: string, portfolioId:string|null=null): number {
    const res = this.db.prepare('DELETE FROM intelligence_qa_messages WHERE symbol = ? AND portfolio_id IS ?').run(symbol,portfolioId);
    return Number(res.changes ?? 0);
  }

  updateIntelligenceQaLinkedThesis(messageId: string, thesisId: string): IntelligenceQaMessage | null {
    this.db
      .prepare('UPDATE intelligence_qa_messages SET linked_thesis_id = ? WHERE message_id = ?')
      .run(thesisId, messageId);
    return this.getIntelligenceQaMessage(messageId);
  }

  // ==========================================================================
  // M3 Storage Methods: PIT Three Financial Statements & Opportunity Theses
  // ==========================================================================

  saveFinancialStatements(records: readonly FinancialStatementRecord[]): number {
    if (records.length === 0) return 0;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO financial_statements
        (symbol, report_date, report_name, disclosed_date, revised_date, origin, source, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol, report_date) DO UPDATE SET
        report_name = excluded.report_name,
        disclosed_date = CASE
          WHEN excluded.disclosed_date < financial_statements.disclosed_date THEN excluded.disclosed_date
          ELSE financial_statements.disclosed_date
        END,
        revised_date = COALESCE(excluded.revised_date, financial_statements.revised_date),
        origin = excluded.origin,
        source = excluded.source,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);
    for (const r of records) {
      const payload=JSON.stringify(r);

      stmt.run(
        r.symbol,
        r.reportDate,
        r.reportName,
        r.disclosedDate,
        r.revisedDate,
        r.origin,
        r.source,
        payload,
        now,
      );
    }
    return records.length;
  }

  getFinancialStatements(symbol: string, pitAsOfDate?: string): FinancialStatementRecord[] {
    if (!pitAsOfDate) {
      return this.db.prepare('SELECT payload_json FROM financial_statements WHERE symbol=? ORDER BY report_date DESC')
        .all(symbol).map((row) => JSON.parse(String(row.payload_json)) as FinancialStatementRecord);
    }
    // Disclosure-date reconstruction. Strict replay uses getFinancialStatementsAsKnown.
    const selected = new Map<string, FinancialStatementRecord>();
    for (const item of this.getStatementHistory(symbol)) {
      if (item.reportDate > item.disclosedDate || item.disclosedDate > pitAsOfDate ||
          (item.revisedDate && item.revisedDate > pitAsOfDate)) continue;
      selected.set(item.reportDate, item);
    }
    return [...selected.values()].sort((a,b) => b.reportDate.localeCompare(a.reportDate));
  }

  getStatementHistory(symbol: string): FinancialStatementRecord[] {
    const rows = this.db.prepare(`SELECT payload_json, recorded_at FROM financial_statement_versions
      WHERE symbol=? ORDER BY report_date, recorded_at, id`).all(symbol);
    const seen = new Set<string>();
    return rows.map((row) => {
      const item = JSON.parse(String(row.payload_json)) as FinancialStatementRecord;
      // Later changes cannot be backdated to the first publication.
      if (seen.has(item.reportDate)) {
        const receivedDay = new Date(Date.parse(String(row.recorded_at)) + 28800000).toISOString().slice(0, 10);
        if (!item.revisedDate || item.revisedDate < receivedDay) item.revisedDate = receivedDay;
      }
      seen.add(item.reportDate);
      return item;
    });
  }

  getFinancialStatementsAsKnown(symbol: string, asOf: string): FinancialStatementRecord[] {
    if (!Number.isFinite(Date.parse(asOf))) return [];
    const cutoff=new Date(asOf).toISOString();
    const day=new Date(Date.parse(cutoff)+28800000).toISOString().slice(0,10);
    const rows=this.db.prepare(`SELECT payload_json,recorded_at FROM financial_statement_versions
      WHERE symbol=? AND julianday(recorded_at)<=julianday(?) ORDER BY report_date DESC,julianday(recorded_at) DESC,id DESC`).all(symbol,cutoff) as Array<{payload_json:string;recorded_at:string}>;
    const latest=new Map<string,FinancialStatementRecord>();
    for(const row of rows){
      const item=JSON.parse(row.payload_json) as FinancialStatementRecord;
      if(item.symbol!==symbol || latest.has(item.reportDate)||!['REAL_PUBLIC_PROBE','REAL_AUTHORIZED'].includes(item.origin))continue;
      if(![item.reportDate,item.disclosedDate,item.revisedDate??day].every(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&d<=day))continue;
      if(item.reportDate<=item.disclosedDate && Date.parse(row.recorded_at)<=Date.parse(cutoff))latest.set(item.reportDate,item);
    }
    return [...latest.values()];
  }

  getDailyBarsKnown(symbol:string,asOf:string):Array<DailyBar & {receivedAt:string}> {
    if(!Number.isFinite(Date.parse(asOf)))return [];
    const rows=this.db.prepare(`SELECT trade_date,open,close,high,low,volume_lots,adjustment,origin,source,received_at
      FROM ${this.relayOnly?'relay_bars':'daily_bars'} WHERE symbol=? AND timeframe='day' AND adjustment='NONE'
      AND origin='REAL_AUTHORIZED' AND source LIKE 'Tushare%' AND julianday(received_at)<=julianday(?) ORDER BY trade_date`).all(symbol,asOf) as Array<Record<string,unknown>>;
    return rows.filter(r=>Date.parse(String(r.received_at))>=Date.parse(`${r.trade_date}T15:00:00+08:00`) && Number(r.close)>0).map(r=>({date:String(r.trade_date),open:Number(r.open),close:Number(r.close),high:Number(r.high),low:Number(r.low),volumeLots:Number(r.volume_lots),adjustment:'NONE' as const,origin:'REAL_AUTHORIZED' as const,source:String(r.source),receivedAt:String(r.received_at)}));
  }

  getFinancialStatementsMap(symbols: readonly string[]): Record<string, FinancialStatementRecord[]> {
    const out: Record<string, FinancialStatementRecord[]> = {};
    for (const sym of symbols) {
      out[sym] = this.getFinancialStatements(sym);
    }
    return out;
  }

  getDailyBarsMap(
    symbols: readonly string[],
    timeframe: Timeframe = 'day',
    adjustment: AdjustmentType = 'QFQ',
  ): Record<string, DailyBar[]> {
    const out: Record<string, DailyBar[]> = {};
    for (const sym of symbols) {
      out[sym] = this.getDailyBars(sym, timeframe, adjustment);
    }
    return out;
  }

  saveOpportunityThesis(thesis: OpportunityThesis): OpportunityThesis {
    this.db
      .prepare(
        `INSERT INTO opportunity_theses
          (thesis_id, symbol, sec_name, status, headline, valuation_summary, factor_summary, counter_thesis_risk, intrinsic_value, current_price, upside_pct, linked_events_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(thesis_id) DO UPDATE SET
           status = excluded.status,
           headline = excluded.headline,
           valuation_summary = excluded.valuation_summary,
           factor_summary = excluded.factor_summary,
           counter_thesis_risk = excluded.counter_thesis_risk,
           intrinsic_value = excluded.intrinsic_value,
           current_price = excluded.current_price,
           upside_pct = excluded.upside_pct,
           linked_events_json = excluded.linked_events_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        thesis.thesisId,
        thesis.symbol,
        thesis.secName,
        thesis.status,
        thesis.headline,
        thesis.valuationSummary,
        thesis.factorSummary,
        thesis.counterThesisRisk,
        thesis.intrinsicValuePerShareCny,
        thesis.currentPriceCny,
        thesis.upsidePct,
        JSON.stringify(thesis.linkedEventIds),
        thesis.createdAt,
        thesis.updatedAt,
      );
    return thesis;
  }

  private mapOpportunityThesisRow(r: Record<string, unknown>): OpportunityThesis {
    return {
      thesisId: String(r.thesis_id),
      symbol: String(r.symbol),
      secName: String(r.sec_name),
      status: String(r.status) as OpportunityThesisStatus,
      headline: String(r.headline),
      valuationSummary: String(r.valuation_summary),
      factorSummary: String(r.factor_summary),
      counterThesisRisk: String(r.counter_thesis_risk),
      intrinsicValuePerShareCny: typeof r.intrinsic_value === 'number' ? r.intrinsic_value : null,
      currentPriceCny: typeof r.current_price === 'number' ? r.current_price : null,
      upsidePct: typeof r.upside_pct === 'number' ? r.upside_pct : null,
      linkedEventIds: JSON.parse(String(r.linked_events_json)) as string[],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listOpportunityTheses(symbol?: string, limit = 40): OpportunityThesis[] {
    const rows = (
      symbol
        ? this.db
            .prepare(
              `SELECT * FROM opportunity_theses
               WHERE symbol = ?
               ORDER BY updated_at DESC
               LIMIT ?`,
            )
            .all(symbol, limit)
        : this.db
            .prepare(
              `SELECT * FROM opportunity_theses
               ORDER BY updated_at DESC
               LIMIT ?`,
            )
            .all(limit)
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapOpportunityThesisRow(r));
  }

  updateOpportunityThesisStatus(
    thesisId: string,
    status: OpportunityThesisStatus,
    counterThesisRisk?: string,
  ): OpportunityThesis | null {
    const existing = this.db
      .prepare('SELECT * FROM opportunity_theses WHERE thesis_id = ?')
      .get(thesisId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const updatedAt = new Date().toISOString();
    const nextRisk =
      counterThesisRisk !== undefined && counterThesisRisk.trim().length > 0
        ? counterThesisRisk.trim()
        : String(existing.counter_thesis_risk);

    this.db
      .prepare(
        `UPDATE opportunity_theses
         SET status = ?, counter_thesis_risk = ?, updated_at = ?
         WHERE thesis_id = ?`,
      )
      .run(status, nextRisk, updatedAt, thesisId);

    const row = this.db
      .prepare('SELECT * FROM opportunity_theses WHERE thesis_id = ?')
      .get(thesisId) as Record<string, unknown>;
    return this.mapOpportunityThesisRow(row);
  }

  // ============================================================================
  // M4: Portfolio Policy, Deduplicated Alerts & Rebalance TradePlan Storage
  // ============================================================================

  getPortfolioPolicy(portfolioId: string): PortfolioPolicy {
    const row = this.db
      .prepare('SELECT * FROM portfolio_policies WHERE portfolio_id = ?')
      .get(portfolioId) as Record<string, unknown> | undefined;
    if (!row) {
      return buildDefaultPortfolioPolicy(portfolioId);
    }
    return {
      portfolioId: String(row.portfolio_id),
      maxSinglePositionWeightPct: Number(row.max_single_weight_pct),
      minCashBufferPct: Number(row.min_cash_buffer_pct),
      maxPortfolioDrawdownPct: Number(row.max_drawdown_pct),
      driftThresholdPct: Number(row.drift_threshold_pct),
      minTradeAmountCny: Number(row.min_trade_amount_cny),
      slippageBps: Number(row.slippage_bps),
      targetWeights: JSON.parse(String(row.target_weights_json)) as TargetWeightEntry[],
      updatedAt: String(row.updated_at),
    };
  }

  savePortfolioPolicy(policy: PortfolioPolicy): PortfolioPolicy {
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO portfolio_policies
          (portfolio_id, max_single_weight_pct, min_cash_buffer_pct, max_drawdown_pct, drift_threshold_pct, min_trade_amount_cny, slippage_bps, target_weights_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(portfolio_id) DO UPDATE SET
           max_single_weight_pct = excluded.max_single_weight_pct,
           min_cash_buffer_pct = excluded.min_cash_buffer_pct,
           max_drawdown_pct = excluded.max_drawdown_pct,
           drift_threshold_pct = excluded.drift_threshold_pct,
           min_trade_amount_cny = excluded.min_trade_amount_cny,
           slippage_bps = excluded.slippage_bps,
           target_weights_json = excluded.target_weights_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        policy.portfolioId,
        policy.maxSinglePositionWeightPct,
        policy.minCashBufferPct,
        policy.maxPortfolioDrawdownPct,
        policy.driftThresholdPct,
        policy.minTradeAmountCny,
        policy.slippageBps,
        JSON.stringify(policy.targetWeights),
        updatedAt,
      );
    return this.getPortfolioPolicy(policy.portfolioId);
  }

  upsertPortfolioAlerts(alerts: readonly PortfolioAlertRecord[]): number {
    if (alerts.length === 0) return 0;
    const stmt = this.db.prepare(
      `INSERT INTO portfolio_alerts
        (alert_id, dedup_key, portfolio_id, alert_type, symbol, severity, message, trade_date, acknowledged, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(dedup_key) DO UPDATE SET
         severity = excluded.severity,
         message = excluded.message`,
    );
    let count = 0;
    for (const a of alerts) {
      stmt.run(
        a.alertId,
        a.dedupKey,
        a.portfolioId,
        a.alertType,
        a.symbol,
        a.severity,
        a.message,
        a.tradeDate,
        a.acknowledged ? 1 : 0,
        a.createdAt,
      );
      count += 1;
    }
    return count;
  }

  listPortfolioAlerts(portfolioId: string, limit = 40): PortfolioAlertRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM portfolio_alerts
         WHERE portfolio_id = ?
         ORDER BY trade_date DESC, created_at DESC
         LIMIT ?`,
      )
      .all(portfolioId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      alertId: String(r.alert_id),
      dedupKey: String(r.dedup_key),
      portfolioId: String(r.portfolio_id),
      alertType: String(r.alert_type) as PortfolioAlertRecord['alertType'],
      symbol: r.symbol ? String(r.symbol) : null,
      severity: String(r.severity) as PortfolioAlertSeverity,
      message: String(r.message),
      tradeDate: String(r.trade_date),
      acknowledged: Number(r.acknowledged) === 1,
      createdAt: String(r.created_at),
    }));
  }

  acknowledgePortfolioAlert(portfolioId: string, alertId: string): boolean {
    const res = this.db
      .prepare(
        `UPDATE portfolio_alerts
         SET acknowledged = 1
         WHERE portfolio_id = ? AND alert_id = ?`,
      )
      .run(portfolioId, alertId);
    return res.changes > 0;
  }

  saveTradePlan(plan: TradePlanRecord): TradePlanRecord {
    this.db
      .prepare(
        `INSERT INTO trade_plans (plan_id, portfolio_id, as_of_date, risk_status, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        plan.planId,
        plan.portfolioId,
        plan.asOfDate,
        plan.riskStatus,
        JSON.stringify(plan),
        plan.createdAt,
      );
    return plan;
  }

  listTradePlans(portfolioId: string, limit = 20): TradePlanRecord[] {
    const rows = this.db
      .prepare(
        `SELECT payload_json FROM trade_plans
         WHERE portfolio_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(portfolioId, limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as TradePlanRecord);
  }

  // ============================================================================
  // M5: Kill Switch Controls, Shadow Orders & Chaos Drill Storage
  // ============================================================================

  getKillSwitchState(): KillSwitchState {
    const row = this.db
      .prepare('SELECT value_json, updated_at FROM execution_controls WHERE key = ?')
      .get('kill_switch') as { value_json: string; updated_at: string } | undefined;
    if (!row) {
      return {
        active: false,
        reason: '正常运行（未触发全局急停）',
        updatedAt: new Date(0).toISOString(),
        updatedBy: 'SYSTEM_DEFAULT',
      };
    }
    const parsed = JSON.parse(row.value_json) as Omit<KillSwitchState, 'updatedAt'>;
    return {
      active: Boolean(parsed.active),
      reason: String(parsed.reason),
      updatedBy: String(parsed.updatedBy),
      updatedAt: row.updated_at,
    };
  }

  setKillSwitchState(input: { active: boolean; reason: string; updatedBy: string }): KillSwitchState {
    const updatedAt = new Date().toISOString();
    const payload = {
      active: Boolean(input.active),
      reason: input.reason.trim() || (input.active ? '人工触发全局急停开关' : '人工解除急停开关'),
      updatedBy: input.updatedBy.trim() || 'OPERATOR',
    };
    this.db
      .prepare(
        `INSERT INTO execution_controls (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      )
      .run('kill_switch', JSON.stringify(payload), updatedAt);
    return { ...payload, updatedAt };
  }

  private mapShadowOrderRow(r: Record<string, unknown>): ShadowOrderRecord {
    return {
      orderId: String(r.order_id),
      clientOrderId: String(r.client_order_id),
      portfolioId: String(r.portfolio_id),
      planId: r.plan_id ? String(r.plan_id) : null,
      symbol: String(r.symbol),
      secName: String(r.sec_name),
      side: String(r.side) as OrderSide,
      status: String(r.status) as ShadowOrderStatus,
      executionChannel: 'SHADOW_SIM_ONLY',
      limitPriceCny: Number(r.limit_price_cny),
      orderedShares: Number(r.ordered_shares),
      filledShares: Number(r.filled_shares),
      avgFillPriceCny: typeof r.avg_fill_price_cny === 'number' ? r.avg_fill_price_cny : null,
      feeCny: Number(r.fee_cny),
      taxCny: Number(r.tax_cny),
      slippageBps: typeof r.slippage_bps === 'number' ? r.slippage_bps : null,
      slippageCostCny: Number(r.slippage_cost_cny),
      rejectReason: r.reject_reason ? String(r.reject_reason) : null,
      ledgerEntryIds: JSON.parse(String(r.ledger_entry_ids_json)) as number[],
      stateHistory: JSON.parse(String(r.state_history_json)) as ShadowOrderEvent[],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  getShadowOrderByClientOrderId(clientOrderId: string): ShadowOrderRecord | null {
    const row = this.db
      .prepare('SELECT * FROM shadow_orders WHERE client_order_id = ?')
      .get(clientOrderId) as Record<string, unknown> | undefined;
    return row ? this.mapShadowOrderRow(row) : null;
  }

  getShadowOrderById(orderId: string): ShadowOrderRecord | null {
    const row = this.db
      .prepare('SELECT * FROM shadow_orders WHERE order_id = ?')
      .get(orderId) as Record<string, unknown> | undefined;
    return row ? this.mapShadowOrderRow(row) : null;
  }

  saveShadowOrder(order: ShadowOrderRecord): ShadowOrderRecord {
    this.db
      .prepare(
        `INSERT INTO shadow_orders
          (order_id, client_order_id, portfolio_id, plan_id, symbol, sec_name, side, status, execution_channel,
           limit_price_cny, ordered_shares, filled_shares, avg_fill_price_cny, fee_cny, tax_cny,
           slippage_bps, slippage_cost_cny, reject_reason, ledger_entry_ids_json, state_history_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(order_id) DO UPDATE SET
           status = excluded.status,
           filled_shares = excluded.filled_shares,
           avg_fill_price_cny = excluded.avg_fill_price_cny,
           fee_cny = excluded.fee_cny,
           tax_cny = excluded.tax_cny,
           slippage_bps = excluded.slippage_bps,
           slippage_cost_cny = excluded.slippage_cost_cny,
           reject_reason = excluded.reject_reason,
           ledger_entry_ids_json = excluded.ledger_entry_ids_json,
           state_history_json = excluded.state_history_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        order.orderId,
        order.clientOrderId,
        order.portfolioId,
        order.planId,
        order.symbol,
        order.secName,
        order.side,
        order.status,
        order.executionChannel,
        order.limitPriceCny,
        order.orderedShares,
        order.filledShares,
        order.avgFillPriceCny,
        order.feeCny,
        order.taxCny,
        order.slippageBps,
        order.slippageCostCny,
        order.rejectReason,
        JSON.stringify(order.ledgerEntryIds),
        JSON.stringify(order.stateHistory),
        order.createdAt,
        order.updatedAt,
      );
    return this.getShadowOrderById(order.orderId) as ShadowOrderRecord;
  }

  listOpenShadowOrders(portfolioId?: string): ShadowOrderRecord[] {
    const rows = this.db.prepare(`SELECT * FROM shadow_orders
      WHERE status IN ('SUBMITTED','PARTIAL_FILLED','UNKNOWN_PENDING')
        AND (? IS NULL OR portfolio_id = ?)`).all(portfolioId ?? null, portfolioId ?? null);
    return rows.map((row) => this.mapShadowOrderRow(row));
  }

  listShadowOrders(portfolioId?: string, limit = 60): ShadowOrderRecord[] {
    const rows = (
      portfolioId
        ? this.db
            .prepare(
              `SELECT * FROM shadow_orders
               WHERE portfolio_id = ?
               ORDER BY created_at DESC
               LIMIT ?`,
            )
            .all(portfolioId, limit)
        : this.db
            .prepare(
              `SELECT * FROM shadow_orders
               ORDER BY created_at DESC
               LIMIT ?`,
            )
            .all(limit)
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapShadowOrderRow(r));
  }

  saveChaosDrillRun(report: ChaosDrillRunReport): ChaosDrillRunReport {
    this.db
      .prepare(
        `INSERT INTO chaos_drill_runs (drill_id, executed_at, passed_count, total_count, payload_json)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        report.drillId,
        report.executedAt,
        report.passedCount,
        report.totalCount,
        JSON.stringify(report),
      );
    return report;
  }

  listChaosDrillRuns(limit = 20): ChaosDrillRunReport[] {
    const rows = this.db
      .prepare(
        `SELECT payload_json FROM chaos_drill_runs
         ORDER BY executed_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as ChaosDrillRunReport);
  }

  // ============================================================================
  // M7: Champion / Challenger Model Experiment Registry
  // ============================================================================

  private mapModelExperimentRow(r: Record<string, unknown>): ModelExperimentRecord {
    return {
      experimentId: String(r.experiment_id),
      modelName: String(r.model_name),
      modelType: String(r.model_type) as ModelExperimentRecord['modelType'],
      role: String(r.role) as ModelExperimentRole,
      parametersSummary: String(r.parameters_summary),
      annualReturnPct: Number(r.annual_return_pct),
      sharpeRatio: Number(r.sharpe_ratio),
      maxDrawdownPct: Number(r.max_drawdown_pct),
      cvar95DailyPct: typeof r.cvar_95_daily_pct === 'number' ? r.cvar_95_daily_pct : null,
      pitVerified: Number(r.pit_verified) === 1,
      notes: String(r.notes),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  saveModelExperiment(exp: ModelExperimentRecord): ModelExperimentRecord {
    if (exp.role === 'CHAMPION') {
      this.db
        .prepare(
          `UPDATE model_experiments SET role = 'CHALLENGER', updated_at = ?
           WHERE model_type = ? AND role = 'CHAMPION' AND experiment_id != ?`,
        )
        .run(exp.updatedAt, exp.modelType, exp.experimentId);
    }

    this.db
      .prepare(
        `INSERT INTO model_experiments
          (experiment_id, model_name, model_type, role, parameters_summary,
           annual_return_pct, sharpe_ratio, max_drawdown_pct, cvar_95_daily_pct,
           pit_verified, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(experiment_id) DO UPDATE SET
           role = excluded.role,
           notes = excluded.notes,
           updated_at = excluded.updated_at`,
      )
      .run(
        exp.experimentId,
        exp.modelName,
        exp.modelType,
        exp.role,
        exp.parametersSummary,
        exp.annualReturnPct,
        exp.sharpeRatio,
        exp.maxDrawdownPct,
        exp.cvar95DailyPct,
        exp.pitVerified ? 1 : 0,
        exp.notes,
        exp.createdAt,
        exp.updatedAt,
      );

    return this.getModelExperimentById(exp.experimentId)!;
  }

  getModelExperimentById(experimentId: string): ModelExperimentRecord | null {
    const row = this.db
      .prepare('SELECT * FROM model_experiments WHERE experiment_id = ?')
      .get(experimentId) as Record<string, unknown> | undefined;
    return row ? this.mapModelExperimentRow(row) : null;
  }

  listModelExperiments(limit = 30): ModelExperimentRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM model_experiments
         ORDER BY CASE role WHEN 'CHAMPION' THEN 0 WHEN 'CHALLENGER' THEN 1 ELSE 2 END ASC,
                  updated_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapModelExperimentRow(r));
  }

  updateModelExperimentRole(
    experimentId: string,
    role: ModelExperimentRole,
    notes?: string,
  ): ModelExperimentRecord | null {
    const existing = this.getModelExperimentById(experimentId);
    if (!existing) return null;
    const now = new Date().toISOString();
    if (role === 'CHAMPION') {
      this.db
        .prepare(
          `UPDATE model_experiments SET role = 'CHALLENGER', updated_at = ?
           WHERE model_type = ? AND role = 'CHAMPION' AND experiment_id != ?`,
        )
        .run(now, existing.modelType, experimentId);
    }
    this.db
      .prepare(
        `UPDATE model_experiments SET role = ?, notes = COALESCE(?, notes), updated_at = ? WHERE experiment_id = ?`,
      )
      .run(role, notes ?? null, now, experimentId);
    return this.getModelExperimentById(experimentId);
  }

  getIndustryBreadthRows(): Array<{
    industry: string;
    latestPrice: number | null;
    changePct: number | null;
  }> {
    const rows = this.db
      .prepare(
        `SELECT i.industry,
          (SELECT s.last_price FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} s WHERE s.symbol = i.symbol ORDER BY s.id DESC LIMIT 1) AS latest_price,
          (SELECT s.prev_close FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} s WHERE s.symbol = i.symbol ORDER BY s.id DESC LIMIT 1) AS latest_prev_close
         FROM instruments i
         WHERE i.industry != '' AND i.industry != '待分类' AND i.industry != '未分类' AND i.industry != '市场基准指数'`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const latestPrice = typeof r.latest_price === 'number' ? r.latest_price : null;
      const prevClose = typeof r.latest_prev_close === 'number' ? r.latest_prev_close : null;
      const changePct =
        latestPrice !== null && prevClose !== null && prevClose > 0
          ? Number((((latestPrice - prevClose) / prevClose) * 100).toFixed(2))
          : null;
      return {
        industry: String(r.industry),
        latestPrice,
        changePct,
      };
    });
  }

  getCachedMarketTurnoverAndQuotes(): Array<{
    symbol: string;
    board: WatchlistInstrument['board'];
    stStatus: WatchlistInstrument['stStatus'];
    lastPrice: number | null;
    prevClose: number | null;
    turnoverCny: number | null;
  }> {
    const rows = this.db
      .prepare(
        `SELECT i.symbol, i.board, i.st_status, s.last_price, s.prev_close, s.turnover_cny
         FROM instruments i
         JOIN snapshot_ticks s ON s.id = (
           SELECT id FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'} WHERE symbol = i.symbol ORDER BY id DESC LIMIT 1
         )
         WHERE i.industry != '市场基准指数'`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      symbol: String(r.symbol),
      board: String(r.board) as WatchlistInstrument['board'],
      stStatus: String(r.st_status) as WatchlistInstrument['stStatus'],
      lastPrice: typeof r.last_price === 'number' ? r.last_price : null,
      prevClose: typeof r.prev_close === 'number' ? r.prev_close : null,
      turnoverCny: typeof r.turnover_cny === 'number' ? r.turnover_cny : null,
    }));
  }

  listTerminalWorkspaces(): TerminalWorkspacePreset[] {
    const rows = this.db
      .prepare('SELECT * FROM terminal_workspaces ORDER BY updated_at DESC LIMIT 20')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => {
      let compareSymbols: string[] = [];
      let indicators = { ma5: true, ma20: true, ma60: false, boll: false };
      try {
        const parsed = JSON.parse(String(r.compare_symbols_json || '[]'));
        if (Array.isArray(parsed)) {
          compareSymbols = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        // default empty
      }
      try {
        const parsedInd = JSON.parse(String(r.indicators_json || '{}'));
        if (parsedInd && typeof parsedInd === 'object') {
          indicators = {
            ma5: Boolean(parsedInd.ma5 ?? true),
            ma20: Boolean(parsedInd.ma20 ?? true),
            ma60: Boolean(parsedInd.ma60 ?? false),
            boll: Boolean(parsedInd.boll ?? false),
          };
        }
      } catch {
        // default
      }
      return {
        id: String(r.id),
        name: String(r.name),
        symbol: String(r.symbol),
        timeframe: String(r.timeframe) as Timeframe,
        adjustment: String(r.adjustment) as AdjustmentType,
        boardFilter: String(r.board_filter || 'ALL'),
        compareSymbols,
        indicators,
        updatedAt: String(r.updated_at),
      };
    });
  }

  saveTerminalWorkspace(input: Omit<TerminalWorkspacePreset, 'id' | 'updatedAt'> & { id?: string }): TerminalWorkspacePreset {
    const id = input.id && input.id.trim() ? input.id.trim() : `ws-${crypto.randomUUID().slice(0, 8)}`;
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO terminal_workspaces
          (id, name, symbol, timeframe, adjustment, board_filter, compare_symbols_json, indicators_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           symbol = excluded.symbol,
           timeframe = excluded.timeframe,
           adjustment = excluded.adjustment,
           board_filter = excluded.board_filter,
           compare_symbols_json = excluded.compare_symbols_json,
           indicators_json = excluded.indicators_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        id,
        input.name.trim(),
        input.symbol,
        input.timeframe,
        input.adjustment,
        input.boardFilter || 'ALL',
        JSON.stringify(input.compareSymbols),
        JSON.stringify(input.indicators),
        updatedAt,
      );
    return {
      id,
      name: input.name.trim(),
      symbol: input.symbol,
      timeframe: input.timeframe,
      adjustment: input.adjustment,
      boardFilter: input.boardFilter || 'ALL',
      compareSymbols: [...input.compareSymbols],
      indicators: { ...input.indicators },
      updatedAt,
    };
  }

  deleteTerminalWorkspace(id: string): boolean {
    const res = this.db.prepare('DELETE FROM terminal_workspaces WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  getOverviewMetrics(): {
    instrumentsCount: number;
    watchlistCount: number;
    dailyBarsCount: number;
    snapshotTicksCount: number;
    announcementsCount: number;
    ingestedDocumentsCount: number;
    financialStatementsCount: number;
    openAlertsCount: number;
    ledgerEntryCount: number;
  } {
    const count = (sql: string) => {
      const r = this.db.prepare(sql).get() as { c: number } | undefined;
      return Number(r?.c ?? 0);
    };
    return {
      instrumentsCount: count(`SELECT COUNT(*) AS c FROM ${this.relayOnly ? 'relay_directory' : 'instruments'}`),
      watchlistCount: count(`SELECT COUNT(*) AS c FROM ${this.relayOnly ? 'relay_directory' : 'instruments'} WHERE in_watchlist = 1`),
      dailyBarsCount: count(`SELECT COUNT(*) AS c FROM ${this.relayOnly ? 'relay_bars' : 'daily_bars'}`),
      snapshotTicksCount: count(`SELECT COUNT(*) AS c FROM ${this.relayOnly ? 'relay_ticks' : 'snapshot_ticks'}`),
      announcementsCount: count('SELECT COUNT(*) AS c FROM announcements'),
      ingestedDocumentsCount: count("SELECT COUNT(*) AS c FROM announcement_documents WHERE status = 'INGESTED'"),
      financialStatementsCount: count('SELECT COUNT(*) AS c FROM financial_statements'),
      openAlertsCount: count('SELECT COUNT(*) AS c FROM portfolio_alerts WHERE acknowledged = 0'),
      ledgerEntryCount: count("SELECT COUNT(*) AS c FROM ledger_entries WHERE portfolio_id = 'p-readonly-main'"),
    };
  }

  // ============================================================================
  // Short-Term Leader, Sentiment & Anticipation Radar Persistence
  // ============================================================================

  listAllInstrumentShortTermMeta(): Array<{
    symbol: string;
    name: string;
    industry: string;
    board: WatchlistInstrument['board'];
    stStatus: WatchlistInstrument['stStatus'];
  }> {
    const rows = this.db
      .prepare(
        `SELECT symbol, name, industry, board, st_status
         FROM ${this.relayOnly ? 'relay_directory' : 'instruments'}
         WHERE industry != '市场基准指数'`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      symbol: String(r.symbol),
      name: String(r.name),
      industry: String(r.industry || '未分类'),
      board: String(r.board) as WatchlistInstrument['board'],
      stStatus: String(r.st_status || 'NORMAL') as WatchlistInstrument['stStatus'],
    }));
  }

  listAllCachedDailyBasicMap(): Record<string, StockDailyBasicMetrics> {
    const rows = this.db
      .prepare('SELECT * FROM stock_daily_basic')
      .all() as Array<Record<string, unknown>>;
    const out: Record<string, StockDailyBasicMetrics> = {};
    for (const r of rows) {
      const sym = String(r.symbol);
      out[sym] = {
        symbol: sym,
        tradeDate: String(r.trade_date),
        close: typeof r.close === 'number' ? r.close : null,
        turnoverRatePct: typeof r.turnover_rate_pct === 'number' ? r.turnover_rate_pct : null,
        volumeRatio: typeof r.volume_ratio === 'number' ? r.volume_ratio : null,
        peTtm: typeof r.pe_ttm === 'number' ? r.pe_ttm : null,
        pb: typeof r.pb === 'number' ? r.pb : null,
        psTtm: typeof r.ps_ttm === 'number' ? r.ps_ttm : null,
        dvTtmPct: typeof r.dv_ttm_pct === 'number' ? r.dv_ttm_pct : null,
        totalMvCny: typeof r.total_mv_cny === 'number' ? r.total_mv_cny : null,
        circMvCny: typeof r.circ_mv_cny === 'number' ? r.circ_mv_cny : null,
        origin: String(r.origin) as StockDailyBasicMetrics['origin'],
        source: String(r.source),
      };
    }
    return out;
  }

  listRecentCachedDailyBarsForRadar(limitDates = 6): Array<{
    symbol: string;
    tradeDate: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volumeLots: number;
  }> {
    const dates = this.db
      .prepare(
        `SELECT DISTINCT trade_date
         FROM ${this.relayOnly ? 'relay_bars' : 'daily_bars'}
         WHERE timeframe = 'day' AND adjustment = 'QFQ'
         ORDER BY trade_date DESC
         LIMIT ?`,
      )
      .all(limitDates) as Array<{ trade_date: string }>;
    if (dates.length === 0) return [];
    const minDate = dates[dates.length - 1].trade_date;
    const rows = this.db
      .prepare(
        `SELECT symbol, trade_date, open, high, low, close, volume_lots
         FROM ${this.relayOnly ? 'relay_bars' : 'daily_bars'}
         WHERE timeframe = 'day' AND adjustment = 'QFQ' AND trade_date >= ?
         ORDER BY symbol ASC, trade_date ASC`,
      )
      .all(minDate) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      symbol: String(r.symbol),
      tradeDate: String(r.trade_date),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volumeLots: Number(r.volume_lots),
    }));
  }

  saveShortTermRadarSnapshot(snapshot: ShortTermRadarSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO short_term_radar_snapshots
          (snapshot_id, trade_date, data_scope, payload_json, synced_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_id) DO UPDATE SET
           trade_date = excluded.trade_date,
           data_scope = excluded.data_scope,
           payload_json = excluded.payload_json,
           synced_at = excluded.synced_at`,
      )
      .run(
        snapshot.snapshotId,
        snapshot.tradeDate,
        snapshot.dataScope,
        JSON.stringify(snapshot),
        snapshot.syncedAt,
      );
    // Keep last 5 snapshots to prevent unbounded SQLite growth
    this.db
      .prepare(
        `DELETE FROM short_term_radar_snapshots
         WHERE snapshot_id NOT IN (
           SELECT snapshot_id FROM short_term_radar_snapshots ORDER BY synced_at DESC LIMIT 5
         )`,
      )
      .run();
  }

  getLatestShortTermRadarSnapshot(): ShortTermRadarSnapshot | null {
    const row = this.db
      .prepare('SELECT payload_json FROM short_term_radar_snapshots ORDER BY synced_at DESC LIMIT 1')
      .get() as { payload_json?: string } | undefined;
    if (!row?.payload_json) return null;
    try {
      const radar=JSON.parse(row.payload_json) as ShortTermRadarSnapshot;
      if(this.relayOnly && (radar.dataScope!=='FULL_MARKET_TUSHARE' || !('dataStatus' in radar)))return null;
      return radar;
    } catch {
      return null;
    }
  }

  saveShortTermAiForecast(forecast: ShortTermAiForecastRecord): void {
    this.db
      .prepare(
        `INSERT INTO short_term_ai_forecasts
          (forecast_id, trade_date, focus_symbol, focus_question, payload_json, linked_thesis_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(forecast_id) DO NOTHING`,
      )
      .run(
        forecast.forecastId,
        forecast.tradeDate,
        forecast.focusSymbol,
        forecast.focusQuestion,
        JSON.stringify(forecast),
        forecast.linkedThesisId ?? null,
        forecast.createdAt,
      );
  }

  getShortTermAiForecast(forecastId: string): ShortTermAiForecastRecord | null {
    const row = this.db
      .prepare('SELECT payload_json, linked_thesis_id FROM short_term_ai_forecasts WHERE forecast_id = ?')
      .get(forecastId) as { payload_json?: string; linked_thesis_id?: string | null } | undefined;
    if (!row?.payload_json) return null;
    try {
      const parsed = JSON.parse(row.payload_json) as ShortTermAiForecastRecord;
      return {
        ...parsed,
        linkedThesisId: typeof row.linked_thesis_id === 'string' ? row.linked_thesis_id : parsed.linkedThesisId ?? null,
      };
    } catch {
      return null;
    }
  }

  listShortTermAiForecasts(limit = 12): ShortTermAiForecastRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json, linked_thesis_id FROM short_term_ai_forecasts ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{ payload_json?: string; linked_thesis_id?: string | null }>;
    const out: ShortTermAiForecastRecord[] = [];
    for (const r of rows) {
      if (!r.payload_json) continue;
      try {
        const parsed = JSON.parse(r.payload_json) as ShortTermAiForecastRecord;
        out.push({
          ...parsed,
          linkedThesisId: typeof r.linked_thesis_id === 'string' ? r.linked_thesis_id : parsed.linkedThesisId ?? null,
        });
      } catch {
        // skip corrupted row
      }
    }
    return out;
  }

  updateShortTermForecastLinkedThesis(
    forecastId: string,
    thesisId: string,
  ): ShortTermAiForecastRecord | null {
    const existing = this.getShortTermAiForecast(forecastId);
    if (!existing) return null;
    const updated: ShortTermAiForecastRecord = { ...existing, linkedThesisId: thesisId };
    this.db
      .prepare('UPDATE short_term_ai_forecasts SET linked_thesis_id = ?, payload_json = ? WHERE forecast_id = ?')
      .run(thesisId, JSON.stringify(updated), forecastId);
    return updated;
  }

  // ============================================================================
  // Broad Market & All-Sector Structure Persistence
  // ============================================================================

  // A directory price is a dated reference close. It must never become a live tick for risk or trading.
  saveBoardCoverage(snapshot: MarketSectorStructureSnapshot,
    byDay: Record<string, import('../core/shortTermLeaderEngine.ts').MarketDailyRow[]>,
    metrics: StockDailyBasicMetrics[]) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const put = this.db.prepare(`INSERT INTO board_closes VALUES (?,?,?,?,?)
        ON CONFLICT(symbol) DO UPDATE SET trade_date=excluded.trade_date, close=excluded.close,
        pre_close=excluded.pre_close, received_at=excluded.received_at
        WHERE excluded.trade_date > board_closes.trade_date OR
          (excluded.trade_date=board_closes.trade_date AND (excluded.close!=board_closes.close OR excluded.pre_close!=board_closes.pre_close))`);
      for(const [date, rows] of Object.entries(byDay)){
        for(const r of rows){
          if(r.tradeDate!==date)throw new Error('交易日不一致');
          if(date===snapshot.tradeDate)put.run(r.symbol,date,r.close,r.preClose,snapshot.syncedAt);
          this.saveDailyBars(r.symbol,'day',[{date,open:r.open,close:r.close,high:r.high,low:r.low,
            volumeLots:r.volumeLots,adjustment:'NONE',origin:'REAL_AUTHORIZED',source:'Tushare daily · 不复权'}]);
        }
      }
      for (const item of metrics) this.saveDailyBasic(item);
      this.saveMarketSectorSnapshot(snapshot);
      this.db.exec('COMMIT');
    } catch(e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  saveMarketSectorSnapshot(snapshot: MarketSectorStructureSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO market_sector_snapshots
          (snapshot_id, trade_date, data_scope, payload_json, synced_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_id) DO UPDATE SET
           trade_date = excluded.trade_date,
           data_scope = excluded.data_scope,
           payload_json = excluded.payload_json,
           synced_at = excluded.synced_at`,
      )
      .run(
        snapshot.snapshotId,
        snapshot.tradeDate,
        snapshot.dataScope,
        JSON.stringify(snapshot),
        snapshot.syncedAt,
      );
    this.db
      .prepare(
        `DELETE FROM market_sector_snapshots
         WHERE snapshot_id NOT IN (
           SELECT snapshot_id FROM market_sector_snapshots ORDER BY synced_at DESC LIMIT 5
         )`,
      )
      .run();
  }

  getLatestMarketSectorSnapshot(): MarketSectorStructureSnapshot | null {
    const row = this.db
      .prepare('SELECT payload_json FROM market_sector_snapshots ORDER BY synced_at DESC LIMIT 1')
      .get() as { payload_json?: string } | undefined;
    if (!row?.payload_json) return null;
    try {
      const board=JSON.parse(row.payload_json) as MarketSectorStructureSnapshot;
      if(this.relayOnly && (board.dataScope!=='FULL_MARKET_TUSHARE' || board.indices.some(i=>!i.source.startsWith('Tushare'))))return null;
      return board;
    } catch {
      return null;
    }
  }

  saveMarketSectorAiAnalysis(record: MarketSectorAiAnalysisRecord): void {
    this.db
      .prepare(
        `INSERT INTO market_sector_ai_analyses
          (analysis_id, trade_date, focus_sector, question, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(analysis_id) DO UPDATE SET
           payload_json = excluded.payload_json`,
      )
      .run(
        record.analysisId,
        record.tradeDate,
        record.focusSector ?? null,
        record.question,
        JSON.stringify(record),
        record.createdAt,
      );
  }

  listMarketSectorAiAnalyses(limit = 12): MarketSectorAiAnalysisRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM market_sector_ai_analyses ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{ payload_json?: string }>;
    const out: MarketSectorAiAnalysisRecord[] = [];
    for (const r of rows) {
      if (!r.payload_json) continue;
      try {
        out.push(JSON.parse(r.payload_json) as MarketSectorAiAnalysisRecord);
      } catch {
        // skip malformed
      }
    }
    return out;
  }

  // ============================================================================
  // Quant Warehouse Coverage & Individual Stock 360° AI Forecast Persistence
  // ============================================================================

  getSymbolsWithDailyBars(minBars = 20): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT symbol, COUNT(*) AS cnt
         FROM ${this.relayOnly ? 'relay_bars' : 'daily_bars'}
         WHERE timeframe = 'day' AND adjustment = 'QFQ'
         GROUP BY symbol
         HAVING COUNT(*) >= ?`,
      )
      .all(Math.max(1, Math.floor(minBars))) as Array<{ symbol: string }>;
    return new Set(rows.map((r) => String(r.symbol)));
  }

  getSymbolsWithFinancialStatements(): Set<string> {
    const rows = this.db
      .prepare('SELECT DISTINCT symbol FROM financial_statements')
      .all() as Array<{ symbol: string }>;
    return new Set(rows.map((r) => String(r.symbol)));
  }

  saveStockAiForecast(record: StockDeepSeekForecastRecord): void {
    this.db
      .prepare(
        `INSERT INTO stock_ai_forecasts
          (forecast_id, symbol, trade_date, horizon, model, payload_json, linked_thesis_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(forecast_id) DO UPDATE SET
           payload_json = excluded.payload_json,
           linked_thesis_id = excluded.linked_thesis_id`,
      )
      .run(
        record.forecastId,
        record.symbol,
        record.tradeDate,
        record.horizon,
        record.modelUsed ?? null,
        JSON.stringify(record),
        record.promotedThesisId ?? null,
        record.createdAt,
      );
  }

  getStockAiForecast(forecastId: string): StockDeepSeekForecastRecord | null {
    const row = this.db
      .prepare('SELECT payload_json, linked_thesis_id FROM stock_ai_forecasts WHERE forecast_id = ?')
      .get(forecastId) as { payload_json?: string; linked_thesis_id?: string | null } | undefined;
    if (!row?.payload_json) return null;
    try {
      const parsed = JSON.parse(row.payload_json) as StockDeepSeekForecastRecord;
      return {
        ...parsed,
        promotedThesisId:
          typeof row.linked_thesis_id === 'string'
            ? row.linked_thesis_id
            : parsed.promotedThesisId ?? null,
      };
    } catch {
      return null;
    }
  }

  listStockAiForecasts(symbol?: string, limit = 10): StockDeepSeekForecastRecord[] {
    const capped = Math.max(1, Math.min(30, Math.floor(limit)));
    const rows = (
      symbol
        ? this.db
            .prepare(
              `SELECT payload_json, linked_thesis_id
               FROM stock_ai_forecasts
               WHERE symbol = ?
               ORDER BY created_at DESC
               LIMIT ?`,
            )
            .all(parseAShareSymbol(symbol).symbol, capped)
        : this.db
            .prepare(
              `SELECT payload_json, linked_thesis_id
               FROM stock_ai_forecasts
               ORDER BY created_at DESC
               LIMIT ?`,
            )
            .all(capped)
    ) as Array<{ payload_json?: string; linked_thesis_id?: string | null }>;

    const out: StockDeepSeekForecastRecord[] = [];
    for (const r of rows) {
      if (!r.payload_json) continue;
      try {
        const parsed = JSON.parse(r.payload_json) as StockDeepSeekForecastRecord;
        out.push({
          ...parsed,
          promotedThesisId:
            typeof r.linked_thesis_id === 'string'
              ? r.linked_thesis_id
              : parsed.promotedThesisId ?? null,
        });
      } catch {
        // skip malformed
      }
    }
    return out;
  }

  updateStockAiForecastLinkedThesis(
    forecastId: string,
    thesisId: string,
  ): StockDeepSeekForecastRecord | null {
    const existing = this.getStockAiForecast(forecastId);
    if (!existing) return null;
    const updated: StockDeepSeekForecastRecord = { ...existing, promotedThesisId: thesisId };
    this.db
      .prepare('UPDATE stock_ai_forecasts SET linked_thesis_id = ? WHERE forecast_id = ?')
      .run(thesisId, forecastId);
    return updated;
  }
}


