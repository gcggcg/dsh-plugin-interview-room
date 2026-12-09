import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { EXTENSION_ID, EXTENSION_ORIGIN } from '../src/host/browser-bridge.js';
import {
  isBossJobDetailUrl,
  isJobDetailUrl,
  isLiepinJobDetailUrl,
  normalizeJobSections,
  platformLabel,
} from '../browser-extension/extract.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function extensionIdFromPublicKey(key) {
  const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  return hash.replace(/[0-9a-f]/g, (digit) => String.fromCharCode(parseInt(digit, 16) + 97));
}

test('MV3 扩展仅申请当前页、脚本、会话存储和本机 DSH host permissions', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'browser-extension/manifest.json'), 'utf8'));
  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(packageJson.files.includes('browser-extension/**/*'), true);
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*', 'http://localhost/*', 'https://127.0.0.1/*', 'https://localhost/*']);
  assert.equal(manifest.permissions.includes('cookies'), false);
  assert.equal(manifest.permissions.includes('tabs'), false);
  assert.equal(manifest.host_permissions.includes('<all_urls>'), false);
  assert.equal(extensionIdFromPublicKey(manifest.key), EXTENSION_ID);
  assert.equal(EXTENSION_ORIGIN, `chrome-extension://${EXTENSION_ID}`);
});

test('扩展只处理单个 HTTPS BOSS详情页，拒绝搜索结果列表', () => {
  assert.equal(isBossJobDetailUrl('https://www.zhipin.com/job_detail/abcd1234.html'), true);
  assert.equal(isBossJobDetailUrl('https://www.zhipin.com/web/geek/job?jobId=abcd1234'), true);
  assert.equal(isBossJobDetailUrl('https://www.zhipin.com/web/geek/jobs?query=go&city=101020100'), false);
  assert.equal(isBossJobDetailUrl('https://www.zhipin.com.evil.example/job_detail/abcd1234.html'), false);
});

test('同一扩展也支持猎聘单个职位详情页，拒绝搜索页与城市列表页', () => {
  assert.equal(isLiepinJobDetailUrl('https://www.liepin.com/job/194707094.shtml'), true);
  assert.equal(isLiepinJobDetailUrl('https://www.liepin.com/a/18888888.shtml?d_sfrom=search_job_pc'), true);
  assert.equal(isLiepinJobDetailUrl('https://www.liepin.com/zhaopin/?key=java'), false);
  assert.equal(isLiepinJobDetailUrl('https://www.liepin.com/city-sh/zhaopin/'), false);
  assert.equal(isLiepinJobDetailUrl('https://www.liepin.com/job/194707094.html'), false);
  assert.equal(isLiepinJobDetailUrl('https://liepin.com.evil.example/job/194707094.shtml'), false);
  assert.equal(isLiepinJobDetailUrl('http://www.liepin.com/job/194707094.shtml'), false);
  // 平台与 URL 必须匹配：BOSS 的校验函数不接受猎聘地址，反之亦然。
  assert.equal(isJobDetailUrl('https://www.liepin.com/job/194707094.shtml', 'boss'), false);
  assert.equal(isJobDetailUrl('https://www.zhipin.com/job_detail/abcd1234.html', 'liepin'), false);
  assert.equal(isJobDetailUrl('https://www.zhipin.com/job_detail/abcd1234.html', 'unknown'), false);
  assert.equal(platformLabel('liepin'), '猎聘');
  assert.equal(platformLabel('boss'), 'BOSS直聘');
});

test('JD 提取归一化只保留允许的可见职位描述/要求区块并限制字符数', () => {
  const section = '岗位职责\n负责企业平台后端功能开发、接口设计与线上问题排查；要求熟悉 Java、Spring、MySQL，具备沟通协作能力和实际项目经验。';
  const result = normalizeJobSections([
    { heading: '岗位职责', text: section },
    { heading: '岗位职责', text: section },
    { heading: '公司介绍', text: '不应采集的无关内容。'.repeat(20) },
  ]);
  assert.equal(result.truncated, false);
  assert.equal(result.text.split('岗位职责').length - 1, 1);
  assert.equal(result.text.includes('公司介绍'), false);
  assert.ok(result.text.length >= 60);

  const huge = '任职要求\n' + 'Java、Spring、MySQL经验。'.repeat(5000);
  const clipped = normalizeJobSections([{ heading: '任职要求', text: huge }]);
  assert.equal(clipped.truncated, true);
  assert.ok(clipped.text.length <= 40_000);
  assert.throws(() => normalizeJobSections([{ heading: '公司介绍', text: '内容足够长但不是 JD。'.repeat(10) }]), /职位描述/);
});

test('扩展代码不读取 Cookie 或浏览器页面存储，并且发送时明确 omit credentials', async () => {
  const popup = await readFile(path.join(root, 'browser-extension/popup.js'), 'utf8');
  assert.doesNotMatch(popup, /document\.cookie|\blocalStorage\b|\bsessionStorage\b/);
  assert.match(popup, /credentials:\s*'omit'/);
  assert.match(popup, /chrome\.storage\.session/);
  assert.match(popup, /scripting\.executeScript/);
  assert.match(popup, /getClientRects\(\)/);
  assert.match(popup, /document\.querySelectorAll/);
  assert.doesNotMatch(popup, /document\.body\.innerText|document\.documentElement\.outerHTML/);
});
