import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, Search, Star } from 'lucide-react';
import type { WatchlistInstrument } from '../domain/types';

interface StockSearchBarProps {
  /** Called when a stock is selected or submitted. */
  onSelectSymbol: (symbol: string, instrument?: WatchlistInstrument) => void;
  /** Optional current symbol shown as context or synced into input. */
  selectedSymbol?: string;
  /** Keep the input blank after selecting (ideal for global jump bar or "add to list"). */
  clearOnSelect?: boolean;
  /** Compact styling for top navigation header or dense inline toolbars. */
  compact?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  /** Allow clicking star inside dropdown to toggle watchlist directly. */
  allowWatchlistToggle?: boolean;
  onWatchlistChanged?: () => void;
}

interface SearchApiResponse {
  query: string;
  results: WatchlistInstrument[];
  totalCachedInstruments?: number;
  tushareConfigured?: boolean;
}

function inferLocalAShareSymbol(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase();
  if (/^\d{6}\.(SH|SZ|BJ)$/.test(cleaned)) {
    return cleaned;
  }
  const prefixed = /^(SH|SZ|BJ)(\d{6})$/.exec(cleaned);
  if (prefixed) {
    return `${prefixed[2]}.${prefixed[1]}`;
  }
  const bare = /^(\d{6})$/.exec(cleaned);
  if (bare) {
    const code = bare[1];
    if (code.startsWith('60') || code.startsWith('688') || code.startsWith('689')) {
      return `${code}.SH`;
    }
    if (code.startsWith('00') || code.startsWith('30')) {
      return `${code}.SZ`;
    }
    if (code.startsWith('8') || code.startsWith('4') || code.startsWith('92')) {
      return `${code}.BJ`;
    }
  }
  return null;
}

export const StockSearchBar: React.FC<StockSearchBarProps> = ({
  onSelectSymbol,
  selectedSymbol,
  clearOnSelect = false,
  compact = false,
  placeholder = '搜股票代码 / 名称 / 拼音 (如 002415、海康、byd)',
  ariaLabel = '全市场股票检索',
  className = '',
  allowWatchlistToggle = true,
  onWatchlistChanged,
}) => {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState(clearOnSelect ? '' : selectedSymbol ?? '');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<WatchlistInstrument[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [totalCached, setTotalCached] = useState<number | null>(null);
  const [starringSymbol, setStarringSymbol] = useState<string | null>(null);

  useEffect(() => {
    if (!clearOnSelect && selectedSymbol) {
      setQuery(selectedSymbol);
    }
  }, [selectedSymbol, clearOnSelect]);

  // Close on outside click
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Debounced server-side broker search (SQLite + Tencent Smartbox + bare code fallback)
  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const trimmed = query.trim();
    const delayMs = trimmed.length === 0 ? 0 : 180;

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/terminal/search?q=${encodeURIComponent(trimmed)}&limit=20`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as SearchApiResponse;
        setResults(data.results ?? []);
        setTotalCached(data.totalCachedInstruments ?? null);
        setActiveIndex(0);
      } catch {
        // ignore aborted or transient error
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  const commitSelection = (inst: WatchlistInstrument) => {
    onSelectSymbol(inst.symbol, inst);
    setQuery(clearOnSelect ? '' : inst.symbol);
    setOpen(false);
  };

  const handleEnterFallback = () => {
    if (results.length > 0 && activeIndex >= 0 && activeIndex < results.length) {
      commitSelection(results[activeIndex]);
      return;
    }
    const inferred = inferLocalAShareSymbol(query);
    if (inferred) {
      onSelectSymbol(inferred);
      setQuery(clearOnSelect ? '' : inferred);
      setOpen(false);
    }
  };

  const handleToggleStar = async (e: React.MouseEvent, inst: WatchlistInstrument) => {
    e.stopPropagation();
    e.preventDefault();
    setStarringSymbol(inst.symbol);
    try {
      const res = await fetch('/api/terminal/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: inst.symbol,
          name: inst.name,
          inWatchlist: !inst.inWatchlist,
        }),
      });
      if (res.ok) {
        setResults((prev) =>
          prev.map((row) =>
            row.symbol === inst.symbol ? { ...row, inWatchlist: !inst.inWatchlist } : row,
          ),
        );
        onWatchlistChanged?.();
      }
    } catch {
      // ignore
    } finally {
      setStarringSymbol(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIndex((prev) => (results.length === 0 ? 0 : (prev + 1) % results.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIndex((prev) =>
        results.length === 0 ? 0 : (prev - 1 + results.length) % results.length,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleEnterFallback();
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search
          className={`pointer-events-none absolute left-3 text-slate-400 ${
            compact ? 'h-4 w-4 sm:h-3.5 sm:w-3.5' : 'h-4 w-4'
          }`}
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 ${
            compact
              ? 'min-h-[42px] py-2 text-sm sm:min-h-0 sm:py-1.5 sm:text-xs'
              : 'min-h-[44px] py-2.5 text-[15px] sm:min-h-0 sm:py-2 sm:text-sm'
          }`}
        />
        {loading && (
          <Loader2
            className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 animate-spin text-slate-400"
            aria-hidden="true"
          />
        )}
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="股票搜索候选列表"
          className="absolute left-0 right-0 z-50 mt-1.5 max-h-80 w-full min-w-[240px] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400 sm:py-1.5 sm:text-[11px]">
            <span>
              {query.trim()
                ? `匹配 “${query.trim()}” (${results.length} 条)`
                : '自选股与常用 A 股'}
            </span>
            {totalCached !== null && (
              <span className="font-mono tabular-nums">已索引 {totalCached} 标的</span>
            )}
          </div>

          {results.length === 0 ? (
            <div className="px-3 py-5 text-center text-sm text-slate-500 dark:text-slate-400 sm:py-4 sm:text-xs">
              {loading ? (
                '正在检索全市场 A 股码表...'
              ) : inferLocalAShareSymbol(query) ? (
                <button
                  type="button"
                  onClick={handleEnterFallback}
                  className="min-h-[40px] font-mono font-medium text-sky-700 hover:underline dark:text-sky-400 sm:min-h-0"
                >
                  直接查看 {inferLocalAShareSymbol(query)} 实时行情 →
                </button>
              ) : (
                '未找到匹配 A 股标的，请尝试输入 6 位代码、中文简称或拼音首字母'
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((inst, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <div
                    key={inst.symbol}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => commitSelection(inst)}
                    className={`flex min-h-[46px] cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-[13px] transition-colors sm:min-h-0 sm:py-2 sm:text-xs ${
                      isActive
                        ? 'bg-sky-50 dark:bg-sky-950/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {inst.name}
                        </span>
                        <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400 sm:text-[11px]">
                          {inst.symbol}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400 sm:text-[11px]">
                        {inst.board}
                        {inst.industry && inst.industry !== '待分类' ? ` · ${inst.industry}` : ''}
                        {inst.pinyin ? ` · ${inst.pinyin.toUpperCase()}` : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                      {inst.latestPrice !== null && (
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {inst.latestPrice.toFixed(2)}
                          </div>
                          {inst.changePct !== null && (
                            <div
                              className={`text-[11px] sm:text-[10px] ${
                                inst.changePct >= 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {inst.changePct >= 0
                                ? `+${inst.changePct.toFixed(2)}%`
                                : `${inst.changePct.toFixed(2)}%`}
                            </div>
                          )}
                        </div>
                      )}

                      {allowWatchlistToggle && (
                        <button
                          type="button"
                          disabled={starringSymbol === inst.symbol}
                          onClick={(e) => void handleToggleStar(e, inst)}
                          aria-label={
                            inst.inWatchlist ? `移出自选 ${inst.name}` : `加入自选 ${inst.name}`
                          }
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md p-2 text-slate-400 hover:bg-slate-200/70 hover:text-amber-500 dark:hover:bg-slate-700 sm:min-h-0 sm:min-w-0 sm:p-1"
                        >
                          <Star
                            className={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${
                              inst.inWatchlist ? 'fill-amber-400 text-amber-500' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
