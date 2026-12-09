/**
 * 探针：用一批“畸形但常见”的 PDF/DOCX 输入压 JSON 解析器，看是否有输入会把
 * extractText 卡死（同步死循环会让宿主事件循环停摆，页面随之假死）。
 *
 * 每个用例在独立子进程里跑，2 秒没退出就判定为“疑似死循环”。
 *
 * 用法：node test/documents/hang-probe.mjs
 */

import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

const pdf = (body) => Buffer.from(`%PDF-1.4\n${body}\n%%EOF\n`, 'latin1');

const CASES = {
  '未闭合的字典': pdf('<< /Type /Catalog'),
  '未闭合的字面串': pdf('1 0 obj\n<< /Length 10 >>\nstream\nBT (hello Tj\nendstream\nendobj'),
  '未闭合的对象流': pdf('1 0 obj\n<< /Type /ObjStm /Length 9999 >>\nstream\n2 0 3 0'),
  '嵌套极深的数组': pdf(`1 0 obj\n<< /K ${'['.repeat(20000)} >>\nendobj`),
  '极深的字典嵌套': pdf(`1 0 obj\n${'<<'.repeat(20000)}\nendobj`),
  '超长十六进制串': pdf(`1 0 obj\n<< /D ${'<'.concat('41'.repeat(400000))}> >>\nendobj`),
  '注释到文件尾': pdf('1 0 obj\n% 没有换行的注释'),
  'bfrange 区间极大': pdf(
    '1 0 obj\n<< /ToUnicode 2 0 R >>\nendobj\n2 0 obj\n<< /Length 200 >>\nstream\n'
    + 'begincmap\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n'
    + '1 beginbfrange <0000> <FFFF> <0041> endbfrange\nendcmap\nendstream\nendobj',
  ),
  '对象头重复但不带 endobj': pdf('1 0 obj 1 0 obj 1 0 obj 1 0 obj'),
  'stream 后无 endstream': pdf('1 0 obj\n<< /Length 100000 >>\nstream\n' + 'A'.repeat(2000)),
  'xref 与 trailer 混排': pdf('1 0 obj\n<< /Type /Page >>\nendobj\ntrailer\n<< /Root 1 0 R >>\nstartxref\n0'),
  '压缩流声明但数据是垃圾': pdf('1 0 obj\n<< /Filter /FlateDecode /Length 8 >>\nstream\nABCDEFGH\nendstream\nendobj'),
  '声明 65535 个对象': pdf(Array.from({ length: 400 }, (_, i) => `${i + 1} 0 obj << /K ${i} >> endobj`).join('\n')),
  '页面树指向自身': pdf('1 0 obj\n<< /Type /Pages /Kids [1 0 R] /Count 1 >>\nendobj'),
  '字体宽度数组缺闭合': pdf('1 0 obj\n<< /W [1 [2 3 4 5 >>'),
};

const RUNNER = `
import { pathToFileURL } from 'node:url';
const mod = await import(pathToFileURL(${JSON.stringify(path.join(root, 'src', 'host', 'documents', 'index.js'))}).href);
const { extractText } = mod;
const bytes = Buffer.from(process.env.CASE_BASE64, 'base64');
const started = Date.now();
try {
  const result = await extractText({ name: 'probe.pdf', ext: 'pdf', bytes });
  console.log(JSON.stringify({ ok: true, chars: (result.text || '').length, ms: Date.now() - started }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, code: error && error.code, ms: Date.now() - started }));
}
`;

const workdir = await mkdtemp(path.join(tmpdir(), 'interview-room-hang-'));
const runnerPath = path.join(workdir, 'runner.mjs');
await writeFile(runnerPath, RUNNER, 'utf8');

/** 跑一个用例；返回 {case, status, ms, note}。 */
function runCase(name, bytes, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [runnerPath], {
      cwd: root,
      env: { ...process.env, CASE_BASE64: bytes.toString('base64') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ case: name, status: 'HANG', ms: Date.now() - started });
    }, timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      let parsed = null;
      try { parsed = JSON.parse(out.trim().split('\n').pop() || 'null'); } catch { parsed = null; }
      resolve({
        case: name,
        status: parsed ? (parsed.ok ? 'ok' : parsed.code || 'error') : `exit ${code}${err ? `: ${err.slice(0, 120)}` : ''}`,
        ms: Date.now() - started,
        chars: parsed && parsed.chars,
      });
    });
  });
}

const results = [];
for (const [name, bytes] of Object.entries(CASES)) {
  const result = await runCase(name, bytes);
  results.push(result);
  console.log(`${result.status === 'HANG' ? '✖ HANG ' : '· '}${name} → ${result.status} (${result.ms}ms)`);
}

await rm(workdir, { recursive: true, force: true });

const hangs = results.filter((row) => row.status === 'HANG');
console.log(`\n共 ${results.length} 个畸形用例，疑似死循环 ${hangs.length} 个。`);
for (const row of hangs) console.log(`  - ${row.case}`);
process.exitCode = hangs.length === 0 ? 0 : 2;
