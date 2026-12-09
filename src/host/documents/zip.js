/**
 * Minimal, dependency-free ZIP support.
 *
 * Reader: End Of Central Directory -> central directory -> local file headers,
 * `zlib.inflateRawSync` for deflated entries (stored entries are copied).
 * Writer: single-disk, no zip64, UTF-8 names, deflate or store, CRC32 table.
 *
 * This only needs to handle OOXML packages (docx) — not zip64, not encryption,
 * not multi-disk. Anything else is reported as a typed DocumentError.
 */

import zlib from 'node:zlib';
import { documentError } from './errors.js';

/** 单个条目解压上限（48MB）与整包解压上限（96MB），防压缩炸弹拖死宿主。 */
const MAX_ENTRY_BYTES = 48 * 1024 * 1024;
const MAX_TOTAL_BYTES = 96 * 1024 * 1024;

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

/** CRC32 (IEEE 802.3) lookup table. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * @param {Buffer|Uint8Array|string} input
 * @returns {number} unsigned 32 bit CRC
 */
export function crc32(input) {
  const buf = toBuffer(input);
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** @param {unknown} value @returns {Buffer} */
export function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  throw documentError('EXTRACT_CORRUPT', '文件内容格式不正确，无法读取。');
}

/** Quick magic check: "PK\x03\x04" */
export function isZip(buf) {
  return Boolean(buf && buf.length >= 4 && buf.readUInt32LE(0) === SIG_LOCAL);
}

/**
 * Locate the End Of Central Directory record.
 * @param {Buffer} buf
 * @returns {number} offset, or -1
 */
function findEocd(buf) {
  if (buf.length < 22) return -1;
  const stop = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= stop; i -= 1) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

/**
 * Read every entry of a zip archive into memory.
 * @param {Buffer|Uint8Array} input
 * @returns {Map<string, Buffer>} entry name -> uncompressed bytes
 */
export function readZipEntries(input) {
  const buf = toBuffer(input);
  const eocd = findEocd(buf);
  if (eocd < 0) {
    throw documentError(
      'EXTRACT_CORRUPT',
      '这个文件不是有效的 Word(.docx) 压缩包（缺少 ZIP 目录信息），可能已损坏。请重新导出后再上传。',
    );
  }
  const entryCount = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw documentError('EXTRACT_UNSUPPORTED', '暂不支持 ZIP64 格式的超大 .docx 文件，请压缩简历内容后重试。');
  }
  if (cdOffset + cdSize > buf.length || cdOffset >= buf.length) {
    throw documentError('EXTRACT_CORRUPT', 'Word 文件目录结构损坏（偏移越界），无法解析。请用 Word 重新另存为 .docx。');
  }

  /** @type {Map<string, Buffer>} */
  const entries = new Map();
  let totalBytes = 0;
  let offset = cdOffset;
  for (let i = 0; i < entryCount && offset + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(offset) !== SIG_CENTRAL) break;
    const flags = buf.readUInt16LE(offset + 8);
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    if (nameStart + nameLen > buf.length) break;
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', nameStart, nameStart + nameLen);
    offset = nameStart + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue; // directory entry
    if (flags & 0x1) {
      throw documentError('EXTRACT_ENCRYPTED', '这个 Word 文件被加密/设置了密码，无法读取。请取消密码保护后重新上传。');
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== SIG_LOCAL) {
      throw documentError('EXTRACT_CORRUPT', `Word 文件内部结构损坏（${name} 定位失败），无法解析。`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    // Prefer the sizes from the central directory (correct even with data descriptors).
    let size = compressedSize;
    if (dataStart + size > buf.length) size = Math.max(0, buf.length - dataStart);
    const raw = buf.subarray(dataStart, dataStart + size);

    try {
      if (method === 0) {
        if (raw.length > MAX_ENTRY_BYTES) {
          throw documentError('EXTRACT_TOO_LARGE', `Word 文件里的 ${name} 解压后过大，已跳过解析。`);
        }
        entries.set(name, Buffer.from(raw));
      } else if (method === 8) {
        if (uncompressedSize > MAX_ENTRY_BYTES) {
          throw documentError(
            'EXTRACT_TOO_LARGE',
            `Word 文件里的 ${name} 声明解压后约 ${Math.round(uncompressedSize / 1024 / 1024)}MB，超过安全上限；可能是压缩炸弹，已中止解析。`,
          );
        }
        /* maxOutputLength 让 zlib 在解压膨胀到上限时直接抛错，而不是先撑爆内存。 */
        const out = zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
        if (out.length !== uncompressedSize && uncompressedSize > 0 && out.length < uncompressedSize) {
          throw new Error('short inflate');
        }
        totalBytes += out.length;
        if (totalBytes > MAX_TOTAL_BYTES) {
          throw documentError('EXTRACT_TOO_LARGE', 'Word 文件解压后的总大小超过安全上限（可能是压缩炸弹），已中止解析。');
        }
        entries.set(name, out);
      } else {
        throw documentError(
          'EXTRACT_UNSUPPORTED',
          `Word 文件使用了不支持的压缩方式（method=${method}），请用 Word / WPS 重新另存为 .docx。`,
        );
      }
    } catch (err) {
      if (/** @type {any} */ (err)?.name === 'DocumentError') throw err;
      throw documentError('EXTRACT_CORRUPT', `Word 文件内容解压失败（${name}），文件可能已损坏。`);
    }
  }

  if (!entries.size) {
    throw documentError('EXTRACT_CORRUPT', '这个 Word 文件中没有任何内容，无法解析。');
  }
  return entries;
}

/**
 * Case-insensitive entry lookup ("word/document.xml" vs "Word/Document.xml").
 * @param {Map<string, Buffer>} entries
 * @param {string} name
 * @returns {Buffer|null}
 */
export function getZipEntry(entries, name) {
  const direct = entries.get(name);
  if (direct) return direct;
  const lower = name.toLowerCase();
  for (const [key, value] of entries) if (key.toLowerCase() === lower) return value;
  return null;
}

/**
 * Build a zip archive in memory.
 * @param {Array<{name: string, data: Buffer|Uint8Array|string, compress?: boolean}>} files
 * @returns {Buffer}
 */
export function createZip(files) {
  if (!Array.isArray(files) || !files.length) {
    throw documentError('DOCX_WRITE_FAILED', '生成 Word 文件失败：没有可写入的内容。');
  }
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  /** @type {Buffer[]} */
  const parts = [];
  /** @type {Buffer[]} */
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = String(file.name || '').replace(/^\/+/, '');
    if (!name) continue;
    const nameBuf = Buffer.from(name, 'utf8');
    const data = toBuffer(file.data);
    const crc = crc32(data);
    let payload = data;
    let method = 0;
    if (file.compress !== false) {
      const deflated = zlib.deflateRawSync(data, { level: 9 });
      if (deflated.length < data.length) { payload = deflated; method = 8; }
    }

    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(SIG_CENTRAL, 0);
    cd.writeUInt16LE(20, 4); // version made by (MS-DOS)
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30); // extra
    cd.writeUInt16LE(0, 32); // comment
    cd.writeUInt16LE(0, 34); // disk
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(0, 38); // external attrs
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + payload.length;
  }

  const cdStart = offset;
  const cdBuffer = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // cd disk
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuffer.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20); // comment length
  return Buffer.concat([...parts, cdBuffer, eocd]);
}
