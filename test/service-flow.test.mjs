/**
 * 宿主服务端到端流程测试（不联网、不调真实模型）。
 *
 * 用假的 ctx + 假 callJson 走一遍真实业务链路：
 * 导入简历 → 岗位分析 → 选轮次 → 出题排序 → 开始面试 → 逐题作答 → 报告 → 简历优化，
 * 并断言产物确实落盘、格式与上传格式一致。
 *
 * 运行：`node --test test/service-flow.test.mjs`
 */

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createService } from '../src/host/service.js';
import { roomLayout } from '../src/host/paths.js';
import { loadState } from '../src/host/state.js';

const SESSION = 'test-session-1';

/** 假模型：按 maxTokens 预算区分 6 个 engine 调用（与 ai-engine 约定一致）。 */
function fakeCallJson(bucket) {
  let seq = 0;
  return async (system, user, opts = {}) => {
    const max = opts.maxTokens ?? 0;
    bucket.push({ max, systemLength: system?.length ?? 0, userLength: user?.length ?? 0 });
    /* 第 0 步：通读简历生成候选人画像。 */
    if (max === 3600) {
      return {
        summary: '张伟，2017 年本科毕业，先后在两家公司做后端研发：2017-2020 在电商 SaaS 公司负责订单与支付系统，2020 至今在跨境电商公司负责交易中台。技术栈 Go/MySQL/Redis/Kafka/Kubernetes，主导订单系统重构，峰值 8k QPS、P99 从 800ms 降到 120ms。带过 3 人小组，做过跨团队方案评审；简历未量化团队规模与故障演练细节。',
        highlights: ['主导订单系统重构，8k QPS 有量化结果', '熟悉支付对账与交易中台'],
        concerns: ['简历未体现团队规模', '缺少故障演练与容量规划细节'],
        keywords: ['Go', 'MySQL', '高并发', '交易系统', 'Kubernetes'],
        seniority: '资深',
        years: 8,
        targetRole: '高级后端工程师',
      };
    }
    if (max === 1200) {
      return {
        company: '云杉科技',
        role: '高级后端工程师',
        seniority: '资深',
        mustHave: ['Go', 'MySQL', '高并发', 'Kubernetes'],
        niceToHave: ['Rust'],
        keywords: ['Go', 'MySQL', '高并发', 'Kubernetes'],
        domain: '企业服务',
        roundFocus: { 1: ['Go 基础'], 2: ['系统设计'], 3: ['架构取舍'] },
      };
    }
    /* 优化头部：只抽基本信息。 */
    if (max === 400) {
      return { name: '张伟', title: '高级后端工程师', contact: ['zhangwei@example.com'] };
    }
    if (max === 1800) {
      /* 逐板块改写与逐题评分共用 1800 预算，用提示词标记区分。 */
      if (String(user).includes('【本板块原文（唯一事实来源）】')) {
        const heading = (String(user).match(/重写「([^」]+)」板块/) || [])[1] || '简历正文';
        return {
          heading,
          lines: ['负责订单系统重构，支撑 8k QPS，P99 延迟降至 120ms。'],
          changes: [
            { section: heading, before: '负责订单系统', after: '负责订单系统重构，支撑 8k QPS', reason: '补充量化结果' },
          ],
        };
      }
      return {
        total: 84,
        dimensions: { 专业能力: 88, 逻辑表达: 80, 岗位匹配: 86, 表达深度: 82 },
        hit: ['讲清了压测方法'],
        miss: ['没有量化结果'],
        strengths: ['结构清晰'],
        gaps: ['结果缺数据'],
        betterAnswer: '我会先给出结论，再补两个关键指标。',
        advice: '结论前置，补充 QPS 与延迟数据。',
      };
    }
    if (max === 2600) {
      return {
        matchScore: 85,
        overallScore: 84,
        roundScores: { 1: 86, 2: 82 },
        summary: '整体表现稳定，深度题需要补充量化数据。',
        strengths: ['项目经验扎实'],
        risks: ['缺少数据支撑'],
        suggestions: [{ title: '补充量化指标', detail: '每个项目给两个数字', priority: 'high' }],
        learningPlan: [{ topic: '高并发压测', why: '二面重点', how: '做一次压测复盘' }],
      };
    }
    /* 其余都是逐题出题调用：每次只返回 1 道题，题干带序号保证不重复。 */
    seq += 1;
    return {
      questions: [
        {
          question: `第 ${seq} 题：请介绍一次你主导的高并发优化，关键指标是多少？`,
          category: '深度',
          relevance: 95,
          points: ['背景', '做法', '指标'],
          reference: '先用一句话给结论，再补 QPS/延迟/成本三个指标。',
        },
      ],
    };
  };
}

/** 造一个最小可用的 ctx。 */
function fakeCtx(cwd) {
  return {
    get(name) {
      if (name === 'agentPresets') {
        return { presetForSession: () => 'interview-room' };
      }
      if (name === 'agents') {
        return { get: (id) => (id === SESSION ? { session: { id: SESSION } } : undefined) };
      }
      if (name === 'workingDirectory') {
        return { get: () => cwd, ensure: () => cwd, defaultDirectory: cwd };
      }
      if (name === 'web') {
        return {
          fetch: async () => ({
            url: 'https://www.zhipin.com/job_detail/demo.html',
            status: 200,
            contentType: 'text/html; charset=utf-8',
            content:
              '<html><body><h1>高级后端工程师</h1><p>岗位职责：负责高并发交易系统设计与优化，要求精通 Go、MySQL，熟悉 Kubernetes 与容量规划，具备 5 年以上服务端研发经验。</p></body></html>',
          }),
        };
      }
      return undefined;
    },
  };
}

test('宿主服务：完整面试流程与落盘产物', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-flow-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  const bucket = [];
  const llm = {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake-model' }),
    streamText: async () => '',
    callJson: fakeCallJson(bucket),
  };
  const service = createService(fakeCtx(cwd), { getLlm: () => llm });

  // 0. 初始状态
  const initial = await service.getState({ sessionId: SESSION });
  assert.equal(initial.state.stage, 'idle');
  assert.equal(initial.state.resume, null);

  // 1. 导入简历（txt，验证原样落盘 + 文本抽取）
  const resumeText = '张伟\n高级后端工程师\n工作经历：负责订单系统重构，支撑 8k QPS，熟悉 Go 与 MySQL。\n';
  const imported = await service.importResume({
    sessionId: SESSION,
    name: '张伟的简历.txt',
    mime: 'text/plain',
    dataBase64: Buffer.from(resumeText, 'utf8').toString('base64'),
  });
  assert.equal(imported.state.resume.name, '张伟的简历.txt');
  assert.equal(imported.state.resume.ext, 'txt');
  assert.match(imported.state.resume.text, /订单系统重构/);
  assert.equal(imported.state.stage, 'resume');
  const resumePath = roomLayout(cwd, SESSION).resumeDir + path.sep + '张伟的简历.txt';
  assert.equal((await stat(resumePath)).isFile(), true);

  // 2. 岗位链接 → 抓取 JD → 岗位分析
  const jobbed = await service.setJob({ sessionId: SESSION, url: 'https://www.zhipin.com/job_detail/demo.html' });
  assert.equal(jobbed.state.job.company, '云杉科技');
  assert.equal(jobbed.state.job.analysis.role, '高级后端工程师');
  assert.match(jobbed.state.job.jdText, /高并发/);
  assert.equal(jobbed.state.stage, 'job');

  // 3. 选择轮次（多选）
  const rounds = await service.setRounds({ sessionId: SESSION, rounds: [1, 2] });
  assert.deepEqual(rounds.rounds, [1, 2]);
  assert.equal(rounds.state.stage, 'rounds');

  // 4. 出题（按相关度排序，数量动态）
  const planned = await service.planInterview({ sessionId: SESSION });
  assert.ok(planned.state.plan.total >= 3);
  assert.equal(planned.state.plan.questions.length, planned.state.plan.total);
  const relevances = planned.state.plan.questions.map((q) => q.relevance);
  assert.deepEqual(relevances, [...relevances].sort((a, b) => b - a));
  const ids = planned.state.plan.questions.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(planned.state.rounds, [1, 2]);
  /* 出题前必须先落盘候选人画像，出题与评分都读它。 */
  assert.ok(planned.state.resumeProfile?.text, '应生成候选人画像');
  assert.equal(planned.state.resumeProfile.chars >= 150, true);
  const profileMd = path.join(roomLayout(cwd, SESSION).sessionDir, planned.state.resumeProfile.path);
  const profileText = await readFile(profileMd, 'utf8');
  assert.match(profileText, /# 候选人画像/);
  assert.match(profileText, /交易中台/);
  /* 画像与出题是两次独立调用：3600（画像）+ N 次 1500（逐题）。 */
  assert.equal(bucket.filter((c) => c.max === 3600).length, 1);
  assert.equal(bucket.filter((c) => c.max === 1500).length, planned.state.plan.total);

  // 5. 告知总题数后，用户选择「只答最相关的 Top 2」
  const started = await service.startInterview({ sessionId: SESSION, mode: 'top', n: 2 });
  assert.equal(started.state.active.questionIds.length, 2);
  assert.equal(started.state.active.mode, 'top');
  assert.equal(started.state.stage, 'interviewing');
  assert.equal(started.state.plan.total >= 2, true);

  // 6. 逐题作答（第 2 题用语音输入标记）
  const [firstId, secondId] = started.state.active.questionIds;
  const first = await service.submitAnswer({
    sessionId: SESSION,
    questionId: firstId,
    text: '我主导了订单系统的重构，峰值 8k QPS，P99 从 800ms 降到 120ms。',
    input: 'text',
  });
  assert.equal(typeof first.state.answers[firstId].score.total, 'number');
  assert.ok(first.state.answers[firstId].score.total >= 0 && first.state.answers[firstId].score.total <= 100);
  const second = await service.submitAnswer({
    sessionId: SESSION,
    questionId: secondId,
    text: '我用压测数据反推容量，再按水位做扩缩容。',
    input: 'voice',
  });
  assert.equal(second.state.answers[secondId].input, 'voice');

  // 7. 评分报告（Markdown / HTML 必须落盘；PDF 依赖本机浏览器，允许降级）
  const reported = await service.buildReport({ sessionId: SESSION });
  assert.equal(reported.state.stage, 'scored');
  assert.equal(typeof reported.report.overallScore, 'number');
  assert.ok(reported.report.files.md);
  assert.ok(reported.report.files.html);
  const stateMdPath = roomLayout(cwd, SESSION).sessionDir + path.sep + reported.report.files.md;
  assert.match(await readFile(stateMdPath, 'utf8'), /# 面试评分报告/);
  assert.match(await readFile(stateMdPath, 'utf8'), /岗位匹配度/);

  // 8. 简历优化：输出格式与上传格式一致（txt → txt），并生成对比报告
  const optimized = await service.optimizeResume({ sessionId: SESSION });
  assert.equal(optimized.state.stage, 'optimized');
  assert.equal(optimized.optimized.format, 'txt');
  const optimizedPath = roomLayout(cwd, SESSION).sessionDir + path.sep + optimized.optimized.file;
  assert.equal((await stat(optimizedPath)).isFile(), true);
  assert.match(await readFile(optimizedPath, 'utf8'), /8k QPS/);
  assert.ok(optimized.optimized.compare.md);
  const comparePath = roomLayout(cwd, SESSION).sessionDir + path.sep + optimized.optimized.compare.md;
  const compareText = await readFile(comparePath, 'utf8');
  assert.match(compareText, /订单系统/);
  assert.match(compareText, /补充量化结果/);

  // 9. 状态文件可被独立读取，且会话目录里确实有这些产物
  const persisted = await loadState(cwd, SESSION);
  assert.equal(persisted.stage, 'optimized');
  assert.equal(persisted.report.files.md, reported.report.files.md);
  const presence = await service.presence({ sessionId: SESSION });
  assert.equal(presence.pluginVersion, '0.3.0');
  assert.equal(presence.enabled, true);
  assert.equal(presence.presetId, 'interview-room');
  assert.equal(typeof presence.speech.available, 'boolean');
});

test('宿主服务：错误分支给出可读中文原因', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-err-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const llm = {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake' }),
    streamText: async () => '',
    callJson: fakeCallJson([]),
  };
  const service = createService(fakeCtx(cwd), { getLlm: () => llm });

  // 没有简历就出题
  await assert.rejects(() => service.planInterview({ sessionId: SESSION }), (error) => {
    assert.equal(error.code, 'PLAN/NO_RESUME');
    return true;
  });

  // 空轮次
  await assert.rejects(() => service.setRounds({ sessionId: SESSION, rounds: [] }), (error) => {
    assert.equal(error.code, 'ROUNDS/EMPTY');
    return true;
  });

  // 非法链接
  await assert.rejects(() => service.setJob({ sessionId: SESSION, url: 'zhipin.com/x' }), (error) => {
    assert.equal(error.code, 'JOB/INVALID_URL');
    return true;
  });

  // 缺少会话标识
  await assert.rejects(() => service.getState({}), (error) => {
    assert.equal(error.code, 'SESSION/INVALID');
    return true;
  });

  // 不支持的格式
  await assert.rejects(
    () =>
      service.importResume({
        sessionId: SESSION,
        name: '简历.exe',
        dataBase64: Buffer.from('MZ').toString('base64'),
      }),
    (error) => {
      assert.equal(error.code, 'RESUME/UNSUPPORTED');
      return true;
    },
  );
});

test('宿主服务：全部提交一次评分所有作答，归档多次保留多份', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-batch-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  const session = 'test-session-batch';
  const calls = [];
  const llm = {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake' }),
    streamText: async () => '',
    callJson: fakeCallJson(calls),
  };
  const service = createService(fakeCtx(cwd), { getLlm: () => llm });

  await service.importResume({
    sessionId: session,
    name: '李明.txt',
    dataBase64: Buffer.from('李明\n后端工程师\n负责支付系统，支撑 5k QPS。\n', 'utf8').toString('base64'),
  });
  await service.setJob({ sessionId: session, text: '岗位：后端工程师，要求 Go、高并发、MySQL。' });
  await service.setRounds({ sessionId: session, rounds: [1] });
  const planned = await service.planInterview({ sessionId: session });
  const started = await service.startInterview({ sessionId: session, mode: 'all' });
  const activeIds = started.state.active.questionIds;
  assert.ok(activeIds.length >= 2, `题目太少：${activeIds.length}`);

  /* 只给前两题写答案，第三题以后留空：应只给有答案的题目评分。 */
  const answers = {};
  answers[activeIds[0]] = '我负责支付系统重构，峰值 5k QPS，P99 从 600ms 降到 90ms。';
  answers[activeIds[1]] = '我用连接池与批量化把数据库压力降下来，并做了限流。';
  const batch = await service.submitAllAnswers({ sessionId: session, answers });
  assert.equal(batch.scored.length, 2, JSON.stringify(batch.scored));
  assert.ok(batch.skipped.length >= 0);
  for (const id of batch.scored) {
    assert.equal(typeof batch.state.answers[id].score.total, 'number');
  }

  /* 再提交一次：答案没变，不应重复消耗模型调用。 */
  const before = calls.length;
  const again = await service.submitAllAnswers({ sessionId: session, answers });
  assert.equal(again.scored.length, 2);
  assert.equal(calls.length, before, '重复提交不应再次调用模型');

  /* 归档两次 → 两份独立快照，互不覆盖。 */
  const first = await service.archiveSession({ sessionId: session });
  const second = await service.archiveSession({ sessionId: session });
  assert.notEqual(first.archive.id, second.archive.id);
  const listed = await service.listArchives({ sessionId: session });
  assert.ok(listed.archives.length >= 2, JSON.stringify(listed.archives.map((item) => item.id)));
  const ids = new Set(listed.archives.map((item) => item.id));
  assert.equal(ids.size, listed.archives.length, '归档 id 不应重复');
});

test('宿主服务：产物路径不能越出会话目录', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'interview-room-art-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
  });
  await writeFile(path.join(cwd, 'secret.txt'), 'top secret', 'utf8');
  const llm = {
    available: () => true,
    selection: () => ({ provider: 'fake', model: 'fake' }),
    streamText: async () => '',
    callJson: fakeCallJson([]),
  };
  const service = createService(fakeCtx(cwd), { getLlm: () => llm });
  await assert.rejects(() => service.resolveArtifact({ sessionId: SESSION, path: '../../secret.txt' }), (error) => {
    assert.match(String(error.code), /^(ARTIFACT|PATH)\//);
    return true;
  });
});
