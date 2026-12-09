import { suite, assert, assertEqual, assertIntInRange, assertThrowsCode } from './_harness.mjs';
import { fakeCallJson } from './fixtures.mjs';
import { profileResume, DEFAULT_PROFILE_CHARS } from '../../src/host/engine/index.js';

const RESUME = '张三，5 年前端开发经验，主导交易链路重构，首屏从 3.2s 降到 1.9s。\n'
  + '负责团队 4 人，缺少跨部门协调经验。\n'
  + '熟悉 React、TypeScript、Node.js，做过埋点与性能监控体系。';

/** 约 2000 字的画像正文，用来验证「目标字数」这条约定。 */
function longSummary(chars = 2000) {
  const unit = '在交易链路重构中负责架构设计与性能治理，'; // 22 字
  return unit.repeat(Math.ceil(chars / unit.length)).slice(0, chars);
}

function makeProfileCallJson(payload) {
  return fakeCallJson(() => payload);
}

const t = suite('profileResume');

t.test('正常生成：返回结构化画像，text 拼接 summary/亮点/空白/关键词', async () => {
  const callJson = makeProfileCallJson({
    summary: longSummary(DEFAULT_PROFILE_CHARS),
    highlights: ['主导交易链路重构', '搭建性能监控体系'],
    concerns: ['跨部门协调经验少', '团队管理经验有限'],
    keywords: ['React', 'TypeScript', '性能优化'],
    seniority: '中级',
    years: 5,
    targetRole: '高级前端工程师',
  });

  const profile = await profileResume({ callJson, resumeText: RESUME });

  assertEqual(callJson.calls.length, 1);
  assertIntInRange(profile.chars, 1900, 2100, '画像字数应在 2000 附近');
  assert(profile.text.includes('【核心亮点】'), '应包含亮点分块');
  assert(profile.text.includes('【需要重点追问 / 简历空白】'), '应包含空白分块');
  assert(profile.text.includes('【关键词】React、TypeScript、性能优化'), '应包含关键词');
  assertEqual(profile.highlights.length, 2);
  assertEqual(profile.concerns.length, 2);
  assertEqual(profile.seniority, '中级');
  assert(!profile.fallback, '正常路径不应是兜底');
});

t.test('目标字数可配置，并且会夹在 600–4000', async () => {
  const callJson = makeProfileCallJson({ summary: longSummary(600), highlights: [], concerns: [], keywords: [] });
  const profile = await profileResume({ callJson, resumeText: RESUME, targetChars: 100 });
  assertEqual(callJson.calls[0].opts.maxTokens, 3600);
  assertEqual(profile.targetChars, 600, 'targetChars 下限 600');
  assert(callJson.calls[0].user.includes('600'), '提示词里应写明目标字数');

  const callJson2 = makeProfileCallJson({ summary: longSummary(4000), highlights: [], concerns: [], keywords: [] });
  const profile2 = await profileResume({ callJson: callJson2, resumeText: RESUME, targetChars: 99999 });
  assertEqual(profile2.targetChars, 4000, 'targetChars 上限 4000');
});

t.test('模型失败或内容太短时退化为简历节选，不抛错', async () => {
  const callJson = fakeCallJson(() => { throw new Error('upstream timeout'); });
  const profile = await profileResume({ callJson, resumeText: RESUME });
  assert(profile.fallback, '应标记为兜底');
  assert(profile.text.startsWith('【简历节选（画像生成失败，按原文截断）】'), '应带兜底说明');
  assert(profile.text.includes('交易链路重构'), '兜底仍应保留简历原文');

  const shortCallJson = makeProfileCallJson({ summary: '太短了', highlights: [], concerns: [], keywords: [] });
  const shortProfile = await profileResume({ callJson: shortCallJson, resumeText: RESUME });
  assert(shortProfile.fallback, 'summary 过短应走兜底');
});

t.test('简历内容太少时抛出可读错误', async () => {
  assertThrowsCode(() => profileResume({ callJson: fakeCallJson(() => ({})), resumeText: '  ' }), 'ENGINE_MISSING_INPUT');
});

t.test('简历很长时进提示词会被截断到 20000 字符', async () => {
  const callJson = makeProfileCallJson({ summary: longSummary(2000), highlights: [], concerns: [], keywords: [] });
  const huge = '很长'.repeat(30000);
  await profileResume({ callJson, resumeText: huge });
  const user = callJson.calls[0].user;
  assert(user.length < 26000, '提示词不应直接塞进全部超长简历');
  assert(user.includes('（简历过长，已截取前 20000 字）'), '截断时应注明');
});

await t.run();
