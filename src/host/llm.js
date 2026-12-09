/**
 * 面试直通室 — LLM 适配层。
 *
 * 复用 DSH 已绑定的默认模型（`agentDefaultModel`）与 `llm` 服务，不引入任何
 * 第二套模型配置。对上层只暴露一个「给我 JSON」的入口：
 *
 *   const llm = createLlm(ctx);
 *   const data = await llm.callJson(SYSTEM, USER, { maxTokens: 4096 });
 *
 * 这样 engine 层是完全可离线单测的纯函数（注入 callJson 即可），而真实调用、
 * 重试、超时、围栏剥离、JSON 修复都收敛在这里。
 *
 * @module dsh-plugin-interview-room/host/llm
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { InterviewRoomError, messageOf } from './errors.js';

/** 默认单次调用超时（毫秒）。 */
const DEFAULT_TIMEOUT_MS = 180_000;

/**
 * 创建 LLM 适配器。
 * @param {object} ctx - 插件上下文（延迟取服务，找不到时给出明确错误）。
 * @param {{ logger?: object }} [options] - 依赖注入。
 * @returns {{ available: () => boolean, selection: () => { provider: string, model: string }, callJson: (system: string, user: string, opts?: object) => Promise<object>, streamText: (system: string, user: string, opts?: object) => Promise<string> }}
 */
export function createLlm(ctx, options = {}) {
  const logger = options.logger;
  const prefsPath = typeof options.prefsPath === 'string' ? options.prefsPath : '';

  /* 房间内选择的模型。宿主有时无法把选择写回配置（没有 entry / configEditor 时
     `saveSelection` 会静默返回），所以这里保留一个插件级覆盖，确保选择真正生效。 */
  let override;
  const loadOverride = () => {
    if (!prefsPath || !existsSync(prefsPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(prefsPath, 'utf8'));
      if (typeof parsed?.provider === 'string' && typeof parsed?.model === 'string') {
        override = { provider: parsed.provider, model: parsed.model };
      }
    } catch {
      /* 配置损坏时忽略，回退到宿主默认模型 */
    }
  };
  loadOverride();

  /** 记录房间内选择的模型（并尝试写回 DSH 默认模型）。 */
  const setModel = async (next) => {
    const provider = String(next?.provider ?? '');
    const model = String(next?.model ?? '');
    if (provider === '' || model === '') throw new InterviewRoomError('MODEL/INVALID', '请选择要使用的模型');
    override = { provider, model };
    if (prefsPath) {
      try {
        mkdirSync(path.dirname(prefsPath), { recursive: true });
        writeFileSync(prefsPath, JSON.stringify({ provider, model }, null, 2), 'utf8');
      } catch (error) {
        logger?.warn?.(`interview-room: 保存模型偏好失败：${messageOf(error)}`);
      }
    }
    const service = safeGet(ctx, 'agentDefaultModel');
    if (service !== undefined && typeof service.saveSelection === 'function') {
      try {
        await service.saveSelection({ provider, model });
      } catch (error) {
        logger?.warn?.(`interview-room: 写回 DSH 默认模型失败：${messageOf(error)}`);
      }
    }
    return { provider, model };
  };

  /** 读取当前模型选择：房间覆盖优先，其次是 DSH 默认模型。 */
  const selection = () => {
    if (override !== undefined) return { provider: override.provider, model: override.model };
    const service = safeGet(ctx, 'agentDefaultModel');
    if (service === undefined || typeof service.currentSelection !== 'function') {
      throw new InterviewRoomError('LLM/UNAVAILABLE', '当前会话没有可用的默认模型，请先在设置里选择一个模型', { status: 503 });
    }
    const current = service.currentSelection();
    if (current === undefined || current === null || typeof current.provider !== 'string' || typeof current.model !== 'string') {
      throw new InterviewRoomError('LLM/UNAVAILABLE', '读取默认模型失败，请先选择一个模型再试', { status: 503 });
    }
    return { provider: current.provider, model: current.model, reasoningEffort: current.reasoningEffort };
  };

  /** 流式聚合成完整文本。 */
  const streamText = async (system, user, opts = {}) => {
    const llm = safeGet(ctx, 'llm');
    if (llm === undefined || typeof llm.stream !== 'function') {
      throw new InterviewRoomError('LLM/UNAVAILABLE', 'llm 服务不可用，无法调用模型', { status: 503 });
    }
    const target = selection();
    const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const onAbort = () => controller.abort(new Error('已取消'));
    if (opts.signal !== undefined) {
      if (opts.signal.aborted) controller.abort(opts.signal.reason);
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(new Error(`模型调用超时（${Math.round(timeoutMs / 1000)} 秒）`)), timeoutMs);
    timer.unref?.();

    const request = {
      provider: target.provider,
      model: target.model,
      system: typeof system === 'string' && system !== '' ? system : undefined,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      maxTokens: Number.isFinite(opts.maxTokens) ? opts.maxTokens : 4096,
      temperature: Number.isFinite(opts.temperature) ? opts.temperature : 0.4,
      signal: controller.signal,
    };
    if (typeof opts.sessionId === 'string') request.sessionId = opts.sessionId;
    if (typeof target.reasoningEffort === 'string') request.reasoningEffort = target.reasoningEffort;

    let text = '';
    try {
      const chunks = llm.stream(request);
      for await (const chunk of chunks) {
        if (chunk === null || typeof chunk !== 'object') continue;
        if (chunk.type === 'text-delta') {
          if (typeof chunk.delta === 'string') text += chunk.delta;
          else if (typeof chunk.text === 'string') text += chunk.text;
          else if (typeof chunk.content === 'string') text += chunk.content;
          continue;
        }
        /* 部分适配层直接给整段 text 事件 */
        if (chunk.type === 'text') {
          if (typeof chunk.text === 'string') text += chunk.text;
          else if (typeof chunk.delta === 'string') text += chunk.delta;
          continue;
        }
        if (chunk.type === 'finish') {
          const reason = chunk.reason;
          const kind = typeof reason === 'string' ? reason : reason?.kind;
          if (kind === 'error') {
            const failure = chunk.failure ?? reason?.failure;
            throw new InterviewRoomError('LLM/FAILED', `模型调用失败：${messageOf(failure) || '未知原因'}`, { status: 502 });
          }
          if (kind === 'aborted') {
            throw new InterviewRoomError('LLM/ABORTED', '模型调用已中断', { status: 499 });
          }
        }
      }
    } catch (error) {
      if (error instanceof InterviewRoomError) throw error;
      if (controller.signal.aborted) {
        throw new InterviewRoomError('LLM/ABORTED', messageOf(controller.signal.reason) || '模型调用已中断', { status: 499 });
      }
      throw new InterviewRoomError('LLM/FAILED', `模型调用失败：${messageOf(error)}`, { status: 502 });
    } finally {
      clearTimeout(timer);
      if (opts.signal !== undefined) opts.signal.removeEventListener?.('abort', onAbort);
    }

    if (text.trim() === '') {
      if (opts._retried !== true) {
        /* 一次重试：略降温度并明确要求直接输出，避免模型只产出思考过程 */
        return streamText(
          system,
          `${user}\n\n注意：上一次调用没有返回任何正文内容。请直接输出最终结果，不要输出思考过程。`,
          { ...opts, _retried: true, temperature: 0.2 },
        );
      }
      throw new InterviewRoomError(
        'LLM/EMPTY',
        '模型没有返回任何内容（可能输出过长被截断，或模型只返回了思考过程）。请重试，或换一个模型再试。',
        { status: 502 },
      );
    }
    return text;
  };

  /** 调一次模型并解析出 JSON 对象。 */
  const callJson = async (system, user, opts = {}) => {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const suffix =
        attempt === 0
          ? ''
          : `\n\n注意：你上一次的输出无法被 JSON.parse 解析（${messageOf(lastError)}）。请只输出一个合法的 JSON 对象，不要包含任何解释、注释或 Markdown 代码围栏。`;
      const raw = await streamText(system, user + suffix, opts);
      const parsed = parseJsonLoose(raw);
      if (parsed !== undefined && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      if (parsed !== undefined && Array.isArray(parsed)) return { items: parsed };
      lastError = new Error(raw.slice(0, 200));
      logger?.warn?.(`interview-room: 第 ${attempt + 1} 次模型输出不是合法 JSON`);
    }
    throw new InterviewRoomError('LLM/BAD_JSON', '模型返回的内容不是合法 JSON，请重试', { status: 502 });
  };

  return {
    available: () => {
      try {
        selection();
        return safeGet(ctx, 'llm') !== undefined;
      } catch {
        return false;
      }
    },
    selection,
    setModel,
    streamText,
    callJson,
  };
}

/**
 * 宽松地解析模型输出：剥围栏、截取首尾大括号、修补尾随逗号。
 * @param {string} raw - 模型原始输出。
 * @returns {unknown} 解析结果，失败返回 `undefined`。
 */
export function parseJsonLoose(raw) {
  if (typeof raw !== 'string') return undefined;
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const direct = tryParse(text);
  if (direct !== undefined) return direct;

  const start = text.search(/[[{]/);
  if (start < 0) return undefined;
  const candidates = [];
  const lastBrace = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (lastBrace > start) candidates.push(text.slice(start, lastBrace + 1));
  for (const candidate of candidates) {
    const repaired = candidate
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2018\u2019]/g, "'");
    const parsed = tryParse(repaired);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

/** 尝试 JSON.parse，失败返回 `undefined`。 */
function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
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
