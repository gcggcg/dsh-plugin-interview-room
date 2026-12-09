/**
 * 面试直通室 — 会话状态持久化。
 *
 * 状态是唯一事实来源：UI、Agent 工具、报告导出全部读写同一份 `state.json`。
 * 写入采用「临时文件 + rename」的原子替换，避免半截 JSON 破坏会话。
 *
 * @module dsh-plugin-interview-room/host/state
 */

import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ensureRoom } from './paths.js';

/** 状态版本号：结构变更时递增，读取时做兼容。 */
export const STATE_VERSION = 1;

/** 阶段顺序，用于「只前进不后退」的展示逻辑。 */
export const STAGE_ORDER = ['idle', 'resume', 'job', 'rounds', 'planned', 'interviewing', 'scored', 'optimized'];

/**
 * 创建一份空状态。
 * @param {{ sessionId: string, cwd: string }} input - 会话标识与工作目录。
 * @returns {object} 新状态对象。
 */
export function createEmptyState({ sessionId, cwd }) {
  const now = Date.now();
  return {
    version: STATE_VERSION,
    sessionId,
    cwd,
    stage: 'idle',
    createdAt: now,
    updatedAt: now,
    resume: null,
    /** 候选人画像：通读完整简历生成，供出题/评分/报告复用（约 2000 字）。 */
    resumeProfile: null,
    job: null,
    rounds: [],
    plan: null,
    active: null,
    answers: {},
    report: null,
    optimized: null,
    /** 长任务（出题 / 简历优化）的实时进度，任务结束后清为 null。 */
    task: null,
  };
}

/**
 * 读取状态；文件不存在时返回 `null`，损坏时备份并返回 `null`。
 * @param {string} cwd - 会话工作目录。
 * @param {string} sessionId - 会话标识。
 * @returns {Promise<object|null>} 状态对象。
 */
export async function loadState(cwd, sessionId) {
  const layout = ensureRoom(cwd, sessionId);
  let raw;
  try {
    raw = await readFile(layout.statePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // 损坏的状态不阻断会话：改名保留现场，从空状态继续。
    const backup = `${layout.statePath}.corrupt-${Date.now()}`;
    try {
      await rename(layout.statePath, backup);
    } catch {
      /* 备份失败不阻断恢复 */
    }
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return { ...createEmptyState({ sessionId, cwd }), ...parsed, version: STATE_VERSION };
}

/**
 * 原子写入状态。
 * @param {string} cwd - 会话工作目录。
 * @param {string} sessionId - 会话标识。
 * @param {object} state - 待写入状态。
 * @returns {Promise<object>} 写入后的状态。
 */
export async function saveState(cwd, sessionId, state) {
  const layout = ensureRoom(cwd, sessionId);
  const next = { ...state, version: STATE_VERSION, sessionId, cwd, updatedAt: Date.now() };
  const temp = path.join(layout.tempDir, `state-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
  await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  /* Windows 上目标文件被杀软/索引器短暂占用时 rename 会抛 EPERM/EBUSY，
     重试几次即可；仍然失败就直接覆盖写，避免整个步骤因为落盘失败而报错。 */
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await rename(temp, layout.statePath);
      return next;
    } catch (error) {
      const code = error?.code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw error;
      if (attempt === 3) {
        await writeFile(layout.statePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
        await rm(temp, { force: true }).catch(() => {});
        return next;
      }
      await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
    }
  }
  return next;
}

/**
 * 读取状态，不存在时创建并写入空状态。
 * @param {string} cwd - 会话工作目录。
 * @param {string} sessionId - 会话标识。
 * @returns {Promise<{ state: object, created: boolean }>} 状态与是否新建。
 */
export async function loadOrCreateState(cwd, sessionId) {
  const existing = await loadState(cwd, sessionId);
  if (existing !== null) return { state: existing, created: false };
  const state = await saveState(cwd, sessionId, createEmptyState({ sessionId, cwd }));
  return { state, created: true };
}

/**
 * 把阶段推进到至少 `stage`（不倒退）。
 * @param {object} state - 状态对象（原地修改并返回）。
 * @param {string} stage - 目标阶段。
 * @returns {object} 同一状态对象。
 */
export function advanceStage(state, stage) {
  const current = STAGE_ORDER.indexOf(state.stage);
  const target = STAGE_ORDER.indexOf(stage);
  if (target > current) state.stage = stage;
  return state;
}

/**
 * 依据当前数据推算阶段（用于“重置某一步”后回退阶段，避免显示已完成）。
 * @param {object} state - 状态对象。
 * @returns {string} 阶段名。
 */
export function stageFromState(state) {
  if (state === null || typeof state !== 'object') return 'idle';
  if (state.optimized !== null && state.optimized !== undefined) return 'optimized';
  if (state.report !== null && state.report !== undefined) return 'scored';
  const answered = Object.keys(state.answers ?? {}).length;
  if (answered > 0) return 'interviewing';
  if (state.plan !== null && state.plan !== undefined) return 'planned';
  if (Array.isArray(state.rounds) && state.rounds.length > 0) return 'rounds';
  if (state.job !== null && state.job !== undefined) return 'job';
  if (state.resume !== null && state.resume !== undefined) return 'resume';
  return 'idle';
}

/**
 * 列出会话房间内的产物文件（相对会话目录）。
 * @param {string} cwd - 会话工作目录。
 * @param {string} sessionId - 会话标识。
 * @returns {Promise<Array<{ path: string, bytes: number, modifiedAt: number }>>} 文件清单。
 */
export async function listRoomFiles(cwd, sessionId) {
  const { ensureRoom: ensure } = await import('./paths.js');
  const layout = ensure(cwd, sessionId);
  const { readdir } = await import('node:fs/promises');
  const results = [];

  /** 深度优先收集普通文件。 */
  const walk = async (dir, prefix) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const absolute = path.join(dir, entry.name);
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(absolute, relative);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const info = await stat(absolute);
        results.push({ path: relative, bytes: info.size, modifiedAt: info.mtimeMs });
      } catch {
        /* 忽略瞬时消失的文件 */
      }
    }
  };

  await walk(layout.sessionDir, '');
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}

/**
 * 计算面试进度。
 * @param {object} state - 状态对象。
 * @returns {{ total: number, answered: number, remaining: number, percent: number }} 进度。
 */
export function progressOf(state) {
  const planned = Array.isArray(state?.plan?.questions) ? state.plan.questions.length : 0;
  const activeIds = Array.isArray(state?.active?.questionIds) ? state.active.questionIds : [];
  const total = activeIds.length > 0 ? activeIds.length : planned;
  const answered = activeIds.filter((id) => state?.answers?.[id]?.score !== undefined).length;
  const percent = total === 0 ? 0 : Math.round((answered / total) * 100);
  return { total, answered, remaining: Math.max(0, total - answered), percent };
}
