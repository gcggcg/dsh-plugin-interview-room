/**
 * 面试直通室 — HTTP 路由（`/api/interview-room`）。
 *
 * 面向 DSH Client 的业务路由先过 `connection.requestRejection`，再只接受 JSON POST；
 * 响应永远是 JSON（下载接口除外），错误带稳定 code。浏览器扩展的本机窄桥接
 * 注册为单独 exact route，由 `browser-bridge.js` 处理，不经过此业务鉴权入口。
 * 路由生命周期挂在插件的 fiber 上，插件卸载即摘除。
 *
 * @module dsh-plugin-interview-room/host/http
 */

import { appendFileSync, mkdirSync } from 'node:fs';
import { appendFile, mkdir, readFile, stat, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { InterviewRoomError, messageOf, normalizeError } from './errors.js';

/** 路由前缀。 */
export const ROUTE_PREFIX = '/api/interview-room';

/** 单次 JSON 请求体上限：25MB 文件 base64 之后约 34MB，留余量。 */
export const MAX_BODY_BYTES = 36 * 1024 * 1024;

/**
 * 原始二进制上传上限。
 *
 * `/resume/upload` 直接收文件字节（不再 base64），因此按文件本体大小设限，
 * 与客户端 25MB 的上传上限对齐，留 2MB 余量给表单开销。
 */
export const MAX_UPLOAD_BYTES = 27 * 1024 * 1024;

/** 端点 → 服务方法。 */
const BRIDGE_CONTROL_ENDPOINTS = {
  '/extension/pairing': 'createPairing',
  '/extension/status': 'status',
  '/extension/revoke': 'revoke',
};

const ENDPOINTS = {
  '/presence': 'presence',
  '/state': 'getState',
  '/describe': 'describe',
  '/resume': 'importResume',
  '/job': 'setJob',
  '/rounds': 'setRounds',
  '/plan': 'planInterview',
  '/plan/stop': 'stopPlan',
  '/start': 'startInterview',
  '/answer': 'submitAnswer',
  '/answer/all': 'submitAllAnswers',
  '/report': 'buildReport',
  '/optimize': 'optimizeResume',
  '/speech': 'speechCapability',
  '/settings': 'saveRoomSettings',
  '/speech/config': 'saveSpeechSettings',
  '/speech/test': 'testSpeech',
  '/transcribe': 'transcribe',
  '/models': 'modelInfo',
  '/model': 'saveModel',
  '/archive': 'archiveSession',
  '/extension/export': 'exportExtension',
  '/archives': 'listArchives',
  '/archive/get': 'getArchive',
  '/archive/delete': 'deleteArchive',
  '/reset': 'reset',
  '/reset-step': 'resetStep',
};

/**
 * 构造 Web 服务处理器。
 * @param {object} ctx - 宿主插件上下文。
 * @param {{ getService: () => object|undefined, browserBridge?: { createPairing: Function, status: Function, revoke: Function }, logger?: object }} deps - 服务访问器与受限桥接控制器。
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>} 处理器。
 */
export function createHandler(ctx, deps) {
  return async function handleInterviewRoom(req, res) {
    try {
      await dispatch(ctx, deps, req, res);
    } catch (error) {
      const normalized = normalizeError(error);
      logWarn(ctx, `interview-room: 处理 ${String(req?.url)} 失败：${normalized.code}: ${normalized.message}`);
      if (!res.writableEnded && !res.headersSent) {
        sendError(res, normalized.status ?? 500, normalized.code, normalized.message, normalized.details);
      } else {
        safeDestroy(res);
      }
    }
  };
}

/** 鉴权 → 路由 → 响应。 */
async function dispatch(ctx, deps, req, res) {
  if (!authenticate(ctx, req, res)) return;

  const pathname = requestPath(req);
  if (pathname === undefined) {
    sendError(res, 404, 'route/not-found', '请求路径无法解析');
    return;
  }
  const endpoint = endpointOf(pathname);
  if (endpoint === undefined || endpoint === '') {
    sendError(res, 404, 'route/not-found', `没有匹配的接口：${pathname}`, { path: pathname });
    return;
  }

  if (endpoint === '/health') {
    if (req.method !== 'GET') return sendMethodNotAllowed(res, ['GET']);
    const service = deps.getService();
    sendJson(res, 200, { ok: true, plugin: 'interview-room', version: service?.version ?? 'unknown' });
    return;
  }

  if (endpoint === '/artifact') {
    if (req.method === 'GET') {
      await handleArtifactDownload(deps, req, res);
      return;
    }
    if (req.method === 'POST') {
      await handleJson(deps, req, res, 'resolveArtifact');
      return;
    }
    return sendMethodNotAllowed(res, ['GET', 'POST']);
  }

  if (endpoint === '/diag') {
    // 客户端面包屑：界面卡死时唯一还能落盘的线索都在这里。
    if (req.method !== 'POST') return sendMethodNotAllowed(res, ['POST']);
    const payload = await readJsonBody(req, 32 * 1024);
    const message = payload && typeof payload.msg === 'string' ? payload.msg.slice(0, 400) : '';
    if (message !== '') routeLog(`client: ${message}`);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (endpoint === '/resume/upload') {
    await handleResumeUpload(deps, req, res);
    return;
  }

  if (endpoint === '/upload/init' || endpoint === '/upload/chunk' || endpoint === '/upload/finish') {
    await handleChunkedUpload(deps, req, res, endpoint);
    return;
  }

  const bridgeMethod = BRIDGE_CONTROL_ENDPOINTS[endpoint];
  if (bridgeMethod !== undefined) {
    await handleBridgeControl(deps, req, res, bridgeMethod, endpoint);
    return;
  }

  const method = ENDPOINTS[endpoint];
  if (method === undefined) {
    sendError(res, 404, 'route/not-found', `没有匹配的接口：${pathname}`, { path: pathname });
    return;
  }
  if (req.method !== 'POST') return sendMethodNotAllowed(res, ['POST']);
  await handleJson(deps, req, res, method, endpoint);
}

/**
 * 解析 JSON 请求体并调用服务方法。
 * @param {object} deps - 服务访问器。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @param {import('node:http').ServerResponse} res - 响应。
 * @param {string} method - 服务方法名。
 * @param {string} [endpoint] - 端点名（日志用）。
 * @returns {Promise<void>} 无返回。
 */
async function handleJson(deps, req, res, method, endpoint) {
  if (requestMediaType(req) !== 'application/json') {
    sendError(res, 415, 'request/unsupported-media-type', '本接口只接受 application/json 请求体', { expected: 'application/json' });
    return;
  }
  const read = await readRequestBody(req, MAX_BODY_BYTES);
  if (read.tooLarge === true) {
    sendError(res, 413, 'request/too-large', `请求体超过 ${Math.round(MAX_BODY_BYTES / 1024 / 1024)}MB 上限`, { limitBytes: MAX_BODY_BYTES }, { connection: 'close' });
    return;
  }
  if (read.aborted === true) return;
  if (read.error !== undefined) {
    sendError(res, 400, 'request/invalid-body', `请求体读取失败：${messageOf(read.error)}`);
    return;
  }
  const payload = parseJsonBody(read.body);
  if (payload === undefined || payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    sendError(res, 400, 'request/invalid-json', '请求体必须是合法的 JSON 对象');
    return;
  }

  const service = deps.getService();
  if (service === undefined) {
    sendError(res, 503, 'service/unavailable', '面试直通室服务尚未就绪，请稍后重试', { service: 'interviewRoom' });
    return;
  }
  const target = service[method];
  if (typeof target !== 'function') {
    sendError(res, 501, 'service/missing-method', `服务缺少实现：${method}`, { endpoint });
    return;
  }
  const result = await target.call(service, payload);
  sendJson(res, 200, { ok: true, ...(result ?? {}) });
}

/** Small authenticated control plane for the browser companion (never accepts JD text). */
async function handleBridgeControl(deps, req, res, method, endpoint) {
  if (req.method !== 'POST') return sendMethodNotAllowed(res, ['POST']);
  if (requestMediaType(req) !== 'application/json') {
    sendError(res, 415, 'request/unsupported-media-type', '本接口只接受 application/json 请求体', { expected: 'application/json' });
    return;
  }
  const read = await readRequestBody(req, 32 * 1024);
  if (read.tooLarge === true) {
    sendError(res, 413, 'request/too-large', '配对控制请求过大', { limitBytes: 32 * 1024 }, { connection: 'close' });
    return;
  }
  if (read.aborted === true) return;
  if (read.error !== undefined) {
    sendError(res, 400, 'request/invalid-body', `请求体读取失败：${messageOf(read.error)}`);
    return;
  }
  const payload = parseJsonBody(read.body);
  if (payload === undefined || payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    sendError(res, 400, 'request/invalid-json', '请求体必须是合法的 JSON 对象');
    return;
  }
  const bridge = deps.browserBridge;
  if (!bridge || typeof bridge[method] !== 'function') {
    sendError(res, 503, 'service/unavailable', '浏览器扩展桥接服务尚未就绪');
    return;
  }
  const result = await bridge[method](payload);
  sendJson(res, 200, { ok: true, ...(result ?? {}) });
}

/**
 * 分片上传的临时状态：uploadId → 落盘路径与元数据。
 *
 * 为什么要有分片上传：单次 POST 几十 MB 时，浏览器或中间的 HTTP 层可能因为
 * 体积过大而卡住连接——界面上表现为「选了文件就假死」，宿主侧连请求都收不到。
 * 改成分片后每个请求只有 1MB，体积不再是变量，同时能给出真实进度。
 */
const UPLOADS = new Map();
/** 单片上限：1MB。 */
export const UPLOAD_CHUNK_BYTES = 256 * 1024;
/** 分片临时文件保留时长。 */
const UPLOAD_TTL_MS = 60 * 60 * 1000;

/**
 * 处理 `/upload/init`、`/upload/chunk`、`/upload/finish` 三个端点。
 * @param {{ getService: () => object|undefined }} deps - 服务访问器。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @param {import('node:http').ServerResponse} res - 响应。
 * @param {string} endpoint - 端点路径。
 * @returns {Promise<void>} 无返回。
 */
async function handleChunkedUpload(deps, req, res, endpoint) {
  if (req.method !== 'POST') {
    sendMethodNotAllowed(res, ['POST']);
    return;
  }
  let query;
  try {
    query = new URL(req.url ?? '/', 'http://dsh.internal').searchParams;
  } catch {
    sendError(res, 400, 'request/invalid-query', '查询参数无法解析');
    return;
  }
  try {
    if (endpoint === '/upload/init') {
      const payload = await readJsonBody(req, 64 * 1024);
      const name = String(payload?.name ?? '');
      if (name === '') {
        sendError(res, 400, 'request/invalid-query', '缺少文件名参数 name');
        return;
      }
      sweepUploads();
      const uploadId = randomUUID();
      const dir = uploadsDir();
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${uploadId}.part`);
      await appendFile(file, Buffer.alloc(0));
      UPLOADS.set(uploadId, {
        file,
        name,
        sessionId: String(payload?.sessionId ?? ''),
        cwd: payload?.cwd ? String(payload.cwd) : undefined,
        chunks: 0,
        createdAt: Date.now(),
      });
      routeLog(`upload init id=${uploadId} name=${name}`);
      sendJson(res, 200, { ok: true, uploadId, chunkSize: UPLOAD_CHUNK_BYTES });
      return;
    }

    let uploadId = String(query.get('uploadId') ?? '');
    const outerMedia = requestMediaType(req);
    let jsonPayload = null;
    if (endpoint === '/upload/finish' || (endpoint === '/upload/chunk' && outerMedia.includes('json'))) {
      // 客户端 init 后只持有 uploadId，分片与收尾都把它放在 JSON body 里。
      jsonPayload = await readJsonBody(req, 2 * 1024 * 1024);
      if (jsonPayload && jsonPayload.uploadId) uploadId = String(jsonPayload.uploadId);
    }
    const entry = UPLOADS.get(uploadId);
    if (entry === undefined) {
      sendError(res, 404, 'upload/unknown', '上传会话已失效，请重新选择文件', { uploadId });
      return;
    }

    if (endpoint === '/upload/chunk') {
      /*
       * 分片优先走 JSON + base64：部分运行环境（桌面端外壳/代理）处理不了
       * 一两兆的原始 octet-stream 请求体，会直接把它丢掉，表现就是「上传了但没反应」。
       * JSON 是这条链路上被反复验证过的形态，因此默认走它；原始字节作为回退。
       */
      let chunkBytes = null;
      const media = outerMedia;
      if (media.includes('json')) {
        const encoded = jsonPayload && typeof jsonPayload.dataBase64 === 'string' ? jsonPayload.dataBase64 : '';
        if (encoded === '') {
          sendError(res, 400, 'request/invalid-body', '分片请求缺少 dataBase64');
          return;
        }
        chunkBytes = Buffer.from(encoded, 'base64');
      } else {
        const read = await readRequestBody(req, UPLOAD_CHUNK_BYTES);
        if (read.tooLarge === true) {
          sendError(res, 413, 'upload/chunk-too-large', `单次分片超过 ${UPLOAD_CHUNK_BYTES} 字节上限`);
          return;
        }
        if (read.aborted === true) return;
        if (read.error !== undefined) {
          sendError(res, 400, 'request/invalid-body', `分片读取失败：${messageOf(read.error)}`);
          return;
        }
        chunkBytes = read.body;
      }
      if (chunkBytes.byteLength > UPLOAD_CHUNK_BYTES) {
        sendError(res, 413, 'upload/chunk-too-large', `单次分片超过 ${UPLOAD_CHUNK_BYTES} 字节上限`);
        return;
      }
      await appendFile(entry.file, chunkBytes);
      entry.chunks += 1;
      routeLog(`upload chunk id=${uploadId} index=${entry.chunks} bytes=${chunkBytes.byteLength}`);
      sendJson(res, 200, { ok: true, received: entry.chunks });
      return;
    }

    // /upload/finish
    const service = deps.getService();
    if (service === undefined) {
      sendError(res, 503, 'service/unavailable', '面试直通室服务尚未就绪，请稍后重试', { service: 'interviewRoom' });
      return;
    }
    UPLOADS.delete(uploadId);
    const bytes = await readFile(entry.file);
    await unlink(entry.file).catch(() => {});
    routeLog(`upload finish id=${uploadId} name=${entry.name} bytes=${bytes.byteLength}`);
    try {
      const result = await service.importResume({
        sessionId: entry.sessionId,
        cwd: entry.cwd,
        name: entry.name,
        bytes,
      });
      routeLog(`upload done id=${uploadId} bytes=${bytes.byteLength}`);
      sendJson(res, 200, { ok: true, ...(result ?? {}) });
    } catch (error) {
      const normalized = normalizeError(error);
      routeLog(`upload fail id=${uploadId} code=${normalized.code} msg=${normalized.message}`);
      sendError(res, normalized.status ?? 500, normalized.code, normalized.message, normalized.details);
    }
  } catch (error) {
    const normalized = normalizeError(error);
    routeLog(`upload error ${normalized.code} ${normalized.message}`);
    sendError(res, normalized.status ?? 500, normalized.code, normalized.message, normalized.details);
  }
}

/** 上传临时目录：优先放进 profile，其次系统临时目录。 */
function uploadsDir() {
  const base = process.env.DSH_PROFILE_DIR;
  if (typeof base === 'string' && base !== '') return path.join(base, '.interview-room', 'uploads');
  return path.join(process.env.TEMP ?? process.env.TMP ?? '/tmp', 'interview-room-uploads');
}

/** 清掉超过 TTL 的分片暂存，避免异常退出后堆积。 */
function sweepUploads() {
  const now = Date.now();
  for (const [id, entry] of UPLOADS) {
    if (now - entry.createdAt <= UPLOAD_TTL_MS) continue;
    UPLOADS.delete(id);
    unlink(entry.file).catch(() => {});
  }
}

/**
 * 读取 JSON 请求体（分片上传的控制面请求都很小）。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @param {number} limit - 上限字节数。
 * @returns {Promise<object|null>} 解析后的对象。
 */
async function readJsonBody(req, limit) {
  const read = await readRequestBody(req, limit);
  if (read.tooLarge === true || read.error !== undefined || read.aborted === true) return null;
  return parseJsonBody(read.body) ?? null;
}

/**
 * `POST /api/interview-room/resume/upload` —— 原始字节上传简历。
 *
 * 与 JSON 版 `/resume` 的区别：请求体就是文件本身（`application/octet-stream`），
 * 不再先转 base64 再塞进 JSON。这样客户端少一次 33% 的字符串放大、宿主少一次
 * 大 JSON 解析，几十 MB 的简历也不会把渲染进程的字符串堆拖垮。
 *
 * 查询参数：sessionId、cwd（可选）、name（文件名，必填）。
 *
 * @param {{ getService: () => object|undefined }} deps - 服务访问器。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @param {import('node:http').ServerResponse} res - 响应。
 * @returns {Promise<void>} 无返回。
 */
async function handleResumeUpload(deps, req, res) {
  if (req.method !== 'POST') {
    sendMethodNotAllowed(res, ['POST']);
    return;
  }
  let query;
  try {
    query = new URL(req.url ?? '/', 'http://dsh.internal').searchParams;
  } catch {
    sendError(res, 400, 'request/invalid-query', '查询参数无法解析');
    return;
  }
  const name = query.get('name') ?? '';
  if (name === '') {
    sendError(res, 400, 'request/invalid-query', '缺少文件名参数 name');
    return;
  }
  const startedAt = Date.now();
  const read = await readRequestBody(req, MAX_UPLOAD_BYTES);
  if (read.tooLarge === true) {
    routeLog(`upload too-large ms=${Date.now() - startedAt}`);
    sendError(res, 413, 'request/too-large', `文件超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB 上限`, { limitBytes: MAX_UPLOAD_BYTES }, { connection: 'close' });
    return;
  }
  if (read.aborted === true) {
    routeLog(`upload aborted ms=${Date.now() - startedAt}`);
    return;
  }
  if (read.error !== undefined) {
    routeLog(`upload read-error ms=${Date.now() - startedAt} ${messageOf(read.error)}`);
    sendError(res, 400, 'request/invalid-body', `请求体读取失败：${messageOf(read.error)}`);
    return;
  }

  const service = deps.getService();
  if (service === undefined) {
    sendError(res, 503, 'service/unavailable', '面试直通室服务尚未就绪，请稍后重试', { service: 'interviewRoom' });
    return;
  }
  routeLog(`upload start name=${name} bytes=${read.body.byteLength} ms=${Date.now() - startedAt}`);
  try {
    const result = await service.importResume({
      sessionId: query.get('sessionId') ?? '',
      cwd: query.get('cwd') ?? undefined,
      name,
      mime: requestMediaType(req) || undefined,
      bytes: read.body,
    });
    routeLog(`upload ok bytes=${read.body.byteLength} ms=${Date.now() - startedAt}`);
    sendJson(res, 200, { ok: true, ...(result ?? {}) });
  } catch (error) {
    const normalized = normalizeError(error);
    routeLog(`upload fail code=${normalized.code} ms=${Date.now() - startedAt} msg=${normalized.message}`);
    sendError(res, normalized.status ?? 500, normalized.code, normalized.message, normalized.details);
  }
}

/**
 * 把上传链路的每一步追加到 `<profile>/.interview-room/route.log`。
 *
 * 假死类问题最缺的是「请求到底有没有到宿主、卡在哪一步」。日志只写关键行，
 * 失败不影响主流程。
 *
 * @param {string} line - 单行内容。
 */
function routeLog(line) {
  try {
    /* 单元测试也会调处理器：不要把测试流量写进用户真实日志。 */
    if (process.env.NODE_TEST_CONTEXT) return;
    /* 和分片暂存用同一个根目录：宿主若没有 DSH_PROFILE_DIR，日志也会落到临时目录而不是消失。 */
    const dir = path.dirname(uploadsDir());
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, 'route.log'), `${new Date().toISOString()} ${line}\n`, 'utf8');
  } catch {
    /* 日志失败不影响请求 */
  }
}

/**
 * `GET /api/interview-room/artifact` —— 下载房间内产物。
 * @param {{ getService: () => object|undefined }} deps - 服务访问器。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @param {import('node:http').ServerResponse} res - 响应。
 * @returns {Promise<void>} 无返回。
 */
async function handleArtifactDownload(deps, req, res) {
  const service = deps.getService();
  if (service === undefined) {
    sendError(res, 503, 'service/unavailable', '面试直通室服务尚未就绪', { service: 'interviewRoom' });
    return;
  }
  let query;
  try {
    query = new URL(req.url ?? '/', 'http://dsh.internal').searchParams;
  } catch {
    sendError(res, 400, 'request/invalid-query', '查询参数无法解析');
    return;
  }
  const artifact = await service.resolveArtifact({
    sessionId: query.get('sessionId') ?? '',
    cwd: query.get('cwd') ?? undefined,
    path: query.get('path') ?? '',
  });

  const { readFile } = await import('node:fs/promises');
  const bytes = await readFile(artifact.absolute);
  const filename = encodeURIComponent(artifact.name);
  try {
    res.writeHead(200, {
      'content-type': artifact.contentType,
      'content-length': bytes.byteLength,
      'content-disposition': `attachment; filename*=UTF-8''${filename}`,
      'cache-control': 'no-store',
    });
    res.end(bytes);
  } catch {
    safeDestroy(res);
  }
}

/**
 * 应用与内置 `/api` 桥相同的 cookie / Host / Origin 校验。
 * @returns {boolean} 是否允许继续。
 */
function authenticate(ctx, req, res) {
  let connection;
  try {
    connection = typeof ctx?.get === 'function' ? ctx.get('connection') : undefined;
  } catch (error) {
    logWarn(ctx, `interview-room: 读取 connection 服务失败：${messageOf(error)}`);
    sendText(res, 403, 'forbidden');
    return false;
  }
  if (connection === undefined || typeof connection.requestRejection !== 'function') {
    sendText(res, 503, 'service/unavailable');
    return false;
  }
  let rejection;
  try {
    rejection = connection.requestRejection(req);
  } catch (error) {
    logWarn(ctx, `interview-room: 请求信任校验失败：${messageOf(error)}`);
    sendText(res, 403, 'forbidden');
    return false;
  }
  if (rejection === undefined) return true;
  if (typeof rejection === 'number' && rejection >= 400 && rejection <= 599) {
    sendText(res, rejection, rejection === 401 ? 'unauthorized' : 'forbidden');
  } else {
    sendText(res, 403, 'forbidden');
  }
  return false;
}

/** 取请求 pathname。 */
function requestPath(req) {
  const raw = typeof req?.url === 'string' ? req.url : '/';
  try {
    return new URL(raw, 'http://dsh.internal').pathname;
  } catch {
    return undefined;
  }
}

/** 去掉前缀得到端点。 */
function endpointOf(pathname) {
  if (pathname === ROUTE_PREFIX) return '';
  if (pathname.startsWith(`${ROUTE_PREFIX}/`)) return pathname.slice(ROUTE_PREFIX.length);
  return undefined;
}

/** 请求 content-type（去参数、小写）。 */
function requestMediaType(req) {
  const raw = req?.headers?.['content-type'];
  if (typeof raw !== 'string') return '';
  return raw.split(';', 1)[0].trim().toLowerCase();
}

/** 解析 JSON 请求体。 */
function parseJsonBody(body) {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}

/**
 * 缓冲请求体，超限即停。
 * @returns {Promise<{ body?: Buffer, tooLarge?: true, aborted?: true, error?: unknown }>} 结果。
 */
function readRequestBody(req, limit) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      req.off('close', onClose);
      resolve(result);
    };
    function onData(chunk) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.byteLength;
      if (total > limit) {
        try {
          req.pause();
        } catch {
          /* 流已结束 */
        }
        settle({ tooLarge: true });
        return;
      }
      chunks.push(buffer);
    }
    function onEnd() {
      settle({ body: Buffer.concat(chunks) });
    }
    function onError(error) {
      settle({ error });
    }
    function onAborted() {
      settle({ aborted: true });
    }
    function onClose() {
      if (req.readableEnded !== true) settle({ aborted: true });
    }
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('error', onError);
    req.once('aborted', onAborted);
    req.once('close', onClose);
  });
}

/** 发送 JSON。 */
function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded === true) return;
  const body = JSON.stringify(payload);
  try {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store',
      ...extraHeaders,
    });
    res.end(body);
  } catch {
    safeDestroy(res);
  }
}

/** 发送错误（稳定 code）。 */
function sendError(res, status, code, message, details, extraHeaders = {}) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  sendJson(res, status, { ok: false, error }, extraHeaders);
}

/** 发送纯文本。 */
function sendText(res, status, text) {
  if (res.writableEnded === true) return;
  try {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end(text);
  } catch {
    safeDestroy(res);
  }
}

/** 405。 */
function sendMethodNotAllowed(res, allow) {
  sendError(res, 405, 'route/method-not-allowed', `该接口只接受 ${allow.join(', ')}`, { allow }, { allow: allow.join(', ') });
}

/** 尽力销毁响应。 */
function safeDestroy(res) {
  try {
    res.destroy();
  } catch {
    /* 连接已断开 */
  }
}

/** 特征检测的告警日志。 */
function logWarn(ctx, message) {
  const logger = ctx?.logger;
  if (logger !== undefined && typeof logger.warn === 'function') logger.warn(message);
}

export { InterviewRoomError };
