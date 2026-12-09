/**
 * 健壮性回归：简历解析绝不允许卡死宿主线程。
 *
 * 背景（2026-12-03 线上事故）：用户重新导入简历、选中新文件后 GUI 整个假死，
 * 只能杀进程。根因是 PDF 对象扫描用 `/(\d+)\s+(\d+)\s+obj/g` 全文件跑正则，
 * 遇到大段十六进制串时回溯成 O(n²)：80KB 要 2.5 秒，几百 KB 直接锁死事件循环。
 *
 * 这里守住三条底线：
 *   1. 病态 PDF 快速失败（毫秒级），不再随体量退化；
 *   2. 解析已移入 worker，超时会被强杀并抛出可读错误；
 *   3. DOCX 解压有上限，压缩炸弹被拒。
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

import { extractText, extractTextSafe, writeDocx } from '../../src/host/documents/index.js';

/** 构造一份带超长十六进制字典的 PDF。 */
function hexHeavyPdf(hexBytes) {
  const body = `1 0 obj\n<< /D <${'41'.repeat(hexBytes)}> >>\nendobj\n`;
  return Buffer.from(`%PDF-1.4\n${body}%%EOF\n`, 'latin1');
}

/** 构造一份声明了 200MB 解压体积的 DOCX（压缩炸弹形态）。 */
function compressionBombDocx() {
  const name = Buffer.from('word/document.xml', 'utf8');
  const payload = zlib.deflateRawSync(Buffer.from('A'.repeat(1024)));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(0, 12);
  local.writeUInt32LE(0, 14); // crc（不校验）
  local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(200 * 1024 * 1024, 22); // 声明解压后 200MB
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(0, 16);
  central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(200 * 1024 * 1024, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42); // 本地头偏移
  const cdOffset = local.length + payload.length + name.length;
  const cdSize = central.length + name.length;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([local, payload, name, central, name, eocd]);
}

test('超长十六进制串的 PDF 毫秒级返回，不再随体积退化', async () => {
  const started = Date.now();
  await assert.rejects(
    () => extractText({ name: 'hex.pdf', ext: 'pdf', bytes: hexHeavyPdf(300_000) }),
    (error) => Boolean(error && error.code),
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1500, `300KB 十六进制串应在 1.5 秒内结束，实际 ${elapsed}ms`);
});

test('extractTextSafe 在 worker 里解析 DOCX 并返回文本', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'interview-room-safe-'));
  try {
    const outPath = path.join(dir, 'resume.docx');
    await writeDocx({
      doc: {
        name: '张三',
        title: '高级后端工程师',
        contact: ['138-0000-0000', 'zhangsan@example.com'],
        sections: [{ heading: '工作经历', lines: ['负责订单系统重构，QPS 从 2k 提升到 8k'] }],
      },
      outPath,
    });
    const { readFile } = await import('node:fs/promises');
    const bytes = await readFile(outPath);
    const result = await extractTextSafe({ name: 'resume.docx', ext: 'docx', bytes });
    assert.match(result.text, /张三/);
    assert.match(result.text, /订单系统/);
    assert.equal(result.meta.ext, 'docx');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('extractTextSafe 超时会强杀 worker 并抛出可读错误', async () => {
  const started = Date.now();
  await assert.rejects(
    () => extractTextSafe({ name: 'hex.pdf', ext: 'pdf', bytes: hexHeavyPdf(300_000) }, { timeoutMs: 5 }),
    (error) => {
      assert.equal(error.code, 'EXTRACT_TIMEOUT');
      assert.match(error.message, /已中止/);
      return true;
    },
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 5000, `超时后应立即返回，实际 ${elapsed}ms`);
});

test('DOCX 压缩炸弹被拒绝而不是先解压撑爆内存', async () => {
  await assert.rejects(
    () => extractText({ name: 'bomb.docx', ext: 'docx', bytes: compressionBombDocx() }),
    (error) => {
      assert.equal(error.code, 'EXTRACT_TOO_LARGE');
      return true;
    },
  );
});
