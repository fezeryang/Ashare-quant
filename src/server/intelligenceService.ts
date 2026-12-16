import {localScope} from './researchEvidence.ts';
import crypto from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import { getAShareSessionState } from '../core/calendar.ts';
import { detectPromptInjection, validateSafeCninfoPdfUrl } from '../core/harnessGuard.ts';
import {
  chunkPagesWithProvenance,
  extractDeterministicIntelligenceEvent,
} from '../core/intelligence.ts';
import { computePortfolioState } from '../core/ledger.ts';
import type {
  AnnouncementDocument,
  DocumentChunk,
  IntelligenceEvent,
} from '../domain/types.ts';
import { syncCninfoAnnouncements } from './marketService.ts';
import type { InvestmentStore } from './storage.ts';

const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB safety cap

export function buildHoldingsMatchMap(store: InvestmentStore, portfolioId?:string|null): {
  watchlistSet: Set<string>;
  holdingsBySymbol: Map<string, { portfolioIds: string[]; totalSharesHeld: number }>;
} {
  const id=localScope(store,portfolioId);
  if(!id)return {watchlistSet:new Set<string>(),holdingsBySymbol:new Map<string,{portfolioIds:string[];totalSharesHeld:number}>()};
  const instruments = store.listInstruments();
  const watchlistSet = new Set(instruments.filter((i) => i.inWatchlist).map((i) => i.symbol));

  const asOfDate = getAShareSessionState().shanghaiDate;
  const latestPrices = store.getLatestPricesMap();
  const holdingsBySymbol = new Map<string, { portfolioIds: string[]; totalSharesHeld: number }>();

  for (const portfolio of store.listPortfolios().filter(p=>p.id===id)) {
    const entries = store.getLedgerEntries(portfolio.id);
    if (entries.length === 0) continue;
    try {
      const computed = computePortfolioState(entries, latestPrices, asOfDate);
      for (const pos of computed.positions) {
        if (pos.totalShares <= 0) continue;
        const curr = holdingsBySymbol.get(pos.symbol) ?? {
          portfolioIds: [],
          totalSharesHeld: 0,
        };
        curr.portfolioIds.push(portfolio.id);
        curr.totalSharesHeld += pos.totalShares;
        holdingsBySymbol.set(pos.symbol, curr);
      }
    } catch {
      // ignore corrupted historical check when scanning feed links
    }
  }

  return { watchlistSet, holdingsBySymbol };
}

export function attachHoldingsMatch(
  events: readonly IntelligenceEvent[],
  store: InvestmentStore,
  portfolioId?:string|null,
): IntelligenceEvent[] {
  if(portfolioId==null)return events.map(({holdingsMatch,...event})=>event);
  const { watchlistSet, holdingsBySymbol } = buildHoldingsMatchMap(store,portfolioId);
  return events.map((evt) => {
    const hold = holdingsBySymbol.get(evt.symbol);
    return {
      ...evt,
      holdingsMatch: {
        inWatchlist: watchlistSet.has(evt.symbol),
        portfolioIds: hold?.portfolioIds ?? [],
        totalSharesHeld: hold?.totalSharesHeld ?? 0,
      },
    };
  });
}

/**
 * Fetch an authentic CNINFO announcement PDF with SSRF validation,
 * extract page-numbered text chunks via unpdf, persist provenance & extract
 * structured corporate events.
 */
export async function ingestCninfoAnnouncementPdf(
  store: InvestmentStore,
  announcementId: string,
  options: { signal?: AbortSignal; onSource?: (data: Buffer, received: string) => void } = {},
): Promise<{
  document: AnnouncementDocument;
  chunks: DocumentChunk[];
  event: IntelligenceEvent | null;
  injectionWarnings: string[];
}> {
  const meta = store.getAnnouncementById(announcementId);
  if (!meta) {
    throw new Error(`未在本地公告库中找到公告 ID: ${announcementId}，请先同步对应标的巨潮公告`);
  }

  const safeUrl = validateSafeCninfoPdfUrl(meta.adjunctUrl);
  if (safeUrl.protocol !== 'https:' || safeUrl.port || safeUrl.username || safeUrl.password) {
    throw new Error('仅支持巨潮官方 HTTPS 公告');
  }
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(safeUrl.toString(), {
      signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal,
      redirect: 'error',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.3',
        Referer: 'https://www.cninfo.com.cn/',
      },
    });
    if (!res.ok) {
      throw new Error(`巨潮 PDF 下载失败: HTTP ${res.status}`);
    }

    if (!res.body || Number(res.headers.get('content-length')) > MAX_PDF_BYTES) {
      controller.abort();
      throw new Error('PDF 无正文或超过 15 MB 安全上限');
    }
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_PDF_BYTES) {
        await reader.cancel();
        throw new Error('PDF 超过 15 MB 安全上限');
      }
      parts.push(value);
    }
    const buf = Buffer.concat(parts);
    const header = buf.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new Error(`响应非有效 PDF 文件头 (${header || 'EMPTY'})`);
    }

    options.signal?.throwIfAborted();
    options.onSource?.(buf, new Date().toISOString());
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const extracted = await extractText(pdf, { mergePages: false });
    options.signal?.throwIfAborted();
    const pagesText = Array.isArray(extracted.text)
      ? extracted.text
      : [String(extracted.text ?? '')];

    const chunks = chunkPagesWithProvenance(
      meta.announcementId,
      meta.symbol,
      meta.disclosedTime,
      pagesText,
    );

    const fullText = chunks.map((c) => c.text).join('\n');
    if (!fullText.trim()) throw new Error('PDF 未提取到可核验文本，需人工核对或 OCR');
    const injCheck = detectPromptInjection(fullText);
    if(injCheck.matchedSignals.length)throw Error('发现可疑文本指令，已隔离本次证据');

    const doc: AnnouncementDocument = {
      announcementId: meta.announcementId,
      symbol: meta.symbol,
      title: meta.title,
      disclosedTime: meta.disclosedTime,
      adjunctUrl: safeUrl.toString(),
      sha256,
      byteLength: buf.length,
      pageCount: extracted.totalPages || pagesText.length,
      chunkCount: chunks.length,
      status: 'INGESTED',
      errorMessage: null,
      ingestedAt: new Date().toISOString(),
    };

    store.saveAnnouncementDocument(doc, chunks);
    store.recordQualityEvent(
      'cninfo-pdf-ingest',
      meta.symbol,
      'OK',
      res.status,
      Date.now() - start,
      `解析 PDF ${doc.pageCount} 页 / ${chunks.length} 个溯源切片`,
    );

    const rawEvent = extractDeterministicIntelligenceEvent({
      announcementId: meta.announcementId,
      symbol: meta.symbol,
      secName: meta.secName,
      title: meta.title,
      disclosedTime: meta.disclosedTime,
      chunks,
    });
    store.saveIntelligenceEvent(rawEvent);
    const [enrichedEvent] = attachHoldingsMatch([rawEvent], store);

    return {
      document: doc,
      chunks,
      event: enrichedEvent,
      injectionWarnings: injCheck.matchedSignals,
    };
  } catch (err) {
    options.signal?.throwIfAborted();
    const message = err instanceof Error ? err.message : 'PDF 下载或解析失败';
    const failedDoc: AnnouncementDocument = {
      announcementId: meta.announcementId,
      symbol: meta.symbol,
      title: meta.title,
      disclosedTime: meta.disclosedTime,
      adjunctUrl: safeUrl.toString(),
      sha256: '',
      byteLength: 0,
      pageCount: 0,
      chunkCount: 0,
      status: 'FAILED',
      errorMessage: message,
      ingestedAt: new Date().toISOString(),
    };
    if (store.getAnnouncementDocumentBundle(announcementId).document?.status !== 'INGESTED') {
      store.saveAnnouncementDocument(failedDoc, []);
    }
    store.recordQualityEvent(
      'cninfo-pdf-ingest',
      meta.symbol,
      'ERROR',
      null,
      Date.now() - start,
      message,
    );
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ensure fresh CNINFO announcements exist for core symbol before listing or ingesting.
 */
export async function syncAndListAnnouncementsForHub(
  store: InvestmentStore,
  symbol?: string,
  forceRefresh = false,
) {
  if (symbol) {
    const existing = store.listRecentAnnouncements(symbol, 15);
    if (forceRefresh || existing.length === 0) {
      await syncCninfoAnnouncements(store, symbol);
    }
  }
  return store.listRecentAnnouncements(symbol, 30);
}
