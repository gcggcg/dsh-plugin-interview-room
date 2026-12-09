/**
 * 运行 test/engine 下全部 *.test.mjs（每个文件独立进程），
 * 任一文件失败则以非 0 退出码结束。
 *
 * 用法：node test/engine/run-all.mjs
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here)
  .filter((file) => file.endsWith('.test.mjs'))
  .sort();

if (!files.length) {
  console.error('未找到任何测试文件（*.test.mjs）');
  process.exit(1);
}

const failed = [];
for (const file of files) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [join(here, file)], { stdio: 'inherit' });
  const cost = Date.now() - started;
  if (result.status !== 0) {
    failed.push(file);
    console.error(`\n✗ ${file} 失败（退出码 ${result.status}，${cost}ms）\n`);
  }
}

console.log('\n' + '='.repeat(60));
if (failed.length) {
  console.error(`✗ ${failed.length}/${files.length} 个测试文件失败：${failed.join('、')}`);
  process.exit(1);
}
console.log(`✓ 全部 ${files.length} 个测试文件通过`);
