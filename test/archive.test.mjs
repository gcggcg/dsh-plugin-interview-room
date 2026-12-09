/**
 * 归档与一键还原测试（不联网、不调真实模型）。
 * 运行：`node --test test/archive.test.mjs`
 */

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createService } from '../src/host/service.js';
import { roomLayout } from '../src/host/paths.js';

const SESSION = 'archive-session-1';
const ctx = { get: () => undefined };

const llm = {
  selection: () => ({ provider: 'fake', model: 'fake-model' }),
  setModel: async (next) => next,
  callJson: async (system, user, opts = {}) => {
    if ((opts.maxTokens ?? 0) === 1200) {
      return {
        company: '云杉科技',
        role: '高级后端工程师',
        seniority: '资深',
        mustHave: ['Go', 'MySQL'],
        niceToHave: [],
        keywords: ['Go', 'MySQL'],
        domain: '企业服务',
        roundFocus: { 1: ['Go 基础'] },
      };
    }
    return { questions: [{ question: '介绍一下你的项目。', dimension: '专业能力', relevance: 0.9, reference: '参考' }] };
  },
};

test('归档快照可列出、可读取，一键还原清空当前会话但保留归档', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-archive-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const service = createService(ctx, { getLlm: () => llm });

  await service.importResume({
    sessionId: SESSION,
    cwd,
    name: '陈勇-简历.txt',
    mime: 'text/plain',
    dataBase64: Buffer.from('陈勇\nJava 后端 5 年\n项目：扫地机器人', 'utf8').toString('base64'),
  });
  await service.setJob({ sessionId: SESSION, cwd, text: '负责高并发交易系统，要求精通 Java、MySQL、Redis。' });

  const archived = await service.archiveSession({ sessionId: SESSION, cwd });
  assert.equal(archived.archive.jobTitle, '高级后端工程师');
  assert.ok(archived.archive.name.includes('陈勇-简历'));
  assert.ok(archived.archive.name.includes('高级后端工程师'));

  const listed = await service.listArchives({ sessionId: SESSION, cwd });
  assert.equal(listed.archives.length, 1);
  assert.equal(listed.archives[0].id, archived.archive.id);

  const detail = await service.getArchive({ sessionId: SESSION, cwd, id: archived.archive.id });
  assert.equal(detail.archive.resumeName, '陈勇-简历.txt');
  assert.equal(detail.archive.state.job.analysis.role, '高级后端工程师');

  const layout = roomLayout(cwd, SESSION);
  const metaRaw = await readFile(path.join(layout.root, 'archive', archived.archive.id, 'meta.json'), 'utf8');
  assert.ok(JSON.parse(metaRaw).id === archived.archive.id);

  const cleared = await service.reset({ sessionId: SESSION, cwd });
  assert.equal(cleared.state.resume, null);
  assert.equal(cleared.state.job, null);

  const afterReset = await service.listArchives({ sessionId: SESSION, cwd });
  assert.equal(afterReset.archives.length, 1, '还原不应删除归档');
});

test('归档可按条删除：目录被移除、列表变短、重复删除报 404', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-archive-del-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const service = createService(ctx, { getLlm: () => llm });
  const session = 'archive-session-del';

  await service.importResume({
    sessionId: session,
    cwd,
    name: '李雷-简历.txt',
    mime: 'text/plain',
    dataBase64: Buffer.from('李雷\nJava 后端 6 年\n项目：订单中心', 'utf8').toString('base64'),
  });
  await service.setJob({ sessionId: session, cwd, text: '负责交易链路，要求熟悉 Java、MySQL、Redis。' });

  const first = await service.archiveSession({ sessionId: session, cwd });
  const second = await service.archiveSession({ sessionId: session, cwd });
  assert.notEqual(first.archive.id, second.archive.id);

  const layout = roomLayout(cwd, session);
  const targetDir = path.join(layout.root, 'archive', first.archive.id);
  assert.ok(await stat(targetDir).then(() => true).catch(() => false));

  const removed = await service.deleteArchive({ sessionId: session, cwd, id: first.archive.id });
  assert.equal(removed.removed, first.archive.id);
  assert.equal(await stat(targetDir).then(() => true).catch(() => false), false, '目录应被真正删掉');

  const listed = await service.listArchives({ sessionId: session, cwd });
  assert.deepEqual(listed.archives.map((item) => item.id), [second.archive.id], '只应删掉指定的一条');

  await assert.rejects(
    () => service.deleteArchive({ sessionId: session, cwd, id: first.archive.id }),
    (err) => err.code === 'ARCHIVE/NOT_FOUND',
  );
  await assert.rejects(
    () => service.deleteArchive({ sessionId: session, cwd, id: '../etc' }),
    (err) => err.code === 'ARCHIVE/INVALID_ID',
  );
});
