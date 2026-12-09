/**
 * Narrow, in-memory bridge between the user-triggered browser companion and one room session.
 * It accepts only visible JD text, never browser credentials or arbitrary fetch instructions.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { InterviewRoomError } from './errors.js';

export const EXTENSION_ID = 'ifjckajakkjmegfigfdmcphlggojnfih';
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
export const BRIDGE_PATH = '/api/interview-room/extension/bridge';
export const MAX_BRIDGE_BODY_BYTES = 192 * 1024;
export const MAX_JD_CHARS = 40_000;
export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const TOKEN_TTL_MS = 30 * 60 * 1000;

const MAX_URL_CHARS = 2048;
const MIN_JD_CHARS = 60;
const PAIR_FAILURE_WINDOW_MS = 60 * 1000;
const MAX_PAIR_FAILURES = 12;
const MAX_ACTIVE_SESSIONS = 64;
const CAPTURE_STATUS_TTL_MS = 5 * 60 * 1000;

/**
 * 支持的招聘平台。每个平台只放行「单个职位详情页」的精确域名与路径；
 * 搜索页、城市列表页一律拒绝，避免扩展变成批量抓取工具。
 */
export const SUPPORTED_PLATFORMS = Object.freeze({
  boss: { label: 'BOSS直聘', hosts: ['www.zhipin.com', 'zhipin.com'] },
  liepin: { label: '猎聘', hosts: ['www.liepin.com', 'liepin.com'] },
});

/** 把外部传入的平台标识规范化为受支持的 id，非法值返回空串。 */
export function normalizePlatform(value) {
  const platform = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return Object.prototype.hasOwnProperty.call(SUPPORTED_PLATFORMS, platform) ? platform : '';
}

/** 只接受 HTTPS、无凭据、默认端口、精确域名；域名与路径由调用方分别校验。 */
function parseSecureJobUrl(value, platforms) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_CHARS) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return null;
  const hostname = url.hostname.toLowerCase();
  if (!platforms.some((id) => SUPPORTED_PLATFORMS[id].hosts.includes(hostname))) return null;
  return url;
}

/** BOSS 只接受安全链接下的职位详情页（`/job_detail/...`、`/web/geek/job?jobId=...`），搜索/列表页一律拒绝。 */
export function isAllowedBossJobUrl(value) {
  const url = parseSecureJobUrl(value, ['boss']);
  if (!url) return false;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (/^\/job_detail\/[^/]+(?:\/|$)/i.test(`${path}/`)) return true;
  if (path === '/web/geek/job') {
    const jobId = url.searchParams.get('jobId') || url.searchParams.get('jobid') || '';
    return /^[A-Za-z0-9_-]{4,128}$/.test(jobId);
  }
  return false;
}

/**
 * 猎聘只放行 SSR 职位详情页：企业直招 `/job/<数字>.shtml`、猎头职位 `/a/<数字>.shtml`。
 * 搜索页 `/zhaopin/`、城市页和列表页都不接受。
 */
export function isAllowedLiepinJobUrl(value) {
  const url = parseSecureJobUrl(value, ['liepin']);
  if (!url) return false;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  return /^\/(?:job|a)\/\d{4,20}\.shtml$/i.test(path);
}

/** 按平台校验职位详情页；platform 必须已由 normalizePlatform 规范化。 */
export function isAllowedJobUrl(value, platform) {
  if (platform === 'boss') return isAllowedBossJobUrl(value);
  if (platform === 'liepin') return isAllowedLiepinJobUrl(value);
  return false;
}

/** Normalize visible JD text while removing control/bidi characters. */
export function normalizeCapturedJd(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

function bridgeError(code, message, status = 400) {
  return new InterviewRoomError(code, message, { status });
}

function digest(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function isLoopbackOrigin(raw) {
  let origin;
  try {
    origin = new URL(raw);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password) return false;
  if (origin.pathname !== '/' || origin.search || origin.hash) return false;
  return origin.hostname.toLowerCase() === 'localhost' || origin.hostname === '127.0.0.1';
}

function isLoopbackRemote(address) {
  if (typeof address !== 'string') return false;
  const value = address.toLowerCase().replace(/^::ffff:/, '');
  return value === '::1' || value === '127.0.0.1' || /^127\./.test(value);
}

function sessionKey(sessionId, cwd) {
  return `${cwd}\u0000${sessionId}`;
}

function sendJson(res, status, payload, headers = {}) {
  if (!res || res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  try {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': body.byteLength,
      'cache-control': 'no-store',
      ...headers,
    });
    res.end(body);
  } catch {
    try { res.destroy?.(); } catch { /* response already closed */ }
  }
}

function sendText(res, status, text, headers = {}) {
  if (!res || res.writableEnded) return;
  try {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
    res.end(text);
  } catch {
    try { res.destroy?.(); } catch { /* response already closed */ }
  }
}

function corsHeaders(origin, req) {
  const headers = {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '600',
    'cache-control': 'no-store',
    vary: 'Origin',
  };
  if (req?.headers?.['access-control-request-private-network'] === 'true') {
    headers['access-control-allow-private-network'] = 'true';
  }
  return headers;
}

/**
 * Build the per-plugin browser bridge. Codes and tokens exist only in process memory and are
 * revoked on replacement, explicit disconnect, expiry, or plugin disposal.
 */
export function createBrowserBridge({ getService, getServerOrigin, now = () => Date.now(), logger } = {}) {
  const sessions = new Map();
  const pendingCodes = new Map();
  const tokens = new Map();
  let failedPairAttempts = 0;
  let failureWindowStartedAt = 0;

  async function resolveSession(input) {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId.trim() : '';
    if (!sessionId) throw bridgeError('SESSION/INVALID', '缺少当前面试会话', 400);
    const service = getService?.();
    if (!service || typeof service.presence !== 'function') throw bridgeError('BRIDGE/UNAVAILABLE', '面试直通室尚未就绪', 503);
    const presence = await service.presence({ sessionId, cwd: typeof input?.cwd === 'string' ? input.cwd : undefined });
    if (presence?.enabled !== true || (presence?.presetId && presence.presetId !== 'interview-room')) {
      throw bridgeError('BRIDGE/WRONG_PRESET', '请在“面试直通室”会话中配对浏览器扩展', 403);
    }
    const cwd = typeof presence?.cwd === 'string' ? presence.cwd : '';
    if (cwd === '') throw bridgeError('BRIDGE/SESSION_CWD', '当前会话工作目录不可用', 400);
    return { sessionId, cwd, key: sessionKey(sessionId, cwd) };
  }

  function expireRecord(record) {
    if (!record) return;
    if (record.pendingCodeHash) pendingCodes.delete(record.pendingCodeHash);
    if (record.tokenHash) tokens.delete(record.tokenHash);
    record.pendingCodeHash = '';
    record.tokenHash = '';
    record.captureInFlight = false;
  }

  function liveRecord(key) {
    const record = sessions.get(key);
    if (!record) return null;
    if (record.pendingCodeHash && now() >= record.pendingExpiresAt) {
      pendingCodes.delete(record.pendingCodeHash);
      record.pendingCodeHash = '';
    }
    if (record.tokenHash && now() >= record.tokenExpiresAt) {
      tokens.delete(record.tokenHash);
      record.tokenHash = '';
      record.captureInFlight = false;
    }
    if (record.lastCapture && !record.captureInFlight && now() >= record.lastCaptureExpiresAt) record.lastCapture = null;
    if (!record.pendingCodeHash && !record.tokenHash && !record.lastCapture && !record.captureInFlight) {
      sessions.delete(key);
      return null;
    }
    return record;
  }

  function sweepSessions() {
    for (const key of sessions.keys()) liveRecord(key);
  }

  async function createPairing(input = {}) {
    const session = await resolveSession(input);
    const platform = normalizePlatform(input.platform);
    if (!platform) throw bridgeError('BRIDGE/PLATFORM_INVALID', '请先选择招聘平台（BOSS直聘或猎聘）再生成配对信息', 400);
    sweepSessions();
    if (!sessions.has(session.key) && sessions.size >= MAX_ACTIVE_SESSIONS) {
      throw bridgeError('BRIDGE/CAPACITY', '当前浏览器配对数量已达到上限，请先断开旧配对', 429);
    }
    let rawOrigin;
    try { rawOrigin = getServerOrigin?.(); } catch { rawOrigin = ''; }
    if (typeof rawOrigin !== 'string' || !isLoopbackOrigin(rawOrigin)) {
      throw bridgeError('BRIDGE/LOCAL_ONLY', '浏览器配对仅支持 DSH 在 localhost 或 127.0.0.1 本机地址运行', 400);
    }
    const origin = new URL(rawOrigin).origin;
    const previous = sessions.get(session.key);
    if (previous?.captureInFlight) throw bridgeError('BRIDGE/CAPTURE_IN_PROGRESS', '岗位分析正在进行，完成后才能重新配对', 409);
    expireRecord(previous);
    const code = randomBytes(16).toString('base64url');
    const codeHash = digest(code);
    const createdAt = now();
    const record = {
      ...session,
      platform,
      pendingCodeHash: codeHash,
      pendingExpiresAt: createdAt + PAIRING_TTL_MS,
      tokenHash: '',
      tokenExpiresAt: 0,
      captureInFlight: false,
      lastCapture: null,
      lastCaptureExpiresAt: 0,
    };
    sessions.set(session.key, record);
    pendingCodes.set(codeHash, record);
    return { code, origin, platform, expiresAt: record.pendingExpiresAt, oneTime: true };
  }

  async function status(input = {}) {
    const session = await resolveSession(input);
    const record = liveRecord(session.key);
    return {
      pending: Boolean(record?.pendingCodeHash),
      pendingExpiresAt: record?.pendingCodeHash ? record.pendingExpiresAt : null,
      platform: record?.platform ?? '',
      paired: Boolean(record?.tokenHash && !record.captureInFlight),
      capturing: Boolean(record?.captureInFlight),
      tokenExpiresAt: record?.tokenHash ? record.tokenExpiresAt : null,
      latestCapture: record?.lastCapture ? { ...record.lastCapture } : null,
    };
  }

  async function revoke(input = {}) {
    const session = await resolveSession(input);
    const record = sessions.get(session.key);
    if (record?.captureInFlight) throw bridgeError('BRIDGE/CAPTURE_IN_PROGRESS', '岗位分析正在进行，完成后才能断开配对', 409);
    if (record) {
      expireRecord(record);
      sessions.delete(session.key);
    }
    return { revoked: Boolean(record) };
  }

  function recordPairFailure() {
    const time = now();
    if (time - failureWindowStartedAt >= PAIR_FAILURE_WINDOW_MS) {
      failureWindowStartedAt = time;
      failedPairAttempts = 0;
    }
    failedPairAttempts += 1;
    return failedPairAttempts <= MAX_PAIR_FAILURES;
  }

  function consumePairingCode(rawCode) {
    if (!recordPairFailure()) throw bridgeError('BRIDGE/RATE_LIMITED', '配对尝试过多，请稍后重新生成配对码', 429);
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!/^[A-Za-z0-9_-]{20,24}$/.test(code)) throw bridgeError('BRIDGE/PAIR_INVALID', '配对码无效或已过期，请在面试房重新生成', 401);
    const codeHash = digest(code);
    const record = pendingCodes.get(codeHash);
    if (!record || record.pendingCodeHash !== codeHash || now() >= record.pendingExpiresAt) {
      pendingCodes.delete(codeHash);
      throw bridgeError('BRIDGE/PAIR_INVALID', '配对码无效或已过期，请在面试房重新生成', 401);
    }
    pendingCodes.delete(codeHash);
    record.pendingCodeHash = '';
    const token = randomBytes(32).toString('base64url');
    const tokenHash = digest(token);
    record.tokenHash = tokenHash;
    record.tokenExpiresAt = now() + TOKEN_TTL_MS;
    record.captureInFlight = false;
    tokens.set(tokenHash, record);
    failedPairAttempts = 0;
    failureWindowStartedAt = now();
    return { token, platform: record.platform, expiresAt: record.tokenExpiresAt, capturesRemaining: 1 };
  }

  function revokeWithToken(rawToken) {
    const token = typeof rawToken === 'string' ? rawToken : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw bridgeError('BRIDGE/UNAUTHORIZED', '浏览器尚未配对或配对已失效', 401);
    const tokenHash = digest(token);
    const record = tokens.get(tokenHash);
    if (!record || record.tokenHash !== tokenHash || now() >= record.tokenExpiresAt || record.captureInFlight) {
      throw bridgeError('BRIDGE/UNAUTHORIZED', '浏览器配对已失效，请重新配对', 401);
    }
    tokens.delete(tokenHash);
    record.tokenHash = '';
    return { revoked: true };
  }

  async function captureWithToken(rawToken, payload) {
    const token = typeof rawToken === 'string' ? rawToken : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw bridgeError('BRIDGE/UNAUTHORIZED', '浏览器尚未配对或配对已失效', 401);
    const tokenHash = digest(token);
    const record = tokens.get(tokenHash);
    if (!record || record.tokenHash !== tokenHash || now() >= record.tokenExpiresAt || record.captureInFlight) {
      throw bridgeError('BRIDGE/UNAUTHORIZED', '浏览器配对已失效，请重新配对', 401);
    }
    const keys = Object.keys(payload).sort();
    if (keys.join(',') !== 'action,text,url' || payload.action !== 'capture') {
      throw bridgeError('BRIDGE/PAYLOAD_INVALID', '扩展请求字段不正确', 400);
    }
    if (!isAllowedJobUrl(payload.url, record.platform)) {
      const label = SUPPORTED_PLATFORMS[record.platform].label;
      throw bridgeError('BRIDGE/JOB_URL_INVALID', `请在${label}的单个职位详情页读取；搜索列表页不支持`, 400);
    }
    const text = normalizeCapturedJd(payload.text);
    if (text.length < MIN_JD_CHARS) throw bridgeError('BRIDGE/JD_TOO_SHORT', '没有读到完整的职位描述，请重新读取详情页', 400);
    if (text.length > MAX_JD_CHARS || Buffer.byteLength(text, 'utf8') > MAX_BRIDGE_BODY_BYTES - 4096) {
      throw bridgeError('BRIDGE/JD_TOO_LARGE', '岗位内容过长，请在扩展预览中删减后重试', 413);
    }

    // Consume before the awaited model call so parallel/replayed requests cannot write twice.
    record.captureInFlight = true;
    record.tokenHash = '';
    tokens.delete(tokenHash);
    const captureId = randomUUID();
    const startedAt = now();
    record.lastCapture = { id: captureId, completedAt: null, ok: false, stateUpdated: false };
    record.lastCaptureExpiresAt = now() + CAPTURE_STATUS_TTL_MS;
    const service = getService?.();
    try {
      if (!service || typeof service.setJob !== 'function') throw bridgeError('BRIDGE/UNAVAILABLE', '面试直通室尚未就绪', 503);
      const result = await service.setJob({
        sessionId: record.sessionId,
        cwd: record.cwd,
        url: new URL(payload.url).href,
        text,
      });
      record.lastCapture = {
        id: captureId,
        completedAt: now(),
        ok: true,
        stateUpdated: true,
        role: String(result?.job?.title ?? '').slice(0, 120),
        company: String(result?.job?.company ?? '').slice(0, 120),
        durationMs: Math.max(0, now() - startedAt),
      };
      record.lastCaptureExpiresAt = now() + CAPTURE_STATUS_TTL_MS;
      return { captureId, job: { role: record.lastCapture.role, company: record.lastCapture.company } };
    } catch (error) {
      record.lastCapture = {
        id: captureId,
        completedAt: now(),
        ok: false,
        stateUpdated: false,
        message: String(error?.message ?? '岗位分析失败').slice(0, 300),
      };
      record.lastCaptureExpiresAt = now() + CAPTURE_STATUS_TTL_MS;
      if (error && typeof error === 'object') error.bridgeTokenConsumed = true;
      throw error;
    } finally {
      record.captureInFlight = false;
    }
  }

  async function readRequestBody(req) {
    if (typeof req?.setTimeout === 'function') req.setTimeout(15_000, () => req.destroy?.());
    const rawLength = req?.headers?.['content-length'];
    if (rawLength !== undefined && (!/^\d+$/.test(String(rawLength)) || Number(rawLength) > MAX_BRIDGE_BODY_BYTES)) {
      req.resume?.();
      throw bridgeError('BRIDGE/BODY_TOO_LARGE', '岗位内容超过传输上限', 413);
    }
    const chunks = [];
    let bytes = 0;
    let tooLarge = false;
    try {
      for await (const chunk of req) {
        if (tooLarge) continue;
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.byteLength;
        if (bytes > MAX_BRIDGE_BODY_BYTES) {
          tooLarge = true;
          chunks.length = 0;
          continue;
        }
        chunks.push(buffer);
      }
    } catch (error) {
      if (error instanceof InterviewRoomError) throw error;
      throw bridgeError('BRIDGE/BODY_INVALID', '读取扩展请求失败', 400);
    } finally {
      // The short timeout protects body streaming only. Model analysis may take up to 180 seconds.
      try { req.setTimeout?.(0); } catch { /* request already closed */ }
    }
    if (tooLarge) throw bridgeError('BRIDGE/BODY_TOO_LARGE', '岗位内容超过传输上限', 413);
    if (bytes === 0) throw bridgeError('BRIDGE/BODY_INVALID', '请求体不能为空', 400);
    let value;
    try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
      throw bridgeError('BRIDGE/BODY_INVALID', '扩展请求不是合法 JSON', 400);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw bridgeError('BRIDGE/BODY_INVALID', '扩展请求必须是 JSON 对象', 400);
    }
    return value;
  }

  async function handleExtensionRequest(req, res) {
    sweepSessions();
    const origin = req?.headers?.origin;
    if (origin !== EXTENSION_ORIGIN) return sendText(res, 403, 'forbidden');
    let serverOrigin;
    try { serverOrigin = getServerOrigin?.(); } catch { serverOrigin = ''; }
    if (typeof serverOrigin !== 'string' || !isLoopbackOrigin(serverOrigin)) return sendText(res, 403, 'forbidden');
    let serverUrl;
    try { serverUrl = new URL(serverOrigin); } catch { return sendText(res, 403, 'forbidden'); }
    if (
      !isLoopbackRemote(req?.socket?.remoteAddress) ||
      String(req?.headers?.host ?? '').toLowerCase() !== serverUrl.host.toLowerCase() ||
      req?.headers?.cookie !== undefined
    ) return sendText(res, 403, 'forbidden');

    let requestUrl;
    try { requestUrl = new URL(req?.url ?? '/', serverUrl); } catch { requestUrl = null; }
    if (!requestUrl || requestUrl.pathname !== BRIDGE_PATH || requestUrl.search || requestUrl.hash) return sendText(res, 404, 'not found');
    const headers = corsHeaders(EXTENSION_ORIGIN, req);
    if (req.method === 'OPTIONS') {
      sendText(res, 204, '', headers);
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: { code: 'BRIDGE/METHOD', message: '只允许 POST 请求' } }, { ...headers, allow: 'POST, OPTIONS' });
      return;
    }

    try {
      const contentType = String(req?.headers?.['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
      if (contentType !== 'application/json') throw bridgeError('BRIDGE/CONTENT_TYPE', '只接受 JSON 请求', 415);
      const payload = await readRequestBody(req);
      if (payload.action === 'pair') {
        if (Object.keys(payload).sort().join(',') !== 'action,code') throw bridgeError('BRIDGE/PAYLOAD_INVALID', '扩展请求字段不正确', 400);
        const paired = consumePairingCode(payload.code);
        sendJson(res, 200, { ok: true, ...paired }, headers);
        return;
      }
      const authorization = String(req?.headers?.authorization ?? '');
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
      if (payload.action === 'capture') {
        const result = await captureWithToken(match?.[1] ?? '', payload);
        sendJson(res, 200, { ok: true, ...result }, headers);
        return;
      }
      if (payload.action === 'revoke') {
        if (Object.keys(payload).join(',') !== 'action') throw bridgeError('BRIDGE/PAYLOAD_INVALID', '扩展请求字段不正确', 400);
        const result = revokeWithToken(match?.[1] ?? '');
        sendJson(res, 200, { ok: true, ...result }, headers);
        return;
      }
      throw bridgeError('BRIDGE/ACTION_INVALID', '扩展操作无效', 400);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      const code = typeof error?.code === 'string' ? error.code : 'BRIDGE/INTERNAL';
      const message = typeof error?.message === 'string' ? error.message : '岗位读取失败，请重新配对后再试';
      logger?.warn?.(`interview-room: 浏览器扩展请求失败 ${code}`);
      sendJson(res, status, { ok: false, error: { code, message }, tokenConsumed: error?.bridgeTokenConsumed === true }, status === 413 ? { ...headers, connection: 'close' } : headers);
    }
  }

  function dispose() {
    for (const record of sessions.values()) expireRecord(record);
    sessions.clear();
    pendingCodes.clear();
    tokens.clear();
  }

  return { createPairing, status, revoke, handleExtensionRequest, dispose };
}
