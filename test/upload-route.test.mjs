/**
 * 原始字节上传路由（/resume/upload）回归测试。
 *
 * 背景：GUI 里导入简历曾经整窗假死 —— 宿主侧连请求都没收到，说明卡在渲染进程的
 * base64 转换上。这里锁两件事：
 *   1) 处理器能把原始字节完整交给服务，且不需要 JSON / base64；
 *   2) 缺参数、超限、非 POST 都给出稳定错误码，不会把连接晾着。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { createHandler, MAX_UPLOAD_BYTES } from '../src/host/http.js';
import { writeDocx } from '../src/host/documents/docx.js';
import { createService } from '../src/host/service.js';

/** 构造一个最小的 ctx：只提供 connection.requestRejection。 */
function makeCtx() {
  return { get: (name) => (name === 'connection' ? { requestRejection: () => undefined } : undefined) };
}

/** 把假的 req/res 跑一遍处理器，收集响应。 */
async function call(reqLike, service) {
  const chunks = [];
  const res = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    headersSent: false,
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = headers || {};
      this.headersSent = true;
      return this;
    },
    end(body) {
      if (body !== undefined) chunks.push(Buffer.isBuffer(body) ? body : Buffer.from(String(body)));
      this.writableEnded = true;
    },
    write(body) {
      if (body !== undefined) chunks.push(Buffer.isBuffer(body) ? body : Buffer.from(String(body)));
      return true;
    },
    destroy() {},
  };
  const handler = createHandler(makeCtx(), { getService: () => service });
  await handler(reqLike, res);
  const text = Buffer.concat(chunks).toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.statusCode, json, text };
}

/** 假请求：给定方法、URL、body 字节。 */
function fakeReq(method, url, body, contentType) {
  const stream = Readable.from(body ? [Buffer.from(body)] : []);
  stream.method = method;
  stream.url = url;
  stream.headers = { 'content-type': contentType || 'application/octet-stream', 'content-length': String(body ? body.length : 0) };
  return stream;
}

test('原始字节上传：把 pdf 字节原样交给服务', async () => {
  let received = null;
  const bytes = Buffer.from('%PDF-1.7\nhello resume', 'utf8');
  const result = await call(
    fakeReq('POST', '/api/interview-room/resume/upload?sessionId=s1&cwd=E%3A%5Ctmp&name=resume.pdf', bytes, 'application/pdf'),
    {
      importResume: async (input) => {
        received = input;
        return { resume: { name: input.name, chars: 12 }, state: {} };
      },
    },
  );
  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.equal(received.name, 'resume.pdf');
  assert.equal(received.sessionId, 's1');
  assert.equal(received.cwd, 'E:\\tmp');
  assert.ok(received.bytes instanceof Uint8Array);
  assert.deepEqual(Buffer.from(received.bytes), bytes);
});

test('原始字节上传：缺 name 时 400', async () => {
  const result = await call(fakeReq('POST', '/api/interview-room/resume/upload?sessionId=s1', Buffer.from('x')), {
    importResume: async () => ({}),
  });
  assert.equal(result.status, 400);
  assert.equal(result.json.error.code, 'request/invalid-query');
});

test('原始字节上传：GET 返回 405', async () => {
  const result = await call(fakeReq('GET', '/api/interview-room/resume/upload?name=a.pdf', null), {
    importResume: async () => ({}),
  });
  assert.equal(result.status, 405);
});

test('原始字节上传：超过上限给 413，且服务不会被调用', async () => {
  let called = false;
  const oversized = Buffer.alloc(MAX_UPLOAD_BYTES + 1024, 0x41);
  const result = await call(fakeReq('POST', '/api/interview-room/resume/upload?name=big.pdf', oversized), {
    importResume: async () => {
      called = true;
      return {};
    },
  });
  assert.equal(result.status, 413);
  assert.equal(result.json.error.code, 'request/too-large');
  assert.equal(called, false);
});

test('原始字节上传：服务抛错时把 code/message 透出', async () => {
  const error = Object.assign(new Error('简历解析失败'), { code: 'EXTRACT_CORRUPT', status: 400 });
  const result = await call(fakeReq('POST', '/api/interview-room/resume/upload?name=broken.pdf', Buffer.from('%PDF')), {
    importResume: async () => {
      throw error;
    },
  });
  assert.equal(result.status, 400);
  assert.equal(result.json.error.code, 'EXTRACT_CORRUPT');
  assert.match(result.json.error.message, /简历解析失败/);
});

test('原始字节上传 + 真实服务：DOCX 能被解析并落盘', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-upload-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  // 用插件自己的 DOCX 生成器造一份真简历，确保上传路径跑的是真实解析链。
  const file = path.join(cwd, 'src.docx');
  await writeDocx({
    doc: {
      name: '张三',
      title: '后端工程师',
      contact: ['13800000000'],
      sections: [{ heading: '工作经历', lines: ['负责订单系统重构，支撑 8k QPS。'] }],
    },
    outPath: file,
  });
  const bytes = await readFile(file);

  const ctx = {
    get(name) {
      if (name === 'agents') return { get: (id) => (id === 's1' ? { session: { id: 's1' } } : undefined) };
      if (name === 'workingDirectory') return { get: () => cwd, ensure: () => cwd, defaultDirectory: cwd };
      if (name === 'agentPresets') return { presetForSession: () => 'interview-room' };
      return undefined;
    },
  };
  const service = createService(ctx, { getLlm: () => ({ available: () => true, selection: () => ({ provider: 'x', model: 'y' }) }) });

  const result = await call(
    fakeReq('POST', '/api/interview-room/resume/upload?sessionId=s1&cwd=' + encodeURIComponent(cwd) + '&name=' + encodeURIComponent('张三.docx'), bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    service,
  );

  assert.equal(result.status, 200, result.text);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.state.resume.name, '张三.docx');
  assert.match(result.json.state.resume.text, /订单系统重构/);
  assert.equal(result.json.state.stage, 'resume');
});
