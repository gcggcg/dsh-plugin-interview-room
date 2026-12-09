import { suite, assert, assertEqual, assertThrowsCode, assertIntInRange, assertStringArray } from './_harness.mjs';
import { fakeCallJson, LONG_REFERENCE, MID_JOB } from './fixtures.mjs';
import { scoreAnswer, buildScorePrompt } from '../../src/host/engine/index.js';

const RESUME = '张三，5 年前端开发经验，主导交易链路重构，首屏 3.2s 降到 1.9s，熟悉 React/TypeScript。';
const QUESTION = {
  id: 'r1q1',
  round: 1,
  category: '技术深度',
  question: 'React 的 key 有什么作用？用 index 做 key 会在什么场景出问题？',
  relevance: 95,
  points: ['说明 core-key 在 diff 中的作用', '举出状态错位的具体场景', '给出稳定 key 的选法'],
  reference: LONG_REFERENCE,
};
const GOOD_ANSWER =
  'key 是 React 用来判断列表项身份的标识，diff 时靠它复用节点；如果用 index，在头部插入或删除时后面的项身份全变了，会带上错误的组件状态，比如输入框内容错位，所以应该用业务 id。';

const t = suite('scoreAnswer');

t.test('空作答：不调用模型，总分 0，遗漏全部要点', async () => {
  const callJson = fakeCallJson(() => {
    throw new Error('空答案不应调用模型');
  });
  const score = await scoreAnswer({
    callJson,
    resumeText: RESUME,
    job: MID_JOB,
    question: QUESTION,
    answer: '   ',
  });

  assertEqual(callJson.calls.length, 0, '空答案不应调用模型');
  assertEqual(score.total, 0);
  assertEqual(score.dimensions, { 专业能力: 0, 逻辑表达: 0, 岗位匹配: 0, 表达深度: 0 });
  assertEqual(score.hit, []);
  assertEqual(score.miss.length, QUESTION.points.length, '遗漏要点应覆盖全部评分要点');
  assert(score.gaps.length >= 1, '应给出不足说明');
  assertEqual(score.betterAnswer, QUESTION.reference, '应回落到题目参考答案');
  assert(typeof score.advice === 'string' && score.advice.length > 0, '应给出可执行建议');
});

t.test('正常评分：返回四维分数、命中/遗漏、更优答案与建议', async () => {
  const callJson = fakeCallJson((system, user) => {
    assert(system.includes('评分档位') || system.includes('评分'), '系统提示词应包含评分口径');
    assert(user.includes(QUESTION.question), '提示词应包含题干');
    assert(user.includes(GOOD_ANSWER), '提示词应包含作答原文');
    assert(user.includes(QUESTION.points[0]), '提示词应包含评分要点');
    return {
      total: 78,
      dimensions: { 专业能力: 82, 逻辑表达: 75, 岗位匹配: 80, 表达深度: 72 },
      hit: ['说明了 key 在 diff 中的作用', '举出了用 index 的状态错位场景'],
      miss: ['没有给出稳定 key 的选法'],
      strengths: ['结论先行，表达清楚'],
      gaps: ['缺少工程实践细节'],
      betterAnswer: LONG_REFERENCE,
      advice: '补一个真实项目里踩坑的例子，并说明如何用 lint 规则强制.',
    };
  });

  const score = await scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER, round: 1 });

  assertIntInRange(score.total, 0, 100, 'total');
  assertEqual(Object.keys(score.dimensions).sort(), ['专业能力', '岗位匹配', '逻辑表达', '表达深度'].sort());
  for (const key of Object.keys(score.dimensions)) {
    assertIntInRange(score.dimensions[key], 0, 100, `维度 ${key}`);
  }
  assertStringArray(score.hit, 'hit', { max: 5 });
  assertStringArray(score.miss, 'miss', { max: 5 });
  assertStringArray(score.strengths, 'strengths', { max: 5, min: 1 });
  assertStringArray(score.gaps, 'gaps', { max: 5, min: 1 });
  assert(score.betterAnswer.length > 0 && score.betterAnswer.length <= 300, `更优答案 ≤300 字，实际 ${score.betterAnswer.length}`);
  assert(score.advice.length > 0);
  assertEqual(callJson.calls[0].opts.maxTokens, 1800);
});

t.test('越界数值被钳制：总分 130→100，维度 150→100、-10→0、字符串分数可解析', async () => {
  const callJson = fakeCallJson(() => ({
    total: 130,
    dimensions: { 专业能力: 150, 逻辑表达: -10, 岗位匹配: '88 分', 表达深度: '未知' },
    hit: [],
    miss: [],
  }));
  const score = await scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER });
  assertEqual(score.total, 100);
  assertEqual(score.dimensions['专业能力'], 100);
  assertEqual(score.dimensions['逻辑表达'], 0);
  assertEqual(score.dimensions['岗位匹配'], 88);
  assertEqual(score.dimensions['表达深度'], 100, '缺失/非法维度用总分兜底');
});

t.test('模型未给 total 时用四维均分补齐', async () => {
  const callJson = fakeCallJson(() => ({
    dimensions: { 专业能力: 60, 逻辑表达: 70, 岗位匹配: 80, 表达深度: 90 },
  }));
  const score = await scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER });
  assertEqual(score.total, 75, '(60+70+80+90)/4 = 75');
});

t.test('既无 total 也无 dimensions 时抛 ENGINE_BAD_OUTPUT', async () => {
  const callJson = fakeCallJson(() => ({ hit: ['x'] }));
  const err = await assertThrowsCode(
    () => scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER }),
    'ENGINE_BAD_OUTPUT',
  );
  assert(/[\u4e00-\u9fa5]/.test(err.message), '错误信息应为中文');
});

t.test('模型返回 null 时抛 ENGINE_BAD_OUTPUT', async () => {
  const callJson = fakeCallJson(() => null);
  await assertThrowsCode(
    () => scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER }),
    'ENGINE_BAD_OUTPUT',
  );
});

t.test('跑题低分：模型给 12 分则如实返回并带上建议', async () => {
  const callJson = fakeCallJson(() => ({ total: 12, dimensions: { 专业能力: 10, 逻辑表达: 20, 岗位匹配: 8, 表达深度: 5 }, advice: '' }));
  const score = await scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: '我平时喜欢打篮球和看电影。' });
  assertEqual(score.total, 12);
  assert(score.advice.length > 0, '模型未给建议时应补默认建议');
});

t.test('未给 miss 时按要点关键词启发式补出遗漏项', async () => {
  const callJson = fakeCallJson(() => ({ total: 50, dimensions: { 专业能力: 50, 逻辑表达: 50, 岗位匹配: 50, 表达深度: 50 } }));
  const score = await scoreAnswer({
    callJson,
    resumeText: RESUME,
    job: MID_JOB,
    question: QUESTION,
    answer: '说明 core-key 在 diff 中的作用是复用节点。',
  });
  assert(score.miss.length >= 2, `应启发式补出遗漏要点，实际 ${score.miss.length}`);
  for (const item of score.miss) assert(typeof item === 'string' && item.length > 0);
});

t.test('更优答案超长被截断到 300 字以内', async () => {
  const long = '这是一段很长的示范答案。'.repeat(60);
  const callJson = fakeCallJson(() => ({ total: 80, betterAnswer: long }));
  const score = await scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER });
  assert(score.betterAnswer.length <= 300, `实际 ${score.betterAnswer.length}`);
  assert(score.betterAnswer.length > 0);
});

t.test('缺少题目时抛 ENGINE_MISSING_INPUT；answer 缺失按空作答处理', async () => {
  const callJson = fakeCallJson(() => ({ total: 80 }));
  await assertThrowsCode(
    () => scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: null, answer: GOOD_ANSWER }),
    'ENGINE_MISSING_INPUT',
  );
  const score = await scoreAnswer({ callJson, resumeText: RESUME, job: MID_JOB, question: QUESTION });
  assertEqual(score.total, 0, 'answer 缺失视为未作答');
});

t.test('buildScorePrompt 包含评分 rubric 与示例 JSON', async () => {
  const prompt = buildScorePrompt({ resumeText: RESUME, job: MID_JOB, question: QUESTION, answer: GOOD_ANSWER, round: 1 });
  assert(prompt.user.includes('"total": 78'), '应包含可解析的评分示例');
  assert(prompt.user.includes('只输出 JSON'));
  assert(prompt.user.includes('dimensions'));
  assert(prompt.system.includes('严格') || prompt.system.includes('公平'), '系统提示词应要求严格但公平');
});

await t.run();
