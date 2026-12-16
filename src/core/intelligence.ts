import crypto from 'node:crypto';
import type {
  DocumentChunk,
  EventCitation,
  EventConfidenceStatus,
  EventSentiment,
  IntelligenceEvent,
  IntelligenceEventFeatures,
  StructuredEventType,
} from '../domain/types.ts';

/**
 * Normalize whitespace inside extracted PDF page text while preserving paragraph breaks.
 */
export function normalizePdfPageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Split extracted PDF pages into paragraph-anchored chunks with deterministic provenance.
 * Every chunk carries exact pageNumber, paragraphIndex, charStart, and charEnd within that page.
 */
export function chunkPagesWithProvenance(
  announcementId: string,
  symbol: string,
  disclosedTime: string,
  pagesText: readonly string[],
  maxChunkChars = 460,
): DocumentChunk[] {
  const chunks: DocumentChunk[] = [];

  for (let pIdx = 0; pIdx < pagesText.length; pIdx++) {
    const pageNumber = pIdx + 1;
    const normalized = normalizePdfPageText(pagesText[pIdx] ?? '');
    if (!normalized) continue;

    // Split on double newlines or logical single-line section headers when lines are dense
    let rawParagraphs = normalized
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (rawParagraphs.length === 1 && rawParagraphs[0].length > maxChunkChars) {
      rawParagraphs = normalized
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    let searchCursor = 0;
    for (let paraIdx = 0; paraIdx < rawParagraphs.length; paraIdx++) {
      const para = rawParagraphs[paraIdx];
      const paragraphIndex = paraIdx + 1;
      const foundPos = normalized.indexOf(para, searchCursor);
      const baseOffset = foundPos >= 0 ? foundPos : searchCursor;
      searchCursor = baseOffset + para.length;

      if (para.length <= maxChunkChars) {
        chunks.push({
          chunkId: `${announcementId}:p${pageNumber}:para${paragraphIndex}:c1`,
          announcementId,
          symbol,
          disclosedTime,
          pageNumber,
          paragraphIndex,
          charStart: baseOffset,
          charEnd: baseOffset + para.length,
          text: para,
        });
      } else {
        // Split long paragraph at sentence boundaries without losing character provenance
        let localStart = 0;
        let subIdx = 1;
        while (localStart < para.length) {
          let end = Math.min(para.length, localStart + maxChunkChars);
          if (end < para.length) {
            const slice = para.slice(localStart, end);
            const lastBreak = Math.max(
              slice.lastIndexOf('。'),
              slice.lastIndexOf('；'),
              slice.lastIndexOf('！'),
              slice.lastIndexOf('. '),
            );
            if (lastBreak > Math.floor(maxChunkChars * 0.45)) {
              end = localStart + lastBreak + 1;
            }
          }
          const subText = para.slice(localStart, end).trim();
          if (subText) {
            chunks.push({
              chunkId: `${announcementId}:p${pageNumber}:para${paragraphIndex}:c${subIdx}`,
              announcementId,
              symbol,
              disclosedTime,
              pageNumber,
              paragraphIndex,
              charStart: baseOffset + localStart,
              charEnd: baseOffset + end,
              text: subText,
            });
            subIdx += 1;
          }
          localStart = end;
        }
      }
    }
  }

  return chunks;
}

const EVENT_CLASSIFIERS: Array<{
  type: StructuredEventType;
  sentiment: EventSentiment;
  impactScore: number;
  titleKeywords: RegExp;
  bodyKeywords: RegExp;
}> = [
  {
    type: 'REGULATORY',
    sentiment: 'RISK_ALERT',
    impactScore: 5,
    titleKeywords: /问询函|监管(?:工作)?函|关注函|警示函|立案|行政处罚|监管措施|纪律处分|责令改正/,
    bodyKeywords: /中国证监会|交易所监管|立案调查|行政处罚事先告知|警示函/,
  },
  {
    type: 'RISK',
    sentiment: 'RISK_ALERT',
    impactScore: 5,
    titleKeywords: /诉讼|仲裁|违约|风险提示|退市|减值|冻结|担保逾期|重大亏损/,
    bodyKeywords: /重大诉讼|资产减值|退市风险|债务违约|股份被冻结|异常波动/,
  },
  {
    type: 'RELATED_TRANSACTION',
    sentiment: 'NEUTRAL',
    impactScore: 3,
    titleKeywords: /关联交易|关联方交易/,
    bodyKeywords: /本次关联交易|本次交易构成关联交易|日常关联交易额度/,
  },
  {
    type: 'BUYBACK',
    sentiment: 'POSITIVE',
    impactScore: 4,
    titleKeywords: /回购|股份注销|集中竞价交易方式回购/,
    bodyKeywords: /回购股份|拟回购|累计回购|注销股份/,
  },
  {
    type: 'DIVIDEND',
    sentiment: 'POSITIVE',
    impactScore: 4,
    titleKeywords: /利润分配|分红|派息|权益分派|现金红利/,
    bodyKeywords: /每\s*10\s*股派|现金分红|分红派息|利润分配预案/,
  },
  {
    type: 'STAKE_CHANGE',
    sentiment: 'NEUTRAL',
    impactScore: 4,
    titleKeywords: /减持|增持|举牌|权益变动|股份变动|要约收购/,
    bodyKeywords: /集中竞价减持|增持计划|大宗交易减持|持股比例/,
  },
  {
    type: 'EARNINGS',
    sentiment: 'NEUTRAL',
    impactScore: 4,
    titleKeywords: /业绩预告|业绩快报|年度报告|半年度报告|季度报告|第一季度|第三季度/,
    bodyKeywords: /营业收入|归属于上市公司股东的净利润|扣除非经常性损益/,
  },
  {
    type: 'BOND_FINANCING',
    sentiment: 'NEUTRAL',
    impactScore: 3,
    titleKeywords: /资本债券|可转债|可转换公司债券|向特定对象发行|定增|配股|债券发行|募集资金/,
    bodyKeywords: /发行规模|票面利率|募集资金净额|无固定期限资本债券/,
  },
  {
    type: 'GOVERNANCE',
    sentiment: 'NEUTRAL',
    impactScore: 2,
    titleKeywords: /董事会|监事会|股东大会|章程|独立董事|高管|管理办法|制度/,
    bodyKeywords: /审议通过|表决结果|董事和高级管理人员|公司章程/,
  },
];

export function classifyAnnouncementEvent(
  title: string,
  fullText: string,
): { eventType: StructuredEventType; sentiment: EventSentiment; impactScore: number } {
  for (const rule of EVENT_CLASSIFIERS) {
    if (rule.titleKeywords.test(title)) {
      let sentiment = rule.sentiment;
      if (rule.type === 'STAKE_CHANGE') {
        if (/减持/.test(title)) sentiment = 'NEGATIVE';
        else if (/增持/.test(title)) sentiment = 'POSITIVE';
      } else if (rule.type === 'EARNINGS') {
        if (/预增|增长|扭亏/.test(title + fullText)) sentiment = 'POSITIVE';
        else if (/预减|亏损|下滑|下降/.test(title + fullText)) sentiment = 'NEGATIVE';
      }
      return { eventType: rule.type, sentiment, impactScore: rule.impactScore };
    }
  }

  for (const rule of EVENT_CLASSIFIERS) {
    if (rule.bodyKeywords.test(fullText)) {
      return { eventType: rule.type, sentiment: rule.sentiment, impactScore: rule.impactScore };
    }
  }

  return { eventType: 'OTHER', sentiment: 'NEUTRAL', impactScore: 2 };
}

/**
 * Extract verifiable numeric/financial metrics mentioned in Chinese announcements.
 */
export function extractFinancialMetrics(text: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /(?:人民币|金额|规模|总额|不低于|不超过|合计)?\s*\d+(?:,\d{3})*(?:\.\d+)?\s*(?:亿元|万元|元\/股|元)/g,
    /每\s*10\s*股派(?:发现金红利)?\s*\d+(?:\.\d+)?\s*元/g,
    /(?:票面利率|利率|比例|占总股本)\s*(?:为|达|约|不超过)?\s*\d+(?:\.\d+)?%/g,
    /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/g,
  ];
  for (const re of patterns) {
    const matches = text.match(re);
    if (matches) {
      for (const m of matches) {
        const cleaned = m.replace(/\s+/g, ' ').trim();
        if (cleaned.length >= 4 && cleaned.length <= 42) {
          found.add(cleaned);
        }
        if (found.size >= 6) break;
      }
    }
    if (found.size >= 6) break;
  }
  return Array.from(found);
}

/**
 * Verify that each citation references an authentic chunk and verbatim substring.
 */
export function verifyCitationsAgainstChunks(
  citations: readonly EventCitation[],
  chunks: readonly DocumentChunk[],
): EventCitation[] {
  const byId = new Map(chunks.map((c) => [c.chunkId, c]));
  return citations.map((cit) => {
    const chunk = byId.get(cit.chunkId);
    if (!chunk) {
      return { ...cit, verified: false };
    }
    const cleanExcerpt = cit.quoteExcerpt.trim();
    const matchesText =
      cleanExcerpt.length >= 4 &&
      chunk.announcementId === cit.announcementId && chunk.paragraphIndex === cit.paragraphIndex &&
      chunk.pageNumber === cit.pageNumber &&
      chunk.text.includes(cleanExcerpt);
    return {
      ...cit,
      verified: matchesText,
    };
  });
}

export function computeEventFeatures(input: {
  eventType: StructuredEventType;
  impactScore: number;
  keyMetrics: readonly string[];
  verifiedCitationCount: number;
  totalChunkCount: number;
}): {
  confidenceStatus: EventConfidenceStatus;
  eventFeatures: IntelligenceEventFeatures;
} {
  let confidenceStatus: EventConfidenceStatus = 'UNKNOWN';
  if (input.totalChunkCount === 0 || input.verifiedCitationCount === 0) {
    confidenceStatus = 'UNKNOWN';
  } else if (input.keyMetrics.length > 0 && input.eventType !== 'OTHER') {
    confidenceStatus = 'CONFIRMED';
  } else {
    confidenceStatus = 'INFERRED';
  }

  const materiality: 'HIGH' | 'MEDIUM' | 'LOW' =
    input.impactScore >= 4 ? 'HIGH' : input.impactScore === 3 ? 'MEDIUM' : 'LOW';

  const noveltyNote =
    input.keyMetrics.length > 0
      ? `原文提取到 ${input.keyMetrics.length} 项量化数值（${input.keyMetrics.slice(0, 2).join(' / ')}）`
      : '仅完成文本事件分类，原文未提取到标准化量化金额或比例';

  return {
    confidenceStatus,
    eventFeatures: {
      materiality,
      noveltyNote,
      consensusGapStatus: 'UNAVAILABLE',
      uncertaintyNote: '未接入真实事前一致预期数据（UNAVAILABLE），禁止计算或伪造超预期幅度',
    },
  };
}

/**
 * Extract structured PIT-safe intelligence event with verified page/paragraph citations
 * from chunked PDF text.
 */
export function extractDeterministicIntelligenceEvent(input: {
  announcementId: string;
  symbol: string;
  secName: string;
  title: string;
  disclosedTime: string;
  availableTime?: string;
  chunks: readonly DocumentChunk[];
}): IntelligenceEvent {
  const chunks=input.chunks.filter(c=>c.symbol===input.symbol && c.announcementId===input.announcementId);
  const fullText = chunks.map((c) => c.text).join('\n');
  const classification = classifyAnnouncementEvent(input.title, fullText);
  const keyMetrics = extractFinancialMetrics(`${input.title}\n${fullText}`);

  // Pick up to 3 most informative chunks for verifiable provenance
  const relevant=EVENT_CLASSIFIERS.find(rule=>rule.type===classification.eventType);
  const rankedChunks = [...chunks].sort((a, b) => {
    const scoreChunk = (c: DocumentChunk) => {
      let score = relevant && (relevant.titleKeywords.test(c.text)||relevant.bodyKeywords.test(c.text)) ? 6 : 0;
      if (/\d+(?:\.\d+)?(?:亿元|万元|%|元)/.test(c.text)) score += 3;
      if (/董事会|决议|公告|分配|回购|减持|增持|发行|净利润|风险/.test(c.text)) score += 2;
      if (c.text.length >= 40) score += 1;
      return score;
    };
    return scoreChunk(b) - scoreChunk(a);
  });

  const rawCitations: EventCitation[] = rankedChunks.slice(0, 3).map((chunk) => ({
    chunkId: chunk.chunkId,
    announcementId: input.announcementId,
    pageNumber: chunk.pageNumber,
    paragraphIndex: chunk.paragraphIndex,
    quoteExcerpt: (()=>{
      const at=relevant ? [chunk.text.search(relevant.titleKeywords),chunk.text.search(relevant.bodyKeywords)].filter(i=>i>=0) : [];
      const start=at.length?Math.max(0,Math.min(...at)-45):0;
      return chunk.text.slice(start,start+140);
    })(),
    verified: true,
  }));

  const verifiedCitations = verifyCitationsAgainstChunks(rawCitations, chunks);
  const verifiedCount = verifiedCitations.filter((c) => c.verified).length;
  const { confidenceStatus, eventFeatures } = computeEventFeatures({
    eventType: classification.eventType,
    impactScore: classification.impactScore,
    keyMetrics,
    verifiedCitationCount: verifiedCount,
    totalChunkCount: chunks.length,
  });

  const leadSnippet = verifiedCitations[0]?.quoteExcerpt || input.title;
  const metricsNote = keyMetrics.length > 0 ? `关键指标：${keyMetrics.slice(0, 3).join('、')}。` : '';
  const summary = `${input.secName}（${input.symbol}）披露「${input.title}」，归类为 ${classification.eventType}。${metricsNote}原文摘录：${leadSnippet}`;

  const eventId = `evt-${crypto
    .createHash('sha256')
    .update(`${input.announcementId}|${classification.eventType}`)
    .digest('hex')
    .slice(0, 12)}`;

  const nowIso = new Date().toISOString();

  return {
    eventId,
    announcementId: input.announcementId,
    symbol: input.symbol,
    secName: input.secName,
    title: input.title,
    eventType: classification.eventType,
    sentiment: classification.sentiment,
    impactScore: classification.impactScore,
    disclosedTime: input.disclosedTime,
    availableTime: input.availableTime ?? nowIso,
    confidenceStatus,
    eventFeatures,
    summary,
    keyMetrics,
    citations: verifiedCitations,
    extractionEngine: 'DETERMINISTIC_PARSER',
    createdAt: nowIso,
  };
}
