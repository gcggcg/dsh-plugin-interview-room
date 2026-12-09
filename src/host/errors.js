/**
 * 面试直通室 — 统一错误类型。
 *
 * 每个失败都带稳定的 `code` 与中文 `message`，HTTP 层直接映射为
 * `{ ok:false, error:{ code, message, details } }`，Agent 工具层直接抛给模型，
 * 两条路径共用同一份语义（见 CONTRACT.md「一个操作两种调用者」）。
 *
 * @module dsh-plugin-interview-room/host/errors
 */

/** 业务错误：可安全展示给用户。 */
export class InterviewRoomError extends Error {
  /**
   * @param {string} code - 稳定错误码，如 `RESUME/UNSUPPORTED`。
   * @param {string} message - 中文可读原因。
   * @param {{ status?: number, details?: unknown }} [options] - HTTP 状态与附加信息。
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'InterviewRoomError';
    this.code = code;
    this.status = options.status ?? 400;
    this.details = options.details;
  }
}

/** 把任意异常收敛成 `{ code, message, status, details }`，永不抛出。 */
export function normalizeError(error) {
  if (error instanceof InterviewRoomError) {
    return { code: error.code, message: error.message, status: error.status, details: error.details };
  }
  const code = typeof error?.code === 'string' && error.code !== 'ERR_ASSERTION' ? error.code : 'ROOM/INTERNAL';
  const message = typeof error?.message === 'string' && error.message !== '' ? error.message : '未知错误';

  // engine：缺输入属流程问题（400），模型输出不可用属上游问题（502）。
  if (code === 'ENGINE_MISSING_INPUT') return { code, message, status: 400 };
  if (code === 'ENGINE_BAD_OUTPUT') return { code, message, status: 502 };

  // documents：格式/解析/写入问题都可以直接展示给用户补操作。
  if (error?.name === 'DocumentError' || code.startsWith('EXTRACT_') || code.startsWith('RESUME_') || code.startsWith('DOCX_')) {
    return { code, message, status: 400 };
  }

  return { code, message, status: 500 };
}

/** 取一条异常的可读文本。 */
export function messageOf(error) {
  return typeof error?.message === 'string' && error.message !== '' ? error.message : String(error);
}

/** 断言条件，失败时抛出业务错误。 */
export function ensure(condition, code, message, options) {
  if (!condition) throw new InterviewRoomError(code, message, options);
}

/** 校验并返回会话标识（只允许有限字符集，防止路径穿越）。 */
export function requireSessionId(value) {
  if (typeof value !== 'string') throw new InterviewRoomError('SESSION/INVALID', '缺少会话标识 sessionId');
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9._:@-]{1,160}$/.test(trimmed) || trimmed.includes('..')) {
    throw new InterviewRoomError('SESSION/INVALID', '会话标识 sessionId 格式不合法');
  }
  return trimmed;
}
