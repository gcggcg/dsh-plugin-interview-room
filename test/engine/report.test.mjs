import { suite, assert, assertEqual, assertThrowsCode, assertIntInRange, assertStringArray } from './_harness.mjs';
import { fakeCallJson, makeState, LONG_REFERENCE } from './fixtures.mjs';
import { buildReport, buildReportPrompt } from '../../src/host/engine/index.js';

const PRIORITIES = ['high', 'medium', 'low'];

function makeReportCallJson(overrides = {}) {
  return fakeCallJson((system, user) => {
    assert(system.includes('总评'), '系统提示词应说明总评要求');
    assert(user.includes('只输出 JSON'));
    return {
      matchScore: 82,
      overallScore: 99,
      roundScores: { 1: 40, 2: 70, 3: 55 },
      summary: '整体表现不错。',
      strengths: ['量化意识较好'],
      risks: ['第 2 轮细节不足'],
      suggestions: [{ title: '补充项目案例', detail: '每个项目准备 2 个可量化指标。', priority: '高' }],
      learningPlan: [{ topic: 'React 渲染机制', why: '高频考点且答得不深', how: '结合官方文档手写 diff 样例。' }],
      ...overrides,
    };
  });
}

const t = suite('buildReport');

t.test('正常聚合：总分向真实均分校准、剔除未作答轮次、补全建议与学习计划', async () => {
  const state = makeState();
  const callJson = makeReportCallJson();
  const report = await buildReport({ callJson, state });

  // 实际均分 = (80+60+70)/3 = 70；模型给 99，必须被拉回 ±3。
  assertIntInRange(report.overallScore, 67, 73, 'overallScore');
  assertEqual(report.overallScore, 73, '99 应被钳制到 70+3');
  assertIntInRange(report.matchScore, 0, 100, 'matchScore');
  assertEqual(report.matchScore, 82);

  assertEqual(Object.keys(report.roundScores).sort(), ['1', '2'], '未作答的第 3 轮不应出现在轮次分里');
  assertIntInRange(report.roundScores['1'], 67, 73, '第 1 轮分数');
  assertIntInRange(report.roundScores['2'], 67, 73, '第 2 轮分数');

  assert(report.summary.length >= 200 && report.summary.length <= 400, `总评应在 200-400 字，实际 ${report.summary.length}`);
  assert(report.summary.includes('未作答'), '有未作答题目时总评必须说明');

  assertStringArray(report.strengths, 'strengths', { min: 2, max: 6 });
  assertStringArray(report.risks, 'risks', { min: 2, max: 6 });
  assert(report.suggestions.length >= 3, `建议至少 3 条，实际 ${report.suggestions.length}`);
  for (const item of report.suggestions) {
    assert(typeof item.title === 'string' && item.title.length > 0, '建议必须有标题');
    assert(typeof item.detail === 'string' && item.detail.length > 0, '建议必须有说明');
    assert(PRIORITIES.includes(item.priority), `priority 只能是 high/medium/low，实际 ${item.priority}`);
  }
  assert(report.learningPlan.length >= 2, `学习计划至少 2 条，实际 ${report.learningPlan.length}`);
  for (const item of report.learningPlan) {
    assert(typeof item.topic === 'string' && item.topic.length > 0);
    assert(typeof item.why === 'string' && item.why.length > 0);
    assert(typeof item.how === 'string' && item.how.length > 0);
  }
  assertEqual(callJson.calls.length, 1);
  assertEqual(callJson.calls[0].opts.maxTokens, 2600);
  // 提示词要带真实统计，而不是让模型瞎猜。
  assert(callJson.calls[0].user.includes('各轮实际均分') || callJson.calls[0].user.includes('实际均分'), '提示词应包含真实均分');
  assert(callJson.calls[0].user.includes('未作答'), '提示词应说明未作答情况');
});

t.test('模型返回空对象时：总分回落为真实均分，其余字段自动补齐', async () => {
  const state = makeState();
  const callJson = fakeCallJson(() => ({}));
  const report = await buildReport({ callJson, state });

  assertEqual(report.overallScore, 70, '无模型结果时等于真实均分');
  assertEqual(report.roundScores['1'], 70);
  assert(report.summary.length >= 200 && report.summary.length <= 400, `总评应在 200-400 字，实际 ${report.summary.length}`);
  assert(report.suggestions.length >= 3);
  assert(report.learningPlan.length >= 2);
  assertIntInRange(report.matchScore, 0, 100);
});

t.test('全部作答时总评不应误报“未作答”', async () => {
  const state = makeState();
  state.answers.r3q1 = {
    text: '期望 25k-30k，可协商。',
    at: 4,
    input: 'text',
    score: {
      total: 65,
      dimensions: { 专业能力: 62, 逻辑表达: 68, 岗位匹配: 66, 表达深度: 60 },
      hit: ['给出了区间'],
      miss: ['缺少市场依据'],
      strengths: [],
      gaps: ['没有调研证据'],
      betterAnswer: LONG_REFERENCE,
      advice: '补充薪资调研。',
    },
  };
  const callJson = fakeCallJson(() => ({ overallScore: 68, summary: '全部作答，整体稳定。' }));
  const report = await buildReport({ callJson, state });
  assert(!report.summary.includes('未作答'), '全部作答时不应出现“未作答”字样');
  assert(report.summary.length >= 200, `总评不足 200 字时应补齐，实际 ${report.summary.length}`);
});

t.test('没有作答记录时抛 ENGINE_MISSING_INPUT', async () => {
  const state = makeState();
  state.answers = {};
  const callJson = makeReportCallJson();
  await assertThrowsCode(() => buildReport({ callJson, state }), 'ENGINE_MISSING_INPUT');
  assertEqual(callJson.calls.length, 0, '缺数据时不应调用模型');
});

t.test('没有题目 / state 缺失时抛 ENGINE_MISSING_INPUT', async () => {
  const callJson = makeReportCallJson();
  const noPlan = makeState();
  noPlan.plan = { questions: [] };
  await assertThrowsCode(() => buildReport({ callJson, state: noPlan }), 'ENGINE_MISSING_INPUT');
  await assertThrowsCode(() => buildReport({ callJson, state: undefined }), 'ENGINE_MISSING_INPUT');
});

t.test('模型返回不可用输出（字符串非 JSON）时抛 ENGINE_BAD_OUTPUT', async () => {
  const callJson = fakeCallJson(() => '抱歉，我无法生成报告。');
  const err = await assertThrowsCode(() => buildReport({ callJson, state: makeState() }), 'ENGINE_BAD_OUTPUT');
  assert(/[\u4e00-\u9fa5]/.test(err.message));
});

t.test('buildReportPrompt 包含真实统计与完整 schema', async () => {
  const state = makeState();
  const prompt = buildReportPrompt({ state });
  assert(prompt.user.includes('"learningPlan"'));
  assert(prompt.user.includes('"roundScores"'));
  assert(prompt.user.includes('只输出 JSON'));
  assert(prompt.user.length > 300);
});

await t.run();
