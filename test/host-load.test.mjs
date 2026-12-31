/**
 * 宿主半区安装冒烟：用假的 cordis 上下文加载真正的 `index.js`，
 * 断言服务登记、新版 WebServer 路由鉴权声明、扩展桥接中间件与健康检查，全部离线。
 */

import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import test, { after, before } from 'node:test';

import { apply, inject, name, VERSION } from '../index.js';
import { getActiveService } from '../src/host/registry.js';

// apply() 会把启动指纹写到 DSH_PROFILE_DIR；测试必须隔离，不能改到真实 profile。
const originalProfileDir = process.env.DSH_PROFILE_DIR;
const profileDir = mkdtempSync(path.join(tmpdir(), 'interview-room-host-load-'));
before(() => { process.env.DSH_PROFILE_DIR = profileDir; });
after(() => {
  if (originalProfileDir === undefined) delete process.env.DSH_PROFILE_DIR;
  else process.env.DSH_PROFILE_DIR = originalProfileDir;
  rmSync(profileDir, { recursive: true, force: true });
});

/** 构造最小可用的 cordis 上下文。 */
function createFakeCtx() {
  const disposers = [];
  const routes = [];
  const listeners = [];
  const logs = [];
  const services = new Map([
    ['webServer', {
      getOrigin: () => 'http://127.0.0.1:56492',
      register(route) {
        routes.push(route);
        return () => { route.disposed = true; };
      },
    }],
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
    on: (event, listener) => {
      listeners.push([event, listener]);
      return () => {
        const at = listeners.findIndex(([name, registered]) => name === event && registered === listener);
        if (at >= 0) listeners.splice(at, 1);
      };
    },
  };
  // 真实 cordis 会把依赖服务挂到子上下文上，这里同样暴露成属性。
  for (const [key, value] of services) ctx[key] = value;
  return { ctx, disposers, routes, logs, listeners, services };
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
  // VERSION 在模块首次加载时从 package.json 读取：升版本只改一处，且进程若缓存
  // 旧模块会继续报告旧版本，供启动指纹判断是否需要重启。
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.3 <0.5.0-0');
  assert.deepEqual(inject, []);
});

test('apply 注册服务与路由，并在卸载时清理', async () => {
  const { ctx, disposers, routes, logs, listeners } = createFakeCtx();
  apply(ctx, {});
  assert.deepEqual(ctx.injected, ['webServer']);
  // DSH 0.4 会在加载宿主插件时写启动指纹；这里同时确认它落在测试隔离目录，
  // 并且界面显示的版本与服务版本来自同一份 package.json。
  const boot = JSON.parse(readFileSync(path.join(profileDir, '.interview-room', 'boot.json'), 'utf8'));
  assert.equal(boot.version, VERSION);
  assert.equal(boot.diskVersion, VERSION);
  assert.equal(boot.stale, false);
  assert.equal(getActiveService().version, VERSION);
  assert.equal(routes.length, 1);
  const apiRoute = routes[0];
  assert.equal(apiRoute.kind, 'prefix');
  assert.equal(apiRoute.path, '/api/interview-room');
  assert.equal(apiRoute.auth, 'required');
  assert.equal(typeof apiRoute.handler, 'function');
  // 扩展桥接在路由查找之前由 webserver/request 中间件处理；不能再注册成路由，
  // 否则新版 Connection 的同源围栏会在 handler 之前拒绝 chrome-extension:// 请求。
  assert.equal(routes.some((route) => route.path.includes('/extension/bridge')), false);
  const bridgeListeners = listeners.filter(([event]) => event === 'webserver/request');
  assert.equal(bridgeListeners.length, 1);
  const bridgeListener = bridgeListeners[0][1];
  assert.equal(typeof bridgeListener, 'function');
  assert.equal(getActiveService() !== null, true);
  assert.equal(ctx.interviewRoom, getActiveService());
  assert.ok(logs.some(([, message]) => message.includes('面试直通室已加载')));

  const handler = apiRoute.handler;
  // handler 直接调用时不再自行鉴权：Cookie/Host/Origin 由 WebServer 的 auth:'required'
  // 在进入 handler 前完成（见上面的断言）。
  const healthy = createFakeRes();
  await handler(createFakeReq(), healthy);
  assert.equal(healthy.statusCode, 200);
  assert.deepEqual(healthy.json(), { ok: true, plugin: 'interview-room', version: VERSION });

  // 未知端点
  const missing = createFakeRes();
  await handler(createFakeReq({ url: '/api/interview-room/nope' }), missing);
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, 'route/not-found');

  // 业务端点在没有会话时给出可读中文错误（不是 500 崩溃）
  const noSession = createFakeRes();
  await handler(
    createFakeReq({ method: 'POST', url: '/api/interview-room/state', contentType: 'application/json', body: '{}' }),
    noSession,
  );
  assert.equal(noSession.statusCode, 400);
  assert.equal(noSession.json().error.code, 'SESSION/INVALID');
  assert.match(noSession.json().error.message, /会话标识/);

  // 桥接中间件只认领自己的精确路径，其余请求必须 next() 交还 WebServer。
  let nextCalls = 0;
  const next = async () => { nextCalls += 1; };
  const unrelated = createFakeRes();
  await bridgeListener(createFakeReq({ url: '/api/interview-room/health' }), unrelated, next);
  assert.equal(nextCalls, 1);
  assert.equal(unrelated.statusCode, 0);

  // 非配套扩展 Origin 的桥接请求由桥接自身拒绝，且不会流入业务路由。
  const forbidden = createFakeRes();
  await bridgeListener(
    createFakeReq({ method: 'POST', url: '/api/interview-room/extension/bridge', contentType: 'application/json', body: '{"action":"pair","code":"x"}' }),
    forbidden,
    next,
  );
  assert.equal(forbidden.statusCode, 403);
  assert.equal(nextCalls, 1);

  // 卸载：服务登记被清空
  for (const [label, dispose] of disposers) {
    assert.equal(typeof dispose, 'function', `${label} 应返回清理函数`);
    dispose();
  }
  assert.equal(listeners.length, 0);
  assert.equal(apiRoute.disposed, true);
  assert.equal(getActiveService(), null);
  assert.equal(ctx.interviewRoom, undefined);
});
