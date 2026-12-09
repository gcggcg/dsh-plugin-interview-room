import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 递归收集需要检查的文本文件。 */
function collect(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, out);
    else if (/\.(js|mjs|json|md|yml|svg|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('所有源码都是干净的 UTF-8（无替换字符、无 BOM、无乱码字节）', () => {
  const files = collect(path.join(ROOT, 'src'))
    .concat(collect(path.join(ROOT, 'test')))
    .concat(collect(path.join(ROOT, 'locale')))
    .concat([path.join(ROOT, 'index.js'), path.join(ROOT, 'client.js'), path.join(ROOT, 'cordis.patch.yml'), path.join(ROOT, 'README.md')]);

  const problems = [];
  for (const file of files) {
    const bytes = readFileSync(file);
    const text = bytes.toString('utf8');
    if (text.includes('\uFFFD')) problems.push(`${path.relative(ROOT, file)}: 含 U+FFFD 替换字符（编码损坏）`);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      problems.push(`${path.relative(ROOT, file)}: 含 UTF-8 BOM`);
    }
    if (bytes.length > 0 && bytes[0] === 0x3f && bytes[1] === 0x2f && bytes[2] === 0x2a) {
      problems.push(`${path.relative(ROOT, file)}: 文件头有残留的 '?' 字节`);
    }
  }
  assert.deepEqual(problems, []);
});
