import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import {
  Activity,
  AlertCircle,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitCompareArrows,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdjustmentType,
  DailyBar,
  LatencyBenchmarkReport,
  MarketAnomalyItem,
  MarketPanoramaBundle,
  MarketTerminalBundle,
  NormalizedCompareSeries,
  StockFullDiagnosisSnapshot,
  TerminalResearchContext,
  TerminalWorkspacePreset,
  Timeframe,
  WatchlistInstrument,
} from '../domain/types';
import { computeBollingerBands } from '../core/marketTerminalMath';
import {
  computeKdjSeries,
  computeMacdSeries,
  computeRsiSeries,
  computeZoomLogicalRange,
  type ChartZoomPreset,
} from '../core/chartAnalytics';
import { tryNormalizeAShareSymbol } from '../core/ashareRules';

import { StockSearchBar } from './StockSearchBar';
import { StockPredictiveCockpit } from './terminal/StockPredictiveCockpit';

function computeSmaPoints(bars: readonly DailyBar[], period: number): Array<{ time: Time; value: number }> {
  if (bars.length < period) return [];
  const out: Array<{ time: Time; value: number }> = [];
  let rolling = 0;
  for (let i = 0; i < bars.length; i++) {
    rolling += bars[i].close;
    if (i >= period) {
      rolling -= bars[i - period].close;
    }
    if (i >= period - 1) {
      out.push({
        time: bars[i].date as Time,
        value: Number((rolling / period).toFixed(2)),
      });
    }
  }
  return out;
}

const COMPARE_PALETTE = ['#0284c7', '#dc2626', '#16a34a', '#9333ea'];

type BoardFilter = 'ALL' | 'WATCHLIST' | 'SH_MAIN' | 'SZ_MAIN' | 'CHINEXT' | 'STAR' | 'BSE';

const BOARD_FILTER_OPTIONS: Array<{ id: BoardFilter; label: string }> = [
  { id: 'ALL', label: '全部' },
  { id: 'WATCHLIST', label: '自选' },
  { id: 'SH_MAIN', label: '沪主' },
  { id: 'SZ_MAIN', label: '深主' },
  { id: 'CHINEXT', label: '创业板' },
  { id: 'STAR', label: '科创板' },
  { id: 'BSE', label: '北交所' },
];

interface MarketTerminalPanelProps {
  darkMode: boolean;
  sessionLabel?: string;
  requestedSymbol?: string;
  requestNonce?: number;
  tushareConfigured?: boolean;
  onSymbolChange?: (symbol: string) => void;
  onNavigateToStockResearch?: (symbol: string) => void;
  onNavigateToIntelligence?: (context: TerminalResearchContext) => void;
  onNavigateToStockForecast?: (symbol: string) => void;
  onNavigateToMarketSector?: (sector?: string) => void;
  onNavigateToQuant?: (symbol: string) => void;
}

export const MarketTerminalPanel: React.FC<MarketTerminalPanelProps> = ({
  darkMode,
  sessionLabel,
  requestedSymbol,
  requestNonce = 0,
  tushareConfigured = false,
  onSymbolChange,
  onNavigateToStockResearch,
  onNavigateToIntelligence,
  onNavigateToStockForecast,
  onNavigateToMarketSector,
  onNavigateToQuant,
}) => {
  const [instruments, setInstruments] = useState<WatchlistInstrument[]>([]);
  const [totalInstrumentsCount, setTotalInstrumentsCount] = useState<number | null>(null);
  const [boardFilter, setBoardFilter] = useState<BoardFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarSearching, setSidebarSearching] = useState(false);
  const [syncingDirectory, setSyncingDirectory] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState(requestedSymbol || '600519.SH');
  const [timeframe, setTimeframe] = useState<Timeframe>('day');
  const [adjustment, setAdjustment] = useState<AdjustmentType>('QFQ');
  const [subView, setSubView] = useState<'chart' | 'diagnosis' | 'replay' | 'scanner'>('chart');

  const [bundle, setBundle] = useState<MarketTerminalBundle | null>(null);
  const [diagnosis, setDiagnosis] = useState<StockFullDiagnosisSnapshot | null>(null);
  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Replay state
  const [replayIndex, setReplayIndex] = useState(0);
  const [replaying, setReplaying] = useState(false);

  // Anomaly scanner & local latency benchmark state
  const [scannerLoading, setScannerLoading] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{
    scannedAt: string;
    symbols: string[];
    anomalies: MarketAnomalyItem[];
    benchmark: LatencyBenchmarkReport;
    syncSummary: { requestedSync: boolean; syncedQuotes: number; syncedBars: number };
  } | null>(null);

  const [showMa5, setShowMa5] = useState(true);
  const [showMa20, setShowMa20] = useState(true);
  const [showMa60, setShowMa60] = useState(false);
  const [showBoll, setShowBoll] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<ChartZoomPreset>('ALL');
  const [subIndicator, setSubIndicator] = useState<'MACD' | 'RSI' | 'KDJ' | 'NONE'>('MACD');
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [panorama, setPanorama] = useState<MarketPanoramaBundle | null>(null);
  const [showIndustryStrip, setShowIndustryStrip] = useState(false);

  // Multi-symbol comparison state
  const [compareInput, setCompareInput] = useState('');
  const [compareSymbols, setCompareSymbols] = useState<string[]>([]);
  const [compareSeries, setCompareSeries] = useState<NormalizedCompareSeries[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);

  // Saved Workspace Presets
  const [workspaces, setWorkspaces] = useState<TerminalWorkspacePreset[]>([]);
  const [workspaceNameInput, setWorkspaceNameInput] = useState('');
  const [savingWorkspace, setSavingWorkspace] = useState(false);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram', Time> | null>(null);
  const ma5SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ma20SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ma60SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bollUpperRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bollMidRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bollLowerRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const compareSeriesRefs = useRef<Array<ISeriesApi<'Line', Time>>>([]);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  // Synchronized lower indicator sub-chart refs
  const subChartContainerRef = useRef<HTMLDivElement | null>(null);
  const subChartRef = useRef<IChartApi | null>(null);
  const subHistSeriesRef = useRef<ISeriesApi<'Histogram', Time> | null>(null);
  const subLine1SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const subLine2SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const subLine3SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const syncingRangeRef = useRef(false);
  const syncingCrosshairRef = useRef(false);
  const lastLoadedSymbolRef = useRef<string>('');

  const runAnomalyScan = async (withSync = false) => {
    setScannerLoading(true);
    setScannerError(null);
    try {
      const res = await fetch('/api/m7/anomalies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncSnapshots: withSync,
          syncBars: withSync,
          iterations: 40,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setScanResult(json);
    } catch (err) {
      setScannerError(err instanceof Error ? err.message : '异动扫描失败');
    } finally {
      setScannerLoading(false);
    }
  };

  const loadInstruments = async (q = '', filter: BoardFilter = boardFilter) => {
    try {
      const trimmed = q.trim();
      if (trimmed) {
        setSidebarSearching(true);
        const res = await fetch(
          `/api/terminal/search?q=${encodeURIComponent(trimmed)}&limit=40`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          results: WatchlistInstrument[];
          totalCachedInstruments?: number;
        };
        setInstruments(data.results ?? []);
        if (typeof data.totalCachedInstruments === 'number') {
          setTotalInstrumentsCount(data.totalCachedInstruments);
        }
        return;
      }

      const params = new URLSearchParams();
      if (filter === 'WATCHLIST') {
        params.set('watchlistOnly', '1');
      } else if (filter !== 'ALL') {
        params.set('board', filter);
      }
      const qs = params.toString();
      const res = await fetch(qs ? `/api/terminal/instruments?${qs}` : '/api/terminal/instruments');
      if (!res.ok) return;
      const data = (await res.json()) as {
        instruments: WatchlistInstrument[];
        totalCount?: number;
      };
      setInstruments(data.instruments);
      if (typeof data.totalCount === 'number') {
        setTotalInstrumentsCount(data.totalCount);
      }
    } catch {
      // ignore transient list error
    } finally {
      setSidebarSearching(false);
    }
  };

  const loadPanorama = async () => {
    try {
      const res = await fetch('/api/terminal/panorama');
      if (!res.ok) return;
      const data = (await res.json()) as MarketPanoramaBundle;
      setPanorama(data);
    } catch {
      // ignore transient error
    }
  };

  const loadWorkspaces = async () => {
    try {
      const res = await fetch('/api/terminal/workspaces');
      if (!res.ok) return;
      const data = (await res.json()) as { workspaces?: TerminalWorkspacePreset[] };
      if (data.workspaces) setWorkspaces(data.workspaces);
    } catch {
      // ignore transient error
    }
  };

  const loadCompareSeries = async (
    primarySym: string,
    extraSyms: readonly string[],
    tf: Timeframe,
    adj: AdjustmentType,
  ) => {
    const cleanExtras = extraSyms.filter((s) => s !== primarySym);
    if (cleanExtras.length === 0) {
      setCompareSeries([]);
      return;
    }
    setCompareLoading(true);
    try {
      const list = [primarySym, ...cleanExtras].slice(0, 4);
      const res = await fetch(
        `/api/terminal/compare?symbols=${encodeURIComponent(list.join(','))}&timeframe=${tf}&adjustment=${adj}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { series?: NormalizedCompareSeries[] };
      setCompareSeries(data.series ?? []);
    } catch {
      // ignore transient compare error
    } finally {
      setCompareLoading(false);
    }
  };

  const loadStockDiagnosis = async (sym: string, autoSync = false) => {
    setDiagnosisLoading(true);
    try {
      const res = await fetch(
        `/api/terminal/stock-diagnosis?symbol=${encodeURIComponent(sym)}${autoSync ? '&sync=1' : ''}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { diagnosis?: StockFullDiagnosisSnapshot };
      if (data.diagnosis) setDiagnosis(data.diagnosis);
    } catch {
      // ignore transient diagnosis fetch failure
    } finally {
      setDiagnosisLoading(false);
    }
  };

  const syncMarket = async (sym: string, tf: Timeframe, adj: AdjustmentType) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/terminal/sync?symbol=${encodeURIComponent(sym)}&timeframe=${tf}&adjustment=${adj}`,
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const typed = data as MarketTerminalBundle;
      lastLoadedSymbolRef.current = typed.symbol;
      setBundle(typed);
      setSelectedSymbol(typed.symbol);
      setHoveredDate(null);
      onSymbolChange?.(typed.symbol);
      setReplayIndex(Math.max(0, typed.replayTicks.length - 1));
      setReplaying(false);
      await Promise.all([
        loadInstruments(searchQuery),
        loadPanorama(),
        loadStockDiagnosis(typed.symbol),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '行情同步失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInstruments();
    void loadPanorama();
    void loadWorkspaces();
    const initSym = requestedSymbol || '600519.SH';
    lastLoadedSymbolRef.current = initSym;
    void syncMarket(initSym, 'day', 'QFQ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch multi-symbol comparison when symbols, timeframe, or adjustment change
  useEffect(() => {
    if (compareSymbols.length > 0) {
      void loadCompareSeries(selectedSymbol, compareSymbols, timeframe, adjustment);
    } else {
      setCompareSeries([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSymbol, compareSymbols, timeframe, adjustment]);

  // Respond seamlessly to global activeSymbol changes (from Top Bar, Sidebar, Overview, or any other workspace)
  useEffect(() => {
    if (!requestedSymbol) return;
    if (requestedSymbol !== lastLoadedSymbolRef.current) {
      lastLoadedSymbolRef.current = requestedSymbol;
      void syncMarket(requestedSymbol, timeframe, adjustment);
    } else if (requestNonce > 0) {
      void syncMarket(requestedSymbol, timeframe, adjustment);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestNonce, requestedSymbol]);

  // Debounced server-side broker search & board filter
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadInstruments(searchQuery, boardFilter);
    }, searchQuery.trim() ? 220 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, boardFilter]);

  const handleToggleWatchlist = async (
    sym: string,
    currentInWatchlist: boolean,
    name?: string,
  ) => {
    try {
      const res = await fetch('/api/terminal/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: sym, name, inWatchlist: !currentInWatchlist }),
      });
      if (res.ok) {
        await loadInstruments(searchQuery);
      }
    } catch {
      // ignore
    }
  };

  const handleSyncTushareDirectory = async () => {
    setSyncingDirectory(true);
    setError(null);
    try {
      const res = await fetch('/api/tushare/sync-directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backgroundRetry: false }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      await loadInstruments(searchQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tushare 码表同步失败');
    } finally {
      setSyncingDirectory(false);
    }
  };

  const handleSaveWorkspace = async () => {
    const trimmed = workspaceNameInput.trim() || `${activeInstrument?.name || selectedSymbol} 方案`;
    setSavingWorkspace(true);
    try {
      const res = await fetch('/api/terminal/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          symbol: selectedSymbol,
          timeframe,
          adjustment,
          boardFilter,
          compareSymbols,
          indicators: { ma5: showMa5, ma20: showMa20, ma60: showMa60, boll: showBoll },
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { workspaces?: TerminalWorkspacePreset[] };
        if (data.workspaces) setWorkspaces(data.workspaces);
        setWorkspaceNameInput('');
      }
    } finally {
      setSavingWorkspace(false);
    }
  };

  const handleLoadWorkspace = (ws: TerminalWorkspacePreset) => {
    setTimeframe(ws.timeframe);
    setAdjustment(ws.adjustment);
    const validBoard = BOARD_FILTER_OPTIONS.some((o) => o.id === ws.boardFilter)
      ? (ws.boardFilter as BoardFilter)
      : 'ALL';
    setBoardFilter(validBoard);
    setShowMa5(ws.indicators.ma5);
    setShowMa20(ws.indicators.ma20);
    setShowMa60(ws.indicators.ma60);
    setShowBoll(ws.indicators.boll);
    setCompareSymbols(ws.compareSymbols.filter((s) => s !== ws.symbol));
    setSubView('chart');
    void syncMarket(ws.symbol, ws.timeframe, ws.adjustment);
  };

  const handleDeleteWorkspace = async (id: string) => {
    const res = await fetch(`/api/terminal/workspaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { workspaces?: TerminalWorkspacePreset[] };
      if (data.workspaces) setWorkspaces(data.workspaces);
    }
  };

  const handleAddCompareSymbol = (raw?: string) => {
    const candidate = tryNormalizeAShareSymbol(raw ?? compareInput);
    if (!candidate || candidate === selectedSymbol) return;
    if (!compareSymbols.includes(candidate) && compareSymbols.length < 3) {
      setCompareSymbols((prev) => [...prev, candidate]);
    }
    setCompareInput('');
  };

  // Initialize Lightweight Charts once
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container || subView !== 'chart') return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 390,
      layout: {
        background: { type: ColorType.Solid, color: darkMode ? '#0f172a' : '#ffffff' },
        textColor: darkMode ? '#cbd5e1' : '#334155',
      },
      grid: {
        vertLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
        horzLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
      },
      rightPriceScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0',
      },
      timeScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0',
        timeVisible: false,
      },
      crosshair: {
        mode: 1,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#dc2626',
      downColor: '#16a34a',
      borderVisible: false,
      wickUpColor: '#dc2626',
      wickDownColor: '#16a34a',
    });
    candleSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.08, bottom: 0.26 },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);

    const ma5Series = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      title: 'MA5',
    });
    const ma20Series = chart.addSeries(LineSeries, {
      color: '#0284c7',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      title: 'MA20',
    });
    const ma60Series = chart.addSeries(LineSeries, {
      color: '#8b5cf6',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      title: 'MA60',
    });
    const bollUpper = chart.addSeries(LineSeries, {
      color: '#e11d48',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      title: 'BOLL_UP',
    });
    const bollMid = chart.addSeries(LineSeries, {
      color: '#64748b',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      title: 'BOLL_MID',
    });
    const bollLower = chart.addSeries(LineSeries, {
      color: '#059669',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      title: 'BOLL_LOW',
    });

    const compareLines = COMPARE_PALETTE.map((color) =>
      chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        priceFormat: {
          type: 'custom',
          formatter: (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`,
        },
      }),
    );

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ma5SeriesRef.current = ma5Series;
    ma20SeriesRef.current = ma20Series;
    ma60SeriesRef.current = ma60Series;
    bollUpperRef.current = bollUpper;
    bollMidRef.current = bollMid;
    bollLowerRef.current = bollLower;
    compareSeriesRefs.current = compareLines;
    markersPluginRef.current = markersPlugin;

    // Crosshair hover HUD + bidirectional sync with indicator sub-pane
    chart.subscribeCrosshairMove((param) => {
      if (syncingCrosshairRef.current) return;
      if (!param.time || !param.point) {
        setHoveredDate(null);
        if (subChartRef.current) {
          syncingCrosshairRef.current = true;
          try {
            subChartRef.current.clearCrosshairPosition();
          } catch {
            // ignore
          }
          syncingCrosshairRef.current = false;
        }
        return;
      }
      const dateStr = String(param.time);
      setHoveredDate(dateStr);
      if (subChartRef.current && subLine1SeriesRef.current) {
        syncingCrosshairRef.current = true;
        try {
          subChartRef.current.setCrosshairPosition(0, param.time, subLine1SeriesRef.current);
        } catch {
          // ignore if timestamp outside sub-series warmup
        }
        syncingCrosshairRef.current = false;
      }
    });

    // Time-scale logical range sync from main K-line -> sub-pane
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (syncingRangeRef.current || !range || !subChartRef.current) return;
      syncingRangeRef.current = true;
      try {
        subChartRef.current.timeScale().setVisibleLogicalRange(range);
      } catch {
        // ignore transient range sync error
      }
      syncingRangeRef.current = false;
    });

    const ro = new ResizeObserver((entries) => {
      if (entries[0] && chartRef.current) {
        chartRef.current.applyOptions({ width: entries[0].contentRect.width });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      markersPlugin.detach();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ma5SeriesRef.current = null;
      ma20SeriesRef.current = null;
      ma60SeriesRef.current = null;
      bollUpperRef.current = null;
      bollMidRef.current = null;
      bollLowerRef.current = null;
      compareSeriesRefs.current = [];
      markersPluginRef.current = null;
    };
  }, [subView]);

  // Initialize synchronized indicator sub-chart (MACD / RSI / KDJ)
  useEffect(() => {
    const container = subChartContainerRef.current;
    const inCompareMode = compareSymbols.length > 0 && compareSeries.length > 0;
    if (!container || subView !== 'chart' || subIndicator === 'NONE' || inCompareMode) return;

    const subChart = createChart(container, {
      width: container.clientWidth,
      height: 145,
      layout: {
        background: { type: ColorType.Solid, color: darkMode ? '#0f172a' : '#ffffff' },
        textColor: darkMode ? '#cbd5e1' : '#334155',
      },
      grid: {
        vertLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
        horzLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
      },
      rightPriceScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0',
      },
      timeScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0',
        timeVisible: false,
      },
      crosshair: {
        mode: 1,
      },
    });

    const histSeries = subChart.addSeries(HistogramSeries, {
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const line1 = subChart.addSeries(LineSeries, {
      color: '#0284c7',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    });
    const line2 = subChart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const line3 = subChart.addSeries(LineSeries, {
      color: '#a855f7',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    subChartRef.current = subChart;
    subHistSeriesRef.current = histSeries;
    subLine1SeriesRef.current = line1;
    subLine2SeriesRef.current = line2;
    subLine3SeriesRef.current = line3;

    // Bidirectional range sync from sub-pane -> main K-line
    subChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (syncingRangeRef.current || !range || !chartRef.current) return;
      syncingRangeRef.current = true;
      try {
        chartRef.current.timeScale().setVisibleLogicalRange(range);
      } catch {
        // ignore
      }
      syncingRangeRef.current = false;
    });

    // Bidirectional crosshair sync from sub-pane -> main K-line + HUD
    subChart.subscribeCrosshairMove((param) => {
      if (syncingCrosshairRef.current) return;
      if (!param.time || !param.point) {
        setHoveredDate(null);
        if (chartRef.current) {
          syncingCrosshairRef.current = true;
          try {
            chartRef.current.clearCrosshairPosition();
          } catch {
            // ignore
          }
          syncingCrosshairRef.current = false;
        }
        return;
      }
      const dateStr = String(param.time);
      setHoveredDate(dateStr);
      if (chartRef.current && candleSeriesRef.current) {
        syncingCrosshairRef.current = true;
        try {
          chartRef.current.setCrosshairPosition(0, param.time, candleSeriesRef.current);
        } catch {
          // ignore
        }
        syncingCrosshairRef.current = false;
      }
    });

    const ro = new ResizeObserver((entries) => {
      if (entries[0] && subChartRef.current) {
        subChartRef.current.applyOptions({ width: entries[0].contentRect.width });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      subChart.remove();
      subChartRef.current = null;
      subHistSeriesRef.current = null;
      subLine1SeriesRef.current = null;
      subLine2SeriesRef.current = null;
      subLine3SeriesRef.current = null;
    };
  }, [subView, subIndicator, compareSymbols.length, compareSeries.length]);

  // Sync theme options on both main & sub-pane charts
  useEffect(() => {
    const themeOpts = {
      layout: {
        background: { type: ColorType.Solid, color: darkMode ? '#0f172a' : '#ffffff' },
        textColor: darkMode ? '#cbd5e1' : '#334155',
      },
      grid: {
        vertLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
        horzLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
      },
      rightPriceScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0',
      },
      timeScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0',
      },
    };
    chartRef.current?.applyOptions(themeOpts);
    subChartRef.current?.applyOptions(themeOpts);
  }, [darkMode]);

  // Populate candlestick + indicators OR multi-symbol normalized comparison mode
  useEffect(() => {
    if (!bundle || !candleSeriesRef.current || !volumeSeriesRef.current) return;

    const inCompareMode = compareSymbols.length > 0 && compareSeries.length > 0;

    if (inCompareMode) {
      chartRef.current?.applyOptions({
        localization: {
          priceFormatter: (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`,
        },
      });
      candleSeriesRef.current.setData([]);
      volumeSeriesRef.current.setData([]);
      ma5SeriesRef.current?.setData([]);
      ma20SeriesRef.current?.setData([]);
      ma60SeriesRef.current?.setData([]);
      bollUpperRef.current?.setData([]);
      bollMidRef.current?.setData([]);
      bollLowerRef.current?.setData([]);
      markersPluginRef.current?.setMarkers([]);

      compareSeriesRefs.current.forEach((lineSeries, idx) => {
        const s = compareSeries[idx];
        if (!s) {
          lineSeries.setData([]);
          lineSeries.applyOptions({ title: '' });
          return;
        }
        lineSeries.applyOptions({ title: `${s.name} (${s.symbol})` });
        lineSeries.setData(
          s.points.map((p) => ({
            time: p.time as Time,
            value: p.value,
          })),
        );
      });

      chartRef.current?.timeScale().fitContent();
      return;
    }

    // Standard single-symbol Candlestick + Volume + Indicators mode
    chartRef.current?.applyOptions({
      localization: {
        priceFormatter: (v: number) => v.toFixed(2),
      },
    });
    compareSeriesRefs.current.forEach((lineSeries) => {
      lineSeries.setData([]);
      lineSeries.applyOptions({ title: '' });
    });

    const candleData = bundle.bars.map((b) => ({
      time: b.date as Time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
    }));

    const volumeData = bundle.bars.map((b) => ({
      time: b.date as Time,
      value: b.volumeLots,
      color: b.close >= b.open ? 'rgba(220, 38, 38, 0.45)' : 'rgba(22, 163, 74, 0.45)',
    }));

    candleSeriesRef.current.setData(candleData);
    volumeSeriesRef.current.setData(volumeData);

    ma5SeriesRef.current?.setData(showMa5 ? computeSmaPoints(bundle.bars, 5) : []);
    ma20SeriesRef.current?.setData(showMa20 ? computeSmaPoints(bundle.bars, 20) : []);
    ma60SeriesRef.current?.setData(showMa60 ? computeSmaPoints(bundle.bars, 60) : []);

    if (showBoll) {
      const boll = computeBollingerBands(bundle.bars, 20, 2);
      bollUpperRef.current?.setData(boll.map((p) => ({ time: p.time as Time, value: p.upper })));
      bollMidRef.current?.setData(boll.map((p) => ({ time: p.time as Time, value: p.middle })));
      bollLowerRef.current?.setData(boll.map((p) => ({ time: p.time as Time, value: p.lower })));
    } else {
      bollUpperRef.current?.setData([]);
      bollMidRef.current?.setData([]);
      bollLowerRef.current?.setData([]);
    }

    // Map CNINFO announcement disclosure dates to trading bar dates
    if (markersPluginRef.current && bundle.bars.length > 0) {
      const barDateSet = new Set(bundle.bars.map((b) => b.date));
      const markers: SeriesMarker<Time>[] = [];
      const seenDates = new Set<string>();
      for (const ann of bundle.announcements) {
        const d = ann.disclosedTime.slice(0, 10);
        if (barDateSet.has(d) && !seenDates.has(d)) {
          seenDates.add(d);
          markers.push({
            time: d as Time,
            position: 'aboveBar',
            color: '#0284c7',
            shape: 'arrowDown',
            text: '公告',
          });
        }
      }
      markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      markersPluginRef.current.setMarkers(markers);
    }

    // Populate synchronized lower indicator sub-chart
    if (subChartRef.current && subIndicator !== 'NONE') {
      if (subIndicator === 'MACD') {
        const macd = computeMacdSeries(bundle.bars);
        subHistSeriesRef.current?.setData(
          macd.map((m) => ({
            time: m.time as Time,
            value: m.hist,
            color: m.hist >= 0 ? 'rgba(220, 38, 38, 0.55)' : 'rgba(22, 163, 74, 0.55)',
          })),
        );
        subLine1SeriesRef.current?.applyOptions({ title: 'DIF', color: '#0284c7' });
        subLine1SeriesRef.current?.setData(macd.map((m) => ({ time: m.time as Time, value: m.dif })));
        subLine2SeriesRef.current?.applyOptions({ title: 'DEA', color: '#f59e0b' });
        subLine2SeriesRef.current?.setData(macd.map((m) => ({ time: m.time as Time, value: m.dea })));
        subLine3SeriesRef.current?.setData([]);
      } else if (subIndicator === 'RSI') {
        const rsi = computeRsiSeries(bundle.bars, 14);
        subHistSeriesRef.current?.setData([]);
        subLine1SeriesRef.current?.applyOptions({ title: 'RSI14', color: '#8b5cf6' });
        subLine1SeriesRef.current?.setData(rsi.map((r) => ({ time: r.time as Time, value: r.value })));
        subLine2SeriesRef.current?.applyOptions({ title: '超买70', color: '#e11d48' });
        subLine2SeriesRef.current?.setData(rsi.map((r) => ({ time: r.time as Time, value: 70 })));
        subLine3SeriesRef.current?.applyOptions({ title: '超卖30', color: '#16a34a' });
        subLine3SeriesRef.current?.setData(rsi.map((r) => ({ time: r.time as Time, value: 30 })));
      } else if (subIndicator === 'KDJ') {
        const kdj = computeKdjSeries(bundle.bars, 9);
        subHistSeriesRef.current?.setData([]);
        subLine1SeriesRef.current?.applyOptions({ title: 'K', color: '#0284c7' });
        subLine1SeriesRef.current?.setData(kdj.map((k) => ({ time: k.time as Time, value: k.k })));
        subLine2SeriesRef.current?.applyOptions({ title: 'D', color: '#f59e0b' });
        subLine2SeriesRef.current?.setData(kdj.map((k) => ({ time: k.time as Time, value: k.d })));
        subLine3SeriesRef.current?.applyOptions({ title: 'J', color: '#a855f7' });
        subLine3SeriesRef.current?.setData(kdj.map((k) => ({ time: k.time as Time, value: k.j })));
      }
    }

    // Apply active zoom preset symmetrically to both main chart and sub-pane
    const barsPerMonth = timeframe === 'month' ? 1 : timeframe === 'week' ? 4.3 : 22;
    if (zoomPreset === 'ALL' || bundle.bars.length <= 10) {
      chartRef.current?.timeScale().fitContent();
      subChartRef.current?.timeScale().fitContent();
    } else {
      const range = computeZoomLogicalRange(bundle.bars.length, zoomPreset, barsPerMonth);
      syncingRangeRef.current = true;
      try {
        chartRef.current?.timeScale().setVisibleLogicalRange(range);
        subChartRef.current?.timeScale().setVisibleLogicalRange(range);
      } catch {
        chartRef.current?.timeScale().fitContent();
      }
      syncingRangeRef.current = false;
    }
  }, [bundle, subView, showMa5, showMa20, showMa60, showBoll, compareSymbols, compareSeries, subIndicator, zoomPreset, timeframe]);

  // Precompute indicator lookup maps for O(1) hover crosshair HUD readout
  const chartLookup = useMemo(() => {
    const bars = bundle?.bars ?? [];
    const barIndexByDate = new Map<string, number>();
    bars.forEach((b, idx) => barIndexByDate.set(b.date, idx));

    const ma5Map = new Map(computeSmaPoints(bars, 5).map((p) => [String(p.time), p.value]));
    const ma20Map = new Map(computeSmaPoints(bars, 20).map((p) => [String(p.time), p.value]));
    const ma60Map = new Map(computeSmaPoints(bars, 60).map((p) => [String(p.time), p.value]));
    const bollMap = new Map(computeBollingerBands(bars, 20, 2).map((p) => [p.time, p]));
    const macdMap = new Map(computeMacdSeries(bars).map((p) => [p.time, p]));
    const rsiMap = new Map(computeRsiSeries(bars, 14).map((p) => [p.time, p.value]));
    const kdjMap = new Map(computeKdjSeries(bars, 9).map((p) => [p.time, p]));
    const annMap = new Map<string, string>();
    for (const ann of bundle?.announcements ?? []) {
      const d = ann.disclosedTime.slice(0, 10);
      if (!annMap.has(d)) annMap.set(d, ann.title);
    }
    return { bars, barIndexByDate, ma5Map, ma20Map, ma60Map, bollMap, macdMap, rsiMap, kdjMap, annMap };
  }, [bundle]);

  const activeHudBar = useMemo(() => {
    const { bars, barIndexByDate } = chartLookup;
    if (bars.length === 0) return null;
    const idx =
      hoveredDate !== null && barIndexByDate.has(hoveredDate)
        ? barIndexByDate.get(hoveredDate)!
        : bars.length - 1;
    const bar = bars[idx];
    const prev = idx > 0 ? bars[idx - 1] : null;
    const chgPct = prev && prev.close > 0 ? ((bar.close - prev.close) / prev.close) * 100 : null;
    const ampPct = prev && prev.close > 0 ? ((bar.high - bar.low) / prev.close) * 100 : null;
    return {
      bar,
      isHovered: hoveredDate !== null && barIndexByDate.has(hoveredDate),
      chgPct,
      ampPct,
      ma5: chartLookup.ma5Map.get(bar.date) ?? null,
      ma20: chartLookup.ma20Map.get(bar.date) ?? null,
      ma60: chartLookup.ma60Map.get(bar.date) ?? null,
      boll: chartLookup.bollMap.get(bar.date) ?? null,
      macd: chartLookup.macdMap.get(bar.date) ?? null,
      rsi14: chartLookup.rsiMap.get(bar.date) ?? null,
      kdj: chartLookup.kdjMap.get(bar.date) ?? null,
      announcementTitle: chartLookup.annMap.get(bar.date) ?? null,
    };
  }, [chartLookup, hoveredDate]);

  const applyZoomPreset = (preset: ChartZoomPreset) => {
    setZoomPreset(preset);
    if (!bundle || bundle.bars.length === 0) return;
    const barsPerMonth = timeframe === 'month' ? 1 : timeframe === 'week' ? 4.3 : 22;
    if (preset === 'ALL') {
      chartRef.current?.timeScale().fitContent();
      subChartRef.current?.timeScale().fitContent();
      return;
    }
    const range = computeZoomLogicalRange(bundle.bars.length, preset, barsPerMonth);
    syncingRangeRef.current = true;
    try {
      chartRef.current?.timeScale().setVisibleLogicalRange(range);
      subChartRef.current?.timeScale().setVisibleLogicalRange(range);
    } catch {
      chartRef.current?.timeScale().fitContent();
    }
    syncingRangeRef.current = false;
  };

  // Replay timer
  useEffect(() => {
    if (!replaying || !bundle || bundle.replayTicks.length === 0) return;
    const timer = setInterval(() => {
      setReplayIndex((prev) => {
        if (prev + 1 >= bundle.replayTicks.length) {
          setReplaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 800);
    return () => clearInterval(timer);
  }, [replaying, bundle]);

  const filteredInstruments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return instruments;
    // Server already ranked Smartbox + SQLite matches; return directly or keep safe order
    return instruments;
  }, [instruments, searchQuery]);

  const activeInstrument = bundle?.instrument ?? instruments.find((i) => i.symbol === selectedSymbol);
  const snap = bundle?.snapshot;
  const dailyBasic = bundle?.dailyBasic ?? null;
  const activeReplayTick =
    bundle && bundle.replayTicks.length > 0
      ? bundle.replayTicks[Math.min(replayIndex, bundle.replayTicks.length - 1)]
      : null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
            真实行情终端 · SQLite 本地持久化 · 市场状态：{sessionLabel || 'Asia/Shanghai'}
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            A 股行情终端与市场回放工作区
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StockSearchBar
            className="w-full sm:w-80"
            selectedSymbol={selectedSymbol}
            ariaLabel="搜索任意 A 股并查看行情与 K 线"
            placeholder="搜代码 / 名称 / 拼音 (如 海康威视、002415、byd)"
            onSelectSymbol={(sym) => void syncMarket(sym, timeframe, adjustment)}
            onWatchlistChanged={() => void loadInstruments(searchQuery)}
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void syncMarket(selectedSymbol, timeframe, adjustment)}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 sm:min-h-0 sm:w-auto"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{loading ? '同步中...' : '同步真实行情'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {bundle?.failoverUsed && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>故障切换记录：{bundle.failoverReason}</span>
        </div>
      )}

      {/* Workspace Presets Toolbar */}
      <section
        aria-label="终端工作区预设"
        className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-4 sm:py-2.5 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-slate-700 dark:text-slate-300">工作区预设：</span>
          {workspaces.length === 0 ? (
            <span className="text-slate-400 dark:text-slate-500">暂无已保存方案</span>
          ) : (
            workspaces.map((ws) => (
              <div
                key={ws.id}
                className="inline-flex items-center rounded border border-slate-200 bg-slate-50 text-xs dark:border-slate-700 dark:bg-slate-800/80"
              >
                <button
                  type="button"
                  onClick={() => handleLoadWorkspace(ws)}
                  className="min-h-[36px] px-2.5 py-1 font-medium text-slate-700 hover:text-sky-700 dark:text-slate-200 dark:hover:text-sky-300 sm:min-h-0"
                  title={`${ws.symbol} · ${ws.timeframe} · ${ws.adjustment}`}
                >
                  {ws.name}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteWorkspace(ws.id)}
                  aria-label={`删除工作区 ${ws.name}`}
                  className="min-h-[36px] border-l border-slate-200 px-2 py-1 text-slate-400 hover:text-rose-600 dark:border-slate-700 dark:hover:text-rose-400 sm:min-h-0 sm:px-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="flex w-full items-center gap-2 lg:w-auto">
          <label htmlFor="workspace-name-input" className="sr-only">
            工作区名称
          </label>
          <input
            id="workspace-name-input"
            type="text"
            value={workspaceNameInput}
            onChange={(e) => setWorkspaceNameInput(e.target.value)}
            placeholder="输入方案名称（如 茅台周线复权）..."
            className="min-h-[38px] min-w-0 flex-1 rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:min-h-0 sm:w-48 sm:flex-none sm:py-1 sm:text-xs"
          />
          <button
            type="button"
            disabled={savingWorkspace}
            onClick={() => void handleSaveWorkspace()}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:px-2.5 sm:py-1"
          >
            <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savingWorkspace ? '保存中...' : '保存当前布局'}</span>
          </button>
        </div>
      </section>

      {/* Major A-Share Indices Panorama */}
      {panorama && panorama.indices.length > 0 && (
        <section aria-label="A 股主要指数全景">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {panorama.indices.map((idx) => {
              const isSelectedIdx = selectedSymbol === idx.symbol;
              const isUp = (idx.changePct ?? 0) >= 0;
              return (
                <button
                  key={idx.symbol}
                  type="button"
                  onClick={() => {
                    setSubView('chart');
                    void syncMarket(idx.symbol, timeframe, adjustment);
                  }}
                  className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    isSelectedIdx
                      ? 'border-sky-500 bg-sky-50/50 dark:border-sky-500 dark:bg-sky-950/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {idx.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      {idx.symbol}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {idx.lastPrice !== null ? idx.lastPrice.toFixed(2) : 'UNAVAILABLE'}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        idx.changePct === null
                          ? 'text-slate-400'
                          : isUp
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {idx.changePct !== null
                        ? `${idx.changePct >= 0 ? '+' : ''}${idx.changePct.toFixed(2)}%`
                        : 'UNAVAILABLE'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Cached Market Breadth, Limit-Up/Down Counts & Tushare Industry Breakdown */}
      {panorama?.breadth && (
        <section
          aria-label="已缓存证券池市场宽度与行业分布"
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                证券池实测市场宽度
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                已缓存 {panorama.breadth.cachedWithQuote} / {panorama.breadth.totalUniverse} 标的
                {panorama.breadth.missingQuoteCount > 0
                  ? `（缺价 ${panorama.breadth.missingQuoteCount} 只未参与）`
                  : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono text-xs tabular-nums">
              <span className="text-rose-600 dark:text-rose-400">
                上涨 {panorama.breadth.advancingCount}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                下跌 {panorama.breadth.decliningCount}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                平盘 {panorama.breadth.flatCount}
              </span>
              <span className="text-rose-700 dark:text-rose-300">
                触及涨停 {panorama.breadth.boardLimitUpCount}
              </span>
              <span className="text-emerald-700 dark:text-emerald-300">
                触及跌停 {panorama.breadth.boardLimitDownCount}
              </span>
              <span className="text-slate-700 dark:text-slate-300">
                实测成交额{' '}
                {panorama.breadth.totalCachedTurnoverCny > 0
                  ? `${(panorama.breadth.totalCachedTurnoverCny / 1e8).toFixed(2)}亿`
                  : 'UNAVAILABLE'}
              </span>
              <span className="text-slate-700 dark:text-slate-300">
                均涨跌{' '}
                {panorama.breadth.avgChangePct !== null
                  ? `${panorama.breadth.avgChangePct >= 0 ? '+' : ''}${panorama.breadth.avgChangePct.toFixed(2)}%`
                  : 'UNAVAILABLE'}
              </span>
              <span className="text-slate-600 dark:text-slate-400">
                中位数{' '}
                {panorama.breadth.medianChangePct !== null
                  ? `${panorama.breadth.medianChangePct >= 0 ? '+' : ''}${panorama.breadth.medianChangePct.toFixed(2)}%`
                  : 'UNAVAILABLE'}
              </span>
              {panorama.industryBreakdown.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowIndustryStrip((v) => !v)}
                  className="inline-flex items-center gap-1 font-sans text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                >
                  <span>行业分布 ({panorama.industryBreakdown.length})</span>
                  {showIndustryStrip ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>

          {panorama.breadth.cachedWithQuote > 0 && (
            <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                style={{
                  width: `${(panorama.breadth.advancingCount / panorama.breadth.cachedWithQuote) * 100}%`,
                }}
                className="bg-rose-500"
                title={`上涨 ${panorama.breadth.advancingCount}`}
              />
              <div
                style={{
                  width: `${(panorama.breadth.flatCount / panorama.breadth.cachedWithQuote) * 100}%`,
                }}
                className="bg-slate-400"
                title={`平盘 ${panorama.breadth.flatCount}`}
              />
              <div
                style={{
                  width: `${(panorama.breadth.decliningCount / panorama.breadth.cachedWithQuote) * 100}%`,
                }}
                className="bg-emerald-500"
                title={`下跌 ${panorama.breadth.decliningCount}`}
              />
            </div>
          )}

          {showIndustryStrip && panorama.industryBreakdown.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>已缓存标的行业热力分布（点击行业直达大盘与板块深拆）</span>
                <span>来源：{panorama.industryBreakdown[0]?.industrySource ?? 'Tushare 行业分类'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {panorama.industryBreakdown.map((item) => {
                  const pct = item.avgChangePct;
                  const toneClass =
                    pct === null
                      ? 'border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60'
                      : pct >= 1.5
                        ? 'border-rose-300 bg-rose-50/90 hover:border-rose-400 dark:border-rose-900/70 dark:bg-rose-950/45'
                        : pct > 0
                          ? 'border-rose-200/80 bg-rose-50/45 hover:border-rose-300 dark:border-rose-900/40 dark:bg-rose-950/20'
                          : pct <= -1.5
                            ? 'border-emerald-300 bg-emerald-50/90 hover:border-emerald-400 dark:border-emerald-900/70 dark:bg-emerald-950/45'
                            : 'border-emerald-200/80 bg-emerald-50/45 hover:border-emerald-300 dark:border-emerald-900/40 dark:bg-emerald-950/20';
                  return (
                    <button
                      key={item.industry}
                      type="button"
                      onClick={() => onNavigateToMarketSector?.(item.industry)}
                      title={`${item.industry}｜覆盖 ${item.cachedWithQuote}/${item.totalInstruments} 只｜涨 ${item.advancingCount} / 跌 ${item.decliningCount}｜点击进入板块深拆`}
                      className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left text-xs transition-colors ${toneClass}`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {item.industry}
                        </div>
                        <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                          {item.cachedWithQuote}/{item.totalInstruments}只 · ↑{item.advancingCount} ↓{item.decliningCount}
                        </div>
                      </div>
                      <div
                        className={`shrink-0 font-mono text-xs font-semibold tabular-nums ${
                          pct === null
                            ? 'text-slate-400'
                            : pct >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {pct !== null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '--'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-12">
        {/* Watchlist & Universe Panel (placed below K-line on small screens so chart is visible immediately) */}
        <aside className="order-2 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 xl:order-1 xl:col-span-3">
          <div className="border-b border-slate-200 p-3.5 dark:border-slate-800 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                全市场检索与自选股
              </h2>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {totalInstrumentsCount !== null
                  ? `总索引 ${totalInstrumentsCount} 只`
                  : `${instruments.length} 标的`}
              </span>
            </div>
            <label htmlFor="watchlist-filter" className="sr-only">
              全市场模糊搜索代码、名称或拼音
            </label>
            <input
              id="watchlist-filter"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜代码 / 中文名称 / 拼音首字母..."
              className="mt-3 min-h-[40px] w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:min-h-0 sm:py-1.5 sm:text-xs"
            />
            {!searchQuery.trim() && (
              <div
                className="no-scrollbar mt-2.5 flex flex-nowrap gap-1.5 overflow-x-auto sm:flex-wrap sm:gap-1"
                role="group"
                aria-label="按板块或自选股筛选列表"
              >
                {BOARD_FILTER_OPTIONS.map((opt) => {
                  const active = boardFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBoardFilter(opt.id)}
                      className={`min-h-[34px] shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[11px] ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
            {tushareConfigured && (
              <button
                type="button"
                disabled={syncingDirectory}
                onClick={() => void handleSyncTushareDirectory()}
                className="mt-2 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:py-1 sm:text-[11px]"
              >
                <RefreshCw
                  className={`h-3 w-3 ${syncingDirectory ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{syncingDirectory ? '同步 Tushare 码表中...' : '同步 Tushare 全市场 A 股码表'}</span>
              </button>
            )}
          </div>

          <div className="max-h-[400px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800 xl:max-h-[620px]">
            {sidebarSearching && (
              <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                正在检索全 A 股实时码表...
              </div>
            )}
            {filteredInstruments.map((inst) => {
              const isSelected = inst.symbol === selectedSymbol;
              return (
                <div
                  key={inst.symbol}
                  className={`flex items-center justify-between gap-2 px-4 py-2.5 transition-colors ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800/80'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void syncMarket(inst.symbol, timeframe, adjustment)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {inst.name}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {inst.symbol}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {inst.industry && inst.industry !== '待分类'
                        ? `${inst.industry} · ${inst.board}`
                        : inst.board}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {inst.latestPrice !== null ? inst.latestPrice.toFixed(2) : '-'}
                      </div>
                      {inst.changePct !== null && (
                        <div
                          className={
                            inst.changePct >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {inst.changePct >= 0 ? `+${inst.changePct.toFixed(2)}%` : `${inst.changePct.toFixed(2)}%`}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleWatchlist(inst.symbol, inst.inWatchlist, inst.name)}
                      aria-label={
                        inst.inWatchlist ? `将 ${inst.name} 移出自选` : `将 ${inst.name} 加入自选`
                      }
                      className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-amber-500 dark:hover:bg-slate-700"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          inst.inWatchlist ? 'fill-amber-400 text-amber-500' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Main Chart + Replay + Announcements */}
        <div className="order-1 space-y-4 sm:space-y-6 xl:order-2 xl:col-span-9">
          {/* Quote Strip */}
          <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    {selectedSymbol}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeInstrument?.board ?? 'A 股'}</span>
                  {activeInstrument?.industry && activeInstrument.industry !== '待分类' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeInstrument.industry}（Tushare 行业分类）</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    最小买单 {bundle?.priceLimits?.lotSize ?? 100}股
                  </span>
                  {activeInstrument?.listDate && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">上市 {activeInstrument.listDate}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{snap?.source ?? '数据源未同步'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{snap?.origin ?? 'UNAVAILABLE'}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline gap-3 sm:gap-4">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
                    {snap?.name || activeInstrument?.name || selectedSymbol}
                  </h2>
                  <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {snap?.lastPrice !== null && snap?.lastPrice !== undefined
                      ? `¥${snap.lastPrice.toFixed(2)}`
                      : 'UNAVAILABLE'}
                  </span>
                  {snap?.changePct !== null && snap?.changePct !== undefined && (
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        snap.changePct >= 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {snap.changePct >= 0
                        ? `涨 +${snap.changePct.toFixed(2)}%`
                        : `跌 ${snap.changePct.toFixed(2)}%`}
                    </span>
                  )}
                  {(onNavigateToStockResearch || onNavigateToIntelligence || onNavigateToMarketSector || onNavigateToQuant) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {onNavigateToStockResearch && (
                        <button
                          type="button"
                          onClick={() => onNavigateToStockResearch(selectedSymbol)}
                          className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-500 sm:min-h-0"
                        >
                          个股深研盘口 →
                        </button>
                      )}
                      {onNavigateToMarketSector && activeInstrument?.industry && activeInstrument.industry !== '未分类' && (
                        <button
                          type="button"
                          onClick={() => onNavigateToMarketSector(activeInstrument.industry)}
                          className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-500 sm:min-h-0"
                        >
                          板块分析 ({activeInstrument.industry}) →
                        </button>
                      )}
                      {onNavigateToIntelligence && (
                        <button
                          type="button"
                          onClick={() =>
                            onNavigateToIntelligence({
                              symbol: selectedSymbol,
                              name: snap?.name || activeInstrument?.name || selectedSymbol,
                              timeframe,
                              adjustment,
                              dataTimestamp: snap?.eventTime ?? undefined,
                              lastPrice: snap?.lastPrice ?? null,
                              changePct: snap?.changePct ?? null,
                              peTtm: dailyBasic?.peTtm ?? null,
                              pb: dailyBasic?.pb ?? null,
                              turnoverRatePct: dailyBasic?.turnoverRatePct ?? null,
                              barCount: bundle?.bars.length ?? 0,
                            })
                          }
                          className="min-h-[36px] rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60 sm:min-h-0"
                        >
                          DeepSeek 研判 →
                        </button>
                      )}
                      {onNavigateToQuant && (
                        <button
                          type="button"
                          onClick={() => onNavigateToQuant(selectedSymbol)}
                          className="min-h-[36px] rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0"
                        >
                          三表 DCF 估值 →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
                  {(['day', 'week', 'month'] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => {
                        setTimeframe(tf);
                        void syncMarket(selectedSymbol, tf, adjustment);
                      }}
                      className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1 ${
                        timeframe === tf
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {tf === 'day' ? '日线' : tf === 'week' ? '周线' : '月线'}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
                  {(['QFQ', 'NONE'] as const).map((adj) => (
                    <button
                      key={adj}
                      type="button"
                      onClick={() => {
                        setAdjustment(adj);
                        void syncMarket(selectedSymbol, timeframe, adj);
                      }}
                      className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1 ${
                        adjustment === adj
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {adj === 'QFQ' ? '前复权' : '不复权'}
                    </button>
                  ))}
                </div>

                <div className="no-scrollbar flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-950 sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSubView('chart')}
                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1 ${
                      subView === 'chart'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    K 线与公告
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSubView('diagnosis');
                      if (!diagnosis || diagnosis.symbol !== selectedSymbol) {
                        void loadStockDiagnosis(selectedSymbol, true);
                      }
                    }}
                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1 ${
                      subView === 'diagnosis'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    全维诊断与前瞻
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubView('replay')}
                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1 ${
                      subView === 'replay'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    回放与延迟质量
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSubView('scanner');
                      if (!scanResult) void runAnomalyScan(false);
                    }}
                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1 ${
                      subView === 'scanner'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    全市场异动与延迟压测
                  </button>
                </div>
              </div>
            </div>

            {/* Broker-grade Snapshot & Daily Valuation Tape */}
            <div className="mt-4 border-t border-slate-100 pt-3.5 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">今开</div>
                  <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {snap?.openPrice !== null && snap?.openPrice !== undefined ? snap.openPrice.toFixed(2) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">昨收</div>
                  <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {snap?.prevClose !== null && snap?.prevClose !== undefined ? snap.prevClose.toFixed(2) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">最高</div>
                  <div className="mt-0.5 font-mono font-medium tabular-nums text-rose-600 dark:text-rose-400">
                    {snap?.highPrice !== null && snap?.highPrice !== undefined ? snap.highPrice.toFixed(2) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">最低</div>
                  <div className="mt-0.5 font-mono font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                    {snap?.lowPrice !== null && snap?.lowPrice !== undefined ? snap.lowPrice.toFixed(2) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">成交量(万手)</div>
                  <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {snap?.volumeLots !== null && snap?.volumeLots !== undefined
                      ? (snap.volumeLots / 10000).toFixed(2)
                      : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">成交额(亿)</div>
                  <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {snap?.turnoverCny !== null && snap?.turnoverCny !== undefined
                      ? (snap.turnoverCny / 1e8).toFixed(2)
                      : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">买一 / 卖一</div>
                  <div className="mt-0.5 whitespace-nowrap font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {snap?.bid1 !== null && snap?.bid1 !== undefined ? snap.bid1.toFixed(2) : '--'}
                    {' / '}
                    {snap?.ask1 !== null && snap?.ask1 !== undefined ? snap.ask1.toFixed(2) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    涨停 / 跌停 (
                    {bundle?.priceLimits
                      ? `±${bundle.priceLimits.limitRatioPct}%${
                          activeInstrument?.stStatus && activeInstrument.stStatus !== 'NORMAL' ? ' ST' : ''
                        }`
                      : '规则'}
                    )
                  </div>
                  <div className="mt-0.5 whitespace-nowrap font-mono font-medium tabular-nums">
                    <span className="text-rose-600 dark:text-rose-400">
                      {bundle?.priceLimits?.upperLimitPrice !== null &&
                      bundle?.priceLimits?.upperLimitPrice !== undefined
                        ? bundle.priceLimits.upperLimitPrice.toFixed(2)
                        : '--'}
                    </span>
                    <span className="text-slate-400"> / </span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {bundle?.priceLimits?.lowerLimitPrice !== null &&
                      bundle?.priceLimits?.lowerLimitPrice !== undefined
                        ? bundle.priceLimits.lowerLimitPrice.toFixed(2)
                        : '--'}
                    </span>
                  </div>
                </div>
              </div>

              {dailyBasic ? (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-4">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">PE(TTM)</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.peTtm !== null ? dailyBasic.peTtm.toFixed(2) : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">PB(市净率)</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.pb !== null ? dailyBasic.pb.toFixed(2) : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">换手率</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.turnoverRatePct !== null
                          ? `${dailyBasic.turnoverRatePct.toFixed(2)}%`
                          : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">量比</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.volumeRatio !== null ? dailyBasic.volumeRatio.toFixed(2) : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">股息率(TTM)</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.dvTtmPct !== null ? `${dailyBasic.dvTtmPct.toFixed(2)}%` : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">总市值(亿)</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.totalMvCny !== null
                          ? (dailyBasic.totalMvCny / 1e8).toFixed(2)
                          : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">流通市值(亿)</div>
                      <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {dailyBasic.circMvCny !== null
                          ? (dailyBasic.circMvCny / 1e8).toFixed(2)
                          : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">日频基本面</div>
                      <div className="mt-0.5 font-mono text-[10px] leading-tight text-emerald-700 dark:text-emerald-400">
                        {dailyBasic.tradeDate} · {dailyBasic.origin}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-2.5 text-[11px] text-slate-400 dark:text-slate-500">
                  日频估值与换手率指标：{selectedSymbol === '000001.SH' || selectedSymbol.startsWith('399') ? '指数无个股估值指标' : 'UNAVAILABLE（未同步或受积分/频率限制）'}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 pt-2.5 font-mono text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                <span>数据层级：L1 公开快照（Snapshot）</span>
                <span aria-hidden="true">·</span>
                <span>逐笔成交 / L2 五档深度：UNAVAILABLE（未接入券商 L2 权限）</span>
                <span aria-hidden="true">·</span>
                <span>源时间 {snap?.eventTime ?? '--'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  接收时间 {snap?.receivedTime ? snap.receivedTime.slice(0, 19).replace('T', ' ') : '--'}
                </span>
                <span aria-hidden="true">·</span>
                <span>延迟 {snap ? `${snap.latencyMs}ms` : '--'}</span>
              </div>

              {/* Compact 1-line Inline Technical & Dual-Feedback Predictive Strip */}
              {diagnosis && diagnosis.symbol === selectedSymbol && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    <span>
                      五维评分{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {diagnosis.compositeScore ?? '--'}
                      </strong>
                    </span>
                    <span className="font-sans text-slate-600 dark:text-slate-400">
                      {diagnosis.technicals?.trendRegime ?? '样本待补齐'}
                    </span>
                    <span>MACD {diagnosis.technicals?.macdSignal ?? '--'}</span>
                    <span>
                      RSI14{' '}
                      {diagnosis.technicals?.rsi14 !== null && diagnosis.technicals?.rsi14 !== undefined
                        ? diagnosis.technicals.rsi14.toFixed(1)
                        : '--'}
                    </span>
                    <span>
                      较20日均筹{' '}
                      {diagnosis.technicals?.priceVsVwap20Pct !== null &&
                      diagnosis.technicals?.priceVsVwap20Pct !== undefined
                        ? `${diagnosis.technicals.priceVsVwap20Pct >= 0 ? '+' : ''}${diagnosis.technicals.priceVsVwap20Pct.toFixed(2)}%`
                        : '--'}
                    </span>
                    <span className="font-sans">
                      板块 {diagnosis.sectorStanding.industry} ({diagnosis.sectorStanding.sectorTier})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {subView !== 'diagnosis' && (
                      <button
                        type="button"
                        onClick={() => setSubView('diagnosis')}
                        className="font-medium text-sky-700 hover:underline dark:text-sky-400"
                      >
                        展开全维前瞻 →
                      </button>
                    )}
                    {onNavigateToStockForecast && (
                      <button
                        type="button"
                        onClick={() => onNavigateToStockForecast(selectedSymbol)}
                        className="font-medium text-slate-700 hover:underline dark:text-slate-300"
                      >
                        DeepSeek 360° →
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {subView === 'diagnosis' ? (
            <StockPredictiveCockpit
              diagnosis={diagnosis}
              loading={diagnosisLoading}
              onRefresh={() => void loadStockDiagnosis(selectedSymbol, true)}
              onNavigateToStockForecast={onNavigateToStockForecast}
              onNavigateToQuant={onNavigateToQuant}
              onNavigateToMarketSector={onNavigateToMarketSector}
            />
          ) : subView === 'chart' ? (
            <>
              <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono tabular-nums">
                      {compareSymbols.length > 0 && compareSeries.length > 0
                        ? `归一化涨跌幅对比（基期 = 0%，${timeframe} · ${adjustment}）`
                        : `已缓存 ${bundle?.bars.length ?? 0} 根真实 K 线（${bundle?.adjustment ?? adjustment}）${
                            snap?.eventTime ? ` · 行情时间 ${snap.eventTime}` : ''
                          }`}
                    </span>

                    {compareSymbols.length === 0 && (
                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="均线与布林带叠加指标">
                        <button
                          type="button"
                          aria-pressed={showMa5}
                          onClick={() => setShowMa5((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            showMa5
                              ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-block h-0.5 w-3 bg-amber-500" />
                          <span>MA5</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={showMa20}
                          onClick={() => setShowMa20((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            showMa20
                              ? 'border-sky-400 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-block h-0.5 w-3 bg-sky-500" />
                          <span>MA20</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={showMa60}
                          onClick={() => setShowMa60((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            showMa60
                              ? 'border-violet-400 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-300'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-block h-0.5 w-3 bg-violet-500" />
                          <span>MA60</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={showBoll}
                          onClick={() => setShowBoll((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            showBoll
                              ? 'border-fuchsia-400 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-700 dark:bg-fuchsia-950/40 dark:text-fuchsia-300'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-block h-0.5 w-3 bg-fuchsia-500" />
                          <span>BOLL(20,2)</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <a
                    href="https://www.tradingview.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                  >
                    Charts powered by TradingView Lightweight Charts
                  </a>
                </div>

                {/* Multi-Symbol Normalized Comparison Controls */}
                <div className="mb-3 flex flex-col gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                      <GitCompareArrows className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>多标的叠加对比(最多4只)：</span>
                    </span>
                    <label htmlFor="compare-symbol-input" className="sr-only">
                      输入对比股票代码
                    </label>
                    <input
                      id="compare-symbol-input"
                      type="text"
                      value={compareInput}
                      onChange={(e) => setCompareInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCompareSymbol();
                        }
                      }}
                      placeholder="代码如 000001.SH"
                      className="w-32 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={compareLoading || compareSymbols.length >= 3}
                      onClick={() => handleAddCompareSymbol()}
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      + 添加对比
                    </button>
                    {selectedSymbol !== '000001.SH' && !compareSymbols.includes('000001.SH') && (
                      <button
                        type="button"
                        disabled={compareLoading || compareSymbols.length >= 3}
                        onClick={() => handleAddCompareSymbol('000001.SH')}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        + 对比上证指数
                      </button>
                    )}
                    {compareSymbols.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCompareSymbols([])}
                        className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                      >
                        退出对比
                      </button>
                    )}
                  </div>

                  {compareSeries.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                      {compareSeries.map((s, idx) => (
                        <div key={s.symbol} className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block h-0.5 w-3"
                            style={{ backgroundColor: COMPARE_PALETTE[idx % COMPARE_PALETTE.length] }}
                          />
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {s.name}
                          </span>
                          <span
                            className={
                              s.latestPctChange >= 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {s.latestPctChange >= 0 ? `+${s.latestPctChange.toFixed(2)}%` : `${s.latestPctChange.toFixed(2)}%`}
                          </span>
                          {s.symbol !== selectedSymbol && (
                            <button
                              type="button"
                              aria-label={`移除对比 ${s.symbol}`}
                              onClick={() =>
                                setCompareSymbols((prev) => prev.filter((item) => item !== s.symbol))
                              }
                              className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Time-Range Zoom Presets + Aligned Sub-Pane Indicator Switcher */}
                {compareSymbols.length === 0 && (
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="K 线时间周期快捷缩放">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        视野缩放：
                      </span>
                      {(
                        [
                          { id: '1M', label: '近1月' },
                          { id: '3M', label: '近3月' },
                          { id: '6M', label: '近6月' },
                          { id: '1Y', label: '近1年' },
                          { id: 'ALL', label: '全部' },
                        ] as const
                      ).map((z) => (
                        <button
                          key={z.id}
                          type="button"
                          onClick={() => applyZoomPreset(z.id)}
                          className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            zoomPreset === z.id
                              ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {z.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="联动副图指标切换">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        联动副图：
                      </span>
                      {(
                        [
                          { id: 'MACD', label: 'MACD(12,26,9)' },
                          { id: 'RSI', label: 'RSI(14)' },
                          { id: 'KDJ', label: 'KDJ(9,3,3)' },
                          { id: 'NONE', label: '收起副图' },
                        ] as const
                      ).map((ind) => (
                        <button
                          key={ind.id}
                          type="button"
                          onClick={() => setSubIndicator(ind.id)}
                          className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            subIndicator === ind.id
                              ? 'border-sky-600 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                          }`}
                        >
                          {ind.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Live Crosshair OHLCV + Aligned Indicators HUD Strip */}
                {compareSymbols.length === 0 && activeHudBar && (
                  <div
                    data-testid="kline-crosshair-hud"
                    className="mb-2 rounded-md border border-slate-200/80 bg-slate-50/80 px-3 py-2 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {activeHudBar.bar.date}
                      </span>
                      <span>
                        开 <strong className="text-slate-900 dark:text-slate-100">{activeHudBar.bar.open.toFixed(2)}</strong>
                      </span>
                      <span>
                        高 <strong className="text-rose-600 dark:text-rose-400">{activeHudBar.bar.high.toFixed(2)}</strong>
                      </span>
                      <span>
                        低 <strong className="text-emerald-600 dark:text-emerald-400">{activeHudBar.bar.low.toFixed(2)}</strong>
                      </span>
                      <span>
                        收 <strong className="text-slate-900 dark:text-slate-100">{activeHudBar.bar.close.toFixed(2)}</strong>
                      </span>
                      {activeHudBar.chgPct !== null && (
                        <span
                          className={
                            activeHudBar.chgPct >= 0
                              ? 'font-semibold text-rose-600 dark:text-rose-400'
                              : 'font-semibold text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          涨跌 {activeHudBar.chgPct >= 0 ? '+' : ''}
                          {activeHudBar.chgPct.toFixed(2)}%
                        </span>
                      )}
                      {activeHudBar.ampPct !== null && (
                        <span className="text-slate-500 dark:text-slate-400">
                          振幅 {activeHudBar.ampPct.toFixed(2)}%
                        </span>
                      )}
                      <span className="text-slate-500 dark:text-slate-400">
                        量 {(activeHudBar.bar.volumeLots / 10000).toFixed(2)}万手
                      </span>
                      {showMa5 && activeHudBar.ma5 !== null && (
                        <span className="text-amber-600 dark:text-amber-400">MA5 {activeHudBar.ma5.toFixed(2)}</span>
                      )}
                      {showMa20 && activeHudBar.ma20 !== null && (
                        <span className="text-sky-600 dark:text-sky-400">MA20 {activeHudBar.ma20.toFixed(2)}</span>
                      )}
                      {showMa60 && activeHudBar.ma60 !== null && (
                        <span className="text-violet-600 dark:text-violet-400">MA60 {activeHudBar.ma60.toFixed(2)}</span>
                      )}
                      {showBoll && activeHudBar.boll && (
                        <span className="text-fuchsia-600 dark:text-fuchsia-400">
                          BOLL {activeHudBar.boll.upper.toFixed(2)}/{activeHudBar.boll.middle.toFixed(2)}/{activeHudBar.boll.lower.toFixed(2)}
                        </span>
                      )}
                    </div>
                    {(subIndicator !== 'NONE' || activeHudBar.announcementTitle) && (
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-1 text-[10.5px] dark:border-slate-800/80">
                        <div className="flex flex-wrap items-center gap-3">
                          {subIndicator === 'MACD' && activeHudBar.macd && (
                            <>
                              <span className="text-sky-700 dark:text-sky-400">
                                DIF {activeHudBar.macd.dif.toFixed(3)}
                              </span>
                              <span className="text-amber-600 dark:text-amber-400">
                                DEA {activeHudBar.macd.dea.toFixed(3)}
                              </span>
                              <span
                                className={
                                  activeHudBar.macd.hist >= 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }
                              >
                                MACD柱 {activeHudBar.macd.hist.toFixed(3)}
                              </span>
                            </>
                          )}
                          {subIndicator === 'RSI' && activeHudBar.rsi14 !== null && (
                            <span className="text-violet-700 dark:text-violet-400">
                              RSI(14) {activeHudBar.rsi14.toFixed(2)}
                            </span>
                          )}
                          {subIndicator === 'KDJ' && activeHudBar.kdj && (
                            <>
                              <span className="text-sky-700 dark:text-sky-400">K {activeHudBar.kdj.k.toFixed(2)}</span>
                              <span className="text-amber-600 dark:text-amber-400">D {activeHudBar.kdj.d.toFixed(2)}</span>
                              <span className="text-purple-600 dark:text-purple-400">J {activeHudBar.kdj.j.toFixed(2)}</span>
                            </>
                          )}
                          {!activeHudBar.isHovered && (
                            <span className="font-sans text-slate-400 dark:text-slate-500">
                              悬停 K 线或副图可精确对齐历史指标 · 滚轮/拖拽双向联动缩放
                            </span>
                          )}
                        </div>
                        {activeHudBar.announcementTitle && (
                          <span className="max-w-md truncate font-sans text-sky-700 dark:text-sky-400">
                            当日公告：{activeHudBar.announcementTitle}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div
                  ref={chartContainerRef}
                  data-testid="kline-chart-container"
                  className="h-[390px] w-full"
                />

                {compareSymbols.length === 0 && subIndicator !== 'NONE' && (
                  <div className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-800">
                    <div className="mb-1 flex items-center justify-between font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                      <span>
                        联动技术副图：{subIndicator === 'MACD' ? 'MACD(12,26,9) · 红绿柱 + DIF/DEA' : subIndicator === 'RSI' ? 'RSI(14) · 70/30 超买超卖带' : 'KDJ(9,3,3) · 随机摆动指标'}
                      </span>
                      <span>时间轴与十字星与主图实时对齐</span>
                    </div>
                    <div
                      ref={subChartContainerRef}
                      data-testid="kline-subpane-container"
                      className="h-[145px] w-full"
                    />
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    关联巨潮资讯公告（已在 K 线标注披露日）
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    共 {bundle?.announcements.length ?? 0} 条
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(bundle?.announcements ?? []).slice(0, 6).map((ann) => (
                    <div
                      key={ann.announcementId}
                      className="flex items-start justify-between gap-4 px-5 py-3"
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {ann.title}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                          披露 {ann.disclosedTime.slice(0, 10)} · {ann.source} · {ann.origin}
                        </div>
                      </div>
                      {ann.adjunctUrl && (
                        <a
                          href={ann.adjunctUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                        >
                          <span>PDF 原文</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  ))}
                  {(!bundle || bundle.announcements.length === 0) && (
                    <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      当前标的暂无公告记录（例如指数或北交所标的）。
                    </div>
                  )}
                </div>
              </section>
            </>
          ) : subView === 'replay' ? (
            <div className="space-y-6">
              {/* Latency Telemetry & Deterministic Market Replay */}
              <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <Activity className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
                      <span>已录制快照回放与采集延迟基线（{selectedSymbol}）</span>
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      每次点击“同步真实行情”会将真实快照落盘至 SQLite，用于确定性回放与延迟分位数统计
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 whitespace-nowrap font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    <span>样本数 {bundle?.latencyStats.sampleCount ?? 0}</span>
                    <span aria-hidden="true">·</span>
                    <span>P50 {bundle?.latencyStats.p50Ms ?? '-'}ms</span>
                    <span aria-hidden="true">·</span>
                    <span>P95 {bundle?.latencyStats.p95Ms ?? '-'}ms</span>
                    <span aria-hidden="true">·</span>
                    <span>P99 {bundle?.latencyStats.p99Ms ?? '-'}ms</span>
                  </div>
                </div>

                {bundle && bundle.replayTicks.length > 0 && activeReplayTick ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setReplayIndex((i) => Math.max(0, i - 1))}
                        aria-label="上一帧快照"
                        className="rounded border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <SkipBack className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplaying((r) => !r)}
                        aria-label={replaying ? '暂停回放' : '开始回放'}
                        className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
                      >
                        {replaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>暂停</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>顺序回放</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReplayIndex((i) => Math.min(bundle.replayTicks.length - 1, i + 1))
                        }
                        aria-label="下一帧快照"
                        className="rounded border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <SkipForward className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <label htmlFor="replay-scrubber" className="sr-only">
                        快照回放进度
                      </label>
                      <input
                        id="replay-scrubber"
                        type="range"
                        min={0}
                        max={bundle.replayTicks.length - 1}
                        value={replayIndex}
                        onChange={(e) => {
                          setReplaying(false);
                          setReplayIndex(Number(e.target.value));
                        }}
                        className="min-w-[160px] flex-1"
                      />
                      <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        帧 {replayIndex + 1} / {bundle.replayTicks.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs tabular-nums dark:border-slate-800 dark:bg-slate-950 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">回放价格</div>
                        <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                          {activeReplayTick.lastPrice !== null
                            ? `¥${activeReplayTick.lastPrice.toFixed(2)}`
                            : 'UNAVAILABLE'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">网络耗时</div>
                        <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                          {activeReplayTick.latencyMs} ms
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">源行情时间</div>
                        <div className="mt-1 break-all text-slate-800 dark:text-slate-200">
                          {activeReplayTick.eventTime}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">本地落盘时间</div>
                        <div className="mt-1 break-all text-slate-800 dark:text-slate-200">
                          {activeReplayTick.receivedAt}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                    尚未录制该标的历史快照，点击“同步真实行情”即可开始采集。
                  </div>
                )}
              </section>

              {/* Data Quality Audit Events */}
              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    数据质量、容错切换与异常审计日志
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr className="whitespace-nowrap">
                        <th className="px-4 py-2.5 font-medium">记录时间</th>
                        <th className="px-4 py-2.5 font-medium">通道</th>
                        <th className="px-4 py-2.5 font-medium">状态</th>
                        <th className="px-4 py-2.5 font-medium text-right">HTTP</th>
                        <th className="px-4 py-2.5 font-medium text-right">延迟(ms)</th>
                        <th className="px-4 py-2.5 font-medium">详情</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(bundle?.qualityEvents ?? []).map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {ev.recordedAt.slice(11, 19)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                            {ev.sourceId}
                          </td>
                          <td
                            className={`px-4 py-2.5 font-medium ${
                              ev.status === 'OK'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : ev.status === 'FAILOVER'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {ev.status}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {ev.httpStatus ?? 'ERR'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {ev.latencyMs}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                            {ev.message}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          ) : (
            <div className="space-y-6">
              <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      自选与核心标的异动扫描与本地计算延迟监测
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      基于已缓存真实日线与最新快照计算 20 日量比 (RVOL)、涨跌幅、20 日波动率与通道突破；无行情标的保持 UNAVAILABLE
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={scannerLoading}
                      onClick={() => void runAnomalyScan(false)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${scannerLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                      <span>本地缓存扫描 + 压测</span>
                    </button>
                    <button
                      type="button"
                      disabled={scannerLoading}
                      onClick={() => void runAnomalyScan(true)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                    >
                      <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{scannerLoading ? '扫描同步中...' : '同步最新快照后重算'}</span>
                    </button>
                  </div>
                </div>

                {scannerError && (
                  <div className="mt-4 rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                    {scannerError}
                  </div>
                )}

                {scanResult && (
                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="text-xs text-slate-500 dark:text-slate-400">压测P50 / P95 延迟</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {scanResult.benchmark.p50Ms.toFixed(3)} / {scanResult.benchmark.p95Ms.toFixed(3)} ms
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="text-xs text-slate-500 dark:text-slate-400">压测 P99 延迟</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {scanResult.benchmark.p99Ms.toFixed(3)} ms
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="text-xs text-slate-500 dark:text-slate-400">本地计算延迟达标</div>
                      <div
                        className={`mt-1 text-sm font-semibold ${
                          scanResult.benchmark.withinPrdBudget
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {scanResult.benchmark.withinPrdBudget
                          ? '达标 (P95<=10ms, P99<=50ms)'
                          : '超出本地处理预算'}
                      </div>
                    </div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="text-xs text-slate-500 dark:text-slate-400">覆盖标的数量</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {scanResult.symbols.length} 只 ({scanResult.benchmark.iterations} 轮压测)
                      </div>
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    异动扫描评分排行（按量价异动强度降序）
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr className="whitespace-nowrap">
                        <th className="px-4 py-2.5 font-medium">证券代码</th>
                        <th className="px-4 py-2.5 font-medium">简称</th>
                        <th className="px-4 py-2.5 font-medium text-right">最新价</th>
                        <th className="px-4 py-2.5 font-medium text-right">1D 涨跌</th>
                        <th className="px-4 py-2.5 font-medium text-right">20日量比</th>
                        <th className="px-4 py-2.5 font-medium text-right">20日年化波动</th>
                        <th className="px-4 py-2.5 font-medium">异动标签</th>
                        <th className="px-4 py-2.5 font-medium text-right">异动评分</th>
                        <th className="px-4 py-2.5 font-medium">来源</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                      {(scanResult?.anomalies ?? []).map((row) => (
                        <tr
                          key={row.symbol}
                          className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                          onClick={() => {
                            setSubView('chart');
                            void syncMarket(row.symbol, timeframe, adjustment);
                          }}
                        >
                          <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                            {row.symbol}
                          </td>
                          <td className="px-4 py-2.5 font-sans text-slate-700 dark:text-slate-300">
                            {row.name}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {row.lastPrice !== null ? `¥${row.lastPrice.toFixed(2)}` : 'UNAVAILABLE'}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right ${
                              row.changePct1d === null
                                ? 'text-slate-400'
                                : row.changePct1d >= 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {row.changePct1d !== null
                              ? `${row.changePct1d >= 0 ? '+' : ''}${row.changePct1d.toFixed(2)}%`
                              : '--'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {row.rvol20d !== null ? `${row.rvol20d.toFixed(2)}x` : '--'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {row.annualVol20dPct !== null ? `${row.annualVol20dPct.toFixed(1)}%` : '--'}
                          </td>
                          <td className="px-4 py-2.5 font-sans">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                row.signalTag === 'NORMAL'
                                  ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {row.signalTag}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {row.anomalyScore.toFixed(1)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                            {row.source}
                          </td>
                        </tr>
                      ))}
                      {(!scanResult || scanResult.anomalies.length === 0) && (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center font-sans text-slate-500 dark:text-slate-400">
                            点击上方“本地缓存扫描 + 压测”或“同步最新快照后重算”以生成真实异动扫描排行
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
