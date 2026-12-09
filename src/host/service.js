/**
 * 面试直通室 —— 领域服务。
 * 这里是**唯一**的业务实现：HTTP 路由、Agent 工具、将来的命令都调用同一组方法，
 * 不存在第二份逻辑（DSH 插件规范「一个操作，多种调用者」）。
 * 服务负责：目录与会话解析、状态读写与串行化、编排 engine（纯提示词逻辑）、documents（解析与生成）、llm（模型调用）、speech（语音转写），并把产物落盘。
 * @module dsh-plugin-interview-room/host/service
 */

import { appendFileSync, statSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { InterviewRoomError, ensure, messageOf, requireSessionId } from './errors.js';
import {
  RESUME_EXTENSIONS,
  ensureRoom,
  extensionOf,
  outputFormatFor,
  resolveInside,
  roomLayout,
  safeFileName,
  toRelative,
} from './paths.js';
import { advanceStage, listRoomFiles, loadOrCreateState, progressOf, saveState, stageFromState } from './state.js';
import { buildExtensionZip, writeExtensionFiles } from './extension.js';
import { buildReportHtml, buildReportMarkdown, escapeHtml, formatTime } from './report.js';
import {
  publicSpeechSettings,
  speechInfo as detectSpeech,
  testSpeechSettings,
  transcribe as transcribeAudio,
  writeSpeechSettings,
} from './speech.js';

/** 单份简历字节上限（25MB，与 HTTP 层一致）。 */
export const MAX_RESUME_BYTES = 25 * 1024 * 1024;

/** 插件可配置项默认值（在 cordis.patch.yml 的 interview-room.config 里覆盖）。 */
export const DEFAULT_SETTINGS = {
  /** 参考答案落盘上限（字）；提示词也按这个上限要求模型。 */
  referenceMaxChars: 600,
  /** 简历画像目标字数（通读完整简历后压成多长）。 */
  profileChars: 2000,
};

/**
 * 归一插件配置：只接受合理范围内的整数，脏值一律退回默认值。
 * @param {object} [input] - 插件 config。
 * @returns {{ referenceMaxChars: number, profileChars: number }} 生效配置。
 */
export function normalizeSettings(input = {}) {
  const src = input !== null && typeof input === 'object' ? input : {};
  const int = (value, min, max, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  };
  return {
    referenceMaxChars: int(src.referenceMaxChars, 200, 2000, DEFAULT_SETTINGS.referenceMaxChars),
    profileChars: int(src.profileChars, 600, 4000, DEFAULT_SETTINGS.profileChars),
  };
}

/** 招聘页面抓取超时。 */
const JOB_FETCH_TIMEOUT_MS = 25_000;

/** 生成前可设置的目标题量上限（超过就没有意义了）。 */
export const PLAN_TOP_MAX = 20;

/**
 * 校验“生成前设置的题量（Top）”。
 *
 * 规则：1-20 的整数；不传表示“全部题量”；必须 ≥ 所选轮次数，否则一定会缺轮次。
 * @param {unknown} value - 前端传入的 top。
 * @param {number} roundCount - 本次所选轮次数。
 * @returns {number|null} 生效题量，null 表示全部。
 */
export function normalizePlanTop(value, roundCount) {
  if (value === undefined || value === null || value === '') return null;
  const n = Math.round(Number(value));
  ensure(Number.isFinite(n), 'PLAN/TOP_INVALID', `题量（Top）必须是数字，当前为「${String(value)}」。`);
  ensure(
    n >= 1 && n <= PLAN_TOP_MAX,
    'PLAN/TOP_INVALID',
    `题量（Top）需在 1-${PLAN_TOP_MAX} 之间，当前为 ${n}。`,
  );
  ensure(
    n >= roundCount,
    'PLAN/TOP_TOO_SMALL',
    `题量（Top）不能少于所选轮次数：你选了 ${roundCount} 轮，但只要求生成 ${n} 题，会缺轮次。请把题量改成 ${roundCount} 或更多。`,
  );
  return n;
}

/** 抓取用的桌面 UA。 */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0';

/* --- 长任务进度标记：写进 state.task，界面每 1.2 秒轮询一次 --- */

/**
 * 开始一个长任务：写入 kind / 总步数 / 起始时间。
 * @param {object} state - 会话状态（会被就地修改）。
 * @param {string} kind - 任务类型（job / report / plan / optimize）。
 * @param {number} total - 总步数，0 表示未知。
 * @param {string} message - 展示给用户的当前动作。
 * @returns {number} 起始时间戳。
 */
function beginTask(state, kind, total, message) {
  const startedAt = Date.now();
  state.task = { kind, startedAt, updatedAt: startedAt, done: 0, total: total > 0 ? total : 0, message };
  state.updatedAt = startedAt;
  return startedAt;
}

/**
 * 推进一步：更新已完成步数与说明文字。
 * @param {object} state - 会话状态（会被就地修改）。
 * @param {number} done - 已完成步数。
 * @param {string} message - 展示给用户的当前动作。
 * @param {object} [extra] - 额外字段（例如 draft）。
 * @returns {void}
 */
function stepTask(state, done, message, extra) {
  const task = state.task && typeof state.task === 'object' ? state.task : { kind: 'unknown', startedAt: Date.now(), total: 0 };
  state.task = { ...task, ...(extra ?? {}), done, updatedAt: Date.now(), message };
  state.updatedAt = Date.now();
}

/**
 * 结束长任务：清掉进度标记，避免界面一直转圈。
 * @param {object} state - 会话状态（会被就地修改）。
 * @returns {void}
 */
function clearTask(state) {
  state.task = null;
  state.updatedAt = Date.now();
}

/**
 * 创建面试直通室领域服务。
 * @param {object} ctx - 插件上下文。
 * @param {{ logger?: object, version?: string }} [options] - 注入项。
 * @returns {object} 服务对象。
 */
export function createService(ctx, options = {}) {
  const logger = options.logger;
  const version = options.version ?? '0.3.0';
  let settings = normalizeSettings(options.settings);
  /** 配置写回器（由 plugin.js 用 DSH 的 configEditor 构造）；缺失时界面只读。 */
  const settingsStore = options.settingsStore;

  /**
   * 当前生效的插件配置（可公开的部分）。
   * `configurable=false` 表示这个 DSH 环境没有 configEditor，界面要把保存按钮置灰。
   */
  const publicRoomSettings = () => ({
    referenceMaxChars: settings.referenceMaxChars,
    profileChars: settings.profileChars,
    configurable: typeof settingsStore?.save === 'function',
  });
  const queues = new Map();
  let engineModule;
  let documentsModule;

  /** 延迟加载 engine（缺失时给出可读错误，而不是让整个插件加载失败）。 */
  const engine = async () => {
    if (engineModule === undefined) {
      engineModule = await import('./engine/index.js');
    }
    return engineModule;
  };

  /** 延迟加载 documents。 */
  const documents = async () => {
    if (documentsModule === undefined) {
      documentsModule = await import('./documents/index.js');
    }
    return documentsModule;
  };

  /** 保证同一会话的操作串行执行，避免并发写坏 state.json。 */
  const lock = async (key, task) => {
    const previous = queues.get(key) ?? Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    queues.set(
      key,
      previous.then(() => current).catch(() => undefined),
    );
    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      release();
      if (queues.get(key) === current) queues.delete(key);
    }
  };

  /** 正在出题的会话 → AbortController：用户点“停止生成”时用它立刻打断当前题目。 */
  const planRuns = new Map();

  /** 解析会话：cwd、preset、agent。 */
  const resolveSession = (sessionIdRaw, cwdHint) => {
    const sessionId = requireSessionId(sessionIdRaw);
    let agent;
    try {
      const agents = safeGet(ctx, 'agents');
      if (agents !== undefined && typeof agents.get === 'function') agent = agents.get(sessionId);
    } catch {
      agent = undefined;
    }

    let cwd;
    if (agent !== undefined) {
      try {
        const wd = safeGet(ctx, 'workingDirectory');
        if (wd !== undefined && typeof wd.get === 'function') {
          const recorded = wd.get(agent.session);
          if (typeof recorded === 'string' && recorded !== '') cwd = recorded;
        } else if (typeof agent.session?.header?.cwd === 'string') {
          cwd = agent.session.header.cwd;
        }
      } catch {
        /* 回退到下面的来源 */
      }
    }
    if (cwd === undefined && typeof cwdHint === 'string' && path.isAbsolute(cwdHint)) {
      try {
        // 只接受真实存在的目录，避免把产物写到任意位置
        if (statSyncIsDirectory(cwdHint)) cwd = cwdHint;
      } catch {
        /* 忽略不存在的提示路径 */
      }
    }
    if (cwd === undefined) {
      cwd = safeGet(ctx, 'workingDirectory')?.defaultDirectory ?? process.cwd();
    }

    let presetId;
    if (agent !== undefined) {
      try {
        const presets = safeGet(ctx, 'agentPresets');
        if (presets !== undefined && typeof presets.presetForSession === 'function') {
          presetId = presets.presetForSession(agent.session) ?? undefined;
        }
      } catch {
        presetId = undefined;
      }
    }

    return { sessionId, cwd, agent, presetId };
  };

  /** 读取状态（不存在则创建）。 */
  const stateOf = async (session) => {
    const { state } = await loadOrCreateState(session.cwd, session.sessionId);
    return state;
  };

  /** 保存并返回状态。 */
  const persist = (session, state) => saveState(session.cwd, session.sessionId, state);

  /**
   * 确保「候选人画像」存在：命中缓存直接返回，否则通读整份简历生成并落盘 `files/resume/profile.md`。
   *
   * 画像与简历绑定（`resumeAt` 对齐导入时间）：重新导入简历后自动失效重建。
   * 出题、评分、报告都读这份画像，而不是各截一段简历原文。
   *
   * @param {object} session - 会话（cwd / sessionId）。
   * @param {object} state - 当前状态（会被就地修改并落盘）。
   * @returns {Promise<string>} 画像正文（提示词用）。
   */
  const ensureResumeProfile = async (session, state) => {
    const resumeAt = Number(state.resume?.importedAt) || 0;
    const cached = state.resumeProfile;
    if (
      cached !== null
      && typeof cached === 'object'
      && typeof cached.text === 'string'
      && cached.text.trim() !== ''
      && Number(cached.resumeAt) === resumeAt
    ) {
      return cached.text;
    }

    const layout = ensureRoom(session.cwd, session.sessionId);
    const llm = options.getLlm();
    const mod = await engine();

    const task = state.task && state.task.kind === 'plan' ? state.task : { kind: 'plan', startedAt: Date.now(), total: 0 };
    state.task = { ...task, done: 0, updatedAt: Date.now(), message: '正在通读简历，生成候选人画像…' };
    state.updatedAt = Date.now();
    await persist(session, state).catch(() => {});

    const profile = await mod.profileResume({
      callJson: llm.callJson,
      resumeText: state.resume?.text ?? '',
      targetChars: settings.profileChars,
    });

    const markdown = [
      '# 候选人画像',
      '',
      `> 由完整简历自动生成，目标 ${profile.targetChars ?? settings.profileChars} 字；用于出题、评分与报告。`,
      profile.fallback ? '> 注意：本次画像生成失败，以下内容为简历原文截断。' : '',
      '',
      profile.summary || profile.text,
      '',
    ]
      .filter((line) => line !== null)
      .join('\n');
    const target = resolveInside(layout.resumeDir, 'profile.md');
    await writeFile(target, `${markdown.trimEnd()}\n`, 'utf8');

    state.resumeProfile = {
      text: profile.text,
      summary: profile.summary,
      highlights: Array.isArray(profile.highlights) ? profile.highlights : [],
      concerns: Array.isArray(profile.concerns) ? profile.concerns : [],
      keywords: Array.isArray(profile.keywords) ? profile.keywords : [],
      seniority: profile.seniority ?? '',
      years: profile.years ?? null,
      targetRole: profile.targetRole ?? '',
      chars: profile.chars ?? (profile.summary ?? '').length,
      targetChars: profile.targetChars ?? settings.profileChars,
      fallback: profile.fallback === true,
      path: toRelative(layout.sessionDir, target),
      resumeAt,
      createdAt: Date.now(),
    };
    state.updatedAt = Date.now();
    await persist(session, state);
    logger?.info?.(`interview-room: 已生成候选人画像（${state.resumeProfile.chars} 字）`);
    return state.resumeProfile.text;
  };

  /**
   * 追加一行解析诊断日志。
   *
   * 解析在独立 worker 里跑，正常情况几毫秒就结束；一旦某个畸形文件让进程彻底
   * 无响应，用户没法提供任何信息——这份日志至少留下「开始解析 / 解析完成 /
   * 解析失败」的时间点与文件特征，便于事后定位。
   *
   * @param {{ tempDir: string }} layout - 房间目录布局。
   * @param {string} line - 日志内容。
   */
  const appendExtractLog = (layout, line) => {
    try {
      appendFileSync(path.join(layout.tempDir, 'extract.log'), `${new Date().toISOString()} ${line}\n`, 'utf8');
    } catch {
      /* 诊断日志写不进去不影响主流程 */
    }
  };

  // ---------------------------------------------------------------------------
  // 查询
  // ---------------------------------------------------------------------------

  /** 代码版本是否与磁盘上的 package.json 不一致（说明进程还跑着旧模块）。 */
  const versionInfo = () => {
    const diskVersion = typeof options.diskVersion === 'string' ? options.diskVersion : '';
    return { version, diskVersion, stale: diskVersion !== '' && diskVersion !== version };
  };

  /** 探测：本会话是否启用了面试预设 + 语音能力。 */
  const presence = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const speech = detectSpeech(ctx);
    return {
      enabled: session.presetId === undefined ? true : session.presetId === 'interview-room',
      presetId: session.presetId ?? null,
      cwd: session.cwd,
      pluginVersion: version,
      versionInfo: versionInfo(),
      settings: publicRoomSettings(),
      speech: {
        available: speech.available,
        hint: speech.hint,
        providers: speech.providers,
        settings: publicSpeechSettings(),
      },
    };
  };

  /** 读取完整状态 + 产物清单 + 语音能力。 */
  const getState = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const state = await stateOf(session);
    const files = await listRoomFiles(session.cwd, session.sessionId);
    const speech = detectSpeech(ctx);
    return {
      state,
      files,
      progress: progressOf(state),
      pluginVersion: version,
      versionInfo: versionInfo(),
      settings: publicRoomSettings(),
      speech: {
        available: speech.available,
        hint: speech.hint,
        providers: speech.providers,
        settings: publicSpeechSettings(),
      },
      layout: {
        root: roomLayout(session.cwd, session.sessionId).sessionDir,
        relative: `.interview-room/sessions/${session.sessionId}`,
      },
    };
  };

  // ---------------------------------------------------------------------------
  // 步骤 1：简历导入
  // ---------------------------------------------------------------------------

  /**
   * 导入简历：保存原件 → 抽取文本 → 记录状态。
   * @param {{ sessionId: string, cwd?: string, name: string, mime?: string, dataBase64: string }} input - 上传内容。
   * @returns {Promise<{ resume: object, state: object }>} 结果。
   */
  const importResume = async (input) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const name = safeFileName(input?.name ?? '', '简历');
    const ext = extensionOf(name);
    ensure(RESUME_EXTENSIONS.includes(ext), 'RESUME/UNSUPPORTED', `不支持的文件格式 .${ext || '未知'}，请上传 PDF、Word(docx)、TXT 或 Markdown`, {
      details: { allowed: RESUME_EXTENSIONS },
    });
    const rawBytes = input?.bytes;
    const bytes = rawBytes instanceof Uint8Array ? Buffer.from(rawBytes) : decodeBase64(input?.dataBase64);
    ensure(bytes.byteLength > 0, 'RESUME/EMPTY', '上传的简历是空文件');
    ensure(bytes.byteLength <= MAX_RESUME_BYTES, 'RESUME/TOO_LARGE', `简历文件超过 ${Math.round(MAX_RESUME_BYTES / 1024 / 1024)}MB 上限`, {
      status: 413,
    });

    const docs = await documents();
    /* 代码已更新但进程还跑着旧模块时，`extractTextSafe` 不存在——此时宁可给出
       明确提示，也不要在主线程里退回旧的正则解析（历史上那会卡死整个 GUI）。 */
    if (typeof docs.extractTextSafe !== 'function') {
      throw new InterviewRoomError(
        'RESUME/STALE_CODE',
        `插件代码已更新（磁盘版本 ${versionInfo().diskVersion || '未知'}，当前进程运行 ${version}），但进程还没加载新代码。请完全退出 DSH 再重新打开，然后重试导入。`,
        { status: 503 },
      );
    }
    const preLayout = ensureRoom(session.cwd, session.sessionId);
    const startedAt = Date.now();
    appendExtractLog(preLayout, `start name=${name} ext=${ext} bytes=${bytes.byteLength} version=${version}`);
    let extracted;
    try {
      /* 解析放在 worker 里跑：畸形 PDF/DOCX 再也不会卡住宿主事件循环（此前会让 GUI 整体假死）。 */
      extracted = await docs.extractTextSafe({ name, ext, bytes });
      appendExtractLog(preLayout, `done chars=${String(extracted?.text ?? '').length} ms=${Date.now() - startedAt}`);
    } catch (error) {
      appendExtractLog(preLayout, `fail code=${error?.code ?? ''} ms=${Date.now() - startedAt} msg=${messageOf(error)}`);
      throw error;
    }
    const text = String(extracted?.text ?? '').trim();
    ensure(text !== '', 'RESUME/EMPTY_TEXT', '没有从简历里读出文字内容；如果是扫描件或图片型 PDF，请改传 Word 或直接把简历文本粘贴进来');

    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const layout = ensureRoom(session.cwd, session.sessionId);
      const state = await stateOf(session);
      /* 重新导入时先清掉旧简历文件，避免目录里堆着多份简历。
         先清状态再落盘：即使写盘失败，也不会留下“状态指向旧文件”的错觉。 */
      const previousPath = state.resume?.path;
      if (typeof previousPath === 'string' && previousPath !== '') {
        try {
          const absolute = resolveInside(layout.sessionDir, previousPath);
          if (absolute !== resolveInside(layout.resumeDir, name)) await rm(absolute, { force: true });
        } catch {
          /* 旧文件不存在或路径非法：忽略即可 */
        }
      }
      const target = resolveInside(layout.resumeDir, name);
      await writeFile(target, bytes);
      state.resume = {
        name,
        ext,
        path: toRelative(layout.sessionDir, target),
        text,
        chars: text.length,
        bytes: bytes.byteLength,
        meta: extracted?.meta ?? null,
        importedAt: Date.now(),
      };
      // 简历变了，基于旧简历的出题与作答全部失效。
      state.plan = null;
      state.active = null;
      state.answers = {};
      state.report = null;
      state.optimized = null;
      /* 画像同样失效：下次出题会按新简历重新生成，旧 profile.md 一并清掉。 */
      const previousProfile = typeof state.resumeProfile?.path === 'string' ? state.resumeProfile.path : '';
      state.resumeProfile = null;
      if (previousProfile !== '') {
        try {
          await rm(resolveInside(layout.sessionDir, previousProfile), { force: true });
        } catch {
          /* 旧画像不存在或路径非法：忽略 */
        }
      }
      state.stage = stageFromState(state);
      const saved = await persist(session, state);
      logger?.info?.(`interview-room: 已导入简历：${name}（${text.length} 字）`);
      return { resume: saved.resume, state: saved };
    });
  };

  // ---------------------------------------------------------------------------
  // 步骤 2：岗位链接
  // ---------------------------------------------------------------------------

  /**
   * 记录岗位：抓取或接收 JD 文本 → 模型分析岗位画像。
   * @param {{ sessionId: string, cwd?: string, url?: string, text?: string }} input - 岗位信息。
   * @returns {Promise<{ job: object, state: object }>} 结果。
   */
  const setJob = async (input) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const url = typeof input?.url === 'string' ? input.url.trim() : '';
    const pasted = typeof input?.text === 'string' ? input.text.trim() : '';
    ensure(url !== '' || pasted !== '', 'JOB/EMPTY', '请提供岗位链接，或直接把岗位 JD 文本粘贴进来');
    if (url !== '') ensure(/^https?:\/\//i.test(url), 'JOB/INVALID_URL', '岗位链接必须以 http:// 或 https:// 开头');

    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      /* 先完成抓取与模型分析，成功后再替换旧岗位；失败时保留用户已有的面试进度。 */
      const willFetch = pasted === '' && url !== '';
      const totalSteps = willFetch ? 3 : 2;
      beginTask(state, 'job', totalSteps, willFetch ? '正在读取岗位页面…' : '正在解析岗位画像…');
      await persist(session, state).catch(() => {});
      try {
        let jdText = pasted;
        let fetchNote;
        if (willFetch) {
          const fetched = await fetchJobPage(ctx, url);
          jdText = fetched.text;
          fetchNote = fetched.note;
          ensure(
            jdText.replace(/\s+/g, '').length >= 60,
            'JOB/FETCH_EMPTY',
            '没能从这个链接里读到岗位描述（招聘网站常有反爬或需要登录）。请打开链接把 JD 文本复制到下面的输入框。',
            { details: { url, note: fetchNote } },
          );
          stepTask(state, 1, '正在解析岗位画像…');
          await persist(session, state).catch(() => {});
        }
        const trimmedJd = jdText.slice(0, 40_000);
        const llm = options.getLlm();
        const mod = await engine();
        const analysis = await mod.analyzeJob({
          callJson: llm.callJson,
          resumeText: state.resume?.text ?? '',
          jdText: trimmedJd,
          url,
        });
        stepTask(state, willFetch ? 2 : 1, '正在保存岗位画像…', {
          detail: {
            role: String(analysis?.role ?? ''),
            mustHave: Array.isArray(analysis?.mustHave) ? analysis.mustHave.length : 0,
          },
        });
        await persist(session, state).catch(() => {});

        state.job = {
          url,
          title: analysis?.role || '',
          company: analysis?.company || '',
          jdText: trimmedJd,
          analysis,
          fetchedAt: Date.now(),
          note: fetchNote ?? null,
        };
        state.rounds = [];
        state.plan = null;
        state.active = null;
        state.answers = {};
        state.report = null;
        state.optimized = null;
        clearTask(state);
        state.stage = stageFromState(state);
        const saved = await persist(session, state);
        return { job: saved.job, state: saved };
      } catch (error) {
        /* 失败也要清掉进度，界面才会显示错误而不是一直转圈。 */
        clearTask(state);
        await persist(session, state).catch(() => {});
        throw error;
      }
    });
  };

  // ---------------------------------------------------------------------------
  // 步骤 3：面试轮次 + 出题
  // ---------------------------------------------------------------------------

  /**
   * 设置面试轮次（多选 1/2/3）。
   * @param {{ sessionId: string, cwd?: string, rounds: number[] }} input - 轮次。
   * @returns {Promise<{ rounds: number[], state: object, planReset: boolean }>} 结果。
   */
  const setRounds = async (input) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const raw = Array.isArray(input?.rounds) ? input.rounds : [];
    const rounds = [...new Set(raw.map((value) => Number(value)).filter((value) => value === 1 || value === 2 || value === 3))].sort(
      (a, b) => a - b,
    );
    ensure(rounds.length > 0, 'ROUNDS/EMPTY', '请至少选择一个面试轮次');
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      const changed = JSON.stringify(state.rounds ?? []) !== JSON.stringify(rounds);
      const planReset = changed && state.plan !== null;
      state.rounds = rounds;
      if (changed) {
        state.plan = null;
        state.active = null;
        state.answers = {};
        state.report = null;
        state.optimized = null;
      }
      state.stage = stageFromState(state);
      const saved = await persist(session, state);
      return { rounds: saved.rounds, state: saved, planReset };
    });
  };

  /**
   * 生成整套面试题：逐题生成、逐题落盘，并把进度写进 state.task 供界面轮询显示。
   *
   * - `top`：生成前设定的目标题量（1-20，必须 ≥ 所选轮次数）；不传则按职级/JD 复杂度自动算。
   * - 生成过程中可被 `stopPlan` 打断：保留已生成的题，未生成的题直接作废、不参与评分。
   * @param {{ sessionId: string, cwd?: string, rounds?: number[], top?: number }} input - 会话、轮次与题量。
   * @returns {Promise<{ plan: object, state: object, modelUsed: object, stopped: boolean }>} 结果。
   */
  const planInterview = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const lockKey = `${session.cwd}::${session.sessionId}`;
    /* 同一会话已有生成任务时先停掉旧的，避免两套题目互相覆盖。 */
    const previousRun = planRuns.get(lockKey);
    if (previousRun) previousRun.abort();
    const controller = new AbortController();
    planRuns.set(lockKey, controller);

    try {
      return await lock(lockKey, async () => {
        const state = await stateOf(session);
        ensure(state.resume !== null, 'PLAN/NO_RESUME', '请先导入简历，再生成面试题');
        ensure(state.job !== null, 'PLAN/NO_JOB', '请先填写岗位链接或粘贴岗位 JD');
        const requested = Array.isArray(input?.rounds)
          ? [...new Set(input.rounds.map((value) => Number(value)).filter((value) => value === 1 || value === 2 || value === 3))].sort(
              (left, right) => left - right,
            )
          : [];
        const rounds = requested.length > 0
          ? requested
          : Array.isArray(state.rounds) && state.rounds.length > 0
            ? state.rounds
            : [1];
        const top = normalizePlanTop(input?.top, rounds.length);
        const llm = options.getLlm();
        const mod = await engine();
        const startedAt = Date.now();

        /* 第 0 步：通读整份简历生成画像（有缓存则跳过）。
           出题读的是画像而不是简历前 1600 字，模型才能看到候选人全貌。 */
        state.task = { kind: 'plan', startedAt, updatedAt: startedAt, done: 0, total: 0, message: '正在通读简历，生成候选人画像…' };
        state.updatedAt = startedAt;
        await persist(session, state).catch(() => {});
        let resumeProfile;
        try {
          resumeProfile = await ensureResumeProfile(session, state);
        } catch (error) {
          clearTask(state);
          await persist(session, state).catch(() => {});
          throw error;
        }

        /* 先把「正在出题」写盘：界面刷新后也能看到进度，而不是一片空白。 */
        state.plan = {
          createdAt: startedAt,
          total: 0,
          maxSelectable: 0,
          rounds,
          top,
          failedRounds: [],
          questions: [],
          inProgress: true,
        };
        state.task = { kind: 'plan', startedAt, updatedAt: startedAt, done: 0, total: top ?? 0, message: '正在准备出题…' };
        state.updatedAt = startedAt;
        await persist(session, state);

        const onProgress = async (event = {}) => {
          const phase = String(event.phase ?? '');
          if (phase === 'start') {
            state.task = {
              ...state.task,
              round: event.round,
              index: Number(event.index) + 1,
              count: event.count,
              total: top ?? event.total,
              done: event.done ?? 0,
              updatedAt: Date.now(),
              message: `第 ${event.round} 轮 · 第 ${Number(event.index) + 1}/${event.count} 题`,
            };
          } else if (phase === 'question' && event.question) {
            /* 每生成一题立即并入状态并落盘：即使随后超时/被停止，已生成的题也不会丢。 */
            const questions = normalizeQuestions([...(state.plan?.questions ?? []), event.question]);
            state.plan = { ...(state.plan ?? {}), questions, total: questions.length, maxSelectable: questions.length };
            state.task = {
              ...state.task,
              done: Number(event.done) || questions.length,
              total: top ?? event.total ?? state.task?.total,
              updatedAt: Date.now(),
              message: `已生成 ${questions.length} 题${top ? `（目标 ${top} 题）` : ''}`,
            };
          } else if (phase === 'fail') {
            state.task = {
              ...state.task,
              round: event.round,
              index: Number(event.index) + 1,
              count: event.count,
              updatedAt: Date.now(),
              message: `第 ${event.round} 轮第 ${Number(event.index) + 1} 题生成失败，已跳过`,
            };
          } else if (phase === 'stop') {
            state.plan = { ...(state.plan ?? {}), inProgress: false };
            state.task = {
              ...state.task,
              updatedAt: Date.now(),
              message: `已停止生成，保留已生成的 ${Number(event.done) || 0} 题`,
            };
          } else {
            return;
          }
          state.updatedAt = Date.now();
          await persist(session, state);
        };

        let planned;
        try {
          planned = await mod.planQuestions({
            callJson: llm.callJson,
            resumeText: state.resume.text,
            resumeProfile,
            job: state.job,
            rounds,
            top,
            signal: controller.signal,
            referenceMaxChars: settings.referenceMaxChars,
            onProgress,
          });
        } catch (error) {
          /* 整轮都失败时清掉进度标记，界面才能正常显示错误而不是一直转圈；已落盘的部分题目保留。 */
          state.task = null;
          if (state.plan) state.plan = { ...state.plan, inProgress: false };
          state.updatedAt = Date.now();
          await persist(session, state).catch(() => {});
          throw error;
        }
        const stopped = Boolean(planned?.stopped);
        const questions = normalizeQuestions(planned?.questions);
        const failedRounds = Array.isArray(planned?.failedRounds) ? planned.failedRounds.filter((value) => value === 1 || value === 2 || value === 3) : [];
        /* 部分轮次失败但已有题目时照常落库，用户可以先开始面试，之后再补生成缺的轮次。 */
        ensure(
          questions.length >= (stopped || failedRounds.length > 0 ? 1 : 3),
          'PLAN/TOO_FEW',
          stopped ? '已停止生成，但一道题都没生成出来；请重新生成，或等一道题生成后再停止。' : '模型生成的题目太少，请重试一次',
        );
        state.rounds = rounds;
        state.plan = {
          createdAt: Date.now(),
          total: questions.length,
          maxSelectable: questions.length,
          rounds,
          top,
          stopped,
          failedRounds,
          questions,
          inProgress: false,
        };
        state.active = null;
        state.answers = {};
        state.report = null;
        state.optimized = null;
        state.task = null;
        state.stage = stageFromState(state);
        const saved = await persist(session, state);
        /* 回传本次生成真正使用的模型，界面上可以直接核对“切换是否生效”。 */
        let modelUsed = null;
        try {
          const selected = options.getLlm().selection();
          modelUsed = { provider: String(selected.provider ?? ''), model: String(selected.model ?? '') };
        } catch {
          modelUsed = null;
        }
        return { plan: saved.plan, state: saved, modelUsed, failedRounds, stopped };
      });
    } finally {
      if (planRuns.get(lockKey) === controller) planRuns.delete(lockKey);
    }
  };

  /**
   * 停止正在进行的出题：立刻打断当前这题（不必等 90 秒超时），已生成的题原样保留。
   * @param {{ sessionId: string, cwd?: string }} input - 会话。
   * @returns {Promise<{ stopped: boolean, state: object, progress: object }>} 结果。
   */
  const stopPlan = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const lockKey = `${session.cwd}::${session.sessionId}`;
    const controller = planRuns.get(lockKey);
    if (controller) controller.abort();
    const state = await stateOf(session);
    return { stopped: Boolean(controller), state, progress: progressOf(state) };
  };

  /**
   * 开始面试：全部作答或相关度 Top N。
   * @param {{ sessionId: string, cwd?: string, mode?: 'all'|'top', n?: number }} input - 选择。
   * @returns {Promise<{ active: object, state: object, progress: object }>} 结果。
   */
  const startInterview = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const lockKey = `${session.cwd}::${session.sessionId}`;
    /* 生成中直接点“开始面试”= 停止生成：先打断当前题目，等这道题收尾后立刻进入面试。 */
    const runningPlan = planRuns.get(lockKey);
    if (runningPlan) runningPlan.abort();
    return lock(lockKey, async () => {
      const state = await stateOf(session);
      ensure(state.plan !== null && Array.isArray(state.plan.questions) && state.plan.questions.length > 0, 'START/NO_PLAN', '还没有生成面试题，请先生成题目');
      const total = state.plan.questions.length;
      const mode = input?.mode === 'top' ? 'top' : 'all';
      let count = total;
      if (mode === 'top') {
        const requested = Number(input?.n);
        count = Number.isFinite(requested) ? Math.max(1, Math.min(total, Math.round(requested))) : Math.min(total, 5);
      }
      const questionIds = state.plan.questions.slice(0, count).map((question) => question.id);
      state.active = { startedAt: Date.now(), mode, questionIds };
      state.answers = {};
      state.report = null;
      state.optimized = null;
      advanceStage(state, 'interviewing');
      const saved = await persist(session, state);
      return { active: saved.active, state: saved, progress: progressOf(saved) };
    });
  };

  /**
   * 提交单题作答并即时评分。
   * @param {{ sessionId: string, cwd?: string, questionId: string, text: string, input?: 'text'|'voice' }} input - 作答。
   * @returns {Promise<{ answer: object, state: object, progress: object }>} 结果。
   */
  const submitAnswer = async (input) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const questionId = typeof input?.questionId === 'string' ? input.questionId : '';
    const text = typeof input?.text === 'string' ? input.text.trim() : '';
    ensure(questionId !== '', 'ANSWER/NO_QUESTION', '缺少题目编号');
    ensure(text !== '', 'ANSWER/EMPTY', '答案不能为空');
    ensure(text.length <= 8000, 'ANSWER/TOO_LONG', '单题答案请控制在 8000 字以内');

    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      ensure(state.plan !== null, 'ANSWER/NO_PLAN', '还没有生成面试题');
      const activeIds = Array.isArray(state.active?.questionIds) ? state.active.questionIds : [];
      ensure(activeIds.includes(questionId), 'ANSWER/NOT_ACTIVE', '这道题不在本次面试范围内');
      const question = state.plan.questions.find((item) => item.id === questionId);
      ensure(question !== undefined, 'ANSWER/NO_QUESTION', '找不到这道题，请重新生成题目');
      ensure(state.resume !== null, 'ANSWER/NO_RESUME', '缺少简历信息，无法评分');

      const llm = options.getLlm();
      const mod = await engine();
      /* 评分读候选人画像（与出题同一份），而不是截一段简历原文。 */
      const resumeProfile = state.resumeProfile?.text ?? '';
      const score = await mod.scoreAnswer({
        callJson: llm.callJson,
        resumeText: state.resume.text,
        resumeProfile,
        job: state.job,
        question,
        answer: text,
        round: question.round,
        referenceMaxChars: settings.referenceMaxChars,
      });

      state.answers[questionId] = {
        text,
        at: Date.now(),
        input: input?.input === 'voice' ? 'voice' : 'text',
        score: normalizeScore(score),
      };
      const progress = progressOf(state);
      if (progress.remaining === 0) advanceStage(state, 'scored');
      const saved = await persist(session, state);
      return { answer: saved.answers[questionId], state: saved, progress };
    });
  };

  /**
   * 一次性提交本次面试里所有已作答的题目并逐题评分。
   *
   * 逐题提交容易漏题：用户可能只点了最后一题的「提交」，其余作答就停在草稿里，
   * 生成报告时按「未作答」处理。这里把界面上所有非空答案一起收上来评分。
   *
   * @param {{ sessionId: string, cwd?: string, answers?: Record<string, string> }} input - 会话与答案表。
   * @returns {Promise<{ scored: string[], failed: object[], skipped: string[], state: object, progress: object }>} 结果。
   */
  const submitAllAnswers = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const provided = input?.answers !== null && typeof input?.answers === 'object' ? input.answers : {};
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      ensure(state.plan !== null, 'ANSWER/NO_PLAN', '还没有生成面试题');
      ensure(state.resume !== null, 'ANSWER/NO_RESUME', '缺少简历信息，无法评分');
      const activeIds = Array.isArray(state.active?.questionIds) ? state.active.questionIds : [];
      const pool = activeIds.length > 0 ? activeIds : state.plan.questions.map((question) => question.id);

      const llm = options.getLlm();
      const mod = await engine();
      const scored = [];
      const skipped = [];
      const failed = [];

      for (const questionId of pool) {
        const fresh = typeof provided[questionId] === 'string' ? provided[questionId].trim() : '';
        const existing = state.answers[questionId];
        const text = fresh !== '' ? fresh : (typeof existing?.text === 'string' ? existing.text.trim() : '');
        if (text === '') {
          skipped.push(questionId);
          continue;
        }
        /* 已经评过且答案没改：不重复调模型，省时间也省 token。 */
        if (existing !== undefined && existing.score !== null && existing.score !== undefined
          && text === String(existing.text ?? '').trim()) {
          scored.push(questionId);
          continue;
        }
        const question = state.plan.questions.find((item) => item.id === questionId);
        if (question === undefined) {
          skipped.push(questionId);
          continue;
        }
        try {
          const score = await mod.scoreAnswer({
            callJson: llm.callJson,
            resumeText: state.resume.text,
            resumeProfile: state.resumeProfile?.text ?? '',
            job: state.job,
            question,
            answer: text,
            round: question.round,
            referenceMaxChars: settings.referenceMaxChars,
          });
          state.answers[questionId] = {
            text,
            at: Date.now(),
            input: existing?.input === 'voice' ? 'voice' : 'text',
            score: normalizeScore(score),
          };
          scored.push(questionId);
        } catch (error) {
          failed.push({ questionId, message: messageOf(error) });
          /* 失败也要把答案留下，用户改完答案可以再点一次「全部提交」。 */
          state.answers[questionId] = {
            text,
            at: Date.now(),
            input: existing?.input === 'voice' ? 'voice' : 'text',
            score: existing?.score ?? null,
          };
        }
      }

      ensure(scored.length > 0, 'ANSWER/EMPTY', failed.length > 0
        ? `全部提交失败：${failed[0].message}`
        : '本次面试还没有任何作答内容，请先作答再提交');
      const progress = progressOf(state);
      if (progress.remaining === 0) advanceStage(state, 'scored');
      const saved = await persist(session, state);
      return { scored, failed, skipped, state: saved, progress };
    });
  };

  // ---------------------------------------------------------------------------
  // 步骤 4：评分报告
  // ---------------------------------------------------------------------------

  /**
   * 生成评分报告并导出 md/html/pdf。
   * @param {{ sessionId: string, cwd?: string }} input - 会话。
   * @returns {Promise<{ report: object, state: object, files: object }>} 结果。
   */
  const buildReport = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      ensure(state.plan !== null, 'REPORT/NO_PLAN', '还没有面试题目');
      const answered = Object.keys(state.answers ?? {});
      ensure(answered.length > 0, 'REPORT/NO_ANSWERS', '还没有作答记录，先完成至少一道题再生成报告');

      /* 报告一共有 5 个可感知的阶段，进度写进 state.task 供界面轮询显示。 */
      beginTask(state, 'report', 5, '正在汇总答题记录…');
      await persist(session, state).catch(() => {});

      try {
        const llm = options.getLlm();
        const layout = ensureRoom(session.cwd, session.sessionId);
        /* 重新生成：先清空上一版报告（含导出文件），生成失败也不留下“新旧混合”的状态。 */
        if (state.report !== null) {
          state.report = null;
          await persist(session, state);
        }
        for (const file of ['report.md', 'report.html', 'report.pdf']) {
          try {
            await rm(resolveInside(layout.reportsDir, file), { force: true });
          } catch {
            /* 文件本来不存在 */
          }
        }
        const mod = await engine();
        stepTask(state, 1, '正在让模型生成总评与建议…');
        await persist(session, state).catch(() => {});
        const raw = await mod.buildReport({ callJson: llm.callJson, state });
        const report = normalizeReport(raw, state);
        state.report = { ...report, createdAt: Date.now() };

        stepTask(state, 2, '正在生成报告文件…');
        await persist(session, state).catch(() => {});
        const markdown = buildReportMarkdown(state);
        const html = buildReportHtml(state);
        const mdPath = resolveInside(layout.reportsDir, 'report.md');
        const htmlPath = resolveInside(layout.reportsDir, 'report.html');
        await writeFile(mdPath, markdown, 'utf8');
        await writeFile(htmlPath, html, 'utf8');
        const files = {
          md: toRelative(layout.sessionDir, mdPath),
          html: toRelative(layout.sessionDir, htmlPath),
        };
        stepTask(state, 3, '正在导出 PDF…');
        await persist(session, state).catch(() => {});
        try {
          const docs = await documents();
          const pdfPath = resolveInside(layout.reportsDir, 'report.pdf');
          await docs.renderHtmlToPdf({ html, outPath: pdfPath });
          files.pdf = toRelative(layout.sessionDir, pdfPath);
        } catch (error) {
          logger?.warn?.(`interview-room: PDF 导出失败：${messageOf(error)}`);
          files.pdfError = messageOf(error);
        }
        state.report.files = files;
        advanceStage(state, 'scored');
        stepTask(state, 4, '正在保存历史快照…');
        clearTask(state);
        const saved = await persist(session, state);
        /* 自动归档：报告落盘后即保存一份历史快照，方便纵向对比。 */
        try {
          const meta = await archiveInto(session, saved, null);
          saved.archiveId = meta.id;
          await persist(session, saved);
        } catch (error) {
          logger?.warn?.(`interview-room: 自动归档失败：${messageOf(error)}`);
        }
        return { report: saved.report, state: saved, files };
      } catch (error) {
        /* 失败也要清掉进度，界面才会显示错误而不是一直转圈。 */
        clearTask(state);
        await persist(session, state).catch(() => {});
        throw error;
      }
    });
  };

  // ---------------------------------------------------------------------------
  // 步骤 5：简历优化
  // ---------------------------------------------------------------------------

  /**
   * 依据评分报告优化简历，输出与原格式一致的文件 + 对比报告。
   * @param {{ sessionId: string, cwd?: string }} input - 会话。
   * @returns {Promise<{ optimized: object, state: object }>} 结果。
   */
  const optimizeResume = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      ensure(state.resume !== null, 'OPTIMIZE/NO_RESUME', '请先导入简历');
      ensure(state.report !== null, 'OPTIMIZE/NO_REPORT', '请先生成面试评分报告，简历优化需要结合报告');

      const llm = options.getLlm();
      const mod = await engine();

      /* 优化是「头部信息 + 逐板块」多次调用：把每段进度写进 state.task，界面轮询即可显示。 */
      const startedAt = Date.now();
      state.task = { kind: 'optimize', startedAt, updatedAt: startedAt, done: 0, total: 0, message: '正在拆分简历板块…' };
      state.updatedAt = startedAt;
      await persist(session, state);

      const onProgress = async (event = {}) => {
        const phase = String(event.phase ?? '');
        if (phase === 'header:start') {
          state.task = { ...state.task, total: event.total, updatedAt: Date.now(), message: '正在提取姓名与联系方式…' };
        } else if (phase === 'header') {
          state.task = {
            ...state.task,
            done: Number(event.done) || 1,
            total: event.total,
            updatedAt: Date.now(),
            message: '开始逐段改写简历…',
            draft: {
              name: String(event.header?.name ?? ''),
              title: String(event.header?.title ?? ''),
              contact: Array.isArray(event.header?.contact) ? event.header.contact : [],
              sections: [],
            },
          };
        } else if (phase === 'section:start') {
          state.task = {
            ...state.task,
            index: Number(event.index) + 1,
            heading: String(event.heading ?? ''),
            updatedAt: Date.now(),
            message: `正在改写「${String(event.heading ?? '简历正文')}」…`,
          };
        } else if (phase === 'section') {
          const sections = Array.isArray(event.sections) ? event.sections : [];
          const totalSections = Math.max(1, Number(event.total) - 1);
          state.task = {
            ...state.task,
            done: Number(event.done) || sections.length,
            total: event.total,
            updatedAt: Date.now(),
            message: `已改写 ${sections.length}/${totalSections} 段`,
            draft: { ...(state.task?.draft ?? {}), sections },
          };
        } else if (phase === 'section:fail') {
          state.task = {
            ...state.task,
            updatedAt: Date.now(),
            message: `「${String(event.heading ?? '简历正文')}」改写失败，保留原文`,
          };
        } else {
          return;
        }
        state.updatedAt = Date.now();
        await persist(session, state);
      };

      let raw;
      try {
        raw = await mod.optimizeResume({
          callJson: llm.callJson,
          resumeText: state.resume.text,
          job: state.job,
          report: state.report,
          onProgress,
        });
      } catch (error) {
        /* 失败时清掉进度标记，避免界面永远停在“正在改写…”。 */
        state.task = null;
        state.updatedAt = Date.now();
        await persist(session, state).catch(() => {});
        throw error;
      }
      const doc = normalizeDoc(raw?.doc, state.resume);
      const changes = Array.isArray(raw?.changes)
        ? raw.changes
            .filter((item) => item !== null && typeof item === 'object')
            .map((item) => ({
              section: String(item.section ?? ''),
              before: String(item.before ?? ''),
              after: String(item.after ?? ''),
              reason: String(item.reason ?? ''),
            }))
            .slice(0, 40)
        : [];
      const summary = typeof raw?.summary === 'string' ? raw.summary : '';

      const layout = ensureRoom(session.cwd, session.sessionId);
      /* 重新优化：先清掉上一版优化稿与对比文件，避免新旧文件混在一起。 */
      if (state.optimized !== null) {
        state.optimized = null;
        await persist(session, state);
      }
      for (const dir of [layout.optimizedDir, layout.compareDir]) {
        try {
          const entries = await readdir(dir);
          for (const entry of entries) await rm(path.join(dir, entry), { recursive: true, force: true });
        } catch {
          /* 目录为空或不存在 */
        }
      }
      const docs = await documents();
      const format = outputFormatFor(state.resume.ext);
      const originalBase = path.basename(state.resume.name, path.extname(state.resume.name)) || '简历';
      const baseName = `优化版-${safeFileName(originalBase, '简历')}`;
      const written = await docs.writeResume({ format, dir: layout.optimizedDir, baseName, doc });

      const compareMarkdown = docs.buildCompareMarkdown({
        title: `简历优化对比 · ${state.job?.analysis?.role ?? ''}`,
        changes,
        summary,
      });
      const compareHtml = docs.buildCompareHtml({
        title: `简历优化对比 · ${state.job?.analysis?.role ?? ''}`,
        changes,
        summary,
      });
      const compareMdPath = resolveInside(layout.compareDir, 'compare.md');
      const compareHtmlPath = resolveInside(layout.compareDir, 'compare.html');
      await writeFile(compareMdPath, compareMarkdown, 'utf8');
      await writeFile(compareHtmlPath, compareHtml, 'utf8');
      const compare = {
        md: toRelative(layout.sessionDir, compareMdPath),
        html: toRelative(layout.sessionDir, compareHtmlPath),
      };
      try {
        const comparePdfPath = resolveInside(layout.compareDir, 'compare.pdf');
        await docs.renderHtmlToPdf({ html: compareHtml, outPath: comparePdfPath });
        compare.pdf = toRelative(layout.sessionDir, comparePdfPath);
      } catch (error) {
        logger?.warn?.(`interview-room: 对比报告 PDF 导出失败：${messageOf(error)}`);
        compare.pdfError = messageOf(error);
      }

      state.optimized = {
        createdAt: Date.now(),
        format: written?.format ?? format,
        file: toRelative(layout.sessionDir, written?.path ?? resolveInside(layout.optimizedDir, `${baseName}.${format}`)),
        compare,
        changes,
        summary,
        sourceName: state.resume.name,
      };
      state.task = null;
      advanceStage(state, 'optimized');
      const saved = await persist(session, state);
      try {
        const meta = await archiveInto(session, saved, saved.archiveId);
        saved.archiveId = meta.id;
        await persist(session, saved);
      } catch (error) {
        logger?.warn?.(`interview-room: 优化后归档失败：${messageOf(error)}`);
      }
      return { optimized: saved.optimized, state: saved, files: saved.report?.files ?? null };
    });
  };

  // ---------------------------------------------------------------------------
  // 语音 / 下载 / 重置
  // ---------------------------------------------------------------------------

  /** 语音能力探测。 */
  const speechCapability = async (input = {}) => {
    resolveSession(input.sessionId, input.cwd);
    const speech = detectSpeech(ctx);
    return { ...speech, settings: publicSpeechSettings() };
  };

  /** 读取语音设置（默认关闭，不含明文 key）。 */
  const speechSettings = async () => publicSpeechSettings();

  /** 保存语音设置：启用时才要求 baseUrl + model。 */
  const saveSpeechSettings = async (input = {}) => {
    const patch = input.settings ?? input;
    const saved = writeSpeechSettings({
      enabled: patch.enabled,
      baseUrl: patch.baseUrl,
      apiKey: patch.apiKey,
      model: patch.model,
    });
    return { settings: saved, speech: detectSpeech(ctx) };
  };

  /** 测试语音服务连通性（可带未保存的临时配置）。 */
  const testSpeech = async (input = {}) => testSpeechSettings(input.settings ?? input);

  /**
   * 保存插件配置（参考答案上限 / 画像字数）。
   *
   * 值写回 profile 的配置补丁层（DSH 的 configEditor），因此别人安装插件后
   * 不需要改源码；写入后 DSH 会重启插件，`apply` 会带着新值重新装配服务。
   * @param {{ settings?: object, referenceMaxChars?: number, profileChars?: number }} [input] - 新配置。
   * @returns {Promise<{ settings: object, restarting: boolean }>} 生效中的配置。
   */
  const saveRoomSettings = async (input = {}) => {
    const patch = input && typeof input.settings === 'object' && input.settings !== null ? input.settings : input;
    const next = normalizeSettings({ ...settings, ...(patch && typeof patch === 'object' ? patch : {}) });
    ensure(
      settingsStore !== undefined && typeof settingsStore.save === 'function',
      'SETTINGS/UNAVAILABLE',
      '这个 DSH 环境不支持在界面里保存插件配置，请改 profile 的 cordis.patch.yml 中 interview-room 的 config。',
      { status: 503 },
    );
    try {
      await settingsStore.save({ referenceMaxChars: next.referenceMaxChars, profileChars: next.profileChars });
    } catch (error) {
      ensure(false, 'SETTINGS/REJECTED', `配置没有保存成功：${error?.message ?? error}`, { status: 400 });
    }
    settings = next;
    return { settings: publicRoomSettings(), restarting: true };
  };

  /**
   * 当前模型 + 可切换的模型清单。
   * 数据来自宿主 `llm` 服务与 `agentDefaultModel`（即 DSH 里选择的默认模型）。
   */
  const modelInfo = async (input = {}) => {
    resolveSession(input.sessionId, input.cwd);
    const llmService = ctx.get('llm');
    ensure(llmService !== undefined, 'MODEL/UNAVAILABLE', '当前未连接模型服务', { status: 503 });
    const selection = options.getLlm().selection();
    const providers = [];
    const listProviders = typeof llmService.listProviders === 'function' ? llmService.listProviders() : [];
    for (const provider of Array.isArray(listProviders) ? listProviders : []) {
      const id = String(provider?.id ?? provider?.name ?? '');
      if (!id) continue;
      let models = [];
      try {
        const listed = typeof llmService.listModels === 'function' ? await llmService.listModels(id) : [];
        models = (Array.isArray(listed) ? listed : []).map((entry) => ({
          id: String(entry?.id ?? entry?.model ?? ''),
          name: String(entry?.name ?? entry?.displayName ?? entry?.id ?? ''),
        })).filter((entry) => entry.id !== '');
      } catch {
        models = [];
      }
      providers.push({ id, name: String(provider?.name ?? id), models });
    }
    return {
      current: { provider: String(selection?.provider ?? ''), model: String(selection?.model ?? '') },
      providers,
    };
  };

  /** 切换模型：校验提供方与模型确实存在，保存后回传真正生效的选择。 */
  const saveModel = async (input = {}) => {
    const provider = typeof input?.provider === 'string' ? input.provider.trim() : '';
    const model = typeof input?.model === 'string' ? input.model.trim() : '';
    ensure(provider !== '' && model !== '', 'MODEL/INVALID', '请选择要使用的模型');
    const llm = options.getLlm();
    ensure(typeof llm.setModel === 'function', 'MODEL/UNAVAILABLE', '当前环境不支持切换模型', { status: 503 });

    const llmService = ctx.get('llm');
    if (llmService !== undefined && typeof llmService.listProviders === 'function') {
      const providers = llmService.listProviders();
      const ids = (Array.isArray(providers) ? providers : []).map((item) => String(item?.id ?? ''));
      ensure(ids.includes(provider), 'MODEL/UNKNOWN_PROVIDER', `DSH 里没有名为 ${provider} 的模型提供方，请重新打开模型选择器`, {
        details: { provider, available: ids },
      });
      if (typeof llmService.listModels === 'function') {
        try {
          const listed = await llmService.listModels(provider);
          const models = (Array.isArray(listed) ? listed : []).map((item) => String(item?.id ?? item?.model ?? ''));
          if (models.length > 0) {
            ensure(models.includes(model), 'MODEL/UNKNOWN_MODEL', `提供方 ${provider} 下没有模型 ${model}，请重新选择`, {
              details: { provider, model },
            });
          }
        } catch {
          /* 清单拿不到时不阻断保存：调用时若失败会给出明确错误。 */
        }
      }
    }

    const savedSelection = await llm.setModel({ provider, model });
    return {
      current: savedSelection !== null && typeof savedSelection === 'object' ? savedSelection : { provider, model },
    };
  };

  /** 语音转写。 */
  const transcribe = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const audio = decodeBase64(input?.audioBase64);
    const result = await transcribeAudio(ctx, {
      audio,
      language: typeof input?.language === 'string' ? input.language : undefined,
      signal: input?.signal,
    });
    return { ...result, sessionId: session.sessionId };
  };

  /** 归档根目录。 */
  const archiveRootOf = (layout) => path.join(layout.root, 'archive');

  /** 归档展示名：简历名 + 岗位 + 时间。 */
  const archiveNameOf = (state) => {
    const resumeBase = state.resume === null ? '简历' : path.basename(state.resume.name, path.extname(state.resume.name));
    const role = state.job?.analysis?.role || state.job?.title || '岗位';
    const when = new Date().toLocaleString('zh-CN', { hour12: false }).replace(/[/:]/g, '').replace(/\s+/g, '-');
    return `${resumeBase}-${role}-${when}`;
  };

  /** 归档摘要。 */
  const archiveMetaOf = (state, id, createdAt, name) => ({
    id,
    name,
    createdAt,
    jobTitle: state.job?.analysis?.role ?? state.job?.title ?? '',
    company: state.job?.analysis?.company ?? state.job?.company ?? '',
    resumeName: state.resume?.name ?? '',
    stage: state.stage,
    rounds: Array.isArray(state.rounds) ? state.rounds : [],
    questions: state.plan?.questions?.length ?? 0,
    answered: Object.keys(state.answers ?? {}).length,
    overallScore: state.report?.overallScore ?? null,
    matchScore: state.report?.matchScore ?? null,
    files: {
      report: state.report?.files ?? null,
      optimized: state.optimized?.file ?? null,
      compare: state.optimized?.compare ?? null,
    },
  });

  /** 把当前会话快照写入归档目录（不覆盖已有文件，失败只记日志）。 */
  const archiveInto = async (session, state, existingId) => {
    const layout = ensureRoom(session.cwd, session.sessionId);
    const root = archiveRootOf(layout);
    const id = typeof existingId === 'string' && existingId !== ''
      ? existingId
      : `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const dir = path.join(root, id);
    const filesDir = path.join(dir, 'files');
    const createdAt = Date.now();
    const name = archiveNameOf(state);
    await mkdir(filesDir, { recursive: true });

    const copies = [];
    if (state.resume?.path) copies.push(state.resume.path);
    for (const key of ['md', 'html', 'pdf']) {
      if (state.report?.files?.[key]) copies.push(state.report.files[key]);
    }
    if (state.optimized?.file) copies.push(state.optimized.file);
    for (const key of ['md', 'html', 'pdf']) {
      if (state.optimized?.compare?.[key]) copies.push(state.optimized.compare[key]);
    }
    for (const relative of [...new Set(copies)]) {
      try {
        const source = resolveInside(layout.sessionDir, relative);
        const target = path.join(filesDir, relative.replace(/[\\/]/g, '__'));
        await copyFile(source, target);
      } catch {
        /* 单个文件缺失不影响归档 */
      }
    }

    const meta = archiveMetaOf(state, id, createdAt, name);
    meta.files.copies = true;
    await writeFile(path.join(dir, 'state.json'), JSON.stringify(state, null, 2), 'utf8');
    await writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  };

  /** 主动归档当前会话。 */
  /**
   * 把浏览器扩展「发」到用户找得到的地方。
   * 场景：插件通过 npm 装到别的电脑后，扩展目录埋在 profile 的
   * node_modules/.pnpm 里，用户根本没法在浏览器里"加载已解压的扩展程序"。
   * 这里复制一份到当前会话目录（路径直接回给界面显示），同时附带 zip 供下载。
   * @param {{ sessionId: string, cwd?: string }} input - 会话定位。
   * @returns {Promise<{ path: string, files: string[], zipBase64: string, zipName: string }>} 扩展位置与压缩包。
   */
  const exportExtension = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const layout = roomLayout(session.cwd, session.sessionId);
    const written = await writeExtensionFiles(path.join(layout.sessionDir, 'browser-extension'));
    const zip = await buildExtensionZip({ version });
    return {
      path: written.path,
      files: written.files,
      zipBase64: zip.buffer.toString('base64'),
      zipName: zip.filename,
    };
  };

  const archiveSession = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const state = await stateOf(session);
      ensure(
        state.resume !== null || state.job !== null || state.report !== null || state.optimized !== null,
        'ARCHIVE/EMPTY',
        '当前会话还没有可归档的内容',
      );
      /* 每次点「保存当前成果」都新建一份快照：之前复用 state.archiveId 会覆盖上一份。 */
      const meta = await archiveInto(session, state, null);
      state.archiveId = meta.id;
      await persist(session, state);
      return { archive: meta };
    });
  };

  /** 列出归档（按时间倒序）。 */
  const listArchives = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const layout = roomLayout(session.cwd, session.sessionId);
    const root = archiveRootOf(layout);
    let entries = [];
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return { archives: [] };
    }
    const archives = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const raw = await readFile(path.join(root, entry.name, 'meta.json'), 'utf8');
        const meta = JSON.parse(raw);
        if (meta && typeof meta.id === 'string') archives.push(meta);
      } catch {
        /* 跳过损坏的归档 */
      }
    }
    archives.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0));
    return { archives };
  };

  /** 读取单个归档详情（含当时的完整状态）。 */
  const getArchive = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const id = typeof input?.id === 'string' ? input.id.trim() : '';
    ensure(/^[A-Za-z0-9._-]+$/.test(id) && !id.includes('..'), 'ARCHIVE/INVALID_ID', '归档编号不合法');
    const layout = roomLayout(session.cwd, session.sessionId);
    const absolute = resolveInside(archiveRootOf(layout), id);
    let meta;
    try {
      meta = JSON.parse(await readFile(path.join(absolute, 'meta.json'), 'utf8'));
    } catch {
      throw new InterviewRoomError('ARCHIVE/NOT_FOUND', '归档不存在或已损坏', { status: 404 });
    }
    let state = null;
    try {
      state = JSON.parse(await readFile(path.join(absolute, 'state.json'), 'utf8'));
    } catch {
      state = null;
    }
    return { archive: { ...meta, state } };
  };

  /**
   * 删除指定归档（只删这一个目录，不动当前会话的其它数据）。
   * 如果删的正好是本会话最近一次归档，顺手清掉 state.archiveId，避免指向已不存在的记录。
   * @param {{ sessionId: string, cwd?: string, id: string }} input - 会话与归档编号。
   * @returns {Promise<{ removed: string, state: object | null }>} 被删除的编号与更新后的状态。
   */
  const deleteArchive = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const id = typeof input?.id === 'string' ? input.id.trim() : '';
    ensure(/^[A-Za-z0-9._-]+$/.test(id) && !id.includes('..'), 'ARCHIVE/INVALID_ID', '归档编号不合法');
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const layout = roomLayout(session.cwd, session.sessionId);
      const absolute = resolveInside(archiveRootOf(layout), id);
      let exists = true;
      try {
        await stat(absolute);
      } catch {
        exists = false;
      }
      ensure(exists, 'ARCHIVE/NOT_FOUND', '归档不存在或已被删除', { status: 404 });
      await rm(absolute, { recursive: true, force: true });

      let state = null;
      try {
        const loaded = await loadOrCreateState(session.cwd, session.sessionId);
        state = loaded.state;
        if (state.archiveId === id) {
          state.archiveId = null;
          state.updatedAt = Date.now();
          await saveState(session.cwd, session.sessionId, state);
        }
      } catch {
        /* 状态读写失败不影响“归档已删除”这个事实 */
        state = null;
      }
      return { removed: id, state };
    });
  };

  /** 解析产物下载路径。 */
  const resolveArtifact = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const layout = roomLayout(session.cwd, session.sessionId);
    const absolute = resolveInside(layout.sessionDir, input.path);
    let info;
    try {
      info = await stat(absolute);
    } catch {
      throw new InterviewRoomError('ARTIFACT/NOT_FOUND', '文件不存在或已被移动', { status: 404 });
    }
    ensure(info.isFile(), 'ARTIFACT/NOT_FILE', '请求的路径不是文件');
    return { absolute, name: path.basename(absolute), bytes: info.size, contentType: contentTypeOf(absolute) };
  };

  /** 一键还原：清空当前会话的房间数据（保留归档）。 */
  const reset = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const { createEmptyState, saveState: save } = await import('./state.js');
      const layout = ensureRoom(session.cwd, session.sessionId);
      /* 清空产物目录，但保留 archive/，历史记录不随还原丢失。 */
      for (const sub of ['resume', 'reports', 'compare', 'temp']) {
        const target = path.join(layout.root, 'files', sub);
        try {
          await rm(target, { recursive: true, force: true });
        } catch {
          /* 目录本来就不存在 */
        }
        try {
          await mkdir(target, { recursive: true });
        } catch {
          /* 重建失败时下一次写入会再报错 */
        }
      }
      const empty = createEmptyState({ sessionId: session.sessionId, cwd: session.cwd });
      const saved = await save(session.cwd, session.sessionId, empty);
      /* 把快照一次给全：客户端拿到后无需再拉一次 /state，避免“还原后仍显示已完成”。 */
      return {
        state: saved,
        files: await listRoomFiles(session.cwd, session.sessionId),
        progress: progressOf(saved),
        speech: { ...detectSpeech(ctx), settings: publicSpeechSettings() },
      };
    });
  };

  /**
   * 只重置某一步及其下游产物（“重新导入 / 重新解析 / 重新出题 / 重新生成报告 / 重新优化”共用）。
   * @param {{ sessionId: string, cwd?: string, step: 'resume'|'job'|'rounds'|'report'|'optimize' }} input - 参数。
   * @returns {Promise<{ state: object, files: Array, progress: object, speech: object }>} 快照。
   */
  const resetStep = async (input = {}) => {
    const session = resolveSession(input.sessionId, input.cwd);
    const step = typeof input?.step === 'string' ? input.step.trim() : '';
    ensure(['resume', 'job', 'rounds', 'report', 'optimize'].includes(step), 'RESET/STEP_INVALID', '未知的重置步骤', {
      details: { step, allowed: ['resume', 'job', 'rounds', 'report', 'optimize'] },
    });
    return lock(`${session.cwd}::${session.sessionId}`, async () => {
      const layout = ensureRoom(session.cwd, session.sessionId);
      const state = await stateOf(session);
      /** 清空某个产物目录（保留目录本身）；directories=false 时只删文件，保留子目录（如 resume/optimized）。 */
      const clearDir = async (dir, { directories = true } = {}) => {
        try {
          const entries = await readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            if (!directories && entry.isDirectory()) continue;
            await rm(path.join(dir, entry.name), { recursive: true, force: true });
          }
        } catch {
          /* 目录不存在或为空 */
        }
      };

      if (step === 'resume') {
        state.resume = null;
        state.resumeProfile = null;
        state.job = null;
        state.rounds = [];
        state.plan = null;
        state.active = null;
        state.answers = {};
        state.report = null;
        state.optimized = null;
        await clearDir(layout.resumeDir, { directories: false });
        await clearDir(layout.optimizedDir);
        await clearDir(layout.compareDir);
        await clearDir(layout.reportsDir);
      } else if (step === 'job') {
        state.job = null;
        state.rounds = [];
        state.plan = null;
        state.active = null;
        state.answers = {};
        state.report = null;
        state.optimized = null;
        await clearDir(layout.reportsDir);
        await clearDir(layout.compareDir);
        await clearDir(layout.optimizedDir);
      } else if (step === 'rounds') {
        state.plan = null;
        state.active = null;
        state.answers = {};
        state.report = null;
        state.optimized = null;
        await clearDir(layout.reportsDir);
        await clearDir(layout.compareDir);
        await clearDir(layout.optimizedDir);
      } else if (step === 'report') {
        /* 只清报告与优化稿：作答记录必须保留，否则报告就没有素材了。 */
        state.report = null;
        state.optimized = null;
        await clearDir(layout.reportsDir);
        await clearDir(layout.compareDir);
        await clearDir(layout.optimizedDir);
      } else {
        state.optimized = null;
        await clearDir(layout.optimizedDir);
        await clearDir(layout.compareDir);
      }

      state.stage = stageFromState(state);
      const saved = await persist(session, state);
      return {
        state: saved,
        files: await listRoomFiles(session.cwd, session.sessionId),
        progress: progressOf(saved),
        speech: { ...detectSpeech(ctx), settings: publicSpeechSettings() },
      };
    });
  };

  /** 给 Agent 工具使用的只读摘要。 */
  const describe = async (input = {}) => {
    const snapshot = await getState(input);
    const { state } = snapshot;
    return {
      stage: state.stage,
      cwd: state.cwd,
      resume: state.resume === null ? null : { name: state.resume.name, chars: state.resume.chars, path: state.resume.path },
      job:
        state.job === null
          ? null
          : {
              url: state.job.url,
              company: state.job.analysis?.company ?? '',
              role: state.job.analysis?.role ?? '',
              keywords: state.job.analysis?.keywords ?? [],
            },
      rounds: state.rounds,
      plan: state.plan === null ? null : { total: state.plan.total, rounds: state.plan.rounds },
      progress: snapshot.progress,
      report:
        state.report === null
          ? null
          : {
              overallScore: state.report.overallScore,
              matchScore: state.report.matchScore,
              summary: state.report.summary,
              files: state.report.files,
            },
      optimized: state.optimized === null ? null : { file: state.optimized.file, changes: state.optimized.changes.length, compare: state.optimized.compare },
      files: snapshot.files.map((file) => file.path),
    };
  };

  return {
    version,
    presence,
    getState,
    describe,
    importResume,
    setJob,
    setRounds,
    planInterview,
    stopPlan,
    startInterview,
    submitAnswer,
    submitAllAnswers,
    buildReport,
    optimizeResume,
    speechCapability,
    speechSettings,
    saveSpeechSettings,
    testSpeech,
    roomSettings: async () => publicRoomSettings(),
    saveRoomSettings,
    transcribe,
    modelInfo,
    saveModel,
    archiveSession,
    exportExtension,
    listArchives,
    getArchive,
    deleteArchive,
    resolveArtifact,
    reset,
    resetStep,
    // 供工具层复用的底层能力
    resolveSession,
  };
}

// -----------------------------------------------------------------------------
// 内部工具
// -----------------------------------------------------------------------------

/** 安全读服务。 */
function safeGet(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined;
  } catch {
    return undefined;
  }
}

/** 同步判断目录是否存在（只在解析兜底时用一次）。 */
function statSyncIsDirectory(target) {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** base64 → Buffer。 */
function decodeBase64(value) {
  if (typeof value !== 'string' || value.trim() === '') return Buffer.alloc(0);
  const cleaned = value.includes(',') ? value.slice(value.indexOf(',') + 1) : value;
  try {
    return Buffer.from(cleaned, 'base64');
  } catch {
    throw new InterviewRoomError('REQUEST/BAD_BASE64', '文件内容编码错误，请重新上传', { status: 400 });
  }
}

/** 抓取招聘页面文本：优先用 web 服务，失败再用全局 fetch。 */
async function fetchJobPage(ctx, url) {
  const notes = [];
  const web = safeGet(ctx, 'web');
  if (web !== undefined && typeof web.fetch === 'function') {
    try {
      const response = await web.fetch({ url });
      const text = extractWebFetchText(response);
      if (text.length >= 60) return { text: stripHtml(text), note: 'web-service' };
      notes.push('web-service 返回内容过短');
    } catch (error) {
      notes.push(`web-service: ${messageOf(error)}`);
    }
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('抓取超时')), JOB_FETCH_TIMEOUT_MS);
    timer.unref?.();
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    clearTimeout(timer);
    if (!response.ok) notes.push(`HTTP ${response.status}`);
    const html = await response.text();
    return { text: stripHtml(html), note: notes.length === 0 ? 'fetch' : notes.join('; ') };
  } catch (error) {
    notes.push(`fetch: ${messageOf(error)}`);
    return { text: '', note: notes.join('; ') };
  }
}

/** 从 web 服务返回结构里尽力取文本。 */
function extractWebFetchText(response) {
  if (typeof response === 'string') return response;
  if (response === null || typeof response !== 'object') return '';
  for (const key of ['text', 'content', 'body', 'html', 'data', 'markdown']) {
    const value = response[key];
    if (typeof value === 'string' && value !== '') return value;
    if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8');
    if (Buffer.isBuffer(value)) return value.toString('utf8');
  }
  return '';
}

/** 粗略 HTML → 文本。 */
export function stripHtml(html) {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t\u3000]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 40_000);
}

/** 题目归一化：字段补全、相关度收敛、去重，按相关度倒序。 */
function normalizeQuestions(questions) {
  if (!Array.isArray(questions)) return [];
  const seen = new Set();
  const normalized = [];
  questions.forEach((raw, index) => {
    if (raw === null || typeof raw !== 'object') return;
    const question = String(raw.question ?? '').trim();
    if (question === '' || seen.has(question)) return;
    seen.add(question);
    const round = Number(raw.round);
    normalized.push({
      id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : `q${index + 1}`,
      round: round === 1 || round === 2 || round === 3 ? round : 1,
      category: typeof raw.category === 'string' && raw.category !== '' ? raw.category : '综合',
      question,
      relevance: clampScore(raw.relevance, 60),
      points: Array.isArray(raw.points) ? raw.points.map((point) => String(point)).filter((point) => point !== '') : [],
      reference: typeof raw.reference === 'string' ? raw.reference : '',
    });
  });
  const ids = new Set();
  for (const item of normalized) {
    while (ids.has(item.id)) item.id = `${item.id}b`;
    ids.add(item.id);
  }
  return normalized.sort((a, b) => b.relevance - a.relevance);
}

/** 分数收敛成 0-100 整数。 */
function clampScore(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

/** 单题评分归一化。 */
function normalizeScore(score) {
  const dimensionsRaw = score?.dimensions !== null && typeof score?.dimensions === 'object' ? score.dimensions : {};
  const dimensions = {};
  for (const key of ['专业能力', '逻辑表达', '岗位匹配', '表达深度']) {
    dimensions[key] = clampScore(dimensionsRaw[key], clampScore(score?.total, 60));
  }
  for (const [key, value] of Object.entries(dimensionsRaw)) {
    if (dimensions[key] === undefined) dimensions[key] = clampScore(value, 60);
  }
  return {
    total: clampScore(score?.total, Math.round(Object.values(dimensions).reduce((sum, value) => sum + value, 0) / 4)),
    dimensions,
    hit: arrayOfStrings(score?.hit),
    miss: arrayOfStrings(score?.miss),
    strengths: arrayOfStrings(score?.strengths),
    gaps: arrayOfStrings(score?.gaps),
    betterAnswer: typeof score?.betterAnswer === 'string' ? score.betterAnswer : '',
    advice: typeof score?.advice === 'string' ? score.advice : '',
    scoredAt: Date.now(),
  };
}

/** 报告归一化：用真实作答分数兜底，避免模型乱给分。 */
function normalizeReport(raw, state) {
  const answeredIds = Array.isArray(state.active?.questionIds)
    ? state.active.questionIds.filter((id) => state.answers?.[id]?.score !== undefined)
    : Object.keys(state.answers ?? {}).filter((id) => state.answers[id]?.score !== undefined);
  const scores = answeredIds.map((id) => state.answers[id].score);
  const average = scores.length === 0 ? 0 : Math.round(scores.reduce((sum, score) => sum + score.total, 0) / scores.length);

  const roundScores = {};
  const byRound = new Map();
  for (const id of answeredIds) {
    const question = state.plan?.questions?.find((item) => item.id === id);
    const round = question?.round ?? 1;
    if (!byRound.has(round)) byRound.set(round, []);
    byRound.get(round).push(state.answers[id].score.total);
  }
  for (const [round, values] of byRound) {
    roundScores[String(round)] = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  }

  const overall = clampScore(raw?.overallScore, average);
  return {
    matchScore: clampScore(raw?.matchScore, average),
    overallScore: Math.abs(overall - average) > 8 ? average : overall,
    averageScore: average,
    roundScores: Object.keys(roundScores).length > 0 ? roundScores : raw?.roundScores ?? {},
    summary: typeof raw?.summary === 'string' && raw.summary.trim() !== '' ? raw.summary : `本次面试共作答 ${answeredIds.length} 题，平均得分 ${average} 分。`,
    strengths: arrayOfStrings(raw?.strengths),
    risks: arrayOfStrings(raw?.risks),
    suggestions: Array.isArray(raw?.suggestions)
      ? raw.suggestions
          .filter((item) => item !== null && typeof item === 'object')
          .map((item) => ({
            title: String(item.title ?? ''),
            detail: String(item.detail ?? ''),
            priority: item.priority === 'high' || item.priority === 'low' ? item.priority : 'medium',
          }))
      : [],
    learningPlan: Array.isArray(raw?.learningPlan)
      ? raw.learningPlan
          .filter((item) => item !== null && typeof item === 'object')
          .map((item) => ({ topic: String(item.topic ?? ''), why: String(item.why ?? ''), how: String(item.how ?? '') }))
      : [],
    answeredCount: answeredIds.length,
    totalCount: state.plan?.questions?.length ?? answeredIds.length,
  };
}

/** 优化后简历结构归一化：缺字段用原文兜底，避免把简历写没了。 */
function normalizeDoc(doc, resume) {
  const fallbackSections = resume?.text
    ? resume.text
        .split(/\n{2,}/)
        .filter((block) => block.trim() !== '')
        .slice(0, 12)
        .map((block) => {
          const lines = block.split('\n').map((line) => line.trim()).filter((line) => line !== '');
          return { heading: lines.length > 1 ? lines[0] : '内容', lines: lines.length > 1 ? lines.slice(1) : lines };
        })
    : [{ heading: '个人信息', lines: [resume?.name ?? ''] }];
  const sections =
    Array.isArray(doc?.sections) && doc.sections.length > 0
      ? doc.sections
          .filter((section) => section !== null && typeof section === 'object')
          .map((section) => ({
            heading: String(section.heading ?? '内容'),
            lines: Array.isArray(section.lines) ? section.lines.map((line) => String(line)).filter((line) => line.trim() !== '') : [],
          }))
          .filter((section) => section.lines.length > 0)
      : fallbackSections;
  return {
    name: typeof doc?.name === 'string' && doc.name !== '' ? doc.name : path.basename(resume?.name ?? '简历', path.extname(resume?.name ?? '')),
    title: typeof doc?.title === 'string' ? doc.title : '',
    contact: Array.isArray(doc?.contact) ? doc.contact.map((line) => String(line)).filter((line) => line !== '') : [],
    sections: sections.length > 0 ? sections : fallbackSections,
  };
}

/** 字符串数组归一化。 */
function arrayOfStrings(value) {
  return Array.isArray(value) ? value.map((item) => String(item)).filter((item) => item.trim() !== '') : [];
}

/** 按扩展名给出下载 content-type。 */
function contentTypeOf(absolutePath) {
  const ext = extensionOf(absolutePath);
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'doc':
      return 'application/msword';
    case 'md':
    case 'txt':
      return 'text/plain; charset=utf-8';
    case 'html':
      return 'text/html; charset=utf-8';
    case 'json':
      return 'application/json; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

export { escapeHtml, formatTime };
