import zlib from 'node:zlib';
import { test, eq, ok, includes, throwsCode, finish } from './_assert.mjs';
import { extractText } from '../../src/host/documents/index.js';
import { createZip } from '../../src/host/documents/zip.js';

const DEFAULT_TEXT = '张三前端工程师工作经历负责核心链路优化性能提升个人优势熟悉框架工程化实践';

/**
 * Minimal, standards-shaped PDF with one page, one Type0 font and a ToUnicode
 * CMap. Object offsets in the xref are not needed by the parser (it scans).
 * @param {{ text?: string, content?: string, compress?: boolean }} [opts]
 */
function buildPdf(opts = {}) {
  const text = opts.text ?? DEFAULT_TEXT;
  const codes = [...text].map((_, i) => (i + 1).toString(16).padStart(4, '0'));
  const cmap = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    `${codes.length} beginbfchar`,
    ...[...text].map((ch, i) => `<${codes[i]}> <${utf16beHex(ch)}>`),
    'endbfchar',
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
  const content = opts.content ?? `BT /F1 18 Tf 1 0 0 1 72 720 Tm <${codes.join('')}> Tj ET`;
  const contentBytes = opts.compress === false ? Buffer.from(content, 'latin1') : zlib.deflateSync(Buffer.from(content, 'latin1'));
  const cmapBytes = Buffer.from(cmap, 'latin1');
  const filter = opts.compress === false ? '' : ' /Filter /FlateDecode';

  const parts = [];
  const add = (num, body) => { parts.push(`${num} 0 obj\n${body}\nendobj\n`); };
  add(1, '<< /Type /Catalog /Pages 2 0 R >>');
  add(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>');
  add(4, '<< /Type /Font /Subtype /Type0 /BaseFont /FakeCJK /Encoding /Identity-H /ToUnicode 6 0 R >>');
  parts.push(`5 0 obj\n<< /Length ${contentBytes.length}${filter} >>\nstream\n`);
  parts.push(contentBytes);
  parts.push('\nendstream\nendobj\n');
  parts.push(`6 0 obj\n<< /Length ${cmapBytes.length} >>\nstream\n`);
  parts.push(cmapBytes);
  parts.push('\nendstream\nendobj\n');
  parts.push('trailer\n<< /Root 1 0 R >>\n%%EOF\n');
  return Buffer.concat([Buffer.from('%PDF-1.4\n', 'latin1'), Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p, 'latin1'))))]);
}

await test('txt: UTF-8 BOM is stripped and meta is filled', async () => {
  const raw = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('张三\n前端工程师\n\n负责 A', 'utf8')]);
  const { text, meta } = await extractText({ name: '简历.txt', ext: 'txt', bytes: raw });
  notStartsWithBom(text);
  includes(text, '张三', 'text');
  includes(text, '负责 A', 'text body');
  eq(meta.ext, 'txt', 'meta.ext');
  eq(meta.chars, text.length, 'meta.chars');
  eq(meta.encoding, 'utf-8', 'meta.encoding');
});

await test('md: UTF-8 content is returned verbatim', async () => {
  const md = '# 张三\n\n## 工作经历\n\n- 负责核心链路\n';
  const { text, meta } = await extractText({ name: 'resume.md', bytes: Buffer.from(md, 'utf8') });
  includes(text, '# 张三', 'heading');
  includes(text, '负责核心链路', 'bullet');
  eq(meta.ext, 'md', 'meta.ext');
  eq(meta.chars, text.length, 'meta.chars');
});

await test('txt: UTF-16LE with BOM decodes', async () => {
  const body = Buffer.from('李四\n测试', 'utf16le');
  const raw = Buffer.concat([Buffer.from([0xff, 0xfe]), body]);
  const { text, meta } = await extractText({ ext: 'txt', bytes: raw });
  includes(text, '李四', 'name');
  eq(meta.encoding, 'utf-16le', 'meta.encoding');
});

await test('.doc is rejected with a Chinese save-as-docx hint', async () => {
  const err = await throwsCode(
    () => extractText({ name: '简历.doc', ext: 'doc', bytes: Buffer.from([0xd0, 0xcf, 0x11, 0xe0]) }),
    'EXTRACT_UNSUPPORTED',
    'doc',
  );
  includes(err.message, '另存为', 'doc hint');
  includes(err.message, '.docx', 'doc hint target');
});

await test('unknown extension is rejected', async () => {
  await throwsCode(
    () => extractText({ name: '简历.rtf', bytes: Buffer.from('{\\rtf1}') }),
    'EXTRACT_UNSUPPORTED',
    'rtf',
  );
});

await test('empty upload is rejected', async () => {
  await throwsCode(() => extractText({ name: '简历.pdf', ext: 'pdf', bytes: Buffer.alloc(0) }), 'EXTRACT_EMPTY_FILE', 'empty');
});

await test('docx missing word/document.xml is rejected', async () => {
  const zip = createZip([{ name: 'hello.txt', data: Buffer.from('hi') }]);
  await throwsCode(() => extractText({ name: 'fake.docx', ext: 'docx', bytes: zip }), 'EXTRACT_UNSUPPORTED', 'fake docx');
});

await test('PDF with Type0 font + ToUnicode CMap decodes Chinese text', async () => {
  const { text, meta } = await extractText({ name: '简历.pdf', ext: 'pdf', bytes: buildPdf() });
  includes(text, '张三', 'decoded Chinese');
  eq(meta.ext, 'pdf', 'meta.ext');
  eq(meta.pages, 1, 'meta.pages');
  eq(meta.isScanned, false, 'meta.isScanned');
  ok(meta.chars > 0, 'meta.chars');
});

await test('PDF with stored (uncompressed) content stream also works', async () => {
  const { text } = await extractText({ name: 'a.pdf', ext: 'pdf', bytes: buildPdf({ compress: false }) });
  includes(text, '张三', 'stored stream');
});

await test('PDF with a simple WinAnsi font (no ToUnicode) falls back to Latin-1', async () => {
  const plain = 'Senior Frontend Engineer with React and Node.js experience';
  const content = `BT /F1 12 Tf 72 720 Td (${plain}) Tj ET`;
  const bytes = buildSimplePdf(content);
  const { text, meta } = await extractText({ name: 'en.pdf', ext: 'pdf', bytes });
  includes(text, plain, 'latin text');
  eq(meta.pages, 1, 'meta.pages');
});

await test('image-only PDF raises EXTRACT_EMPTY with scanned hint', async () => {
  const err = await throwsCode(
    () => extractText({ name: 'scan.pdf', ext: 'pdf', bytes: buildPdf({ content: '0 0 100 100 re f' }) }),
    'EXTRACT_EMPTY',
    'scanned pdf',
  );
  includes(err.message, '扫描', 'scanned hint');
  ok(err.meta && err.meta.isScanned === true, 'err.meta.isScanned');
});

await test('non-PDF bytes with .pdf extension raise EXTRACT_CORRUPT', async () => {
  await throwsCode(
    () => extractText({ name: 'x.pdf', ext: 'pdf', bytes: Buffer.from('not a pdf at all, just text') }),
    'EXTRACT_CORRUPT',
    'corrupt pdf',
  );
});

/** A page using a simple /Type1 WinAnsi font (no ToUnicode), ASCII text only. */
function buildSimplePdf(content) {
  const body = Buffer.from(content, 'latin1');
  const parts = [
    '%PDF-1.4\n',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    `5 0 obj\n<< /Length ${body.length} >>\nstream\n`,
  ];
  parts.push(body);
  parts.push('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  return Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p, 'latin1'))));
}

function notStartsWithBom(text) {
  if (text.charCodeAt(0) === 0xfeff) throw new Error('text still starts with a BOM');
}

function utf16beHex(ch) {
  return Buffer.from(ch, 'utf16le').swap16().toString('hex').toUpperCase();
}

finish();
