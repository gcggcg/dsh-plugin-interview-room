/**
 * Public document API for the interview-room plugin.
 *
 * Every function in this module is called from the host core (no direct
 * dependency on Cordis / other plugin packages). Errors are typed:
 * `{ name: 'DocumentError', code, message }`.
 *
 *   extractText({ name, ext, bytes })        -> { text, meta }
 *   writeResume({ format, dir, baseName, doc }) -> { path, format }
 *   renderHtmlToPdf({ html, outPath })       -> { path }
 *   writeDocx({ doc, outPath })              -> { path }
 *   buildResumeHtml(doc) / buildResumeMarkdown(doc)
 *   buildCompareHtml({ title, changes, summary })
 *   buildCompareMarkdown({ title, changes, summary })
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

import { documentError } from './errors.js';
import { normalizeDoc, normalizeExt, normalizeFormat, sanitizeBaseName } from './model.js';
import { toBuffer } from './zip.js';
import { extractDocxText, writeDocx } from './docx.js';
import { extractPdfText } from './pdf-text.js';
import { renderHtmlToPdf } from './render.js';
import {
  buildResumeHtml,
  buildResumeMarkdown,
  buildResumeText,
  buildCompareHtml,
  buildCompareMarkdown,
} from './builders.js';

export { documentError, isDocumentError } from './errors.js';
export {
  buildResumeHtml,
  buildResumeMarkdown,
  buildResumeText,
  buildCompareHtml,
  buildCompareMarkdown,
} from './builders.js';
export { writeDocx } from './docx.js';
export { renderHtmlToPdf } from './render.js';

const BINARY_EXTS = new Set(['pdf', 'docx', 'doc']);
const TEXT_ENCODINGS = ['utf-8', 'utf-16le', 'utf-16be', 'gb18030', 'big5'];
/** 抽取超时：超过就杀掉 worker，避免畸形文件拖死宿主。 */
export const EXTRACT_TIMEOUT_MS = 20_000;
/** 单个文件解析上限（与客户端 25MB 上传上限一致，留一点协议开销余量）。 */
export const MAX_EXTRACT_BYTES = 26 * 1024 * 1024;

/* ------------------------------------------------------------------ *
 * extractText
 * ------------------------------------------------------------------ */

/**
 * Extract plain text + metadata from an uploaded resume file.
 * @param {{ name?: string, ext?: string, bytes?: Buffer|Uint8Array|ArrayBuffer }} input
 * @returns {Promise<{ text: string, meta: Record<string, any> }>}
 */
export async function extractText(input) {
  const src = input && typeof input === 'object' ? input : {};
  const ext = normalizeExt(src.ext, src.name);
  const buf = toBuffer(src.bytes);
  if (!buf.length) {
    throw documentError('EXTRACT_EMPTY_FILE', `上传的 ${src.name || '文件'} 是空文件，请重新导出后再试。`);
  }

  if (ext === 'pdf') return withMeta(extractPdfText(buf), 'pdf');
  if (ext === 'docx') return withMeta(extractDocxText(buf), 'docx');
  if (ext === 'doc') {
    throw documentError(
      'EXTRACT_UNSUPPORTED',
      '暂不支持旧版 .doc 格式：请用 Word 打开该文件，「另存为」.docx 后重新上传。',
      { ext },
    );
  }
  if (ext === 'txt' || ext === 'md' || ext === 'markdown' || ext === 'text') {
    return extractPlainText(buf, ext === 'text' ? 'txt' : ext);
  }
  if (BINARY_EXTS.has(ext)) return extractPdfText(buf);
  throw documentError(
    'EXTRACT_UNSUPPORTED',
    `暂不支持 .${ext || '未知'} 格式，请上传 PDF、DOCX、Markdown 或纯文本简历。`,
    { ext },
  );
}

/**
 * 在独立 worker 里抽取文本，带硬超时。
 *
 * 宿主进程用这个入口：PDF/DOCX 是外部输入，任何畸形文件都可能让解析器
 * 进入死循环或长时间占用 CPU（历史 bug：`/(\d+)\s+(\d+)\s+obj/g` 在大段
 * 十六进制串上回溯成 O(n²)，几百 KB 就能卡死整个宿主事件循环 → GUI 假死）。
 * 放进 worker 后，超时直接 `terminate()`，主线程永远保持可响应。
 *
 * @param {{ name?: string, ext?: string, bytes?: Buffer|Uint8Array|ArrayBuffer }} input
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ text: string, meta: Record<string, any> }>}
 */
export async function extractTextSafe(input, options = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const ext = normalizeExt(src.ext, src.name);
  const buf = toBuffer(src.bytes);
  const timeoutMs = Number(options.timeoutMs ?? EXTRACT_TIMEOUT_MS) || EXTRACT_TIMEOUT_MS;

  if (!buf.length) {
    throw documentError('EXTRACT_EMPTY_FILE', `上传的 ${src.name || '文件'} 是空文件，请重新导出后再试。`);
  }
  if (buf.length > MAX_EXTRACT_BYTES) {
    throw documentError(
      'EXTRACT_TOO_LARGE',
      `文件超过 ${Math.round(MAX_EXTRACT_BYTES / 1024 / 1024)}MB，无法解析；请压缩后重试，或直接粘贴简历文本。`,
    );
  }
  // 纯文本没有解析风险，不值得付 worker 启动成本。
  if (ext === 'txt' || ext === 'md' || ext === 'markdown' || ext === 'text') return extractText(input);
  if (typeof Worker !== 'function') return extractText(input);

  const worker = new Worker(new URL('./extract-worker.mjs', import.meta.url), {
    workerData: { name: src.name, ext, bytes: buf },
    // 解析进程单独限内存：畸形文件最多把 worker 撑爆，宿主进程不受影响。
    resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64 },
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    const stop = () => {
      clearTimeout(timer);
      Promise.resolve(worker.terminate()).catch(() => {});
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      stop();
      reject(error);
    };
    const done = (value) => {
      if (settled) return;
      settled = true;
      stop();
      resolve(value);
    };
    const timer = setTimeout(() => {
      fail(documentError(
        'EXTRACT_TIMEOUT',
        `简历解析超过 ${Math.round(timeoutMs / 1000)} 秒仍未完成，已中止（文件可能损坏或结构异常）。请换一份 PDF/DOCX 再试，或把简历文本直接粘贴进来。`,
      ));
    }, timeoutMs);

    worker.once('message', (message) => {
      if (message && message.ok) {
        const text = String(message.text ?? '');
        done({ text, meta: { ...(message.meta || {}), ext, chars: text.length } });
        return;
      }
      fail(documentError(String(message?.code || 'EXTRACT_FAILED'), String(message?.message || '简历解析失败')));
    });
    worker.once('error', (error) => {
      fail(documentError('EXTRACT_WORKER_FAILED', `简历解析进程异常：${error?.message || error}`));
    });
    worker.once('exit', (code) => {
      if (!settled && code !== 0) {
        fail(documentError('EXTRACT_WORKER_FAILED', `简历解析进程异常退出（code ${code}）`));
      }
    });
  });
}

/**
 * Fill in the contract-required metadata fields (`ext`, `chars`) without
 * dropping anything the format-specific parser reported.
 * @param {{ text: string, meta?: Record<string, any> }} result
 * @param {string} ext
 */
function withMeta(result, ext) {
  const text = String(result.text ?? '');
  return { text, meta: { ...(result.meta || {}), ext, chars: text.length } };
}

/**
 * Decode a text document, preferring UTF-8 and falling back to Chinese
 * legacy encodings for files saved by older Windows editors.
 * @param {Buffer} buf
 * @param {string} ext
 */
function extractPlainText(buf, ext) {
  const decoded = decodeText(buf);
  const text = decoded.text.replace(/\u0000/g, '').trimEnd();
  return {
    text,
    meta: { ext, chars: text.length, encoding: decoded.encoding },
  };
}

function decodeText(buf) {
  // BOM first.
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(buf.subarray(3)), encoding: 'utf-8' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'utf-16be' };
  }

  for (const encoding of TEXT_ENCODINGS) {
    try {
      const decoder = new TextDecoder(encoding, { fatal: true });
      return { text: decoder.decode(buf), encoding };
    } catch {
      // try the next candidate
    }
  }
  return { text: new TextDecoder('utf-8').decode(buf), encoding: 'utf-8-lossy' };
}

/* ------------------------------------------------------------------ *
 * writeResume
 * ------------------------------------------------------------------ */

/**
 * Write the optimised resume in the requested format.
 * @param {{ format?: string, dir?: string, baseName?: string, doc?: any }} input
 * @returns {Promise<{ path: string, format: string }>}
 */
export async function writeResume(input) {
  const src = input && typeof input === 'object' ? input : {};
  const format = normalizeFormat(src.format);
  const dir = String(src.dir || '').trim();
  if (!dir) {
    throw documentError('RESUME_WRITE_FAILED', '没有指定简历保存目录（dir），无法写入优化后的简历。');
  }
  const baseName = sanitizeBaseName(src.baseName);
  const doc = normalizeDoc(src.doc);
  const outPath = path.resolve(dir, `${baseName}.${format}`);

  await fs.mkdir(dir, { recursive: true });

  try {
    if (format === 'pdf') {
      const html = buildResumeHtml(doc);
      await renderHtmlToPdf({ html, outPath });
    } else if (format === 'docx') {
      await writeDocx({ doc, outPath });
    } else if (format === 'md') {
      await fs.writeFile(outPath, buildResumeMarkdown(doc), 'utf8');
    } else if (format === 'txt') {
      await fs.writeFile(outPath, buildResumeText(doc), 'utf8');
    }
  } catch (err) {
    if (err && err.name === 'DocumentError') throw err;
    const message = err instanceof Error ? err.message : String(err);
    throw documentError('RESUME_WRITE_FAILED', `写入 ${format.toUpperCase()} 简历失败：${message}`, {
      cause: message,
      outPath,
    });
  }

  let stat;
  try {
    stat = await fs.stat(outPath);
  } catch {
    throw documentError('RESUME_WRITE_FAILED', `简历文件没有生成成功：${outPath}`, { outPath });
  }
  if (!stat.isFile() || stat.size === 0) {
    throw documentError('RESUME_WRITE_FAILED', `简历文件内容为空：${outPath}`, { outPath });
  }
  return { path: outPath, format };
}
