/**
 * 分片上传（/upload/init → /upload/chunk → /upload/finish）回归测试。
 *
 * 背景：单请求几十 MB 的简历上传在部分环境里会把连接（进而把界面）卡死，
 * 宿主连请求都没收到。分片后每个请求只有 1MB，体积不再是变量。
 * 这里锁住：分片按序拼接、真实解析、临时文件清理、未知会话与超限的错误码。
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test, { after } from 'node:test';

import { createHandler, UPLOAD_CHUNK_BYTES } from '../src/host/http.js';
import { writeDocx } from '../src/host/documents/docx.js';
import { createService } from '../src/host/service.js';

// 分片暂存目录由 DSH_PROFILE_DIR 决定。测试里 init / 超限请求会故意不 finish，
// 必须把 profile 指向临时目录，否则会在真实 DSH profile 的 uploads 里留下 .part。
const originalProfileDir = process.env.DSH_PROFILE_DIR;
const testProfileDir = await mkdtemp(path.join(tmpdir(), 'interview-room-upload-profile-'));
process.env.DSH_PROFILE_DIR = testProfileDir;
after(async () => {
  await rm(testProfileDir, { recursive: true, force: true });
  if (originalProfileDir === undefined) delete process.env.DSH_PROFILE_DIR;
  else process.env.DSH_PROFILE_DIR = originalProfileDir;
});

/** createHandler 只把 ctx 当作可选日志载体；路由鉴权由 DSH WebServer 负责。 */
function makeCtx() {
  return {};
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
  stream.headers = {
    'content-type': contentType || 'application/json',
    'content-length': String(body ? body.length : 0),
  };
  return stream;
}

test('分片上传：init → chunk ×2 → finish 拼接后解析真实 DOCX', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-chunk-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  const ctx = {
    get(name) {
      if (name === 'agents') return { get: (id) => (id === 's1' ? { session: { id: 's1' } } : undefined) };
      if (name === 'workingDirectory') return { get: () => cwd, ensure: () => cwd, defaultDirectory: cwd };
      if (name === 'agentPresets') return { presetForSession: () => 'interview-room' };
      return undefined;
    },
  };
  const service = createService(ctx, { getLlm: () => ({ available: () => true, selection: () => ({ provider: 'x', model: 'y' }) }) });

  const source = path.join(cwd, 'src.docx');
  await writeDocx({
    doc: {
      name: '李四',
      title: '高级后端工程师',
      contact: ['lisi@example.com'],
      sections: [{ heading: '项目经历', lines: ['主导分片上传改造，把一次 30MB 上传拆成 1MB 请求。'] }],
    },
    outPath: source,
  });
  const bytes = await (await import('node:fs/promises')).readFile(source);

  const init = await call(fakeReq('POST', '/api/interview-room/upload/init', JSON.stringify({
    sessionId: 's1',
    cwd: cwd,
    name: '李四.docx',
  })), service);
  assert.equal(init.status, 200, init.text);
  assert.equal(init.json.ok, true);
  const uploadId = init.json.uploadId;
  assert.ok(uploadId, '应返回 uploadId');
  assert.equal(init.json.chunkSize, UPLOAD_CHUNK_BYTES);

  // 切成 64KB 的分片，走 JSON + base64（与界面同一条路径）。
  const step = 64 * 1024;
  for (let offset = 0; offset < bytes.length; offset += step) {
    const slice = bytes.subarray(offset, Math.min(bytes.length, offset + step));
    const sent = await call(
      fakeReq('POST', '/api/interview-room/upload/chunk', JSON.stringify({
        uploadId: uploadId,
        dataBase64: slice.toString('base64'),
      })),
      service,
    );
    assert.equal(sent.status, 200, sent.text);
    assert.equal(sent.json.ok, true);
  }

  const done = await call(fakeReq('POST', '/api/interview-room/upload/finish', JSON.stringify({ uploadId })), service);
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json.ok, true);
  assert.equal(done.json.state.resume.name, '李四.docx');
  assert.match(done.json.state.resume.text, /分片上传改造/);

  // 临时分片文件应在 finish 后删除。
  const profileDir = path.join(testProfileDir, '.interview-room', 'uploads');
  assert.equal(existsSync(path.join(profileDir, `${uploadId}.part`)), false, '临时分片残留');
});

test('分片上传：未知 uploadId 给 404', async () => {
  const result = await call(
    fakeReq('POST', '/api/interview-room/upload/chunk?uploadId=nope', Buffer.from('x'), 'application/octet-stream'),
    { importResume: async () => ({}) },
  );
  assert.equal(result.status, 404);
  assert.equal(result.json.error.code, 'upload/unknown');
});

test('分片上传：单片超过 1MB 给 413', async () => {
  const init = await call(fakeReq('POST', '/api/interview-room/upload/init', JSON.stringify({ name: 'a.pdf' })), {
    importResume: async () => ({}),
  });
  assert.equal(init.status, 200, init.text);
  const uploadId = init.json.uploadId;
  const big = Buffer.alloc(UPLOAD_CHUNK_BYTES + 1024, 0x41);
  const result = await call(
    fakeReq('POST', `/api/interview-room/upload/chunk?uploadId=${uploadId}`, big, 'application/octet-stream'),
    { importResume: async () => ({}) },
  );
  assert.equal(result.status, 413);
  assert.equal(result.json.error.code, 'upload/chunk-too-large');
});

test('分片上传：init 缺 name 给 400', async () => {
  const result = await call(fakeReq('POST', '/api/interview-room/upload/init', JSON.stringify({ sessionId: 's1' })), {
    importResume: async () => ({}),
  });
  assert.equal(result.status, 400);
  assert.equal(result.json.error.code, 'request/invalid-query');
});
