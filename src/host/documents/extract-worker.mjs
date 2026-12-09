/**
 * 简历文本抽取的 worker 入口。
 *
 * 宿主线程负责超时与 `terminate()`：即使某个畸形文件让解析器进入死循环，
 * 也只会烧掉这个 worker，主进程（以及整个 GUI）照常响应。
 *
 * 消息协议：
 *   postMessage({ name, ext, bytes: Uint8Array })  →  { ok: true, text, meta }
 *   postMessage({ name, ext, bytes })              →  { ok: false, code, message }
 */

import { parentPort, workerData } from 'node:worker_threads';

import { documentError } from './errors.js';
import { extractText } from './index.js';

/**
 * 把任意异常转成可回传的普通对象。
 * @param {unknown} error
 */
function failure(error) {
  if (error && typeof error === 'object' && error.name === 'DocumentError') {
    return { ok: false, code: String(error.code || 'EXTRACT_FAILED'), message: String(error.message || '') };
  }
  const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'EXTRACT_FAILED';
  return { ok: false, code, message: error instanceof Error ? error.message : String(error) };
}

async function run() {
  const payload = workerData || {};
  const bytes = payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes || []);
  try {
    const result = await extractText({ name: payload.name, ext: payload.ext, bytes: Buffer.from(bytes) });
    parentPort.postMessage({ ok: true, text: result.text, meta: result.meta });
  } catch (error) {
    parentPort.postMessage(failure(error));
  }
}

void run();
