/**
 * 共用测试夹具：假 callJson、示例岗位、示例会话状态。
 */

/** 包装一个假 callJson，记录每次调用的 system/user/opts。 */
export function fakeCallJson(handler) {
  const calls = [];
  const fn = async (system, user, opts = {}) => {
    calls.push({ system, user, opts });
    return handler(system, user, opts, calls.length);
  };
  fn.calls = calls;
  return fn;
}

/** 一个足够长（>150 字）的参考答案。 */
export const LONG_REFERENCE =
  '参考作答结构：先给结论，说明这个技术点解决什么问题、适用于哪些场景；再解释关键原理与实现机制，最好对比一个相近方案并说明取舍；然后结合一个真实项目，讲清你负责的部分、遇到的坑以及如何验证效果；最后用可量化的结果收尾，并反思如果重来会怎么改。回答全程保持“定义—原理—实践—结果”的顺序，避免只背概念、只谈理论，也不要夸大自己在团队中的贡献。';

export const SAMPLE_JOB = {
  url: 'https://example.com/jobs/123',
  title: '高级前端工程师',
  company: '示例科技',
  jdText: '负责企业级 SaaS 前端架构，要求 3 年以上 React 经验，熟悉性能优化与工程化。',
  analysis: {
    company: '示例科技',
    role: '高级前端工程师',
    seniority: '资深',
    mustHave: ['3 年以上 React 开发经验', '熟悉前端性能优化', '有大型单页应用架构经验'],
    niceToHave: ['有 Node.js 服务端经验'],
    keywords: ['React', 'TypeScript', '性能优化', '前端工程化'],
    domain: '企业级 SaaS',
    roundFocus: {
      1: ['React 渲染机制与核心概念', 'TypeScript 类型设计'],
      2: ['大型单页应用的性能瓶颈定位', '前端工程化方案设计'],
      3: ['职业规划与稳定性', '薪资期望与反问'],
    },
  },
};

export const MID_JOB = {
  analysis: {
    company: '',
    role: '前端工程师',
    seniority: '中级',
    mustHave: ['熟悉 JavaScript', '了解 React', '熟悉 Git 协作'],
    niceToHave: [],
    keywords: ['JavaScript', 'React', 'Git'],
    domain: '互联网',
    roundFocus: {
      1: ['JavaScript 基础', 'React 基础'],
      2: ['项目经验', '问题排查'],
      3: ['职业规划', '团队协作'],
    },
  },
};

export function makeQuestions(round, count, relevanceFor = (index) => 90 - index) {
  return Array.from({ length: count }, (_, i) => ({
    id: `r${round}q${i + 1}`,
    round,
    category: '技术深度',
    question: `第 ${round} 轮第 ${i + 1} 题：请说明你在该方向上的实践经验与取舍。`,
    relevance: relevanceFor(i),
    points: ['能说明核心原理', '有真实项目案例', '能给出取舍与结果'],
    reference: LONG_REFERENCE,
  }));
}

/** 从出题提示词里解析轮次与数量（提示词里明确写了“为第 N 轮面试生成 M 道题”）。 */
export function parsePlanRequest(user) {
  const match = String(user).match(/为第\s*(\d)\s*轮面试生成\s*(\d+)\s*道题/);
  if (!match) return null;
  return { round: Number(match[1]), count: Number(match[2]) };
}

/**
 * 从「单题」出题提示词里解析轮次与序号。
 * 现版本提示词写的是“为第 N 轮面试生成 1 道题（本轮共 X 道，这是第 Y 道）”。
 */
export function parseQuestionRequest(user) {
  const match = String(user).match(
    /为第\s*(\d)\s*轮面试生成\s*(\d+)\s*道题（本轮共\s*(\d+)\s*道，这是第\s*(\d+)\s*道）/,
  );
  if (!match) return null;
  return {
    round: Number(match[1]),
    count: Number(match[2]),
    total: Number(match[3]),
    order: Number(match[4]),
  };
}

/** 示例状态：4 道题，3 道已评分（80/60/70），第 3 轮 1 题未作答。 */
export function makeState() {
  const planQuestions = [
    {
      id: 'r1q1',
      round: 1,
      category: '技术深度',
      question: 'React 的 key 有什么作用？用 index 做 key 会在什么场景出问题？',
      relevance: 95,
      points: ['说明 key 在 diff 中的作用', '举出状态错位的场景', '给出稳定 key 的选法'],
      reference: LONG_REFERENCE,
    },
    {
      id: 'r1q2',
      round: 1,
      category: '专业基础',
      question: '请解释事件循环与微任务的执行顺序。',
      relevance: 88,
      points: ['说明宏任务与微任务', '给出实际踩坑案例', '能推导输出顺序'],
      reference: LONG_REFERENCE,
    },
    {
      id: 'r2q1',
      round: 2,
      category: '项目深挖',
      question: '讲一次你主导的性能优化，量化结果是多少？',
      relevance: 92,
      points: ['说明瓶颈定位过程', '给出优化前后指标', '说明取舍与风险'],
      reference: LONG_REFERENCE,
    },
    {
      id: 'r3q1',
      round: 3,
      category: '职业规划',
      question: '你的薪资期望是多少？',
      relevance: 70,
      points: ['给出有依据的区间', '表达可协商空间', '准备反问'],
      reference: LONG_REFERENCE,
    },
  ];

  const answers = {
    r1q1: {
      text: 'key 帮助 React 复用节点，用 index 在列表插入时会状态错位，所以要用业务 id。',
      at: 1,
      input: 'text',
      score: {
        total: 80,
        dimensions: { 专业能力: 82, 逻辑表达: 76, 岗位匹配: 85, 表达深度: 74 },
        hit: ['说明了 key 在 diff 中的作用'],
        miss: ['没有给出具体项目案例'],
        strengths: ['结论清晰'],
        gaps: ['缺少量化结果'],
        betterAnswer: LONG_REFERENCE,
        advice: '补一个真实案例。',
      },
    },
    r1q2: {
      text: '事件循环先执行同步代码，再清空微任务，然后取宏任务。',
      at: 2,
      input: 'text',
      score: {
        total: 60,
        dimensions: { 专业能力: 62, 逻辑表达: 60, 岗位匹配: 58, 表达深度: 55 },
        hit: ['说明了微任务优先'],
        miss: ['没有推导输出顺序'],
        strengths: [],
        gaps: ['缺少案例分析'],
        betterAnswer: LONG_REFERENCE,
        advice: '练习手写输出顺序。',
      },
    },
    r2q1: {
      text: '我做过首屏优化，从 3.2 秒降到 1.9 秒。',
      at: 3,
      input: 'text',
      score: {
        total: 70,
        dimensions: { 专业能力: 72, 逻辑表达: 68, 岗位匹配: 74, 表达深度: 66 },
        hit: ['给出了量化结果'],
        miss: ['没有说明定位过程'],
        strengths: ['有数据'],
        gaps: ['缺少技术细节'],
        betterAnswer: LONG_REFERENCE,
        advice: '补充定位路径。',
      },
    },
  };

  return {
    version: 1,
    sessionId: 'test-session',
    stage: 'scored',
    resume: { name: '张三.pdf', ext: 'pdf', path: 'resume/张三.pdf', text: '张三，5 年前端经验，负责交易链路重构，首屏从 3.2s 降到 1.9s。', chars: 40 },
    job: SAMPLE_JOB,
    rounds: [1, 2, 3],
    plan: { createdAt: 1, total: planQuestions.length, maxSelectable: 20, questions: planQuestions },
    active: { startedAt: 1, mode: 'all', questionIds: planQuestions.map((q) => q.id) },
    answers,
  };
}
