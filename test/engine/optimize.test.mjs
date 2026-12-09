import { suite, assert, assertEqual, assertThrowsCode } from './_harness.mjs';
import { fakeCallJson } from './fixtures.mjs';
import {
  splitResumeSections,
  optimizeResume,
  buildOptimizePrompt,
  buildOptimizeHeaderPrompt,
  buildOptimizeSectionPrompt,
} from '../../src/host/engine/index.js';

const RESUME = [
  '张三，5 年前端开发经验，现任前端工程师。',
  '工作经历：2021.03 - 至今 示例科技有限公司 高级前端工程师',
  '· 负责交易链路前端开发，首屏加载 3.2s 降至 1.9s。',
  '专业技能：React、TypeScript、Node.js。',
].join('\n');

const JOB = { url: 'https://example.com/jobs/1', jdText: '负责企业级 SaaS 前端架构，要求熟悉 React 与性能优化。', title: '高级前端工程师' };

const REPORT = {
  suggestions: [
    { title: '用 STAR 补量化结果', detail: '每段经历补 1-2 个可量化指标。', priority: 'high' },
    { title: '突出工程化能力', detail: '补充构建、监控、质量体系相关实践。', priority: 'medium' },
    { title: '对齐 JD 关键词', detail: '把 React 与性能优化写入专业技能首行。', priority: 'medium' },
    { title: '补充协作与影响力', detail: '说明跨团队协作与带人经验。', priority: 'low' },
  ],
  risks: ['量化结果不足'],
  learningPlan: [{ topic: '性能优化', why: '高频考点', how: '复盘真实指标' }],
};

function makeChange(index) {
  return {
    section: '工作经历',
    before: `负责交易链路前端开发（第 ${index} 处原文）`,
    after: `主导交易链路前端重构，首屏 3.2s→1.9s（第 ${index} 处改写）`,
    reason: '把职责改写为“动作 + 方法 + 量化结果”。',
  };
}

const HEADER_MARK = '【简历开头（最多 3000 字）】';
const SECTION_MARK = '【本板块原文（唯一事实来源）】';

/**
 * 分批版假的 callJson：
 * - 带 HEADER_MARK 的调用返回基本信息；
 * - 带 SECTION_MARK 的调用按板块返回 { heading, lines, changes }；
 * - 同一板块第 n 次调用可返回第 n 组 changes（用于测截断/补齐）。
 */
function makeOptimizeCallJson({ changesPerSection = 1, header, sectionOverride, failSections = [], docSections } = {}) {
  let sectionSeq = 0;
  return fakeCallJson((system, user) => {
    if (String(user).includes(HEADER_MARK)) {
      assert(system.includes('只做抽取'), '头部提示词必须声明只抽取');
      return header !== undefined
        ? header
        : {
          name: '张三',
          title: '高级前端工程师',
          contact: ['13800000000', 'zhangsan@example.com'],
        };
    }
    assert(String(user).includes(SECTION_MARK), '板块提示词必须带板块原文');
    assert(system.includes('严禁新增'), '系统提示词必须禁止编造经历');
    const headingMatch = String(user).match(/重写「([^」]+)」板块/);
    const heading = headingMatch ? headingMatch[1] : '简历正文';
    if (failSections.includes(heading)) return null;
    sectionSeq += 1;
    const changes = Array.from({ length: changesPerSection }, (_, i) => makeChange(sectionSeq * 10 + i + 1));
    const base = {
      heading,
      lines: [`· 主导「${heading}」相关改造，首屏 3.2s 降至 1.9s。`],
      changes,
    };
    return sectionOverride ? sectionOverride(base, heading, sectionSeq) : base;
  });
}

const t = suite('optimizeResume（分批版）');

t.test('splitResumeSections 按小标题拆分，并把开头的自我介绍单独成段', () => {
  const sections = splitResumeSections(RESUME);
  assert(sections.length >= 3, `至少 3 段，实际 ${sections.length}`);
  assertEqual(sections[0].heading, '简历正文');
  const headings = sections.map((s) => s.heading);
  assert(headings.includes('工作经历'), '应识别出“工作经历”');
  assert(headings.includes('专业技能'), '应识别出“专业技能”');
  assert(sections.every((s) => s.lines.length > 0), '每段至少一行');
});

t.test('正常返回：头部一次调用 + 每板块一次调用，结构化简历与逐条修改说明', async () => {
  const callJson = makeOptimizeCallJson();
  const events = [];
  const result = await optimizeResume({
    callJson,
    resumeText: RESUME,
    job: JOB,
    report: REPORT,
    onProgress: (event) => { events.push(event); },
  });

  const sectionCount = splitResumeSections(RESUME).length;
  assertEqual(callJson.calls.length, sectionCount + 1, '头部 1 次 + 每板块 1 次');
  assertEqual(callJson.calls[0].opts.maxTokens, 400, '头部调用输出上限 400');
  for (const call of callJson.calls.slice(1)) {
    assertEqual(call.opts.maxTokens, 1800, '板块调用输出上限 1800');
    assert(call.opts.timeoutMs >= 30_000 && call.opts.timeoutMs <= 180_000, '板块超时应在 30-180 秒');
  }

  assertEqual(result.doc.name, '张三');
  assertEqual(result.doc.title, '高级前端工程师');
  assertEqual(result.doc.contact.length, 2);
  assertEqual(result.doc.sections.length, sectionCount);
  for (const section of result.doc.sections) {
    assert(typeof section.heading === 'string' && section.heading.length > 0, '板块标题不能为空');
    assert(Array.isArray(section.lines), '板块内容必须是数组');
    for (const line of section.lines) assert(typeof line === 'string' && line.length > 0);
  }

  assert(result.changes.length >= 5 && result.changes.length <= 15, `修改说明 5-15 条，实际 ${result.changes.length}`);
  for (const change of result.changes) {
    assert(typeof change.section === 'string' && change.section.length > 0);
    assert(typeof change.before === 'string');
    assert(typeof change.after === 'string' && change.after.length > 0);
    assert(typeof change.reason === 'string' && change.reason.length > 0);
  }
  assert(typeof result.summary === 'string' && result.summary.length > 0);

  const phases = events.map((e) => e.phase);
  assertEqual(phases[0], 'header:start');
  assertEqual(phases[1], 'header');
  assertEqual(phases.filter((p) => p === 'section:start').length, sectionCount);
  assertEqual(phases.filter((p) => p === 'section').length, sectionCount);
  const lastSection = events.filter((e) => e.phase === 'section').pop();
  assertEqual(lastSection.done, sectionCount + 1, 'done 覆盖头部 + 全部板块');
  assertEqual(lastSection.total, sectionCount + 1);
});

t.test('修改说明超过 15 条时截断到 15 条', async () => {
  const callJson = makeOptimizeCallJson({ changesPerSection: 8 });
  const result = await optimizeResume({ callJson, resumeText: RESUME, job: JOB, report: REPORT });
  assertEqual(result.changes.length, 15);
  assertEqual(new Set(result.changes.map((c) => c.before)).size, 15, '截断后不应重复');
});

t.test('修改说明不足 5 条时用报告建议补成“建议补充”，且不伪造原文片段', async () => {
  const resume = '张三\n工作经历：某公司 前端工程师\n项目经历：交易链路重构';
  const callJson = makeOptimizeCallJson({ changesPerSection: 0, sectionOverride: () => null });
  const header = { name: '张三', title: '前端工程师', contact: [] };
  // 每个板块只给 1 条修改说明：3 个板块共 3 条，不足 5 条，其余用报告建议补齐。
  const paddedCallJson = makeOptimizeCallJson({
    header,
    sectionOverride: (base) => ({ ...base, changes: base.changes.slice(0, 1) }),
  });
  const result = await optimizeResume({ callJson: paddedCallJson, resumeText: resume, job: JOB, report: REPORT });
  assert(result.changes.length >= 5, `至少补到 5 条，实际 ${result.changes.length}`);
  const padded = result.changes.filter((c) => c.section === '建议补充');
  assert(padded.length > 0, '不足部分应补成“建议补充”');
  for (const change of padded) {
    assertEqual(change.before, '', '补齐项不得伪造原文片段');
    assert(change.reason.includes('建议补充'), '补齐项必须在 reason 中标注为建议');
  }
  // 另一个极端：模型完全不给 changes 时也要抛错，而不是静默返回空。
  await assertThrowsCode(
    () => optimizeResume({ callJson, resumeText: resume, job: JOB, report: {} }),
    'ENGINE_BAD_OUTPUT',
  );
});

t.test('某一板块失败时保留原文，其余板块照常返回', async () => {
  const callJson = makeOptimizeCallJson({ failSections: ['工作经历'] });
  const events = [];
  const result = await optimizeResume({
    callJson,
    resumeText: RESUME,
    job: JOB,
    report: REPORT,
    onProgress: (event) => { events.push(event); },
  });
  const work = result.doc.sections.find((s) => s.heading === '工作经历');
  assert(work, '失败的板块仍要留在结果里');
  assert(work.lines.some((line) => line.includes('2021.03')), '失败的板块应保留原文');
  assert(events.some((e) => e.phase === 'section:fail'), '失败板块要回调 section:fail');
});

t.test('模型只给 lines 不给 heading 时沿用原板块名', async () => {
  const callJson = makeOptimizeCallJson({
    sectionOverride: (base) => ({ lines: base.lines, changes: base.changes }),
  });
  const result = await optimizeResume({ callJson, resumeText: RESUME, job: JOB, report: REPORT });
  const headings = result.doc.sections.map((s) => s.heading);
  for (const section of splitResumeSections(RESUME)) {
    assert(headings.includes(section.heading), `缺板块 ${section.heading}`);
  }
});

t.test('contact 为字符串时归一为数组', async () => {
  const callJson = makeOptimizeCallJson({ header: { name: '张三', title: '', contact: '13800000000' } });
  const result = await optimizeResume({ callJson, resumeText: RESUME, job: JOB, report: REPORT });
  assertEqual(result.doc.contact, ['13800000000']);
});

t.test('头部调用失败时用原文兜底，不影响板块改写', async () => {
  const callJson = makeOptimizeCallJson({ header: null });
  const result = await optimizeResume({ callJson, resumeText: RESUME, job: JOB, report: REPORT });
  assert(typeof result.doc.name === 'string');
  assert(result.doc.sections.length >= 2, '板块仍应正常产出');
  assert(result.changes.length >= 1);
});

t.test('全部板块失败且模型不给修改说明时抛 ENGINE_BAD_OUTPUT', async () => {
  const allFail = makeOptimizeCallJson({ failSections: ['简历正文', '工作经历', '专业技能'] });
  await assertThrowsCode(
    () => optimizeResume({ callJson: allFail, resumeText: RESUME, job: JOB, report: REPORT }),
    'ENGINE_BAD_OUTPUT',
  );
});

t.test('简历正文过短 / 缺失时抛 ENGINE_MISSING_INPUT 且不调用模型', async () => {
  const callJson = makeOptimizeCallJson();
  await assertThrowsCode(
    () => optimizeResume({ callJson, resumeText: '短简历', job: JOB, report: REPORT }),
    'ENGINE_MISSING_INPUT',
  );
  await assertThrowsCode(
    () => optimizeResume({ callJson, resumeText: '', job: JOB, report: REPORT }),
    'ENGINE_MISSING_INPUT',
  );
  assertEqual(callJson.calls.length, 0);
});

t.test('summary 缺失时补兜底说明，且不超过 300 字', async () => {
  const callJson = makeOptimizeCallJson();
  const result = await optimizeResume({ callJson, resumeText: RESUME, job: JOB, report: REPORT });
  assert(result.summary.length > 0);
  assert(result.summary.length <= 300, `实际 ${result.summary.length}`);
});

t.test('buildOptimizePrompt 把简历全文与报告短板注入提示词', async () => {
  const prompt = buildOptimizePrompt({ resumeText: RESUME, job: JOB, report: REPORT });
  assert(prompt.user.includes('负责交易链路前端开发'), '应包含简历原文片段');
  assert(prompt.user.includes('量化结果不足'), '应包含报告风险');
  assert(prompt.user.includes('"changes"'));
  assert(prompt.user.includes('5-15 条'), '应说明修改条数要求');
  assert(prompt.system.includes('严禁新增'));
});

t.test('分批提示词：头部只抽信息，板块只给本段原文', () => {
  const header = buildOptimizeHeaderPrompt({ resumeText: RESUME });
  assert(header.user.includes(HEADER_MARK));
  assert(!header.user.includes(SECTION_MARK), '头部提示词不应要求逐板块改写');

  const sections = splitResumeSections(RESUME);
  const work = sections.find((s) => s.heading === '工作经历');
  const section = buildOptimizeSectionPrompt({
    resumeText: RESUME, job: JOB, report: REPORT, section: work, index: 1, count: sections.length,
  });
  assert(section.user.includes(work.lines[0]), '板块提示词必须包含本段原文');
  assert(section.system.includes('只重写简历中的'), '板块提示词必须限定范围');
  assert(section.user.includes(SECTION_MARK));
  assert(!section.user.includes('【任务】按目标岗位重写候选人简历'), '板块提示词不应要求一次重写整份简历');
});

await t.run();
