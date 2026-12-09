/* ============================================================================
 * 浏览器扩展的"发货"逻辑
 * ----------------------------------------------------------------------------
 * 为什么需要这个模块：插件被装到别的电脑上时，扩展目录藏在 profile 的
 * node_modules/.pnpm 深处，用户几乎不可能找到，也没法在 Chrome 里"加载已解压
 * 的扩展程序"。这里把扩展文件读出来，提供两种更方便的拿法：
 *   1) 直接写一份到当前会话目录（返回绝对路径，方便复制到对话框里定位）；
 *   2) 打成一个 zip 交给前端下载，解压后即可在浏览器里加载。
 * ========================================================================== */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createZip } from './documents/zip.js';
import { InterviewRoomError } from './errors.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** 扩展源码目录（源码模式和 npm 安装后的包内布局一致）。 */
export const EXTENSION_DIR = path.resolve(HERE, '..', '..', 'browser-extension');

/** 扩展需要一起给出去的文件（顺序固定，方便测试断言）。 */
export const EXTENSION_FILES = Object.freeze([
  'manifest.json',
  'popup.html',
  'popup.css',
  'popup.js',
  'extract.js',
  'README.md',
]);

/**
 * 读取全部扩展文件。
 * @returns {Promise<Array<{ name: string, data: Buffer }>>} 文件名 + 内容。
 */
export async function readExtensionFiles() {
  /** @type {Array<{ name: string, data: Buffer }>} */
  const files = [];
  for (const name of EXTENSION_FILES) {
    try {
      files.push({ name, data: await readFile(path.join(EXTENSION_DIR, name)) });
    } catch (error) {
      throw new InterviewRoomError(
        'EXTENSION/UNAVAILABLE',
        `当前安装里缺少浏览器扩展文件（${name}），请重新安装插件后再试。`,
        { cause: error },
      );
    }
  }
  return files;
}

/**
 * 把扩展文件写到指定目录（覆盖同名文件）。
 * @param {string} targetDir - 目标目录。
 * @returns {Promise<{ path: string, files: string[] }>} 落盘位置与文件清单。
 */
export async function writeExtensionFiles(targetDir) {
  const dir = path.resolve(targetDir);
  const files = await readExtensionFiles();
  await mkdir(dir, { recursive: true });
  for (const file of files) {
    await writeFile(path.join(dir, file.name), file.data);
  }
  return { path: dir, files: files.map((file) => file.name) };
}

/**
 * 打一个可直接分发的 zip（解压后就是可加载的扩展目录）。
 * @param {{ version?: string }} [options] - 版本号，用于文件命名。
 * @returns {Promise<{ buffer: Buffer, filename: string, files: string[] }>} zip 内容。
 */
export async function buildExtensionZip(options = {}) {
  const files = await readExtensionFiles();
  const version = typeof options.version === 'string' && options.version ? options.version : '';
  const buffer = createZip(files.map((file) => ({ name: file.name, data: file.data })));
  return {
    buffer,
    filename: version ? `interview-room-extension-${version}.zip` : 'interview-room-extension.zip',
    files: files.map((file) => file.name),
  };
}
