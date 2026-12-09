/**
 * 插件配置（DSH 设置面板）测试。
 *
 * 验证两件事：
 * 1. 插件导出了 `Config`，DSH 才能在「设置 → 插件」里生成表单；
 * 2. 表单给出的值确实流入业务：区间夹取、默认值、非法值兜底。
 *
 * 运行：`node --test test/config.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { Config } from '../src/host/config.js';
import { normalizeSettings, DEFAULT_SETTINGS } from '../src/host/service.js';

test('Config 暴露参考答案上限与画像字数，并带默认值', () => {
  assert.equal(typeof Config, 'function', 'Config 必须是 schemastery schema');
  const resolved = Config({});
  assert.equal(resolved.referenceMaxChars, 600);
  assert.equal(resolved.profileChars, 2000);
  assert.deepEqual(Object.keys(Config.dict).sort(), ['profileChars', 'referenceMaxChars']);
});

test('Config 字段带中文说明，方便小白在设置里看懂', () => {
  for (const key of ['referenceMaxChars', 'profileChars']) {
    const meta = Config.dict[key].meta;
    assert.equal(typeof meta.description, 'string');
    assert(meta.description.length > 10, `${key} 应有可读说明`);
    assert.equal(meta.default, DEFAULT_SETTINGS[key]);
  }
});

test('设置面板填的值会夹到合法区间', () => {
  assert.deepEqual(normalizeSettings({ referenceMaxChars: 900, profileChars: 2600 }), {
    referenceMaxChars: 900,
    profileChars: 2600,
  });
  assert.equal(normalizeSettings({ referenceMaxChars: 100 }).referenceMaxChars, 200, '低于下限按 200 算');
  assert.equal(normalizeSettings({ referenceMaxChars: 9999 }).referenceMaxChars, 2000, '高于上限按 2000 算');
  assert.equal(normalizeSettings({ profileChars: 100 }).profileChars, 600, '画像下限 600');
  assert.equal(normalizeSettings({ profileChars: 99999 }).profileChars, 4000, '画像上限 4000');
  assert.equal(normalizeSettings().referenceMaxChars, 600, '不填用默认 600');
  assert.equal(normalizeSettings({ referenceMaxChars: 'abc' }).referenceMaxChars, 600, '非法值回默认');
});
