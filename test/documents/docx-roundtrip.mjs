import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, eq, ok, includes, finish } from './_assert.mjs';
import { writeDocx, createDocxBuffer, extractDocxText } from '../../src/host/documents/docx.js';
import { readZipEntries, getZipEntry } from '../../src/host/documents/zip.js';
import { extractText } from '../../src/host/documents/index.js';

const doc = {
  name: '张三',
  title: '前端工程师',
  contact: ['138****0000', 'zhang@example.com'],
  sections: [
    { heading: '工作经历', lines: ['负责 A 项目的核心链路', '负责 B 项目的性能优化'] },
    { heading: '个人优势', lines: ['熟悉 React、Vue 与 Node.js'] },
  ],
};

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-room-docx-'));

try {
  await test('docx bytes are a real ZIP package', () => {
    const buf = createDocxBuffer(doc);
    ok(buf.length > 1000, 'zip size');
    eq(buf.subarray(0, 2).toString('latin1'), 'PK', 'zip signature');
    const entries = [...readZipEntries(buf).keys()].sort();
    const expected = [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/numbering.xml',
      'word/styles.xml',
    ].sort();
    eq(JSON.stringify(entries), JSON.stringify(expected), 'zip entries');
  });

  await test('writeDocx creates nested directories and UTF-8 package parts', async () => {
    const outPath = path.join(tmpRoot, 'nested', 'deep', '张三-前端工程师.docx');
    const res = await writeDocx({ doc, outPath });
    eq(path.resolve(res.path), path.resolve(outPath), 'returned path');
    const stat = await fs.stat(outPath);
    ok(stat.size > 1000, 'file size');
    const entries = readZipEntries(await fs.readFile(outPath));
    const docXml = entries.get('word/document.xml').toString('utf8');
    includes(docXml, '张三', 'document.xml name');
    includes(docXml, 'w:eastAsia="Microsoft YaHei"', 'CJK eastAsia font');
    includes(docXml, 'w:pStyle w:val="Heading1"', 'heading style applied');
    includes(docXml, '<w:sectPr>', 'section properties');
    const styles = entries.get('word/styles.xml').toString('utf8');
    includes(styles, 'Heading1', 'styles.xml heading');
    includes(styles, 'heading 1', 'styles.xml heading name');
  });

  await test('extractText(writeDocx output) round-trips every line', async () => {
    const buf = createDocxBuffer(doc);
    const { text, meta } = await extractText({ name: 'x.docx', ext: 'docx', bytes: buf });
    const expected = [
      '张三',
      '前端工程师',
      '138****0000 ｜ zhang@example.com',
      '工作经历',
      '负责 A 项目的核心链路',
      '负责 B 项目的性能优化',
      '个人优势',
      '熟悉 React、Vue 与 Node.js',
    ].join('\n');
    eq(text, expected, 'round-trip text');
    eq(meta.ext, 'docx', 'meta.ext');
    eq(meta.chars, text.length, 'meta.chars');
    ok(Array.isArray(meta.headings) && meta.headings.length === 2, 'meta.headings length');
    eq(meta.headings[0].text, '工作经历', 'first heading');
    eq(meta.headings[0].level, 1, 'first heading level');
  });

  await test('extractDocxText survives XML special characters', () => {
    const tricky = {
      name: '李四 & 王五',
      title: 'R&D <架构师>',
      contact: ['a"b@c.d'],
      sections: [{ heading: '项目 <X>', lines: ['用 & 连接 <div> 与 "引号"'] }],
    };
    const { text } = extractDocxText(createDocxBuffer(tricky));
    includes(text, '李四 & 王五', 'ampersand name');
    includes(text, 'R&D <架构师>', 'angle brackets');
    includes(text, '用 & 连接 <div> 与 "引号"', 'body specials');
  });

  await test('intra-paragraph line breaks survive as newlines', () => {
    const buf = createDocxBuffer({ name: 'x', sections: [{ heading: 'H', lines: ['第一行\n第二行'] }] });
    const { text } = extractDocxText(buf);
    includes(text, '第一行', 'line 1');
    includes(text, '第二行', 'line 2');
    eq(text.split('\n').filter(Boolean).length, 4, 'name + heading + 2 lines');
  });

  await test('docx layout: ribbon headings, right-aligned date tab, bullet numbering', () => {
    const buf = createDocxBuffer({
      name: '李四',
      title: '后端工程师',
      contact: ['13800000000', 'li@example.com'],
      sections: [{
        heading: '工作经历',
        lines: [
          '支付中台｜核心开发｜2023.03 – 2024.06',
          '基础设施：Kubernetes、Kafka',
          '  · 主导订单链路重构，QPS 提升 3 倍',
        ],
      }],
    });
    const entries = readZipEntries(buf);
    const docXml = getZipEntry(entries, 'word/document.xml').toString('utf8');
    const styles = getZipEntry(entries, 'word/styles.xml').toString('utf8');
    const numbering = getZipEntry(entries, 'word/numbering.xml').toString('utf8');

    includes(docXml, 'w:pStyle w:val="Heading1"', 'heading style');
    includes(docXml, 'w:shd w:val="clear" w:color="auto" w:fill="1F3A5F"', 'navy section bar');
    includes(docXml, '<w:left w:val="single" w:sz="24"', 'ribbon left rule');
    includes(docXml, '<w:tabs><w:tab w:val="right" w:pos="10000"/></w:tabs>', 'date tab stop');
    includes(docXml, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>', 'bullet numbering');
    includes(docXml, '<w:ilvl w:val="1"/>', 'nested bullet level');
    includes(docXml, 'w:line="300"', '1.25 line spacing');
    includes(docXml, 'w:lineRule="auto"', 'auto line rule');
    includes(styles, 'w:fill="1F3A5F"', 'heading style ribbon fill');
    includes(styles, 'w:sz w:val="24"', '12pt heading style');
    includes(numbering, 'w:lvlText w:val="•"', 'round bullet glyph');
    includes(numbering, 'w:lvlText w:val="◦"', 'second-level bullet glyph');

    const { text } = extractDocxText(buf);
    includes(text, '支付中台', 'entry name');
    includes(text, '核心开发', 'entry role');
    includes(text, '2023.03 – 2024.06', 'entry date');
    includes(text, '\t2023.03', 'date separated by a tab run');
    eq(text.split('\n').filter(Boolean).length, 7, 'name/title/contact + heading + 3 lines');
  });
} finally {
  await fs.rm(tmpRoot, { recursive: true, force: true });
}

finish();
