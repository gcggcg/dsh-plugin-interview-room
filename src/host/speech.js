/**
 * 面试直通室 — 语音输入适配。
 *
 * 需求：支持用 DSH 平台已绑定的语音模型作答；没有可用语音模型时明确提示手写。
 * 因此这里只做「探测 + 转写」，绝不假设某家 provider 一定存在：
 *
 * - `speechInfo(ctx)`        → 给 UI 探测能力（是否有 provider、语言、提示语）；
 * - `transcribe(ctx, req)`   → 音频字节转文字。
 *
 * 注意：本 profile 默认没有安装 `@deepseek-ai/dsh-experimental-voice-input-bundle`，
 * 所以 `speechToText` 大概率 0 provider —— 这正是「手写」提示要覆盖的路径。
 *
 * @module dsh-plugin-interview-room/host/speech
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { InterviewRoomError, messageOf } from './errors.js';

/** 手写兜底提示语（与 UI 文案保持一致）。 */
export const TYPING_HINT = '当前未检测到可用的语音模型，请手写输入答案';

/** 单次音频上限：2 分钟 16kHz 16bit 单声道约 3.8MB，留足余量。 */
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

/** 语音配置落盘位置：`<profile>/.interview-room/speech.json`。 */
export function speechSettingsPath() {
  const env = process.env;
  const base = typeof env.DSH_PROFILE_DIR === 'string' && env.DSH_PROFILE_DIR !== ''
    ? env.DSH_PROFILE_DIR
    : typeof env.TEMP === 'string'
      ? env.TEMP
      : '.';
  return path.join(base, '.interview-room', 'speech.json');
}

/**
 * 读取语音设置（默认关闭）。
 *
 * 文件格式：`{ "enabled": true, "baseUrl": "https://host/v1", "apiKey": "…", "model": "…" }`
 * 环境变量 `INTERVIEW_ROOM_ASR_URL/KEY/MODEL` 可用于运维覆盖。
 *
 * @returns {{ enabled: boolean, baseUrl: string, apiKey: string, model: string }} 设置。
 */
export function readSpeechSettings() {
  const env = process.env;
  const settings = { enabled: false, baseUrl: '', apiKey: '', model: '' };

  const file = speechSettingsPath();
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      settings.enabled = parsed?.enabled === true;
      settings.baseUrl = String(parsed?.baseUrl ?? '').trim().replace(/\/+$/, '');
      settings.apiKey = String(parsed?.apiKey ?? '').trim();
      settings.model = String(parsed?.model ?? '').trim();
    } catch {
      /* 配置损坏时按未启用处理 */
    }
  }

  const envUrl = typeof env.INTERVIEW_ROOM_ASR_URL === 'string' ? env.INTERVIEW_ROOM_ASR_URL.trim().replace(/\/+$/, '') : '';
  const envModel = typeof env.INTERVIEW_ROOM_ASR_MODEL === 'string' ? env.INTERVIEW_ROOM_ASR_MODEL.trim() : '';
  if (envUrl !== '' && envModel !== '') {
    settings.enabled = true;
    settings.baseUrl = envUrl;
    settings.model = envModel;
    settings.apiKey = typeof env.INTERVIEW_ROOM_ASR_KEY === 'string' ? env.INTERVIEW_ROOM_ASR_KEY.trim() : settings.apiKey;
  }
  return settings;
}

/** 对外展示的设置（绝不返回完整 key）。 */
export function publicSpeechSettings() {
  const settings = readSpeechSettings();
  return {
    enabled: settings.enabled,
    baseUrl: settings.baseUrl,
    model: settings.model,
    hasKey: settings.apiKey !== '',
    keyHint: settings.apiKey === '' ? '' : `••••${settings.apiKey.slice(-4)}`,
    ready: settings.enabled && settings.baseUrl !== '' && settings.model !== '',
  };
}

/**
 * 保存语音设置（未提供的字段保持不变）。
 * @param {{ enabled?: boolean, baseUrl?: string, apiKey?: string, model?: string }} patch - 变更。
 * @returns {ReturnType<typeof publicSpeechSettings>} 保存后的公开设置。
 */
export function writeSpeechSettings(patch = {}) {
  const current = readSpeechSettings();
  const next = {
    enabled: patch.enabled === undefined ? current.enabled : patch.enabled === true,
    baseUrl: patch.baseUrl === undefined ? current.baseUrl : String(patch.baseUrl).trim().replace(/\/+$/, ''),
    apiKey: patch.apiKey === undefined || patch.apiKey === '' ? current.apiKey : String(patch.apiKey).trim(),
    model: patch.model === undefined ? current.model : String(patch.model).trim(),
  };
  if (next.enabled) {
    if (!/^https?:\/\//i.test(next.baseUrl)) {
      throw new InterviewRoomError('SPEECH/CONFIG_INVALID', '语音服务地址必须以 http:// 或 https:// 开头', { status: 400 });
    }
    if (next.model === '') {
      throw new InterviewRoomError('SPEECH/CONFIG_INVALID', '请填写语音识别模型名，例如 Qwen/Qwen3-ASR-1.7B', { status: 400 });
    }
  }
  const file = speechSettingsPath();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
  return publicSpeechSettings();
}

/**
 * 测试语音服务是否可用（OpenAI 兼容：`GET {baseUrl}/models`）。
 * @param {object} [override] - 未保存时临时测试的配置。
 * @returns {Promise<{ ok: boolean, models?: string[], modelAvailable?: boolean, message: string }>} 测试结果。
 */
export async function testSpeechSettings(override = {}) {
  const base = readSpeechSettings();
  const baseUrl = String(override.baseUrl ?? base.baseUrl).trim().replace(/\/+$/, '');
  const apiKey = String(override.apiKey ?? '').trim() || base.apiKey;
  const model = String(override.model ?? base.model).trim();
  if (!/^https?:\/\//i.test(baseUrl)) {
    return { ok: false, message: '请先填写以 http:// 或 https:// 开头的服务地址' };
  }
  let response;
  try {
    response = await fetch(`${baseUrl}/models`, {
      headers: apiKey === '' ? {} : { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return { ok: false, message: `连接失败：${messageOf(error)}` };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, message: '鉴权失败，请检查 API Key' };
  }
  if (!response.ok) {
    return { ok: false, message: `服务返回 HTTP ${response.status}` };
  }
  let models = [];
  try {
    const payload = await response.json();
    models = (Array.isArray(payload?.data) ? payload.data : []).map((entry) => String(entry?.id ?? '')).filter((id) => id !== '');
  } catch {
    return { ok: true, message: '连接成功（但模型清单无法解析，请确认该服务兼容 OpenAI /models）' };
  }
  const modelAvailable = model === '' ? undefined : models.includes(model);
  return {
    ok: true,
    models,
    modelAvailable,
    message: modelAvailable === false
      ? `连接成功，但模型清单里没有「${model}」，请确认模型名`
      : `连接成功，可用模型 ${models.length} 个`,
  };
}

/**
 * 远程 ASR 配置（仅启用且填写完整时返回）。
 * @returns {{ baseUrl: string, apiKey: string, model: string } | undefined} 配置。
 */
export function remoteAsrConfig() {
  const settings = readSpeechSettings();
  if (!settings.enabled || settings.baseUrl === '' || settings.model === '') return undefined;
  return { baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: settings.model };
}

/**
 * 探测语音能力。
 * @param {object} ctx - 插件上下文。
 * @returns {{ available: boolean, providers: Array<{ id: string, name: string, location?: string, languages?: string[] }>, selection?: unknown, hint: string }}
 */
export function speechInfo(ctx) {
  const remote = remoteAsrConfig();
  const service = safeGet(ctx, 'speechToText');
  if (service === undefined) {
    if (remote !== undefined) {
      return {
        available: true,
        remote: true,
        providers: [{ id: 'remote-asr', name: `远程 ASR（${remote.model}）`, location: 'cloud', languages: ['zh', 'en'] }],
        hint: '按住麦克风开始说话，松开后自动转写',
      };
    }
    return { available: false, providers: [], hint: TYPING_HINT };
  }
  let providers = [];
  try {
    const snapshot = typeof service.snapshot === 'function' ? service.snapshot() : undefined;
    if (snapshot !== undefined && Array.isArray(snapshot.providers)) providers = snapshot.providers;
    else if (typeof service.listProviders === 'function') providers = service.listProviders();
  } catch (error) {
    return { available: false, providers: [], hint: TYPING_HINT, reason: messageOf(error) };
  }

  const normalized = providers.map((provider) => ({
    id: String(provider?.id ?? provider?.providerId ?? ''),
    name: String(provider?.name ?? provider?.id ?? '语音模型'),
    location: provider?.location,
    languages: Array.isArray(provider?.languages) ? provider.languages : undefined,
  }));
  const usable = normalized.filter((provider) => provider.id !== '');
  if (usable.length === 0 && remote !== undefined) {
    return {
      available: true,
      remote: true,
      providers: [{ id: 'remote-asr', name: `远程 ASR（${remote.model}）`, location: 'cloud', languages: ['zh', 'en'] }],
      hint: '按住麦克风开始说话，松开后自动转写',
    };
  }
  let selection;
  try {
    const snapshot = typeof service.snapshot === 'function' ? service.snapshot() : undefined;
    selection = snapshot?.selection;
  } catch {
    /* 快照不可用不影响能力判断 */
  }
  return {
    available: usable.length > 0,
    providers: usable,
    selection,
    hint: usable.length > 0 ? '按住麦克风开始说话，松开后自动转写' : TYPING_HINT,
  };
}

/**
 * 把音频转成文字。
 * @param {object} ctx - 插件上下文。
 * @param {{ audio: Uint8Array, mime?: string, language?: string }} request - 音频与语言。
 * @returns {Promise<{ text: string, seconds?: number, providerId?: string }>} 转写结果。
 */
export async function transcribe(ctx, request) {
  const audio = request?.audio;
  if (!(audio instanceof Uint8Array) || audio.byteLength === 0) {
    throw new InterviewRoomError('SPEECH/EMPTY_AUDIO', '没有收到语音数据，请重新录音', { status: 400 });
  }
  if (audio.byteLength > MAX_AUDIO_BYTES) {
    throw new InterviewRoomError('SPEECH/TOO_LARGE', '语音内容太大（上限 8MB），请截短或压缩后重试', { status: 413 });
  }
  const language = typeof request?.language === 'string' && request.language !== '' ? request.language : 'zh';

  const service = safeGet(ctx, 'speechToText');
  const info = speechInfo(ctx);
  if (service === undefined || !info.available) {
    /* DSH 没有绑定语音模型时，退回 OpenAI 兼容的远程 ASR。 */
    const remote = remoteAsrConfig();
    if (remote === undefined) {
      throw new InterviewRoomError('SPEECH/UNAVAILABLE', TYPING_HINT, { status: 503 });
    }
    return transcribeRemote(remote, { audio, language, mime: request?.mime, signal: request?.signal });
  }
  if (info.remote === true) {
    const remote = remoteAsrConfig();
    if (remote !== undefined) return transcribeRemote(remote, { audio, language, mime: request?.mime, signal: request?.signal });
  }

  let spec;
  try {
    spec = service.resolve({
      audio,
      language,
      ...(request?.providerId !== undefined ? { providerId: request.providerId } : {}),
    });
  } catch (error) {
    throw new InterviewRoomError('SPEECH/RESOLVE_FAILED', `无法准备语音模型：${messageOf(error)}`, { status: 502 });
  }

  try {
    const result = await service.transcribe(spec, request?.signal);
    const text = typeof result?.text === 'string' ? result.text.trim() : '';
    if (text === '') {
      throw new InterviewRoomError('SPEECH/EMPTY_RESULT', '没有识别出内容，请换一段录音或手写输入', { status: 422 });
    }
    return { text, seconds: result?.audioSeconds, providerId: spec?.providerId };
  } catch (error) {
    if (error instanceof InterviewRoomError) throw error;
    throw new InterviewRoomError('SPEECH/FAILED', `语音识别失败：${messageOf(error)}`, { status: 502 });
  }
}

/** 安全地读一个可选服务。 */
function safeGet(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 调 OpenAI 兼容的 `/audio/transcriptions`。
 * @param {{ baseUrl: string, apiKey: string, model: string }} remote - 远程配置。
 * @param {{ audio: Uint8Array, language: string, mime?: string, signal?: AbortSignal }} request - 音频。
 * @returns {Promise<{ text: string, seconds?: number, providerId: string }>} 转写结果。
 */
async function transcribeRemote(remote, request) {
  const mime = typeof request.mime === 'string' && request.mime !== '' ? request.mime : 'audio/wav';
  const extension = mime.includes('webm') ? 'webm'
    : mime.includes('mp4') || mime.includes('m4a') ? 'm4a'
      : mime.includes('mpeg') ? 'mp3'
        : mime.includes('ogg') ? 'ogg'
          : mime.includes('opus') ? 'ogg'
            : mime.includes('flac') ? 'flac'
              : mime.includes('aac') ? 'aac'
                : mime.includes('amr') ? 'amr'
                  : 'wav';
  const form = new FormData();
  form.append('file', new Blob([request.audio], { type: mime }), `answer.${extension}`);
  form.append('model', remote.model);
  form.append('language', request.language);

  let response;
  try {
    response = await fetch(`${remote.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: remote.apiKey === '' ? {} : { authorization: `Bearer ${remote.apiKey}` },
      body: form,
      signal: request.signal,
    });
  } catch (error) {
    throw new InterviewRoomError('SPEECH/FAILED', `语音识别请求失败：${messageOf(error)}`, { status: 502 });
  }
  if (response.status === 401 || response.status === 403) {
    throw new InterviewRoomError('SPEECH/UNAUTHORIZED', '语音服务鉴权失败，请检查 ASR 密钥', { status: 502 });
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new InterviewRoomError('SPEECH/FAILED', `语音识别失败（HTTP ${response.status}）：${detail.slice(0, 160)}`, { status: 502 });
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new InterviewRoomError('SPEECH/FAILED', '语音服务返回了无法解析的结果', { status: 502 });
  }
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  if (text === '') {
    throw new InterviewRoomError('SPEECH/EMPTY_RESULT', '没有识别出内容，请换一段录音或手写输入', { status: 422 });
  }
  return { text, providerId: 'remote-asr', seconds: payload?.duration };
}
