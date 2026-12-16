import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cancelResearchRun,
  getEffectiveHarnessSkills,
  promoteRunToOpportunityThesis,
  resumeResearchRun,
  reviewResearchRun,
  startResearchRun,
} from '../server/aiHarnessService.ts';
import { InvestmentStore } from '../server/storage.ts';

test('aiHarnessService enforces paused skills, durable pause/resume, cancel, review, and thesis promotion', async () => {
  const store = new InvestmentStore(':memory:');
  try {
    // 1. Pausing a skill blocks execution server-side
    store.setSkillStatusOverride('skill-data-quality', 'PAUSED');
    const pausedSkills = getEffectiveHarnessSkills(store);
    assert.equal(pausedSkills.find((s) => s.id === 'skill-data-quality')?.status, 'PAUSED');

    await assert.rejects(
      () =>
        startResearchRun(store, {
          skillId: 'skill-data-quality',
          symbol: '600519.SH',
        }),
      /PAUSED/,
    );

    // 2. Re-enabling allows durable checkpoint run (pause after step 1 -> resume -> completed)
    store.setSkillStatusOverride('skill-data-quality', 'ACTIVE');
    const pausedRun = await startResearchRun(store, {
      skillId: 'skill-data-quality',
      symbol: '600519.SH',
      pauseAfterStep: 1,
    });
    assert.equal(pausedRun.status, 'PAUSED');
    assert.equal(pausedRun.currentStepIndex, 2);

    const completedRun = await resumeResearchRun(store, pausedRun.runId);
    assert.equal(completedRun.status, 'COMPLETED');
    assert.ok(completedRun.epistemicBreakdown);
    assert.ok(completedRun.epistemicBreakdown.facts.length > 0);
    assert.ok(completedRun.epistemicBreakdown.unknowns.length > 0);
    assert.ok(completedRun.epistemicBreakdown.invalidationConditions.length > 0);
    assert.equal(completedRun.reviewStatus, 'PENDING_REVIEW');

    // 3. Human review sign-off persists cleanly
    const reviewed = reviewResearchRun(store, completedRun.runId, 'APPROVED', '核对事实与缺口清晰，采纳结论');
    assert.equal(reviewed.reviewStatus, 'APPROVED');
    assert.equal(reviewed.reviewNote, '核对事实与缺口清晰，采纳结论');
    assert.ok(reviewed.reviewedAt);

    // 4. Promote to FR-08 OpportunityThesis (strictly research-only, never trading)
    const { run: linkedRun, thesis } = promoteRunToOpportunityThesis(store, completedRun.runId);
    assert.ok(linkedRun.linkedThesisId);
    assert.equal(thesis.thesisId, linkedRun.linkedThesisId);
    assert.equal(thesis.symbol, '600519.SH');
    assert.equal(thesis.status, 'VERIFIED');

    // 5. Cancelling a paused run prevents future resume
    const anotherPaused = await startResearchRun(store, {
      skillId: 'skill-data-quality',
      symbol: '600036.SH',
      pauseAfterStep: 0,
    });
    const cancelled = cancelResearchRun(store, anotherPaused.runId);
    assert.equal(cancelled.status, 'CANCELLED');
    await assert.rejects(() => resumeResearchRun(store, cancelled.runId), /已取消/);
  } finally {
    store.close();
  }
});

test('aiHarnessService parses DeepSeek epistemic breakdown, token usage, and model routing deterministically', async () => {
  const store = new InvestmentStore(':memory:');
  const prevKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'unit-test-dummy-key';

  try {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  summary: '基于本地财报与行情核查，现金流质量稳健但估值安全边际待跟踪。',
                  headline: '财务质量与估值审慎核查',
                  primaryConclusion: '基本面稳健，需关注高基数下增速放缓风险。',
                  portfolioRiskNotice: '仅限研究参考，调仓须走组合 RMS 审批。',
                  verificationScoreNote: '已核对本地行情与财报记录。',
                  epistemicBreakdown: {
                    facts: ['当前样本库已记录 600519.SH 基本信息'],
                    calculations: ['已核验工具返回字段完整度'],
                    assumptions: ['假设后续季度渠道库存未显著恶化'],
                    inferences: ['盈利质量在短期内具备韧性'],
                    unknowns: ['缺少实时事前一致预期数据（UNAVAILABLE）'],
                    invalidationConditions: ['若单季经营现金流净额同比转负，本结论失效'],
                  },
                  citations: [],
                  counterThesisPoints: [
                    {
                      claim: '若高端需求疲软导致批价承压，高毛利假设将面临重估。',
                      severity: 'HIGH',
                    },
                  ],
                }),
              },
            },
          ],
          usage: {
            prompt_tokens: 420,
            completion_tokens: 185,
            total_tokens: 605,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const run = await startResearchRun(
      store,
      {
        skillId: 'skill-financial-analysis',
        symbol: '600519.SH',
        requestedModel: 'deepseek-flash',
        maxToolTurns: 2,
      },
      { fetchImpl: mockFetch },
    );

    assert.equal(run.status, 'COMPLETED');
    assert.equal(run.modelUsed, 'deepseek-flash');
    assert.equal(run.maxToolTurns, 2);
    assert.equal(run.tokenUsage?.totalTokens, 605);
    assert.equal(run.epistemicBreakdown?.invalidationConditions[0], '若单季经营现金流净额同比转负，本结论失效');
    assert.equal(run.counterThesis?.counterThesisPoints[0]?.severity, 'HIGH');
  } finally {
    if (prevKey === undefined) {
      delete process.env.DEEPSEEK_API_KEY;
    } else {
      process.env.DEEPSEEK_API_KEY = prevKey;
    }
    store.close();
  }
});
