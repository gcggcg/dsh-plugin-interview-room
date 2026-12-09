import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, skip, eq, ok, includes, throwsCode, finish } from './_assert.mjs';
import { renderHtmlToPdf, extractText } from '../../src/host/documents/index.js';
import { listBrowsers } from '../../src/host/documents/render.js';

const BROWSERS = [
  process.env.INTERVIEW_ROOM_BROWSER,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

await test('renderHtmlToPdf rejects missing html / outPath with typed error', async () => {
  await throwsCode(() => renderHtmlToPdf({}), 'PDF_RENDER_INVALID', 'no args');
  await throwsCode(() => renderHtmlToPdf({ html: '<p>x</p>' }), 'PDF_RENDER_INVALID', 'no outPath');
});

const browser = await firstExisting(BROWSERS);
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-room-pdf-'));

try {
  if (!browser) {
    skip('html -> PDF render', 'Edge/Chrome not found; install either to run this test');
  } else {
    await test('renders A4 PDF through headless Edge/Chrome', async () => {
      const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/>
<style>@page{size:A4;margin:14mm}body{font-family:"Microsoft YaHei",SimSun,sans-serif}h1{color:#1f3a5f}</style>
</head><body><h1>张三 · 前端工程师</h1><p>负责核心链路优化，首屏性能提升 40%。</p>
<p>React 18 / TypeScript / Node.js</p></body></html>`;
      const outPath = path.join(tmpRoot, 'resume.pdf');
      const result = await renderHtmlToPdf({ html, outPath });
      eq(path.resolve(result.path), path.resolve(outPath), 'returned path');
      const stat = await fs.stat(outPath);
      ok(stat.size > 1000, `pdf size ${stat.size}`);
      const head = (await fs.readFile(outPath)).subarray(0, 5).toString('latin1');
      eq(head, '%PDF-', 'pdf magic');
      const raw = await fs.readFile(outPath, 'latin1');
      ok(/\/Type\s*\/Page\b/.test(raw), 'has a page object');
    });

    await test('rendered PDF text is extractable (Chromium embeds ToUnicode)', async () => {
      const html = '<!DOCTYPE html><html><head><meta charset="utf-8"/></head><body>'
        + '<p>张三你好，这是一份用于验证 PDF 文本抽取链路的测试文档，包含中文与 English 混排内容。</p>'
        + '<p>前端工程师，负责核心链路优化与性能治理，首屏性能提升百分之四十。</p></body></html>';
      const outPath = path.join(tmpRoot, 'text.pdf');
      await renderHtmlToPdf({ html, outPath });
      const { text, meta } = await extractText({ name: 'text.pdf', ext: 'pdf', bytes: await fs.readFile(outPath) });
      ok(meta.pages >= 1, 'pages');
      includes(text, '张三', 'name');
      includes(text, '前端工程师', 'role');
    });

    await test('renders into a directory that does not exist yet', async () => {
      const outPath = path.join(tmpRoot, 'a', 'b', 'c.pdf');
      await renderHtmlToPdf({ html: '<html><body>hi</body></html>', outPath });
      ok((await fs.stat(outPath)).size > 500, 'file created');
    });

    if (listBrowsers().length > 1) {
      await test('falls back to the next browser when the first candidate fails', async () => {
        const previous = process.env.INTERVIEW_ROOM_BROWSER;
        process.env.INTERVIEW_ROOM_BROWSER = 'C:\\Windows\\System32\\cmd.exe';
        try {
          const outPath = path.join(tmpRoot, 'fallback.pdf');
          await renderHtmlToPdf({ html: '<html><body><p>fallback 张三</p></body></html>', outPath });
          eq((await fs.readFile(outPath)).subarray(0, 5).toString('latin1'), '%PDF-', 'pdf magic');
        } finally {
          if (previous === undefined) delete process.env.INTERVIEW_ROOM_BROWSER;
          else process.env.INTERVIEW_ROOM_BROWSER = previous;
        }
      });
    }
  }
} finally {
  await fs.rm(tmpRoot, { recursive: true, force: true });
}

async function firstExisting(candidates) {
  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

finish();
