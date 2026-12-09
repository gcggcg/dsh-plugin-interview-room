/**
 * 面试直通室 — engine 通用工具：模型输出容错、数值钳制、中文文本裁剪、
 * 岗位画像归一化、会话状态汇总。
 *
 * 设计原则：模型（尤其是小模型）的输出永远不可信，全部字段都要能“就地修复”；
 * 修不好的才抛 ENGINE_BAD_OUTPUT。所有函数无副作用、无 IO、不依赖宿主。
 */

import { badOutput, missingInput } from './errors.js';

export const DIMENSION_KEYS = ['专业能力', '逻辑表达', '岗位匹配', '表达深度'];

export const DEFAULT_CATEGORY = { 1: '专业基础', 2: '项目深挖', 3: '综合素质' };

export const DEFAULT_POINTS = [
  '能准确说清核心概念与原理',
  '能结合真实项目或案例说明落地方式',
  '表达结构清晰、重点突出',
];

export const DEFAULT_ROUND_FOCUS = {
  1: ['专业基础与核心概念', '岗位必备技能的实际掌握程度'],
  2: ['项目难点与个人贡献', '技术方案设计与权衡'],
  3: ['稳定性与职业规划', '团队协作、薪资期望与反问'],
};

/* ------------------------------------------------------------------ *
 * 基础判断 / 数值
 * ------------------------------------------------------------------ */

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 宽松取数：数字原样返回；字符串里抓第一个数字（"85 分" → 85）；其余 null。 */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    const match = text.match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;
    const num = Number(match[0]);
    return Number.isFinite(num) ? num : null;
  }
  if (isPlainObject(value)) return toNumber(value.value ?? value.score ?? value.total);
  return null;
}

/** 可选整数：非法返回 null，合法则取整并钳制到 [min, max]。 */
export function optInt(value, min, max) {
  const num = toNumber(value);
  if (num === null) return null;
  const rounded = Math.round(num);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/** 必填整数：非法时用 fallback，然后钳制。 */
export function intIn(value, min, max, fallback = min) {
  const num = optInt(value, min, max);
  if (num !== null) return num;
  const fb = optInt(fallback, min, max);
  return fb === null ? min : fb;
}

export function clamp(num, min, max) {
  return Math.min(max, Math.max(min, num));
}

export function mean(numbers) {
  if (!Array.isArray(numbers) || !numbers.length) return 0;
  const sum = numbers.reduce((acc, n) => acc + n, 0);
  return Math.round(sum / numbers.length);
}

/* ------------------------------------------------------------------ *
 * 文本
 * ------------------------------------------------------------------ */

/** 转成干净的字符串；null/对象/布尔 → fallback。 */
export function str(value, fallback = '', max = 0) {
  let text;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number' && Number.isFinite(value)) text = String(value);
  else text = fallback;
  text = String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim();
  if (!text) return fallback;
  return max > 0 ? clipText(text, max) : text;
}

/** 硬裁剪（按字符），不追求断句。 */
export function clipText(value, max) {
  const text = typeof value === 'string' ? value : String(value == null ? '' : value);
  if (!max || text.length <= max) return text;
  return text.slice(0, max).trim();
}

/** 软裁剪：尽量在句末/换行处断开，避免半句话。 */
export function clipSentence(value, max) {
  const text = String(value == null ? '' : value).trim();
  if (!max || text.length <= max) return text;
  const head = text.slice(0, max);
  const floor = Math.floor(max * 0.75);
  let cut = -1;
  for (const mark of ['\n', '。', '！', '？', '；', '.', '!', '?', ';']) {
    const at = head.lastIndexOf(mark);
    if (at > cut) cut = at;
  }
  if (cut >= floor) return head.slice(0, cut + 1).trim();
  return head.trim();
}

/** 少于 min 时循环追加 tail，直到够长或没有 tail。 */
export function padTo(value, min, tails = []) {
  let text = String(value == null ? '' : value).trim();
  for (const tail of tails) {
    if (text.length >= min) break;
    const piece = String(tail || '').trim();
    if (!piece) continue;
    text = text ? `${text}\n${piece}` : piece;
  }
  return text;
}

/** 去掉 ```json ... ``` 围栏与前后空行。 */
export function stripCodeFence(value) {
  let text = String(value == null ? '' : value).trim();
  if (!text.startsWith('```')) return text;
  text = text.replace(/^```[a-zA-Z0-9_-]*\s*/, '');
  const end = text.lastIndexOf('```');
  if (end >= 0) text = text.slice(0, end);
  return text.trim();
}

/** 去掉题目/要点前的序号、项目符号。 */
export function cleanListItem(value) {
  return str(value, '', 0)
    .replace(/^[\s\-*•·>]+/, '')
    .replace(/^(?:\d{1,2}[.、)）]|[（(]\d{1,2}[)）]|[一二三四五六七八九十]+[、.])\s*/, '')
    .replace(/^(?:问|答|要点|第[一二三四五六七八九十\d]+题)\s*[:：]\s*/, '')
    .trim();
}

/** 关键词去重（忽略大小写与空白）。 */
export function dedupeKeywords(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const text = str(item, '', 24);
    if (!text) continue;
    const key = text.toLowerCase().replace(/\s+/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

export function dedupeBy(items, keyFn) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * 字符串数组归一化：支持字符串 / {text,name,title,point,content,value} 对象，
 * 清洗序号、去重、限制条数与单条长度，不足 min 时用 fallback 补齐。
 */
export function textArray(value, { max = 8, itemMax = 80, min = 0, fallback = [] } = {}) {
  let raw = [];
  if (Array.isArray(value)) raw = value;
  else if (typeof value === 'string' && value.trim()) raw = [value];

  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let candidate = '';
    if (typeof item === 'string' || typeof item === 'number') candidate = item;
    else if (isPlainObject(item)) {
      candidate =
        item.text ?? item.name ?? item.title ?? item.point ?? item.keyPoint ??
        item.content ?? item.value ?? item.item ?? item.desc ?? item.description ?? '';
    }
    const text = str(cleanListItem(String(candidate ?? '')), '', itemMax);
    if (!text) continue;
    const key = text.toLowerCase().replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= max) break;
  }

  if (out.length < min) {
    for (const item of Array.isArray(fallback) ? fallback : []) {
      if (out.length >= min) break;
      const text = str(cleanListItem(String(item ?? '')), '', itemMax);
      if (!text) continue;
      const key = text.toLowerCase().replace(/\s+/g, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 模型输出入口
 * ------------------------------------------------------------------ */

/**
 * 把字符串宽松地解析成 JSON：先按原文 parse，失败再截取第一个 { 或 [
 * 到最后一个 } 或 ] 之间的片段重试（模型常在 JSON 前后加说明文字）。
 */
function parseJsonLoosely(text, label) {
  try {
    return JSON.parse(text);
  } catch (firstError) {
    for (const [open, close] of [['{', '}'], ['[', ']']]) {
      const start = text.indexOf(open);
      const end = text.lastIndexOf(close);
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(text.slice(start, end + 1));
        } catch {
          /* 继续尝试下一种括号 */
        }
      }
    }
    throw badOutput(`${label}不是合法的 JSON，请重试。`, firstError);
  }
}

/**
 * 把 callJson 的返回值变成可信对象：容忍字符串（含 ```json 围栏）、
 * 单元素数组、{data/result/output} 包裹。修不好抛 ENGINE_BAD_OUTPUT。
 */
export function coerceObject(raw, label = '模型输出') {
  let value = raw;

  if (typeof value === 'string') {
    value = parseJsonLoosely(stripCodeFence(value), label);
  }

  if (Array.isArray(value) && value.length === 1) value = value[0];

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1) {
      const only = value[keys[0]];
      if (isPlainObject(only) && /^(data|result|output|json|response|payload)$/i.test(keys[0])) {
        value = only;
      }
    }
    return value;
  }

  throw badOutput(`${label}结构不可用（期望一个 JSON 对象），请重试。`);
}

export function assertCallJson(callJson) {
  if (typeof callJson !== 'function') {
    throw new TypeError('engine: 缺少宿主注入的 callJson(system, user, { maxTokens }) 函数');
  }
}

/* ------------------------------------------------------------------ *
 * 岗位画像
 * ------------------------------------------------------------------ */

const UNKNOWN_WORDS = /^(未知|不详|未知公司|未提及|无|暂无|none|null|n\/?a|-{1,2}|—+|\?)$/i;

/** 公司名：JD 未出现时一律 ""，不猜。 */
export function cleanCompany(value) {
  const text = str(value, '', 60).replace(/^公司\s*[:：]\s*/, '');
  if (!text || UNKNOWN_WORDS.test(text)) return '';
  return text;
}

/** 职级归一化到固定 7 档，供题目数量缩放使用。 */
export function normalizeSeniority(value) {
  if (isPlainObject(value)) value = value.level ?? value.name ?? value.seniority ?? '';
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '中级';
  if (/实习|intern/.test(text)) return '实习';
  if (/应届|校招|毕业生|fresh|graduate/.test(text)) return '应届';
  if (/专家|principal|architect|架构师|staff/.test(text)) return '专家';
  if (/管理|总监|经理|主管|director|manager|head|leader|团队负责/.test(text)) return '管理';
  if (/资深|高级|senior|5\s*年|五年|8\s*年|十年/.test(text)) return '资深';
  if (/初级|junior|入门|1\s*年|应届以下/.test(text)) return '初级';
  return '中级';
}

/** 轮次数组归一化：只留 1|2|3，去重升序；空 → 全部三轮。 */
export function normalizeRounds(rounds) {
  const raw = Array.isArray(rounds) ? rounds : rounds == null ? [] : [rounds];
  const out = [];
  for (const item of raw) {
    const num = toNumber(item);
    if (num === null) continue;
    const round = Math.round(num);
    if (round < 1 || round > 3) continue;
    if (!out.includes(round)) out.push(round);
  }
  if (!out.length) return [1, 2, 3];
  return out.sort((a, b) => a - b);
}

/** roundFocus 归一化为 { "1": string[], "2": [], "3": [] }，缺项用 JD/默认值兜底。 */
export function normalizeRoundFocus(value, { mustHave = [], keywords = [] } = {}) {
  const source = isPlainObject(value) ? value : {};
  const byRound = { 1: [], 2: [], 3: [] };

  if (Array.isArray(value)) {
    for (const item of value) {
      if (!isPlainObject(item)) continue;
      const round = optInt(item.round ?? item.level ?? item.index, 1, 3);
      if (round === null) continue;
      byRound[round].push(...textArray(item.focus ?? item.items ?? item.points ?? item.topics, { max: 8, itemMax: 80 }));
    }
  }

  for (const round of [1, 2, 3]) {
    const rawItems = byRound[round].length
      ? byRound[round]
      : textArray(source[String(round)] ?? source[round] ?? source[`round${round}`], { max: 8, itemMax: 80 });
    let items = dedupeBy(rawItems, (s) => s.toLowerCase().replace(/\s+/g, '')).slice(0, 8);

    if (!items.length) {
      if (round === 1 && mustHave.length) items = mustHave.slice(0, 4);
      else if (round === 1) items = DEFAULT_ROUND_FOCUS[1].slice();
      else if (round === 2 && keywords.length) items = [...DEFAULT_ROUND_FOCUS[2], ...keywords.slice(0, 2)];
      else items = DEFAULT_ROUND_FOCUS[round].slice();
    }
    if (items.length < 2) {
      for (const extra of DEFAULT_ROUND_FOCUS[round]) {
        if (items.length >= 2) break;
        if (!items.includes(extra)) items.push(extra);
      }
    }
    byRound[round] = items.slice(0, 8);
  }

  return { 1: byRound[1], 2: byRound[2], 3: byRound[3] };
}

/**
 * 统一 job 视图：既接受 state.job（含 analysis），也接受直接的 analysis 对象，
 * 也接受调用方只传了 jdText。planQuestions / scoreAnswer / build* 都走这里。
 */
export function jobContext(job) {
  const source = isPlainObject(job) ? job : {};
  const analysis = isPlainObject(source.analysis)
    ? source.analysis
    : source.mustHave || source.keywords || source.role || source.roundFocus
      ? source
      : {};

  const mustHave = textArray(analysis.mustHave ?? analysis.must_have, { max: 12, itemMax: 80 });
  const keywords = dedupeKeywords(analysis.keywords ?? analysis.tags).slice(0, 24);

  return {
    company: cleanCompany(analysis.company ?? source.company),
    role: str(analysis.role ?? source.title ?? source.role, '', 60),
    seniority: normalizeSeniority(analysis.seniority ?? analysis.level),
    domain: str(analysis.domain ?? analysis.industry, '', 40),
    mustHave,
    niceToHave: textArray(analysis.niceToHave ?? analysis.nice_to_have, { max: 10, itemMax: 80 }),
    keywords,
    roundFocus: normalizeRoundFocus(analysis.roundFocus ?? analysis.round_focus, { mustHave, keywords }),
    jdText: str(source.jdText ?? source.text, '', 8000),
  };
}

export function hasJobSignal(ctx) {
  return Boolean(ctx.role || ctx.mustHave.length || ctx.keywords.length || ctx.jdText.length >= 4);
}

/* ------------------------------------------------------------------ *
 * 会话状态汇总（报告与优化共用）
 * ------------------------------------------------------------------ */

/**
 * 从 state 里抽取“真实发生过的事”：哪些题、哪些作答、每题多少分、
 * 每轮均分、未作答清单。报告只允许基于这些数字下结论。
 */
export function summarizeState(state) {
  const src = isPlainObject(state) ? state : {};
  const questions = Array.isArray(src.plan?.questions) ? src.plan.questions : [];
  const answers = isPlainObject(src.answers) ? src.answers : {};

  const entries = [];
  for (const question of questions) {
    if (!isPlainObject(question)) continue;
    const answer = answers[question.id];
    const total = optInt(answer?.score?.total, 0, 100);
    const round = intIn(question.round, 1, 3, 1);
    if (answer && total !== null) {
      entries.push({ question: { ...question, round }, answer, total, round });
    }
  }

  const perRound = {};
  for (const entry of entries) {
    (perRound[entry.round] ||= []).push(entry.total);
  }
  const roundActual = {};
  for (const round of Object.keys(perRound)) roundActual[round] = mean(perRound[round]);

  const answeredIds = new Set(entries.map((e) => e.question.id));
  const unanswered = questions
    .filter((q) => isPlainObject(q) && !answeredIds.has(q.id))
    .map((q) => ({ id: q.id, round: intIn(q.round, 1, 3, 1), question: str(q.question, '', 120) }));

  const avg = mean(entries.map((e) => e.total));
  const rounds = normalizeRounds(src.rounds ?? [...new Set(questions.map((q) => intIn(q.round, 1, 3, 1)))]);

  const coverageNote = unanswered.length
    ? `本次计划 ${questions.length} 题，已作答并评分 ${entries.length} 题；第 ${[...new Set(unanswered.map((u) => u.round))].join('、')} 轮共 ${unanswered.length} 题未作答，未作答题目不计入统计。`
    : `本次计划 ${questions.length} 题，已全部作答并评分。`;

  return {
    questions,
    entries,
    avg,
    roundActual,
    unanswered,
    rounds,
    coverageNote,
    job: jobContext(src.job),
    resumeText: str(src.resume?.text ?? src.resumeText, '', 30000),
    /* 候选人画像（通读完整简历后的摘要）：报告与评分优先用它，简历原文只作兜底。 */
    resumeProfile: str(src.resumeProfile?.text ?? src.resumeProfile, '', 4000),
    planTotal: questions.length,
  };
}

/** 把作答记录压成一段可放进提示词的“面试纪要”。 */
export function buildTranscript(summary, maxChars = 6000) {
  const lines = [];
  for (const question of summary.questions) {
    if (!isPlainObject(question)) continue;
    const entry = summary.entries.find((e) => e.question.id === question.id);
    const round = intIn(question.round, 1, 3, 1);
    lines.push(`- [${str(question.id, 'q', 12)}]（第 ${round} 轮 / ${str(question.category, '未分类', 20)}）${clipText(str(question.question, '', 500), 120)}`);
    if (entry) {
      const score = entry.answer?.score || {};
      const hit = textArray(score.hit, { max: 3, itemMax: 40 }).join('；') || '—';
      const miss = textArray(score.miss, { max: 3, itemMax: 40 }).join('；') || '—';
      lines.push(`  作答：${clipText(str(entry.answer?.text, '（空）', 2000), 400)}`);
      lines.push(`  得分：${entry.total}｜命中：${hit}｜遗漏：${miss}`);
    } else {
      lines.push('  作答：（未作答，不计入统计）');
    }
    if (lines.join('\n').length > maxChars) {
      lines.push('……（后续作答已省略）');
      break;
    }
  }
  return lines.join('\n');
}
