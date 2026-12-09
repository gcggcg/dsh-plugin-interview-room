/**
 * 宿主半区安装冒烟：用假的 cordis 上下文加载真正的 `index.js`，
 * 断言服务登记、路由注册、健康检查与鉴权顺序，全部离线。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';

import { readFileSync } from 'node:fs';

import { apply, inject, name, VERSION } from '../index.js';
import { getActiveService } from '../src/host/registry.js';

/** 构造最小可用的 cordis 上下文。 */
function createFakeCtx() {
  const disposers = [];
  const routes = [];
  const logs = [];
  const services = new Map([
    [
      'connection',
      {
        requestRejection(req) {
          return req.headers.cookie === 'ok=1' ? undefined : 401;
        },
      },
    ],
    ['webServer', { getOrigin: () => 'http://127.0.0.1:56492', register(route) { routes.push(route); return () => {}; } }],
    ['agentDefaultModel', { currentSelection: () => ({ provider: 'p', model: 'm' }) }],
  ]);
  const ctx = {
    logger: {
      info: (message) => logs.push(['info', message]),
      warn: (message) => logs.push(['warn', message]),
      debug: (message) => logs.push(['debug', message]),
      error: (message) => logs.push(['error', message]),
    },
    get: (key) => services.get(key),
    provide: () => {},
    effect: (factory, label) => {
      const dispose = factory();
      disposers.push([label, dispose]);
    },
    inject: (deps, callback) => {
      ctx.injected = deps;
      callback(ctx);
    },
  };
  // 真实 cordis 会把依赖服务挂到子上下文上，这里同样暴露成属性。
  for (const [key, value] of services) ctx[key] = value;
  return { ctx, disposers, routes, logs, services };
}

/** 构造假响应对象，收集状态与载荷。 */
function createFakeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    chunks: [],
    writableEnded: false,
    headersSent: false,
    setHeader(key, value) { this.headers[String(key).toLowerCase()] = value; },
    writeHead(status, headers) {
      this.statusCode = status;
      this.headersSent = true;
      Object.assign(this.headers, headers ?? {});
    },
    write(chunk) { this.chunks.push(Buffer.from(chunk)); return true; },
    end(chunk) {
      if (chunk !== undefined) this.chunks.push(Buffer.from(chunk));
      this.writableEnded = true;
      this.statusCode = this.statusCode || 200;
    },
    destroy() { this.writableEnded = true; },
    body() { return Buffer.concat(this.chunks).toString('utf8'); },
    json() { return JSON.parse(this.body()); },
  };
  return res;
}

/** 构造假请求对象。 */
function createFakeReq({ method = 'GET', url = '/api/interview-room/health', cookie = '', contentType, body } = {}) {
  const headers = {};
  if (cookie !== '') headers.cookie = cookie;
  if (contentType !== undefined) headers['content-type'] = contentType;
  const req = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  req.method = method;
  req.url = url;
  req.headers = headers;
  return req;
}

test('宿主入口导出稳定标识', () => {
  assert.equal(name, 'interview-room');
  // 版本号写死在 plugin.js 里，用来发现「进程还在跑旧模块」；只校验形态，
  // 以及必须与 package.json 一致（下一行），这样升版本不用改测试。
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, VERSION);
  assert.deepEqual(inject, []);
});

test('apply 注册服务与路由，并在卸载时清理', async () => {
  const { ctx, disposers, routes, logs } = createFakeCtx();
  apply(ctx, {});
  assert.deepEqual(ctx.injected, ['webServer']);
  assert.equal(routes.length, 2);
  const apiRoute = routes.find((route) => route.kind === 'prefix');
  const extensionRoute = routes.find((route) => route.kind === 'exact');
  assert.equal(apiRoute.path, '/api/interview-room');
  assert.equal(typeof apiRoute.handler, 'function');
  assert.equal(extensionRoute.path, '/api/interview-room/extension/bridge');
  assert.equal(typeof extensionRoute.handler, 'function');
  assert.equal(getActiveService() !== null, true);
  assert.equal(ctx.interviewRoom, getActiveService());
  assert.ok(logs.some(([, message]) => message.includes('面试直通室已加载')));

  const handler = apiRoute.handler;
  // 无 cookie：鉴权拒绝
  const denied = createFakeRes();
  await handler(createFakeReq(), denied);
  assert.equal(denied.statusCode, 401);

  // 浏览器配对控制仍是 DSH Host 鉴权接口；只有独立扩展 bridge route 使用窄 token。
  const controlDenied = createFakeRes();
  await handler(createFakeReq({ method: 'POST', url: '/api/interview-room/extension/pairing', contentType: 'application/json', body: '{"sessionId":"s1"}' }), controlDenied);
  assert.equal(controlDenied.statusCode, 401);

  // 有 cookie：健康检查
  const healthy = createFakeRes();
  await handler(createFakeReq({ cookie: 'ok=1' }), healthy);
  assert.equal(healthy.statusCode, 200);
  assert.deepEqual(healthy.json(), { ok: true, plugin: 'interview-room', version: VERSION });

  // 未知端点
  const missing = createFakeRes();
  await handler(createFakeReq({ cookie: 'ok=1', url: '/api/interview-room/nope' }), missing);
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, 'route/not-found');

  // 业务端点在没有会话时给出可读中文错误（不是 500 崩溃）
  const noSession = createFakeRes();
  await handler(
    createFakeReq({ cookie: 'ok=1', method: 'POST', url: '/api/interview-room/state', contentType: 'application/json', body: '{}' }),
    noSession,
  );
  assert.equal(noSession.statusCode, 400);
  assert.equal(noSession.json().error.code, 'SESSION/INVALID');
  assert.match(noSession.json().error.message, /会话标识/);

  // 卸载：服务登记被清空
  for (const [label, dispose] of disposers) {
    assert.equal(typeof dispose, 'function', `${label} 应返回清理函数`);
    dispose();
  }
  assert.equal(getActiveService(), null);
  assert.equal(ctx.interviewRoom, undefined);
});
