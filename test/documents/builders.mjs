import { test, eq, ok, includes, notIncludes, finish } from './_assert.mjs';
import {
  buildResumeHtml,
  buildResumeMarkdown,
  buildCompareHtml,
  buildCompareMarkdown,
} from '../../src/host/documents/index.js';

const doc = {
  name: '张三',
  title: '前端工程师',
  contact: ['138****0000', 'zhang@example.com'],
  sections: [
    { heading: '工作经历', lines: ['• 负责核心链路优化，首屏提升 40%', '负责 B 项目'] },
    { heading: '个人优势', lines: ['熟悉 React / Vue'] },
  ],
};

const changes = [
  {
    section: '工作经历',
    before: '负责 A 项目 | 前端',
    after: '主导 A 项目前端架构，首屏性能提升 40%',
    reason: '补充量化结果与主导角色',
  },
  {
    section: '个人优势',
    before: '会 React',
    after: '熟悉 React 18 并发特性与性能调优',
    reason: '与 JD 关键词对齐',
  },
];

const summary = '围绕目标岗位强化了「性能优化」与「主导」两类关键词，并补充了量化结果。';

await test('resume HTML: A4 print CSS, CJK font stack and structure', () => {
  const html = buildResumeHtml(doc);
  includes(html, '@page', 'print rule');
  includes(html, 'size: A4', 'A4');
  includes(html, 'margin: 14mm', 'margins');
  includes(html, 'Microsoft YaHei', 'CJK font');
  includes(html, 'SimSun', 'fallback font');
  includes(html, 'font-size: 26pt', 'name typography');
  includes(html, '<h1 class="resume-name">张三</h1>', 'name');
  includes(html, '前端工程师', 'title');
  includes(html, '138****0000', 'contact');
  includes(html, 'class="sep"', 'contact separator');
  includes(html, 'class="sec-title">工作经历</h2>', 'section heading');
  includes(html, 'background: #1f3a5f', 'ribbon section bar');
  includes(html, 'border-left: 6px solid #0e2a47', 'ribbon edge');
  includes(html, '负责核心链路优化，<strong class="kw">首屏</strong>提升 40%', 'bullet content + keyword');
  includes(html, '<strong class="kw">React</strong>', 'english keyword');
  notIncludes(html, '• 负责核心链路优化', 'bullet marker must not be duplicated');
  ok(html.trimStart().startsWith('<!DOCTYPE html>'), 'doctype');
});

await test('resume HTML: entry rows, labels and hierarchy', () => {
  const html = buildResumeHtml({
    name: '李四',
    title: '后端工程师',
    contact: ['13800000000'],
    sections: [{
      heading: '工作经历',
      lines: [
        '支付中台｜核心开发｜2023.03 – 2024.06',
        '基础设施：Kubernetes、Kafka',
        '  · 主导订单链路重构，QPS 提升 3 倍',
        '    · 拆出对账服务，日处理 2000 万单',
      ],
    }],
  });
  includes(html, 'class="entry"', 'entry row');
  includes(html, '<span class="entry-name">支付中台</span>', 'entry name');
  includes(html, '<span class="entry-role">核心开发</span>', 'entry role');
  includes(html, '<span class="entry-time">2023.03 – 2024.06</span>', 'entry date right aligned');
  includes(html, '<span class="lbl">基础设施</span>：', 'bold label + colon');
  includes(html, '<strong class="kw">Kubernetes</strong>、<strong class="kw">Kafka</strong>', 'keywords in body');
  includes(html, '<li class="lvl1">', 'indented child');
  includes(html, '<li class="lvl2">', 'second level child');
  includes(html, '主导订单链路重构', 'child content');
  // The entry line must not be emitted as a plain bullet.
  notIncludes(html, '<li class="lvl0">支付中台', 'entry not a bullet');
});

await test('resume HTML escapes all user text', () => {
  const html = buildResumeHtml({
    name: '<img src=x onerror=alert(1)>',
    title: 'R&D "架构师"',
    contact: ['a&b'],
    sections: [{ heading: '<script>alert(1)</script>', lines: ['<b>粗体</b>'] }],
  });
  notIncludes(html, '<img src=x', 'raw img tag');
  notIncludes(html, '<script>alert(1)</script>', 'raw script tag');
  includes(html, '&lt;img src=x onerror=alert(1)&gt;', 'escaped img');
  includes(html, 'R&amp;D &quot;架构师&quot;', 'escaped title');
  includes(html, '&lt;b&gt;粗体&lt;/b&gt;', 'escaped body');
});

await test('resume Markdown: headings, contact, bullets', () => {
  const md = buildResumeMarkdown(doc);
  ok(md.startsWith('# 张三'), 'h1');
  includes(md, '**前端工程师**', 'title');
  includes(md, '138****0000 ｜ zhang@example.com', 'contact line');
  includes(md, '## 工作经历', 'h2');
  includes(md, '- 负责核心链路优化，首屏提升 40%', 'bullet line');
  eq(md.trim().endsWith('熟悉 React / Vue'), true, 'last line');
});

await test('resume Markdown escapes structural prefixes', () => {
  const md = buildResumeMarkdown({ name: '张三', sections: [{ heading: 'A', lines: ['# 看起来像标题', '1. 看起来像列表'] }] });
  includes(md, '\\# 看起来像标题', 'escaped hash');
  // Ordered-list markers are treated as existing bullets and normalised away.
  includes(md, '- 看起来像列表', 'ordered marker stripped');
});

await test('compare Markdown contains title, summary, per-change table', () => {
  const md = buildCompareMarkdown({ title: '张三 · 简历优化对比', changes, summary });
  includes(md, '# 张三 · 简历优化对比', 'title');
  includes(md, '## 优化概览', 'summary heading');
  includes(md, '围绕目标岗位强化了', 'summary text');
  includes(md, '- 修改处数：2', 'count');
  includes(md, '- 涉及模块：2', 'section count');
  includes(md, '## 逐项对比', 'changes heading');
  includes(md, '### 1. 工作经历', 'change 1 heading');
  includes(md, '**修改原因**：补充量化结果与主导角色', 'reason');
  includes(md, '| 原文（优化前） | 优化后 |', 'table header');
  includes(md, '| --- | --- |', 'table separator');
  includes(md, '主导 A 项目前端架构，首屏性能提升 40%', 'after text');
  includes(md, '负责 A 项目 \\| 前端', 'pipe escaped in table cell');
  eq(md.includes('\n\n\n'), false, 'no triple newlines');
});

await test('compare Markdown handles empty changes', () => {
  const md = buildCompareMarkdown({ title: 'T', changes: [], summary: 's' });
  includes(md, '本次没有需要对比的修改内容', 'empty state');
  includes(md, '- 修改处数：0', 'zero count');
});

await test('compare HTML: side-by-side tinted table, counts, escaped text', () => {
  const html = buildCompareHtml({ title: '张三 <对比>', changes, summary });
  includes(html, '@page', 'print rule');
  includes(html, 'size: A4', 'A4');
  includes(html, 'margin: 14mm', 'margin');
  includes(html, 'Microsoft YaHei', 'CJK font');
  includes(html, '张三 &lt;对比&gt;', 'escaped title');
  includes(html, 'class="before-head"', 'before header');
  includes(html, 'class="after-head"', 'after header');
  includes(html, 'td class="cell before"', 'before cell');
  includes(html, 'td class="cell after"', 'after cell');
  includes(html, 'background: #fdf6f6', 'before tint');
  includes(html, 'background: #f4faf5', 'after tint');
  includes(html, '2</span><span class="stat-label">处修改', 'change count');
  includes(html, '2</span><span class="stat-label">个模块', 'section count');
  includes(html, '补充量化结果与主导角色', 'reason text');
  includes(html, '主导 A 项目前端架构，首屏性能提升 40%', 'after text');
  ok(html.trimStart().startsWith('<!DOCTYPE html>'), 'doctype');
});

await test('compare HTML never injects raw user strings', () => {
  const html = buildCompareHtml({
    title: '<svg onload=alert(1)>',
    changes: [{ section: '<iframe>', before: '<script>x</script>', after: '<b>y</b>', reason: '"r"' }],
    summary: '<img src=1>',
  });
  notIncludes(html, '<svg onload', 'raw svg');
  notIncludes(html, '<iframe>', 'raw iframe');
  notIncludes(html, '<script>x</script>', 'raw script');
  notIncludes(html, '<img src=1>', 'raw img');
  includes(html, '&lt;svg onload=alert(1)&gt;', 'escaped svg');
  includes(html, '&lt;script&gt;x&lt;/script&gt;', 'escaped script');
});

await test('compare HTML preserves newlines in before/after cells', () => {
  const html = buildCompareHtml({
    title: 'T',
    changes: [{ section: 'S', before: '第一行\n第二行', after: 'a\nb', reason: 'r' }],
    summary: 's',
  });
  includes(html, '第一行<br>第二行', 'newline as br');
});

await test('generated bytes survive a self-check of tag balance', () => {
  const html = buildResumeHtml(doc);
  const opens = (html.match(/<section\b/g) || []).length;
  const closes = (html.match(/<\/section>/g) || []).length;
  eq(opens, closes, 'section balance');
  const ulOpen = (html.match(/<ul\b/g) || []).length;
  const ulClose = (html.match(/<\/ul>/g) || []).length;
  eq(ulOpen, ulClose, 'ul balance');
});

finish();
