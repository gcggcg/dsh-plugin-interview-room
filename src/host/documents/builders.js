/**
 * HTML + Markdown builders for the resume and the optimisation comparison
 * report. All user supplied text goes through escapeHtml()/escapeMarkdown()
 * before it reaches the output — no raw interpolation.
 */

import { normalizeDoc, stripBullet, cleanInline, classifyResumeLine } from './model.js';

const FONT_STACK = [
  '"Microsoft YaHei"',
  '"Microsoft YaHei UI"',
  '"PingFang SC"',
  '"Hiragino Sans GB"',
  '"Source Han Sans SC"',
  '"Noto Sans CJK SC"',
  'SimSun',
  '"Segoe UI"',
  'sans-serif',
].join(', ');

const MONO_STACK = '"Consolas", "SFMono-Regular", "Menlo", "Microsoft YaHei", monospace';

/** Shared A4 print stylesheet. */
const BASE_CSS = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #ffffff; }
body {
  font-family: ${FONT_STACK};
  color: #1f2430;
  font-size: 10.5pt;
  line-height: 1.62;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
  text-rendering: optimizeLegibility;
}
.page { width: 100%; max-width: 182mm; margin: 0 auto; }
h1, h2, h3, p, ul, ol, table { margin: 0; padding: 0; }
ul, ol { list-style: none; }
table { border-collapse: collapse; width: 100%; }
@media print {
  body { font-size: 10.5pt; }
  .page { max-width: none; }
  .change, .resume-section, .summary-panel { page-break-inside: avoid; }
  .change-section, .sec-title, .panel-title { page-break-after: avoid; }
}
`;

/** Resume typography — a quiet, typographic "Word ribbon" layout. */
const RESUME_CSS = `
.resume-head { text-align: center; padding-bottom: 12px; border-bottom: 2px solid #1f3a5f; margin-bottom: 16px; }
.resume-name { font-size: 26pt; font-weight: 700; letter-spacing: 2px; color: #16233a; line-height: 1.2; }
.resume-title { font-size: 11.5pt; color: #44546a; margin-top: 4px; letter-spacing: 3px; }
.resume-contact { font-size: 9.5pt; color: #5a6879; margin-top: 8px; line-height: 1.7; }
.resume-contact .sep { color: #9aa7b8; padding: 0 7px; }
.resume-section { margin-top: 15px; }
.sec-title {
  font-size: 12pt; font-weight: 700; color: #ffffff; letter-spacing: 2px;
  background: #1f3a5f; border-left: 6px solid #0e2a47;
  padding: 5px 10px; margin: 0 0 8px; line-height: 1.45;
  break-after: avoid; page-break-after: avoid;
}
.entry {
  display: flex; align-items: baseline; justify-content: space-between; gap: 14px;
  margin: 7px 0 3px; break-inside: avoid; page-break-inside: avoid;
}
.entry-main { min-width: 0; }
.entry-name { font-size: 11pt; font-weight: 700; color: #16233a; }
.entry-role { font-size: 9.5pt; color: #5a6879; }
.entry-sep { font-size: 9.5pt; color: #9aa7b8; padding: 0 2px; }
.entry-time { font-size: 9.5pt; color: #5a6879; white-space: nowrap; font-variant-numeric: tabular-nums; }
.lines { margin: 0 0 2px; }
.lines li { position: relative; padding-left: 1.15em; margin: 2.5px 0; break-inside: avoid; page-break-inside: avoid; }
.lines li::before {
  content: ""; position: absolute; left: 0.32em; top: 0.62em;
  width: 4px; height: 4px; border-radius: 50%; background: #1f3a5f;
}
.lines li.lvl1 { margin-left: 1.45em; }
.lines li.lvl2 { margin-left: 2.9em; }
.lbl { font-weight: 700; color: #243b53; }
.kw { font-weight: 700; color: #16233a; }
.muted { color: #7a8798; }
`;

/* ------------------------------------------------------------------ *
 * escaping
 * ------------------------------------------------------------------ */

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Newlines become <br> after escaping (for table cells / paragraphs). */
function escapeHtmlMultiline(value) {
  return escapeHtml(String(value ?? '').replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>');
}

/**
 * Minimal Markdown escaping for prose lines: protect structural characters
 * at the start of a line, backslashes and (optionally) pipes.
 * @param {unknown} value
 * @param {{ pipe?: boolean }} [opts]
 */
export function escapeMarkdown(value, opts = {}) {
  let text = String(value ?? '').replace(/\r\n?/g, '\n').replace(/\\/g, '\\\\');
  if (opts.pipe) text = text.replace(/\|/g, '\\|');
  text = text.replace(/\n/g, opts.pipe ? '<br>' : ' ');
  return text.replace(/^(\s*)([#>+\-*]|\d+[.)])/, '$1\\$2');
}

function titleOf(value, fallback) {
  return cleanInline(value, 200) || fallback;
}

/* ------------------------------------------------------------------ *
 * resume HTML / Markdown / text
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * resume HTML
 * ------------------------------------------------------------------ */

/**
 * Tech / domain keywords worth emphasising inside body lines. Kept small and
 * deliberately conservative: only whole words are wrapped, never prose.
 */
const KEYWORDS = [
  'TypeScript', 'JavaScript', 'React Native', 'React', 'Vue', 'Angular', 'Next.js',
  'Node.js', 'Webpack', 'Vite', 'Rollup', 'Spring Boot', 'Spring', 'Java', 'Kotlin',
  'Python', 'Django', 'Flask', 'Golang', 'Go', 'Rust', 'C++', 'C#', 'MySQL', 'PostgreSQL',
  'Redis', 'MongoDB', 'Kafka', 'RabbitMQ', 'Docker', 'Kubernetes', 'K8s', 'GraphQL',
  'REST', 'Linux', 'Git', 'CI/CD', 'AWS', 'Azure', '微服务', '高并发', '高可用',
  '性能优化', '工程化', '组件化', '首屏', '全链路', '架构设计',
];

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const KEYWORD_RE = new RegExp(
  `(?<![A-Za-z0-9+#.])(${KEYWORDS.slice().sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')})(?![A-Za-z0-9+#.])`,
  'g',
);

/** Escape + lightly emphasise tech keywords (works on already escaped text). */
function highlightKeywords(escaped) {
  return escaped.replace(KEYWORD_RE, '<strong class="kw">$1</strong>');
}

function entryHtml(node) {
  const role = node.role
    ? `<span class="entry-sep">｜</span><span class="entry-role">${escapeHtml(node.role)}</span>`
    : '';
  return `<div class="entry"><span class="entry-main"><span class="entry-name">${escapeHtml(node.name)}</span>${role}</span><span class="entry-time">${escapeHtml(node.time)}</span></div>`;
}

function lineHtml(node) {
  const cls = node.level ? ` class="lvl${node.level}"` : '';
  if (node.kind === 'labeled') {
    const rest = node.text ? `：${highlightKeywords(escapeHtml(node.text))}` : '';
    return `<li${cls}><span class="lbl">${escapeHtml(node.label)}</span>${rest}</li>`;
  }
  return `<li${cls}>${highlightKeywords(escapeHtml(node.text))}</li>`;
}

/**
 * @param {any} doc
 * @returns {string} complete HTML document
 */
export function buildResumeHtml(doc) {
  const model = normalizeDoc(doc);
  const head = [];
  if (model.name) head.push(`<h1 class="resume-name">${escapeHtml(model.name)}</h1>`);
  if (model.title) head.push(`<p class="resume-title">${escapeHtml(model.title)}</p>`);
  if (model.contact.length) {
    const contacts = model.contact.map((item) => `<span>${escapeHtml(item)}</span>`).join('<span class="sep">·</span>');
    head.push(`<p class="resume-contact">${contacts}</p>`);
  }

  const sections = model.sections.map((section) => {
    const blocks = [];
    let list = [];
    const flush = () => {
      if (list.length) blocks.push(`<ul class="lines">${list.join('')}</ul>`);
      list = [];
    };
    for (const raw of section.lines) {
      const node = classifyResumeLine(raw);
      if (!node) continue;
      if (node.kind === 'entry') {
        flush();
        blocks.push(entryHtml(node));
        continue;
      }
      list.push(lineHtml(node));
    }
    flush();
    const heading = section.heading ? `<h2 class="sec-title">${escapeHtml(section.heading)}</h2>` : '';
    return `<section class="resume-section">${heading}${blocks.join('')}</section>`;
  }).join('');

  const empty = '<p class="muted">（暂无内容）</p>';
  const body = `<main class="page"><header class="resume-head">${head.join('')}</header>${sections || empty}</main>`;
  return documentShell(model.name || '简历', body, RESUME_CSS);
}

/**
 * @param {any} doc
 * @returns {string} Markdown resume
 */
export function buildResumeMarkdown(doc) {
  const model = normalizeDoc(doc);
  const lines = [];
  lines.push(`# ${escapeMarkdown(model.name || '简历')}`);
  if (model.title) lines.push('', `**${escapeMarkdown(model.title)}**`);
  if (model.contact.length) lines.push('', escapeMarkdown(model.contact.join(' ｜ ')));
  for (const section of model.sections) {
    lines.push('');
    if (section.heading) lines.push(`## ${escapeMarkdown(section.heading)}`, '');
    for (const raw of section.lines) {
      const text = stripBullet(String(raw).trim());
      if (!text) continue;
      const parts = text.split('\t');
      const joined = parts.length > 1 ? `${parts[0].trim()} ｜ ${parts.slice(1).join(' ｜ ').trim()}` : text;
      lines.push(`- ${escapeMarkdown(joined)}`);
    }
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/**
 * Plain text resume (used by writeResume(..., format='txt')).
 * @param {any} doc
 * @returns {string}
 */
export function buildResumeText(doc) {
  const model = normalizeDoc(doc);
  const lines = [];
  if (model.name) lines.push(model.name);
  if (model.title) lines.push(model.title);
  if (model.contact.length) lines.push(model.contact.join(' ｜ '));
  for (const section of model.sections) {
    lines.push('');
    if (section.heading) lines.push(section.heading);
    for (const raw of section.lines) {
      const text = stripBullet(String(raw).trim());
      if (text) lines.push(`- ${text}`);
    }
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/* ------------------------------------------------------------------ *
 * comparison report
 * ------------------------------------------------------------------ */

/** @typedef {{section?: string, before?: string, after?: string, reason?: string}} Change */

/**
 * @param {{title?: string, changes?: Change[], summary?: string}} input
 */
function normalizeCompare(input) {
  const src = input && typeof input === 'object' ? input : {};
  const changes = (Array.isArray(src.changes) ? src.changes : [])
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      section: cleanInline(item.section, 160),
      before: String(item.before ?? '').replace(/\r\n?/g, '\n').trim(),
      after: String(item.after ?? '').replace(/\r\n?/g, '\n').trim(),
      reason: cleanInline(item.reason, 400),
    }));
  const sections = new Set(changes.map((item) => item.section).filter(Boolean));
  return {
    title: titleOf(src.title, '简历优化对比报告'),
    summary: cleanInline(src.summary, 2000),
    changes,
    sectionCount: sections.size,
  };
}

const COMPARE_CSS = `
.report-head { border-bottom: 2px solid #1f3a5f; padding-bottom: 12px; margin-bottom: 18px; }
.eyebrow { font-size: 9pt; letter-spacing: 2px; color: #7a8798; text-transform: uppercase; }
.report-head h1 { font-size: 19pt; color: #16233a; margin-top: 6px; line-height: 1.35; }
.report-sub { font-size: 10pt; color: #5a6879; margin-top: 6px; }
.panel-title { font-size: 13pt; font-weight: 700; color: #1f4e79; padding-bottom: 4px; border-bottom: 1px solid #d6dee8; margin-bottom: 10px; }
.summary-panel { background: #f7f9fc; border: 1px solid #e2e9f2; border-radius: 6px; padding: 14px 16px; margin-bottom: 18px; }
.summary-text { color: #2b3648; white-space: pre-wrap; }
.stat-list { display: flex; gap: 26px; margin-top: 12px; }
.stat-list li { display: flex; align-items: baseline; gap: 6px; }
.stat-num { font-size: 16pt; font-weight: 700; color: #1f4e79; }
.stat-label { font-size: 9pt; color: #5a6879; }
.change { border: 1px solid #e2e9f2; border-radius: 6px; padding: 12px 14px; margin-bottom: 14px; }
.change-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; }
.change-index { font-size: 9pt; font-weight: 700; color: #ffffff; background: #1f4e79; border-radius: 4px; padding: 1px 7px; }
.change-section { font-size: 12pt; color: #16233a; }
.meta-table { margin-bottom: 9px; font-size: 9.5pt; }
.meta-table th { width: 68px; text-align: left; color: #7a8798; font-weight: 400; padding: 3px 8px 3px 0; vertical-align: top; }
.meta-table td { color: #2b3648; padding: 3px 12px 3px 0; vertical-align: top; }
.diff-table { table-layout: fixed; border: 1px solid #e2e9f2; border-radius: 4px; overflow: hidden; }
.diff-table th { font-size: 9pt; font-weight: 700; letter-spacing: 0.5px; padding: 6px 10px; text-align: left; border-bottom: 1px solid #e2e9f2; }
.diff-table th.before-head { background: #fdf3f3; color: #8a4b4b; }
.diff-table th.after-head { background: #f2f8f3; color: #2f6b3a; }
.diff-table td.cell { vertical-align: top; padding: 9px 10px; font-size: 10pt; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.diff-table td.before { background: #fdf6f6; color: #6b4a4a; }
.diff-table td.after { background: #f4faf5; color: #2f5d3a; }
.empty-state { border: 1px dashed #d6dee8; border-radius: 6px; padding: 22px; text-align: center; color: #7a8798; }
`;

/**
 * @param {{title?: string, changes?: Change[], summary?: string}} input
 * @returns {string} complete HTML document
 */
export function buildCompareHtml(input) {
  const model = normalizeCompare(input);
  const statList = [
    `<li><span class="stat-num">${model.changes.length}</span><span class="stat-label">处修改</span></li>`,
    `<li><span class="stat-num">${model.sectionCount}</span><span class="stat-label">个模块</span></li>`,
  ].join('');

  const articles = model.changes.length
    ? model.changes.map((change, index) => {
      const before = change.before || '（原文未涉及）';
      const after = change.after || '（本次无改动）';
      return `<article class="change">
  <div class="change-head"><span class="change-index">${String(index + 1).padStart(2, '0')}</span><h3 class="change-section">${escapeHtml(change.section || '未命名修改')}</h3></div>
  <table class="meta-table"><tbody>
    <tr><th>修改位置</th><td>${escapeHtml(change.section || '—')}</td><th>修改原因</th><td>${escapeHtml(change.reason || '—')}</td></tr>
  </tbody></table>
  <table class="diff-table">
    <colgroup><col style="width:50%"/><col style="width:50%"/></colgroup>
    <thead><tr><th class="before-head">原文（优化前）</th><th class="after-head">优化后</th></tr></thead>
    <tbody><tr><td class="cell before">${escapeHtmlMultiline(before)}</td><td class="cell after">${escapeHtmlMultiline(after)}</td></tr></tbody>
  </table>
</article>`;
    }).join('\n')
    : '<p class="empty-state">本次没有需要对比的修改内容。</p>';

  const body = `<main class="page">
  <header class="report-head">
    <p class="eyebrow">Resume Optimization Report</p>
    <h1>${escapeHtml(model.title)}</h1>
    <p class="report-sub">优化前后逐项对比 · 共 ${model.changes.length} 处修改</p>
  </header>
  <section class="summary-panel">
    <h2 class="panel-title">优化概览</h2>
    <p class="summary-text">${escapeHtmlMultiline(model.summary || '本次优化在保持真实经历的前提下，强化了与目标岗位的匹配度、关键词密度与表达结构。')}</p>
    <ul class="stat-list">${statList}</ul>
  </section>
  <section class="changes">
    <h2 class="panel-title">逐项对比</h2>
    ${articles}
  </section>
</main>`;
  return documentShell(model.title, body, COMPARE_CSS);
}

/**
 * @param {{title?: string, changes?: Change[], summary?: string}} input
 * @returns {string} Markdown comparison report
 */
export function buildCompareMarkdown(input) {
  const model = normalizeCompare(input);
  const lines = [];
  lines.push(`# ${escapeMarkdown(model.title)}`, '');
  lines.push(`> 优化前后逐项对比 · 共 ${model.changes.length} 处修改`, '');
  lines.push('## 优化概览', '');
  lines.push(escapeMarkdown(model.summary || '本次优化在保持真实经历的前提下，强化了与目标岗位的匹配度、关键词密度与表达结构。'), '');
  lines.push(`- 修改处数：${model.changes.length}`, `- 涉及模块：${model.sectionCount}`, '');
  lines.push('## 逐项对比', '');

  if (!model.changes.length) {
    lines.push('_本次没有需要对比的修改内容。_', '');
  } else {
    model.changes.forEach((change, index) => {
      const heading = change.section || '未命名修改';
      lines.push(`### ${index + 1}. ${escapeMarkdown(heading)}`, '');
      lines.push(`- **修改位置**：${escapeMarkdown(change.section || '—')}`);
      lines.push(`- **修改原因**：${escapeMarkdown(change.reason || '—')}`, '');
      lines.push('| 原文（优化前） | 优化后 |', '| --- | --- |');
      lines.push(`| ${escapeMarkdown(change.before || '（原文未涉及）', { pipe: true })} | ${escapeMarkdown(change.after || '（本次无改动）', { pipe: true })} |`, '');
    });
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/* ------------------------------------------------------------------ *
 * shell
 * ------------------------------------------------------------------ */

/**
 * @param {string} title
 * @param {string} body
 * @param {string} extraCss
 */
function documentShell(title, body, extraCss) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(title)}</title>
<style>${BASE_CSS}${extraCss}</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Exposed for tests: the exact font stack used in generated documents. */
export const RESUME_FONT_STACK = FONT_STACK;
/** Exposed for tests: monospace stack used by the compare report. */
export const RESUME_MONO_STACK = MONO_STACK;
/** Exposed for tests: the shared A4 @page rule. */
export const RESUME_PRINT_CSS = BASE_CSS;
