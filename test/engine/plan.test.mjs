import { suite, assert, assertEqual, assertThrowsCode, assertIntInRange } from './_harness.mjs';
import { fakeCallJson, makeQuestions, parseQuestionRequest, MID_JOB } from './fixtures.mjs';
import { planQuestions } from '../../src/host/engine/index.js';

const RESUME = '张三，5 年前端开发经验，主导交易链路重构，首屏 3.2s 降到 1.9s，熟悉 React/TypeScript。';

/** 每道题一次调用：按提示词里的轮次/序号返回单题，可注入 relevance 与「失败题」。 */
function makePlanCallJson({ relevance, failAt } = {}) {
  return fakeCallJson((system, user) => {
    const req = parseQuestionRequest(user);
    assert(req, '出题提示词必须写明轮次与单题序号');
    assert(user.includes('只输出 JSON'));
    assert(user.includes('正好包含 1 个元素'), '提示词必须要求只返回 1 道题');
    const key = `${req.round}-${req.order}`;
    if (failAt && failAt.includes(key)) return { questions: [] };
    const rel = relevance ? relevance(req) : (order) => 90 - order;
    const question = makeQuestions(req.round, 1, (i) => rel(req.order - 1 + i))[0];
    return {
      questions: [{
        ...question,
        id: `r${req.round}q${req.order}`,
        question: `第 ${req.round} 轮第 ${req.order} 题：请说明你在该方向上的实践经验与取舍。`,
      }],
    };
  });
}

const t = suite('planQuestions');

t.test('中级 + 三轮：每轮基数 8/6/5，共 19 次逐题调用，id 唯一且按 relevance 降序', async () => {
  const callJson = makePlanCallJson({
    relevance: (req) =>
      req.round === 1 ? (index) => (index === 0 ? 150 : 88 - index) : (index) => 80 - index,
  });

  const plan = await planQuestions({ callJson, resumeText: RESUME, job: MID_JOB, rounds: [1, 2, 3] });

  assertEqual(callJson.calls.length, 19, '每道题调用一次模型（8 + 6 + 5）');
  assertEqual(plan.total, 19, '第1轮8 + 第2轮6 + 第3轮5');
  assertEqual(plan.questions.length, 19);

  const byRound = (round) => plan.questions.filter((q) => q.round === round);
  assertEqual(byRound(1).length, 8, '第 1 轮基数 8');
  assertEqual(byRound(2).length, 6, '第 2 轮基数 6');
  assertEqual(byRound(3).length, 5, '第 3 轮基数 5');

  const ids = plan.questions.map((q) => q.id);
  assertEqual(new Set(ids).size, ids.length, 'id 必须唯一');
  for (const id of ids) assert(/^r[123]q\d+$/.test(id), `id 格式应为 r{轮}q{序}，实际 ${id}`);

  const relevances = plan.questions.map((q) => q.relevance);
  for (const value of relevances) assertIntInRange(value, 0, 100, 'relevance');
  assertEqual(relevances[0], 100, '越界的 150 应被钳制为 100');
  for (let i = 1; i < plan.questions.length; i += 1) {
    assert(relevances[i - 1] >= relevances[i], `题目必须按 relevance 降序，第 ${i} 项乱序`);
  }

  for (const q of plan.questions) {
    assertEqual([1, 2, 3].includes(q.round), true, 'round 只能是 1|2|3');
    assert(typeof q.category === 'string' && q.category.length > 0, '分类不能为空');
    assert(typeof q.question === 'string' && q.question.length >= 4, '题干至少 4 字');
    assert(q.points.length >= 3 && q.points.length <= 5, `评分要点 3-5 条，实际 ${q.points.length}`);
    assert(typeof q.reference === 'string' && q.reference.length > 0, '参考答案不能为空');
    assert(q.reference.length <= 350, `参考答案最多 350 字，实际 ${q.reference.length}`);
  }

  for (const call of callJson.calls) {
    assertEqual(call.opts.maxTokens, 1500, '单题输出上限 1500 tokens');
    assert(call.opts.timeoutMs >= 30_000 && call.opts.timeoutMs <= 180_000, '单题超时应在 30-180 秒');
  }
});

t.test('onProgress 逐题回调：start → question，done 递增且带上题目', async () => {
  const callJson = makePlanCallJson();
  const events = [];
  const plan = await planQuestions({
    callJson,
    resumeText: RESUME,
    job: MID_JOB,
    rounds: [2],
    onProgress: (event) => { events.push(event); },
  });

  assertEqual(plan.total, 6);
  assertEqual(events.length, 12, '6 题 = 6 次 start + 6 次 question');
  const starts = events.filter((e) => e.phase === 'start');
  const doneEvents = events.filter((e) => e.phase === 'question');
  assertEqual(starts.length, 6);
  assertEqual(doneEvents.length, 6);
  assertEqual(starts[0].index, 0, 'index 从 0 开始');
  assertEqual(doneEvents[0].done, 1, '第一题完成后 done = 1');
  assertEqual(doneEvents[5].done, 6);
  assertEqual(doneEvents[0].total, 6);
  assertEqual(doneEvents[0].round, 2);
  assert(doneEvents[0].question && doneEvents[0].question.id === 'r2q1', 'question 事件必须带题目');
});

t.test('某一题失败只跳过该题，其余题仍生成', async () => {
  const callJson = makePlanCallJson({ failAt: ['2-3'] });
  const plan = await planQuestions({ callJson, resumeText: RESUME, job: MID_JOB, rounds: [2] });
  assertEqual(callJson.calls.length, 6, '跳过失败题也要继续调用后续题');
  assertEqual(plan.total, 5, '6 题中 1 题失败');
  assertEqual(plan.failedItems.length, 1);
  assertEqual(plan.failedItems[0].round, 2);
  assertEqual(plan.failedItems[0].index, 2, '第 3 题的 index 为 2');
  assertEqual(plan.failedRounds.length, 0, '整轮未失败不记录 failedRounds');
});

t.test('应届 + 仅第 1 轮：基数 8 × 0.75 = 6 题', async () => {
  const job = { analysis: { ...MID_JOB.analysis, seniority: '应届生' } };
  const callJson = makePlanCallJson();
  const plan = await planQuestions({ callJson, resumeText: RESUME, job, rounds: [1] });
  assertEqual(callJson.calls.length, 6, '只选中第 1 轮时只调 6 次');
  assertEqual(plan.total, 6, '8 × 0.75 = 6');
  assert(plan.questions.every((q) => q.round === 1), '不应出现未选中的轮次');
});

t.test('资深 + 8 条 mustHave + 三轮：超过 20 时等比压缩，总数为 19 且每轮 ≥3', async () => {
  const job = {
    analysis: {
      ...MID_JOB.analysis,
      seniority: '资深',
      mustHave: ['A项', 'B项', 'C项', 'D项', 'E项', 'F项', 'G项', 'H项'],
    },
  };
  const callJson = makePlanCallJson();
  const plan = await planQuestions({ callJson, resumeText: RESUME, job, rounds: [1, 2, 3] });
  assert(plan.total <= 20, `总数必须 ≤20，实际 ${plan.total}`);
  assertEqual(plan.total, 19, '等比压缩后应为 8+6+5');
  for (const round of [1, 2, 3]) {
    const count = plan.questions.filter((q) => q.round === round).length;
    assert(count >= 3, `第 ${round} 轮至少 3 题，实际 ${count}`);
  }
});

t.test('模型返回多题时只采用第一题，数量仍按轮次基数', async () => {
  let seq = 0;
  const callJson = fakeCallJson(() => {
    seq += 1;
    return {
      questions: makeQuestions(1, 30).map((q, i) => ({ ...q, question: `第 ${seq}-${i + 1} 题：随便说说` })),
    };
  });
  const plan = await planQuestions({ callJson, resumeText: RESUME, job: MID_JOB, rounds: [1, 2, 3] });
  assertEqual(plan.total, 19);
  assertEqual(new Set(plan.questions.map((q) => q.id)).size, plan.total, 'id 仍须唯一');
  assertEqual(callJson.calls.length, 19);
});

t.test('仅选中第 2 轮时，题目全部为第 2 轮', async () => {
  const callJson = makePlanCallJson();
  const plan = await planQuestions({ callJson, resumeText: RESUME, job: MID_JOB, rounds: [2] });
  assertEqual(callJson.calls.length, 6);
  assert(plan.questions.every((q) => q.round === 2), '不应生成其他轮次题目');
  assert(plan.questions.every((q) => q.id.startsWith('r2q')), 'id 应以 r2q 开头');
  assertEqual(plan.total, 6);
});

t.test('rounds 非法/为空时回退为三轮', async () => {
  const callJson = makePlanCallJson();
  const plan = await planQuestions({ callJson, resumeText: RESUME, job: MID_JOB, rounds: [9, 'x', 0] });
  assertEqual(callJson.calls.length, 19, '非法轮次应回退为 [1,2,3]');
  assertEqual(plan.total, 19);
});

t.test('全部轮次输出不可用时抛 ENGINE_BAD_OUTPUT', async () => {
  const callJson = fakeCallJson(() => ({ questions: [] }));
  const err = await assertThrowsCode(
    () => planQuestions({ callJson, resumeText: RESUME, job: MID_JOB, rounds: [1, 2, 3] }),
    'ENGINE_BAD_OUTPUT',
  );
  assert(/[\u4e00-\u9fa5]/.test(err.message), '错误信息应为中文');

  const throwing = fakeCallJson(() => null);
  await assertThrowsCode(
    () => planQuestions({ callJson: throwing, resumeText: RESUME, job: MID_JOB, rounds: [2] }),
    'ENGINE_BAD_OUTPUT',
  );
});

t.test('缺少岗位信息时抛 ENGINE_MISSING_INPUT', async () => {
  const callJson = makePlanCallJson();
  await assertThrowsCode(
    () => planQuestions({ callJson, resumeText: RESUME, job: {}, rounds: [1] }),
    'ENGINE_MISSING_INPUT',
  );
  await assertThrowsCode(
    () => planQuestions({ callJson, resumeText: RESUME, job: undefined, rounds: [1] }),
    'ENGINE_MISSING_INPUT',
  );
  assertEqual(callJson.calls.length, 0, '缺输入时不应调用模型');
});

await t.run();
