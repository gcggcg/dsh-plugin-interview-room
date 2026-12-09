import {
  isJobDetailUrl,
  isSupportedPlatform,
  normalizeJobSections,
  platformLabel,
} from './extract.js';

const BRIDGE_PATH = '/api/interview-room/extension/bridge';
const SESSION_KEY = 'interviewRoomBridge';
const DEFAULT_PLATFORM = 'boss';
const $ = (id) => document.getElementById(id);
const statusNode = $('status');
const pairSection = $('pairSection');
const captureSection = $('captureSection');
const pairingInfo = $('pairingInfo');
const pairButton = $('pairButton');
const readButton = $('readButton');
const jobUrlInput = $('jobUrl');
const previewInput = $('preview');
const confirmReplace = $('confirmReplace');
const sendButton = $('sendButton');
const disconnectButton = $('disconnectButton');
let bridge = null;

/** 各平台正文兜底选择器：页面没有“职位描述”这类标题时，直接读常见正文容器。 */
const SECTION_SELECTORS = {
  boss: ['.job-sec-text', '.job-detail-section', '[class*="job-sec-text"]'],
  liepin: ['.job-intro-container', '[class*="job-intro"]', '[class*="job-description"]'],
};

const SECTION_LABELS = [
  '职位描述', '岗位描述', '职位介绍', '职位信息', '岗位介绍', '岗位职责',
  '工作职责', '工作内容', '主要职责', '任职要求', '职位要求', '岗位要求',
  '任职资格', '工作要求',
];

function setStatus(message, bad = false) {
  statusNode.textContent = message;
  statusNode.style.color = bad ? '#ff9d9d' : '#f3c96b';
}

function localOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('DSH 地址格式不正确。'); }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
    !['127.0.0.1', 'localhost'].includes(url.hostname.toLowerCase())
  ) throw new Error('只允许连接本机 localhost 或 127.0.0.1 的 DSH 地址。');
  return url.origin;
}

async function callBridge(action, payload = {}, token = '') {
  if (!bridge?.origin) throw new Error('尚未连接面试直通室。');
  let response;
  try {
    response = await fetch(`${bridge.origin}${BRIDGE_PATH}`, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error('无法连接本机 DSH。请确认 DSH 正在运行，并重新生成配对信息。');
  }
  let result;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok || !result?.ok) {
    const error = new Error(result?.error?.message || `连接失败（HTTP ${response.status}）。`);
    error.code = result?.error?.code || '';
    error.tokenConsumed = result?.tokenConsumed === true;
    error.status = response.status;
    throw error;
  }
  return result;
}

async function readSavedBridge() {
  const saved = await chrome.storage.session.get(SESSION_KEY);
  const value = saved?.[SESSION_KEY];
  if (!value || typeof value !== 'object' || !value.origin || !value.token || Date.now() >= value.expiresAt) {
    bridge = null;
    if (value) await chrome.storage.session.remove(SESSION_KEY);
    return null;
  }
  bridge = {
    origin: localOrigin(value.origin),
    token: String(value.token),
    expiresAt: Number(value.expiresAt),
    platform: isSupportedPlatform(value.platform) ? value.platform : DEFAULT_PLATFORM,
  };
  return bridge;
}

function updateSendState() {
  sendButton.disabled = !bridge || !confirmReplace.checked || previewInput.value.trim().length < 60;
}

/**
 * 在页面里执行：先按“职位描述/任职要求”等小标题找区块；
 * 找不到时再用平台常见正文容器兜底（猎聘详情页多数没有这些标题）。
 */
function readVisibleJobSections(platform, selectors, labels) {
  const allowedLabels = new Set(labels);
  const visible = (element) => {
    if (!element || typeof element.getClientRects !== 'function' || element.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  };
  const sections = [];
  const seen = new Set();
  const push = (heading, text) => {
    const value = String(text || '').trim();
    if (value.length < 60 || value.length > 24000) return;
    const key = value.replace(/\s+/g, ' ').slice(0, 200).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    sections.push({ heading, text: value });
  };

  const nodes = document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],strong,b,div,p,span');
  for (const node of Array.from(nodes).slice(0, 12000)) {
    if (!visible(node)) continue;
    const heading = String(node.innerText || node.textContent || '').replace(/[：:]$/, '').trim();
    if (!allowedLabels.has(heading)) continue;
    let container = node.parentElement;
    for (let depth = 0; depth < 5 && container && container !== document.body; depth += 1) {
      if (visible(container)) {
        const value = String(container.innerText || '').trim();
        if (value.length >= 60 && value.length <= 24000) {
          push(heading, value);
          break;
        }
      }
      container = container.parentElement;
    }
    if (sections.length >= 12) break;
  }

  if (sections.length === 0 && Array.isArray(selectors)) {
    for (const selector of selectors) {
      let matches = [];
      try { matches = Array.from(document.querySelectorAll(selector)); } catch { matches = []; }
      for (const element of matches.slice(0, 6)) {
        if (!visible(element)) continue;
        push('职位描述', element.innerText || element.textContent || '');
      }
      if (sections.length > 0) break;
    }
  }
  return { url: location.href, platform, sections };
}

async function connect() {
  pairButton.disabled = true;
  setStatus('正在配对…');
  try {
    const info = JSON.parse(pairingInfo.value);
    const origin = localOrigin(info?.origin);
    if (typeof info?.code !== 'string') throw new Error('配对信息缺少一次性配对码。');
    const requestedPlatform = info?.platform === undefined || info?.platform === ''
      ? DEFAULT_PLATFORM
      : String(info.platform);
    if (!isSupportedPlatform(requestedPlatform)) throw new Error('配对信息里的平台无效，请在面试直通室重新选择平台并生成配对信息。');
    bridge = { origin };
    // 平台由面试直通室在生成配对码时绑定，Host 端会按该平台校验 URL；响应里的 platform 为准。
    const result = await callBridge('pair', { code: info.code });
    const platform = isSupportedPlatform(result.platform) ? result.platform : requestedPlatform;
    bridge = { origin, token: result.token, expiresAt: result.expiresAt, platform };
    await chrome.storage.session.set({ [SESSION_KEY]: bridge });
    pairSection.hidden = true;
    captureSection.hidden = false;
    pairingInfo.value = '';
    setStatus(`已连接（${platformLabel(platform)}）；授权只可提交一条 JD。`);
  } catch (error) {
    bridge = null;
    setStatus(error.message || '配对失败，请重新生成配对信息。', true);
  } finally {
    pairButton.disabled = false;
  }
}

async function readCurrentPage() {
  if (!bridge?.platform) {
    setStatus('请先连接面试直通室，再读取职位页。', true);
    return;
  }
  readButton.disabled = true;
  const label = platformLabel(bridge.platform);
  setStatus(`正在读取当前${label}职位页的可见 JD…`);
  let currentTabUrl = '';
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = tabs?.[0];
    if (!tab?.id || !isJobDetailUrl(tab.url || '', bridge.platform)) {
      throw new Error(`请先打开一个${label}的具体职位详情页；搜索结果列表不支持。`);
    }
    currentTabUrl = tab.url || '';
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readVisibleJobSections,
      args: [bridge.platform, SECTION_SELECTORS[bridge.platform] || [], SECTION_LABELS],
    });
    const page = results?.[0]?.result;
    if (!page || !isJobDetailUrl(page.url || '', bridge.platform)) throw new Error(`当前页面不是${label}职位详情页。`);
    const normalized = normalizeJobSections(page.sections);
    jobUrlInput.value = page.url;
    previewInput.value = normalized.text;
    confirmReplace.checked = false;
    updateSendState();
    setStatus(normalized.truncated ? '已读取预览（内容较长，已截取到 4 万字，请检查后再发送）。' : '已读取可见 JD；请检查预览，确认后发送。');
  } catch (error) {
    // 页面地址有效但没认出 JD 区块时，保留地址，让用户把正文粘进预览框后照样能发送。
    if (currentTabUrl) {
      jobUrlInput.value = currentTabUrl;
      if (previewInput.value.trim().length === 0) {
        setStatus(`${error.message || '没有识别到职位描述'} 你可以把页面上的 JD 复制到下方预览框，勾选确认后同样可以发送。`, true);
        updateSendState();
        return;
      }
    }
    setStatus(error.message || '读取失败。请确认职位描述已展开，或回到面试直通室手动粘贴 JD。', true);
  } finally {
    readButton.disabled = false;
  }
}

async function sendJob() {
  if (!bridge?.token) {
    setStatus('配对已失效，请回到面试直通室重新配对。', true);
    return;
  }
  const platform = bridge.platform || DEFAULT_PLATFORM;
  const text = previewInput.value.trim();
  const url = jobUrlInput.value.trim();
  if (!isJobDetailUrl(url, platform) || text.length < 60) {
    setStatus('请重新读取一个具体职位详情页，并确认 JD 至少 60 个字符。', true);
    return;
  }
  sendButton.disabled = true;
  setStatus('正在发送并分析…');
  try {
    const result = await callBridge('capture', { url, text }, bridge.token);
    await chrome.storage.session.remove(SESSION_KEY);
    bridge = null;
    pairSection.hidden = false;
    captureSection.hidden = true;
    setStatus(`岗位已送入面试直通室并完成分析：${result.job?.role || '职位'}${result.job?.company ? ` · ${result.job.company}` : ''}`);
  } catch (error) {
    if (error.tokenConsumed || error.status === 401 || !error.code) {
      // Capture tokens are one-use; clear local copy when the request consumed it or delivery is unknown.
      await chrome.storage.session.remove(SESSION_KEY);
      bridge = null;
      pairSection.hidden = false;
      captureSection.hidden = true;
    }
    setStatus(error.message || '发送失败；请回到面试直通室查看状态并重新配对。', true);
  } finally {
    updateSendState();
  }
}

async function disconnect() {
  disconnectButton.disabled = true;
  try {
    if (bridge?.token) await callBridge('revoke', {}, bridge.token);
  } catch {
    // Local secret is cleared even when DSH is offline; the short server token expires soon.
  }
  await chrome.storage.session.remove(SESSION_KEY);
  bridge = null;
  pairSection.hidden = false;
  captureSection.hidden = true;
  previewInput.value = '';
  jobUrlInput.value = '';
  confirmReplace.checked = false;
  updateSendState();
  setStatus('已清除扩展中的配对信息。');
  disconnectButton.disabled = false;
}

pairButton.addEventListener('click', connect);
readButton.addEventListener('click', readCurrentPage);
sendButton.addEventListener('click', sendJob);
disconnectButton.addEventListener('click', disconnect);
confirmReplace.addEventListener('change', updateSendState);
previewInput.addEventListener('input', updateSendState);

readSavedBridge().then((saved) => {
  if (saved) {
    pairSection.hidden = true;
    captureSection.hidden = false;
    setStatus(`已连接（${platformLabel(saved.platform)}）；授权只可提交一条 JD。`);
  }
}).catch(() => {
  setStatus('扩展配对状态读取失败，请重新配对。', false);
});
