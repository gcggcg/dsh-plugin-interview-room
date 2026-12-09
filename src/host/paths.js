/**
 * 面试直通室 — 房间目录与安全路径。
 *
 * 所有产物落在会话工作目录下的 `.interview-room/`（需求：上传文件直接落盘到当前目录，
 * 用子目录组织）。任何对外暴露的路径都必须经过 `resolveInside()`，杜绝穿越。
 *
 * @module dsh-plugin-interview-room/host/paths
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { InterviewRoomError, requireSessionId } from './errors.js';

/** 房间根目录名。 */
export const ROOM_DIR_NAME = '.interview-room';

/** 会话子目录内的固定子目录名。 */
export const SUBDIRS = {
  files: 'files',
  resume: 'files/resume',
  optimized: 'files/resume/optimized',
  reports: 'files/reports',
  compare: 'files/compare',
  temp: 'files/tmp',
};

/**
 * 计算一个会话的房间目录布局（不落盘）。
 * @param {string} cwd - 会话工作目录（绝对路径）。
 * @param {string} sessionId - 会话标识。
 * @returns {{ root: string, sessionDir: string, resumeDir: string, optimizedDir: string, reportsDir: string, compareDir: string, tempDir: string, statePath: string, sessionKey: string }}
 */
export function roomLayout(cwd, sessionId) {
  const sessionKey = requireSessionId(sessionId);
  const root = path.join(cwd, ROOM_DIR_NAME);
  const sessionDir = path.join(root, 'sessions', sessionKey);
  return {
    root,
    sessionDir,
    resumeDir: path.join(sessionDir, SUBDIRS.resume),
    optimizedDir: path.join(sessionDir, SUBDIRS.optimized),
    reportsDir: path.join(sessionDir, SUBDIRS.reports),
    compareDir: path.join(sessionDir, SUBDIRS.compare),
    tempDir: path.join(sessionDir, SUBDIRS.temp),
    statePath: path.join(sessionDir, 'state.json'),
    sessionKey,
  };
}

/**
 * 确保房间目录存在并返回布局。
 * @param {string} cwd - 会话工作目录。
 * @param {string} sessionId - 会话标识。
 * @returns {ReturnType<typeof roomLayout>} 已创建的目录布局。
 */
export function ensureRoom(cwd, sessionId) {
  const layout = roomLayout(cwd, sessionId);
  for (const dir of [layout.resumeDir, layout.optimizedDir, layout.reportsDir, layout.compareDir, layout.tempDir]) {
    mkdirSync(dir, { recursive: true });
  }
  return layout;
}

/**
 * 把相对路径解析到基准目录内部，拒绝任何越界。
 * @param {string} baseDir - 允许的根目录（绝对路径）。
 * @param {string} relative - 相对路径（可含子目录）。
 * @returns {string} 绝对路径。
 */
export function resolveInside(baseDir, relative) {
  if (typeof relative !== 'string' || relative.trim() === '') {
    throw new InterviewRoomError('PATH/INVALID', '文件路径不能为空');
  }
  const normalizedBase = path.resolve(baseDir);
  const target = path.resolve(normalizedBase, relative);
  const withSep = normalizedBase.endsWith(path.sep) ? normalizedBase : `${normalizedBase}${path.sep}`;
  if (target !== normalizedBase && !target.startsWith(withSep)) {
    throw new InterviewRoomError('PATH/ESCAPED', '请求的文件不在会话房间目录内，已拒绝');
  }
  return target;
}

/**
 * 把绝对路径转成相对会话目录的展示路径（统一使用正斜杠）。
 * @param {string} baseDir - 基准目录。
 * @param {string} absolutePath - 绝对路径。
 * @returns {string} 相对路径。
 */
export function toRelative(baseDir, absolutePath) {
  return path.relative(baseDir, absolutePath).split(path.sep).join('/');
}

/**
 * 清洗文件名：去掉路径分隔符、控制字符与 Windows 非法字符，保留扩展名。
 * @param {string} name - 原始文件名。
 * @param {string} fallback - 清洗后为空时的兜底名。
 * @returns {string} 安全文件名。
 */
export function safeFileName(name, fallback = 'file') {
  const base = typeof name === 'string' ? path.basename(name) : '';
  const cleaned = base
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? fallback : cleaned;
}

/**
 * 取小写扩展名（不带点）；没有扩展名时返回空串。
 * @param {string} name - 文件名。
 * @returns {string} 扩展名。
 */
export function extensionOf(name) {
  const ext = path.extname(typeof name === 'string' ? name : '').toLowerCase();
  return ext.startsWith('.') ? ext.slice(1) : ext;
}

/** 支持的简历扩展名。 */
export const RESUME_EXTENSIONS = ['pdf', 'doc', 'docx', 'txt', 'md'];

/**
 * 把上传格式映射为输出格式：`.doc` 一律按 `.docx` 输出（旧二进制无法回写）。
 * @param {string} ext - 上传扩展名。
 * @returns {'pdf'|'docx'|'md'|'txt'} 输出格式。
 */
export function outputFormatFor(ext) {
  switch (ext) {
    case 'pdf':
      return 'pdf';
    case 'doc':
    case 'docx':
      return 'docx';
    case 'md':
      return 'md';
    default:
      return 'txt';
  }
}
