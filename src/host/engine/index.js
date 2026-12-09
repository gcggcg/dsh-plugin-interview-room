/**
 * 面试直通室 — AI 引擎（提示词编排 + 模型输出归一化）。
 *
 * 五个能力：
 *   analyzeJob      岗位 JD → 结构化岗位画像
 *   planQuestions   按轮次动态出题（R1 基础 8 / R2 深挖 6 / R3 综合 5，可缩放，总量 ≤ 20）
 *   scoreAnswer     单题作答评分（四维 + 命中/遗漏 + 更优答案）
 *   buildReport     全流程报告（分数必须来自真实作答记录）
 *   optimizeResume  按岗位与报告短板重写简历（严禁虚构事实）
 *
 * 约定：本模块不直接调用模型，只使用宿主注入的
 *   callJson(system, user, { maxTokens }) => Promise<object>
 * 宿主已负责 provider/model 选择、围栏剥离、重试；本模块负责“无论模型返回什么都能修复或报错”。
 */

import { badOutput, missingInput } from './errors.js';

/**
 * 逐题出题：一次只生成一道题，输出预算足够把参考答案写完，不会写到一半被截断。
 * 单题最长等待 90s——某道题失败只跳过这一道，其余题目照常生成并落盘。
 */
const QUESTION_TIMEOUT_MS = 90_000;

/** 单题输出预算：题干 + 要点 + 150-320 字参考答，1500 token 足够且不易触发长输出截断。 */
const QUESTION_MAX_TOKENS = 1500;

/** 简历优化：头部抽取是小请求，30s 足够；单个板块给 90s，避免整份简历一次等 3 分钟。 */
const HEADER_TIMEOUT_MS = 30_000;
const SECTION_TIMEOUT_MS = 90_000;
const SECTION_MAX_TOKENS = 1800;

/** 简历画像：通读整份简历，单独一次调用；默认目标 2000 字，输出预算给足。 */
const PROFILE_TIMEOUT_MS = 120_000;
const PROFILE_MAX_TOKENS = 3600;
export const DEFAULT_PROFILE_CHARS = 2000;

/** 参考答案默认上限（600 字）：可在插件配置里调整，超出部分在落盘前裁掉。 */
export const DEFAULT_REFERENCE_CHARS = 600;
import {
  DIMENSION_KEYS,
  DEFAULT_CATEGORY,
  DEFAULT_POINTS,
  assertCallJson,
  clamp,
  clipSentence,
  clipText,
  coerceObject,
  dedupeBy,
  dedupeKeywords,
  hasJobSignal,
  intIn,
  isPlainObject,
  jobContext,
  mean,
  normalizeRoundFocus,
  normalizeRounds,
  normalizeSeniority,
  optInt,
  padTo,
  str,
  stripCodeFence,
  summarizeState,
  textArray,
} from './util.js';
import {
  buildAnalyzePrompt,
  buildOptimizeHeaderPrompt,
  buildOptimizeSectionPrompt,
  buildPlanPrompt,
  buildQuestionPrompt,
  buildReportPrompt,
  buildResumeProfilePrompt,
  buildScorePrompt,
  resumeFallbackSummary,
} from './prompts.js';

export {
  buildAnalyzePrompt,
  buildOptimizeHeaderPrompt,
  buildOptimizePrompt,
  buildOptimizeSectionPrompt,
  buildPlanPrompt,
  buildQuestionPrompt,
  buildReportPrompt,
  buildResumeProfilePrompt,
  buildScorePrompt,
} from './prompts.js';

/* ================================================================== *
 * 1. 岗位分析
 * ================================================================== */

/**
 * @param {{ callJson: Function, resumeText?: string, jdText?: string, url?: string }} input
 * @returns {Promise<{company:string, role:string, seniority:string, mustHave:string[],
 *   niceToHave:string[], keywords:string[], domain:string, roundFocus:Record<string,string[]>}>}
 */
export async function analyzeJob({ callJson, resumeText = '', jdText = '', url = '' } = {}) {
  assertCallJson(callJson);

  const jd = str(jdText, '', 30000);
  if (jd.replace(/\s/g, '').length < 4) {
    throw missingInput('缺少岗位描述（JD）文本，无法分析岗位。请粘贴 JD 原文或提供可读取的岗位链接。');
  }

  const prompt = buildAnalyzePrompt({ jdText: jd, resumeText, url });
  const raw = await callJson(prompt.system, prompt.user, { maxTokens: 1200 });
  const obj = coerceObject(raw, '岗位分析结果');
  return normalizeAnalysis(obj);
}

function normalizeAnalysis(raw) {
  const obj = isPlainObject(raw) ? raw : {};

  const role = str(obj.role ?? obj.title ?? obj.jobTitle ?? obj.position, '', 60);
  const mustHave = textArray(obj.mustHave ?? obj.must_have ?? obj.hardRequirements, { max: 12, itemMax: 80 });
  const keywords = dedupeKeywords(textArray(obj.keywords ?? obj.tags ?? obj.skills, { max: 24, itemMax: 24 }));

  if (!role && !mustHave.length && !keywords.length) {
    throw badOutput('模型未返回有效的岗位分析结果（缺少岗位名称、硬性要求与关键词），请重试或更换模型。');
  }

  return {
    company: cleanCompanySafe(obj.company ?? obj.companyName),
    role,
    seniority: normalizeSeniority(obj.seniority ?? obj.level ?? obj.grade),
    mustHave,
    niceToHave: textArray(obj.niceToHave ?? obj.nice_to_have ?? obj.bonus, { max: 10, itemMax: 80 }),
    keywords,
    domain: str(obj.domain ?? obj.industry, '', 40),
    roundFocus: normalizeRoundFocus(obj.roundFocus ?? obj.round_focus, { mustHave, keywords }),
  };
}

/** 本模块自用：company 归一（util.cleanCompany 未导出到此处，避免重复依赖链）。 */
function cleanCompanySafe(value) {
  const text = str(value, '', 60).replace(/^公司\s*[:：]\s*/, '');
  if (!text) return '';
  if (/^(未知|不详|未知公司|未提及|无|暂无|none|null|n\/?a|-{1,2}|—+|\?)$/i.test(text)) return '';
  return text;
}

/* ================================================================== *
 * 1b. 简历画像
 * ================================================================== */

/**
 * 通读完整简历 → 候选人画像（默认约 2000 字），供出题、评分、报告复用。
 *
 * 为什么单独一步：直接截简历前 N 字会丢掉靠后的经历，题目和评分都“看不全”。
 * 这里让模型一次性读完整份简历并压成画像，之后每次出题/评分只读画像，
 * 既覆盖全貌又把每轮提示词控制在稳定长度。
 *
 * @param {{ callJson: Function, resumeText?: string, targetChars?: number }} input
 * @returns {Promise<{ text: string, summary: string, highlights: string[], concerns: string[],
 *   keywords: string[], seniority: string, years: number|null, targetRole: string, chars: number,
 *   targetChars: number, fallback: boolean }>}
 */
export async function profileResume({ callJson, resumeText = '', targetChars = DEFAULT_PROFILE_CHARS } = {}) {
  assertCallJson(callJson);

  const resume = str(resumeText, '', 0);
  if (resume.replace(/\s/g, '').length < 20) {
    throw missingInput('简历内容太少，无法生成人物画像。请重新导入简历，或直接把简历文本粘贴进来。');
  }
  const target = clamp(Math.round(Number(targetChars) || DEFAULT_PROFILE_CHARS), 600, 4000);

  let raw = null;
  try {
    const prompt = buildResumeProfilePrompt({ resumeText: resume, targetChars: target });
    raw = await callJson(prompt.system, prompt.user, {
      maxTokens: PROFILE_MAX_TOKENS,
      timeoutMs: PROFILE_TIMEOUT_MS,
    });
  } catch (error) {
    /* 画像失败不阻断出题：退回“简历节选”模式，至少让流程能继续。 */
    return fallbackProfile(resume, target, error);
  }

  const profile = normalizeResumeProfile(raw, resume, target);
  return profile ?? fallbackProfile(resume, target, null);
}

/** 模型输出不可用时的兜底：把简历原文压到目标长度，并标记 fallback。 */
function fallbackProfile(resume, target, error) {
  const text = clipText(resume, target);
  return {
    text: `【简历节选（画像生成失败，按原文截断）】\n${text}`,
    summary: text,
    highlights: [],
    concerns: [],
    keywords: [],
    seniority: '',
    years: null,
    targetRole: '',
    chars: text.length,
    targetChars: target,
    fallback: true,
    error: error instanceof Error ? error.message : '',
  };
}

function normalizeResumeProfile(raw, resume, target) {
  const obj = isPlainObject(raw) ? raw : {};
  const summaryRaw = str(obj.summary ?? obj.profile ?? obj.text ?? obj.portrait, '', 8000).trim();
  const summary = clipSentence(summaryRaw, target);

  const highlights = textArray(obj.highlights ?? obj.strengths ?? obj.high_points, { max: 6, itemMax: 60 });
  const concerns = textArray(obj.concerns ?? obj.risks ?? obj.questions ?? obj.gaps, { max: 5, itemMax: 60 });
  const keywords = dedupeKeywords(textArray(obj.keywords ?? obj.skills, { max: 16, itemMax: 24 }));
  const seniority = normalizeSeniority(obj.seniority ?? obj.level);
  const years = optInt(obj.years ?? obj.experienceYears, 0, 60);
  const targetRole = str(obj.targetRole ?? obj.role, '', 60);

  /* 画像太短（模型只回了一句话）视为失败：宁可退回简历节选，也不要拿一句话去出题。 */
  if (summary.replace(/\s/g, '').length < Math.min(300, Math.round(target * 0.3)) && highlights.length === 0) {
    return null;
  }

  const lines = [summary];
  if (highlights.length) {
    lines.push('', '【核心亮点】');
    for (const item of highlights) lines.push(`- ${item}`);
  }
  if (concerns.length) {
    lines.push('', '【需要重点追问 / 简历空白】');
    for (const item of concerns) lines.push(`- ${item}`);
  }
  if (keywords.length) lines.push('', `【关键词】${keywords.join('、')}`);
  const text = lines.join('\n');

  return {
    /* 正文要给 summary 之外的亮点/空白/关键词留位置，否则 2000 字画像会把后面的分块全挤掉。 */
    text: clipText(text, target + 1600),
    summary,
    highlights,
    concerns,
    keywords,
    seniority,
    years,
    targetRole,
    chars: summary.length,
    targetChars: target,
    fallback: false,
    error: '',
  };
}

/* ================================================================== *
 * 2. 出题
 * ================================================================== */

const BASE_COUNT = { 1: 8, 2: 6, 3: 5 };
const ROUND_MIN = 3;
const TOTAL_MAX = 20;

/**
 * 题目数量缩放：职级 ±25%，JD 复杂（硬性要求 ≥6 条）+15%，再按总量 20 上限等比收缩。
 *
 * 传了 `top`（生成前设置的目标题量）时改用“轮转等量分配”：
 * 总数正好等于 top，并且每个所选轮次至少 1 题——保证不会缺轮次。
 */
function computeRoundCounts(rounds, seniority, mustHaveCount, top = null) {
  const selected = normalizeRounds(rounds);

  if (top != null) {
    let total = Math.round(Number(top) || 0);
    if (!Number.isFinite(total)) total = selected.length;
    total = clamp(total, selected.length, TOTAL_MAX);
    const counts = selected.map(() => 0);
    for (let i = 0; i < total; i += 1) counts[i % selected.length] += 1;
    const out = {};
    selected.forEach((round, index) => {
      out[round] = counts[index];
    });
    return out;
  }

  let multiplier = 1;
  if (['资深', '专家', '管理'].includes(seniority)) multiplier *= 1.25;
  else if (['应届', '实习'].includes(seniority)) multiplier *= 0.75;
  if (mustHaveCount >= 6) multiplier *= 1.15;

  let counts = selected.map((round) => Math.max(ROUND_MIN, Math.round(BASE_COUNT[round] * multiplier)));
  let total = counts.reduce((acc, n) => acc + n, 0);

  if (total > TOTAL_MAX) {
    const factor = TOTAL_MAX / total;
    counts = counts.map((n) => Math.max(ROUND_MIN, Math.floor(n * factor)));
    total = counts.reduce((acc, n) => acc + n, 0);
    // 极端情况下 floor 仍超限（轮次多且每轮下限 3），从最大轮次继续削。
    while (total > TOTAL_MAX) {
      let idx = -1;
      for (let i = 0; i < counts.length; i += 1) {
        if (counts[i] > ROUND_MIN && (idx === -1 || counts[i] > counts[idx])) idx = i;
      }
      if (idx === -1) break;
      counts[idx] -= 1;
      total -= 1;
    }
  }

  const out = {};
  selected.forEach((round, index) => {
    out[round] = counts[index];
  });
  return out;
}

/**
 * 按轮次出题——逐题生成。
 *
 * 为什么不再“一轮一次调用”：
 * - 一轮 6-8 道题在一个响应里返回，输出预算被摊薄，参考答案最容易在结尾被截断；
 * - 一旦某轮失败，整套题目全废。
 *
 * 现在的做法：一题一次调用，生成一道就通过 onProgress 回调出去，
 * 让上层立刻写盘并在界面上显示“第几轮 · 第几题”的进度。
 *
 * @param {{
 *   callJson: Function,
 *   resumeText?: string,
 *   job?: object,
 *   rounds?: number[],
 *   top?: number|null,
 *   signal?: AbortSignal|null,
 *   onProgress?: (event: object) => void | Promise<void>,
 * }} input
 * @returns {Promise<{ total: number, questions: Array<object>, failedRounds: number[],
 *   failedItems: Array<object>, stopped: boolean }>}
 */
export async function planQuestions({
  callJson,
  resumeText = '',
  resumeProfile = '',
  job = {},
  rounds,
  top = null,
  signal = null,
  onProgress,
  referenceMaxChars = DEFAULT_REFERENCE_CHARS,
} = {}) {
  assertCallJson(callJson);

  const ctx = jobContext(job);
  if (!hasJobSignal(ctx)) {
    throw missingInput('缺少岗位信息（岗位分析或 JD 文本），无法生成面试题。请先完成岗位解析。');
  }

  const notify = typeof onProgress === 'function' ? onProgress : null;
  const selected = normalizeRounds(rounds);
  const targets = computeRoundCounts(selected, ctx.seniority, ctx.mustHave.length, top);
  const total = selected.reduce((sum, round) => sum + targets[round], 0);

  const aborted = () => Boolean(signal && signal.aborted);
  const asked = [];
  const perRound = new Map();
  const failedRounds = [];
  const failedItems = [];
  let generated = 0;
  let lastError;
  let halted = false;

  for (const round of selected) {
    if (halted || aborted()) {
      halted = true;
      break;
    }
    const count = targets[round];
    const items = [];

    for (let index = 0; index < count; index += 1) {
      if (aborted()) {
        halted = true;
        break;
      }
      if (notify) {
        await notify({ phase: 'start', round, index, count, total, done: generated });
      }

      let question = null;
      try {
        const prompt = buildQuestionPrompt({
          resumeText,
          resumeProfile,
          job: ctx,
          round,
          index,
          count,
          avoid: asked,
          referenceChars: referenceMaxChars,
        });
        const raw = await abortable(
          callJson(prompt.system, prompt.user, {
            maxTokens: QUESTION_MAX_TOKENS,
            timeoutMs: QUESTION_TIMEOUT_MS,
          }),
          signal,
        );
        const candidate = normalizeQuestion(extractQuestionList(raw)[0] ?? null, round, ctx, {
          referenceChars: referenceMaxChars,
        });
        if (candidate) {
          /* id 在生成时就定下来，之后不再重排，保证“增量落盘”的题目与最终题目一致。 */
          question = { id: `r${round}q${index + 1}`, round, ...candidate };
        } else {
          lastError = badOutput('模型返回的题目格式无法识别，已跳过这一题。');
        }
      } catch (error) {
        /* 用户点“停止生成”：当前这道题作废，保留已生成的题，直接进入收尾。 */
        if (aborted()) {
          halted = true;
          break;
        }
        /* 单题失败只跳过这一题，其余题目继续生成，已生成的题不会丢。 */
        lastError = error;
      }

      if (!question) {
        failedItems.push({ round, index });
        if (notify) {
          await notify({ phase: 'fail', round, index, count, total, done: generated });
        }
        continue;
      }

      items.push(question);
      asked.push(question.question);
      generated += 1;
      if (notify) {
        await notify({ phase: 'question', round, index, count, total, done: generated, question });
      }
    }

    perRound.set(round, items);
    if (!items.length && !halted) failedRounds.push(round);
    if (halted) break;
  }

  if (notify && halted) {
    await notify({ phase: 'stop', done: generated, total });
  }

  if (!generated) {
    if (halted) {
      return { total: 0, questions: [], failedRounds, failedItems, stopped: true };
    }
    if (lastError) throw lastError;
    throw badOutput('模型未返回任何可用的面试题，请重试或更换模型。');
  }

  /* Top 模式必须覆盖所选的全部轮次：某轮整轮失败时用兜底题补 1 道，保证不缺轮。 */
  if (top != null && !halted) {
    for (const round of selected) {
      if ((perRound.get(round) || []).length) continue;
      const [fallback] = makeFallbackQuestions(round, 1, ctx.keywords, []);
      if (fallback) {
        perRound.set(round, [{ id: `r${round}q1`, round, ...fallback }]);
        const failed = failedRounds.indexOf(round);
        if (failed >= 0) failedRounds.splice(failed, 1);
      }
    }
  }

  const questions = [];
  for (const round of selected) {
    const finalized = finalizeRound(round, perRound.get(round) || [], targets[round], ctx.keywords, {
      pad: !halted && top == null,
    });
    questions.push(...finalized);
  }

  questions.sort((a, b) => b.relevance - a.relevance || a.round - b.round || a.id.localeCompare(b.id));
  return { total: questions.length, questions, failedRounds, failedItems, stopped: halted };
}

class PlanAborted extends Error {
  constructor() {
    super('plan-aborted');
    this.name = 'PlanAborted';
  }
}

/**
 * 让一次 LLM 调用可以被 AbortSignal 打断。
 * 用户点“停止生成”时不必等这道题超时（最长 90 秒），可以立刻收尾进入面试。
 */
function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new PlanAborted());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new PlanAborted());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function extractQuestionList(raw) {
  let value = raw;

  if (typeof value === 'string') {
    try {
      value = JSON.parse(stripCodeFence(value));
    } catch {
      return [];
    }
  }

  if (Array.isArray(value)) return value;

  if (isPlainObject(value)) {
    for (const key of ['questions', 'items', 'list', 'data', 'result']) {
      if (Array.isArray(value[key])) return value[key];
    }
    if (value.question || value.q || value.title) return [value];
  }

  return [];
}

function normalizeQuestion(raw, round, ctx, { referenceChars = DEFAULT_REFERENCE_CHARS } = {}) {
  if (!isPlainObject(raw)) return null;

  const question = clipText(
    str(raw.question ?? raw.q ?? raw.title ?? raw.content ?? raw.text, '', 400).replace(/^[\s\-*•·>]+/, ''),
    300,
  );
  if (!question || question.length < 4) return null;

  const points = textArray(raw.points ?? raw.keyPoints ?? raw.key_points ?? raw.rubric ?? raw.criteria, {
    min: 3,
    max: 5,
    itemMax: 80,
    fallback: DEFAULT_POINTS,
  });

  const reference = normalizeReference(
    raw.reference ?? raw.answer ?? raw.modelAnswer ?? raw.sampleAnswer,
    points,
    referenceChars,
  );
  const category = str(raw.category ?? raw.type ?? raw.tag, '', 20) || DEFAULT_CATEGORY[round];

  let relevance;
  if (raw.relevance == null && raw.score == null && raw.match == null) {
    relevance = estimateRelevance(question, round, ctx);
  } else {
    relevance = intIn(raw.relevance ?? raw.score ?? raw.match, 0, 100, 70);
  }

  return { category, question, relevance, points, reference };
}

const REFERENCE_TAILS = [
  '补充建议：回答时先给结论，再按“背景—做法—结果”展开，并主动说明技术取舍与可改进点。',
  '面试官更关注你判断问题的过程，而不只是记住结论。',
];

/**
 * 参考答案兜底与裁剪。
 * @param {unknown} value - 模型返回的参考答案。
 * @param {string[]} points - 本题评分要点（无答案时据此拼“作答思路”）。
 * @param {number} [maxChars] - 上限（默认 600，可在插件配置里调整）。
 * @returns {string} 已补足、已裁剪的参考答案。
 */
function normalizeReference(value, points, maxChars = DEFAULT_REFERENCE_CHARS) {
  const limit = clamp(Math.round(Number(maxChars) || DEFAULT_REFERENCE_CHARS), 200, 2000);
  let text = str(value, '', Math.max(2000, limit + 400));

  if (!text) {
    text = [
      '参考作答思路：',
      ...points.map((point, index) => `${index + 1}. ${point}`),
      '',
      '建议按“定义—原理—实践—结果”的顺序作答：先给结论，再解释关键机制，然后结合一个具体项目说明落地方式与取舍，最后用可量化的结果收尾。',
    ].join('\n');
  }

  text = padTo(text, 150, REFERENCE_TAILS);
  return clipSentence(text, limit);
}

function estimateRelevance(question, round, ctx) {
  const lower = question.toLowerCase();
  let score = 62;
  const keywordHits = ctx.keywords.filter((kw) => kw && lower.includes(kw.toLowerCase())).length;
  score += Math.min(3, keywordHits) * 6;
  const mustHits = ctx.mustHave.filter((item) => item && question.includes(item.slice(0, 4))).length;
  score += Math.min(2, mustHits) * 8;
  if (round === 1) score += 2;
  return clamp(Math.round(score), 40, 96);
}

function finalizeRound(round, items, target, keywords, { pad = true } = {}) {
  /* id 在生成时已固定（r{round}q{index}），这里只做去重 / 截断 / 补足，不再重排编号。 */
  let list = dedupeBy(items, (item) => item.question.toLowerCase().replace(/\s+/g, ''));

  if (list.length > target) list = list.slice(0, target);

  /* Top 模式或“中途停止”时不补兜底题：题量必须严格等于用户要求/已生成的数量。 */
  if (pad && list.length < ROUND_MIN) {
    const base = list.length;
    const pad = makeFallbackQuestions(round, ROUND_MIN - base, keywords, list.map((item) => item.question));
    list = list.concat(
      pad.map((item, offset) => ({ id: `r${round}q${base + offset + 1}`, round, ...item })),
    );
  }

  return list.map((item) => ({
    id: item.id,
    round,
    category: item.category,
    question: item.question,
    relevance: item.relevance,
    points: item.points,
    reference: item.reference,
  }));
}

/* --- 兜底题库：模型少给题时把每轮补到 3 题（模板化、与岗位关键词相关） --- */

const FALLBACK_BANK = {
  1: [
    {
      category: '专业基础',
      question: (kw) => `请解释「${kw}」的核心概念，并说明它在实际项目中的作用和常见误区。`,
      points: ['能准确给出概念定义与适用场景', '能说明关键原理或机制', '能结合真实项目说明落地方式', '能指出至少一个常见误区'],
      reference:
        '参考作答结构：先用一句话给出定义，说明它解决什么问题、适用于哪些场景；再讲关键原理或机制，最好能对比一个相近方案并说明取舍；然后结合一个真实项目，讲清你在其中如何使用它、遇到过什么坑、最终带来什么结果；最后点出常见误区与自己的理解边界。全程保持“定义—原理—实践—结果”的顺序，避免只背概念、只谈理论。',
    },
    {
      category: '岗位理解',
      question: () => '结合岗位要求，你认为这个职位最关键的两项能力是什么？请说明你的匹配度与差距。',
      points: ['能从 JD 中准确提炼硬性要求', '能给出自己的匹配证据', '能坦诚说明差距并给出补齐计划'],
      reference:
        '参考作答结构：先从 JD 中提炼两项高频且硬性的要求，说明它们对应的真实工作产出；再分别给出你匹配的证据，用“做过什么、怎么做的、结果如何”三段式，尽量带数字；最后坦率说明某项目前仍有差距，并给出可执行的补齐计划与时间点。回答的关键是“岗位要什么—我有什么证据—差距怎么补”，不要泛泛评价自己学习能力强。',
    },
    {
      category: '基础考察',
      question: (kw) => `请说明你在「${kw}」方面最熟悉的技术细节，以及平时如何验证自己确实掌握了它。`,
      points: ['能说出具体技术细节而非泛泛而谈', '有实际使用或排障经历', '有明确的自我验证方式'],
      reference:
        '参考作答结构：先锁定一个具体技术点，说明你掌握到什么程度（能独立设计、能排查问题，还是只能照文档使用）；再举一个你实际用它解决问题的例子，讲清关键参数或实现细节；最后说明你的验证方式，比如写过压测、做过对比实验、复盘过线上故障。面试官更认可“有验证手段”的掌握，而不是“看过文档”的熟悉。',
    },
  ],
  2: [
    {
      category: '项目深挖',
      question: () => '请挑一个你最有代表性的项目，说明你负责的部分、最难的技术问题、解决路径以及最终可量化的结果。',
      points: ['能交代清楚项目背景与个人角色', '能讲清最难问题的约束与方案取舍', '有可量化的最终结果'],
      reference:
        '参考作答结构：先用一句话交代项目背景、规模与你的角色；再聚焦一个最难的技术问题，讲清约束条件（时间、人力、存量系统）与可选方案；然后说明你如何做取舍、落地时遇到什么阻力、如何验证效果；最后给出可量化的结果（性能、稳定性、成本或效率）以及如果重来会怎么改。避免流水账式罗列功能，重点在“你的判断”而非“团队做了什么”。',
    },
    {
      category: '技术方案',
      question: (kw) => `如果让你从零设计一套与「${kw}」相关的方案，你会如何做技术选型？关键权衡是什么？`,
      points: ['能先澄清需求与约束', '能给出 2-3 个候选方案并对比', '能说明选择理由与被放弃方案的适用边界'],
      reference:
        '参考作答结构：先澄清需求与约束（数据量、并发、一致性、团队技术栈、交付周期）；再给出两到三个候选方案，逐个说明优缺点与适用边界；然后给出你的选择及理由，指出被放弃方案在什么条件下会重新胜出；最后说明风险与兜底方案（降级、灰度、监控）。技术选型题考的是权衡过程，不是标准答案，能讲清“为什么不是另一个”就已经过关。',
    },
    {
      category: '问题排查',
      question: () => '请讲一次线上问题的完整排查过程：现象、定位路径、根因、修复方案与后续改进。',
      points: ['能说清现象与影响面', '定位路径有条理、会排除错误方向', '有根因分析（含为什么没提前发现）', '有长期改进措施'],
      reference:
        '参考作答结构：先描述现象与影响面（报错率、受影响用户、业务损失）；再讲定位路径，如何通过日志、监控、链路追踪逐步缩小范围，排除过哪些错误方向；然后给出根因，说明为什么之前没有发现；最后讲修复方案、临时止血与长期改进（告警、演练、代码规范）。重点体现方法论的稳定性，而不是运气好。',
    },
  ],
  3: [
    {
      category: '职业规划',
      question: () => '你为什么选择这个岗位和这家公司？未来三年的职业规划是什么？',
      points: ['动机具体、能落到业务与技术栈', '三年规划有可验证的台阶', '规划与岗位发展路径契合'],
      reference:
        '参考作答结构：先说明你选择这个岗位的原因，要落到具体的业务方向、技术栈与成长空间，避免只说“公司平台好”；再讲三年规划，拆成“一年上手并独立负责模块、两年成为某方向的核心、三年带小项目或影响团队”这类可验证的台阶；最后说明你的规划与岗位发展路径如何契合。真诚、具体、可验证，比宏大叙事得分更高。',
    },
    {
      category: '团队协作',
      question: () => '请举一个与同事意见不一致的例子，你是如何推动达成一致的？结果如何？',
      points: ['能客观描述分歧本质', '有推动共识的具体方法（数据/试点/倾听）', '能给出结果与反思'],
      reference:
        '参考作答结构：先交代冲突背景与双方立场，说明分歧的本质是目标不同还是方案不同；再讲你如何用数据或小范围验证代替争论，如何倾听对方顾虑并找到共同目标；然后给出结论与结果，说明关系是否受影响；最后反思你从中学到的协作方式。避免把对方描述成错误一方，重点展示你推动事情前进的能力。',
    },
    {
      category: '薪资反问',
      question: () => '你的薪资期望是多少？在做出选择前，你想了解公司的哪些信息？',
      points: ['期望有依据（现值/行情/职责）且可协商', '不回避非现金因素', '有 2-3 个高质量反问'],
      reference:
        '参考作答结构：先给出有依据的薪资区间，说明依据（当前薪资、市场行情、岗位职责），并表达可协商的空间；再谈你更看重的非现金因素（成长、团队、业务）；最后准备两到三个高质量反问，例如团队当前最大的技术挑战、这个岗位的考核方式、入职后三个月的核心目标。反问是加分项，能体现你对岗位的真实兴趣与判断力。',
    },
  ],
};

function makeFallbackQuestions(round, need, keywords, existingTexts = []) {
  const bank = FALLBACK_BANK[round] || FALLBACK_BANK[1];
  const out = [];
  const used = new Set(existingTexts);
  const kwList = keywords.length ? keywords : ['该岗位核心技能'];

  for (let i = 0; out.length < need && i < bank.length * 5; i += 1) {
    const template = bank[i % bank.length];
    const kw = kwList[i % kwList.length];
    const question = template.question(kw);
    if (used.has(question)) continue;
    used.add(question);
    out.push({
      category: template.category,
      question,
      relevance: Math.max(40, 58 - i),
      points: template.points.slice(),
      reference: template.reference,
    });
  }
  return out;
}

/* ================================================================== *
 * 3. 单题评分
 * ================================================================== */

const EMPTY_SCORE = {
  total: 0,
  dimensions: { 专业能力: 0, 逻辑表达: 0, 岗位匹配: 0, 表达深度: 0 },
};

/**
 * @param {{ callJson: Function, resumeText?: string, job?: object, question: object,
 *   answer?: string, round?: number }} input
 */
export async function scoreAnswer({
  callJson,
  resumeText = '',
  resumeProfile = '',
  job = {},
  question,
  answer,
  round,
  referenceMaxChars = DEFAULT_REFERENCE_CHARS,
} = {}) {
  assertCallJson(callJson);

  if (!isPlainObject(question)) {
    throw missingInput('缺少待评分的面试题，无法评分。');
  }
  const questionText = str(question.question, '', 600);
  if (!questionText) {
    throw missingInput('缺少待评分的面试题文本，无法评分。');
  }

  const roundNo = intIn(round ?? question.round, 1, 3, 1);
  const points = textArray(question.points, { min: 3, max: 5, itemMax: 80, fallback: DEFAULT_POINTS });
  const reference = normalizeReference(question.reference, points, referenceMaxChars);
  const answerText = str(answer, '', 12000);

  // 空作答不打模型，直接给最低分（要求：空答案必须低分而不是报错）。
  if (!answerText.replace(/\s/g, '')) {
    return {
      ...EMPTY_SCORE,
      dimensions: { ...EMPTY_SCORE.dimensions },
      hit: [],
      miss: points.slice(0, 5),
      strengths: [],
      gaps: ['本题未作答'],
      betterAnswer: reference,
      advice: '本题未作答。建议先按评分要点口述一遍，再对照参考答案补齐“原理 + 案例 + 结果”三部分。',
    };
  }

  const ctx = jobContext(job);
  const prompt = buildScorePrompt({
    resumeText,
    resumeProfile,
    job: ctx,
    question: { ...question, question: questionText, points, reference, round: roundNo },
    answer: answerText,
    round: roundNo,
  });

  const raw = await callJson(prompt.system, prompt.user, { maxTokens: 1800 });
  const obj = coerceObject(raw, '单题评分结果');
  return normalizeScore(obj, { points, reference, answerText });
}

function normalizeScore(obj, { points, reference, answerText }) {
  const dimensionsRaw = isPlainObject(obj.dimensions)
    ? obj.dimensions
    : isPlainObject(obj.scores)
      ? obj.scores
      : {};

  const rawDims = DIMENSION_KEYS.map((key) => {
    const direct = dimensionsRaw[key];
    if (direct != null) return optInt(direct, 0, 100);
    const short = key.replace('能力', '');
    return optInt(dimensionsRaw[short] ?? obj[key], 0, 100);
  });

  const totalRaw = optInt(obj.total ?? obj.score ?? obj.overall, 0, 100);
  const validDims = rawDims.filter((value) => value !== null);

  if (totalRaw === null && !validDims.length) {
    throw badOutput('模型未返回有效的评分结果（缺少 total 与 dimensions），请重试。');
  }

  const dimsAvg = validDims.length ? mean(validDims) : totalRaw;
  const total = totalRaw === null ? dimsAvg : totalRaw;

  const dimensions = {};
  DIMENSION_KEYS.forEach((key, index) => {
    dimensions[key] = rawDims[index] === null ? total : rawDims[index];
  });

  const hit = textArray(obj.hit ?? obj.hits ?? obj.matched, { max: 5, itemMax: 60 });
  const missGiven = obj.miss != null || obj.misses != null || obj.missing != null;
  const miss = missGiven
    ? textArray(obj.miss ?? obj.misses ?? obj.missing, { max: 5, itemMax: 60 })
    : heuristicMiss(points, answerText);

  let strengths = textArray(obj.strengths ?? obj.strong ?? obj.advantages, { max: 4, itemMax: 60 });
  if (!strengths.length && total >= 70) {
    strengths = ['回答结构完整，能围绕评分要点展开'];
  }

  let gaps = textArray(obj.gaps ?? obj.weaknesses ?? obj.weak, { max: 4, itemMax: 60 });
  if (!gaps.length && total < 60) {
    gaps = miss.length ? miss.slice(0, 2) : ['要点覆盖不足，回答深度有限'];
  }

  let betterAnswer = str(obj.betterAnswer ?? obj.better_answer ?? obj.improvedAnswer ?? obj.sampleAnswer, '', 1400);
  if (!betterAnswer) betterAnswer = reference;
  betterAnswer = clipSentence(padTo(betterAnswer, 120, ['建议补充：把结论前置，并用一个具体项目说明做法与结果。']), 300);

  const advice =
    clipSentence(str(obj.advice ?? obj.tip ?? obj.suggestion, '', 300), 160) || defaultAdvice(total);

  return { total, dimensions, hit, miss, strengths, gaps, betterAnswer, advice };
}

function heuristicMiss(points, answerText) {
  const normalized = String(answerText || '').replace(/\s+/g, '');
  return points
    .filter((point) => {
      const key = String(point).replace(/\s+/g, '').slice(0, 4);
      return key.length >= 2 && !normalized.includes(key);
    })
    .slice(0, 5);
}

function defaultAdvice(total) {
  if (total >= 85) return '保持当前表达结构，继续补充边界情况与反例，避免只讲成功路径。';
  if (total >= 70) return '补充可量化的结果与自己承担的部分，让回答从“做过”升级为“做好”。';
  if (total >= 55) return '先按评分要点逐条自查，把缺失的 1-2 个要点补上，再练习 1 分钟口述版。';
  return '建议先回到题目涉及的基础概念，用“定义—原理—案例”三段式重写一版答案并复述。';
}

/* ================================================================== *
 * 4. 报告
 * ================================================================== */

/**
 * @param {{ callJson: Function, state: object }} input
 */
export async function buildReport({ callJson, state } = {}) {
  assertCallJson(callJson);

  if (!isPlainObject(state)) {
    throw missingInput('缺少会话状态，无法生成面试报告。');
  }

  const summary = summarizeState(state);
  if (!summary.questions.length) {
    throw missingInput('尚未生成面试题目，无法生成报告。请先完成出题。');
  }
  if (!summary.entries.length) {
    throw missingInput('还没有已评分的作答，无法生成报告。请先完成至少一道题的作答。');
  }

  const prompt = buildReportPrompt({ state, metrics: summary });
  const raw = await callJson(prompt.system, prompt.user, { maxTokens: 2600 });
  const obj = coerceObject(raw, '面试报告');
  return normalizeReport(obj, summary);
}

function normalizeReport(obj, summary) {
  const actualAvg = summary.avg;

  // 总分必须贴着真实作答均分（±3），模型给出离谱分数时向真实值拉回。
  const modelOverall = intIn(obj.overallScore ?? obj.overall ?? obj.score, 0, 100, actualAvg);
  const overallScore = Math.round(
    clamp(modelOverall, Math.max(0, actualAvg - 3), Math.min(100, actualAvg + 3)),
  );

  const matchScore = intIn(obj.matchScore ?? obj.match ?? obj.match_score, 0, 100, fallbackMatchScore(summary));

  const modelRounds = isPlainObject(obj.roundScores)
    ? obj.roundScores
    : isPlainObject(obj.round_scores)
      ? obj.round_scores
      : {};
  const roundScores = {};
  for (const [roundKey, actual] of Object.entries(summary.roundActual)) {
    const modelValue = optInt(modelRounds[roundKey] ?? modelRounds[Number(roundKey)], 0, 100);
    roundScores[roundKey] =
      modelValue === null
        ? actual
        : Math.round(clamp(modelValue, Math.max(0, actual - 3), Math.min(100, actual + 3)));
  }

  const summaryText = buildSummaryText(obj, summary);
  const strengths = fillList(
    textArray(obj.strengths ?? obj.advantages, { max: 6, itemMax: 60 }),
    2,
    derivedStrengths(summary),
  );
  const risks = fillList(
    textArray(obj.risks ?? obj.weaknesses ?? obj.gaps, { max: 6, itemMax: 60 }),
    2,
    derivedRisks(summary),
  );

  let suggestions = (Array.isArray(obj.suggestions) ? obj.suggestions : [])
    .map(normalizeSuggestion)
    .filter(Boolean)
    .slice(0, 6);
  for (let i = 0; suggestions.length < 3 && i < risks.length; i += 1) {
    suggestions.push({ title: '针对弱项专项练习', detail: risks[i], priority: i === 0 ? 'high' : 'medium' });
  }
  for (let i = 0; suggestions.length < 3; i += 1) {
    suggestions.push({
      title: i === 0 ? '按评分要点复盘' : '做一次限时口述训练',
      detail:
        i === 0
          ? `把本次 ${summary.entries.length} 道已评分题目的遗漏要点逐条抄下，重写 1 分钟口述稿。`
          : '计时 90 秒口述一题并录音，复听时只关注结构是否“结论—做法—结果”。',
      priority: i === 0 ? 'high' : 'medium',
    });
  }

  let learningPlan = (Array.isArray(obj.learningPlan ?? obj.learning_plan) ? obj.learningPlan ?? obj.learning_plan : [])
    .map(normalizeLearning)
    .filter(Boolean)
    .slice(0, 5);
  for (let i = 0; learningPlan.length < 2 && i < risks.length + 1; i += 1) {
    const topic = clipText(risks[i] || risks[0] || '高频遗漏要点', 40);
    learningPlan.push({
      topic,
      why: '本次面试在该方向暴露短板，属于可快速补齐的失分点。',
      how: '用 30 分钟梳理 3 个高频要点，各写一版 1 分钟口述稿并录音复听。',
    });
  }

  return {
    matchScore,
    overallScore,
    roundScores,
    summary: summaryText,
    strengths,
    risks,
    suggestions,
    learningPlan,
  };
}

function fallbackMatchScore(summary) {
  const values = summary.entries
    .map((entry) => optInt(entry.answer?.score?.dimensions?.['岗位匹配'], 0, 100))
    .filter((value) => value !== null);
  if (values.length) return mean(values);
  return summary.avg || 70;
}

function buildSummaryText(obj, summary) {
  let text = str(obj.summary ?? obj.overview ?? obj.comment, '', 1200);

  // 有未作答题目时，总评必须明确说明口径，避免让用户以为分数覆盖了全部题目。
  if (summary.unanswered.length && !/未作答|未答|跳过/.test(text)) {
    text = `${text}${text ? '\n' : ''}${summary.coverageNote}`;
  }
  if (!/全部作答|未作答|未答/.test(text) && !summary.unanswered.length) {
    text = `${text}${text ? '\n' : ''}${summary.coverageNote}`;
  }

  const weakest = weakestRound(summary);
  const tails = [
    `本次单题平均分 ${summary.avg} 分，${summary.avg >= 80 ? '整体表现稳定，已具备岗位所需的专业基础' : summary.avg >= 65 ? '具备基本匹配度，但深度与量化表达仍有提升空间' : '与岗位要求存在明显差距，建议先补齐核心要点再做整轮演练'}。`,
    weakest
      ? `其中第 ${weakest.round} 轮相对薄弱（${weakest.score} 分），应优先复盘该轮的遗漏要点。`
      : '',
    summary.unanswered.length
      ? '报告中的分数均来自本次实际作答记录，未作答题目不计入统计。'
      : '本次计划的所有题目均已作答，统计数据完整。',
    `建议按“结论—做法—结果”的顺序重写本次得分最低的 2 道题，并为每段项目经历补充 1-2 个可量化指标（如耗时、成功率、覆盖用户数）。`,
    `下一次练习可以按“${summary.rounds.map((round) => `第 ${round} 轮`).join('、')}”逐轮限时口述，每轮结束后对照参考答案勾选遗漏要点，连续 3 天即可明显改善表达结构。`,
  ];

  text = padTo(text, 200, tails);
  return clipSentence(text, 400);
}

function weakestRound(summary) {
  let worst = null;
  for (const [round, score] of Object.entries(summary.roundActual)) {
    if (!worst || score < worst.score) worst = { round, score };
  }
  return worst;
}

function derivedStrengths(summary) {
  const sorted = summary.entries.slice().sort((a, b) => b.total - a.total);
  const out = [];
  for (const entry of sorted) {
    const declared = textArray(entry.answer?.score?.strengths, { max: 2, itemMax: 60 });
    out.push(...declared);
    if (out.length < 4) {
      out.push(`${str(entry.question.category, '专业', 12)}类题目得分 ${entry.total} 分，可作为面试中的优势方向`);
    }
    if (out.length >= 4) break;
  }
  return dedupeBy(out.filter(Boolean), (item) => item.toLowerCase());
}

function derivedRisks(summary) {
  const sorted = summary.entries.slice().sort((a, b) => a.total - b.total);
  const out = [];
  for (const entry of sorted) {
    const declared = textArray(entry.answer?.score?.gaps, { max: 2, itemMax: 60 });
    const missed = textArray(entry.answer?.score?.miss, { max: 1, itemMax: 60 });
    out.push(...declared, ...missed);
    if (out.length < 4) {
      out.push(`${str(entry.question.category, '专业', 12)}类题目仅得 ${entry.total} 分，需重点补强`);
    }
    if (out.length >= 4) break;
  }
  return dedupeBy(out.filter(Boolean), (item) => item.toLowerCase());
}

function fillList(items, min, fallback) {
  const out = items.slice();
  for (const item of fallback) {
    if (out.length >= min) break;
    if (!out.includes(item)) out.push(item);
  }
  return out.slice(0, 6);
}

function normalizeSuggestion(raw) {
  if (typeof raw === 'string') {
    const text = str(raw, '', 160);
    return text ? { title: clipText(text, 30), detail: text, priority: 'medium' } : null;
  }
  if (!isPlainObject(raw)) return null;

  const title = str(raw.title ?? raw.name ?? raw.action ?? raw.topic, '', 60);
  const detail = str(raw.detail ?? raw.description ?? raw.how ?? raw.content ?? raw.suggestion, '', 200);
  if (!title && !detail) return null;

  const priorityRaw = String(raw.priority ?? raw.level ?? raw.importance ?? 'medium').trim().toLowerCase();
  const priority = /^(high|高|紧急|1)$/.test(priorityRaw)
    ? 'high'
    : /^(low|低|次要|3)$/.test(priorityRaw)
      ? 'low'
      : 'medium';

  return {
    title: clipText(title || detail, 30),
    detail: detail || title,
    priority,
  };
}

function normalizeLearning(raw) {
  if (typeof raw === 'string') {
    const topic = str(raw, '', 80);
    return topic
      ? { topic: clipText(topic, 40), why: '本次面试暴露的薄弱方向。', how: '梳理 3 个高频要点并各写一版 1 分钟口述稿。' }
      : null;
  }
  if (!isPlainObject(raw)) return null;

  const topic = str(raw.topic ?? raw.name ?? raw.title, '', 80);
  const how = str(raw.how ?? raw.method ?? raw.action ?? raw.steps, '', 160);
  if (!topic && !how) return null;

  return {
    topic: clipText(topic || how, 40),
    why: str(raw.why ?? raw.reason ?? raw.because, '', 120) || '本次面试暴露的薄弱方向，优先补齐性价比最高。',
    how: clipText(how || '梳理 3 个高频要点并各写一版 1 分钟口述稿，录音复听。', 120),
  };
}

/* ================================================================== *
 * 5. 简历优化
 * ================================================================== */

/**
 * 简历优化——分批改写。
 *
 * 原来是「整份简历 + 全部要求」一次调用：输出 4000 token，模型要先读 1.4 万字再写 8 个板块，
 * 很容易超时或写到一半截断。现在拆成：
 *   1) 一次小调用抽姓名/头衔/联系方式；
 *   2) 逐个板块改写，每完成一段就通过 onProgress 回调，上层立刻落盘并显示进度。
 *
 * @param {{
 *   callJson: Function,
 *   resumeText?: string,
 *   job?: object,
 *   report?: object,
 *   onProgress?: (event: object) => void | Promise<void>,
 * }} input
 */
export async function optimizeResume({ callJson, resumeText = '', job = {}, report = {}, onProgress } = {}) {
  assertCallJson(callJson);

  const text = str(resumeText, '', 30000);
  if (text.replace(/\s/g, '').length < 20) {
    throw missingInput('缺少简历正文，无法优化简历。请先上传简历文件。');
  }

  const ctx = jobContext(job);
  const notify = typeof onProgress === 'function' ? onProgress : null;
  const sections = splitResumeSections(text);
  const total = sections.length + 1;
  let lastError;

  /* 1) 头部信息：抽不到就用本地兜底，绝不因为这一步失败而中断整个优化。 */
  let header = headerFallback(text, ctx);
  if (notify) await notify({ phase: 'header:start', total, done: 0 });
  try {
    const prompt = buildOptimizeHeaderPrompt({ resumeText: text });
    const raw = await callJson(prompt.system, prompt.user, { maxTokens: 400, timeoutMs: HEADER_TIMEOUT_MS });
    header = { ...header, ...normalizeHeader(raw) };
  } catch {
    /* 保留本地兜底 */
  }
  if (notify) {
    await notify({ phase: 'header', header, total, done: 1, doc: { ...header, sections: [] } });
  }

  /* 2) 逐板块改写：每完成一段就回调，上层立刻写盘。 */
  const out = [];
  const rawChanges = [];
  let done = 1;

  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index];
    if (notify) {
      await notify({ phase: 'section:start', index, heading: section.heading, total, done });
    }

    let part = null;
    try {
      const prompt = buildOptimizeSectionPrompt({
        resumeText: text,
        job: ctx,
        report,
        section,
        index,
        count: sections.length,
      });
      const raw = await callJson(prompt.system, prompt.user, {
        maxTokens: SECTION_MAX_TOKENS,
        timeoutMs: SECTION_TIMEOUT_MS,
      });
      part = normalizeSection(raw, section);
    } catch (error) {
      lastError = error;
    }

    if (!part) {
      /* 该板块失败就保留原文，保证最终简历结构仍然完整。 */
      part = { section: { heading: section.heading, lines: section.lines }, changes: [] };
      if (notify) {
        await notify({ phase: 'section:fail', index, heading: section.heading, total, done });
      }
    }

    out.push(part.section);
    rawChanges.push(...part.changes);
    done += 1;
    if (notify) {
      await notify({
        phase: 'section',
        index,
        heading: part.section.heading,
        total,
        done,
        section: part.section,
        sections: out.slice(),
        changes: rawChanges.slice(),
      });
    }
  }

  const doc = { name: header.name, title: header.title, contact: header.contact, sections: out };
  if (!doc.sections.length) {
    if (lastError) throw lastError;
    throw badOutput('模型未返回可用的简历结构（sections 为空），请重试或更换模型。');
  }

  const changes = normalizeChanges(rawChanges, report);
  if (!changes.realCount) {
    if (lastError) throw lastError;
    throw badOutput('模型未返回任何可用的修改说明（changes 为空），请重试或更换模型。');
  }

  return {
    doc,
    changes: changes.items,
    summary: normalizeOptimizeSummary('', ctx.role, changes.items.length),
  };
}

/* --- 简历分批：板块切分与单板块归一化 --- */

const SECTION_HEADINGS =
  /^(个人信息|基本信息|联系方式|求职意向|教育背景|教育经历|工作经历|工作经验|实习经历|项目经历|项目经验|专业技能|技能清单|技术栈|核心技能|个人优势|自我评价|个人总结|个人简介|荣誉奖项|获奖情况|获奖经历|证书|资格证书|培训经历|校园经历|社团经历|其他|作品|开源经历)$/;

const SECTION_PREFIX = /^([\u4e00-\u9fa5A-Za-z]{2,12})[：:]\s*(.*)$/;

/**
 * 判断一行是否是板块标题。
 * 真实简历里常见「工作经历：2021.03 - 至今 某某公司」这种标题与正文写在同一行，
 * 所以命中已知标题并按冒号切开时，冒号前的算标题、冒号后的算该板块第一行。
 * @returns {{ heading: string, rest: string } | null}
 */
function matchSectionHeading(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return null;

  const prefixed = trimmed.match(SECTION_PREFIX);
  if (prefixed && SECTION_HEADINGS.test(prefixed[1])) {
    return { heading: prefixed[1], rest: prefixed[2].trim() };
  }

  if (trimmed.length > 24) return null;
  if (/[。；，,、]$/.test(trimmed)) return null;
  if (/^[·\-•*>]/.test(trimmed)) return null;
  const bare = trimmed.replace(/[：:]\s*$/, '');
  if (SECTION_HEADINGS.test(bare)) return { heading: bare, rest: '' };
  /* 短行兜底：无标点、无年份、无邮箱，才认为可能是小标题 */
  if (trimmed.length <= 12 && !/[：:，。；、]/.test(trimmed) && !/@|\d{4}/.test(trimmed)) {
    return { heading: bare, rest: '' };
  }
  return null;
}

/**
 * 把简历原文切成板块，便于逐段改写。
 * 完全没有小标题时（纯段落简历），按行数切块，保证单段不会过长。
 */
export function splitResumeSections(text) {
  const rawLines = str(text, '', 30000).split('\n');
  const sections = [];
  let current = null;
  let seenFirstLine = false;

  const flush = () => {
    if (!current) return;
    const lines = current.lines.map((line) => line.trim()).filter(Boolean);
    if (lines.length) sections.push({ heading: current.heading || '简历正文', lines });
    current = null;
  };

  for (const rawLine of rawLines) {
    const line = rawLine.replace(/\s+$/, '').trim();
    if (!line) continue;

    const first = !seenFirstLine;
    seenFirstLine = true;
    /* 第一行通常是姓名，不当标题 */
    if (!first) {
      const matched = matchSectionHeading(line);
      if (matched) {
        flush();
        current = { heading: matched.heading, lines: matched.rest ? [matched.rest] : [] };
        continue;
      }
    }

    if (!current) current = { heading: '', lines: [] };
    current.lines.push(line);
  }
  flush();

  if (!sections.length) sections.push({ heading: '简历正文', lines: str(text, '', 30000).split('\n').filter(Boolean) });

  /* 单段过长时按行切块（约 900 字/段），避免某一段把上下文撑满 */
  const parts = [];
  for (const section of sections) {
    if (section.lines.length <= 14 && section.lines.join('').length <= 900) {
      parts.push(section);
      continue;
    }
    let chunk = [];
    let chars = 0;
    const pushChunk = () => {
      if (!chunk.length) return;
      parts.push({ heading: section.heading, lines: chunk });
      chunk = [];
      chars = 0;
    };
    for (const line of section.lines) {
      if (chunk.length >= 10 || chars + line.length > 900) pushChunk();
      chunk.push(line);
      chars += line.length;
    }
    pushChunk();
  }

  /* 上限 8 段（与简历文档结构一致），多出来的并入最后一段 */
  if (parts.length > 8) {
    const head = parts.slice(0, 7);
    const rest = parts.slice(7).flatMap((part) => part.lines);
    head.push({ heading: parts[7].heading, lines: rest });
    return head;
  }
  return parts;
}

function headerFallback(text, ctx) {
  const lines = str(text, '', 3000)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);
  const name =
    lines.find((line) => line.length >= 2 && line.length <= 12 && !/[@：:，。；]|\d/.test(line)) || '';
  const contact = lines.filter((line) => /@|1[3-9]\d{9}|电话|手机|邮箱/.test(line)).map((line) => clipText(line, 60));
  return { name, title: ctx.role || '', contact: contact.slice(0, 4) };
}

function normalizeHeader(raw) {
  const src = coerceObject(raw, '简历基本信息');
  return {
    name: str(src.name ?? src.fullName ?? src['姓名'], '', 40),
    title: str(src.title ?? src.headline ?? src.position ?? src.jobTitle, '', 60),
    contact: textArray(src.contact ?? src.contacts ?? src.contactInfo, { max: 4, itemMax: 60 }),
  };
}

function normalizeSection(raw, section) {
  const src = coerceObject(raw, '简历板块');
  const heading = str(src.heading ?? src.title ?? src.name, '', 30) || section.heading;
  let lines = textArray(src.lines ?? src.items ?? src.bullets ?? src.content ?? src.paragraphs, {
    max: 14,
    itemMax: 220,
  });
  if (!lines.length) lines = section.lines;
  const changes = normalizeChanges(src.changes ?? src.diffs ?? src.edits, null).items;
  return { section: { heading, lines }, changes };
}

function normalizeDoc(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const doc = {
    name: str(src.name ?? src.fullName ?? src['姓名'], '', 40),
    title: str(src.title ?? src.headline ?? src.position ?? src.jobTitle, '', 60),
    contact: textArray(src.contact ?? src.contacts ?? src.contactInfo, { max: 6, itemMax: 60 }),
    sections: [],
  };

  const rawSections = Array.isArray(src.sections) ? src.sections : [];
  for (const item of rawSections) {
    if (!isPlainObject(item)) continue;
    const heading = str(item.heading ?? item.title ?? item.name, '', 30);
    const lines = textArray(item.lines ?? item.items ?? item.bullets ?? item.content ?? item.paragraphs, {
      max: 20,
      itemMax: 200,
    });
    if (!heading && !lines.length) continue;
    doc.sections.push({ heading: heading || '其他', lines });
    if (doc.sections.length >= 8) break;
  }

  // 兜底：模型把整份简历当纯文本返回时，按行切成单一板块，保证结构可用。
  if (!doc.sections.length && typeof src.text === 'string' && src.text.trim()) {
    const lines = src.text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 40)
      .map((line) => clipText(line, 200));
    if (lines.length) doc.sections.push({ heading: '简历正文', lines });
  }

  return doc;
}

function normalizeChanges(raw, report) {
  const list = Array.isArray(raw) ? raw : [];
  let changes = [];

  for (const item of list) {
    if (!isPlainObject(item)) continue;
    const section = str(item.section ?? item.heading ?? item.area ?? item.field, '', 30) || '简历正文';
    const before = str(item.before ?? item.original ?? item.old ?? item.from, '', 400);
    const after = str(item.after ?? item.rewritten ?? item.new ?? item.to, '', 400);
    const reason =
      clipText(str(item.reason ?? item.why ?? item.note ?? item.explanation, '', 240), 120) ||
      '强化与岗位关键词的匹配度，并补充可量化的结果。';
    if (!before && !after) continue;
    changes.push({ section, before, after, reason });
    if (changes.length >= 15) break;
  }

  changes = dedupeBy(changes, (item) => `${item.before}::${item.after}`);
  const realCount = changes.length;

  // changes 少于 5 条时，用报告里的建议补成“明确标注的建议补充”，绝不伪造原文片段。
  if (realCount > 0 && changes.length < 5) {
    const suggestions = Array.isArray(report?.suggestions) ? report.suggestions : [];
    for (const suggestion of suggestions) {
      if (changes.length >= 5) break;
      const detail = str(suggestion?.detail ?? suggestion, '', 200);
      const title = str(suggestion?.title, '', 60);
      if (!detail && !title) continue;
      changes.push({
        section: '建议补充',
        before: '',
        after: clipText(detail || title, 200),
        reason: clipText(`【建议补充】${title || '根据面试报告补充该方向内容'}（原简历未体现，请确认事实后再写入）`, 120),
      });
    }
  }

  return { items: changes.slice(0, 15), realCount };
}

function normalizeOptimizeSummary(raw, role, changeCount) {
  const text = str(raw, '', 600);
  if (!text) return resumeFallbackSummary(role, changeCount);
  return clipSentence(padTo(text, 40, [resumeFallbackSummary(role, changeCount)]), 300);
}
