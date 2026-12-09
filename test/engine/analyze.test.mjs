import { suite, assert, assertEqual, assertThrowsCode, assertStringArray } from './_harness.mjs';
import { fakeCallJson } from './fixtures.mjs';
import { analyzeJob, buildAnalyzePrompt } from '../../src/host/engine/index.js';

const RESUME = '张三，5 年前端开发经验，主导交易链路重构，首屏 3.2s 降到 1.9s。';
const JD = '负责企业级 SaaS 前端架构，要求 3 年以上 React 经验，熟悉性能优化与工程化，熟悉 TypeScript。';

const t = suite('analyzeJob');

t.test('正常返回：公司清洗、职级归一、数组去重截断、roundFocus 补齐三轮', async () => {
  const raw = {
    company: '未知公司',
    role: '高级前端工程师',
    seniority: '高级工程师（5年以上）',
    mustHave: ['  React 开发经验  ', '性能优化', '性能优化', 'TypeScript 类型设计'],
    niceToHave: ['Node.js 服务端经验'],
    keywords: ['React', 'react', '性能优化', '性能优化', 'TypeScript'],
    domain: '企业级 SaaS',
    roundFocus: { 1: ['React 渲染原理', '前端性能指标'], 2: ['性能瓶颈定位'], 3: [] },
  };
  const callJson = fakeCallJson((system, user) => {
    assert(system.includes('资深技术面试官'), '系统提示词应包含面试官人设');
    assert(user.includes('只输出 JSON'), '用户提示词应要求只输出 JSON');
    assert(user.includes(JD), '用户提示词应带 JD 原文');
    return JSON.stringify(raw);
  });

  const analysis = await analyzeJob({ callJson, resumeText: RESUME, jdText: JD, url: 'https://example.com/job/1' });

  assertEqual(analysis.company, '', '未知公司应清洗为空串');
  assertEqual(analysis.role, '高级前端工程师');
  assertEqual(analysis.seniority, '资深', '高级工程师应归一为资深');
  assertEqual(analysis.mustHave, ['React 开发经验', '性能优化', 'TypeScript 类型设计']);
  assertEqual(analysis.keywords.length, 3, '关键词应大小写去重');
  assertEqual(analysis.domain, '企业级 SaaS');
  assertEqual(Object.keys(analysis.roundFocus).sort(), ['1', '2', '3']);
  assert(analysis.roundFocus['3'].length >= 1, '第三轮焦点不应为空（应兜底补齐）');
  assertEqual(callJson.calls.length, 1);
  assertEqual(callJson.calls[0].opts.maxTokens, 1200);
});

t.test('模型返回带围栏与前后缀的 JSON 字符串也能解析', async () => {
  const callJson = fakeCallJson(() => '好的，分析如下：\n```json\n{"role":"前端工程师","mustHave":["React"],"keywords":["React"],"seniority":"应届生","roundFocus":{"1":["基础"]}}\n```\n以上。');
  const analysis = await analyzeJob({ callJson, resumeText: RESUME, jdText: JD });
  assertEqual(analysis.seniority, '应届', '应届生应归一为应届');
  assertEqual(analysis.roundFocus['2'].length >= 1, true, '缺失轮次应补默认焦点');
});

t.test('mustHave 超过 12 条会被截断', async () => {
  const many = Array.from({ length: 20 }, (_, i) => `要求项 ${i + 1}`);
  const callJson = fakeCallJson(() => ({ role: '前端', mustHave: many, keywords: ['React'] }));
  const analysis = await analyzeJob({ callJson, resumeText: RESUME, jdText: JD });
  assert(analysis.mustHave.length <= 12, `mustHave 应 ≤12 条，实际 ${analysis.mustHave.length}`);
  assert(analysis.mustHave.length >= 12, '未被淘汰的要求项应保留');
});

t.test('JD 为空 / 无意义过短时抛 ENGINE_MISSING_INPUT', async () => {
  const callJson = fakeCallJson(() => ({}));
  await assertThrowsCode(() => analyzeJob({ callJson, resumeText: RESUME, jdText: '' }), 'ENGINE_MISSING_INPUT', '空 JD');
  await assertThrowsCode(() => analyzeJob({ callJson, resumeText: RESUME, jdText: ' 无 ' }), 'ENGINE_MISSING_INPUT', '极短 JD');
  assertEqual(callJson.calls.length, 0, '缺输入时不应调用模型');
});

t.test('模型返回 null / 空对象 / 全空字段时抛 ENGINE_BAD_OUTPUT', async () => {
  const nullCall = fakeCallJson(() => null);
  await assertThrowsCode(() => analyzeJob({ callJson: nullCall, resumeText: RESUME, jdText: JD }), 'ENGINE_BAD_OUTPUT');

  const emptyCall = fakeCallJson(() => ({}));
  await assertThrowsCode(() => analyzeJob({ callJson: emptyCall, resumeText: RESUME, jdText: JD }), 'ENGINE_BAD_OUTPUT');

  const garbageCall = fakeCallJson(() => '抱歉，我无法完成该请求。');
  await assertThrowsCode(() => analyzeJob({ callJson: garbageCall, resumeText: RESUME, jdText: JD }), 'ENGINE_BAD_OUTPUT');

  const err = await assertThrowsCode(
    () => analyzeJob({ callJson: emptyCall, resumeText: RESUME, jdText: JD }),
    'ENGINE_BAD_OUTPUT',
  );
  assert(/[\u4e00-\u9fa5]/.test(err.message), '错误信息应为中文');
});

t.test('callJson 不是函数时抛 TypeError', async () => {
  let threw = null;
  try {
    await analyzeJob({ callJson: undefined, resumeText: RESUME, jdText: JD });
  } catch (err) {
    threw = err;
  }
  assert(threw instanceof TypeError, '应抛 TypeError');
});

t.test('buildAnalyzePrompt 返回 {system,user} 且示例为合法 JSON', async () => {
  const prompt = buildAnalyzePrompt({ resumeText: RESUME, jdText: JD, url: 'https://example.com' });
  assert(typeof prompt.system === 'string' && prompt.system.length > 50);
  assert(typeof prompt.user === 'string' && prompt.user.length > 200);
  assert(prompt.user.includes('"roundFocus"'), '应包含 roundFocus 示例');
  assert(prompt.user.includes('只输出 JSON'));
  assert(prompt.system.includes('不要 Markdown 代码块'), '系统提示词应禁止输出 Markdown 代码块');
  assertStringArray(['ok']);
  // 示例 JSON 必须可解析（从第一个 { 到最后一个 }）
  const start = prompt.user.indexOf('{');
  const end = prompt.user.lastIndexOf('}');
  const parsed = JSON.parse(prompt.user.slice(start, end + 1));
  assert(typeof parsed === 'object' && parsed !== null, '示例 JSON 应可解析');
  assert('roundFocus' in parsed, '示例 JSON 应包含 roundFocus');
});

await t.run();
