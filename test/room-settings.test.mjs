/**
 * 插件配置（参考答案上限 / 画像字数）的读写测试。
 *
 * 关键契约：
 * - 默认值 600 / 2000，界面能通过 getState().settings 读到；
 * - 有 configEditor 时能写回，写回后立刻反映在 getState；
 * - 没有 configEditor 时明确报 SETTINGS/UNAVAILABLE（503），而不是静默成功；
 * - 越界值按 200–2000 / 600–4000 收敛，写回失败报 SETTINGS/REJECTED。
 *
 * 运行：`node --test test/room-settings.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { createService } from '../src/host/service.js';
import { createSettingsStore } from '../src/host/plugin.js';

const SESSION = 'settings-session';

/** 最小可用宿主上下文：只提供 service 需要的几个服务。 */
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
    ...options,
  });
}

test('默认配置：600 / 2000，且没有写回器时 configurable=false', async () => {
  const service = makeService();
  const snapshot = await service.getState({ sessionId: SESSION });
  assert.equal(snapshot.settings.referenceMaxChars, 600);
  assert.equal(snapshot.settings.profileChars, 2000);
  assert.equal(snapshot.settings.configurable, false);
});

test('没有写回器时保存报 SETTINGS/UNAVAILABLE（503）', async () => {
  const service = makeService();
  await assert.rejects(
    () => service.saveRoomSettings({ referenceMaxChars: 800 }),
    (error) => error.code === 'SETTINGS/UNAVAILABLE' && error.status === 503,
  );
});

test('有写回器：写入后立即生效，未传的字段保持不变', async () => {
  const calls = [];
  const settingsStore = { save: async (patch) => { calls.push(patch); return patch; } };
  const service = makeService({ settingsStore });

  const saved = await service.saveRoomSettings({ referenceMaxChars: 900 });
  assert.equal(saved.settings.referenceMaxChars, 900);
  assert.equal(saved.settings.profileChars, 2000);
  assert.equal(saved.settings.configurable, true);
  assert.equal(saved.restarting, true);
  assert.deepEqual(calls[0], { referenceMaxChars: 900, profileChars: 2000 });

  const snapshot = await service.getState({ sessionId: SESSION });
  assert.equal(snapshot.settings.referenceMaxChars, 900);
});

test('越界值收敛到 200–2000 / 600–4000', async () => {
  const settingsStore = { save: async (patch) => patch };
  const service = makeService({ settingsStore });

  const high = await service.saveRoomSettings({ referenceMaxChars: 99999, profileChars: 99999 });
  assert.equal(high.settings.referenceMaxChars, 2000);
  assert.equal(high.settings.profileChars, 4000);

  const low = await service.saveRoomSettings({ referenceMaxChars: 1, profileChars: 1 });
  assert.equal(low.settings.referenceMaxChars, 200);
  assert.equal(low.settings.profileChars, 600);
});

test('写回失败报 SETTINGS/REJECTED（400）且生效值不变', async () => {
  const settingsStore = { save: async () => { throw new Error('profile 只读'); } };
  const service = makeService({ settingsStore });

  await assert.rejects(
    () => service.saveRoomSettings({ referenceMaxChars: 800 }),
    (error) => error.code === 'SETTINGS/REJECTED' && error.status === 400,
  );
  const snapshot = await service.getState({ sessionId: SESSION });
  assert.equal(snapshot.settings.referenceMaxChars, 600);
});

test('createSettingsStore：缺少 configEditor 或 fiber.entry 时返回 undefined（界面降级为只读）', () => {
  assert.equal(createSettingsStore({ get: () => undefined, fiber: { entry: { id: 'x' } } }), undefined);
  assert.equal(createSettingsStore({ get: () => ({ edit() {} }), fiber: {} }), undefined);
  assert.equal(createSettingsStore({ get: () => ({ edit() {} }), fiber: { entry: { id: 'x' } } }) !== undefined, true);
});

test('createSettingsStore：保存时把继承值、当前覆盖值与补丁合并成完整配置', async () => {
  const calls = [];
  const entry = { id: 'interview-room' };
  const store = createSettingsStore({
    fiber: { entry },
    get: (name) => (name === 'configEditor' ? {
      async edit(gotEntry, change) {
        calls.push(gotEntry);
        const config = change({ referenceMaxChars: 900 }, { referenceMaxChars: 600, profileChars: 2000 });
        calls.push(config);
      },
    } : undefined),
  });

  const saved = await store.save({ referenceMaxChars: 1200, profileChars: 2600 });
  assert.equal(calls[0], entry);
  assert.deepEqual(calls[1], { referenceMaxChars: 1200, profileChars: 2600 });
  assert.deepEqual(saved, { referenceMaxChars: 1200, profileChars: 2600 });
});
