import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyLlmError,
  computeRetryDelayMs,
  IncrementalThinkStreamParser,
  LlmCircuitBreakerRegistry,
  LlmRequestQueue,
} from './llmResilience.ts';

test('classifyLlmError distinguishes retryable faults from auth/param/circuit faults', () => {
  const e429 = Object.assign(new Error('DeepSeek API 错误 (429): rate limit'), { statusCode: 429 });
  assert.equal(classifyLlmError(e429).retryable, true);
  assert.equal(classifyLlmError(e429).countsTowardCircuit, true);
  assert.equal(classifyLlmError(e429).category, 'HTTP_429');

  const e503 = Object.assign(new Error('MiniMax API 错误 (503): overloaded'), { statusCode: 503 });
  assert.equal(classifyLlmError(e503).retryable, true);
  assert.equal(classifyLlmError(e503).countsTowardCircuit, true);
  assert.equal(classifyLlmError(e503).category, 'HTTP_5XX');

  const eIdle = new Error('DeepSeek 推理流连续 150s 未收到新数据分片（响应停滞）');
  assert.equal(classifyLlmError(eIdle).retryable, true);
  assert.equal(classifyLlmError(eIdle).category, 'TIMEOUT_IDLE');

  const eFirstByte = Object.assign(new Error('MiniMax 首包响应超时 (>45s)'), {
    errorCategory: 'TIMEOUT_FIRST_BYTE' as const,
  });
  assert.equal(classifyLlmError(eFirstByte).retryable, true);
  assert.equal(classifyLlmError(eFirstByte).category, 'TIMEOUT_FIRST_BYTE');

  const e401 = Object.assign(new Error('MiniMax API 错误 (401): invalid key'), { statusCode: 401 });
  assert.equal(classifyLlmError(e401).retryable, false);
  assert.equal(classifyLlmError(e401).countsTowardCircuit, false);
  assert.equal(classifyLlmError(e401).category, 'HTTP_AUTH');

  const e400 = Object.assign(new Error('DeepSeek API 错误 (400): bad model'), { statusCode: 400 });
  assert.equal(classifyLlmError(e400).retryable, false);
  assert.equal(classifyLlmError(e400).countsTowardCircuit, false);
});

test('computeRetryDelayMs applies bounded exponential backoff with symmetric jitter', () => {
  const d1 = computeRetryDelayMs(1, { baseDelayMs: 1000, maxDelayMs: 5000, jitterRatio: 0.2, randomValue: 0.5 });
  const d2 = computeRetryDelayMs(2, { baseDelayMs: 1000, maxDelayMs: 5000, jitterRatio: 0.2, randomValue: 0.5 });
  const d4 = computeRetryDelayMs(4, { baseDelayMs: 1000, maxDelayMs: 5000, jitterRatio: 0.2, randomValue: 0.5 });
  assert.equal(d1, 1000);
  assert.equal(d2, 2000);
  assert.equal(d4, 5000);
});

test('LlmCircuitBreakerRegistry transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED and re-trips on failed probe', () => {
  const breaker = new LlmCircuitBreakerRegistry({
    failureThreshold: 3,
    failureWindowMs: 60_000,
    cooldownMs: 10_000,
    halfOpenMaxProbes: 1,
  });

  const fault = classifyLlmError(Object.assign(new Error('HTTP 503'), { statusCode: 503 }));
  const authFault = classifyLlmError(Object.assign(new Error('HTTP 401'), { statusCode: 401 }));

  // Auth errors must not trip the circuit
  breaker.recordFailure('DEEPSEEK', authFault, 'invalid key', 1000);
  breaker.recordFailure('DEEPSEEK', authFault, 'invalid key', 1100);
  breaker.recordFailure('DEEPSEEK', authFault, 'invalid key', 1200);
  assert.equal(breaker.canExecute('DEEPSEEK', 1300).allowed, true);
  assert.equal(breaker.canExecute('DEEPSEEK', 1300).state, 'CLOSED');

  // 3 transient faults trip to OPEN
  breaker.recordFailure('DEEPSEEK', fault, '503 #1', 2000);
  breaker.recordFailure('DEEPSEEK', fault, '503 #2', 3000);
  const openSnap = breaker.recordFailure('DEEPSEEK', fault, '503 #3', 4000);
  assert.equal(openSnap.state, 'OPEN');
  assert.equal(openSnap.totalTrips, 1);

  const blocked = breaker.canExecute('DEEPSEEK', 8000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.state, 'OPEN');
  assert.equal(blocked.remainingCooldownMs, 6000);

  // After cooldown -> HALF_OPEN allows 1 probe, blocks concurrent 2nd
  const probe1 = breaker.canExecute('DEEPSEEK', 14_500);
  assert.equal(probe1.allowed, true);
  assert.equal(probe1.state, 'HALF_OPEN');
  const probe2 = breaker.canExecute('DEEPSEEK', 14_600);
  assert.equal(probe2.allowed, false);
  assert.equal(probe2.state, 'HALF_OPEN');

  // Failed probe immediately re-opens circuit
  const reOpen = breaker.recordFailure('DEEPSEEK', fault, 'probe failed', 15_000);
  assert.equal(reOpen.state, 'OPEN');
  assert.equal(reOpen.totalTrips, 2);

  // Succeeding probe closes circuit
  const probe3 = breaker.canExecute('DEEPSEEK', 26_000);
  assert.equal(probe3.allowed, true);
  const recovered = breaker.recordSuccess('DEEPSEEK', 26_500);
  assert.equal(recovered.state, 'CLOSED');
  assert.equal(recovered.consecutiveFailures, 0);
});

test('LlmRequestQueue enforces concurrency caps, prioritizes INTERACTIVE over BACKGROUND, and handles AbortSignal', async () => {
  const queue = new LlmRequestQueue({
    maxConcurrentGlobal: 2,
    maxConcurrentPerKey: 1,
    maxQueueSize: 10,
  });

  const order: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  // Occupy DEEPSEEK slot (perKey=1)
  const t1 = queue.enqueue({ key: 'DEEPSEEK', priority: 'BACKGROUND', label: 'bg-1' }, async () => {
    order.push('start:bg-1');
    await firstGate;
    order.push('end:bg-1');
    return 'bg-1';
  });

  // Queue another BACKGROUND then an INTERACTIVE on same key
  const updates: number[] = [];
  const t2 = queue.enqueue(
    {
      key: 'DEEPSEEK',
      priority: 'BACKGROUND',
      label: 'bg-2',
      onQueueUpdate: (u) => updates.push(u.position),
    },
    async () => {
      order.push('start:bg-2');
      return 'bg-2';
    },
  );
  const t3 = queue.enqueue(
    { key: 'DEEPSEEK', priority: 'INTERACTIVE', label: 'interactive-1' },
    async () => {
      order.push('start:interactive-1');
      return 'interactive-1';
    },
  );

  // Aborted waiter should reject without consuming slot
  const ac = new AbortController();
  const tCancelled = queue.enqueue(
    { key: 'DEEPSEEK', priority: 'BACKGROUND', signal: ac.signal },
    async () => {
      order.push('should-not-run');
      return 'never';
    },
  );
  ac.abort();
  await assert.rejects(tCancelled, /取消/);

  // Different provider (MINIMAX) should execute immediately within global limit=2
  const tMini = queue.enqueue({ key: 'MINIMAX', priority: 'INTERACTIVE' }, async () => {
    order.push('start:minimax');
    return 'minimax';
  });
  assert.equal((await tMini).value, 'minimax');

  releaseFirst();
  assert.equal((await t1).value, 'bg-1');
  assert.equal((await t3).value, 'interactive-1');
  assert.equal((await t2).value, 'bg-2');

  assert.deepEqual(order, [
    'start:bg-1',
    'start:minimax',
    'end:bg-1',
    'start:interactive-1',
    'start:bg-2',
  ]);
  assert.ok(updates.length >= 1);
  assert.equal(queue.getStatus().activeGlobal, 0);
  assert.equal(queue.getStatus().waitingTotal, 0);
});

test('IncrementalThinkStreamParser splits <think> tags cleanly across arbitrary chunk boundaries', () => {
  const parser = new IncrementalThinkStreamParser();
  const chunks = [
    '<thi',
    'nk>第一步先核对成交额',
    '放大倍数；</th',
    'ink>\n结论如下：承',
    '接稳健。',
  ];

  let accThink = '';
  let accContent = '';
  for (const c of chunks) {
    const out = parser.pushContent(c);
    accThink += out.thinkingDelta;
    accContent += out.contentDelta;
  }
  const tail = parser.flush();
  accThink += tail.thinkingDelta;
  accContent += tail.contentDelta;

  assert.equal(accThink, '第一步先核对成交额放大倍数；');
  assert.equal(accContent, '\n结论如下：承接稳健。');
});
