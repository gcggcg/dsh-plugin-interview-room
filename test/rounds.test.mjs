/**
 * 轮次回归测试：客户端改选轮次后必须真正影响出题范围。
 * 运行：`node --test test/rounds.test.mjs`
 */

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createService } from '../src/host/service.js';

const SESSION = 'rounds-session-1';
const ctx = { get: () => undefined };

function fakeLlm() {
  let planCalls = 0;
  return {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake-model' }),
    streamText: async () => '',
    callJson: async (system, user, opts = {}) => {
      const max = opts.maxTokens ?? 0;
      if (max === 1200) {
        return {
          company: '云杉科技',
          role: '高级后端工程师',
          seniority: '资深',
          mustHave: ['Go', 'MySQL', '高并发'],
          niceToHave: ['Kubernetes'],
          keywords: ['Go', 'MySQL', '高并发'],
          domain: '企业服务',
          roundFocus: { 1: ['Go 基础'], 2: ['系统设计'], 3: ['架构取舍'] },
        };
      }
      planCalls += 1;
      const tag = planCalls;
      const round = Number((String(user).match(/为第\s*(\d)\s*轮面试/) || [])[1] || 1);
      return {
        questions: [
          {
            question: `第${tag}组（第${round}轮）：介绍一下你最近做的高并发系统。`,
            dimension: '专业能力',
            difficulty: 'medium',
            relevance: 0.95,
            reference: '参考答案',
            keyPoints: ['指标'],
          },
        ],
      };
    },
  };
}

test('planInterview 尊重传入轮次，并在重新选择后更新题目范围', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-rounds-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const service = createService(ctx, { getLlm: fakeLlm });

  await service.importResume({
    sessionId: SESSION,
    cwd,
    name: '简历.txt',
    mime: 'text/plain',
    dataBase64: Buffer.from('张伟\n5 年 Go 后端，负责订单系统，支撑 8k QPS。', 'utf8').toString('base64'),
  });
  await service.setJob({ sessionId: SESSION, cwd, text: '负责高并发交易系统，要求精通 Go、MySQL、Kubernetes。' });

  const first = await service.planInterview({ sessionId: SESSION, cwd, rounds: [1, 2, 3] });
  const roundsUsed = [...new Set(first.plan.questions.map((q) => q.round))].sort();
  assert.deepEqual(roundsUsed, [1, 2, 3], '三轮都要出题');
  assert.deepEqual(first.state.rounds, [1, 2, 3]);

  const second = await service.planInterview({ sessionId: SESSION, cwd, rounds: [2] });
  const roundsSecond = [...new Set(second.plan.questions.map((q) => q.round))];
  assert.deepEqual(roundsSecond, [2], '改选后只出第 2 轮');
  assert.deepEqual(second.state.rounds, [2]);
  assert.notDeepEqual(
    second.plan.questions.map((q) => q.question),
    first.plan.questions.filter((q) => q.round === 2).map((q) => q.question),
    '重新生成后题干应变化（id 只是序号，不能用来判断）',
  );
});

test('某一轮出题失败时保留其余轮次，并回传失败轮次', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-partial-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  let seq = 0;
  const llm = {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake-model' }),
    streamText: async () => '',
    callJson: async (system, user, opts = {}) => {
      const max = opts.maxTokens ?? 0;
      if (max === 1200) {
        return {
          company: '云杉科技',
          role: '高级后端工程师',
          seniority: '资深',
          mustHave: ['Go', 'MySQL', '高并发'],
          niceToHave: ['Kubernetes'],
          keywords: ['Go', 'MySQL', '高并发'],
          domain: '企业服务',
          roundFocus: { 1: ['Go 基础'], 2: ['系统设计'], 3: ['架构取舍'] },
        };
      }
      // 模拟第 2 轮时上游模型流式响应失败
      if (String(user).indexOf('第 2 轮') >= 0) {
        throw new Error('上游模型服务报错：流式响应失败');
      }
      seq += 1;
      return {
        questions: [
          { question: `介绍一下你最近做的高并发系统（第 ${seq} 次）。`, category: '技术深度', relevance: 90, points: ['指标', '取舍', '结果'], reference: '参考答案' },
        ],
      };
    },
  };

  const service = createService(ctx, { getLlm: () => llm });
  await service.importResume({
    sessionId: SESSION,
    cwd,
    name: '简历.txt',
    mime: 'text/plain',
    dataBase64: Buffer.from('张伟\n5 年 Go 后端，负责订单系统，支撑 8k QPS。', 'utf8').toString('base64'),
  });
  await service.setJob({ sessionId: SESSION, cwd, text: '负责高并发交易系统，要求精通 Go、MySQL、Kubernetes。' });

  const result = await service.planInterview({ sessionId: SESSION, cwd, rounds: [1, 2] });

  assert.deepEqual(result.failedRounds, [2], '应回传失败的第 2 轮');
  assert.deepEqual(result.plan.failedRounds, [2], '落库的计划要记下失败轮次');
  assert.ok(result.plan.questions.length > 0, '第 1 轮的题目必须保留');
  assert.ok(
    result.plan.questions.some((item) => String(item.question).indexOf('高并发系统') >= 0),
    '模型产出的第 1 轮题目要在结果里',
  );
});
