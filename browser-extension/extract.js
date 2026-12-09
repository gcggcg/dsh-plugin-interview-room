const JOB_SECTION_LABELS = new Set([
  '职位描述',
  '岗位描述',
  '职位介绍',
  '职位信息',
  '岗位介绍',
  '岗位职责',
  '工作职责',
  '工作内容',
  '主要职责',
  '任职要求',
  '职位要求',
  '岗位要求',
  '任职资格',
  '工作要求',
]);

const MAX_PREVIEW_CHARS = 40_000;

/**
 * 支持自动提取的招聘平台。
 * hosts/paths 与 Host 侧 browser-bridge.js 的白名单保持一致，只放行「单个职位详情页」。
 */
const PLATFORMS = {
  boss: {
    label: 'BOSS直聘',
    hosts: ['www.zhipin.com', 'zhipin.com'],
    match(url) {
      const path = url.pathname.replace(/\/+$/, '') || '/';
      if (/^\/job_detail\/[^/]+$/i.test(path)) return true;
      if (path === '/web/geek/job') {
        const jobId = url.searchParams.get('jobId') || url.searchParams.get('jobid') || '';
        return /^[A-Za-z0-9_-]{4,128}$/.test(jobId);
      }
      return false;
    },
  },
  liepin: {
    label: '猎聘',
    hosts: ['www.liepin.com', 'liepin.com'],
    match(url) {
      const path = url.pathname.replace(/\/+$/, '') || '/';
      // 企业直招 /job/<id>.shtml，猎头职位 /a/<id>.shtml；搜索页与城市页不匹配。
      return /^\/(?:job|a)\/\d{4,20}\.shtml$/i.test(path);
    },
  },
};

function clean(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

/** Check a platform id against the supported list. */
export function isSupportedPlatform(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PLATFORMS, value);
}

/** Human-readable platform name for UI copy. */
export function platformLabel(value) {
  return isSupportedPlatform(value) ? PLATFORMS[value].label : '招聘平台';
}

/** Validate an active job-detail page; reject search lists and lookalike domains. */
export function isJobDetailUrl(value, platform) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return false;
  if (!isSupportedPlatform(platform)) return false;
  const spec = PLATFORMS[platform];
  let url;
  try { url = new URL(value); } catch { return false; }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    !spec.hosts.includes(url.hostname.toLowerCase())
  ) return false;
  return spec.match(url);
}

/** Validate an active BOSS detail page; reject search lists and lookalike domains. */
export function isBossJobDetailUrl(value) {
  return isJobDetailUrl(value, 'boss');
}

/** Validate an active Liepin detail page (`/job/<id>.shtml` or `/a/<id>.shtml`). */
export function isLiepinJobDetailUrl(value) {
  return isJobDetailUrl(value, 'liepin');
}

/** Keep only visible description/requirements sections returned by the in-page reader. */
export function normalizeJobSections(sections) {
  if (!Array.isArray(sections)) throw new Error('没有读到可见的职位描述区域。请打开某个具体职位详情页后重试。');
  const unique = new Set();
  const collected = [];
  for (const section of sections) {
    if (!section || typeof section !== 'object') continue;
    const heading = clean(section.heading).replace(/[：:]$/, '').trim();
    if (!JOB_SECTION_LABELS.has(heading)) continue;
    let text = clean(section.text);
    if (text.length < 20) continue;
    if (!text.includes(heading)) text = `${heading}\n${text}`;
    const key = text.replace(/\s+/g, ' ').toLowerCase();
    if (unique.has(key)) continue;
    unique.add(key);
    collected.push(text);
  }
  const text = collected.join('\n\n').slice(0, MAX_PREVIEW_CHARS).trim();
  if (text.replace(/\s+/g, '').length < 60) {
    throw new Error('没有找到足够长的“职位描述/任职要求”可见内容。请确认页面已完整打开。');
  }
  return { text, truncated: collected.join('\n\n').length > MAX_PREVIEW_CHARS };
}

export { JOB_SECTION_LABELS, MAX_PREVIEW_CHARS, PLATFORMS };
