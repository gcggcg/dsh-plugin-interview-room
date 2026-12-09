import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createService } from '../src/host/service.js';
import { loadOrCreateState, saveState } from '../src/host/state.js';
import { ensureRoom, resolveInside } from '../src/host/paths.js';

const SESSION = 'reset-step-session';

/** 造一个只实现 get 的最小 ctx。 */
function makeCtx() {
  return { get: () => undefined, logger: { info() {}, warn() {} } };
}

/** 造一个只满足重置流程的 fake llm。 */
function makeLlm() {
  return {
    callJson: async () => ({}),
    selection: () => ({ provider: 'p', model: 'm' }),
    setModel: async (next) => next,
  };
}

/** 写入一份“已完成到优化”的状态，并放一个真实的简历文件。 */
async function seed(cwd, overrides = {}) {
  const layout = ensureRoom(cwd, SESSION);
  const seeded = await loadOrCreateState(cwd, SESSION);
  const state = seeded.state;
  state.resume = { name: '简历.txt', ext: 'txt', path: 'files/resume/简历.txt', text: '五年 Go 后端', chars: 8, bytes: 20, meta: null, importedAt: Date.now() };
  state.job = { url: 'https://example.com/job', title: 'Java', company: '示例', jdText: 'JD', analysis: { role: 'Java' }, fetchedAt: Date.now(), note: null };
  state.rounds = [1, 2];
  state.plan = { createdAt: Date.now(), total: 2, maxSelectable: 2, rounds: [1, 2], questions: [{ id: 'r1q1', round: 1, question: '问题', points: [], reference: '' }] };
  state.active = { startedAt: Date.now(), mode: 'all', questionIds: ['r1q1'] };
  state.answers = { r1q1: { text: '答案', at: Date.now(), input: 'text', score: { total: 80 } } };
  state.report = { overallScore: 80, files: { md: 'files/reports/report.md' } };
  state.optimized = { file: 'files/resume/optimized/x.txt', compare: { md: 'files/compare/compare.md' } };
  state.stage = 'optimized';
  Object.assign(state, overrides);
  await saveState(cwd, SESSION, state);
  await mkdir(layout.resumeDir, { recursive: true });
  await writeFile(resolveInside(layout.resumeDir, '简历.txt'), 'x', 'utf8');
  return { state, layout };
}

/** 建立临时工作目录并在测试结束后清理。 */
async function makeCwd(t) {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-reset-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  return cwd;
}

test('resetStep 未知步骤被拒绝', async (t) => {
  const cwd = await makeCwd(t);
  const service = createService(makeCtx(), { getLlm: makeLlm });
  await assert.rejects(() => service.resetStep({ sessionId: SESSION, cwd, step: 'nope' }), (error) => {
    assert.equal(error.code, 'RESET/STEP_INVALID');
    return true;
  });
});

test('resetStep(resume) 清空简历与下游产物及文件', async (t) => {
  const cwd = await makeCwd(t);
  const { layout } = await seed(cwd);
  const service = createService(makeCtx(), { getLlm: makeLlm });

  const result = await service.resetStep({ sessionId: SESSION, cwd, step: 'resume' });

  assert.equal(result.state.resume, null);
  assert.equal(result.state.job, null);
  assert.equal(result.state.plan, null);
  assert.equal(result.state.report, null);
  assert.equal(result.state.optimized, null);
  assert.deepEqual(result.state.rounds, []);
  assert.equal(result.state.stage, 'idle');
  assert.deepEqual(await readdir(layout.resumeDir).then((names) => names.filter((name) => name !== 'optimized')), []);
  assert.equal(result.progress.total, 0);
});

test('resetStep(report) 只清报告及优化稿，保留简历与题目', async (t) => {
  const cwd = await makeCwd(t);
  await seed(cwd);
  const service = createService(makeCtx(), { getLlm: makeLlm });

  const result = await service.resetStep({ sessionId: SESSION, cwd, step: 'report' });

  assert.equal(result.state.report, null);
  assert.equal(result.state.optimized, null);
  assert.notEqual(result.state.answers.r1q1, undefined);
  assert.notEqual(result.state.resume, null);
  assert.notEqual(result.state.plan, null);
  assert.deepEqual(result.state.rounds, [1, 2]);
  assert.equal(result.state.stage, 'interviewing');
});

/** 造一个带 web 抓取桩的 ctx。 */
function makeCtxWithWeb() {
  return {
    get: (name) => {
      if (name !== 'web') return undefined;
      return {
        fetch: async () => ({
          url: 'https://www.zhipin.com/job_detail/next.html',
          status: 200,
          contentType: 'text/html; charset=utf-8',
          content: '<html><body><h1>Java 开发工程师</h1><p>岗位职责：负责交易系统的核心链路开发与性能优化，要求精通 Java、Spring 全家桶与 MySQL，熟悉消息队列与分布式事务，具备五年以上服务端研发经验，有高并发系统经验者优先。</p><p>任职要求：本科及以上学历，良好的沟通能力与团队协作意识。</p></body></html>',
        }),
      };
    },
    logger: { info() {}, warn() {} },
  };
}

/** 假模型：返回岗位分析 + 出题结果。 */
function makeJobLlm() {
  return {
    callJson: async (_system, _user, opts = {}) => {
      if (Number(opts.maxTokens) === 1200) {
        return { role: 'Java 开发工程师', company: '示例公司', seniority: '高级', keywords: ['Java', 'Spring'], mustHave: ['Java', 'Spring'], responsibilities: ['交易系统'], interviewFocus: ['并发'], source: 'jd' };
      }
      return { questions: [{ question: '新岗位题目', points: ['a', 'b', 'c'], reference: '参考' }] };
    },
    selection: () => ({ provider: 'p', model: 'm' }),
    setModel: async (next) => next,
  };
}

test('importResume 新文件覆盖后旧简历文件被删除', async (t) => {
  const cwd = await makeCwd(t);
  const service = createService(makeCtx(), { getLlm: makeLlm });

  await service.importResume({ sessionId: SESSION, cwd, name: '旧简历.txt', dataBase64: Buffer.from('旧简历内容').toString('base64') });
  const layout = ensureRoom(cwd, SESSION);
  const before = (await readdir(layout.resumeDir)).filter((name) => name !== 'optimized');
  assert.deepEqual(before, ['旧简历.txt']);

  const result = await service.importResume({ sessionId: SESSION, cwd, name: '新简历.txt', dataBase64: Buffer.from('新简历内容').toString('base64') });
  const after = (await readdir(layout.resumeDir)).filter((name) => name !== 'optimized');
  assert.deepEqual(after, ['新简历.txt']);
  assert.equal(result.state.resume.name, '新简历.txt');
});

test('setJob 新岗位分析成功后清空旧岗位与下游', async (t) => {
  const cwd = await makeCwd(t);
  await seed(cwd);
  const service = createService(makeCtxWithWeb(), { getLlm: makeJobLlm });

  const result = await service.setJob({ sessionId: SESSION, cwd, url: 'https://www.zhipin.com/job_detail/next.html' });

  assert.equal(result.state.job.analysis.role, 'Java 开发工程师');
  assert.equal(result.state.plan, null);
  assert.equal(result.state.report, null);
  assert.equal(result.state.optimized, null);
  assert.deepEqual(result.state.answers, {});
  assert.equal(result.state.stage, 'job');
  assert.notEqual(result.state.resume, null);
});

test('新岗位分析失败时保留旧岗位与下游面试进度', async (t) => {
  const cwd = await makeCwd(t);
  await seed(cwd);
  const failedService = createService(makeCtx(), { getLlm: () => ({
    callJson: async () => ({}),
    selection: () => ({ provider: 'p', model: 'm' }),
    setModel: async (next) => next,
  }) });

  await assert.rejects(
    () => failedService.setJob({
      sessionId: SESSION,
      cwd,
      text: '负责交易平台服务端研发，熟悉 Java、Spring、MySQL，参与高并发系统设计、开发与线上问题排查。',
    }),
    (error) => error.code === 'ENGINE_BAD_OUTPUT',
  );
  const saved = await loadOrCreateState(cwd, SESSION);
  assert.equal(saved.state.job.title, 'Java');
  assert.equal(saved.state.plan.questions[0].question, '问题');
  assert.equal(saved.state.answers.r1q1.text, '答案');
  assert.equal(saved.state.report.overallScore, 80);
  assert.equal(saved.state.optimized.file, 'files/resume/optimized/x.txt');
  assert.equal(saved.state.stage, 'optimized');
});

test('resetStep(optimize) 只清优化稿', async (t) => {
  const cwd = await makeCwd(t);
  await seed(cwd);
  const service = createService(makeCtx(), { getLlm: makeLlm });

  const result = await service.resetStep({ sessionId: SESSION, cwd, step: 'optimize' });

  assert.equal(result.state.optimized, null);
  assert.notEqual(result.state.report, null);
  assert.equal(result.state.stage, 'scored');
});
