/**
 * 模型清单 / 切换接口测试（不联网）。
 * 运行：`node --test test/models.test.mjs`
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createService } from '../src/host/service.js';
import { createLlm } from '../src/host/llm.js';

const SESSION = 'models-session-1';

function makeCtx() {
  const saved = [];
  const ctx = {
    get(name) {
      if (name === 'llm') {
        return {
          stream() {},
          listProviders: () => [
            { id: 'dsh-opencode-go', name: 'OpenCode Go' },
            { id: 'local', name: '本地模型' },
          ],
          listModels: async (provider) =>
            provider === 'dsh-opencode-go'
              ? [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' }, { id: 'kimi-k3', name: 'Kimi K3' }]
              : [],
        };
      }
      if (name === 'agentDefaultModel') {
        return {
          currentSelection: () => ({ provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' }),
          saveSelection: async (next) => {
            saved.push(next);
          },
        };
      }
      return undefined;
    },
  };
  return { ctx, saved };
}

test('modelInfo 返回当前模型与可选清单', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-models-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const { ctx } = makeCtx();
  const llm = {
    callJson: async () => ({}),
    selection: () => ({ provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' }),
    setModel: async (next) => next,
  };
  const service = createService(ctx, { getLlm: () => llm });

  const info = await service.modelInfo({ sessionId: SESSION, cwd });
  assert.equal(info.current.provider, 'dsh-opencode-go');
  assert.equal(info.current.model, 'deepseek-v4.1-flash');
  assert.equal(info.providers.length, 2);
  assert.deepEqual(info.providers[0].models.map((m) => m.id), ['deepseek-v4.1-flash', 'kimi-k3']);
});

test('saveModel 校验参数并写回宿主默认模型', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-models-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const { ctx, saved } = makeCtx();
  const llm = {
    callJson: async () => ({}),
    selection: () => ({ provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' }),
    setModel: async (next) => {
      saved.push(next);
      return next;
    },
  };
  const service = createService(ctx, { getLlm: () => llm });

  await assert.rejects(() => service.saveModel({ sessionId: SESSION, cwd, provider: '', model: 'x' }), (error) => {
    assert.equal(error.code, 'MODEL/INVALID');
    return true;
  });

  const result = await service.saveModel({ sessionId: SESSION, cwd, provider: 'dsh-opencode-go', model: 'kimi-k3' });
  assert.deepEqual(result.current, { provider: 'dsh-opencode-go', model: 'kimi-k3' });
  assert.deepEqual(saved, [{ provider: 'dsh-opencode-go', model: 'kimi-k3' }]);
});
