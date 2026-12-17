export type LlmCircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type LlmRequestPriority = 'INTERACTIVE' | 'BACKGROUND';

export type LlmErrorCategory =
  | 'CIRCUIT_OPEN'
  | 'TIMEOUT_FIRST_BYTE'
  | 'TIMEOUT_IDLE'
  | 'TIMEOUT_TOTAL'
  | 'HTTP_429'
  | 'HTTP_5XX'
  | 'HTTP_400_PARAM'
  | 'HTTP_AUTH'
  | 'NETWORK_ERROR'
  | 'CANCELLED'
  | 'UNKNOWN';

export interface LlmFaultClassification {
  category: LlmErrorCategory;
  retryable: boolean;
  countsTowardCircuit: boolean;
  statusCode?: number;
  reasonLabel: string;
}

export interface LlmCircuitBreakerConfig {
  failureThreshold: number;
  failureWindowMs: number;
  cooldownMs: number;
  halfOpenMaxProbes: number;
}

export interface LlmCircuitBreakerSnapshot {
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
}

export const DEFAULT_CIRCUIT_BREAKER_CONFIG: LlmCircuitBreakerConfig = {
  failureThreshold: 3,
  failureWindowMs: 120_000,
  cooldownMs: 45_000,
  halfOpenMaxProbes: 1,
};

export function classifyLlmError(err: unknown): LlmFaultClassification {
  const errObj = err as (Error & {
    statusCode?: number;
    errorCategory?: LlmErrorCategory;
    name?: string;
    code?: string;
  }) | null;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const statusCode =
    typeof errObj?.statusCode === 'number' && Number.isFinite(errObj.statusCode)
      ? errObj.statusCode
      : undefined;
  const explicitCat = errObj?.errorCategory;

  if (explicitCat === 'CIRCUIT_OPEN' || /熔断已开启|CIRCUIT_OPEN/i.test(msg)) {
    return {
      category: 'CIRCUIT_OPEN',
      retryable: false,
      countsTowardCircuit: false,
      reasonLabel: '熔断保护开启',
    };
  }

  if (
    explicitCat === 'CANCELLED' ||
    /已取消|CANCELLED/i.test(msg) ||
    (errObj?.name === 'AbortError' && !/超时|IDLE|TOTAL|FIRST_BYTE/i.test(msg))
  ) {
    return {
      category: 'CANCELLED',
      retryable: false,
      countsTowardCircuit: false,
      reasonLabel: '请求已取消',
    };
  }

  if (explicitCat === 'TIMEOUT_FIRST_BYTE' || /首包响应超时|首字节超时/i.test(msg)) {
    return {
      category: 'TIMEOUT_FIRST_BYTE',
      retryable: true,
      countsTowardCircuit: true,
      reasonLabel: '首包响应超时',
    };
  }

  if (explicitCat === 'TIMEOUT_IDLE' || /连续\s*\d+s\s*未收到新数据分片|响应停滞/i.test(msg)) {
    return {
      category: 'TIMEOUT_IDLE',
      retryable: true,
      countsTowardCircuit: true,
      reasonLabel: '流式分片停滞超时',
    };
  }

  if (explicitCat === 'TIMEOUT_TOTAL' || /总耗时超过上限|请求超时/i.test(msg)) {
    return {
      category: 'TIMEOUT_TOTAL',
      retryable: true,
      countsTowardCircuit: true,
      reasonLabel: '总推理超时',
    };
  }

  if (statusCode === 401 || statusCode === 403 || /\((401|403)\)|unauthorized|invalid api key|authentication/i.test(msg)) {
    return {
      category: 'HTTP_AUTH',
      retryable: false,
      countsTowardCircuit: false,
      statusCode: statusCode ?? (msg.includes('403') ? 403 : 401),
      reasonLabel: '密钥鉴权失败',
    };
  }

  if (statusCode === 400 || statusCode === 404 || statusCode === 422) {
    return {
      category: 'HTTP_400_PARAM',
      retryable: false,
      countsTowardCircuit: false,
      statusCode,
      reasonLabel: `请求参数错误 (${statusCode})`,
    };
  }

  if (statusCode === 429 || /\(429\)|rate limit|too many requests|负载过高/i.test(msg)) {
    return {
      category: 'HTTP_429',
      retryable: true,
      countsTowardCircuit: true,
      statusCode: 429,
      reasonLabel: '上游限流 (429)',
    };
  }

  if (
    (statusCode !== undefined && statusCode >= 500) ||
    /\((500|502|503|504)\)|bad gateway|service unavailable|gateway timeout/i.test(msg)
  ) {
    return {
      category: 'HTTP_5XX',
      retryable: true,
      countsTowardCircuit: true,
      statusCode: statusCode ?? 503,
      reasonLabel: `上游服务端异常 (${statusCode ?? '5xx'})`,
    };
  }

  if (
    /fetch failed|network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|terminated|流式连接中断/i.test(
      msg,
    ) ||
    errObj?.code === 'ECONNRESET' ||
    errObj?.code === 'ETIMEDOUT'
  ) {
    return {
      category: 'NETWORK_ERROR',
      retryable: true,
      countsTowardCircuit: true,
      reasonLabel: '网络连接中断',
    };
  }

  return {
    category: 'UNKNOWN',
    retryable: false,
    countsTowardCircuit: false,
    statusCode,
    reasonLabel: '未知非重试异常',
  };
}

export function computeRetryDelayMs(
  retryAttempt: number,
  options?: {
    baseDelayMs?: number;
    maxDelayMs?: number;
    jitterRatio?: number;
    randomValue?: number;
  },
): number {
  const attempt = Math.max(1, Math.floor(retryAttempt));
  const baseDelayMs = Math.max(1, options?.baseDelayMs ?? 1200);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 8000);
  const jitterRatio = Math.min(0.4, Math.max(0, options?.jitterRatio ?? 0.2));
  const exp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
  const rnd = options?.randomValue ?? Math.random();
  const factor = 1 + (rnd * 2 - 1) * jitterRatio;
  return Math.max(1, Math.round(exp * factor));
}

interface InternalCircuitEntry {
  state: LlmCircuitState;
  consecutiveFailures: number;
  failureTimestamps: number[];
  lastFailureAtMs: number | null;
  lastFailureReason: string | null;
  openUntilMs: number | null;
  halfOpenInFlight: number;
  totalSuccesses: number;
  totalFailures: number;
  totalTrips: number;
}

export class LlmCircuitBreakerRegistry {
  private readonly cfg: LlmCircuitBreakerConfig;
  private readonly entries = new Map<string, InternalCircuitEntry>();

  constructor(config?: Partial<LlmCircuitBreakerConfig>) {
    this.cfg = {
      ...DEFAULT_CIRCUIT_BREAKER_CONFIG,
      ...config,
    };
  }

  private getOrCreate(key: string): InternalCircuitEntry {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        state: 'CLOSED',
        consecutiveFailures: 0,
        failureTimestamps: [],
        lastFailureAtMs: null,
        lastFailureReason: null,
        openUntilMs: null,
        halfOpenInFlight: 0,
        totalSuccesses: 0,
        totalFailures: 0,
        totalTrips: 0,
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  canExecute(
    key: string,
    nowMs = Date.now(),
  ): {
    allowed: boolean;
    state: LlmCircuitState;
    remainingCooldownMs: number;
    reason: string | null;
  } {
    const entry = this.getOrCreate(key);
    if (entry.state === 'OPEN') {
      const remaining = Math.max(0, (entry.openUntilMs ?? 0) - nowMs);
      if (remaining > 0) {
        return {
          allowed: false,
          state: 'OPEN',
          remainingCooldownMs: remaining,
          reason: entry.lastFailureReason,
        };
      }
      entry.state = 'HALF_OPEN';
      entry.halfOpenInFlight = 0;
    }

    if (entry.state === 'HALF_OPEN') {
      if (entry.halfOpenInFlight >= this.cfg.halfOpenMaxProbes) {
        return {
          allowed: false,
          state: 'HALF_OPEN',
          remainingCooldownMs: 1000,
          reason: '半开探测请求进行中',
        };
      }
      entry.halfOpenInFlight += 1;
      return {
        allowed: true,
        state: 'HALF_OPEN',
        remainingCooldownMs: 0,
        reason: null,
      };
    }

    return {
      allowed: true,
      state: 'CLOSED',
      remainingCooldownMs: 0,
      reason: null,
    };
  }

  recordSuccess(key: string, _nowMs = Date.now()): LlmCircuitBreakerSnapshot {
    const entry = this.getOrCreate(key);
    entry.state = 'CLOSED';
    entry.consecutiveFailures = 0;
    entry.failureTimestamps = [];
    entry.openUntilMs = null;
    entry.halfOpenInFlight = 0;
    entry.totalSuccesses += 1;
    return this.getSnapshot(key, _nowMs);
  }

  recordFailure(
    key: string,
    classification: LlmFaultClassification,
    message: string,
    nowMs = Date.now(),
  ): LlmCircuitBreakerSnapshot {
    const entry = this.getOrCreate(key);
    if (entry.state === 'HALF_OPEN') {
      entry.halfOpenInFlight = Math.max(0, entry.halfOpenInFlight - 1);
    }

    if (!classification.countsTowardCircuit) {
      return this.getSnapshot(key, nowMs);
    }

    entry.totalFailures += 1;
    entry.lastFailureAtMs = nowMs;
    entry.lastFailureReason = `${classification.reasonLabel}: ${message.slice(0, 140)}`;
    entry.consecutiveFailures += 1;
    entry.failureTimestamps = entry.failureTimestamps.filter(
      (ts) => nowMs - ts <= this.cfg.failureWindowMs,
    );
    entry.failureTimestamps.push(nowMs);

    const shouldTrip =
      entry.state === 'HALF_OPEN' ||
      entry.consecutiveFailures >= this.cfg.failureThreshold ||
      entry.failureTimestamps.length >= this.cfg.failureThreshold;

    if (shouldTrip) {
      if (entry.state !== 'OPEN') {
        entry.totalTrips += 1;
      }
      entry.state = 'OPEN';
      entry.openUntilMs = nowMs + this.cfg.cooldownMs;
      entry.halfOpenInFlight = 0;
    }

    return this.getSnapshot(key, nowMs);
  }

  releaseHalfOpenProbe(key: string): void {
    const entry = this.entries.get(key);
    if (entry && entry.state === 'HALF_OPEN') {
      entry.halfOpenInFlight = Math.max(0, entry.halfOpenInFlight - 1);
    }
  }

  getSnapshot(key: string, nowMs = Date.now()): LlmCircuitBreakerSnapshot {
    const entry = this.getOrCreate(key);
    let effectiveState = entry.state;
    let remaining = 0;
    if (entry.state === 'OPEN') {
      remaining = Math.max(0, (entry.openUntilMs ?? 0) - nowMs);
      if (remaining === 0) {
        effectiveState = 'HALF_OPEN';
      }
    }
    const recentInWin = entry.failureTimestamps.filter(
      (ts) => nowMs - ts <= this.cfg.failureWindowMs,
    ).length;

    return {
      key,
      state: effectiveState,
      consecutiveFailures: entry.consecutiveFailures,
      recentFailuresInWindow: recentInWin,
      lastFailureAt: entry.lastFailureAtMs ? new Date(entry.lastFailureAtMs).toISOString() : null,
      lastFailureReason: entry.lastFailureReason,
      openUntil: entry.openUntilMs && remaining > 0 ? new Date(entry.openUntilMs).toISOString() : null,
      remainingCooldownMs: remaining,
      totalSuccesses: entry.totalSuccesses,
      totalFailures: entry.totalFailures,
      totalTrips: entry.totalTrips,
    };
  }

  listSnapshots(nowMs = Date.now()): LlmCircuitBreakerSnapshot[] {
    return Array.from(this.entries.keys()).map((key) => this.getSnapshot(key, nowMs));
  }

  reset(key?: string): void {
    if (key) {
      this.entries.delete(key);
    } else {
      this.entries.clear();
    }
  }
}

export interface LlmQueueUpdateInfo {
  position: number;
  waitingCount: number;
  activeCount: number;
  keyActiveCount: number;
}

export interface LlmQueueStatusSnapshot {
  activeGlobal: number;
  maxConcurrentGlobal: number;
  maxConcurrentPerKey: number;
  waitingTotal: number;
  byKey: Record<string, { active: number; waiting: number }>;
}

interface QueuedWaiter {
  id: number;
  key: string;
  priority: LlmRequestPriority;
  enqueuedAtMs: number;
  label?: string;
  signal?: AbortSignal;
  abortHandler?: () => void;
  onQueueUpdate?: (info: LlmQueueUpdateInfo) => void;
  resolveGrant: (grant: { waitMs: number; release: () => void }) => void;
  rejectGrant: (err: Error) => void;
}

export class LlmRequestQueue {
  private readonly maxConcurrentGlobal: number;
  private readonly maxConcurrentPerKey: number;
  private readonly maxQueueSize: number;
  private activeGlobal = 0;
  private readonly activeByKey = new Map<string, number>();
  private readonly waiters: QueuedWaiter[] = [];
  private nextId = 1;

  constructor(options?: {
    maxConcurrentGlobal?: number;
    maxConcurrentPerKey?: number;
    maxQueueSize?: number;
  }) {
    this.maxConcurrentGlobal = Math.max(1, options?.maxConcurrentGlobal ?? 3);
    this.maxConcurrentPerKey = Math.max(1, options?.maxConcurrentPerKey ?? 2);
    this.maxQueueSize = Math.max(1, options?.maxQueueSize ?? 24);
  }

  private getKeyActive(key: string): number {
    return this.activeByKey.get(key) ?? 0;
  }

  private canStartKey(key: string): boolean {
    return (
      this.activeGlobal < this.maxConcurrentGlobal &&
      this.getKeyActive(key) < this.maxConcurrentPerKey
    );
  }

  private notifyWaiters(): void {
    let interactivePos = 0;
    let totalPos = 0;
    for (const w of this.waiters) {
      totalPos += 1;
      if (w.priority === 'INTERACTIVE') interactivePos += 1;
      try {
        w.onQueueUpdate?.({
          position: w.priority === 'INTERACTIVE' ? interactivePos : totalPos,
          waitingCount: this.waiters.length,
          activeCount: this.activeGlobal,
          keyActiveCount: this.getKeyActive(w.key),
        });
      } catch {
        // ignore listener errors
      }
    }
  }

  private acquireSlot(key: string, enqueuedAtMs: number): { waitMs: number; release: () => void } {
    this.activeGlobal += 1;
    this.activeByKey.set(key, this.getKeyActive(key) + 1);
    let released = false;
    return {
      waitMs: Math.max(0, Date.now() - enqueuedAtMs),
      release: () => {
        if (released) return;
        released = true;
        this.activeGlobal = Math.max(0, this.activeGlobal - 1);
        const cur = this.getKeyActive(key);
        if (cur <= 1) {
          this.activeByKey.delete(key);
        } else {
          this.activeByKey.set(key, cur - 1);
        }
        this.pump();
      },
    };
  }

  private pump(): void {
    while (this.waiters.length > 0 && this.activeGlobal < this.maxConcurrentGlobal) {
      const nextIdx = this.waiters.findIndex((w) => this.canStartKey(w.key));
      if (nextIdx < 0) break;
      const [waiter] = this.waiters.splice(nextIdx, 1);
      if (waiter.signal && waiter.abortHandler) {
        waiter.signal.removeEventListener('abort', waiter.abortHandler);
      }
      if (waiter.signal?.aborted) {
        const cancelErr = new Error('AI 队列等待请求已取消');
        (cancelErr as Error & { errorCategory?: LlmErrorCategory }).errorCategory = 'CANCELLED';
        waiter.rejectGrant(cancelErr);
        continue;
      }
      waiter.resolveGrant(this.acquireSlot(waiter.key, waiter.enqueuedAtMs));
    }
    if (this.waiters.length > 0) {
      this.notifyWaiters();
    }
  }

  private insertWaiterSorted(waiter: QueuedWaiter): void {
    if (waiter.priority === 'INTERACTIVE') {
      const firstBgIdx = this.waiters.findIndex((w) => w.priority === 'BACKGROUND');
      if (firstBgIdx >= 0) {
        this.waiters.splice(firstBgIdx, 0, waiter);
        return;
      }
    }
    this.waiters.push(waiter);
  }

  async enqueue<T>(
    options: {
      key: string;
      priority: LlmRequestPriority;
      label?: string;
      signal?: AbortSignal;
      onQueueUpdate?: (info: LlmQueueUpdateInfo) => void;
    },
    task: () => Promise<T>,
  ): Promise<{ value: T; queueWaitMs: number }> {
    if (options.signal?.aborted) {
      const cancelErr = new Error('AI 请求在入队前已取消');
      (cancelErr as Error & { errorCategory?: LlmErrorCategory }).errorCategory = 'CANCELLED';
      throw cancelErr;
    }

    const enqueuedAtMs = Date.now();
    let grant: { waitMs: number; release: () => void };

    if (this.canStartKey(options.key)) {
      grant = this.acquireSlot(options.key, enqueuedAtMs);
    } else {
      if (this.waiters.length >= this.maxQueueSize) {
        throw new Error(
          `AI 请求调度队列已满（当前排队 ${this.waiters.length} 个），请稍候再试。`,
        );
      }
      grant = await new Promise<{ waitMs: number; release: () => void }>((resolveGrant, rejectGrant) => {
        const waiter: QueuedWaiter = {
          id: this.nextId++,
          key: options.key,
          priority: options.priority,
          enqueuedAtMs,
          label: options.label,
          signal: options.signal,
          onQueueUpdate: options.onQueueUpdate,
          resolveGrant,
          rejectGrant,
        };
        if (options.signal) {
          waiter.abortHandler = () => {
            const idx = this.waiters.findIndex((w) => w.id === waiter.id);
            if (idx >= 0) {
              this.waiters.splice(idx, 1);
              this.notifyWaiters();
            }
            const cancelErr = new Error('AI 队列等待请求已取消');
            (cancelErr as Error & { errorCategory?: LlmErrorCategory }).errorCategory = 'CANCELLED';
            rejectGrant(cancelErr);
          };
          options.signal.addEventListener('abort', waiter.abortHandler, { once: true });
        }
        this.insertWaiterSorted(waiter);
        this.notifyWaiters();
      });
    }

    try {
      const value = await task();
      return { value, queueWaitMs: grant.waitMs };
    } finally {
      grant.release();
    }
  }

  getStatus(): LlmQueueStatusSnapshot {
    const byKey: Record<string, { active: number; waiting: number }> = {};
    for (const [k, active] of this.activeByKey.entries()) {
      byKey[k] = { active, waiting: 0 };
    }
    for (const w of this.waiters) {
      if (!byKey[w.key]) byKey[w.key] = { active: 0, waiting: 0 };
      byKey[w.key].waiting += 1;
    }
    return {
      activeGlobal: this.activeGlobal,
      maxConcurrentGlobal: this.maxConcurrentGlobal,
      maxConcurrentPerKey: this.maxConcurrentPerKey,
      waitingTotal: this.waiters.length,
      byKey,
    };
  }

  clearForTests(): void {
    while (this.waiters.length > 0) {
      const w = this.waiters.pop()!;
      if (w.signal && w.abortHandler) {
        w.signal.removeEventListener('abort', w.abortHandler);
      }
      w.rejectGrant(new Error('测试清理队列'));
    }
    this.activeGlobal = 0;
    this.activeByKey.clear();
  }
}

/**
 * Incrementally extracts <think>...</think> spans from content chunks even when tags
 * are split across arbitrary SSE token boundaries.
 */
export class IncrementalThinkStreamParser {
  private inThink = false;
  private carry = '';

  pushContent(chunk: string): { thinkingDelta: string; contentDelta: string } {
    if (!chunk) return { thinkingDelta: '', contentDelta: '' };
    let buf = this.carry + chunk;
    this.carry = '';
    let thinkingDelta = '';
    let contentDelta = '';

    while (buf.length > 0) {
      if (!this.inThink) {
        const openIdx = buf.search(/<think>/i);
        if (openIdx >= 0) {
          contentDelta += buf.slice(0, openIdx);
          buf = buf.slice(openIdx + '<think>'.length);
          this.inThink = true;
          continue;
        }
        const partialIdx = this.findPartialTagSuffix(buf, '<think>');
        if (partialIdx >= 0) {
          contentDelta += buf.slice(0, partialIdx);
          this.carry = buf.slice(partialIdx);
          break;
        }
        contentDelta += buf;
        break;
      } else {
        const closeIdx = buf.search(/<\/think>/i);
        if (closeIdx >= 0) {
          thinkingDelta += buf.slice(0, closeIdx);
          buf = buf.slice(closeIdx + '</think>'.length);
          this.inThink = false;
          continue;
        }
        const partialIdx = this.findPartialTagSuffix(buf, '</think>');
        if (partialIdx >= 0) {
          thinkingDelta += buf.slice(0, partialIdx);
          this.carry = buf.slice(partialIdx);
          break;
        }
        thinkingDelta += buf;
        break;
      }
    }

    return { thinkingDelta, contentDelta };
  }

  flush(): { thinkingDelta: string; contentDelta: string } {
    if (!this.carry) return { thinkingDelta: '', contentDelta: '' };
    const rest = this.carry;
    this.carry = '';
    return this.inThink
      ? { thinkingDelta: rest, contentDelta: '' }
      : { thinkingDelta: '', contentDelta: rest };
  }

  private findPartialTagSuffix(buf: string, targetTag: string): number {
    const lowerBuf = buf.toLowerCase();
    const maxCheck = Math.min(buf.length, targetTag.length - 1);
    for (let len = maxCheck; len >= 1; len--) {
      if (targetTag.startsWith(lowerBuf.slice(buf.length - len))) {
        return buf.length - len;
      }
    }
    return -1;
  }
}
