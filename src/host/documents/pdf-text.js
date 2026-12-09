/**
 * Text extraction from real-world (Chinese) PDFs, no dependencies.
 *
 * Pipeline:
 *   1. scan "N G obj ... endobj" records (first definition wins),
 *   2. resolve stream bytes via /Length (direct + indirect), endstream fallback,
 *   3. expand compressed object streams (/Type /ObjStm, PDF 1.5+),
 *   4. walk the page tree (Catalog -> Pages -> Kids) in document order,
 *   5. per page: /Resources /Font -> font object -> /ToUnicode CMap,
 *   6. decode content streams: BT/ET, Tf/Td/TD/Tm/T*, Tj/TJ/'/" text
 *      operators, ToUnicode maps first, then predefined-CMap / GBK /
 *      UTF-16BE / WinAnsi heuristics,
 *   7. normalise whitespace and join pages with newlines.
 *
 * Explicitly not supported (reported as a Chinese error to the user):
 *   - image-only / scanned PDFs (nothing extractable)  -> EXTRACT_EMPTY
 *   - encrypted PDFs                                   -> EXTRACT_ENCRYPTED
 *   - fonts whose text is only reachable through glyph ids (no ToUnicode,
 *     no predefined CMap): characters are dropped, so a full-page such PDF
 *     ends up as EXTRACT_EMPTY and the UI asks the user to paste the text.
 */

import zlib from 'node:zlib';
import { documentError } from './errors.js';

/* ------------------------------------------------------------------ *
 * small byte helpers
 * ------------------------------------------------------------------ */

/** 单个 PDF 流解压后的上限：防「压缩炸弹」把内存撑爆（合法简历流远小于此值）。 */
const MAX_INFLATED_BYTES = 32 * 1024 * 1024;

function inflate(data) {
  const cap = { maxOutputLength: MAX_INFLATED_BYTES };
  const attempts = [
    () => zlib.inflateSync(data, cap),
    () => zlib.inflateRawSync(data, cap),
    () => zlib.inflateSync(data, { ...cap, finishFlush: zlib.constants.Z_SYNC_FLUSH }),
    () => zlib.inflateRawSync(data, { ...cap, finishFlush: zlib.constants.Z_SYNC_FLUSH }),
  ];
  for (const attempt of attempts) {
    try {
      const out = attempt();
      if (out && out.length) return out;
    } catch { /* try next strategy */ }
  }
  // Some producers pad before the zlib header.
  for (let skip = 1; skip <= 2; skip += 1) {
    const trimmed = data.subarray(skip);
    try { return zlib.inflateSync(trimmed, cap); } catch { /* ignore */ }
  }
  return null;
}

function asciiHexDecode(data) {
  let hex = data.toString('latin1').replace(/[^0-9A-Fa-f]/g, '');
  if (hex.length % 2) hex += '0';
  return Buffer.from(hex, 'hex');
}

function ascii85Decode(data) {
  const text = data.toString('latin1').replace(/\s+/g, '');
  const out = [];
  let group = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '~') break;
    if (ch === 'z' && group.length === 0) { out.push(0, 0, 0, 0); continue; }
    const v = ch.charCodeAt(0) - 33;
    if (v < 0 || v > 84) continue;
    group.push(v);
    if (group.length === 5) {
      let n = 0;
      for (const g of group) n = n * 85 + g;
      out.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
      group = [];
    }
  }
  if (group.length) {
    const pad = 5 - group.length;
    while (group.length < 5) group.push(84);
    let n = 0;
    for (const g of group) n = n * 85 + g;
    const bytes = [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    out.push(...bytes.slice(0, 4 - pad));
  }
  return Buffer.from(out);
}

const decodeCache = new Map();
/**
 * Decode bytes with a WHATWG encoding, tolerating missing ICU support.
 * @param {string} encoding
 * @param {Buffer} bytes
 */
function tryDecode(encoding, bytes) {
  const key = encoding.toLowerCase();
  let decoder = decodeCache.get(key);
  if (decoder === undefined) {
    try { decoder = new TextDecoder(key, { fatal: false }); } catch { decoder = null; }
    decodeCache.set(key, decoder);
  }
  if (!decoder) return null;
  try { return decoder.decode(bytes); } catch { return null; }
}

/* ------------------------------------------------------------------ *
 * dictionary / value helpers
 * ------------------------------------------------------------------ */

/**
 * Find `/Key` inside a PDF dictionary text and return its value descriptor.
 * @param {string} dict
 * @param {string} key
 * @returns {null|{kind:'dict'|'array'|'name'|'ref'|'number'|'string', text?:string, name?:string, num?:number, value?:number}}
 */
function dictValue(dict, key) {
  if (!dict) return null;
  const re = new RegExp(`/${key}(?![A-Za-z0-9])`);
  const m = re.exec(dict);
  if (!m) return null;
  let i = m.index + m[0].length;
  while (i < dict.length && /\s/.test(dict[i])) i += 1;
  if (i >= dict.length) return null;
  if (dict.startsWith('<<', i)) return { kind: 'dict', text: sliceBalanced(dict, i, '<<', '>>') };
  if (dict[i] === '[') return { kind: 'array', text: sliceBalanced(dict, i, '[', ']') };
  if (dict[i] === '/') {
    const nm = /^\/[^\s/[\]<>()%]*/.exec(dict.slice(i));
    return nm ? { kind: 'name', name: nm[0].slice(1) } : null;
  }
  const ref = /^(\d+)\s+(\d+)\s+R/.exec(dict.slice(i));
  if (ref) return { kind: 'ref', num: Number(ref[1]) };
  const num = /^[+-]?(?:\d+\.\d*|\.\d+|\d+)/.exec(dict.slice(i));
  if (num) return { kind: 'number', value: Number(num[0]) };
  if (dict[i] === '(') {
    const end = skipLiteral(dict, i);
    return { kind: 'string', text: dict.slice(i, end) };
  }
  return null;
}

/**
 * Slice a balanced `<<...>>` / `[...]` region starting at `start`.
 * Hex strings (`<AB>`) are skipped so they do not close a dict.
 * @param {string} text
 * @param {number} start
 * @param {string} open
 * @param {string} close
 */
function sliceBalanced(text, start, open, close) {
  let i = start;
  let depth = 0;
  while (i < text.length) {
    if (text.startsWith(open, i)) { depth += 1; i += open.length; continue; }
    if (text.startsWith(close, i)) { depth -= 1; i += close.length; if (depth === 0) return text.slice(start, i); continue; }
    if (open === '<<' && text[i] === '<' && text[i + 1] !== '<') {
      const end = text.indexOf('>', i + 1);
      i = end === -1 ? text.length : end + 1;
      continue;
    }
    if (text[i] === '(') { i = skipLiteral(text, i); continue; }
    i += 1;
  }
  return text.slice(start);
}

/** Index just past the `)` matching the `(` at `start`. */
function skipLiteral(text, start) {
  let i = start + 1;
  let depth = 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') { i += 2; continue; }
    if (ch === '(') depth += 1;
    else if (ch === ')') { depth -= 1; if (depth === 0) return i + 1; }
    i += 1;
  }
  return text.length;
}

/** Find a bare keyword (not part of a longer identifier), 可选上界 `to`。 */
function findKeyword(text, from, keyword, to = text.length) {
  let i = from;
  while ((i = text.indexOf(keyword, i)) !== -1 && i < to) {
    const before = text[i - 1];
    const after = text[i + keyword.length];
    const isIdent = (ch) => Boolean(ch && /[A-Za-z0-9]/.test(ch));
    if (!isIdent(before) && !isIdent(after)) return i;
    i += keyword.length;
  }
  return -1;
}

/** Resolve an object reference to its dictionary text. */
function resolveDictText(objects, entry) {
  if (!entry) return null;
  if (entry.kind === 'dict') return entry.text;
  if (entry.kind === 'ref') return objects.get(entry.num)?.dictText ?? null;
  return null;
}

/* ------------------------------------------------------------------ *
 * object scan / stream resolution
 * ------------------------------------------------------------------ */

/**
 * 把 `obj` 关键字左侧的「对象号 代号」解析出来（手写扫描，不用正则）。
 *
 * 之前用 `/(\d+)\s+(\d+)\s+obj\b/g` 全文件扫描：文件里只要有一段很长的纯数字
 * （例如十多万字符的十六进制串、二进制流），正则引擎会在每个位置尝试把数字串
 * 拆成两组 `\d+`，复杂度退化成 O(n²) 甚至更糟 —— 实测 80KB 的十六进制
 * 字典就要 2.5 秒，几百 KB 直接把宿主事件循环卡死，GUI 整体假死。
 *
 * @param {string} src
 * @param {number} objIdx - `obj` 这三个字符的起始下标
 * @returns {{ num: number, start: number } | null}
 */
function readObjectHeader(src, objIdx) {
  let i = objIdx - 1;
  const skipSpace = () => { while (i >= 0 && /\s/.test(src[i])) i -= 1; };
  const readDigits = () => {
    const end = i + 1;
    while (i >= 0 && src[i] >= '0' && src[i] <= '9') i -= 1;
    return end === i + 1 ? null : src.slice(i + 1, end);
  };

  skipSpace();
  const generation = readDigits();
  if (generation === null) return null;
  skipSpace();
  const number = readDigits();
  if (number === null) return null;

  const before = i >= 0 ? src[i] : '';
  if (before && /[A-Za-z0-9]/.test(before)) return null; // `1 0 objx` 之类
  const num = Number(number);
  if (!Number.isFinite(num)) return null;
  return { num, start: i + 1 };
}

/**
 * 扫描全部间接对象。逐字符向前定位 `obj`，避免正则在大段数字/二进制上回溯。
 *
 * @param {Buffer} buf
 * @param {string} src latin1 view of the whole file
 */
function scanObjects(buf, src) {
  /** @type {Map<number, any>} */
  const objects = new Map();
  let cursor = 0;
  while (cursor < src.length) {
    const objIdx = src.indexOf('obj', cursor);
    if (objIdx === -1) break;
    const after = src[objIdx + 3];
    if (after && /[A-Za-z0-9]/.test(after)) {
      cursor = objIdx + 3;
      continue;
    }
    const header = readObjectHeader(src, objIdx);
    if (!header) {
      cursor = objIdx + 3;
      continue;
    }
    const dictStart = objIdx + 3;
    if (objects.has(header.num)) {
      // 同一对象重复定义时以第一次为准，但也要跳过它的数据区，避免把二进制当对象。
      cursor = dictStart;
      continue;
    }
    const endObjIdx = src.indexOf('endobj', dictStart);
    const streamIdx = findKeyword(src, dictStart, 'stream', endObjIdx === -1 ? src.length : endObjIdx);
    if (streamIdx !== -1 && (endObjIdx === -1 || streamIdx < endObjIdx)) {
      const dictText = src.slice(dictStart, streamIdx);
      let dataStart = streamIdx + 'stream'.length;
      if (src[dataStart] === '\r' && src[dataStart + 1] === '\n') dataStart += 2;
      else if (src[dataStart] === '\n' || src[dataStart] === '\r') dataStart += 1;
      objects.set(header.num, { num: header.num, dictText, isStream: true, dataStart, stream: null });
      // 跳过流数据，避免把二进制里的 "N 0 obj" 当成对象。
      const endStreamIdx = src.indexOf('endstream', dataStart);
      cursor = Math.max(dictStart, endStreamIdx === -1 ? dataStart : endStreamIdx);
    } else if (endObjIdx !== -1) {
      objects.set(header.num, { num: header.num, dictText: src.slice(dictStart, endObjIdx), isStream: false, stream: null });
      cursor = endObjIdx + 'endobj'.length;
    } else {
      cursor = dictStart;
    }
  }
  return objects;
}

function resolveStreams(buf, src, objects) {
  for (const obj of objects.values()) {
    if (!obj.isStream) continue;
    const lenVal = dictValue(obj.dictText, 'Length');
    let length = null;
    if (lenVal?.kind === 'number') length = lenVal.value;
    else if (lenVal?.kind === 'ref') {
      const lo = objects.get(lenVal.num);
      if (lo) {
        const n = /^\s*(\d+)/.exec(lo.dictText.replace(/[<>]/g, ' '));
        if (n) length = Number(n[1]);
      }
    }
    if (Number.isFinite(length) && length >= 0 && obj.dataStart + length <= buf.length) {
      obj.stream = buf.subarray(obj.dataStart, obj.dataStart + length);
    } else {
      const end = src.indexOf('endstream', obj.dataStart);
      if (end === -1) {
        obj.stream = buf.subarray(obj.dataStart);
      } else {
        let e = end;
        while (e > obj.dataStart && /\s/.test(src[e - 1])) e -= 1;
        obj.stream = buf.subarray(obj.dataStart, e);
      }
    }
  }
}

/**
 * Decode an object's stream, applying its /Filter chain.
 * Returns null when the filter is unknown (image codecs etc.).
 * @param {any} obj
 * @param {Map<number, any>} objects
 * @returns {Buffer|null}
 */
function decodeStream(obj, objects) {
  if (!obj?.stream || !obj.stream.length) return null;
  const dict = obj.dictText || '';
  /** @type {string[]} */
  const filters = [];
  const fv = dictValue(dict, 'Filter');
  if (fv?.kind === 'name') filters.push(fv.name);
  else if (fv?.kind === 'array') {
    for (const m of fv.text.matchAll(/\/([A-Za-z0-9]+)/g)) filters.push(m[1]);
  }
  let data = obj.stream;
  for (const filter of filters) {
    if (/^FlateDecode$/i.test(filter)) {
      const out = inflate(data);
      if (!out) return null;
      data = out;
    } else if (/^ASCIIHexDecode$/i.test(filter)) {
      data = asciiHexDecode(data);
    } else if (/^ASCII85Decode$/i.test(filter)) {
      data = ascii85Decode(data);
    } else if (/^Crypt$/i.test(filter)) {
      return null;
    } else {
      return null; // DCT/JPX/CCITT/JBIG2/LZW: not text payloads
    }
  }
  return data;
}

/**
 * Merge objects stored inside compressed object streams (PDF 1.5+).
 * @param {Map<number, any>} objects
 */
function expandObjectStreams(objects) {
  /** @type {any[]} */
  const additions = [];
  for (const obj of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(obj.dictText || '')) continue;
    const data = decodeStream(obj, objects);
    if (!data) continue;
    const nMatch = /\/N\s+(\d+)/.exec(obj.dictText);
    const firstMatch = /\/First\s+(\d+)/.exec(obj.dictText);
    const count = nMatch ? Number(nMatch[1]) : 0;
    const first = firstMatch ? Number(firstMatch[1]) : 0;
    if (!count || !Number.isFinite(first) || first <= 0 || first > data.length) continue;
    const header = data.subarray(0, first).toString('latin1');
    const pairs = [];
    for (const m of header.matchAll(/(\d+)\s+(\d+)/g)) {
      if (pairs.length >= count) break;
      pairs.push({ num: Number(m[1]), off: Number(m[2]) });
    }
    pairs.forEach((pair, index) => {
      const start = first + pair.off;
      if (start >= data.length) return;
      const end = index + 1 < pairs.length ? first + pairs[index + 1].off : data.length;
      const body = data.subarray(start, Math.min(end, data.length)).toString('latin1').trim();
      if (!body || objects.has(pair.num)) return;
      additions.push({ num: pair.num, dictText: body, isStream: false, stream: null });
    });
  }
  for (const obj of additions) objects.set(obj.num, obj);
}

/* ------------------------------------------------------------------ *
 * pages & fonts
 * ------------------------------------------------------------------ */

/**
 * Page objects in document order (Catalog -> Pages -> Kids), with a flat
 * fallback for PDFs whose page tree is broken.
 * @param {Map<number, any>} objects
 */
function collectPages(objects) {
  /** @type {any[]} */
  const pages = [];
  const seen = new Set();
  const isPage = (dict) => /\/Type\s*\/Page\b/.test(dict) && !/\/Type\s*\/Pages\b/.test(dict);

  const walk = (num, depth) => {
    if (depth > 64 || seen.has(num)) return;
    seen.add(num);
    const obj = objects.get(num);
    if (!obj) return;
    const dict = obj.dictText || '';
    if (isPage(dict)) { pages.push(obj); return; }
    const kids = dictValue(dict, 'Kids');
    if (kids?.kind === 'array') {
      for (const m of kids.text.matchAll(/(\d+)\s+\d+\s+R/g)) walk(Number(m[1]), depth + 1);
    }
  };

  const catalog = [...objects.values()].find((o) => /\/Type\s*\/Catalog\b/.test(o.dictText || ''));
  if (catalog) {
    const root = dictValue(catalog.dictText, 'Pages');
    if (root?.kind === 'ref') walk(root.num, 0);
  }
  if (!pages.length) {
    for (const obj of objects.values()) if (isPage(obj.dictText || '')) pages.push(obj);
  }
  // Stable order by object number if the tree ordering failed.
  return pages;
}

/** Resolve /Resources on a page, walking /Parent upwards. */
function pageResources(pageObj, objects) {
  let current = pageObj;
  let depth = 0;
  while (current && depth < 8) {
    const res = resolveDictText(objects, dictValue(current.dictText || '', 'Resources'));
    if (res) return res;
    const parent = dictValue(current.dictText || '', 'Parent');
    current = parent?.kind === 'ref' ? objects.get(parent.num) : null;
    depth += 1;
  }
  return null;
}

/** Stream objects referenced by a page's /Contents. */
function pageContentStreams(pageObj, objects) {
  const out = [];
  const contents = dictValue(pageObj.dictText || '', 'Contents');
  if (!contents) return out;
  if (contents.kind === 'ref') {
    const obj = objects.get(contents.num);
    if (obj?.stream) out.push(obj);
  } else if (contents.kind === 'array') {
    for (const m of contents.text.matchAll(/(\d+)\s+\d+\s+R/g)) {
      const obj = objects.get(Number(m[1]));
      if (obj?.stream) out.push(obj);
    }
  }
  return out;
}

/**
 * Font resource name -> font info for one page.
 * @param {any} pageObj
 * @param {Map<number, any>} objects
 * @param {Map<string, any>} globalFonts
 * @param {Map<number, any>} fontCache
 */
function buildPageFonts(pageObj, objects, globalFonts, fontCache) {
  const fonts = new Map();
  const resources = pageResources(pageObj, objects);
  if (!resources) return fonts;
  const fontEntry = dictValue(resources, 'Font');
  const fontDict = resolveDictText(objects, fontEntry);
  if (!fontDict) return fonts;
  for (const m of fontDict.matchAll(/\/([^\s/[\]<>()%]+)\s+(\d+)\s+\d+\s+R/g)) {
    const name = unescapeName(m[1]);
    const info = getFontInfo(objects, Number(m[2]), fontCache);
    if (!info) continue;
    fonts.set(name, info);
    if (!globalFonts.has(name)) globalFonts.set(name, info);
  }
  return fonts;
}

function unescapeName(name) {
  return name.replace(/#([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * @param {Map<number, any>} objects
 * @param {number} num
 * @param {Map<number, any>} cache
 */
function getFontInfo(objects, num, cache) {
  if (cache.has(num)) return cache.get(num);
  const obj = objects.get(num);
  if (!obj) return null;
  const dict = obj.dictText || '';
  const subtype = (/\/Subtype\s*\/([A-Za-z0-9]+)/.exec(dict) || [])[1] || '';
  let encoding = '';
  const encEntry = dictValue(dict, 'Encoding');
  if (encEntry?.kind === 'name') encoding = encEntry.name;
  else if (encEntry?.kind === 'dict') encoding = dictValue(encEntry.text, 'BaseEncoding')?.name || '';

  let cmap = null;
  const toUni = dictValue(dict, 'ToUnicode');
  if (toUni?.kind === 'ref') {
    const cmapObj = objects.get(toUni.num);
    const data = cmapObj ? decodeStream(cmapObj, objects) : null;
    if (data) cmap = parseCMap(data.toString('latin1'));
  }
  const info = {
    num,
    subtype,
    encoding,
    map: cmap?.map ?? null,
    width: cmap?.width || (subtype === 'Type0' ? 2 : 1),
  };
  cache.set(num, info);
  return info;
}

/* ------------------------------------------------------------------ *
 * ToUnicode CMap
 * ------------------------------------------------------------------ */

function hexToBytes(hex) {
  const clean = String(hex).replace(/[^0-9A-Fa-f]/g, '');
  return Buffer.from(clean.length % 2 ? `${clean}0` : clean, 'hex');
}

function hexToInt(hex) {
  const clean = String(hex).replace(/[^0-9A-Fa-f]/g, '');
  if (!clean) return 0;
  return parseInt(clean, 16);
}

/** Destination hex string -> JS string (UTF-16BE code units). */
function hexToUnicode(hex) {
  const bytes = hexToBytes(hex);
  if (!bytes.length) return '';
  if (bytes.length === 1) return String.fromCharCode(bytes[0]);
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  return out;
}

/** bfrange increment: shift the last UTF-16 code unit. */
function incrementUnicode(text, delta) {
  if (!text) return text;
  const units = Array.from(text);
  const last = units[units.length - 1].charCodeAt(0);
  units[units.length - 1] = String.fromCharCode((last + delta) & 0xffff);
  return units.join('');
}

/**
 * Parse `beginbfchar` / `beginbfrange` blocks of a ToUnicode CMap.
 * @param {string} text
 * @returns {{ map: Map<number, string>, width: number }}
 */
export function parseCMap(text) {
  const map = new Map();
  let width = 0;

  for (const block of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
      const bytes = hexToBytes(m[1]).length;
      if (bytes) { width = Math.max(width, bytes === 4 ? 2 : Math.min(bytes, 2)); }
    }
  }

  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]*)>/g)) {
      const srcBytes = hexToBytes(m[1]).length;
      if (srcBytes) width = Math.max(width, srcBytes > 1 ? 2 : 1);
      const code = hexToInt(m[1]);
      const dest = hexToUnicode(m[2]);
      if (dest) map.set(code, dest);
    }
  }

  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1];
    const entryRe = /<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*(?:<([0-9A-Fa-f\s]*)>|\[([\s\S]*?)\])/g;
    let m;
    while ((m = entryRe.exec(body))) {
      const lo = hexToInt(m[1]);
      const hi = hexToInt(m[2]);
      const srcBytes = hexToBytes(m[1]).length;
      if (srcBytes) width = Math.max(width, srcBytes > 1 ? 2 : 1);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo || hi - lo > 65535) continue;
      if (m[3] !== undefined) {
        const dest = hexToUnicode(m[3]);
        if (!dest) continue;
        for (let code = lo; code <= hi; code += 1) map.set(code, incrementUnicode(dest, code - lo));
      } else if (m[4] !== undefined) {
        let index = 0;
        for (const item of m[4].matchAll(/<([0-9A-Fa-f\s]*)>/g)) {
          const code = lo + index;
          index += 1;
          if (code > hi) break;
          const dest = hexToUnicode(item[1]);
          if (dest) map.set(code, dest);
        }
      }
    }
  }

  return { map, width: width || 1 };
}

/* ------------------------------------------------------------------ *
 * text byte decoding
 * ------------------------------------------------------------------ */

function looksLikeGbk(bytes) {
  let pairs = 0;
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) { i += 1; continue; }
    const next = bytes[i + 1];
    if (b >= 0x81 && b <= 0xfe && next !== undefined && next >= 0x40 && next <= 0xfe && next !== 0x7f) {
      pairs += 1;
      i += 2;
      continue;
    }
    return false;
  }
  return pairs > 0;
}

function looksLikeUtf16(bytes) {
  if (bytes.length < 2 || bytes.length % 2 !== 0) return false;
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return true;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return false; // little endian, not handled here
  let cjk = 0;
  let total = 0;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const unit = (bytes[i] << 8) | bytes[i + 1];
    total += 1;
    if ((unit >= 0x3000 && unit <= 0x9fff) || (unit >= 0xff00 && unit <= 0xffef) || unit === 0x0020 || unit === 0x000a) cjk += 1;
  }
  return total > 0 && cjk / total >= 0.6;
}

function utf16be(bytes) {
  let start = 0;
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) start = 2;
  let out = '';
  for (let i = start; i + 1 < bytes.length; i += 2) {
    const unit = (bytes[i] << 8) | bytes[i + 1];
    if (unit >= 0xd800 && unit <= 0xdbff && i + 3 < bytes.length) {
      const low = (bytes[i + 2] << 8) | bytes[i + 3];
      if (low >= 0xdc00 && low <= 0xdfff) {
        out += String.fromCodePoint(0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00));
        i += 2;
        continue;
      }
    }
    out += String.fromCharCode(unit);
  }
  if (bytes.length % 2) out += String.fromCharCode(bytes[bytes.length - 1]);
  return out;
}

/**
 * True when the byte string is essentially printable ASCII (a Latin-script
 * font, not CJK bytes). Used to stop the GBK / UTF-16 heuristics from
 * mangling pure Latin text: "Se" happens to look like a valid UTF-16BE unit.
 * @param {Buffer} bytes
 */
function mostlyPrintableAscii(bytes) {
  if (!bytes.length) return false;
  let printable = 0;
  for (const b of bytes) {
    if ((b >= 0x20 && b <= 0x7e) || b === 0x09 || b === 0x0a || b === 0x0d) printable += 1;
  }
  return printable / bytes.length >= 0.85;
}

function decodeSimple(bytes) {
  if (!bytes.length) return '';
  if (mostlyPrintableAscii(bytes)) return tryDecode('windows-1252', bytes) ?? bytes.toString('latin1');
  if (looksLikeGbk(bytes)) {
    const gb = tryDecode('gb18030', bytes) ?? tryDecode('gbk', bytes);
    if (gb) return gb;
  }
  if (looksLikeUtf16(bytes)) return utf16be(bytes);
  return tryDecode('windows-1252', bytes) ?? bytes.toString('latin1');
}

function decodeType0(bytes, font) {
  if (mostlyPrintableAscii(bytes)) return decodeSimple(bytes);
  const encoding = String(font?.encoding || '').toLowerCase();
  if (encoding.includes('ucs2') || encoding.includes('utf16') || encoding.includes('unicode')) return utf16be(bytes);
  if (encoding.includes('gbk') || encoding.includes('gb2312') || encoding.includes('gbt') || encoding.includes('gb-')) {
    const gb = tryDecode('gb18030', bytes) ?? tryDecode('gbk', bytes);
    if (gb) return gb;
  }
  if (encoding.includes('big5') || encoding.includes('cns')) {
    const b5 = tryDecode('big5', bytes);
    if (b5) return b5;
  }
  if (encoding.includes('identity')) {
    if (looksLikeUtf16(bytes)) return utf16be(bytes);
    return decodeSimple(bytes);
  }
  if (looksLikeUtf16(bytes)) return utf16be(bytes);
  if (looksLikeGbk(bytes)) {
    const gb = tryDecode('gb18030', bytes);
    if (gb) return gb;
  }
  return decodeSimple(bytes);
}

/**
 * Decode a PDF string operand using its current font.
 * @param {Buffer} bytes
 * @param {any} font
 */
function decodeTextBytes(bytes, font) {
  if (!bytes || !bytes.length) return '';
  const map = font?.map;
  if (map && map.size) {
    const width = font.width === 2 ? 2 : 1;
    let out = '';
    for (let i = 0; i + width <= bytes.length; i += width) {
      const code = width === 2 ? (bytes[i] << 8) | bytes[i + 1] : bytes[i];
      const hit = map.get(code);
      if (hit !== undefined) {
        out += hit;
        continue;
      }
      const chunk = bytes.subarray(i, i + width);
      if (width === 2) {
        if (looksLikeUtf16(chunk)) out += utf16be(chunk);
      } else {
        out += decodeSimple(chunk);
      }
    }
    return out;
  }
  if (font?.subtype === 'Type0') return decodeType0(bytes, font);
  return decodeSimple(bytes);
}

/* ------------------------------------------------------------------ *
 * content stream lexer + interpreter
 * ------------------------------------------------------------------ */

/**
 * @typedef {{type:'num', value:number}
 *   | {type:'name', value:string}
 *   | {type:'str', bytes:Buffer}
 *   | {type:'arr', items:any[]}
 *   | {type:'op', value:string}} Token
 */

/**
 * @param {string} text latin1 content stream
 * @returns {Token[]}
 */
function tokenize(text) {
  /** @type {Token[]} */
  const tokens = [];
  const arrStack = [];
  let i = 0;
  const push = (token) => {
    if (arrStack.length) arrStack[arrStack.length - 1].items.push(token);
    else tokens.push(token);
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\0') { i += 1; continue; }
    if (ch === '%') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i += 1;
      continue;
    }
    if (ch === '(') {
      const parsed = parseLiteralString(text, i);
      push({ type: 'str', bytes: parsed.bytes });
      i = parsed.next;
      continue;
    }
    if (ch === '<' && text[i + 1] === '<') {
      const end = sliceBalanced(text, i, '<<', '>>');
      i += end.length;
      continue;
    }
    if (ch === '<') {
      const close = text.indexOf('>', i + 1);
      const hex = text.slice(i + 1, close === -1 ? text.length : close);
      push({ type: 'str', bytes: hexToBytes(hex) });
      i = close === -1 ? text.length : close + 1;
      continue;
    }
    if (ch === '[') { arrStack.push({ type: 'arr', items: [] }); i += 1; continue; }
    if (ch === ']') {
      const arr = arrStack.pop();
      if (arr) push(arr);
      i += 1;
      continue;
    }
    if (ch === '/' ) {
      const m = /^\/[^\s/[\]<>(){}%]*/.exec(text.slice(i));
      const name = m ? m[0].slice(1) : '';
      push({ type: 'name', value: unescapeName(name) });
      i += m ? m[0].length : 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (/[0-9+\-.]/.test(ch)) {
      const m = /^[+-]?(?:\d+\.\d*|\.\d+|\d+)/.exec(text.slice(i));
      if (m) {
        push({ type: 'num', value: Number(m[0]) });
        i += m[0].length;
        continue;
      }
    }
    if (/[A-Za-z'"*]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9*'"]/.test(text[j])) j += 1;
      const op = text.slice(i, j);
      push({ type: 'op', value: op });
      i = j;
      continue;
    }
    i += 1; // stray byte / brace: ignore
  }
  return tokens;
}

/** Parse a `(literal string)` starting at `start`; returns bytes + next index. */
function parseLiteralString(text, start) {
  const out = [];
  let i = start + 1;
  let depth = 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      const next = text[i + 1];
      i += 2;
      switch (next) {
        case 'n': out.push(0x0a); break;
        case 'r': out.push(0x0d); break;
        case 't': out.push(0x09); break;
        case 'b': out.push(0x08); break;
        case 'f': out.push(0x0c); break;
        case '(': out.push(0x28); break;
        case ')': out.push(0x29); break;
        case '\\': out.push(0x5c); break;
        case '\r': if (text[i] === '\n') i += 1; break;
        case '\n': break;
        default:
          if (next >= '0' && next <= '7') {
            let octal = next;
            let k = 0;
            while (k < 2 && text[i] >= '0' && text[i] <= '7') { octal += text[i]; i += 1; k += 1; }
            out.push(parseInt(octal, 8) & 0xff);
          } else if (next !== undefined) {
            out.push(next.charCodeAt(0) & 0xff);
          }
      }
      continue;
    }
    if (ch === '(') { depth += 1; out.push(0x28); i += 1; continue; }
    if (ch === ')') {
      depth -= 1;
      i += 1;
      if (depth === 0) break;
      out.push(0x29);
      continue;
    }
    out.push(ch.charCodeAt(0) & 0xff);
    i += 1;
  }
  return { bytes: Buffer.from(out), next: i };
}

/**
 * Interpret one content stream and return its text.
 * @param {string} content
 * @param {Map<string, any>} pageFonts
 * @param {Map<string, any>} globalFonts
 * @param {any} fallbackFont
 */
function decodeContent(content, pageFonts, globalFonts, fallbackFont) {
  const tokens = tokenize(content);
  /** @type {any[]} */
  const stack = [];
  /** @type {string[]} */
  const pieces = [];
  let lastChar = '';

  const pushText = (value) => {
    if (!value) return;
    pieces.push(value);
    lastChar = value[value.length - 1];
  };
  const newline = () => {
    if (!pieces.length || lastChar === '\n') return;
    pieces.push('\n');
    lastChar = '\n';
  };
  const space = () => {
    if (!pieces.length) return;
    if (lastChar === '\n' || lastChar === ' ' || lastChar === '') return;
    pieces.push(' ');
    lastChar = ' ';
  };

  let font = fallbackFont;
  let fontSize = 12;
  let tmY = 0;
  let lastY = null;

  const show = (bytes) => {
    const text = decodeTextBytes(bytes, font).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
    if (!text) return;
    pushText(text);
    if (lastY === null) lastY = tmY;
  };

  const moveY = (absolute) => {
    if (lastY === null) { lastY = absolute; return; }
    if (Math.abs(absolute - lastY) > 1) newline();
    lastY = absolute;
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'op') {
      stack.push(token);
      continue;
    }
    const op = token.value;
    switch (op) {
      case 'BI': { // inline image: skip binary payload up to EI
        while (index + 1 < tokens.length) {
          index += 1;
          const t = tokens[index];
          if (t.type === 'op' && t.value === 'EI') break;
        }
        break;
      }
      case 'BT':
        stack.length = 0;
        tmY = 0;
        lastY = null;
        break;
      case 'ET':
        stack.length = 0;
        break;
      case 'Tf': {
        const size = stack[stack.length - 1];
        const nameTok = stack[stack.length - 2];
        if (nameTok?.type === 'name') {
          font = pageFonts.get(nameTok.value) || globalFonts.get(nameTok.value) || fallbackFont;
        }
        if (size?.type === 'num') fontSize = size.value;
        stack.length = 0;
        break;
      }
      case 'Td':
      case 'TD': {
        const tyTok = stack[stack.length - 1];
        const txTok = stack[stack.length - 2];
        const tx = txTok?.type === 'num' ? txTok.value : 0;
        const ty = tyTok?.type === 'num' ? tyTok.value : 0;
        if (op === 'TD') { /* leading = -ty, unused */ }
        if (Math.abs(ty) > 0.5) {
          tmY += ty;
          moveY(tmY);
        } else if (tx > Math.abs(fontSize) * 1.6) {
          space();
        }
        stack.length = 0;
        break;
      }
      case 'Tm': {
        const nums = stack.filter((t) => t.type === 'num').map((t) => t.value);
        if (nums.length >= 6) {
          const ty = nums[5];
          if (lastY === null) lastY = ty;
          else if (Math.abs(ty - lastY) > 1) newline();
          lastY = ty;
          tmY = ty;
        }
        stack.length = 0;
        break;
      }
      case 'T*':
        newline();
        stack.length = 0;
        break;
      case 'Tj': {
        const str = stack[stack.length - 1];
        if (str?.type === 'str') show(str.bytes);
        stack.length = 0;
        break;
      }
      case 'TJ': {
        const arr = stack[stack.length - 1];
        if (arr?.type === 'arr') {
          for (const item of arr.items) {
            if (item.type === 'str') show(item.bytes);
            else if (item.type === 'num' && item.value <= -120) space();
          }
        }
        stack.length = 0;
        break;
      }
      case "'": {
        const str = stack[stack.length - 1];
        newline();
        if (str?.type === 'str') show(str.bytes);
        stack.length = 0;
        break;
      }
      case '"': {
        const str = stack[stack.length - 1];
        newline();
        if (str?.type === 'str') show(str.bytes);
        stack.length = 0;
        break;
      }
      default:
        stack.length = 0;
        break;
    }
  }

  return pieces.join('');
}

/* ------------------------------------------------------------------ *
 * normalisation + public entry point
 * ------------------------------------------------------------------ */

/**
 * Chromium (and a few other producers) sometimes map glyphs to the Kangxi
 * Radicals / CJK Compatibility Ideographs blocks instead of the unified
 * ideograph. Those code points look identical but break keyword matching and
 * display, so fold them back with a targeted NFKC pass (only these ranges —
 * NFKC on the whole string would also turn Chinese punctuation into ASCII).
 * @param {string} text
 */
function foldCompatIdeographs(text) {
  return text.replace(/[\u2e80-\u2fdf\uf900-\ufaff\u2f800-\u2fa1f]/g, (ch) => {
    const folded = ch.normalize('NFKC');
    return folded.length === 1 ? folded : ch;
  });
}

/**
 * @param {string} raw
 */
function normalizeText(raw) {
  const lines = foldCompatIdeographs(String(raw)).split('\n').map((line) => line
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim());
  /** @type {string[]} */
  const out = [];
  for (const line of lines) {
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n')
    // PDF producers often emit a space between every CJK glyph.
    .replace(/([\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]) +(?=[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef])/g, '$1')
    .trim();
}

/**
 * @param {Buffer} buf
 * @returns {{ text: string, meta: { ext:'pdf', chars:number, pages?: number, isScanned: boolean, fonts: number } }}
 */
export function extractPdfText(buf) {
  const head = buf.subarray(0, 1024).toString('latin1');
  if (!head.includes('%PDF-')) {
    if (buf.length >= 8 && buf.readUInt32BE(0) === 0xd0cf11e0) {
      throw documentError(
        'EXTRACT_UNSUPPORTED',
        '这看起来是旧版 Word (.doc) 文件（扩展名却是 .pdf）。请用 Word / WPS 另存为 .docx 或导出为 PDF 后重新上传。',
      );
    }
    throw documentError('EXTRACT_CORRUPT', '这个文件不是有效的 PDF（缺少 %PDF 文件头），请重新导出后再上传。');
  }
  const src = buf.toString('latin1');
  const objects = scanObjects(buf, src);
  resolveStreams(buf, src, objects);
  expandObjectStreams(objects);

  const pages = collectPages(objects);
  const fontCache = new Map();
  /** @type {Map<string, any>} */
  const globalFonts = new Map();
  /** @type {string[]} */
  const pageTexts = [];

  for (const page of pages) {
    const fonts = buildPageFonts(page, objects, globalFonts, fontCache);
    const streams = pageContentStreams(page, objects);
    const fallbackFont = fonts.size === 1 ? [...fonts.values()][0] : null;
    const chunksOfPage = [];
    for (const streamObj of streams) {
      const data = decodeStream(streamObj, objects);
      if (!data || !data.length) continue;
      chunksOfPage.push(decodeContent(data.toString('latin1'), fonts, globalFonts, fallbackFont));
    }
    const pageText = chunksOfPage.join('\n');
    if (pageText.trim()) pageTexts.push(pageText);
  }

  // Broken page tree / missing /Contents: scan every content-looking stream.
  if (!pageTexts.length) {
    const fallbackFont = globalFonts.size === 1 ? [...globalFonts.values()][0] : null;
    for (const obj of objects.values()) {
      if (!obj.stream) continue;
      const data = decodeStream(obj, objects);
      if (!data || !data.length) continue;
      const sample = data.subarray(0, Math.min(data.length, 4096)).toString('latin1');
      if (!/\bBT\b/.test(sample) || !/(Tj|TJ)\b/.test(sample)) continue;
      const text = decodeContent(data.toString('latin1'), globalFonts, globalFonts, fallbackFont);
      if (text.trim()) pageTexts.push(text);
    }
  }

  const text = normalizeText(pageTexts.join('\n\n'));
  const visibleChars = text.replace(/\s+/g, '').length;
  const pageCount = pages.length || undefined;

  if (visibleChars < 30) {
    throw documentError(
      'EXTRACT_EMPTY',
      '没能从这个 PDF 里读出文字：它很可能是扫描件或图片型 PDF。请把简历内容直接粘贴到输入框，或换一份文字版 PDF 重新上传。',
      { meta: { ext: 'pdf', chars: text.length, pages: pageCount, isScanned: true, fonts: fontCache.size } },
    );
  }

  return {
    text,
    meta: {
      ext: 'pdf',
      chars: text.length,
      ...(pageCount ? { pages: pageCount } : {}),
      isScanned: false,
      fonts: fontCache.size,
    },
  };
}
