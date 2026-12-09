/**
 * 远程 ASR（OpenAI 兼容 /audio/transcriptions）测试：不联网，桩掉 fetch。
 * 运行：`node --test test/speech.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { remoteAsrConfig, speechInfo, transcribe } from '../src/host/speech.js';

const ENV = {
  INTERVIEW_ROOM_ASR_URL: 'https://example.test/v1',
  INTERVIEW_ROOM_ASR_KEY: 'k-test',
  INTERVIEW_ROOM_ASR_MODEL: 'Qwen/Qwen3-ASR-1.7B',
};

function withEnv(fn) {
  const saved = {};
  for (const key of Object.keys(ENV)) {
    saved[key] = process.env[key];
    process.env[key] = ENV[key];
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(ENV)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('remoteAsrConfig 读取环境变量', () => {
  withEnv(() => {
    const config = remoteAsrConfig();
    assert.equal(config.baseUrl, 'https://example.test/v1');
    assert.equal(config.model, 'Qwen/Qwen3-ASR-1.7B');
  });
});

test('没有 DSH 语音服务时，远程 ASR 让能力变为可用', () => {
  withEnv(() => {
    const info = speechInfo({ get: () => undefined });
    assert.equal(info.available, true);
    assert.equal(info.remote, true);
    assert.match(info.providers[0].name, /Qwen3-ASR/);
  });
});

test('transcribe 走远程接口并返回文本', async () => {
  await withEnv(async () => {
    const original = globalThis.fetch;
    let seen;
    globalThis.fetch = async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({ text: '你好，我叫张伟。' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    try {
      const result = await transcribe({ get: () => undefined }, { audio: new Uint8Array([1, 2, 3]), language: 'zh' });
      assert.equal(result.text, '你好，我叫张伟。');
      assert.equal(result.providerId, 'remote-asr');
      assert.equal(seen.url, 'https://example.test/v1/audio/transcriptions');
      assert.match(String(seen.init.headers.authorization), /^Bearer k-test$/);
    } finally {
      globalThis.fetch = original;
    }
  });
});

test('transcribe 把 401 映射为鉴权失败', async () => {
  await withEnv(async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => new Response('unauthorized', { status: 401 });
    try {
      await assert.rejects(
        () => transcribe({ get: () => undefined }, { audio: new Uint8Array([1]) }),
        (error) => {
          assert.equal(error.code, 'SPEECH/UNAUTHORIZED');
          return true;
        },
      );
    } finally {
      globalThis.fetch = original;
    }
  });
});
