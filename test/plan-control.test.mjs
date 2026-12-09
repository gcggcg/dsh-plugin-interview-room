/**
 * 出题控制测试：Top 题量 + 随时停止。
 *
 * 覆盖三条产品要求：
 * 1. 生成前可设题量（1-20），按设定数量生成；
 * 2. 生成中可停止，已生成的题保留、可直接开始面试；
 * 3. 无论全部还是 Top，所选轮次必须全部覆盖；Top < 轮次数时报错。
 *
 * 运行：`node --test test/plan-control.test.mjs`
 */

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createService } from '../src/host/service.js';

const SESSION = 'test-plan-control';

/** 假模型：画像 / 岗位分析 / 逐题出题；每题延迟 delayMs，便于在生成中途“停止”。 */
function fakeCallJson({ delayMs = 0 } = {}) {
  let seq = 0;
  const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
  return async (system, user, opts = {}) => {
    const max = opts.maxTokens ?? 0;
    if (max === 3600) {
      return {
        summary: '张伟，8 年后端经验，主导订单系统重构，Go/MySQL/Redis/Kafka，简历未写团队规模。',
        highlights: ['主导订单重构', '8k QPS'],
        concerns: ['未写团队规模'],
        keywords: ['Go', '高并发', 'MySQL'],
        seniority: '资深',
        years: 8,
        targetRole: '高级后端工程师',
      };
    }
    if (max === 1200) {
      return {
        company: '云杉科技',
        role: '高级后端工程师',
        seniority: '资深',
        mustHave: ['Go', 'MySQL', '高并发'],
        keywords: ['Go', 'MySQL'],
        roundFocus: { 1: ['Go 基础'], 2: ['系统设计'], 3: ['架构取舍'] },
      };
    }
    await sleep(delayMs);
    seq += 1;
    return {
      questions: [
        {
          question: `第 ${seq} 题：讲讲你做过的一次高并发优化，关键指标是多少？`,
          category: '深度',
          relevance: 90,
          points: ['背景', '做法', '指标'],
          reference: '结论先行，再补 QPS、延迟、成本三个指标。',
        },
      ],
    };
  };
}

function fakeCtx(cwd) {
  return {
    get(name) {
      if (name === 'agentPresets') return { presetForSession: () => 'interview-room' };
      if (name === 'agents') return { get: (id) => (id === SESSION ? { session: { id: SESSION } } : undefined) };
      if (name === 'workingDirectory') return { get: () => cwd, ensure: () => cwd, defaultDirectory: cwd };
      return undefined;
    },
  };
}

async function setup(t, options = {}) {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-plan-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const llm = {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake-model' }),
    streamText: async () => '',
    callJson: fakeCallJson(options),
  };
  const service = createService(fakeCtx(cwd), { getLlm: () => llm });
  await service.importResume({
    sessionId: SESSION,
    name: 'resume.txt',
    mime: 'text/plain',
    dataBase64: Buffer.from('张伟\n8 年后端，负责订单系统重构，8k QPS，Go/MySQL。\n', 'utf8').toString('base64'),
  });
  await service.setJob({ sessionId: SESSION, text: '岗位：高级后端工程师，要求 Go、MySQL、高并发。' });
  await service.setRounds({ sessionId: SESSION, rounds: [1, 2, 3] });
  return service;
}

const waitFor = async (check, { timeoutMs = 8000, intervalMs = 20 } = {}) => {
  const startedAt = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - startedAt > timeoutMs) throw new Error('waitFor 超时');
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
};

test('Top 题量：数量准确且每轮都有题', async (t) => {
  const service = await setup(t);
  const planned = await service.planInterview({ sessionId: SESSION, top: 5 });
  assert.equal(planned.plan.total, 5, '指定 5 题就只生成 5 题');
  assert.equal(planned.plan.questions.length, 5);
  assert.equal(planned.plan.top, 5);
  const rounds = new Set(planned.plan.questions.map((question) => question.round));
  assert.deepEqual([...rounds].sort(), [1, 2, 3], '所选 3 轮必须全部有题');
});

test('Top 校验：小于轮次数、越界、非数字都要报错', async (t) => {
  const service = await setup(t);

  await assert.rejects(() => service.planInterview({ sessionId: SESSION, top: 2 }), (error) => {
    assert.equal(error.code, 'PLAN/TOP_TOO_SMALL');
    assert.match(error.message, /3 轮/, '提示要说明选了几轮');
    assert.match(error.message, /缺轮次/);
    return true;
  });

  for (const top of [0, 21, -3]) {
    await assert.rejects(() => service.planInterview({ sessionId: SESSION, top }), (error) => {
      assert.equal(error.code, 'PLAN/TOP_INVALID', `top=${top} 应报 TOP_INVALID`);
      return true;
    });
  }
});

test('生成中停止：保留已生成题目，并能直接用它们开始面试', async (t) => {
  const service = await setup(t, { delayMs: 40 });
  const running = service.planInterview({ sessionId: SESSION, top: 12 });

  /* 等两道题落盘后再停：验证“已生成的保留、未生成的作废”。 */
  await waitFor(async () => {
    const snapshot = await service.getState({ sessionId: SESSION });
    const questions = snapshot.state?.plan?.questions ?? [];
    return questions.length >= 2;
  });

  const stopped = await service.stopPlan({ sessionId: SESSION });
  assert.equal(stopped.stopped, true, 'stopPlan 应命中正在运行的任务');

  const result = await running;
  assert.equal(result.stopped, true, 'planInterview 应标记 stopped');
  assert.equal(result.plan.inProgress, false);
  const kept = result.plan.questions.length;
  assert(kept >= 2, `至少保留已生成的 2 题，实际 ${kept}`);
  assert(kept < 12, '不应把 12 题全部生成完');

  const started = await service.startInterview({ sessionId: SESSION, mode: 'all' });
  assert.deepEqual(started.active.questionIds, result.plan.questions.map((question) => question.id));
  assert.equal(started.state.stage, 'interviewing');
});

test('开始面试会顺带停止在跑的生成（不会卡住）', async (t) => {
  const service = await setup(t, { delayMs: 40 });
  const running = service.planInterview({ sessionId: SESSION, top: 12 });
  await waitFor(async () => {
    const snapshot = await service.getState({ sessionId: SESSION });
    return (snapshot.state?.plan?.questions ?? []).length >= 1;
  });
  /* 不先调 stopPlan，直接开始面试：宿主应自己打断生成并进入面试。 */
  const started = await service.startInterview({ sessionId: SESSION, mode: 'all' });
  assert(started.active.questionIds.length >= 1, '应至少有一道题可答');
  const result = await running;
  assert.equal(result.stopped, true);
});
