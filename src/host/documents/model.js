/**
 * Shared document model helpers.
 *
 * `doc` shape (fixed by CONTRACT.md):
 *   {
 *     name: string,
 *     title: string,
 *     contact: string[],
 *     sections: [{ heading: string, lines: string[] }]
 *   }
 */

import { documentError } from './errors.js';

/** @typedef {{ heading: string, lines: string[] }} DocSection */
/** @typedef {{ name: string, title: string, contact: string[], sections: DocSection[] }} ResumeDoc */

/**
 * Turn arbitrary (LLM produced) input into a sane ResumeDoc without mutating it.
 * Never throws for shape problems: the host already validates, this is a safety net.
 *
 * @param {any} doc
 * @returns {ResumeDoc}
 */
export function normalizeDoc(doc) {
  const src = doc && typeof doc === 'object' ? doc : {};
  const name = cleanInline(src.name, 80);
  const title = cleanInline(src.title, 160);
  const contact = toLineArray(src.contact).slice(0, 12);
  const rawSections = Array.isArray(src.sections) ? src.sections : [];
  const sections = [];
  for (const raw of rawSections) {
    if (!raw || typeof raw !== 'object') continue;
    const heading = cleanInline(raw.heading, 120);
    // Section lines keep their leading indentation: the original resume uses it
    // to express hierarchy (项目 -> 项目描述 -> 职责). Rendering trims it and
    // turns the width into a nesting level instead.
    const lines = toLineArray(raw.lines, { preserveIndent: true });
    if (!heading && !lines.length) continue;
    sections.push({ heading, lines });
  }
  return { name, title, contact, sections };
}

/**
 * Coerce a value into a list of non-empty single-line-ish strings.
 * Strings are split on newlines; arrays are flattened one level.
 *
 * With `preserveIndent`, leading spaces/tabs are kept so the caller can turn
 * them into a nesting level; otherwise every line is trimmed.
 *
 * @param {any} value
 * @param {{ preserveIndent?: boolean }} [opts]
 * @returns {string[]}
 */
export function toLineArray(value, opts = {}) {
  const out = [];
  const push = (v) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) { for (const item of v) push(item); return; }
    const text = typeof v === 'string' ? v : String(v);
    for (const line of text.split(/\r\n|\r|\n/)) {
      const clean = stripControl(line);
      const trimmed = opts.preserveIndent
        ? clean.replace(/[ \t]+$/g, '')
        : clean.trim();
      if (trimmed.trim()) out.push(trimmed);
    }
  };
  push(value);
  return out;
}

/**
 * Single line text: newlines/tabs collapsed to spaces, control chars removed.
 * @param {any} value
 * @param {number} [max]
 */
export function cleanInline(value, max = 0) {
  if (value === null || value === undefined) return '';
  let text = stripControl(String(value)).replace(/\s+/g, ' ').trim();
  if (max > 0 && text.length > max) text = text.slice(0, max);
  return text;
}

/**
 * Remove C0/C1 control characters except \n and \t.
 * @param {string} text
 */
export function stripControl(text) {
  return String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '');
}

/**
 * Normalize a file extension (".PDF" -> "pdf").
 * Falls back to the extension found in `name`.
 *
 * @param {string} [ext]
 * @param {string} [name]
 * @returns {string}
 */
export function normalizeExt(ext, name) {
  let value = cleanInline(ext).toLowerCase();
  value = value.replace(/^\./, '');
  if (!value && name) {
    const m = /\.([A-Za-z0-9]{1,8})$/.exec(cleanInline(name));
    if (m) value = m[1].toLowerCase();
  }
  if (value === 'markdown') return 'md';
  if (value === 'text' || value === 'plain') return 'txt';
  if (value === 'jpeg' || value === 'jpg' || value === 'png') return value;
  return value;
}

/** Formats accepted by writeResume. `.doc` is routed to docx by the caller. */
const FORMATS = new Set(['pdf', 'docx', 'md', 'txt']);

/**
 * @param {string} format
 * @returns {'pdf'|'docx'|'md'|'txt'}
 */
export function normalizeFormat(format) {
  const value = cleanInline(format).toLowerCase().replace(/^\./, '');
  if (value === 'doc') return 'docx';
  if (value === 'markdown') return 'md';
  if (!FORMATS.has(value)) {
    throw documentError(
      'RESUME_FORMAT_UNSUPPORTED',
      `不支持的简历导出格式「${value || '空'}」，仅支持 PDF / DOCX / Markdown / 纯文本。`,
    );
  }
  return /** @type {'pdf'|'docx'|'md'|'txt'} */ (value);
}

/**
 * Windows-safe file base name (no directory traversal, no reserved chars).
 * @param {string} [name]
 * @returns {string}
 */
export function sanitizeBaseName(name) {
  let base = cleanInline(name, 120);
  base = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ');
  base = base.replace(/\s+/g, ' ').trim();
  base = base.replace(/^[.\s]+|[.\s]+$/g, '');
  // Never allow a bare "." / ".." or an empty name.
  if (!base || base === '.' || base === '..') base = '简历';
  if (base.length > 90) base = base.slice(0, 90).trim() || '简历';
  return base;
}

/**
 * Strip a leading bullet marker so HTML/Markdown lists do not double-bullet.
 * @param {string} line
 */
export function stripBullet(line) {
  const text = String(line);
  const m = /^\s*(?:[•·▪◦●○\-–—*]|\d{1,2}[.、)）]|[（(]\d{1,2}[)）])\s+/.exec(text);
  return m ? text.slice(m[0].length) : text;
}

/** @param {string} line */
export function isBulletLine(line) {
  return stripBullet(line) !== String(line);
}

/* ------------------------------------------------------------------ *
 * resume line classification (shared by HTML and DOCX renderers)
 * ------------------------------------------------------------------ */

const YEAR = '(?:19|20)\\d{2}';
const MONTH = '(?:\\s*[.\\-/年]\\s*\\d{1,2}\\s*月?)?';
const RANGE_END = `(?:${YEAR}${MONTH}|至今|现在|目前|present|now)`;
const DATE_RANGE_RE = new RegExp(
  `^${YEAR}${MONTH}(?:\\s*(?:[-–—~～至到]|to)\\s*${RANGE_END})?$`,
  'i',
);

/**
 * Does this fragment look like a date / date range, e.g. `2023.03 – 2024.06`,
 * `2023/03-2024/06`, `2023年3月 - 至今`, `2021 - 2024`?
 * @param {unknown} value
 */
export function looksLikeDateRange(value) {
  const text = cleanInline(value);
  return Boolean(text) && DATE_RANGE_RE.test(text);
}

/**
 * Leading indentation width in "columns" (tab counts as 2, full-width space 2).
 * @param {string} line
 */
export function indentWidth(line) {
  const prefix = /^[ \t\u3000]*/.exec(String(line))?.[0] || '';
  let width = 0;
  for (const ch of prefix) width += ch === ' ' ? 1 : 2;
  return width;
}

const LABEL_RE = /^([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9 ·+．./_-]{0,11})[：:]\s*(.*)$/;
const URL_LIKE_LABEL = /^(?:https?|ftp|mailto|tel|file)$/i;

/**
 * Classify one resume line into the shapes the renderers understand:
 *  - `entry`   project / company row: name + role + right aligned date
 *  - `labeled` "涉及技术：React…" / "个人职责：" (label bold, rest normal)
 *  - `bullet`  ordinary description line
 *
 * Hierarchy is derived from leading indentation (2 columns = 1 level, max 2).
 * Text is already bullet-stripped; callers must escape it for their format.
 *
 * @param {string} raw
 * @returns {null | {kind:'entry',name:string,role:string,time:string,level:number}
 *   | {kind:'labeled',label:string,text:string,level:number}
 *   | {kind:'bullet',text:string,level:number}}
 */
export function classifyResumeLine(raw) {
  const original = String(raw ?? '');
  const level = Math.min(2, Math.floor(indentWidth(original) / 2));
  const text = stripBullet(original).trim();
  if (!text) return null;

  // 1) Explicit separators: tabs, ｜, | (two to four cells with one date cell).
  const cells = text.split(/\t|\s*[｜|]\s*/).map((cell) => cell.trim()).filter(Boolean);
  if (cells.length >= 2 && cells.length <= 4) {
    const timeIndex = cells.findIndex((cell) => looksLikeDateRange(cell));
    if (timeIndex > 0) {
      const time = cells[timeIndex];
      const rest = cells.filter((_, index) => index !== timeIndex);
      return {
        kind: 'entry',
        name: rest[0],
        role: rest.slice(1).join(' ｜ '),
        time,
        level,
      };
    }
  }

  // 2) Date at the end, separated by two or more spaces (no pipe in the text).
  const spaced = /^(.+?)\s{2,}(.+)$/.exec(text);
  if (spaced && looksLikeDateRange(spaced[2])) {
    return { kind: 'entry', name: spaced[1].trim(), role: '', time: spaced[2].trim(), level };
  }

  // 3) Date in trailing parentheses: 项目名（2023.03 – 2024.06）
  const paren = /^(.+?)\s*[（(]\s*([^（）()]+?)\s*[)）]\s*$/.exec(text);
  if (paren && looksLikeDateRange(paren[2])) {
    return { kind: 'entry', name: paren[1].trim(), role: '', time: paren[2].trim(), level };
  }

  // 4) "标签：内容" — a bold lead-in label, very common in Chinese resumes.
  const label = LABEL_RE.exec(text);
  if (label && !URL_LIKE_LABEL.test(label[1].trim()) && !/[：:]/.test(label[1])) {
    return { kind: 'labeled', label: label[1].trim(), text: label[2].trim(), level };
  }

  return { kind: 'bullet', text, level };
}
