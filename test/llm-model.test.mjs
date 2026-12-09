
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createLlm } from '../src/host/llm.js';

/** 最小可用上下文：模型默认选择 + 可保存选择的宿主服务。 */
function makeCtx() {
  return {
    get(name) {
      if (name === 'agentDefaultModel') {
        return {
          currentSelection: () => ({ provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' }),
          saveSelection: async () => {},
        };
      }
      if (name === 'llm') return { stream() {} };
      return undefined;
    },
  };
}

test('createLlm 暴露 setModel 并让房间内的选择真正生效', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'interview-room-llm-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const prefsPath = path.join(dir, 'model.json');
  const ctx = makeCtx();
  const llm = createLlm(ctx, { prefsPath });
  // 回归锁：之前 createLlm 的返回对象漏了这个方法，saveModel 永远报「不支持切换模型」。
  assert.equal(typeof llm.setModel, 'function');
  assert.equal(llm.selection().model, 'deepseek-v4.1-flash');
  const applied = await llm.setModel({ provider: 'dsh-opencode-go', model: 'kimi-k3' });
  assert.deepEqual(applied, { provider: 'dsh-opencode-go', model: 'kimi-k3' });
  assert.equal(llm.selection().model, 'kimi-k3');
  // 落盘后新实例也能读到，重启进程不会丢选择。
  const again = createLlm(ctx, { prefsPath });
  assert.equal(again.selection().model, 'kimi-k3');
});
