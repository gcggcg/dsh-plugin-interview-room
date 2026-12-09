import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, skip, eq, ok, includes, throwsCode, finish } from './_assert.mjs';
import { writeResume, extractText } from '../../src/host/documents/index.js';

const doc = {
  name: '张三',
  title: '前端工程师',
  contact: ['138****0000', 'zhang@example.com'],
  sections: [{ heading: '工作经历', lines: ['负责核心链路优化', '负责性能治理'] }],
};

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-room-resume-'));

await test('rejects unsupported format with Chinese typed error', async () => {
  await throwsCode(
    () => writeResume({ format: 'png', dir: tmpRoot, baseName: '简历', doc }),
    'RESUME_FORMAT_UNSUPPORTED',
    'png format',
  );
});

await test('writes Markdown resume with sanitised file name', async () => {
  const { path: outPath, format } = await writeResume({ format: 'md', dir: path.join(tmpRoot, 'md'), baseName: '张三/简历:前端', doc });
  eq(format, 'md', 'format');
  ok(outPath.endsWith('.md'), 'extension');
  notOutside(tmpRoot, outPath);
  includes(path.basename(outPath), '张三', 'name kept');
  const content = await fs.readFile(outPath, 'utf8');
  includes(content, '# 张三', 'markdown heading');
  includes(content, '## 工作经历', 'section');
});

await test('writes plain-text resume', async () => {
  const { path: outPath, format } = await writeResume({ format: 'txt', dir: path.join(tmpRoot, 'txt'), baseName: '简历', doc });
  eq(format, 'txt', 'format');
  const content = await fs.readFile(outPath, 'utf8');
  includes(content, '张三', 'name');
  includes(content, '负责核心链路优化', 'body');
});

await test('writes DOCX resume that extracts back to the same lines', async () => {
  const { path: outPath, format } = await writeResume({ format: 'docx', dir: path.join(tmpRoot, 'docx'), baseName: '简历', doc });
  eq(format, 'docx', 'format');
  const buf = await fs.readFile(outPath);
  eq(buf.subarray(0, 2).toString('latin1'), 'PK', 'zip magic');
  const { text } = await extractText({ name: '简历.docx', ext: 'docx', bytes: buf });
  const lines = text.split('\n');
  eq(lines[0], '张三', 'name line');
  includes(text, '负责核心链路优化', 'body line');
  includes(text, '138****0000 ｜ zhang@example.com', 'contact line');
});

await test('.doc format is routed to docx', async () => {
  const { format, path: outPath } = await writeResume({ format: 'doc', dir: path.join(tmpRoot, 'doc'), baseName: '简历', doc });
  eq(format, 'docx', 'format');
  ok(outPath.endsWith('.docx'), 'docx extension');
});

const browser = await findBrowser();
if (!browser) {
  skip('writes PDF resume (needs Edge/Chrome)', 'no headless browser installed');
} else {
  await test('writes PDF resume and it is a readable PDF', async () => {
    const { path: outPath, format } = await writeResume({ format: 'pdf', dir: path.join(tmpRoot, 'pdf'), baseName: '张三 前端工程师', doc });
    eq(format, 'pdf', 'format');
    const buf = await fs.readFile(outPath);
    eq(buf.subarray(0, 5).toString('latin1'), '%PDF-', 'magic');
    ok(buf.length > 2000, `size ${buf.length}`);
    const { text, meta } = await extractText({ name: 'resume.pdf', ext: 'pdf', bytes: buf });
    eq(meta.ext, 'pdf', 'meta.ext');
    includes(text, '张三', 'name in rendered pdf');
  });
}

await fs.rm(tmpRoot, { recursive: true, force: true });

function notOutside(root, candidate) {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`path escaped temp dir: ${candidate}`);
}

async function findBrowser() {
  const candidates = [
    process.env.INTERVIEW_ROOM_BROWSER,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if ((await fs.stat(candidate)).isFile()) return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

finish();
