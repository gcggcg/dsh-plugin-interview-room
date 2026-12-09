/**
 * HTML -> PDF via the locally installed headless browser.
 *
 * Primary: Microsoft Edge (x86 install path, then x64),
 * fallback: Google Chrome. `INTERVIEW_ROOM_BROWSER` may override the path
 * (used by tests / unusual installs).
 *
 * The HTML is written to a temp file, printed with --print-to-pdf, the output
 * is verified to start with "%PDF-", and the temp directory is always removed.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { documentError } from './errors.js';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const EDGE_X64 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CHROME_X86 = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';

const TIMEOUT_MS = 90_000;

/**
 * Ordered list of usable Chromium browsers: `INTERVIEW_ROOM_BROWSER` first,
 * then Edge (x86 install path, then x64), then Chrome. Duplicates removed.
 * @returns {string[]} absolute paths
 */
export function listBrowsers() {
  const candidates = [];
  const override = String(process.env.INTERVIEW_ROOM_BROWSER || '').trim();
  if (override) candidates.push(override);
  candidates.push(EDGE, EDGE_X64, CHROME, CHROME_X86);
  const out = [];
  for (const candidate of candidates) {
    try {
      if (fsSync.existsSync(candidate) && !out.includes(candidate)) out.push(candidate);
    } catch { /* ignore */ }
  }
  return out;
}

/** @returns {string|null} absolute path of the preferred usable browser */
export function findBrowser() {
  return listBrowsers()[0] || null;
}

function sleep(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/** @param {string} file @returns {Promise<string>} */
async function readMagic(file) {
  const handle = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(5);
    const { bytesRead } = await handle.read(buf, 0, 5, 0);
    return buf.subarray(0, bytesRead).toString('latin1');
  } finally {
    await handle.close();
  }
}

function stderrSnippet(stderr) {
  const lines = String(stderr || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const interesting = lines.filter((line) => /error|fail|denied|invalid|cannot|unable/i.test(line));
  const picked = interesting.length ? interesting : lines.slice(-3);
  const text = picked.slice(0, 3).join(' ').slice(-300);
  return text ? `浏览器输出：${text}` : '';
}

/**
 * @param {string} browser
 * @param {string} outPath
 * @param {string} htmlPath
 * @param {string} profileDir
 * @returns {Promise<void>}
 */
function runBrowser(browser, outPath, htmlPath, profileDir) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-pdf-header-footer',
    '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=5000',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profileDir}`,
    `--print-to-pdf=${outPath}`,
    pathToFileURL(htmlPath).href,
  ];
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(browser, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (err) {
      reject(documentError('PDF_RENDER_FAILED', `无法启动浏览器生成 PDF：${/** @type {Error} */ (err).message}`));
      return;
    }
    let stderr = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      finish(reject, documentError('PDF_RENDER_TIMEOUT', '生成 PDF 超时（90 秒），已中止。请稍后重试，或先导出 DOCX。'));
    }, TIMEOUT_MS);
    timer.unref?.();

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      finish(reject, documentError(
        'PDF_RENDER_FAILED',
        `启动浏览器失败：${err.message}。请确认已安装 Microsoft Edge 或 Google Chrome。`,
      ));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) { finish(resolve, undefined); return; }
      const detail = stderrSnippet(stderr);
      finish(reject, documentError(
        'PDF_RENDER_FAILED',
        `浏览器渲染 PDF 失败（退出码 ${code}）。${detail || '请稍后重试，或先导出 DOCX。'}`,
      ));
    });
  });
}

/**
 * Wait until the PDF exists and starts with "%PDF-". Chromium sometimes
 * returns from the launcher before the file is fully flushed.
 * @param {string} target
 */
async function waitForPdf(target) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      if ((await readMagic(target)) === '%PDF-') return true;
    } catch { /* file not there yet */ }
    await sleep(150);
  }
  return false;
}

/**
 * Render an HTML document to a PDF file.
 *
 * @param {{ html: string, outPath: string }} args
 * @returns {Promise<{ path: string }>}
 */
export async function renderHtmlToPdf({ html, outPath }) {
  if (typeof html !== 'string' || !html.trim()) {
    throw documentError('PDF_RENDER_INVALID', '生成 PDF 失败：HTML 内容为空。');
  }
  if (!outPath || typeof outPath !== 'string') {
    throw documentError('PDF_RENDER_INVALID', '生成 PDF 失败：缺少输出文件路径。');
  }
  const target = path.resolve(outPath);
  const browsers = listBrowsers();
  if (!browsers.length) {
    throw documentError(
      'PDF_RENDER_UNAVAILABLE',
      '没有找到可用的浏览器：生成 PDF 需要本机安装 Microsoft Edge 或 Google Chrome。你可以改用「导出 Word / Markdown」后自行转换。',
    );
  }

  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-room-pdf-'));
  const htmlPath = path.join(tmpDir, 'document.html');
  try {
    await fs.writeFile(htmlPath, html, 'utf8');
    /** @type {any} */
    let lastError = null;
    for (const browser of browsers) {
      const profileDir = path.join(tmpDir, `profile-${browsers.indexOf(browser)}`);
      try {
        await runBrowser(browser, target, htmlPath, profileDir);
        if (await waitForPdf(target)) return { path: target };
        lastError = documentError(
          'PDF_RENDER_EMPTY',
          `PDF 生成失败：${path.basename(browser)} 没有写出有效的 PDF 文件。请检查输出目录权限，或改用 DOCX 导出。`,
        );
      } catch (err) {
        lastError = err;
      }
      // A stale / partial output would fool the next attempt.
      await fs.rm(target, { force: true }).catch(() => { /* best effort */ });
    }
    throw lastError || documentError('PDF_RENDER_FAILED', '生成 PDF 失败：没有可用的浏览器完成渲染。');
  } catch (err) {
    if (/** @type {any} */ (err)?.name === 'DocumentError') throw err;
    throw documentError('PDF_RENDER_FAILED', `生成 PDF 失败：${/** @type {Error} */ (err).message}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => { /* best effort */ });
  }
}
