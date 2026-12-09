/**
 * DOCX read + write, zero dependencies.
 *
 * Read:  zip -> word/document.xml -> paragraph/runs -> plain text (+ rough headings).
 * Write: OOXML package ([Content_Types].xml, _rels/.rels, word/document.xml,
 *        word/_rels/document.xml.rels, word/styles.xml, word/numbering.xml)
 *        assembled with the in-repo zip writer.
 *
 * Layout: centred name block, navy ribbon section bars (paragraph shading +
 * a thick left border), entry rows with a right aligned date tab stop and
 * three-level hanging-indent bullet lists — the Word mirror of buildResumeHtml.
 *
 * Round-trip guarantee: text written by writeDocx() is returned line by line by
 * extractDocxText() — headings stay headings, body lines stay body lines.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createZip, readZipEntries, getZipEntry } from './zip.js';
import { documentError } from './errors.js';
import { normalizeDoc, classifyResumeLine } from './model.js';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Fonts that render CJK correctly on Windows/macOS. */
const FONT_CN = 'Microsoft YaHei';
const FONT_CN_FALLBACK = 'SimSun';

/** Colour palette shared with the HTML renderer. */
const INK = '16233A';
const BODY_INK = '1F2430';
const MUTED = '5A6879';
const RIBBON = '1F3A5F';
const RIBBON_EDGE = '0E2A47';
const LABEL_INK = '243B53';

/** Text width inside the 15 mm page margins, in twips (A4 = 11906 twips). */
const TEXT_WIDTH = 10000;

/* ------------------------------------------------------------------ *
 * XML helpers
 * ------------------------------------------------------------------ */

/**
 * Escape text for XML element content / attribute values.
 * @param {string} text
 */
export function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Decode XML entities (named + numeric).
 * @param {string} text
 */
export function decodeXmlEntities(text) {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (whole, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
      try { return String.fromCodePoint(code); } catch { return whole; }
    }
    switch (body) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      default: return whole;
    }
  });
}

/* ------------------------------------------------------------------ *
 * Read
 * ------------------------------------------------------------------ */

/**
 * Extract plain text from a .docx buffer.
 * @param {Buffer} bytes
 * @returns {{ text: string, meta: { paragraphs: number, headings: Array<{level: number, text: string}> } }}
 */
export function extractDocxText(bytes) {
  const entries = readZipEntries(bytes);
  let docXml = getZipEntry(entries, 'word/document.xml');
  if (!docXml) {
    // A .doc renamed to .docx has a CFB header and no DOCX parts.
    throw documentError(
      'EXTRACT_UNSUPPORTED',
      '这个文件不是有效的 Word(.docx)：缺少 word/document.xml。如果它其实是旧版 .doc，请另存为 .docx 后重新上传。',
    );
  }
  return parseDocumentXml(docXml.toString('utf8'));
}

/**
 * @param {string} xml
 * @returns {{ text: string, meta: { paragraphs: number, headings: Array<{level: number, text: string}> } }}
 */
export function parseDocumentXml(xml) {
  if (typeof xml !== 'string' || !xml) {
    throw documentError('EXTRACT_CORRUPT', 'Word 文档内容为空，无法解析。');
  }
  // Strip deleted / invisible content up front.
  const cleaned = xml
    .replace(/<w:del\b[\s\S]*?<\/w:del>/g, '')
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/g, '');

  const paragraphRe = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  const lines = [];
  const headings = [];
  let paragraphs = 0;
  let match;
  while ((match = paragraphRe.exec(cleaned))) {
    const inner = match[1];
    const text = paragraphText(inner);
    paragraphs += 1;
    if (!text.trim()) continue;
    const level = headingLevel(inner);
    if (level !== null) headings.push({ level, text: text.trim() });
    lines.push(text.replace(/[ \t]+$/g, ''));
  }

  if (!lines.length) {
    throw documentError(
      'EXTRACT_EMPTY',
      '这个 Word 文档里没有可读取的文字（可能是纯图片简历）。请把简历内容粘贴到输入框，或换一份文字版 Word 重新上传。',
    );
  }
  return { text: joinLines(lines), meta: { paragraphs, headings } };
}

/**
 * Text of a single w:p element, honouring tabs and explicit breaks.
 * Runs are concatenated; w:t keeps spaces via xml:space="preserve".
 * @param {string} inner
 */
function paragraphText(inner) {
  const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
  let out = '';
  let m;
  while ((m = tokenRe.exec(inner))) {
    const [whole, text] = m;
    if (text !== undefined) out += decodeXmlEntities(text);
    else if (whole.startsWith('<w:tab')) out += '\t';
    else out += '\n';
  }
  return out;
}

/**
 * Rough heading detection: pStyle "HeadingN"/"N"/"Title", or outlineLvl.
 * @param {string} inner
 * @returns {number|null} 1-based level, 0 for Title, or null
 */
function headingLevel(inner) {
  const style = /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(inner);
  if (style) {
    const val = style[1];
    const named = /^(?:heading|标题|Überschrift)\s*([1-9])$/i.exec(val);
    if (named) return Number(named[1]);
    if (/^[1-9]$/.test(val)) return Number(val);
    if (/^(title|标题)$/i.test(val)) return 0;
  }
  const outline = /<w:outlineLvl\b[^>]*w:val="(\d+)"/.exec(inner);
  if (outline) {
    const n = Number(outline[1]);
    if (n >= 0 && n <= 8) return n + 1;
  }
  return null;
}

/**
 * Pages of text are joined with "\n"; blank lines are preserved on purpose
 * (they are meaningful in resumes) but runs of 3+ newlines are collapsed.
 * @param {string[]} lines
 */
function joinLines(lines) {
  const out = [];
  for (const raw of lines) {
    const line = String(raw).replace(/\r/g, '');
    if (!line.trim()) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    for (const piece of line.split('\n')) out.push(piece.replace(/[ \t]+$/g, ''));
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n').trim();
}

/* ------------------------------------------------------------------ *
 * Write
 * ------------------------------------------------------------------ */

/**
 * Write a .docx file for a ResumeDoc.
 * @param {{ doc: any, outPath: string }} args
 * @returns {Promise<{ path: string }>}
 */
export async function writeDocx({ doc, outPath }) {
  const target = path.resolve(String(outPath || ''));
  if (!outPath) {
    throw documentError('DOCX_WRITE_FAILED', '生成 Word 文件失败：缺少输出路径。');
  }
  const model = normalizeDoc(doc);
  let buffer;
  try {
    buffer = createDocxBuffer(model);
  } catch (err) {
    if (/** @type {any} */ (err)?.name === 'DocumentError') throw err;
    throw documentError('DOCX_WRITE_FAILED', `生成 Word 文件失败：${/** @type {Error} */ (err).message}`);
  }
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buffer);
  } catch (err) {
    throw documentError('DOCX_WRITE_FAILED', `写入 Word 文件失败：${/** @type {Error} */ (err).message}`);
  }
  return { path: target };
}

/**
 * Build the .docx package bytes (exported for tests).
 * @param {any} doc
 * @returns {Buffer}
 */
export function createDocxBuffer(doc) {
  const model = normalizeDoc(doc);
  const files = [
    { name: '[Content_Types].xml', data: XML_HEAD + contentTypesXml() },
    { name: '_rels/.rels', data: XML_HEAD + rootRelsXml() },
    { name: 'word/document.xml', data: XML_HEAD + documentXml(model) },
    { name: 'word/_rels/document.xml.rels', data: XML_HEAD + documentRelsXml() },
    { name: 'word/styles.xml', data: XML_HEAD + stylesXml() },
    { name: 'word/numbering.xml', data: XML_HEAD + numberingXml() },
  ];
  return createZip(files);
}

function contentTypesXml() {
  return `
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`;
}

function rootRelsXml() {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
}

function documentRelsXml() {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`;
}

function stylesXml() {
  return `<w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT_CN}" w:hAnsi="${FONT_CN}" w:eastAsia="${FONT_CN}" w:cs="${FONT_CN}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="${BODY_INK}"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:line="300" w:lineRule="auto"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:pBdr><w:left w:val="single" w:sz="24" w:space="6" w:color="${RIBBON_EDGE}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${RIBBON}"/><w:spacing w:before="240" w:after="100" w:line="288" w:lineRule="auto"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="FFFFFF"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style></w:styles>`;
}

function numberingXml() {
  const level = (ilvl, text, left, hanging) => `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="${hanging}"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="${FONT_CN_FALLBACK}" w:hint="eastAsia"/><w:color w:val="${RIBBON}"/></w:rPr></w:lvl>`;
  return `<w:numbering xmlns:w="${W_NS}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${level(0, '•', 340, 220)}${level(1, '◦', 780, 220)}${level(2, '▪', 1220, 220)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
}

/** Run properties in schema order: rFonts, b/bCs, i/iCs, color, sz/szCs. */
function runProperties(style = {}) {
  const { bold = false, italic = false, color = '', size = 21 } = style;
  const rPr = [`<w:rFonts w:ascii="${FONT_CN}" w:hAnsi="${FONT_CN}" w:eastAsia="${FONT_CN}" w:cs="${FONT_CN}"/>`];
  if (bold) rPr.push('<w:b/><w:bCs/>');
  if (italic) rPr.push('<w:i/><w:iCs/>');
  if (color) rPr.push(`<w:color w:val="${color}"/>`);
  rPr.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);
  return `<w:rPr>${rPr.join('')}</w:rPr>`;
}

/** Inline runs: newlines become w:br, tabs become w:tab, text is escaped. */
function inlineXml(text, style = {}) {
  const rPr = runProperties(style);
  const runs = [];
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, lineIndex) => {
    if (lineIndex) runs.push(`<w:r>${rPr}<w:br/></w:r>`);
    const chunks = line.split('\t');
    chunks.forEach((chunk, chunkIndex) => {
      if (chunkIndex) runs.push(`<w:r>${rPr}<w:tab/></w:r>`);
      if (chunk) runs.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(chunk)}</w:t></w:r>`);
    });
  });
  return runs.join('');
}

/**
 * Paragraph properties in schema order:
 * pStyle, keepNext, keepLines, numPr, pBdr, shd, tabs, spacing, ind, jc.
 */
function paragraphProperties(opts = {}) {
  const {
    style = '', keepNext = false, keepLines = false, bullet = false, level = 0,
    shading = '', borderLeft = '', borderBottom = '', tabsRight = 0,
    before = 0, after = 0, line = 300, align = '', indent = 0, hanging = 0,
  } = opts;
  const pPr = [];
  if (style) pPr.push(`<w:pStyle w:val="${escapeXml(style)}"/>`);
  if (keepNext) pPr.push('<w:keepNext/>');
  if (keepLines) pPr.push('<w:keepLines/>');
  if (bullet) pPr.push(`<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);
  const borders = [];
  if (borderLeft) borders.push(`<w:left w:val="single" w:sz="24" w:space="6" w:color="${borderLeft}"/>`);
  if (borderBottom) borders.push(`<w:bottom w:val="single" w:sz="6" w:space="4" w:color="${borderBottom}"/>`);
  if (borders.length) pPr.push(`<w:pBdr>${borders.join('')}</w:pBdr>`);
  if (shading) pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${shading}"/>`);
  if (tabsRight) pPr.push(`<w:tabs><w:tab w:val="right" w:pos="${tabsRight}"/></w:tabs>`);
  const spacing = [`w:line="${line}"`, 'w:lineRule="auto"'];
  if (before) spacing.push(`w:before="${before}"`);
  if (after) spacing.push(`w:after="${after}"`);
  pPr.push(`<w:spacing ${spacing.join(' ')}/>`);
  if (indent) pPr.push(`<w:ind w:left="${indent}" w:hanging="${hanging}"/>`);
  if (align) pPr.push(`<w:jc w:val="${align}"/>`);
  return `<w:pPr>${pPr.join('')}</w:pPr>`;
}

/** A paragraph with one text style. */
function paragraph(text, opts = {}) {
  return `<w:p>${paragraphProperties(opts)}${inlineXml(text, opts)}</w:p>`;
}

/** A paragraph made of differently styled runs (label + body, entry row…). */
function paragraphRuns(segments, opts = {}) {
  const runs = segments
    .filter((segment) => segment && segment.text !== '')
    .map((segment) => inlineXml(segment.text, { size: 21, ...opts, ...segment }))
    .join('');
  return `<w:p>${paragraphProperties(opts)}${runs}</w:p>`;
}

/**
 * @param {ReturnType<typeof normalizeDoc>} model
 */
function documentXml(model) {
  const body = [];
  if (model.name) {
    body.push(paragraph(model.name, {
      bold: true, size: 52, color: INK, align: 'center', after: 30, keepNext: true,
    }));
  }
  if (model.title) {
    body.push(paragraph(model.title, { size: 23, color: MUTED, align: 'center', after: 60, keepNext: true }));
  }
  if (model.contact.length) {
    body.push(paragraph(model.contact.join(' ｜ '), {
      size: 19, color: MUTED, align: 'center', after: 180, borderBottom: 'D6DEE8',
    }));
  }
  for (const section of model.sections) {
    if (section.heading) {
      body.push(paragraph(section.heading, {
        style: 'Heading1', bold: true, size: 24, color: 'FFFFFF',
        shading: RIBBON, borderLeft: RIBBON_EDGE, before: 240, after: 100,
        keepNext: true, keepLines: true, line: 288,
      }));
    }
    for (const raw of section.lines) {
      const node = classifyResumeLine(raw);
      if (!node) continue;
      if (node.kind === 'entry') {
        const runs = [{ text: node.name, bold: true, size: 22, color: INK }];
        if (node.role) runs.push({ text: ` ｜ ${node.role}`, size: 19, color: MUTED });
        runs.push({ text: `\t${node.time}`, size: 19, color: MUTED });
        body.push(paragraphRuns(runs, { size: 21, after: 60, tabsRight: TEXT_WIDTH }));
        continue;
      }
      if (node.kind === 'labeled') {
        const runs = [{ text: node.label, bold: true, size: 21, color: LABEL_INK }];
        if (node.text) runs.push({ text: `：${node.text}`, size: 21, color: BODY_INK });
        body.push(paragraphRuns(runs, { size: 21, bullet: true, level: node.level, after: 40 }));
        continue;
      }
      body.push(paragraph(node.text, { size: 21, bullet: true, level: node.level, after: 40 }));
    }
  }
  if (!body.length) {
    // A docx with an empty body is invalid; emit a single empty paragraph.
    body.push(paragraph(' ', { size: 21 }));
  }
  return `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="312"/></w:sectPr></w:body></w:document>`;
}
