/**
 * 宿主核心模块的离线单测（不依赖模型、不依赖 DSH 运行时）。
 *
 * 覆盖：目录布局与文件名安全、状态读写与阶段推进、报告两种排版的完整性、
 * 宽松 JSON 解析、HTTP 路由的鉴权/方法/错误码。
 *
 * 运行：`node --test test/`
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { InterviewRoomError, normalizeError, requireSessionId } from '../src/host/errors.js';
import {
  extensionOf,
  outputFormatFor,
  resolveInside,
  roomLayout,
  safeFileName,
  toRelative,
} from '../src/host/paths.js';
import { advanceStage, createEmptyState, listRoomFiles, loadState, progressOf, saveState } from '../src/host/state.js';
import { buildReportHtml, buildReportMarkdown, collectAnsweredQuestions } from '../src/host/report.js';
import { parseJsonLoose } from '../src/host/llm.js';
import { createHandler, MAX_BODY_BYTES, ROUTE_PREFIX } from '../src/host/http.js';

/** 造一个临时工作目录。 */
async function tempCwd(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'interview-room-test-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test('paths: 布局与相对路径', () => {
  const layout = roomLayout('C:\\work\\demo', 'session-1');
  assert.equal(layout.sessionKey, 'session-1');
  assert.equal(layout.statePath.endsWith('state.json'), true);
  assert.equal(layout.resumeDir.endsWith(path.join('files', 'resume')), true);
  assert.equal(layout.optimizedDir.endsWith(path.join('files', 'resume', 'optimized')), true);
  assert.equal(toRelative(layout.sessionDir, layout.statePath), 'state.json');
});

test('paths: 文件名安全与包含性校验', () => {
  assert.equal(safeFileName('张三的简历.pdf'), '张三的简历.pdf');
  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('a\\b/c:d*e?.docx'), 'c_d_e_.docx');
  assert.equal(safeFileName(''), 'file');
  assert.throws(() => resolveInside('C:\\work\\demo\\files', '..\\..\\secret.txt'), (error) => error instanceof InterviewRoomError);
  assert.equal(resolveInside('C:\\work\\demo\\files', 'a.pdf'), path.resolve('C:\\work\\demo\\files', 'a.pdf'));
  assert.equal(extensionOf('简历.DOCX'), 'docx');
  assert.equal(outputFormatFor('doc'), 'docx');
  assert.equal(outputFormatFor('pdf'), 'pdf');
  assert.equal(outputFormatFor('txt'), 'txt');
});

test('state: 写入、读取、损坏恢复与阶段推进', async (t) => {
  const cwd = await tempCwd(t);
  const empty = createEmptyState({ sessionId: 's1', cwd });
  assert.equal(empty.stage, 'idle');
  assert.equal(empty.rounds.length, 0);

  advanceStage(empty, 'resume');
  advanceStage(empty, 'job');
  advanceStage(empty, 'rounds');
  advanceStage(empty, 'resume'); // 不允许回退
  assert.equal(empty.stage, 'rounds');

  await saveState(cwd, 's1', empty);
  const loaded = await loadState(cwd, 's1');
  assert.equal(loaded.stage, 'rounds');

  const layout = roomLayout(cwd, 's1');
  await writeFile(layout.statePath, '{ broken json', 'utf8');
  const recovered = await loadState(cwd, 's1');
  assert.equal(recovered, null);
});

test('state: 进度统计与文件清单', async (t) => {
  const cwd = await tempCwd(t);
  const state = createEmptyState({ sessionId: 's2', cwd });
  state.plan = {
    createdAt: 1,
    total: 3,
    maxSelectable: 3,
    rounds: [1],
    questions: [
      { id: 'q1', round: 1, category: '基础', question: 'A', relevance: 90, points: [], reference: '' },
      { id: 'q2', round: 1, category: '基础', question: 'B', relevance: 80, points: [], reference: '' },
      { id: 'q3', round: 2, category: '深度', question: 'C', relevance: 70, points: [], reference: '' },
    ],
  };
  state.active = { startedAt: 2, mode: 'top', questionIds: ['q1', 'q2'] };
  state.answers = { q1: { text: '答案一', at: 3, input: 'text', score: { total: 80, dimensions: {} } } };
  const progress = progressOf(state);
  assert.deepEqual(progress, { total: 2, answered: 1, remaining: 1, percent: 50 });

  await saveState(cwd, 's2', state);
  const files = await listRoomFiles(cwd, 's2');
  assert.deepEqual(files.map((file) => file.path), ['state.json']);
});

test('report: 收集作答题、Markdown 与 HTML 都包含关键内容', () => {
  const state = createEmptyState({ sessionId: 's3', cwd: 'C:\\work\\demo' });
  state.resume = { name: '张三的简历.pdf', ext: 'pdf', text: '张三 · 后端工程师', chars: 10 };
  state.job = { url: 'https://example.com/job', title: '后端工程师', company: '某某科技', jdText: 'JD', analysis: { role: '后端工程师', company: '某某科技', keywords: ['Go'] } };
  state.rounds = [1, 2];
  state.plan = {
    total: 2,
    rounds: [1, 2],
    questions: [
      { id: 'q1', round: 1, category: '基础', question: '讲讲你的项目？', relevance: 92, points: ['背景'], reference: '参考答案一' },
      { id: 'q2', round: 2, category: '深度', question: '如何做容量规划？', relevance: 80, points: [], reference: '参考答案二' },
    ],
  };
  state.active = { startedAt: 1, mode: 'all', questionIds: ['q1', 'q2'] };
  state.answers = {
    q1: {
      text: '我负责了订单系统 <重构>',
      at: 2,
      input: 'voice',
      score: { total: 86, dimensions: { 专业能力: 90, 逻辑表达: 80, 岗位匹配: 88, 表达深度: 86 }, hit: ['讲清背景'], miss: ['缺少量化'], strengths: ['结构清晰'], gaps: ['数据不足'], betterAnswer: '更好的说法', advice: '补充指标' },
    },
    q2: { text: '用压测数据反推', at: 3, input: 'text', score: { total: 72, dimensions: {}, hit: [], miss: ['缺少容量公式'], strengths: [], gaps: [], betterAnswer: '', advice: '' } },
  };
  state.report = {
    createdAt: 1_700_000_000_000,
    matchScore: 84,
    overallScore: 79,
    summary: '整体表现稳定，深度题偏弱。',
    strengths: ['项目讲得清楚'],
    risks: ['容量规划缺少公式'],
    roundScores: { 1: 86, 2: 72 },
    suggestions: [{ title: '补充量化指标', detail: '每个项目至少给出两个数字', priority: 'high' }],
    learningPlan: [{ topic: '容量规划', why: '二面必考', how: '做一次压测复盘' }],
  };

  const rows = collectAnsweredQuestions(state);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].input, 'voice');

  const markdown = buildReportMarkdown(state);
  assert.match(markdown, /# 面试评分报告/);
  assert.match(markdown, /某某科技/);
  assert.match(markdown, /岗位匹配度：\*\*84 \/ 100\*\*/);
  assert.match(markdown, /第 1 轮 \| 86/);
  assert.match(markdown, /参考答案一/);
  assert.match(markdown, /更优示范/);
  assert.match(markdown, /高优先/);

  const html = buildReportHtml(state);
  assert.match(html, /<!doctype html>/);
  assert.match(html, /@page \{ size: A4/);
  assert.match(html, /面试总分/);
  assert.match(html, /容量规划/);
  // 用户内容必须转义，避免破坏报告结构
  assert.match(html, /&lt;重构&gt;/);
  assert.match(html, /专业能力/);
});

test('llm: 宽松 JSON 解析', () => {
  assert.deepEqual(parseJsonLoose('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonLoose('```json\n{"a":1,}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('好的，结果是：{"a":[1,2,],} 以上'), { a: [1, 2] });
  assert.deepEqual(parseJsonLoose('“引号”{"a":1}'), { a: 1 });
  assert.equal(parseJsonLoose('完全不是 JSON'), undefined);
  assert.deepEqual(parseJsonLoose('[{"a":1}]'), [{ a: 1 }]);
});

test('errors: 归一化与 sessionId 校验', () => {
  const normalized = normalizeError(new InterviewRoomError('X/Y', '坏了', { status: 422, details: { a: 1 } }));
  assert.deepEqual(normalized, { code: 'X/Y', message: '坏了', status: 422, details: { a: 1 } });
  const unknown = normalizeError(new Error('boom'));
  assert.equal(unknown.status, 500);
  assert.equal(unknown.message, 'boom');
  assert.equal(requireSessionId('abc-123@x'), 'abc-123@x');
  assert.throws(() => requireSessionId('../etc'), (error) => error instanceof InterviewRoomError);
  assert.throws(() => requireSessionId(''), (error) => error instanceof InterviewRoomError);
});

test('http: 鉴权、404、405、真实方法的成功与失败', async (t) => {
  const calls = [];
  const service = {
    version: '0.1.0-test',
    getState: async (payload) => {
      calls.push(payload);
      return { state: { sessionId: payload.sessionId }, files: [] };
    },
    resolveArtifact: async () => {
      throw new InterviewRoomError('ARTIFACT/NOT_FOUND', '文件不存在或已被移动', { status: 404 });
    },
    testSpeech: async (payload) => ({ ok: true, result: { ok: true, message: '连接成功', echo: payload?.settings?.model } }),
    saveSpeechSettings: async (payload) => ({ ok: true, settings: { enabled: payload?.settings?.enabled === true } }),
  };
  const handler = createHandler(
    { get: () => ({ requestRejection: () => undefined }) },
    { getService: () => service },
  );

  /** 发一次请求。 */
  const call = async (options) => {
    const req = Readable.from(options.body === undefined ? [] : [Buffer.from(options.body)]);
    req.method = options.method ?? 'POST';
    req.url = options.url;
    req.headers = options.headers ?? {};
    const chunks = [];
    const res = {
      statusCode: 0,
      headers: {},
      writableEnded: false,
      headersSent: false,
      writeHead(status, headers) {
        this.statusCode = status;
        this.headers = headers ?? {};
        this.headersSent = true;
        return this;
      },
      end(chunk) {
        if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        this.writableEnded = true;
      },
      destroy() {
        this.writableEnded = true;
      },
      get body() {
        return Buffer.concat(chunks).toString('utf8');
      },
    };
    await handler(req, res);
    return { status: res.statusCode, headers: res.headers, body: res.body };
  };
  t.after(() => {});

  const health = await call({ method: 'GET', url: `${ROUTE_PREFIX}/health` });
  assert.equal(health.status, 200);
  assert.match(health.body, /interview-room/);

  const notFound = await call({ url: `${ROUTE_PREFIX}/nope`, headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(notFound.status, 404);
  assert.equal(JSON.parse(notFound.body).error.code, 'route/not-found');

  const wrongMethod = await call({ method: 'GET', url: `${ROUTE_PREFIX}/state` });
  assert.equal(wrongMethod.status, 405);

  const wrongType = await call({ url: `${ROUTE_PREFIX}/state`, headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(wrongType.status, 415);

  const badJson = await call({ url: `${ROUTE_PREFIX}/state`, headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(badJson.status, 400);
  assert.equal(JSON.parse(badJson.body).error.code, 'request/invalid-json');

  const ok = await call({ url: `${ROUTE_PREFIX}/state`, headers: { 'content-type': 'application/json; charset=utf-8' }, body: '{"sessionId":"s1"}' });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(ok.body).ok, true);
  assert.deepEqual(calls, [{ sessionId: 's1' }]);

  const artifact = await call({ method: 'GET', url: `${ROUTE_PREFIX}/artifact?sessionId=s1&path=report.pdf` });
  assert.equal(artifact.status, 404);

  const speechTest = await call({
    url: `${ROUTE_PREFIX}/speech/test`,
    headers: { 'content-type': 'application/json' },
    body: '{"sessionId":"s1","settings":{"baseUrl":"https://asr/v1","model":"m1"}}',
  });
  assert.equal(speechTest.status, 200);
  assert.equal(JSON.parse(speechTest.body).result.message, '连接成功');

  const speechSave = await call({
    url: `${ROUTE_PREFIX}/speech/config`,
    headers: { 'content-type': 'application/json' },
    body: '{"sessionId":"s1","settings":{"enabled":true}}',
  });
  assert.equal(speechSave.status, 200);
  assert.equal(JSON.parse(speechSave.body).ok, true);

  assert.equal(MAX_BODY_BYTES > 25 * 1024 * 1024, true);
});

test('http: 鉴权拒绝时返回 401/403', async () => {
  const handler = createHandler(
    { get: () => ({ requestRejection: () => 401 }) },
    { getService: () => ({ version: 'x' }) },
  );
  const req = Readable.from([]);
  req.method = 'POST';
  req.url = `${ROUTE_PREFIX}/state`;
  req.headers = { 'content-type': 'application/json' };
  const res = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    headersSent: false,
    writeHead(status) {
      this.statusCode = status;
      this.headersSent = true;
      return this;
    },
    end() {
      this.writableEnded = true;
    },
    destroy() {
      this.writableEnded = true;
    },
  };
  await handler(req, res);
  assert.equal(res.statusCode, 401);
});

test('http: 服务缺失时 503', async () => {
  const handler = createHandler(
    { get: () => ({ requestRejection: () => undefined }) },
    { getService: () => undefined },
  );
  const req = Readable.from([Buffer.from('{}')]);
  req.method = 'POST';
  req.url = `${ROUTE_PREFIX}/state`;
  req.headers = { 'content-type': 'application/json' };
  let body = '';
  const res = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    headersSent: false,
    writeHead(status) {
      this.statusCode = status;
      this.headersSent = true;
      return this;
    },
    end(chunk) {
      if (chunk !== undefined) body += String(chunk);
      this.writableEnded = true;
    },
    destroy() {
      this.writableEnded = true;
    },
  };
  await handler(req, res);
  assert.equal(res.statusCode, 503);
  assert.match(body, /service\/unavailable/);
});

test('service 依赖模块：state 文件可被外部读取', async (t) => {
  const cwd = await tempCwd(t);
  const state = createEmptyState({ sessionId: 's4', cwd });
  await saveState(cwd, 's4', state);
  const raw = JSON.parse(await readFile(roomLayout(cwd, 's4').statePath, 'utf8'));
  assert.equal(raw.version, 1);
  assert.equal(raw.sessionId, 's4');
});
