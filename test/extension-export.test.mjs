/**
 * 浏览器扩展导出（/extension/export）的测试。
 *
 * 关键契约：
 * - 插件从 npm 装到别的电脑时，扩展目录埋在 node_modules 里，用户找不到；
 *   exportExtension 必须复制一份到会话目录并返回绝对路径；
 * - 同时返回 zip 的 base64 与文件名，界面据此提供"下载 zip"；
 * - zip 必须是合法压缩包，且包含 manifest.json 等全部扩展文件。
 *
 * 运行：`node --test test/extension-export.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

import { createService } from '../src/host/service.js';
import { roomLayout } from '../src/host/paths.js';
import { isZip, readZipEntries, getZipEntry } from '../src/host/documents/zip.js';
import { readFile, rm } from 'node:fs/promises';

const SESSION = 'extension-session';

function fakeCtx(cwd) {
  return {
    get(name) {
      if (name === 'agentPresets') return { presetForSession: () => 'interview-room' };
      if (name === 'agents') return { get: (id) => (id === SESSION ? { session: { id: SESSION } } : undefined) };
      if (name === 'workingDirectory') return { get: () => cwd, ensure: () => cwd, defaultDirectory: cwd };
      return undefined;
    },
  };
}

function makeService(options = {}) {
  const llm = { callJson: async () => ({}) };
  return createService(fakeCtx(process.cwd()), {
    getLlm: () => llm,
    version: '0.13.0',
    ...options,
  });
}

test('exportExtension 把扩展复制到会话目录并回传 zip', async () => {
  const cwd = process.cwd();
  const service = makeService();
  const result = await service.exportExtension({ sessionId: SESSION, cwd: cwd });

  const layout = roomLayout(cwd, SESSION);
  const expectedDir = path.join(layout.sessionDir, 'browser-extension');
  assert.equal(path.resolve(result.path), path.resolve(expectedDir));
  assert.ok(Array.isArray(result.files) && result.files.includes('manifest.json'));
  assert.ok(result.files.includes('popup.js'));

  // 文件真的落盘了，而且 manifest 是能解析的 JSON
  const manifest = JSON.parse(await readFile(path.join(result.path, 'manifest.json'), 'utf8'));
  assert.equal(typeof manifest.manifest_version, 'number');

  // zip 合法且条目齐全
  const buffer = Buffer.from(result.zipBase64, 'base64');
  assert.ok(isZip(buffer), '返回的应是合法 zip');
  const entries = readZipEntries(buffer);
  for (const name of result.files) {
    assert.ok(getZipEntry(entries, name), `zip 缺少 ${name}`);
  }
  assert.match(result.zipName, /\.zip$/);

  await rm(layout.sessionDir, { recursive: true, force: true });
});

test('exportExtension 重复调用是幂等的（覆盖同名文件）', async () => {
  const cwd = process.cwd();
  const service = makeService();
  const first = await service.exportExtension({ sessionId: SESSION, cwd: cwd });
  const second = await service.exportExtension({ sessionId: SESSION, cwd: cwd });

  assert.equal(first.path, second.path);
  assert.deepEqual(first.files, second.files);

  const layout = roomLayout(cwd, SESSION);
  await rm(layout.sessionDir, { recursive: true, force: true });
});
