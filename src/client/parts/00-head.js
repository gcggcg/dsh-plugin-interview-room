/* ============================================================================
 * 面试直通室 · 浏览器端单文件产物
 * ----------------------------------------------------------------------------
 * 由 test/client/build-client.mjs 从 src/client/parts/*.js 顺序拼接生成，
 * 再由 test/client/smoke.mjs 校验。请修改 parts 下的片段，不要直接改本文件。
 *
 * 约束：只允许 require('react') / require('react-dom')；不使用 import/export；
 * 不依赖任何 @deepseek-ai/* 原语；不改 document.body（全屏房间 portal 除外）。
 * ========================================================================== */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-interview-room',
  factory(require) {
    const React = require('react');
    const ReactDOM = (function () {
      try {
        return require('react-dom');
      } catch (error) {
        return undefined;
      }
    })();
    const h = React.createElement;

    /** 本插件在 locale 服务里的命名空间。 */
    const NS = 'interview-room';
    /** 所有样式类与关键帧的前缀，避免污染宿主样式。 */
    const PREFIX = 'ir-';
    /** 房间叠加层 z-index：高于宿主弹出层（1100）与常规内容。 */
    const ROOM_Z = 2400;
    /** 上传大小上限：25MB（与宿主一致）。 */
    const MAX_FILE_BYTES = 25 * 1024 * 1024;
    /** 支持的简历扩展名。 */
    const RESUME_EXTS = ['pdf', 'doc', 'docx', 'txt', 'md'];
    /** 会话卡片中允许出现的 stage 顺序。 */
    const STAGE_ORDER = ['idle', 'resume', 'job', 'rounds', 'planned', 'interviewing', 'scored', 'optimized'];
    /** 各步骤对应的 stage 门槛（用于左侧步骤条完成态）。 */
    const STAGE_RANK = { idle: 0, resume: 1, job: 2, rounds: 3, planned: 4, interviewing: 5, scored: 6, optimized: 7 };
    /** 错误码 → 词典键（避免动态拼接 key）。 */
    const ERROR_KEYS = {
      TIMEOUT: 'error.TIMEOUT',
      NETWORK: 'error.NETWORK',
      NO_SESSION: 'error.NO_SESSION',
      FILE_TOO_LARGE: 'error.FILE_TOO_LARGE',
      UNSUPPORTED_TYPE: 'error.UNSUPPORTED_TYPE',
      EMPTY_TEXT: 'error.EMPTY_TEXT',
      EXTRACT_UNSUPPORTED: 'error.EXTRACT_UNSUPPORTED',
      VALIDATION: 'error.VALIDATION',
      BUSY: 'error.BUSY',
      NOT_FOUND: 'error.NOT_FOUND',
      LLM_UNAVAILABLE: 'error.LLM_UNAVAILABLE',
    };

    /* ---------------------------------------------------------------- 基础工具 */

    function asArray(value) {
      return Array.isArray(value) ? value : [];
    }

    function clamp(value, low, high) {
      const n = typeof value === 'number' && Number.isFinite(value) ? value : low;
      return n < low ? low : n > high ? high : n;
    }

    function toInt(value, fallback) {
      const n = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(n) ? Math.round(n) : fallback;
    }

    function nonEmpty(value) {
      return typeof value === 'string' && value.length > 0;
    }

    /** 把 "{name}" 占位符替换为参数值。 */
    function interpolate(text, params) {
      if (!nonEmpty(text) || params === undefined || params === null) return text === undefined ? '' : text;
      return text.replace(/\{(\w+)\}/g, function (match, key) {
        const value = params[key];
        return value === undefined || value === null ? match : String(value);
      });
    }

    /** 点号路径查表（兼容扁平键与嵌套 meta）。 */
    function lookup(dict, key) {
      if (!dict || typeof key !== 'string') return undefined;
      if (typeof dict[key] === 'string') return dict[key];
      const parts = key.split('.');
      let node = dict;
      for (let index = 0; index < parts.length; index += 1) {
        if (node === null || typeof node !== 'object') return undefined;
        node = node[parts[index]];
      }
      return typeof node === 'string' ? node : undefined;
    }

    /** 模块级兜底 t：词典缺失时返回键名，保证永不抛错。 */
    let fallbackT = function (key) {
      const value = lookup(zh, key);
      return typeof value === 'string' ? value : key;
    };

    /** 用宿主 locale 服务生成 t，并保留中文兜底。 */
    function makeT(ctx) {
      let bound;
      try {
        bound = ctx && ctx.locale && typeof ctx.locale.bind === 'function' ? ctx.locale.bind(NS) : undefined;
      } catch (error) {
        bound = undefined;
      }
      return function t(key, params) {
        let value;
        if (typeof bound === 'function') {
          try {
            value = bound(key, params);
          } catch (error) {
            value = undefined;
          }
        }
        if (typeof value !== 'string' || value.length === 0 || value === key) value = lookup(zh, key);
        if (typeof value !== 'string' || value.length === 0) value = key;
        return interpolate(value, params);
      };
    }

    /** 组件取 t：优先槽位注入的 props.t，其次 apply 时绑定的 t，最后词典兜底。 */
    let moduleT = fallbackT;
    function pickT(props) {
      /* 本插件的文案一律走自带词典：宿主 t 在命名空间未注册时只会回传 key，
       * 直接用它会让界面出现 pill.label 这类原始键名。 */
      if (typeof moduleT === 'function') return moduleT;
      return props && typeof props.t === 'function' ? props.t : moduleT;
    }

    /* ------------------------------------------------------- projection 归一化 */

    function projectionId(source, depth) {
      const level = typeof depth === 'number' ? depth : 0;
      if (level > 4 || source === undefined || source === null) return undefined;
      if (typeof source === 'string') return source.length > 0 ? source : undefined;
      if (typeof source === 'number') return String(source);
      if (Array.isArray(source)) return projectionId(source[0], level + 1);
      if (typeof source === 'object') {
        const probes = ['id', 'presetId', 'value', 'name', 'key'];
        for (let index = 0; index < probes.length; index += 1) {
          const candidate = source[probes[index]];
          if (typeof candidate === 'string' && candidate.length > 0) return candidate;
        }
        const getters = ['get', 'getState', 'current', 'peek'];
        for (let index = 0; index < getters.length; index += 1) {
          const getter = source[getters[index]];
          if (typeof getter === 'function') {
            try {
              const value = getter.call(source);
              const normalized = projectionId(value, level + 1);
              if (normalized !== undefined) return normalized;
            } catch (error) {
              /* 投影源读取失败时按未知处理 */
            }
          }
        }
        if (source.id !== undefined) return projectionId(source.id, level + 1);
      }
      return undefined;
    }

    /** 是否为面试直通室预设；投影不可用时返回 true（按钮本身无害）。 */
    function presetIsInterview(source) {
      if (source === undefined || source === null) return true;
      const id = projectionId(source);
      if (id === undefined) return true;
      return /interview-room/i.test(id);
    }

    /* ------------------------------------------------------------- 会话 id 解析 */

    function candidateId(value) {
      if (typeof value === 'string' && value.length > 0) return value;
      if (typeof value === 'number') return String(value);
      if (value !== null && typeof value === 'object' && typeof value.toString === 'function') {
        try {
          const text = value.toString();
          if (nonEmpty(text) && text !== '[object Object]') return text;
        } catch (error) {
          return undefined;
        }
      }
      return undefined;
    }

    /** 槽位 props 形态不统一，这里把所有已知入口都试一遍。 */
    function resolveSessionId(props) {
      if (!props || typeof props !== 'object') return undefined;
      const direct = [props.sessionId, props['session-id'], props.session && props.session.id, props.session && props.session.sessionId, props.conversation && props.conversation.sessionId, props.conversation && props.conversation.id, props.sessionState && props.sessionState.id];
      for (let index = 0; index < direct.length; index += 1) {
        const id = candidateId(direct[index]);
        if (id !== undefined) return id;
      }
      if (props.session && typeof props.session === 'object' && typeof props.session.toString === 'function') {
        const id = candidateId(props.session);
        if (id !== undefined && id !== '[object Object]') return id;
      }
      return undefined;
    }

    /* ----------------------------------------------------------------- 错误处理 */

    function apiError(code, message) {
      const error = new Error(nonEmpty(message) ? message : code);
      error.code = nonEmpty(code) ? code : 'UNKNOWN';
      error.irError = true;
      return error;
    }

    function errorInfo(error) {
      if (error === undefined || error === null) return { code: 'UNKNOWN', message: '' };
      if (typeof error === 'string') return { code: 'UNKNOWN', message: error };
      const code = nonEmpty(error.code) ? error.code : 'UNKNOWN';
      const message = nonEmpty(error.message) ? error.message : '';
      return { code: code, message: message };
    }

    /** 通知文案：已知错误码走词典，未知错误码直接展示宿主中文 message。 */
    function noticeText(t, notice) {
      if (!notice) return '';
      const key = ERROR_KEYS[notice.code];
      if (key !== undefined) {
        const label = t(key);
        if (label !== key) return label;
      }
      if (nonEmpty(notice.message)) return notice.message;
      return t('error.banner');
    }

    function noticeFromError(error) {
      const info = errorInfo(error);
      return { tone: 'error', code: info.code, message: info.message };
    }

    /* ----------------------------------------------------------------- 格式化 */

    function fmtBytes(bytes) {
      const n = typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : 0;
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function pad2(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function fmtSeconds(total) {
      const value = Math.max(0, toInt(total, 0));
      const minutes = Math.floor(value / 60);
      const seconds = value % 60;
      return pad2(minutes) + ':' + pad2(seconds);
    }

    function fmtClock(date) {
      const d = date instanceof Date ? date : new Date();
      return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    }

    function fmtElapsed(startedAt, now) {
      const start = typeof startedAt === 'number' ? startedAt : 0;
      const end = typeof now === 'number' ? now : Date.now();
      if (start <= 0) return '00:00';
      return fmtSeconds(Math.max(0, Math.floor((end - start) / 1000)));
    }

    function fmtTime(ts) {
      if (typeof ts !== 'number' || ts <= 0) return '';
      try {
        return new Date(ts).toLocaleTimeString(undefined, { hour12: false });
      } catch (error) {
        return '';
      }
    }

    function fmtDate(ts) {
      if (typeof ts !== 'number' || ts <= 0) return '';
      try {
        return new Date(ts).toLocaleString();
      } catch (error) {
        return '';
      }
    }

    function fileExt(name) {
      const text = typeof name === 'string' ? name : '';
      const dot = text.lastIndexOf('.');
      return dot >= 0 ? text.slice(dot + 1).toLowerCase() : '';
    }

    function shorten(text, max) {
      const value = typeof text === 'string' ? text : '';
      const limit = typeof max === 'number' ? max : 80;
      return value.length <= limit ? value : value.slice(0, limit - 1) + '…';
    }

    function cx() {
      const out = [];
      for (let index = 0; index < arguments.length; index += 1) {
        const value = arguments[index];
        if (typeof value === 'string' && value.length > 0) out.push(value);
      }
      return out.join(' ');
    }

    /** 评分色：≥85 金亮 / ≥70 金 / ≥55 暖褐 / 其余 灰。 */
    function scoreColor(score) {
      const value = clamp(score, 0, 100);
      if (value >= 85) return '#f2d59a';
      if (value >= 70) return '#d9b26a';
      if (value >= 55) return '#c39a55';
      return '#9a8f7a';
    }
