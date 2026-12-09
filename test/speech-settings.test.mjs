import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  publicSpeechSettings,
  readSpeechSettings,
  remoteAsrConfig,
  speechSettingsPath,
  testSpeechSettings,
  writeSpeechSettings,
} from '../src/host/speech.js';

const originalProfile = process.env.DSH_PROFILE_DIR;

async function withProfile(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'interview-room-speech-'));
  process.env.DSH_PROFILE_DIR = dir;
  try {
    await run(dir);
  } finally {
    if (originalProfile === undefined) delete process.env.DSH_PROFILE_DIR;
    else process.env.DSH_PROFILE_DIR = originalProfile;
    await rm(dir, { recursive: true, force: true });
  }
}

test('默认关闭：没有配置文件时不启用，也不返回远程配置', async () => {
  await withProfile(async () => {
    const settings = readSpeechSettings();
    assert.equal(settings.enabled, false);
    assert.equal(publicSpeechSettings().ready, false);
    assert.equal(remoteAsrConfig(), undefined);
  });
});

test('启用时必须填写服务地址与模型', async () => {
  await withProfile(async () => {
    assert.throws(() => writeSpeechSettings({ enabled: true, baseUrl: '', model: '' }), /http/);
    assert.throws(() => writeSpeechSettings({ enabled: true, baseUrl: 'https://a/v1', model: '' }), /模型名/);
  });
});

test('保存后落盘、读取一致，且不回传完整 key', async () => {
  await withProfile(async () => {
    const saved = writeSpeechSettings({
      enabled: true,
      baseUrl: 'https://asr.example.com/v1/',
      apiKey: 'sk-test-1234567890',
      model: 'Qwen/Qwen3-ASR-1.7B',
    });
    assert.equal(saved.enabled, true);
    assert.equal(saved.baseUrl, 'https://asr.example.com/v1');
    assert.equal(saved.hasKey, true);
    assert.equal(saved.keyHint.endsWith('7890'), true);
    assert.equal(JSON.stringify(saved).includes('sk-test-1234567890'), false);
    assert.equal(existsSync(speechSettingsPath()), true);

    const read = readSpeechSettings();
    assert.equal(read.apiKey, 'sk-test-1234567890');
    assert.deepEqual(remoteAsrConfig(), {
      baseUrl: 'https://asr.example.com/v1',
      apiKey: 'sk-test-1234567890',
      model: 'Qwen/Qwen3-ASR-1.7B',
    });
  });
});

test('apiKey 传空字符串表示保持原值', async () => {
  await withProfile(async () => {
    writeSpeechSettings({ enabled: true, baseUrl: 'https://a/v1', apiKey: 'keep-me', model: 'm' });
    const saved = writeSpeechSettings({ apiKey: '' });
    assert.equal(saved.hasKey, true);
    assert.equal(readSpeechSettings().apiKey, 'keep-me');
  });
});

test('关闭后 remoteAsrConfig 不再生效', async () => {
  await withProfile(async () => {
    writeSpeechSettings({ enabled: true, baseUrl: 'https://a/v1', apiKey: 'k', model: 'm' });
    assert.notEqual(remoteAsrConfig(), undefined);
    writeSpeechSettings({ enabled: false });
    assert.equal(remoteAsrConfig(), undefined);
    assert.equal(publicSpeechSettings().ready, false);
  });
});

test('测试连接：成功、模型不存在、鉴权失败三种结果', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/v1/models' && req.headers.authorization === 'Bearer good') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }] }));
      return;
    }
    if (req.url === '/v1/models' && req.headers.authorization !== 'Bearer good') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end('{"error":"unauthorized"}');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/v1`;
  try {
    await withProfile(async () => {
      const ok = await testSpeechSettings({ baseUrl, apiKey: 'good', model: 'm1' });
      assert.equal(ok.ok, true);
      assert.equal(ok.modelAvailable, true);

      const missing = await testSpeechSettings({ baseUrl, apiKey: 'good', model: 'nope' });
      assert.equal(missing.ok, true);
      assert.equal(missing.modelAvailable, false);

      const denied = await testSpeechSettings({ baseUrl, apiKey: 'bad', model: 'm1' });
      assert.equal(denied.ok, false);
      assert.match(denied.message, /API Key/);
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
