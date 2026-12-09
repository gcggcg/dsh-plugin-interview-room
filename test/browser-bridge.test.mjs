import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';

import {
  BRIDGE_PATH,
  EXTENSION_ORIGIN,
  MAX_BRIDGE_BODY_BYTES,
  PAIRING_TTL_MS,
  createBrowserBridge,
  isAllowedBossJobUrl,
  isAllowedJobUrl,
  isAllowedLiepinJobUrl,
  normalizePlatform,
} from '../src/host/browser-bridge.js';

const SERVER_ORIGIN = 'http://127.0.0.1:56492';
const SERVER_HOST = '127.0.0.1:56492';
const SESSION = 'bridge-session';
const CWD = 'C:\\work\\session';
const JOB_URL = 'https://www.zhipin.com/job_detail/abcd1234.html';
const LIEPIN_URL = 'https://www.liepin.com/job/194707094.shtml';
const JD = '岗位职责：负责企业平台后端功能开发、接口设计与线上问题排查；要求熟悉 Java、Spring、MySQL，具备沟通协作能力和实际项目经验。';

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    chunks: [],
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers = {}) {
      this.statusCode = status;
      this.headersSent = true;
      for (const [key, value] of Object.entries(headers)) this.headers[key.toLowerCase()] = value;
    },
    end(body) {
      if (body !== undefined) this.chunks.push(Buffer.from(body));
      this.writableEnded = true;
    },
    destroy() { this.writableEnded = true; },
    body() { return Buffer.concat(this.chunks).toString('utf8'); },
    json() { return this.body() ? JSON.parse(this.body()) : null; },
  };
}

function fakeRequest({
  method = 'POST',
  url = BRIDGE_PATH,
  origin = EXTENSION_ORIGIN,
  host = SERVER_HOST,
  remoteAddress = '127.0.0.1',
  body,
  token,
  cookie,
  contentType = 'application/json',
  contentLength,
  privateNetwork = false,
} = {}) {
  const headers = { origin, host, 'content-type': contentType };
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie !== undefined) headers.cookie = cookie;
  if (contentLength !== undefined) headers['content-length'] = String(contentLength);
  if (privateNetwork) headers['access-control-request-private-network'] = 'true';
  const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.socket = { remoteAddress };
  req.timeoutCalls = [];
  req.setTimeout = (milliseconds) => { req.timeoutCalls.push(milliseconds); };
  return req;
}

function createHarness({ now = () => Date.now(), serviceOverrides = {}, serverOrigin = SERVER_ORIGIN } = {}) {
  const captures = [];
  const service = {
    async presence(input) { return { enabled: true, sessionId: input.sessionId, cwd: CWD, presetId: 'interview-room' }; },
    async setJob(input) {
      captures.push(input);
      return { job: { title: '后端工程师', company: '示例公司' } };
    },
    ...serviceOverrides,
  };
  const bridge = createBrowserBridge({ getService: () => service, getServerOrigin: () => serverOrigin, now });
  return { bridge, service, captures };
}

async function call(bridge, request) {
  const res = fakeResponse();
  res.request = fakeRequest(request);
  await bridge.handleExtensionRequest(res.request, res);
  return res;
}

async function pair(bridge, sessionId = SESSION, platform = 'boss') {
  const info = await bridge.createPairing({ sessionId, cwd: CWD, platform });
  const response = await call(bridge, { body: { action: 'pair', code: info.code } });
  return { info, response, token: response.json()?.token };
}

test('只接受 HTTPS、精确域名的 BOSS 职位详情 URL', () => {
  assert.equal(isAllowedBossJobUrl(JOB_URL), true);
  assert.equal(isAllowedBossJobUrl('https://www.zhipin.com/web/geek/job?jobId=abcd1234'), true);
  assert.equal(isAllowedBossJobUrl('https://www.zhipin.com/web/geek/jobs?query=go&city=101020100'), false);
  assert.equal(isAllowedBossJobUrl('https://www.zhipin.com.attacker.test/job_detail/abcd1234.html'), false);
  assert.equal(isAllowedBossJobUrl('http://www.zhipin.com/job_detail/abcd1234.html'), false);
  assert.equal(isAllowedBossJobUrl('https://user@www.zhipin.com/job_detail/abcd1234.html'), false);
  assert.equal(isAllowedBossJobUrl('https://www.zhipin.com:444/job_detail/abcd1234.html'), false);
});

test('猎聘只接受单个职位详情页 URL，拒绝搜索页与城市列表页', () => {
  assert.equal(isAllowedLiepinJobUrl(LIEPIN_URL), true);
  assert.equal(isAllowedLiepinJobUrl('https://www.liepin.com/a/18888888.shtml?d_sfrom=search_job_pc'), true);
  assert.equal(isAllowedLiepinJobUrl('https://www.liepin.com/zhaopin/?key=java'), false);
  assert.equal(isAllowedLiepinJobUrl('https://www.liepin.com/city-sh/zhaopin/'), false);
  assert.equal(isAllowedLiepinJobUrl('https://www.liepin.com/job/194707094.html'), false);
  assert.equal(isAllowedLiepinJobUrl('https://www.liepin.com.attacker.test/job/194707094.shtml'), false);
  assert.equal(isAllowedLiepinJobUrl('http://www.liepin.com/job/194707094.shtml'), false);
  assert.equal(isAllowedLiepinJobUrl('https://user@www.liepin.com/job/194707094.shtml'), false);
  assert.equal(isAllowedLiepinJobUrl('https://www.liepin.com:444/job/194707094.shtml'), false);
});

test('平台标识决定 URL 白名单，未知平台一律拒绝', () => {
  assert.equal(normalizePlatform('boss'), 'boss');
  assert.equal(normalizePlatform('LiePin'), 'liepin');
  assert.equal(normalizePlatform(''), '');
  assert.equal(normalizePlatform('zhipin'), '');
  assert.equal(isAllowedJobUrl(LIEPIN_URL, 'liepin'), true);
  assert.equal(isAllowedJobUrl(LIEPIN_URL, 'boss'), false);
  assert.equal(isAllowedJobUrl(JOB_URL, 'boss'), true);
  assert.equal(isAllowedJobUrl(JOB_URL, 'liepin'), false);
  assert.equal(isAllowedJobUrl(JOB_URL, 'unknown'), false);
  assert.equal(isAllowedJobUrl(undefined, 'boss'), false);
});

test('桥只接受固定扩展 Origin、loopback Host/socket 和无 Cookie 请求', async () => {
  const { bridge } = createHarness();
  for (const request of [
    { origin: 'https://www.zhipin.com' },
    { host: 'attacker.test' },
    { remoteAddress: '203.0.113.9' },
    { cookie: 'session=secret' },
  ]) {
    const response = await call(bridge, { ...request, body: { action: 'pair', code: 'not-a-code' } });
    assert.equal(response.statusCode, 403);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }
});

test('OPTIONS 仅给固定扩展 Origin 返回窄 CORS，且不允许 Cookie credentials', async () => {
  const { bridge } = createHarness();
  const response = await call(bridge, { method: 'OPTIONS', privateNetwork: true });
  assert.equal(response.statusCode, 204);
  assert.equal(response.headers['access-control-allow-origin'], EXTENSION_ORIGIN);
  assert.equal(response.headers['access-control-allow-methods'], 'POST, OPTIONS');
  assert.equal(response.headers['access-control-allow-headers'], 'authorization, content-type');
  assert.equal(response.headers['access-control-allow-private-network'], 'true');
  assert.equal(response.headers['access-control-allow-credentials'], undefined);
});

test('短期一次性配对码兑换为单会话、单次捕获 token', async () => {
  const { bridge, captures } = createHarness();
  const { info, response, token } = await pair(bridge);
  assert.equal(response.statusCode, 200);
  assert.equal(token.length, 43);
  assert.equal(info.oneTime, true);
  assert.equal(info.platform, 'boss');
  assert.equal(info.expiresAt - Date.now() <= PAIRING_TTL_MS + 50, true);
  const replay = await call(bridge, { body: { action: 'pair', code: info.code } });
  assert.equal(replay.statusCode, 401);
  assert.equal(captures.length, 0);

  const rejectedList = await call(bridge, { body: { action: 'capture', url: 'https://www.zhipin.com/web/geek/jobs?query=go', text: JD }, token });
  assert.equal(rejectedList.statusCode, 400);
  assert.equal(rejectedList.json().error.code, 'BRIDGE/JOB_URL_INVALID');
  assert.equal(captures.length, 0);

  const captured = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token });
  assert.equal(captured.statusCode, 200);
  assert.deepEqual(captures, [{ sessionId: SESSION, cwd: CWD, url: JOB_URL, text: JD }]);
  assert.equal(captured.json().job.role, '后端工程师');
  const status = await bridge.status({ sessionId: SESSION, cwd: CWD });
  assert.equal(status.latestCapture.ok, true);
  assert.equal(status.platform, 'boss');
  assert.equal(status.paired, false);
  const duplicate = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token });
  assert.equal(duplicate.statusCode, 401);
});

test('猎聘配对只能捕获猎聘详情页，跨平台 URL 被拒绝', async () => {
  const { bridge, captures } = createHarness();
  const { info, response, token } = await pair(bridge, SESSION, 'liepin');
  assert.equal(response.statusCode, 200);
  assert.equal(info.platform, 'liepin');

  const crossPlatform = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token });
  assert.equal(crossPlatform.statusCode, 400);
  assert.equal(crossPlatform.json().error.code, 'BRIDGE/JOB_URL_INVALID');
  assert.equal(captures.length, 0, '跨平台拒绝后 token 仍可用于本平台');

  const searchList = await call(bridge, { body: { action: 'capture', url: 'https://www.liepin.com/zhaopin/?key=java', text: JD }, token });
  assert.equal(searchList.statusCode, 400);
  assert.equal(searchList.json().error.code, 'BRIDGE/JOB_URL_INVALID');
  assert.equal(captures.length, 0);

  const captured = await call(bridge, { body: { action: 'capture', url: LIEPIN_URL, text: JD }, token });
  assert.equal(captured.statusCode, 200);
  assert.deepEqual(captures, [{ sessionId: SESSION, cwd: CWD, url: LIEPIN_URL, text: JD }]);
  const status = await bridge.status({ sessionId: SESSION, cwd: CWD });
  assert.equal(status.platform, 'liepin');
  assert.equal(status.latestCapture.ok, true);
});

test('生成配对码必须显式选择受支持的平台', async () => {
  const { bridge } = createHarness();
  for (const platform of [undefined, '', 'zhipin', 'linkedin']) {
    await assert.rejects(
      () => bridge.createPairing({ sessionId: SESSION, cwd: CWD, platform }),
      (error) => error.code === 'BRIDGE/PLATFORM_INVALID',
    );
  }
  const status = await bridge.status({ sessionId: SESSION, cwd: CWD });
  assert.equal(status.pending, false);
  assert.equal(status.paired, false);
});

test('配对码过期后不可兑换，且非本机监听地址不能生成配对码', async () => {
  let time = 10_000;
  const { bridge } = createHarness({ now: () => time });
  const info = await bridge.createPairing({ sessionId: SESSION, cwd: CWD, platform: 'boss' });
  time += PAIRING_TTL_MS + 1;
  const expired = await call(bridge, { body: { action: 'pair', code: info.code } });
  assert.equal(expired.statusCode, 401);

  const remote = createHarness({ serverOrigin: 'http://192.0.2.10:56492' }).bridge;
  await assert.rejects(() => remote.createPairing({ sessionId: SESSION, cwd: CWD, platform: 'boss' }), (error) => error.code === 'BRIDGE/LOCAL_ONLY');
});

test('读取完请求体后清除短超时，避免 180 秒模型分析被断连', async () => {
  let captureRequest;
  let timeoutAtModelStart = null;
  const { bridge } = createHarness({ serviceOverrides: {
    async setJob() {
      timeoutAtModelStart = captureRequest.timeoutCalls.at(-1);
      return { job: { title: '后端工程师', company: '示例公司' } };
    },
  } });
  const { token } = await pair(bridge);
  captureRequest = fakeRequest({ body: { action: 'capture', url: JOB_URL, text: JD }, token });
  const response = fakeResponse();
  await bridge.handleExtensionRequest(captureRequest, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(captureRequest.timeoutCalls, [15_000, 0]);
  assert.equal(timeoutAtModelStart, 0);
});

test('扩展桥硬限制请求体，并拒绝错误 Content-Type 与短 JD', async () => {
  const { bridge, captures } = createHarness();
  const { token } = await pair(bridge);
  const large = await call(bridge, { body: '{}', contentLength: MAX_BRIDGE_BODY_BYTES + 1 });
  assert.equal(large.statusCode, 413);
  assert.equal(large.headers.connection, 'close');
  const streamedLarge = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: 'x'.repeat(MAX_BRIDGE_BODY_BYTES + 1024) } });
  assert.equal(streamedLarge.statusCode, 413);
  const wrongType = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token, contentType: 'text/plain' });
  assert.equal(wrongType.statusCode, 415);
  const short = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: '只有几句话' }, token });
  assert.equal(short.statusCode, 400);
  assert.equal(short.json().error.code, 'BRIDGE/JD_TOO_SHORT');
  assert.equal(captures.length, 0);
});

test('分析失败时服务端标记一次性扩展 token 已消耗', async () => {
  const { bridge } = createHarness({ serviceOverrides: { async setJob() { throw new Error('model unavailable'); } } });
  const { token } = await pair(bridge);
  const response = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token });
  assert.equal(response.statusCode, 500);
  assert.equal(response.json().tokenConsumed, true);
  const status = await bridge.status({ sessionId: SESSION, cwd: CWD });
  assert.equal(status.latestCapture.ok, false);
  assert.equal(status.paired, false);
});

test('扩展 token 可撤销，卸载时内存配对状态清空', async () => {
  const { bridge } = createHarness();
  const { token } = await pair(bridge);
  const revoked = await call(bridge, { body: { action: 'revoke' }, token });
  assert.equal(revoked.statusCode, 200);
  const denied = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token });
  assert.equal(denied.statusCode, 401);
  const second = await pair(bridge, 'another-session');
  assert.equal(second.response.statusCode, 200);
  bridge.dispose();
  const afterDispose = await call(bridge, { body: { action: 'capture', url: JOB_URL, text: JD }, token: second.token });
  assert.equal(afterDispose.statusCode, 401);
});
