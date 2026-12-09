/* ============================================================================
 * 面试直通室 · client.js（自动生成，请勿直接修改）
 * 源文件：src/client/parts/*.js；构建：node test/client/build-client.mjs
 * 生成时间：2026-12-09T08:29:12.042Z
 * ========================================================================== */
/* ---- 00-head.js ---- */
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
/* ---- 10-i18n.js ---- */
    /* ========================================================================
     * 词典
     * ------------------------------------------------------------------------
     * 源码真值是 locale/zh.json 与 locale/en.json；构建脚本会把它们原样注入
     * 下面两个占位符（JSON 本身是合法 JS 字面量），因此词典与 locale 文件
     * 永远一致。占位符被替换前为 null，仅用于语法检查。
     * ====================================================================== */
    const zh = {
  "meta": {
    "title": "面试直通室",
    "description": "一站式 AI 模拟面试：导入简历、解析岗位、生成题目、逐题评分，并给出评分报告与简历优化建议。"
  },
  "model": {
    "label": "模型",
    "current": "当前模型",
    "switch": "切换模型",
    "loading": "正在读取可用模型…",
    "empty": "没有读到可用模型，请检查宿主配置。",
    "failed": "模型列表加载失败",
    "updated": "已切换到 {model}",
    "unknown": "未指定模型"
  },
  "archive": {
    "title": "归档",
    "caption": "同一会话的历史成果，可随时回看与下载",
    "create": "保存当前成果",
    "creating": "正在归档…",
    "empty": "还没有归档",
    "emptyHint": "完成一次面试后，点「保存当前成果」即可留存",
    "loading": "正在读取归档…",
    "detail": "归档详情",
    "back": "返回列表",
    "job": "岗位",
    "resume": "简历",
    "rounds": "轮次",
    "answered": "已答",
    "score": "综合分 {score}",
    "match": "匹配度",
    "createdAt": "归档时间",
    "stage": "阶段",
    "downloadReport": "报告文件",
    "noFiles": "这条归档没有生成文件",
    "optimized": "优化稿",
    "error": "归档读取失败",
    "delete": "删除",
    "deleting": "正在删除…",
    "deleteHint": "删除这条归档",
    "deleteConfirm": "删除「{name}」？归档目录会被一并删除，无法恢复。"
  },
  "pill": {
    "label": "面试直通室",
    "live": "面试进行中",
    "idle": "待开始",
    "open": "打开面试直通室"
  },
  "stage": {
    "resume": "简历",
    "job": "岗位",
    "rounds": "轮次",
    "interview": "面试",
    "report": "报告",
    "optimize": "优化"
  },
  "bar": {
    "label": "面试直通室",
    "resume": "简历导入",
    "job": "岗位链接",
    "rounds": "面试轮次",
    "report": "评分报告",
    "optimize": "简历优化",
    "stage": "流程",
    "hint": "点击进入面试直通室"
  },
  "room": {
    "title": "面试直通室",
    "subtitle": "把简历、岗位与面试节奏，收进同一间房",
    "staleBadge": "插件已更新 · 请重启 DSH",
    "staleHint": "磁盘上的插件代码比当前运行的进程新，重启 DSH 后新功能才会生效",
    "versionHint": "当前运行中的插件版本",
    "live": "LIVE",
    "liveText": "面试进行中",
    "idleText": "准备就绪",
    "clock": "当前时间",
    "close": "关闭房间",
    "closeHint": "关闭（Esc）",
    "reset": "重新准备",
    "resetHint": "清空本会话的面试进度",
    "resetConfirm": "确定要清空本会话的简历、岗位、题目与作答记录吗？此操作不可撤销。",
    "flow": "面试流程",
    "liveContext": "现场",
    "footnote": "数据仅保存在当前会话工作目录的 .interview-room 下。",
    "loading": "正在布置面试间…",
    "loadFailed": "房间状态读取失败",
    "noSession": "未找到会话，无法打开面试间。",
    "boundaryTitle": "这个面板出了点问题",
    "boundaryText": "故障已被隔离，其他面板仍可正常使用。",
    "boundaryRetry": "重新加载面板",
    "shortcut": "Esc 关闭",
    "ready": "就绪",
    "pending": "待完成",
    "current": "进行中",
    "done": "已完成",
    "archive": "归档",
    "archiveHint": "保存本次成果到归档",
    "restore": "一键还原",
    "restoreHint": "清空本会话数据，等同全新开始",
    "restoreTitle": "一键还原",
    "restoreText": "将清空本会话的简历、岗位、轮次、作答、评分与优化稿，回到全新状态。\n已归档的记录不受影响。",
    "restoreConfirm": "确认还原",
    "themeToLight": "切换到浅色背景",
    "themeToDark": "切换到深色背景"
  },
  "common": {
    "loading": "加载中…",
    "retry": "重试",
    "cancel": "取消",
    "confirm": "确定",
    "back": "上一步",
    "next": "下一步",
    "skip": "跳过",
    "generate": "生成",
    "refresh": "刷新",
    "upload": "上传",
    "download": "下载",
    "export": "导出",
    "points": "分",
    "chars": "字",
    "minutes": "分钟",
    "seconds": "秒",
    "of": "/",
    "total": "共",
    "optional": "选填",
    "none": "暂无",
    "empty": "暂无内容",
    "emptyTitle": "还没有内容",
    "show": "查看",
    "dismiss": "关闭提示",
    "close": "关闭",
    "saved": "已保存"
  },
  "error": {
    "banner": "操作失败，请稍后重试",
    "network": "网络异常，请检查连接后重试",
    "timeout": "请求超时。AI 处理长文档时可能需要更久，请重试",
    "unknown": "未知错误",
    "TIMEOUT": "请求超时。AI 处理长文档时可能需要更久，请重试",
    "NETWORK": "网络异常，请检查连接后重试",
    "NO_SESSION": "未找到会话，无法继续",
    "FILE_TOO_LARGE": "文件超过 25MB，请压缩后再试",
    "UNSUPPORTED_TYPE": "不支持的文件类型，请上传 PDF / DOC / DOCX / TXT / MD",
    "EMPTY_TEXT": "文档中没有解析到文字，可能是扫描件，请换一份可复制文本的文件",
    "EXTRACT_UNSUPPORTED": ".doc 为旧版格式，请另存为 .docx 后再上传",
    "VALIDATION": "请求参数不完整，请检查后重试",
    "BUSY": "上一个操作还在进行中，请稍候",
    "NOT_FOUND": "找不到对应的会话数据，请先完成前置步骤",
    "LLM_UNAVAILABLE": "当前模型不可用，请在设置中选择一个可用模型",
    "panelCrashed": "这个面板暂时无法显示，已为你保留其他内容。",
    "SPEECH_UNAVAILABLE": "当前未检测到可用的语音模型，请手写输入答案",
    "stepTitle": "这一步没有完成",
    "stepHint": "宿主返回了错误，可以直接重试；也可以关闭弹窗稍后再试。",
    "codeLabel": "错误码",
    "retryStep": "重试这一步"
  },
  "skeleton": {
    "loading": "正在载入…",
    "thinking": "AI 正在思考…"
  },
  "rail": {
    "statusDone": "已完成",
    "statusActive": "进行中",
    "statusTodo": "待开始"
  },
  "resume": {
    "title": "简历导入",
    "caption": "支持 PDF / DOCX / TXT / MD，单文件不超过 25MB",
    "drop": "把简历拖到这里，或点击选择文件",
    "dropActive": "松手即可导入",
    "accept": "支持 .pdf .doc .docx .txt .md",
    "parsing": "正在解析简历…",
    "parsingHint": "长文档可能需要几十秒，请不要关闭房间",
    "imported": "简历已导入",
    "name": "文件名",
    "size": "大小",
    "chars": "字符数",
    "path": "存储路径",
    "preview": "文本预览",
    "expand": "展开全文",
    "collapse": "收起",
    "replace": "重新导入",
    "reupload": "重新上传",
    "charsValue": "{count} 字",
    "missing": "还没有导入简历",
    "missingHint": "先导入一份简历，AI 才能基于你的经历提问",
    "reading": "正在读取文件…",
    "uploadFail": "简历上传失败",
    "dragHint": "也可以直接把文件拖进这间房",
    "uploading": "正在上传简历"
  },
  "job": {
    "title": "岗位链接",
    "caption": "粘贴岗位链接或 JD 文本，AI 会解析岗位画像与考察重点",
    "platformLabel": "选择需要登录的招聘平台（可选）",
    "platformNone": "无需登录 / 直接粘贴 JD",
    "platformBoss": "BOSS直聘",
    "platformLiepin": "猎聘",
    "openLogin": "打开平台官网",
    "loginInfo": "账号仍在平台官网登录。登录后打开具体职位详情页，在扩展中点“读取当前职位页”；插件只读取你点击后页面上可见的职位描述/要求，不读取密码或 Cookie。检查预览并确认后，JD 才会发送到当前面试会话；无法读取时仍可手动粘贴。",
    "bridgeTitle": "Chrome / Edge 扩展读取",
    "bridgePlatform": "当前平台：{platform}。同一套扩展同时支持 BOSS直聘与猎聘，切换平台后请重新生成配对信息。",
    "bridgeInfo": "先安装 README 中的配套扩展，再生成一次性配对信息并粘贴到扩展。配对只绑定当前面试会话与所选平台、限一次 JD、30 分钟后失效；不会保存平台登录态。",
    "bridgePair": "生成一次性配对信息",
    "bridgeWorking": "处理中…",
    "bridgeDisconnect": "断开配对",
    "bridgePairData": "粘贴到扩展的配对信息",
    "bridgeCopy": "复制配对信息",
    "bridgeCopied": "已复制",
    "bridgeCopyManual": "无法自动复制，请手动选择上方内容并复制。",
    "bridgeWaiting": "等待你在扩展中连接。配对码 5 分钟有效；在所选平台的单个职位详情页点击扩展读取。",
    "bridgeConnected": "扩展已连接到当前面试会话；成功读取并发送一条 JD 后本次授权即失效。",
    "bridgeCapturing": "已收到 JD，正在分析并更新面试会话…",
    "bridgeImported": "扩展读取的 JD 已分析并更新到当前面试会话。",
    "bridgeFailed": "扩展读取或岗位分析失败；原有岗位进度会保留，可重新配对或手动粘贴。",
    "bridgePairFail": "生成配对信息失败，请稍后重试。",
    "bridgeDisconnected": "已断开当前面试会话的扩展配对。",
    "bridgeExpired": "配对已过期或已断开；如需继续读取，请重新生成配对信息。",
    "bridgeRevokeFail": "断开配对失败，请重试。",
    "urlLabel": "岗位链接",
    "urlPlaceholder": "https://www.example.com/jobs/123",
    "textLabel": "岗位描述（JD 文本）",
    "textPlaceholder": "把 JD 全文粘贴到这里，越完整解析越准确…",
    "analyze": "解析岗位",
    "reanalyze": "重新解析",
    "analyzing": "正在解析岗位画像…",
    "analyzingHint": "会结合你的简历判断匹配度与考察重点",
    "needInput": "请至少填写岗位链接或 JD 文本",
    "result": "岗位画像",
    "company": "公司",
    "role": "职位",
    "seniority": "职级",
    "domain": "业务领域",
    "keywords": "关键词",
    "must": "必备要求",
    "nice": "加分项",
    "roundFocus": "各轮考察重点",
    "roundN": "第 {n} 轮",
    "missing": "还没有解析岗位",
    "missingHint": "填写链接或 JD 后点击「解析岗位」",
    "analyzeFail": "岗位解析失败",
    "fallbackTitle": "网站抓取失败",
    "fallbackHint": "很多招聘网站有反爬限制。可以把 JD 全文粘贴进来，分析效果一样。",
    "pasteLabel": "粘贴 JD 全文",
    "pastePlaceholder": "把岗位描述（职责、要求、加分项）整段粘贴到这里…",
    "pasteSubmit": "用这段 JD 分析",
    "pasteEmpty": "先粘贴一段 JD 文本，再点分析。",
    "retryFetch": "重新抓取链接",
    "manualTitle": "没抓到 JD 内容",
    "manualHint": "链接可能需要登录或被反爬拦截，你也可以直接粘贴 JD 全文。",
    "manualAction": "粘贴 JD"
  },
  "rounds": {
    "title": "面试轮次",
    "caption": "选择本次要模拟的轮次，题量会随岗位与轮次自动调整",
    "r1Name": "第一轮 · 基础面",
    "r1Desc": "履历与基本功，确认简历真实性与岗位基本匹配",
    "r2Name": "第二轮 · 深挖面",
    "r2Desc": "项目细节与技术深度，追问方案取舍与量化结果",
    "r3Name": "第三轮 · 综合面",
    "r3Desc": "综合与 HR 面，关注动机、协作、稳定性与薪资预期",
    "focus": "考察重点",
    "defaultFocus1": "自我介绍、履历梳理、岗位匹配度",
    "defaultFocus2": "项目深挖、技术方案、问题排查",
    "defaultFocus3": "职业动机、团队协作、稳定性",
    "selected": "已选 {count} 轮",
    "generate": "生成面试题",
    "regenerate": "重新生成题目",
    "generating": "正在生成题目…",
    "generatingHint": "AI 正在根据岗位与简历设计题目，大约需要 20–60 秒",
    "needOne": "请至少选择一轮面试",
    "planTitle": "题目清单",
    "planModel": "出题模型：{model}",
    "planTotal": "共 {count} 题",
    "planHint": "已按岗位相关度从高到低排序",
    "planPartial": "{rounds}没有生成成功（模型超时或返回异常），其余题目已保存，可以再点一次「生成面试题」补齐。",
    "modeAll": "全部作答",
    "modeTop": "Top N",
    "planCountLabel": "生成题量",
    "planCountAll": "全部",
    "planCountTop": "指定",
    "planCountHint": "1-{max} 题，按所选轮次平均分配",
    "planCountTooSmall": "你选了 {rounds} 轮，题量不能少于轮次数，否则会缺轮次",
    "stopAndStart": "停止生成，直接面试",
    "stopHint": "已生成的题保留，未生成的自动作废",
    "settingsTitle": "插件设置",
    "settingsShow": "展开",
    "settingsHide": "收起",
    "settingsReference": "每题参考答案上限（字）",
    "settingsReferenceHint": "200–2000 字。参考答案太短会漏掉要点，太长会拖慢出题与评分",
    "settingsProfile": "候选人画像目标字数",
    "settingsProfileHint": "600–4000 字。画像越细，出题越贴简历，但首轮出题会慢一些",
    "settingsSave": "保存设置",
    "settingsSaving": "正在保存…",
    "settingsSaved": "设置已保存，插件会在几秒内重启后生效",
    "settingsSaveFail": "设置没有保存成功",
    "settingsReadonly": "当前 DSH 环境不支持在界面里改配置，请改 profile 的 cordis.patch.yml",
    "settingsRestartHint": "保存后插件会自动重启，界面无需手动刷新",
    "topN": "只答前 {n} 题",
    "start": "开始面试",
    "starting": "正在进入面试…",
    "relevance": "相关度",
    "points": "得分要点",
    "missing": "还没有生成题目",
    "missingHint": "选好轮次后点击「生成面试题」",
    "questionNo": "第 {n} 题",
    "profileTitle": "简历画像 · 约 {chars} 字",
    "profileHint": "出题前已通读整份简历生成画像，题目与评分都基于这份画像",
    "profileFallback": "画像生成失败，本次出题按简历节选进行（可重新生成题目再试）",
    "changeRounds": "重新选题",
    "expand": "展开要点",
    "collapse": "收起要点"
  },
  "interview": {
    "title": "模拟面试",
    "caption": "认真作答，AI 会即时给出评分与改进建议",
    "questionN": "第 {n} / {total} 题",
    "roundBadge": "第 {n} 轮",
    "timer": "本题剩余",
    "timeUp": "时间到，可以继续作答或直接提交",
    "answerLabel": "你的回答",
    "answerPlaceholder": "用 STAR 结构讲清楚背景、任务、行动与结果…",
    "submit": "提交并评分",
    "submitting": "正在评分…",
    "submitAll": "全部提交评分",
    "submitAllHint": "把本次面试所有已写的答案一次性提交评分，避免漏交",
    "skip": "跳过",
    "next": "下一题",
    "prev": "上一题",
    "finish": "完成并生成报告",
    "generateReport": "生成评分报告",
    "reporting": "正在生成评分报告…",
    "feedback": "本题反馈",
    "score": "得分",
    "dimensions": "评分维度",
    "hits": "命中要点",
    "misses": "缺失要点",
    "strengths": "亮点",
    "gaps": "待改进",
    "reference": "参考答案",
    "advice": "建议",
    "notAnswered": "未作答",
    "answered": "已完成",
    "noActive": "还没有开始面试",
    "startHint": "先在「面试轮次」里生成题目并开始面试",
    "goRounds": "去选题",
    "voice": "按住说话",
    "voiceHold": "按住说话，松开转写",
    "voiceRecording": "正在录音…松开结束",
    "voiceTranscribing": "正在转写语音…",
    "voiceUnavailable": "当前未检测到可用的语音模型，请手写输入答案",
    "voiceDenied": "麦克风权限被拒绝，请在浏览器设置中允许后重试",
    "voiceFail": "语音转写失败，请手写输入",
    "voiceEmpty": "没有识别到语音内容，请再试一次",
    "voicePreparing": "正在准备麦克风…",
    "voiceUpload": "上传语音",
    "voiceUploadHint": "没有麦克风时，可上传录音文件（mp3 / m4a / wav / webm 等，≤8MB）转写成文字",
    "audioUploading": "正在转写语音文件…",
    "audioEmpty": "这段录音里没有识别到内容，请换一个文件或手写输入",
    "audioTooLarge": "语音文件超过 8MB，请压缩或截短后重试",
    "audioTypeError": "无法识别的语音格式，请改用 mp3 / m4a / wav / webm 等常见录音格式",
    "emptyAnswer": "请先输入或语音转写你的回答",
    "progress": "作答进度",
    "answeredCount": "已答 {done} / {total} 题",
    "revisit": "回看",
    "jumpHint": "点击圆点可跳转题目",
    "scoredAt": "评分于 {time}",
    "answerCharCount": "{count} 字",
    "reportReady": "报告已生成",
    "viewReport": "查看评分报告"
  },
  "report": {
    "title": "评分报告",
    "caption": "总览表现、逐题复盘与提升建议",
    "generate": "生成评分报告",
    "regenerate": "重新生成报告",
    "regenerating": "正在重新生成报告…",
    "generating": "正在汇总报告…",
    "generatingHint": "会汇总每一题的得分与要点，大约需要 20–60 秒",
    "overall": "综合得分",
    "match": "岗位匹配度",
    "roundScores": "各轮得分",
    "summary": "总评",
    "strengths": "优势",
    "risks": "风险",
    "suggestions": "改进建议",
    "learning": "学习计划",
    "detail": "逐题复盘",
    "export": "导出报告",
    "exportMd": "Markdown",
    "exportHtml": "HTML",
    "exportPdf": "PDF",
    "exportFail": "导出失败，请稍后重试",
    "noReport": "还没有评分报告",
    "noReportHint": "完成至少一题后，点击「生成评分报告」",
    "needAnswers": "至少完成一题后才能生成报告",
    "priorityHigh": "高",
    "priorityMedium": "中",
    "priorityLow": "低",
    "myAnswer": "我的回答",
    "reference": "参考答案",
    "score": "得分",
    "hitPoints": "要点命中",
    "missPoints": "遗漏要点",
    "advice": "建议",
    "question": "题目",
    "answeredN": "已答 {n} 题",
    "roundN": "第 {n} 轮",
    "noAnswerText": "（未作答）",
    "expandAll": "展开全部",
    "collapseAll": "收起全部",
    "dimension": "维度",
    "generatedAt": "生成于 {time}"
  },
  "optimize": {
    "title": "简历优化",
    "caption": "依据岗位与面试表现重写简历，并给出逐条修改说明",
    "generate": "生成优化简历",
    "regenerate": "重新优化",
    "regenerating": "正在重新优化…",
    "generating": "正在优化简历…",
    "generatingHint": "会对照岗位要求重写措辞与项目描述，大约需要 30–90 秒",
    "done": "优化完成",
    "format": "输出格式",
    "download": "下载优化简历",
    "compare": "下载对比报告",
    "changes": "修改说明",
    "before": "原文",
    "after": "建议",
    "reason": "理由",
    "section": "板块",
    "summary": "优化摘要",
    "missing": "还没有优化结果",
    "missingHint": "先生成评分报告，再让 AI 重写简历会更贴合面试表现",
    "needReport": "建议先生成评分报告",
    "noFile": "文件尚未生成，请稍后重试",
    "scanHint": "优化后的文件保存在本会话工作目录下",
    "downloadHint": "点击下载，或到 .interview-room 目录查看",
    "compareMd": "Markdown",
    "compareHtml": "HTML",
    "comparePdf": "PDF",
    "changeCount": "共 {count} 处修改",
    "fileFormat": "格式：{format}",
    "slowHint": "已等待 {seconds} 秒，模型仍在生成；可以继续等待或重试。",
    "keepWaiting": "继续等待",
    "retry": "重试"
  },
  "task": {
    "working": "正在处理…",
    "preparing": "正在准备，请稍候…",
    "progress": "已完成 {done}/{total}"
  },
  "speech": {
    "title": "语音设置",
    "caption": "语音识别由你自行配置，默认关闭；启用后可按住麦克风作答",
    "enable": "启用语音输入",
    "baseUrl": "服务地址",
    "baseUrlPlaceholder": "https://your-host/v1",
    "apiKey": "API Key",
    "apiKeyPlaceholder": "填入 API Key（留空沿用已保存的）",
    "model": "模型",
    "modelPlaceholder": "Qwen/Qwen3-ASR-1.7B",
    "test": "测试连接",
    "testing": "测试中…",
    "testOk": "连接成功",
    "testFail": "连接失败",
    "testEmpty": "请先填写服务地址和模型",
    "save": "保存",
    "saving": "保存中…",
    "saved": "语音设置已保存",
    "saveFail": "保存失败，请检查配置后重试",
    "disabledHint": "语音输入未启用，点击「语音设置」配置后即可语音作答",
    "keySaved": "已保存 Key {hint}"
  },
  "context": {
    "job": "岗位摘要",
    "resume": "简历摘要",
    "progress": "作答进度",
    "elapsed": "本次用时",
    "voice": "语音输入",
    "voiceOn": "可用",
    "voiceOff": "不可用",
    "voiceProbing": "检测中",
    "noJob": "待解析岗位",
    "noResume": "待导入简历",
    "progressOf": "{done} / {total}",
    "elapsedHint": "从开始面试计时",
    "answered": "已答",
    "remaining": "剩余",
    "current": "当前",
    "score": "均分",
    "noScore": "暂无分数",
    "modeAll": "全部作答",
    "modeTop": "Top {n}",
    "speechHint": "语音不可用时可手写"
  },
  "extension": {
    "title": "浏览器扩展",
    "show": "展开",
    "hide": "收起",
    "hint": "「面试直通室」自带一个浏览器扩展，用来读取你在 BOSS / 猎聘 打开的职位详情页。点「下载 zip」解压后，在 Chrome 或 Edge 的扩展管理页打开「开发者模式」→「加载已解压的扩展程序」，选中解压出来的文件夹即可。插件通过 npm 安装时，扩展文件藏在依赖目录里不好找，所以在这里提供一键拿走。",
    "download": "下载 zip",
    "export": "复制到会话目录",
    "working": "处理中…",
    "pathLabel": "已复制到这里",
    "copy": "复制路径",
    "copied": "已复制",
    "loadHint": "在浏览器里选中这个文件夹即可加载"
  }
};
    const en = {
  "meta": {
    "title": "Interview Fast-Track Room",
    "description": "An all-in-one AI mock interview: import your resume, parse the job, generate questions, score every answer, then get a report and a resume rewrite."
  },
  "model": {
    "label": "Model",
    "current": "Current model",
    "switch": "Switch model",
    "loading": "Loading available models…",
    "empty": "No models available. Check the host configuration.",
    "failed": "Failed to load models",
    "updated": "Switched to {model}",
    "unknown": "No model set"
  },
  "archive": {
    "title": "Archives",
    "caption": "Past results from this session, ready to revisit or download",
    "create": "Save current results",
    "creating": "Archiving…",
    "empty": "No archives yet",
    "emptyHint": "Finish an interview, then click “Save current results” to keep it",
    "loading": "Loading archives…",
    "detail": "Archive detail",
    "back": "Back to list",
    "job": "Job",
    "resume": "Resume",
    "rounds": "Rounds",
    "answered": "Answered",
    "score": "Overall {score}",
    "match": "Match",
    "createdAt": "Archived at",
    "stage": "Stage",
    "downloadReport": "Report files",
    "noFiles": "This archive has no generated files",
    "optimized": "Optimized resume",
    "error": "Failed to load archive",
    "delete": "Delete",
    "deleting": "Deleting…",
    "deleteHint": "Delete this archive",
    "deleteConfirm": "Delete \"{name}\"? Its folder is removed too, and this cannot be undone."
  },
  "pill": {
    "label": "Interview Room",
    "live": "Interview in progress",
    "idle": "Ready",
    "open": "Open the interview room"
  },
  "stage": {
    "resume": "Resume",
    "job": "Job",
    "rounds": "Rounds",
    "interview": "Interview",
    "report": "Report",
    "optimize": "Optimize"
  },
  "bar": {
    "label": "Interview Room",
    "resume": "Import resume",
    "job": "Job link",
    "rounds": "Rounds",
    "report": "Report",
    "optimize": "Optimize resume",
    "stage": "Flow",
    "hint": "Open the interview room"
  },
  "room": {
    "title": "Interview Fast-Track Room",
    "subtitle": "Resume, job and interview rhythm — all in one room",
    "staleBadge": "Plugin updated · restart DSH",
    "staleHint": "The plugin on disk is newer than the running process; restart DSH to load it",
    "versionHint": "Version currently running in this process",
    "live": "LIVE",
    "liveText": "Interview in progress",
    "idleText": "Ready",
    "clock": "Local time",
    "close": "Close room",
    "closeHint": "Close (Esc)",
    "reset": "Start over",
    "resetHint": "Clear this session's interview progress",
    "resetConfirm": "Clear this session's resume, job, questions and answers? This cannot be undone.",
    "flow": "Interview flow",
    "liveContext": "On stage",
    "footnote": "Data lives only in this session's .interview-room folder.",
    "loading": "Setting up the room…",
    "loadFailed": "Could not load the room",
    "noSession": "No session found, the room cannot open.",
    "boundaryTitle": "This panel hit a problem",
    "boundaryText": "The failure was isolated; the other panels still work.",
    "boundaryRetry": "Reload panel",
    "shortcut": "Esc to close",
    "ready": "Ready",
    "pending": "Pending",
    "current": "In progress",
    "done": "Done",
    "archive": "Archive",
    "archiveHint": "Save current results to archives",
    "restore": "Start over",
    "restoreHint": "Clear this session's data and start fresh",
    "restoreTitle": "Start over",
    "restoreText": "This clears the resume, job, rounds, answers, scores and optimized resume for this session, returning to a fresh state.\nArchived records are kept.",
    "restoreConfirm": "Start over",
    "themeToLight": "Switch to light background",
    "themeToDark": "Switch to dark background"
  },
  "common": {
    "loading": "Loading…",
    "retry": "Retry",
    "cancel": "Cancel",
    "confirm": "Confirm",
    "back": "Back",
    "next": "Next",
    "skip": "Skip",
    "generate": "Generate",
    "refresh": "Refresh",
    "upload": "Upload",
    "download": "Download",
    "export": "Export",
    "points": "pts",
    "chars": "chars",
    "minutes": "min",
    "seconds": "s",
    "of": "/",
    "total": "Total",
    "optional": "optional",
    "none": "None",
    "empty": "Nothing here yet",
    "emptyTitle": "Nothing here yet",
    "show": "View",
    "dismiss": "Dismiss",
    "close": "Close",
    "saved": "Saved"
  },
  "error": {
    "banner": "Something went wrong, please retry",
    "network": "Network error. Check your connection and retry",
    "timeout": "Request timed out. Long AI jobs can take a while — please retry",
    "unknown": "Unknown error",
    "TIMEOUT": "Request timed out. Long AI jobs can take a while — please retry",
    "NETWORK": "Network error. Check your connection and retry",
    "NO_SESSION": "No session found, cannot continue",
    "FILE_TOO_LARGE": "File exceeds 25MB, please compress it and retry",
    "UNSUPPORTED_TYPE": "Unsupported file type. Upload PDF / DOC / DOCX / TXT / MD",
    "EMPTY_TEXT": "No text extracted — the file may be a scan. Try a copyable document",
    "EXTRACT_UNSUPPORTED": ".doc is a legacy format — please save as .docx and upload again",
    "VALIDATION": "Incomplete request, please check and retry",
    "BUSY": "Another operation is still running, please wait",
    "NOT_FOUND": "Session data not found — finish the earlier steps first",
    "LLM_UNAVAILABLE": "No model is available. Pick one in settings",
    "panelCrashed": "This panel could not be displayed. Everything else is still available.",
    "SPEECH_UNAVAILABLE": "No speech model detected. Please type your answer",
    "stepTitle": "This step did not finish",
    "stepHint": "The host returned an error. Retry right away, or close this dialog and try later.",
    "codeLabel": "Error code",
    "retryStep": "Retry this step"
  },
  "skeleton": {
    "loading": "Loading…",
    "thinking": "AI is thinking…"
  },
  "rail": {
    "statusDone": "Done",
    "statusActive": "In progress",
    "statusTodo": "To do"
  },
  "resume": {
    "title": "Import resume",
    "caption": "PDF / DOCX / TXT / MD, up to 25MB",
    "drop": "Drop your resume here, or click to choose a file",
    "dropActive": "Release to import",
    "accept": "Supports .pdf .doc .docx .txt .md",
    "parsing": "Parsing your resume…",
    "parsingHint": "Long documents can take a while — keep the room open",
    "imported": "Resume imported",
    "name": "File name",
    "size": "Size",
    "chars": "Characters",
    "path": "Stored at",
    "preview": "Text preview",
    "expand": "Show all",
    "collapse": "Collapse",
    "replace": "Replace",
    "reupload": "Upload again",
    "charsValue": "{count} chars",
    "missing": "No resume yet",
    "missingHint": "Import a resume first so the AI can ask about your experience",
    "reading": "Reading file…",
    "uploadFail": "Resume upload failed",
    "dragHint": "You can also drag a file straight into this room",
    "uploading": "Uploading resume"
  },
  "job": {
    "title": "Job link",
    "caption": "Paste a job link or the JD text; the AI extracts the role profile and focus areas",
    "platformLabel": "Choose a recruiting site to sign in to (optional)",
    "platformNone": "No sign-in / paste the JD",
    "platformBoss": "BOSS Zhipin",
    "platformLiepin": "Liepin",
    "openLogin": "Open official platform site",
    "loginInfo": "Sign in to the platform on its official site. Open one job detail page, then click “Read current job page” in the extension. It reads only the visible description/requirements after your click—not passwords or cookies. Review the preview and confirm before sending the JD to this interview session; manual paste remains available if extraction fails.",
    "bridgeTitle": "Chrome / Edge companion extension",
    "bridgePlatform": "Current platform: {platform}. The same extension supports both BOSS and Liepin; regenerate pairing info after switching platforms.",
    "bridgeInfo": "Install the companion extension described in the README, generate one-time pairing info, and paste it into the extension. Pairing is bound to this interview session and platform, allows one JD, and expires after 30 minutes. Platform sign-in state is never stored.",
    "bridgePair": "Generate one-time pairing info",
    "bridgeWorking": "Working…",
    "bridgeDisconnect": "Disconnect extension",
    "bridgePairData": "Pairing info to paste into the extension",
    "bridgeCopy": "Copy pairing info",
    "bridgeCopied": "Copied",
    "bridgeCopyManual": "Could not copy automatically. Select and copy the text above.",
    "bridgeWaiting": "Waiting for the extension to connect. The pairing code expires in 5 minutes; click the extension on one job detail page of the selected platform to read it.",
    "bridgeConnected": "The extension is connected to this interview session. Authorization ends after one JD is read and sent.",
    "bridgeCapturing": "JD received; analyzing and updating the interview session…",
    "bridgeImported": "The extension-read JD was analyzed and added to this interview session.",
    "bridgeFailed": "JD capture or analysis failed; the previous job progress is preserved. Pair again or paste the JD manually.",
    "bridgePairFail": "Could not create pairing info. Please retry.",
    "bridgeDisconnected": "The extension pairing for this interview session was disconnected.",
    "bridgeExpired": "Pairing expired or was disconnected. Generate new pairing info to continue.",
    "bridgeRevokeFail": "Could not disconnect the extension. Please retry.",
    "urlLabel": "Job link",
    "urlPlaceholder": "https://www.example.com/jobs/123",
    "textLabel": "Job description (JD)",
    "textPlaceholder": "Paste the full JD here — more detail gives a better profile…",
    "analyze": "Analyze job",
    "reanalyze": "Re-analyze",
    "analyzing": "Analyzing the role…",
    "analyzingHint": "Will weigh your resume against the role and its focus areas",
    "needInput": "Provide a job link or JD text",
    "result": "Role profile",
    "company": "Company",
    "role": "Role",
    "seniority": "Seniority",
    "domain": "Domain",
    "keywords": "Keywords",
    "must": "Must have",
    "nice": "Nice to have",
    "roundFocus": "Focus by round",
    "roundN": "Round {n}",
    "missing": "No job analyzed yet",
    "missingHint": "Fill in the link or JD, then hit “Analyze job”",
    "analyzeFail": "Job analysis failed",
    "fallbackTitle": "Could not fetch the job post",
    "fallbackHint": "Many job sites block scrapers. Paste the full JD below - the analysis is just as good.",
    "pasteLabel": "Paste the full JD",
    "pastePlaceholder": "Paste the job description (responsibilities, requirements, nice-to-haves) here…",
    "pasteSubmit": "Analyze this JD",
    "pasteEmpty": "Paste some JD text before analyzing.",
    "retryFetch": "Retry the link",
    "manualTitle": "No JD content yet",
    "manualHint": "The link may need login or be blocked. You can also paste the JD text directly.",
    "manualAction": "Paste JD"
  },
  "rounds": {
    "title": "Interview rounds",
    "caption": "Pick the rounds to simulate; question counts adapt to the role and round",
    "r1Name": "Round 1 · Fundamentals",
    "r1Desc": "Background and basics — verifies the resume and role fit",
    "r2Name": "Round 2 · Deep dive",
    "r2Desc": "Project depth and technical trade-offs, quantified outcomes",
    "r3Name": "Round 3 · Final / HR",
    "r3Desc": "Motivation, collaboration, stability and salary expectations",
    "focus": "Focus",
    "defaultFocus1": "Self-intro, career narrative, role fit",
    "defaultFocus2": "Project deep dive, design choices, troubleshooting",
    "defaultFocus3": "Motivation, teamwork, stability",
    "selected": "{count} rounds selected",
    "generate": "Generate questions",
    "regenerate": "Regenerate questions",
    "generating": "Generating questions…",
    "generatingHint": "Designing questions from the role and your resume — about 20–60s",
    "needOne": "Select at least one round",
    "planTitle": "Question list",
    "planModel": "Question model: {model}",
    "planTotal": "{count} questions",
    "planHint": "Sorted by relevance to the role, highest first",
    "planPartial": "{rounds} could not be generated (model timeout or bad response). The other questions were saved — generate again to fill in the missing round.",
    "modeAll": "Answer all",
    "modeTop": "Top N",
    "planCountLabel": "Question count",
    "planCountAll": "All",
    "planCountTop": "Custom",
    "planCountHint": "1-{max} questions, spread evenly across rounds",
    "planCountTooSmall": "You picked {rounds} rounds — the count cannot be fewer than the rounds, or a round will be missing",
    "stopAndStart": "Stop generating and start",
    "stopHint": "Generated questions are kept; the rest are discarded",
    "settingsTitle": "Plugin settings",
    "settingsShow": "Show",
    "settingsHide": "Hide",
    "settingsReference": "Max reference answer (characters)",
    "settingsReferenceHint": "200–2000. Too short drops scoring points; too long slows generation and scoring",
    "settingsProfile": "Candidate profile target length",
    "settingsProfileHint": "600–4000. A richer profile fits the resume better but the first round is slower",
    "settingsSave": "Save settings",
    "settingsSaving": "Saving…",
    "settingsSaved": "Saved — the plugin restarts in a few seconds",
    "settingsSaveFail": "Settings were not saved",
    "settingsReadonly": "This DSH environment cannot save config from the UI; edit interview-room in cordis.patch.yml",
    "settingsRestartHint": "Saving restarts the plugin automatically; no manual refresh needed",
    "topN": "Answer the top {n}",
    "start": "Start interview",
    "starting": "Entering the interview…",
    "relevance": "Relevance",
    "points": "Key points",
    "missing": "No questions yet",
    "missingHint": "Pick rounds, then hit “Generate questions”",
    "questionNo": "Q{n}",
    "profileTitle": "Resume profile · ~{chars} chars",
    "profileHint": "The full resume was read into a profile before planning; questions and scoring use this profile",
    "profileFallback": "Profile generation failed, so planning used the resume excerpt (regenerate to retry)",
    "changeRounds": "Change rounds",
    "expand": "Show key points",
    "collapse": "Hide key points"
  },
  "interview": {
    "title": "Mock interview",
    "caption": "Answer carefully — the AI scores each answer and explains how to improve",
    "questionN": "Question {n} of {total}",
    "roundBadge": "Round {n}",
    "timer": "Time left",
    "timeUp": "Time is up — keep answering or submit now",
    "answerLabel": "Your answer",
    "answerPlaceholder": "Use STAR: situation, task, action, result…",
    "submit": "Submit & score",
    "submitting": "Scoring…",
    "submitAll": "Submit all answers",
    "submitAllHint": "Score every answer you have written in this interview at once, so none is left unscored",
    "skip": "Skip",
    "next": "Next question",
    "prev": "Previous",
    "finish": "Finish & build report",
    "generateReport": "Build score report",
    "reporting": "Building the report…",
    "feedback": "Feedback",
    "score": "Score",
    "dimensions": "Dimensions",
    "hits": "Points hit",
    "misses": "Points missed",
    "strengths": "Strengths",
    "gaps": "Gaps",
    "reference": "Reference answer",
    "advice": "Advice",
    "notAnswered": "Not answered",
    "answered": "Done",
    "noActive": "The interview has not started",
    "startHint": "Generate questions in “Rounds”, then start the interview",
    "goRounds": "Pick rounds",
    "voice": "Hold to talk",
    "voiceHold": "Hold to talk, release to transcribe",
    "voiceRecording": "Recording… release to stop",
    "voiceTranscribing": "Transcribing…",
    "voiceUnavailable": "No speech model detected — please type your answer",
    "voiceDenied": "Microphone permission denied. Allow it in the browser and retry",
    "voiceFail": "Transcription failed — please type your answer",
    "voiceEmpty": "No speech detected, please try again",
    "voicePreparing": "Preparing microphone…",
    "voiceUpload": "Upload audio",
    "voiceUploadHint": "No microphone? Upload a recording (mp3 / m4a / wav / webm, up to 8 MB) and it will be transcribed",
    "audioUploading": "Transcribing audio file…",
    "audioEmpty": "No speech detected in that file — try another file or type your answer",
    "audioTooLarge": "Audio file is over 8 MB; compress or trim it and retry",
    "audioTypeError": "Unsupported audio format; use mp3 / m4a / wav / webm and similar recordings",
    "emptyAnswer": "Type or dictate your answer first",
    "progress": "Progress",
    "answeredCount": "{done} of {total} answered",
    "revisit": "Revisit",
    "jumpHint": "Click a dot to jump",
    "scoredAt": "Scored at {time}",
    "answerCharCount": "{count} chars",
    "reportReady": "Report ready",
    "viewReport": "View score report"
  },
  "report": {
    "title": "Score report",
    "caption": "Overall performance, per-question review and next steps",
    "generate": "Build score report",
    "regenerate": "Rebuild report",
    "regenerating": "Rebuilding the report…",
    "generating": "Compiling the report…",
    "generatingHint": "Aggregates every score and key point — about 20–60s",
    "overall": "Overall score",
    "match": "Role match",
    "roundScores": "Score by round",
    "summary": "Summary",
    "strengths": "Strengths",
    "risks": "Risks",
    "suggestions": "Suggestions",
    "learning": "Learning plan",
    "detail": "Per-question review",
    "export": "Export report",
    "exportMd": "Markdown",
    "exportHtml": "HTML",
    "exportPdf": "PDF",
    "exportFail": "Export failed, please retry",
    "noReport": "No report yet",
    "noReportHint": "Answer at least one question, then hit “Build score report”",
    "needAnswers": "Answer at least one question first",
    "priorityHigh": "High",
    "priorityMedium": "Medium",
    "priorityLow": "Low",
    "myAnswer": "My answer",
    "reference": "Reference answer",
    "score": "Score",
    "hitPoints": "Points hit",
    "missPoints": "Points missed",
    "advice": "Advice",
    "question": "Question",
    "answeredN": "{n} answered",
    "roundN": "Round {n}",
    "noAnswerText": "(no answer)",
    "expandAll": "Expand all",
    "collapseAll": "Collapse all",
    "dimension": "Dimension",
    "generatedAt": "Generated {time}"
  },
  "optimize": {
    "title": "Optimize resume",
    "caption": "Rewrite the resume for this role, with a per-change explanation",
    "generate": "Generate optimized resume",
    "regenerate": "Re-optimize",
    "regenerating": "Re-optimizing…",
    "generating": "Optimizing the resume…",
    "generatingHint": "Rewrites wording and project bullets against the role — about 30–90s",
    "done": "Optimization complete",
    "format": "Output format",
    "download": "Download optimized resume",
    "compare": "Download diff report",
    "changes": "Changes",
    "before": "Before",
    "after": "Suggested",
    "reason": "Reason",
    "section": "Section",
    "summary": "Summary",
    "missing": "No optimization yet",
    "missingHint": "Build the score report first so the rewrite reflects your interview",
    "needReport": "Tip: build the score report first",
    "noFile": "File is not generated yet, please retry",
    "scanHint": "The optimized file is stored in this session's working folder",
    "downloadHint": "Download it, or find it under .interview-room",
    "compareMd": "Markdown",
    "compareHtml": "HTML",
    "comparePdf": "PDF",
    "changeCount": "{count} changes",
    "fileFormat": "Format: {format}",
    "slowHint": "Waiting {seconds}s and the model is still generating; keep waiting or retry.",
    "keepWaiting": "Keep waiting",
    "retry": "Retry"
  },
  "task": {
    "working": "Working…",
    "preparing": "Getting ready…",
    "progress": "{done}/{total} done"
  },
  "speech": {
    "title": "Voice settings",
    "caption": "Speech-to-text is configured by you and off by default. Enable it to answer by voice.",
    "enable": "Enable voice input",
    "baseUrl": "Service URL",
    "baseUrlPlaceholder": "https://your-host/v1",
    "apiKey": "API key",
    "apiKeyPlaceholder": "Enter an API key - leave blank to keep the saved one",
    "model": "Model",
    "modelPlaceholder": "Qwen/Qwen3-ASR-1.7B",
    "test": "Test connection",
    "testing": "Testing…",
    "testOk": "Connection OK",
    "testFail": "Connection failed",
    "testEmpty": "Fill in the service URL and model first",
    "save": "Save",
    "saving": "Saving…",
    "saved": "Voice settings saved",
    "saveFail": "Save failed - check the settings and retry",
    "disabledHint": "Voice input is off. Open Voice settings to enable it",
    "keySaved": "Saved key {hint}"
  },
  "context": {
    "job": "Role brief",
    "resume": "Resume brief",
    "progress": "Progress",
    "elapsed": "Elapsed",
    "voice": "Voice input",
    "voiceOn": "Available",
    "voiceOff": "Unavailable",
    "voiceProbing": "Checking",
    "noJob": "No job yet",
    "noResume": "No resume yet",
    "progressOf": "{done} / {total}",
    "elapsedHint": "Counted from the interview start",
    "answered": "Answered",
    "remaining": "Left",
    "current": "Current",
    "score": "Avg",
    "noScore": "No score yet",
    "modeAll": "All questions",
    "modeTop": "Top {n}",
    "speechHint": "Type instead when voice is unavailable"
  },
  "extension": {
    "title": "Browser extension",
    "show": "Show",
    "hide": "Hide",
    "hint": "The Interview Fast-Track Room ships a small browser extension that reads the job detail page you open on BOSS or Liepin. Click \"Download zip\", unzip it, then open the extensions page in Chrome or Edge, turn on Developer mode and choose \"Load unpacked\" for the unzipped folder. When the plugin is installed from npm the extension files hide deep inside the dependency folder, so this card hands them to you directly.",
    "download": "Download zip",
    "export": "Copy to session folder",
    "working": "Working…",
    "pathLabel": "Copied to",
    "copy": "Copy path",
    "copied": "Copied",
    "loadHint": "Pick this folder in the browser dialog to load it"
  }
};

    fallbackT = function (key) {
      const value = lookup(zh, key);
      return typeof value === 'string' ? value : key;
    };
/* ---- 20-css.js ---- */
    /* ========================================================================
     * 样式
     * ------------------------------------------------------------------------
     * 两段：SHELL_CSS 用于宿主主题内的胶囊按钮与输入区工具条；ROOM_CSS 只作用
     * 于全屏房间自己的深色表面，因此与宿主明/暗主题无关。
     * 所有类名与关键帧都以 ir- 为前缀，避免与宿主或其他插件冲突。
     * ====================================================================== */
    const SHELL_CSS = [
      '.ir-pill{position:relative;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px 0 8px;margin:0;border:1px solid rgba(201,154,73,.42);border-radius:999px;background:linear-gradient(180deg,rgba(217,178,106,.18),rgba(217,178,106,.07));color:var(--dsw-alias-label-primary,#e6dfd2);font:inherit;font-size:12px;font-weight:600;line-height:1;letter-spacing:.04em;cursor:pointer;white-space:nowrap;-webkit-appearance:none;appearance:none;transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .18s ease}',
      '.ir-pill:hover{background:linear-gradient(180deg,rgba(217,178,106,.3),rgba(217,178,106,.14));border-color:rgba(217,178,106,.72);box-shadow:0 2px 14px rgba(180,140,60,.24)}',
      '.ir-pill:active{transform:translateY(1px)}',
      '.ir-pill:focus-visible{outline:2px solid rgba(217,178,106,.75);outline-offset:2px}',
      '.ir-pill[data-live="1"]{border-color:rgba(217,178,106,.85);box-shadow:0 0 0 1px rgba(217,178,106,.14),0 0 16px rgba(217,178,106,.22)}',
      '.ir-pillGlyph{display:block;width:13px;height:13px;flex:none;opacity:.92}',
      '.ir-pillLabel{display:block;font-size:12px;font-weight:600;letter-spacing:.05em;line-height:1;color:inherit}',
      '.ir-pillDot{width:6px;height:6px;flex:none;border-radius:999px;background:#d9b26a;box-shadow:0 0 0 3px rgba(217,178,106,.16);animation:ir-pulse 2.2s ease-in-out infinite}',
      '.ir-pillDot[data-live="0"]{background:rgba(150,150,150,.6);box-shadow:none;animation:none}',
  '.ir-heroEntry{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px 0 9px;margin:0;border:1px solid rgba(201,154,73,.42);border-radius:999px;background:linear-gradient(180deg,rgba(217,178,106,.16),rgba(217,178,106,.05));color:var(--dsw-alias-label-primary,#e6dfd2);font:inherit;font-size:12px;font-weight:600;line-height:1;letter-spacing:.04em;cursor:pointer;white-space:nowrap;-webkit-appearance:none;appearance:none;transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .18s ease}',
  '.ir-heroEntry:hover{background:linear-gradient(180deg,rgba(217,178,106,.28),rgba(217,178,106,.12));border-color:rgba(217,178,106,.7);box-shadow:0 2px 14px rgba(180,140,60,.2)}',
  '.ir-heroEntry:active{transform:translateY(1px)}',
  '.ir-heroEntry:focus-visible{outline:2px solid rgba(217,178,106,.75);outline-offset:2px}',
  /* 常驻悬浮入口：低调金环，避免打扰正式会话阅读 */
  '.ir-fab{position:fixed;right:22px;bottom:22px;z-index:60;display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 15px 0 12px;border:1px solid rgba(201,154,73,.55);border-radius:999px;background:linear-gradient(180deg,rgba(32,29,24,.92),rgba(20,18,15,.94));color:#e9dcc0;font:inherit;font-size:12.5px;font-weight:600;letter-spacing:.05em;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.28),inset 0 1px 0 rgba(217,178,106,.18);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:transform .16s ease,box-shadow .18s ease,border-color .18s ease;-webkit-appearance:none;appearance:none}',
  '.ir-fab:hover{transform:translateY(-1px);border-color:rgba(217,178,106,.85);box-shadow:0 8px 28px rgba(0,0,0,.34),0 0 0 1px rgba(217,178,106,.18)}',
  '.ir-fab:active{transform:translateY(0)}',
  '.ir-fab:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:3px}',
  '.ir-fabLabel{white-space:nowrap}',
  '.ir-fab[data-busy="1"]{opacity:.72;cursor:progress}',
      '@keyframes ir-pulse{0%,100%{opacity:.45;transform:scale(.82)}50%{opacity:1;transform:scale(1.12)}}',
      '.ir-bar{display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:5px 8px;margin:6px 2px 2px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.16));border-radius:12px;background:linear-gradient(180deg,var(--dsw-alias-bg-layer-1,rgba(255,255,255,.55)),var(--dsw-alias-bg-layer-1,rgba(255,255,255,.35)));backdrop-filter:blur(10px) saturate(1.08);-webkit-backdrop-filter:blur(10px) saturate(1.08)}',
      '.ir-barLabel{display:inline-flex;align-items:center;gap:5px;padding:0 2px;font-size:11px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#5b5b5b);white-space:nowrap}',
      '.ir-barGlyph{display:block;width:12px;height:12px;flex:none;color:#b8902f}',
      '.ir-chip{display:inline-flex;align-items:center;gap:5px;height:23px;padding:0 9px;border:1px solid transparent;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#5b5b5b);font:inherit;font-size:11.5px;line-height:1;cursor:pointer;white-space:nowrap;transition:background .16s ease,border-color .16s ease,color .16s ease}',
      '.ir-chip:hover{background:rgba(217,178,106,.15);border-color:rgba(217,178,106,.42);color:var(--dsw-alias-label-primary,#1c1c1e)}',
      '.ir-chip[data-active="1"]{background:rgba(217,178,106,.22);border-color:rgba(217,178,106,.58);color:var(--dsw-alias-label-primary,#1c1c1e)}',
      '.ir-chip:focus-visible{outline:2px solid rgba(217,178,106,.7);outline-offset:1px}',
      '.ir-chipDot{width:5px;height:5px;flex:none;border-radius:999px;background:rgba(150,150,150,.55)}',
      '.ir-chipDot[data-on="1"]{background:#c79a3a}',
      '.ir-railMini{display:flex;align-items:center;gap:1px;margin-left:auto;overflow:hidden;padding-left:4px}',
      '.ir-railMiniStep{padding:0 4px;font-size:10.5px;line-height:1.7;color:var(--dsw-alias-label-tertiary,#8a8a8a);white-space:nowrap}',
      '.ir-railMiniStep[data-state="done"]{color:#b8902f}',
      '.ir-railMiniStep[data-state="current"]{color:var(--dsw-alias-label-primary,#1c1c1e);font-weight:600}',
      '.ir-railMiniStep+.ir-railMiniStep:before{content:"\\203A";margin-right:4px;opacity:.5}',
      '@media (max-width:760px){.ir-railMini{display:none}}',
      '.ir-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
      '@media (prefers-reduced-motion:reduce){.ir-pill,.ir-pillDot,.ir-chip{animation:none!important;transition:none!important}}',
    ].join('\n');

    const ROOM_CSS = [
      '.ir-room{position:fixed;inset:0;z-index:2400;display:flex;flex-direction:column;overflow:hidden;',
      '--ir-ink:#f5efe2;--ir-ink-dim:#b3ac9c;--ir-ink-mute:#8b8779;',
      '--ir-gold:#d9b26a;--ir-gold-hi:#f4ddaa;--ir-gold-deep:#a8792f;',
      '--ir-line:rgba(235,214,176,.14);--ir-line-soft:rgba(235,214,176,.08);',
      '--ir-glass:linear-gradient(180deg,rgba(25,32,49,.74),rgba(13,18,30,.82));',
      '--ir-glass-flat:rgba(16,22,36,.72);--ir-rose:#c98a86;--ir-green:#9ec9a2;',
      'color:var(--ir-ink);',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;',
      'background:radial-gradient(1150px 520px at 50% -12%,rgba(217,178,106,.20),rgba(217,178,106,0) 62%),radial-gradient(900px 640px at 88% 4%,rgba(58,96,160,.20),rgba(58,96,160,0) 70%),radial-gradient(760px 560px at 4% 96%,rgba(122,74,58,.16),rgba(122,74,58,0) 70%),linear-gradient(176deg,#0b101d 0%,#0c1220 44%,#070a12 100%)}',
      '.ir-room *{box-sizing:border-box}',
      '.ir-room:before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.5;mix-blend-mode:overlay;background-image:url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'180\' height=\'180\'><filter id=\'n\'><feTurbulence type=\'fractalNoise\' baseFrequency=\'0.85\' numOctaves=\'3\' stitchTiles=\'stitch\'/></filter><rect width=\'180\' height=\'180\' filter=\'url(%23n)\' opacity=\'0.32\'/></svg>")}',
      '.ir-room:after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 220px 70px rgba(0,0,0,.72),inset 0 1px 0 rgba(255,255,255,.04)}',
      '.ir-spot{position:absolute;left:50%;top:-200px;width:900px;height:620px;margin-left:-450px;border-radius:50%;pointer-events:none;background:radial-gradient(closest-side,rgba(244,221,170,.20),rgba(217,178,106,.08) 55%,rgba(217,178,106,0) 78%);filter:blur(2px);animation:ir-breathe 9s ease-in-out infinite}',
      '@keyframes ir-breathe{0%,100%{opacity:.65;transform:scale(.97)}50%{opacity:1;transform:scale(1.03)}}',
      '.ir-top{position:relative;z-index:30;display:flex;align-items:flex-start;gap:18px;padding:18px 26px 14px;border-bottom:1px solid var(--ir-line-soft)}',
      '.ir-brand{display:flex;flex-direction:column;gap:5px;min-width:0}',
      '.ir-eyebrow{display:flex;align-items:center;gap:8px;font-size:10.5px;letter-spacing:.34em;text-transform:uppercase;color:rgba(217,178,106,.82)}',
      '.ir-title{margin:0;font-family:"Songti SC","Noto Serif SC","Source Han Serif SC",Georgia,"Times New Roman",serif;font-size:29px;line-height:1.16;font-weight:600;letter-spacing:.18em;color:#f7f0df;text-shadow:0 1px 0 rgba(0,0,0,.4),0 0 34px rgba(244,221,170,.22)}',
      '.ir-subtitle{margin:0;font-size:12px;line-height:1.6;color:var(--ir-ink-dim);letter-spacing:.02em;max-width:56ch}',
      '.ir-topMid{display:flex;align-items:center;gap:10px;margin-left:auto;padding-top:4px}',
      '.ir-clockBox{display:flex;flex-direction:column;align-items:flex-end;gap:2px;padding:0 4px}',
      '.ir-clock{font-size:15px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.08em;color:#efe6d2}',
      '.ir-clockCap{font-size:9.5px;letter-spacing:.22em;text-transform:uppercase;color:var(--ir-ink-mute)}',
      '.ir-live{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;border:1px solid rgba(217,178,106,.42);background:rgba(217,178,106,.12);font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--ir-gold-hi)}',
      '.ir-live[data-live="0"]{border-color:var(--ir-line);background:rgba(255,255,255,.04);color:var(--ir-ink-mute)}',
      '.ir-liveDot{width:6px;height:6px;border-radius:999px;background:var(--ir-gold-hi);box-shadow:0 0 10px rgba(244,221,170,.8);animation:ir-pulse 2s ease-in-out infinite}',
      '.ir-live[data-live="0"] .ir-liveDot{background:var(--ir-ink-mute);box-shadow:none;animation:none}',
      '.ir-stale{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;border:1px solid rgba(230,160,60,.6);background:rgba(230,160,60,.16);color:#f0b95f;font-size:11px;letter-spacing:.02em;white-space:nowrap}',
      '.ir-ver{font-size:10.5px;letter-spacing:.06em;color:var(--ir-ink-mute);opacity:.75}',
      '.ir-iconBtn{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:1px solid var(--ir-line);border-radius:10px;background:rgba(255,255,255,.03);color:var(--ir-ink-dim);font:inherit;cursor:pointer;transition:background .16s ease,color .16s ease,border-color .16s ease}',
      '.ir-iconBtn:hover{background:rgba(244,221,170,.12);border-color:rgba(217,178,106,.5);color:var(--ir-gold-hi)}',
      '.ir-iconBtn:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:2px}',
      '.ir-iconBtn:disabled{opacity:.4;cursor:not-allowed}',
      '.ir-topBar{position:relative;z-index:2;height:2px;background:var(--ir-line-soft)}',
      '.ir-topBarFill{height:100%;background:linear-gradient(90deg,rgba(217,178,106,0),var(--ir-gold),var(--ir-gold-hi));box-shadow:0 0 12px rgba(217,178,106,.55);transition:width .6s cubic-bezier(.22,.61,.36,1)}',
      '.ir-body{position:relative;z-index:2;flex:1;display:grid;grid-template-columns:238px minmax(0,1fr) 296px;gap:18px;padding:18px 26px 22px;min-height:0}',
      '.ir-side{display:flex;flex-direction:column;gap:12px;min-height:0;overflow-y:auto;padding-right:2px}',
      '.ir-rail{display:flex;flex-direction:column;gap:2px;padding:4px 0}',
      '.ir-railTitle{margin:2px 4px 8px;font-size:10px;font-weight:600;line-height:1.4;letter-spacing:.18em;text-transform:uppercase;color:rgba(217,178,106,.6)}',
      '.ir-railCard{display:flex;flex-direction:column;gap:8px;margin-top:14px;padding:11px 12px;border:1px solid var(--ir-line-soft);border-radius:13px;background:rgba(255,255,255,.022)}',
      '.ir-brandGlyph{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;flex:none;border-radius:10px;border:1px solid rgba(217,178,106,.42);background:radial-gradient(circle at 32% 22%,rgba(244,221,170,.24),rgba(217,178,106,.06));color:var(--ir-gold-hi);box-shadow:inset 0 0 12px rgba(217,178,106,.12)}',
      '.ir-step{position:relative;display:flex;align-items:flex-start;gap:11px;width:100%;padding:9px 8px 9px 6px;border:1px solid transparent;border-radius:12px;background:transparent;color:var(--ir-ink-dim);font:inherit;text-align:left;cursor:pointer;transition:background .18s ease,border-color .18s ease,color .18s ease}',
      '.ir-step:hover{background:rgba(244,221,170,.06)}',
      '.ir-step[data-current="1"]{background:linear-gradient(90deg,rgba(217,178,106,.16),rgba(217,178,106,.04));border-color:rgba(217,178,106,.3);color:var(--ir-ink)}',
      '.ir-step:focus-visible{outline:2px solid rgba(217,178,106,.75);outline-offset:1px}',
      '.ir-stepNum{position:relative;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;flex:none;border-radius:999px;border:1px solid var(--ir-line);background:rgba(255,255,255,.03);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--ir-ink-dim);transition:all .2s ease}',
      '.ir-step[data-done="1"] .ir-stepNum{border-color:rgba(217,178,106,.6);background:rgba(217,178,106,.18);color:var(--ir-gold-hi)}',
      '.ir-step[data-current="1"] .ir-stepNum{border-color:rgba(244,221,170,.85);background:rgba(244,221,170,.22);color:#fff8e8;box-shadow:0 0 0 4px rgba(217,178,106,.1)}',
      '.ir-stepBody{display:flex;flex-direction:column;gap:2px;min-width:0;padding-top:2px}',
      '.ir-stepName{font-size:13px;line-height:1.35;font-weight:600;color:inherit;letter-spacing:.03em}',
      '.ir-stepState{font-size:10.5px;line-height:1.4;color:var(--ir-ink-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px}',
      '.ir-step[data-current="1"] .ir-stepState{color:rgba(244,221,170,.85)}',
      '.ir-step[data-done="1"] .ir-stepState{color:rgba(158,201,162,.75)}',
      '.ir-stage{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;border:1px solid var(--ir-line);border-radius:18px;background:var(--ir-glass);box-shadow:0 26px 70px -32px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.05);overflow:hidden}',
      '.ir-stage:before{content:"";position:absolute;top:0;right:0;left:0;height:1px;background:linear-gradient(90deg,transparent,rgba(244,221,170,.5),transparent);opacity:.7;pointer-events:none}',
      '.ir-stageHead{display:flex;align-items:flex-end;gap:14px;padding:17px 22px 13px;border-bottom:1px solid var(--ir-line-soft);flex:none}',
      '.ir-stageTitles{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.ir-stageTitle{margin:0;font-family:"Songti SC","Noto Serif SC",Georgia,serif;font-size:19px;line-height:1.25;font-weight:600;letter-spacing:.1em;color:#f3ecd9}',
      '.ir-stageCaption{margin:0;font-size:11.5px;line-height:1.55;color:var(--ir-ink-mute)}',
      '.ir-stageTools{display:flex;align-items:center;gap:8px;margin-left:auto;flex:none}',
      '.ir-stageBody{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:20px 22px 26px;scrollbar-width:thin;scrollbar-color:rgba(217,178,106,.4) transparent}',
      '.ir-stageBody::-webkit-scrollbar{width:9px}',
      '.ir-stageBody::-webkit-scrollbar-thumb{background:rgba(217,178,106,.28);border-radius:99px;border:2px solid transparent;background-clip:content-box}',
      '.ir-stageBody::-webkit-scrollbar-thumb:hover{background:rgba(217,178,106,.45);background-clip:content-box}',
      '.ir-side::-webkit-scrollbar{width:8px}',
      '.ir-side::-webkit-scrollbar-thumb{background:rgba(235,214,176,.16);border-radius:99px}',
      '.ir-card{border:1px solid var(--ir-line-soft);border-radius:14px;background:rgba(255,255,255,.026);padding:12px 13px}',
      '.ir-cardTitle{margin:0 0 9px;display:flex;align-items:center;gap:6px;font-size:10px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:rgba(217,178,106,.85)}',
      '.ir-kv{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:3px 0;font-size:12px;line-height:1.5;min-width:0}',
      '.ir-kv+.ir-kv{border-top:1px dashed var(--ir-line-soft)}',
      '.ir-kvLabel{flex:none;color:var(--ir-ink-mute);font-size:11px}',
      '.ir-kvValue{min-width:0;text-align:right;color:var(--ir-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ir-kvValue[data-empty="1"]{color:var(--ir-ink-mute)}',
      '.ir-miniBar{height:4px;border-radius:99px;background:rgba(235,214,176,.12);overflow:hidden;margin-top:7px}',
      '.ir-miniFill{height:100%;border-radius:99px;background:linear-gradient(90deg,var(--ir-gold-deep),var(--ir-gold-hi));transition:width .5s ease}',
      '.ir-strip{display:none}',
      /* 房间内复用 .ir-chip 时改用暗色主题，避免宿主浅色变量导致文字不可读 */
      '.ir-room .ir-chip{height:26px;padding:0 10px;border-color:var(--ir-line);background:rgba(255,255,255,.03);color:var(--ir-ink-mute);font-size:11px}',
      '.ir-room .ir-chip:hover{background:rgba(244,221,170,.1);border-color:rgba(217,178,106,.45);color:var(--ir-ink)}',
      '.ir-room .ir-chip[data-active="1"]{background:rgba(217,178,106,.2);border-color:rgba(217,178,106,.6);color:#f6efdf}',
      '.ir-room .ir-chip[data-done="1"]{color:var(--ir-gold-hi)}',
      '.ir-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;padding:0 15px;border:1px solid var(--ir-line);border-radius:10px;background:rgba(255,255,255,.04);color:var(--ir-ink);font:inherit;font-size:12.5px;font-weight:600;letter-spacing:.02em;cursor:pointer;white-space:nowrap;transition:background .16s ease,border-color .16s ease,color .16s ease,transform .12s ease;text-decoration:none}',
      '.ir-btn:hover:not(:disabled){background:rgba(244,221,170,.12);border-color:rgba(217,178,106,.5);color:#fff6e4}',
      '.ir-btn:active:not(:disabled){transform:translateY(1px)}',
      '.ir-btn:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:2px}',
      '.ir-btn:disabled{opacity:.42;cursor:not-allowed}',
      '.ir-btn--gold{border-color:rgba(244,221,170,.55);background:linear-gradient(180deg,#f0d49a,#cf9f4e);color:#2a1d08;text-shadow:0 1px 0 rgba(255,255,255,.28);box-shadow:0 6px 20px -8px rgba(217,178,106,.7)}',
      '.ir-btn--gold:hover:not(:disabled){background:linear-gradient(180deg,#f8e2b4,#d9ab5c);border-color:rgba(255,240,205,.85);color:#241804}',
      '.ir-btn--ghost{border-color:transparent;background:transparent;color:var(--ir-ink-dim)}',
      '.ir-btn--danger{border-color:rgba(214,96,84,.55);background:rgba(214,96,84,.14);color:#ffb3a8}',
      '.ir-btn--danger:hover:not(:disabled){border-color:rgba(232,116,104,.85);background:rgba(214,96,84,.24);color:#ffd2cb}',
      '.ir-btn--ghost:hover:not(:disabled){background:rgba(244,221,170,.09);color:var(--ir-ink)}',
      '.ir-btn--sm{height:28px;padding:0 11px;font-size:11.5px;border-radius:8px}',
      '.ir-btnRow{display:flex;align-items:center;gap:9px;flex-wrap:wrap}',
      '.ir-spacer{flex:1}',
      '.ir-h3{margin:22px 0 10px;display:flex;align-items:center;gap:8px;font-size:11px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:rgba(217,178,106,.9)}',
      '.ir-h3:first-child{margin-top:0}',
      '.ir-h3:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,var(--ir-line),transparent)}',
      '.ir-p{margin:0;font-size:13px;line-height:1.85;color:#d8d2c4}',
      '.ir-note{margin:0;font-size:11.5px;line-height:1.7;color:var(--ir-ink-mute)}',
      '.ir-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;min-height:184px;padding:24px;border:1.5px dashed rgba(217,178,106,.34);border-radius:16px;background:radial-gradient(120% 100% at 50% 0%,rgba(217,178,106,.1),rgba(217,178,106,0) 70%),rgba(255,255,255,.02);color:var(--ir-ink-dim);cursor:pointer;text-align:center;transition:border-color .18s ease,background .18s ease,transform .18s ease}',
      '.ir-drop:hover{border-color:rgba(217,178,106,.6);background:radial-gradient(120% 100% at 50% 0%,rgba(217,178,106,.16),rgba(217,178,106,0) 72%),rgba(255,255,255,.03)}',
      '.ir-drop[data-over="1"]{border-color:var(--ir-gold-hi);background:radial-gradient(120% 100% at 50% 0%,rgba(244,221,170,.22),rgba(217,178,106,.02) 74%),rgba(255,255,255,.04);transform:scale(.995)}',
      '.ir-drop[data-busy="1"]{cursor:progress;opacity:.85}',
      '.ir-drop:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:3px}',
      '.ir-dropIcon{width:34px;height:34px;opacity:.85}',
      '.ir-dropTitle{font-size:13.5px;font-weight:600;color:#efe7d5;letter-spacing:.02em}',
      '.ir-dropSub{font-size:11.5px;color:var(--ir-ink-mute);letter-spacing:.04em}',
      '.ir-file{display:flex;align-items:flex-start;gap:12px;padding:14px 15px;border:1px solid rgba(217,178,106,.28);border-radius:14px;background:linear-gradient(180deg,rgba(217,178,106,.1),rgba(217,178,106,.02))}',
      '.ir-fileIcon{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;flex:none;border-radius:10px;border:1px solid rgba(217,178,106,.35);background:rgba(10,14,24,.6);color:var(--ir-gold-hi);font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}',
      '.ir-fileBody{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}',
      '.ir-fileName{font-size:13.5px;font-weight:600;color:#f3ecd9;word-break:break-all}',
      '.ir-fileMeta{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11px;color:var(--ir-ink-mute)}',
      '.ir-filePath{margin-top:2px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;line-height:1.5;color:rgba(217,178,106,.8);word-break:break-all}',
      '.ir-preview{margin-top:10px;max-height:250px;overflow:auto;padding:12px 13px;border:1px solid var(--ir-line-soft);border-radius:12px;background:rgba(8,11,19,.55);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.85;color:#c9c3b4;white-space:pre-wrap;word-break:break-word}',
      '.ir-textWrap{position:relative;margin-top:4px}',
      '.ir-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}',
      '.ir-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}',
      '.ir-field{display:flex;flex-direction:column;gap:6px;margin-bottom:14px}',
      '.ir-label{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;letter-spacing:.04em;color:rgba(240,232,214,.82)}',
      '.ir-labelHint{font-weight:400;color:var(--ir-ink-mute);font-size:10.5px}',
      '.ir-input,.ir-textarea{width:100%;padding:9px 12px;border:1px solid var(--ir-line);border-radius:10px;background:rgba(6,9,16,.55);color:#f0e9da;font:inherit;font-size:12.8px;line-height:1.6;transition:border-color .16s ease,box-shadow .16s ease,background .16s ease}',
      '.ir-input::placeholder,.ir-textarea::placeholder{color:rgba(180,174,158,.6)}',
      '.ir-input:focus,.ir-textarea:focus{outline:none;border-color:rgba(217,178,106,.7);box-shadow:0 0 0 3px rgba(217,178,106,.14);background:rgba(8,12,20,.72)}',
      '.ir-textarea{min-height:120px;resize:vertical}',
      '.ir-textarea--tall{min-height:180px}',
      '.ir-tags{display:flex;flex-wrap:wrap;gap:6px}',
      '.ir-tag{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border:1px solid var(--ir-line);border-radius:999px;background:rgba(255,255,255,.03);font-size:11px;line-height:1.7;color:#d9d2c2}',
      '.ir-tag--gold{border-color:rgba(217,178,106,.42);background:rgba(217,178,106,.1);color:var(--ir-gold-hi)}',
      '.ir-tag--green{border-color:rgba(158,201,162,.36);background:rgba(158,201,162,.1);color:#b9dabb}',
      '.ir-tag--rose{border-color:rgba(201,138,134,.36);background:rgba(201,138,134,.1);color:#e0b3af}',
      '.ir-list{display:flex;flex-direction:column;gap:7px;margin:0;padding:0;list-style:none}',
      '.ir-li{position:relative;padding-left:15px;font-size:12.5px;line-height:1.75;color:#d6d0c1}',
      '.ir-li:before{content:"";position:absolute;left:2px;top:.72em;width:5px;height:5px;border-radius:99px;background:rgba(217,178,106,.7)}',
      '.ir-roundCard{display:flex;flex-direction:column;gap:8px;width:100%;padding:15px 16px;border:1px solid var(--ir-line);border-radius:15px;background:rgba(255,255,255,.024);font:inherit;color:var(--ir-ink);text-align:left;cursor:pointer;transition:border-color .18s ease,background .18s ease,transform .18s ease,box-shadow .18s ease}',
      '.ir-roundCard:hover{border-color:rgba(217,178,106,.42);background:rgba(244,221,170,.06)}',
      '.ir-roundCard[data-on="1"]{border-color:rgba(217,178,106,.72);background:linear-gradient(180deg,rgba(217,178,106,.16),rgba(217,178,106,.04));box-shadow:0 12px 30px -20px rgba(217,178,106,.8),inset 0 0 0 1px rgba(244,221,170,.08)}',
      '.ir-roundCard:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:2px}',
      '.ir-roundTop{display:flex;align-items:center;gap:9px}',
      '.ir-roundNum{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;flex:none;border-radius:8px;border:1px solid rgba(217,178,106,.4);background:rgba(217,178,106,.12);color:var(--ir-gold-hi);font-size:12px;font-weight:700}',
      '.ir-roundName{font-size:13.5px;font-weight:600;letter-spacing:.02em}',
      '.ir-roundCheck{margin-left:auto;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex:none;border-radius:999px;border:1px solid var(--ir-line);background:rgba(0,0,0,.2);color:transparent;font-size:10px;transition:all .18s ease}',
      '.ir-roundCard[data-on="1"] .ir-roundCheck{border-color:rgba(244,221,170,.9);background:var(--ir-gold-hi);color:#2a1d08}',
      '.ir-roundDesc{margin:0;font-size:11.5px;line-height:1.65;color:var(--ir-ink-mute)}',
      '.ir-focusList{display:flex;flex-wrap:wrap;gap:5px}',
      '.ir-planTotal{display:flex;align-items:baseline;gap:10px;padding:12px 14px;border:1px solid rgba(217,178,106,.3);border-radius:12px;background:linear-gradient(90deg,rgba(217,178,106,.12),rgba(217,178,106,.02))}',
      '.ir-big{font-family:"Songti SC","Noto Serif SC",Georgia,serif;font-size:28px;line-height:1;font-weight:600;color:var(--ir-gold-hi);font-variant-numeric:tabular-nums}',
      '.ir-qRow{display:flex;align-items:flex-start;gap:11px;padding:11px 12px;border:1px solid var(--ir-line-soft);border-radius:12px;background:rgba(255,255,255,.02)}',
      '.ir-qRow+.ir-qRow{margin-top:7px}',
      '.ir-qRank{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:none;border-radius:7px;background:rgba(217,178,106,.14);border:1px solid rgba(217,178,106,.3);font-size:10.5px;font-weight:700;color:var(--ir-gold-hi);font-variant-numeric:tabular-nums}',
      '.ir-qMain{display:flex;flex-direction:column;gap:6px;min-width:0;flex:1}',
      '.ir-qText{margin:0;font-size:12.8px;line-height:1.7;color:#e6e0d1;word-break:break-word}',
      '.ir-qMeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:10.5px;color:var(--ir-ink-mute)}',
      '.ir-meter{display:flex;align-items:center;gap:8px;min-width:104px}',
      '.ir-meterTrack{position:relative;flex:1;height:5px;border-radius:99px;background:rgba(235,214,176,.13);overflow:hidden}',
      '.ir-meterFill{position:absolute;inset:0 auto 0 0;border-radius:99px;background:linear-gradient(90deg,rgba(168,121,47,.9),var(--ir-gold-hi));transition:width .6s cubic-bezier(.22,.61,.36,1)}',
      '.ir-meterVal{flex:none;font-size:10.5px;font-variant-numeric:tabular-nums;color:rgba(244,221,170,.9);min-width:26px;text-align:right}',
      '.ir-seg{display:inline-flex;padding:3px;gap:3px;border:1px solid var(--ir-line);border-radius:11px;background:rgba(0,0,0,.25)}',
      '.ir-segBtn{padding:5px 12px;border:none;border-radius:8px;background:transparent;color:var(--ir-ink-dim);font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;transition:background .16s ease,color .16s ease}',
      '.ir-segBtn[data-on="1"]{background:linear-gradient(180deg,rgba(244,221,170,.9),rgba(207,159,78,.9));color:#2a1d08}',
      '.ir-segBtn:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:1px}',
      '.ir-sliderRow{display:flex;align-items:center;gap:12px;margin-top:10px}',
      '.ir-slider{flex:1;-webkit-appearance:none;appearance:none;height:4px;border-radius:99px;background:linear-gradient(90deg,var(--ir-gold) 0%,rgba(235,214,176,.16) 0%);outline:none}',
      '.ir-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:16px;height:16px;border-radius:99px;border:2px solid #2a1d08;background:var(--ir-gold-hi);box-shadow:0 2px 8px rgba(0,0,0,.5);cursor:pointer}',
      '.ir-slider::-moz-range-thumb{width:14px;height:14px;border-radius:99px;border:2px solid #2a1d08;background:var(--ir-gold-hi);cursor:pointer}',
      '.ir-sliderVal{flex:none;font-size:12px;font-variant-numeric:tabular-nums;color:var(--ir-gold-hi);font-weight:600}',
      '.ir-badges{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.ir-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border:1px solid var(--ir-line);border-radius:999px;font-size:10.5px;line-height:1.8;color:var(--ir-ink-dim);background:rgba(255,255,255,.03)}',
      '.ir-badge--gold{border-color:rgba(217,178,106,.45);color:var(--ir-gold-hi);background:rgba(217,178,106,.1)}',
      '.ir-qCard{position:relative;padding:18px 19px;border:1px solid rgba(217,178,106,.26);border-radius:16px;background:linear-gradient(180deg,rgba(28,35,53,.8),rgba(12,17,28,.86));box-shadow:0 18px 40px -30px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.05);overflow:hidden}',
      '.ir-qCard:before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:linear-gradient(180deg,var(--ir-gold-hi),rgba(217,178,106,0))}',
      '.ir-qHead{display:flex;align-items:flex-start;gap:12px;margin-bottom:11px}',
      '.ir-qIndex{font-family:"Songti SC","Noto Serif SC",Georgia,serif;font-size:30px;line-height:1;font-weight:600;color:rgba(244,221,170,.32);font-variant-numeric:tabular-nums}',
      '.ir-qBody{flex:1;min-width:0}',
      '.ir-qTitle{margin:6px 0 0;font-size:15px;line-height:1.75;font-weight:600;color:#f6efe0;letter-spacing:.01em}',
      '.ir-timer{display:flex;align-items:center;gap:9px;padding:8px 12px;border:1px solid var(--ir-line);border-radius:10px;background:rgba(0,0,0,.28)}',
      '.ir-timerVal{font-size:15px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.08em;color:#e9e1cf}',
      '.ir-timer[data-warn="1"]{border-color:rgba(201,138,134,.6);background:rgba(201,138,134,.12)}',
      '.ir-timer[data-warn="1"] .ir-timerVal{color:#eebdb8;animation:ir-blink 1.1s ease-in-out infinite}',
      '@keyframes ir-blink{0%,100%{opacity:1}50%{opacity:.42}}',
      '.ir-timerTrack{position:relative;width:84px;height:4px;border-radius:99px;background:rgba(235,214,176,.14);overflow:hidden}',
      '.ir-timerFill{position:absolute;inset:0 auto 0 0;border-radius:99px;background:linear-gradient(90deg,var(--ir-gold-deep),var(--ir-gold-hi));transition:width 1s linear}',
      '.ir-timer[data-warn="1"] .ir-timerFill{background:linear-gradient(90deg,#a86a63,#d9a09a)}',
      '.ir-answerArea{position:relative;margin-top:14px}',
      '.ir-voiceRow{display:flex;align-items:center;gap:10px;margin-top:10px;flex-wrap:wrap}',
      '.ir-mic{position:relative;display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px 0 11px;border:1px solid rgba(217,178,106,.42);border-radius:999px;background:rgba(217,178,106,.1);color:var(--ir-gold-hi);font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:background .16s ease,border-color .16s ease,box-shadow .16s ease;user-select:none;-webkit-user-select:none;touch-action:none}',
      '.ir-mic:hover:not(:disabled){background:rgba(217,178,106,.2);border-color:rgba(244,221,170,.75)}',
      '.ir-mic[data-state="recording"]{border-color:rgba(244,221,170,.95);background:rgba(217,178,106,.28);box-shadow:0 0 0 4px rgba(217,178,106,.16),0 0 22px rgba(217,178,106,.35)}',
      '.ir-mic[data-state="transcribing"]{cursor:progress;opacity:.9}',
      '.ir-mic:disabled{cursor:not-allowed;opacity:.42;border-color:var(--ir-line);background:rgba(255,255,255,.04);color:var(--ir-ink-mute)}',
      '.ir-mic:focus-visible{outline:2px solid rgba(217,178,106,.85);outline-offset:2px}',
      /* 未启用语音时麦克风不真 disabled：保留可点，点开「语音设置」由用户自行配置 */
      '.ir-mic[data-locked="1"]{cursor:pointer;opacity:.6;border-style:dashed;border-color:rgba(235,214,176,.28);background:rgba(255,255,255,.04);color:var(--ir-ink-mute)}',
      '.ir-mic[data-locked="1"]:hover{opacity:.92;border-color:rgba(244,221,170,.7);background:rgba(217,178,106,.12);color:var(--ir-gold-hi)}',
      '.ir-voiceSettings{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 11px;border:1px solid rgba(217,178,106,.32);border-radius:999px;background:rgba(217,178,106,.08);color:var(--ir-gold-hi);font:inherit;font-size:11.5px;font-weight:600;letter-spacing:.03em;white-space:nowrap;cursor:pointer;transition:background .16s ease,border-color .16s ease}',
      '.ir-voiceSettings:hover{background:rgba(217,178,106,.2);border-color:rgba(244,221,170,.72)}',
      '.ir-voiceSettings:focus-visible{outline:2px solid rgba(217,178,106,.85);outline-offset:2px}',
      '.ir-micDot{width:7px;height:7px;flex:none;border-radius:99px;background:currentColor}',
      '.ir-mic[data-state="recording"] .ir-micDot{animation:ir-pulse 1s ease-in-out infinite}',
      '.ir-wave{display:inline-flex;align-items:center;gap:2px;height:20px;padding:0 2px}',
      '.ir-waveBar{width:2px;height:20px;border-radius:99px;background:linear-gradient(180deg,var(--ir-gold-hi),rgba(217,178,106,.35));transform:scaleY(.14);transform-origin:center;transition:transform .08s linear;opacity:.9}',
      '.ir-voiceHint{display:flex;align-items:flex-start;gap:7px;font-size:11.5px;line-height:1.7;color:#cbb08a;padding:7px 11px;border:1px solid rgba(217,178,106,.24);border-radius:9px;background:rgba(217,178,106,.07)}',
      '.ir-voiceState{font-size:11px;color:var(--ir-ink-mute)}',
      /* 语音设置弹窗：开关 + 三个输入框 + 状态行，全部沿用房间的金/暗配色 */
      '.ir-speechForm{display:flex;flex-direction:column;gap:2px}',
      '.ir-switchRow{display:flex;align-items:center;gap:10px;padding:9px 11px;margin:0 0 12px;border:1px solid var(--ir-line);border-radius:11px;background:rgba(6,9,16,.45);cursor:pointer;transition:border-color .16s ease,background .16s ease}',
      '.ir-switchRow:hover{border-color:rgba(217,178,106,.4);background:rgba(217,178,106,.06)}',
      '.ir-switchInput{position:relative;flex:none;width:34px;height:19px;margin:0;border:1px solid rgba(217,178,106,.4);border-radius:999px;background:rgba(217,178,106,.1);cursor:pointer;-webkit-appearance:none;appearance:none;transition:background .16s ease,border-color .16s ease}',
      '.ir-switchInput:after{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:99px;background:#cbb08a;transition:transform .16s ease,background .16s ease}',
      '.ir-switchInput:checked{border-color:rgba(244,221,170,.85);background:rgba(217,178,106,.42)}',
      '.ir-switchInput:checked:after{transform:translateX(15px);background:#fff3da}',
      '.ir-switchInput:focus-visible{outline:2px solid rgba(217,178,106,.85);outline-offset:2px}',
      '.ir-switchLabel{font-size:12.5px;font-weight:600;color:var(--ir-ink)}',
      '.ir-switchHint{margin-left:auto;font-size:11px;line-height:1.5;color:var(--ir-ink-mute);text-align:right}',
      '.ir-fieldLabel{font-size:11px;letter-spacing:.04em;color:var(--ir-ink-dim)}',
      '.ir-speechStatus{display:flex;align-items:flex-start;gap:7px;margin:2px 0 0;padding:8px 11px;border:1px solid rgba(217,178,106,.24);border-radius:9px;background:rgba(217,178,106,.07);font-size:11.5px;line-height:1.65;color:#cbb08a;word-break:break-word}',
      '.ir-speechStatus[data-ok="1"]{border-color:rgba(158,201,162,.42);background:rgba(158,201,162,.1);color:var(--ir-green)}',
      '.ir-speechStatus[data-ok="0"]{border-color:rgba(201,138,134,.42);background:rgba(201,138,134,.1);color:var(--ir-rose)}',
      '.ir-dots{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:2px 0}',
      '.ir-dot{position:relative;width:9px;height:9px;padding:0;border:1px solid rgba(235,214,176,.28);border-radius:99px;background:transparent;cursor:pointer;transition:all .18s ease}',
      '.ir-dot[data-state="done"]{background:rgba(217,178,106,.85);border-color:rgba(244,221,170,.9)}',
      '.ir-dot[data-state="current"]{background:transparent;border-color:var(--ir-gold-hi);box-shadow:0 0 0 3px rgba(217,178,106,.22);transform:scale(1.15)}',
      '.ir-dot:focus-visible{outline:2px solid rgba(217,178,106,.85);outline-offset:2px}',
      '.ir-feedback{margin-top:16px;border:1px solid var(--ir-line);border-radius:16px;background:linear-gradient(180deg,rgba(24,31,47,.72),rgba(11,16,26,.8));padding:16px;animation:ir-rise .4s cubic-bezier(.22,.61,.36,1) both}',
      '@keyframes ir-rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}',
      '.ir-fbHead{display:flex;align-items:center;gap:16px;flex-wrap:wrap}',
      '.ir-ring{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none}',
      '.ir-ringVal{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px}',
      '.ir-ringNum{font-family:"Songti SC","Noto Serif SC",Georgia,serif;font-size:24px;line-height:1;font-weight:600;color:#f6efdf;font-variant-numeric:tabular-nums}',
      '.ir-ringUnit{font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:var(--ir-ink-mute)}',
      '.ir-ring--sm .ir-ringNum{font-size:15px}',
      '.ir-dims{display:flex;flex-direction:column;gap:7px;flex:1;min-width:220px}',
      '.ir-dimRow{display:flex;align-items:center;gap:9px;font-size:11.5px}',
      '.ir-dimName{flex:none;width:66px;color:var(--ir-ink-mute)}',
      '.ir-dimVal{flex:none;width:34px;text-align:right;font-variant-numeric:tabular-nums;color:#e3dbc9}',
      '.ir-bars{display:flex;flex-direction:column;gap:11px}',
      '.ir-barRow{display:flex;align-items:center;gap:10px}',
      '.ir-barName{flex:none;width:88px;font-size:11.5px;color:var(--ir-ink-dim)}',
      '.ir-barTrack{position:relative;flex:1;height:7px;border-radius:99px;background:rgba(235,214,176,.12);overflow:hidden}',
      '.ir-barFill{position:absolute;inset:0 auto 0 0;border-radius:99px;background:linear-gradient(90deg,rgba(168,121,47,.85),var(--ir-gold-hi));transition:width .8s cubic-bezier(.22,.61,.36,1)}',
      '.ir-barVal{flex:none;width:38px;text-align:right;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--ir-gold-hi)}',
      '.ir-acc{border:1px solid var(--ir-line-soft);border-radius:12px;background:rgba(255,255,255,.02);overflow:hidden}',
      '.ir-acc+.ir-acc{margin-top:7px}',
      '.ir-accHead{display:flex;align-items:center;gap:10px;width:100%;padding:11px 13px;border:none;background:transparent;color:var(--ir-ink);font:inherit;font-size:12.5px;line-height:1.6;text-align:left;cursor:pointer;transition:background .16s ease}',
      '.ir-accHead:hover{background:rgba(244,221,170,.05)}',
      '.ir-accHead:focus-visible{outline:2px solid rgba(217,178,106,.8);outline-offset:-2px}',
      '.ir-accQ{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e8e1d1}',
      '.ir-accChev{flex:none;color:var(--ir-ink-mute);transition:transform .2s ease;font-size:10px}',
      '.ir-acc[data-open="1"] .ir-accChev{transform:rotate(90deg)}',
      '.ir-accBody{padding:2px 14px 15px;animation:ir-fade .25s ease both}',
      '@keyframes ir-fade{from{opacity:0}to{opacity:1}}',
      '.ir-block{margin-top:13px}',
      '.ir-blockTitle{margin:0 0 6px;font-size:10.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:rgba(217,178,106,.8)}',
      '.ir-quote{margin:0;padding:10px 13px;border-left:2px solid rgba(217,178,106,.5);border-radius:0 8px 8px 0;background:rgba(255,255,255,.03);font-size:12.5px;line-height:1.8;color:#dcd5c5;white-space:pre-wrap;word-break:break-word}',
      '.ir-quote--muted{border-left-color:var(--ir-line);color:var(--ir-ink-mute)}',
      '.ir-diff{border:1px solid var(--ir-line-soft);border-radius:13px;overflow:hidden;background:rgba(255,255,255,.02)}',
      '.ir-diff+.ir-diff{margin-top:10px}',
      '.ir-diffTop{display:flex;align-items:center;gap:9px;padding:10px 13px;border-bottom:1px solid var(--ir-line-soft);background:rgba(255,255,255,.02)}',
      '.ir-diffSection{font-size:12px;font-weight:600;color:var(--ir-gold-hi)}',
      '.ir-diffGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--ir-line-soft)}',
      '.ir-diffCol{padding:11px 13px;background:rgba(9,13,21,.55);min-width:0}',
      '.ir-diffCol[data-kind="before"]{box-shadow:inset 2px 0 0 rgba(201,138,134,.55)}',
      '.ir-diffCol[data-kind="after"]{box-shadow:inset 2px 0 0 rgba(158,201,162,.55)}',
      '.ir-diffLabel{display:block;margin-bottom:5px;font-size:9.5px;letter-spacing:.18em;text-transform:uppercase;color:var(--ir-ink-mute)}',
      '.ir-diffText{margin:0;font-size:12px;line-height:1.8;color:#d8d1c1;white-space:pre-wrap;word-break:break-word}',
      '.ir-diffText--before{color:#c9b6b3}',
      '.ir-diffText--after{color:#c3d8c2}',
      '.ir-diffReason{display:flex;align-items:flex-start;gap:7px;padding:9px 13px;border-top:1px solid var(--ir-line-soft);font-size:11.5px;line-height:1.7;color:var(--ir-ink-dim);background:rgba(217,178,106,.04)}',
      '.ir-export{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--ir-line);border-radius:12px;background:rgba(0,0,0,.22)}',
      '.ir-exportLabel{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--ir-ink-mute)}',
      '.ir-banner{display:flex;align-items:center;gap:10px;padding:9px 13px;margin-bottom:14px;border:1px solid rgba(201,138,134,.45);border-radius:10px;background:rgba(201,138,134,.12);font-size:12px;line-height:1.6;color:#f0c9c4;animation:ir-rise .3s ease both}',
      '.ir-banner--info{border-color:rgba(217,178,106,.38);background:rgba(217,178,106,.1);color:#eeddb9}',
      '.ir-banner--success{border-color:rgba(158,201,162,.42);background:rgba(158,201,162,.1);color:#c3d8c2}',
      '.ir-bannerText{flex:1;min-width:0;word-break:break-word}',
      '.ir-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:44px 20px;border:1px dashed var(--ir-line);border-radius:16px;background:rgba(255,255,255,.015);text-align:center}',
      '.ir-emptyIcon{font-size:22px;opacity:.5}',
      '.ir-emptyTitle{margin:0;font-size:13.5px;font-weight:600;color:#e8e0cd}',
      '.ir-emptyText{margin:0;max-width:44ch;font-size:11.5px;line-height:1.7;color:var(--ir-ink-mute)}',
      '.ir-skel{position:relative;overflow:hidden;border-radius:10px;background:rgba(235,214,176,.08);height:14px}',
      '.ir-skel:after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(244,221,170,.16),transparent);animation:ir-shimmer 1.5s infinite}',
      '@keyframes ir-shimmer{100%{transform:translateX(100%)}}',
      '.ir-skelStack{display:flex;flex-direction:column;gap:11px;padding:6px 2px}',
      '.ir-progressLine{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:10px}',
      '.ir-progressCap{font-size:11px;color:var(--ir-ink-mute);font-variant-numeric:tabular-nums}',
      '.ir-foot{position:relative;z-index:2;display:flex;align-items:center;gap:10px;padding:0 26px 12px;font-size:10.5px;color:rgba(139,135,121,.85);letter-spacing:.02em}',
      '.ir-footSep{opacity:.4}',
      '.ir-errorBox{display:flex;flex-direction:column;gap:12px;align-items:flex-start;padding:26px;border:1px solid rgba(201,138,134,.4);border-radius:16px;background:rgba(201,138,134,.08)}',
      '.ir-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}',
      '.ir-nowrap{white-space:nowrap}',
      '.ir-clamp2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.ir-fill{flex:1;min-width:0}',
      '.ir-modalBackdrop{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(6,8,13,.66);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);animation:ir-fade .22s ease}',
      '.ir-modal{position:relative;width:min(620px,100%);max-height:min(82vh,760px);display:flex;flex-direction:column;border:1px solid rgba(217,178,106,.3);border-radius:18px;background:linear-gradient(180deg,rgba(22,26,35,.99),rgba(13,16,23,.99));box-shadow:0 30px 90px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,240,210,.06);animation:ir-rise .26s cubic-bezier(.2,.8,.25,1)}',
      '.ir-modal--wide{width:min(780px,100%)}',
      '.ir-archiveList{display:flex;flex-direction:column;gap:8px;max-height:54vh;overflow:auto;padding-right:2px}',
      '.ir-archiveRow{display:flex;align-items:stretch;gap:8px}',
      '.ir-archiveRow .ir-archiveItem{flex:1;min-width:0}',
      '.ir-archiveDel{flex:none;display:flex;align-items:center;justify-content:center;width:38px;border:1px solid rgba(217,178,106,.16);border-radius:12px;background:rgba(20,24,32,.55);color:rgba(198,186,166,.8);cursor:pointer;transition:border-color .18s ease,background .18s ease,color .18s ease}',
      '.ir-archiveDel:hover:not(:disabled){border-color:rgba(214,96,84,.55);background:rgba(214,96,84,.12);color:#ffb3a8}',
      '.ir-archiveDel:disabled{opacity:.55;cursor:not-allowed}',
      '.ir-archiveConfirm{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-bottom:8px;padding:10px 12px;border:1px solid rgba(214,96,84,.42);border-radius:12px;background:rgba(214,96,84,.1);font-size:12px;line-height:1.6;color:#ffd6cf}',
      '.ir-archiveConfirmText{min-width:0;flex:1}',
      '.ir-archiveItem{display:flex;align-items:center;gap:12px;width:100%;padding:11px 13px;border:1px solid rgba(217,178,106,.16);border-radius:12px;background:rgba(20,24,32,.55);color:inherit;text-align:left;cursor:pointer;transition:border-color .18s ease,background .18s ease,transform .18s ease}',
      '.ir-archiveItem:hover{border-color:rgba(217,178,106,.4);background:rgba(217,178,106,.08);transform:translateY(-1px)}',
      '.ir-archiveItem[data-on="1"]{border-color:rgba(217,178,106,.55);background:rgba(217,178,106,.12)}',
      '.ir-archiveMain{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}',
      '.ir-archiveName{font-size:12.5px;font-weight:600;color:#f3ead6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ir-archiveMeta{font-size:10.5px;color:rgba(180,172,152,.85);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ir-archiveScore{flex:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;color:#f2d59a}',
      '.ir-archiveDetail{display:flex;flex-direction:column;gap:10px}',
      '.ir-archiveMetaGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 10px}',
      '.ir-archiveFoot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid rgba(217,178,106,.12);margin-top:4px;padding-top:10px}',
      '.ir-slowHint{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:10px 12px;border:1px solid rgba(217,178,106,.24);border-radius:12px;background:rgba(217,178,106,.07);font-size:12px;line-height:1.6;color:rgba(238,230,214,.9)}',
      '.ir-task{display:flex;flex-direction:column;gap:8px;margin-top:16px;padding:14px 16px;border:1px solid rgba(217,178,106,.26);border-radius:14px;background:rgba(217,178,106,.06)}',
      '.ir-taskTop{display:flex;align-items:center;gap:9px;flex-wrap:wrap}',
      '.ir-taskDot{width:8px;height:8px;flex:none;border-radius:99px;background:#f4ddaa;animation:ir-pulse 1.4s ease-in-out infinite}',
      '.ir-taskTitle{font-size:13px;line-height:1.5;color:#f2e6cd}',
      '.ir-taskClock{display:flex;align-items:center;gap:4px;margin-left:auto;font-size:11px;font-variant-numeric:tabular-nums;color:rgba(216,208,190,.72)}',
      '.ir-taskBar{position:relative;height:5px;border-radius:99px;background:rgba(235,214,176,.16);overflow:hidden}',
      '.ir-taskFill{height:100%;border-radius:99px;background:linear-gradient(90deg,#d9b26a,#f4ddaa);transition:width .4s ease}',
      '.ir-taskMeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:rgba(216,208,190,.8)}',
      '.ir-taskList{display:flex;flex-direction:column;gap:5px;margin-top:2px;padding-top:8px;border-top:1px dashed rgba(217,178,106,.22)}',
      '.ir-taskItem{display:flex;align-items:center;gap:8px;font-size:11.5px;line-height:1.5;color:rgba(238,230,214,.86)}',
      '.ir-taskItemTitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ir-taskItemCount{flex:none;font-variant-numeric:tabular-nums;color:rgba(244,221,170,.9)}',
      '.ir-modalHead{display:flex;align-items:flex-start;gap:12px;padding:18px 20px 12px;border-bottom:1px solid rgba(217,178,106,.14)}',
      '.ir-modalIcon{display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex:none;border-radius:10px;border:1px solid rgba(217,178,106,.34);background:rgba(217,178,106,.12);color:#f0d9a8}',
      '.ir-modalTitle{display:block;font-family:"Noto Serif SC","Songti SC","Source Han Serif SC",serif;font-size:16px;letter-spacing:.04em;color:#f3ead6;font-weight:600}',
      '.ir-modalSubtitle{margin:4px 0 0;font-size:11.5px;line-height:1.6;color:rgba(216,208,190,.72)}',
      '.ir-modalBody{padding:16px 20px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px}',
      '.ir-modalText{margin:0;font-size:13px;line-height:1.75;color:rgba(238,230,214,.92);word-break:break-word}',
      '.ir-modalMeta{display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px dashed rgba(217,178,106,.28);border-radius:9px;background:rgba(217,178,106,.06)}',
      '.ir-modalMetaLabel{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:rgba(196,184,156,.8)}',
      '.ir-modalCode{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:#f2d59a;word-break:break-all}',
      '.ir-modalFoot{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding-top:6px}',
      '.ir-model{position:relative;z-index:5}',
      '.ir-modelBtn{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 10px;border:1px solid rgba(217,178,106,.26);border-radius:999px;background:rgba(20,24,32,.7);color:rgba(233,224,203,.9);font-size:11px;letter-spacing:.02em;cursor:pointer;transition:border-color .18s ease,background .18s ease}',
      '.ir-modelBtn:hover{border-color:rgba(217,178,106,.5);background:rgba(217,178,106,.1)}',
      '.ir-modelDot{width:5px;height:5px;border-radius:50%;background:rgba(160,150,130,.6);flex:none}',
      '.ir-modelDot[data-live="1"]{background:#d9b26a;box-shadow:0 0 0 3px rgba(217,178,106,.16)}',
      '.ir-modelName{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ir-modelChev{opacity:.55;transform:rotate(90deg);flex:none}',
      '.ir-modelMenu{position:fixed;z-index:35;width:min(300px,72vw);max-height:min(60vh,420px);overflow:auto;padding:8px;border:1px solid rgba(217,178,106,.26);border-radius:14px;background:linear-gradient(180deg,rgba(24,28,38,.99),rgba(14,17,24,.99));box-shadow:0 22px 60px rgba(0,0,0,.55);animation:ir-rise .2s ease}',
      '.ir-modelMenuHead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 4px 8px}',
      '.ir-modelMenuTitle{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:rgba(196,184,156,.8)}',
      '.ir-modelGroup{padding:4px 0}',
      '.ir-modelGroupName{margin:4px 4px 6px;font-size:10px;letter-spacing:.06em;color:rgba(160,152,132,.85)}',
      '.ir-modelItem{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border:0;border-radius:9px;background:transparent;color:rgba(233,224,203,.9);font-size:12px;text-align:left;cursor:pointer}',
      '.ir-modelItem:hover{background:rgba(217,178,106,.12)}',
      '.ir-modelItem[data-on="1"]{background:rgba(217,178,106,.18);color:#f2d59a}',
      '.ir-modelItem:disabled{opacity:.55;cursor:progress}',
      '.ir-modelItemName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ir-modelError{margin:2px 4px 6px;font-size:11px;line-height:1.55;color:#e8a9a3}',
      '.ir-modelLoading{display:flex;align-items:center;gap:8px;padding:10px 6px;font-size:11.5px;color:rgba(196,184,156,.85)}',
      '.ir-iconBtn--sm{width:22px;height:22px;border-radius:7px}',
      '@media (max-width:1180px){.ir-body{grid-template-columns:216px minmax(0,1fr)}.ir-side{display:none}.ir-stepState{max-width:130px}}',
      '@media (max-width:920px){.ir-top{padding:13px 14px 11px;gap:10px}.ir-title{font-size:22px;letter-spacing:.12em}.ir-subtitle{display:none}.ir-body{grid-template-columns:minmax(0,1fr);padding:12px 14px 16px;gap:12px}.ir-rail{display:none}.ir-strip{display:flex;gap:5px;overflow-x:auto;padding:14px 14px 0}.ir-strip .ir-chip{flex:none}.ir-stageBody{padding:16px 14px 22px}.ir-stageHead{padding:13px 15px 11px}.ir-grid2,.ir-grid3,.ir-diffGrid{grid-template-columns:minmax(0,1fr)}.ir-foot{padding:0 14px 10px}.ir-clockBox{display:none}}',
      '@media (prefers-reduced-motion:reduce){.ir-room *{animation:none!important;transition:none!important}.ir-spot{animation:none!important}}',
      /* ---------------- 浅色主题（data-theme="light"） ----------------
       * 房间默认深色，变量集中在 .ir-room 上；浅色只需换一套变量，
       * 再把少数“写死浅色文字 / 深色底”的规则逐条覆盖，避免整份 CSS 复制两份。 */
      '.ir-room[data-theme="light"]{',
      '--ir-ink:#241d13;--ir-ink-dim:#5f5546;--ir-ink-mute:#8b8071;',
      '--ir-gold:#8a6420;--ir-gold-hi:#6d4d13;--ir-gold-deep:#5a3f0e;',
      '--ir-line:rgba(120,96,56,.26);--ir-line-soft:rgba(120,96,56,.14);',
      '--ir-glass:linear-gradient(180deg,rgba(255,253,246,.95),rgba(250,245,234,.97));',
      '--ir-glass-flat:rgba(255,253,246,.88);--ir-rose:#a4524c;--ir-green:#3f7a52;',
      'background:radial-gradient(1150px 520px at 50% -12%,rgba(224,178,86,.34),rgba(224,178,86,0) 62%),radial-gradient(900px 640px at 88% 4%,rgba(148,180,224,.30),rgba(148,180,224,0) 70%),radial-gradient(760px 560px at 4% 96%,rgba(214,170,140,.26),rgba(214,170,140,0) 70%),linear-gradient(176deg,#fdfaf3 0%,#f7f2e7 44%,#efe8da 100%)}',
      '.ir-room[data-theme="light"]:before{opacity:.2;mix-blend-mode:multiply}',
      '.ir-room[data-theme="light"]:after{box-shadow:inset 0 0 200px 60px rgba(120,92,40,.10),inset 0 1px 0 rgba(255,255,255,.9)}',
      '.ir-room[data-theme="light"] .ir-spot{background:radial-gradient(closest-side,rgba(255,238,196,.6),rgba(224,178,86,.16) 55%,rgba(224,178,86,0) 78%)}',
      '.ir-room[data-theme="light"] .ir-title{color:#221b10;text-shadow:none}',
      '.ir-room[data-theme="light"] .ir-brandGlyph{background:radial-gradient(circle at 32% 22%,rgba(255,246,224,.95),rgba(217,178,106,.24));color:#6d4d13;box-shadow:inset 0 0 12px rgba(217,178,106,.18)}',
      '.ir-room[data-theme="light"] .ir-iconBtn{background:rgba(255,255,255,.74);color:#5f5546}',
      '.ir-room[data-theme="light"] .ir-iconBtn:hover{background:#fff;color:#2a2114;border-color:rgba(120,96,56,.38)}',
      '.ir-room[data-theme="light"] .ir-live[data-live="0"]{background:rgba(255,255,255,.62);color:#8b8071}',
      '.ir-room[data-theme="light"] .ir-stale{color:#8a5a10;background:rgba(230,160,60,.18);border-color:rgba(200,140,40,.5)}',
      '.ir-room[data-theme="light"] .ir-railCard{background:rgba(255,255,255,.64)}',
      '.ir-room[data-theme="light"] .ir-stepNum{background:rgba(255,255,255,.72)}',
      '.ir-room[data-theme="light"] .ir-step[data-current="1"] .ir-stepNum{background:rgba(217,178,106,.32);color:#3a2a0c;border-color:rgba(160,120,50,.72);box-shadow:0 0 0 4px rgba(217,178,106,.14)}',
      '.ir-room[data-theme="light"] .ir-stage{background:var(--ir-glass);box-shadow:0 22px 60px -34px rgba(90,70,30,.45),inset 0 1px 0 rgba(255,255,255,.85)}',
      '.ir-room[data-theme="light"] .ir-stageTitle{color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-card{background:rgba(255,255,255,.68)}',
      '.ir-room[data-theme="light"] .ir-chip{background:rgba(255,255,255,.7);color:#6a6152}',
      '.ir-room[data-theme="light"] .ir-chip[data-active="1"]{background:rgba(217,178,106,.26);border-color:rgba(160,120,50,.55);color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-btn{background:rgba(255,255,255,.74);color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-btn:hover:not(:disabled){background:#fff;border-color:rgba(160,120,50,.5);color:#1f180d}',
      '.ir-room[data-theme="light"] .ir-btn--gold{background:linear-gradient(180deg,#f2d79f,#d3a558);border-color:rgba(160,120,50,.55);color:#33220a;text-shadow:none;box-shadow:0 6px 18px -10px rgba(150,110,40,.55)}',
      '.ir-room[data-theme="light"] .ir-btn--gold:hover:not(:disabled){background:linear-gradient(180deg,#f8e3b8,#dcb066);border-color:rgba(150,110,40,.65);color:#2b1d07}',
      '.ir-room[data-theme="light"] .ir-p{color:#5a5142}',
      '.ir-room[data-theme="light"] .ir-drop{background:radial-gradient(120% 100% at 50% 0%,rgba(217,178,106,.16),rgba(217,178,106,0) 70%),rgba(255,255,255,.6);border-color:rgba(160,120,50,.42)}',
      '.ir-room[data-theme="light"] .ir-drop:hover{background:radial-gradient(120% 100% at 50% 0%,rgba(217,178,106,.22),rgba(217,178,106,0) 72%),rgba(255,255,255,.76)}',
      '.ir-room[data-theme="light"] .ir-drop[data-over="1"]{background:radial-gradient(120% 100% at 50% 0%,rgba(244,221,170,.6),rgba(217,178,106,.08) 74%),rgba(255,255,255,.86)}',
      '.ir-room[data-theme="light"] .ir-dropTitle{color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-fileName{color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-fileIcon{background:rgba(120,96,56,.1)}',
      '.ir-room[data-theme="light"] .ir-preview{background:rgba(255,255,255,.82)}',
      '.ir-room[data-theme="light"] .ir-input,.ir-room[data-theme="light"] .ir-textarea{background:rgba(255,255,255,.92);color:#241d13}',
      '.ir-room[data-theme="light"] .ir-input:focus,.ir-room[data-theme="light"] .ir-textarea:focus{background:#fff;border-color:rgba(160,120,50,.72);box-shadow:0 0 0 3px rgba(217,178,106,.2)}',
      '.ir-room[data-theme="light"] .ir-input::placeholder,.ir-room[data-theme="light"] .ir-textarea::placeholder{color:rgba(95,85,70,.6)}',
      '.ir-room[data-theme="light"] .ir-tag{background:rgba(255,255,255,.74);color:#5f5546}',
      '.ir-room[data-theme="light"] .ir-tag--rose{background:rgba(201,138,134,.14);color:#8c443f;border-color:rgba(180,110,105,.4)}',
      '.ir-room[data-theme="light"] .ir-li{color:#5f5546}',
      '.ir-room[data-theme="light"] .ir-roundCard{background:rgba(255,255,255,.64)}',
      '.ir-room[data-theme="light"] .ir-roundCheck{background:rgba(120,96,56,.1)}',
      '.ir-room[data-theme="light"] .ir-qRow{background:rgba(255,255,255,.62)}',
      '.ir-room[data-theme="light"] .ir-qText{color:#3a3225}',
      '.ir-room[data-theme="light"] .ir-badge{background:rgba(255,255,255,.72);color:#6a6152}',
      '.ir-room[data-theme="light"] .ir-qCard{background:linear-gradient(180deg,#fffdf8,#faf5ea);box-shadow:0 16px 40px -30px rgba(90,70,30,.5),inset 0 1px 0 #fff}',
      '.ir-room[data-theme="light"] .ir-qTitle{color:#241d13}',
      '.ir-room[data-theme="light"] .ir-timer{background:rgba(120,96,56,.08)}',
      '.ir-room[data-theme="light"] .ir-timerVal{color:#4a4132}',
      '.ir-room[data-theme="light"] .ir-timer[data-warn="1"] .ir-timerVal{color:#a4524c}',
      '.ir-room[data-theme="light"] .ir-mic:disabled,.ir-room[data-theme="light"] .ir-mic[data-locked="1"]{background:rgba(255,255,255,.62);color:#8b8071}',
      '.ir-room[data-theme="light"] .ir-switchRow{background:rgba(255,255,255,.64)}',
      '.ir-room[data-theme="light"] .ir-ringNum{color:#241d13}',
      '.ir-room[data-theme="light"] .ir-dimVal{color:#3a3225}',
      '.ir-room[data-theme="light"] .ir-acc{background:rgba(255,255,255,.62)}',
      '.ir-room[data-theme="light"] .ir-accQ{color:#3a3225}',
      '.ir-room[data-theme="light"] .ir-quote{background:rgba(255,255,255,.68);color:#5a5142;border-left-color:rgba(160,120,50,.6)}',
      '.ir-room[data-theme="light"] .ir-diff{background:rgba(255,255,255,.62)}',
      '.ir-room[data-theme="light"] .ir-diffTop{background:rgba(255,255,255,.72)}',
      '.ir-room[data-theme="light"] .ir-diffText{color:#5a5142}',
      '.ir-room[data-theme="light"] .ir-diffCol{background:rgba(120,96,56,.06)}',
      '.ir-room[data-theme="light"] .ir-feedback{background:linear-gradient(180deg,#fffdf7,#f7f1e4)}',
      '.ir-room[data-theme="light"] .ir-seg{background:rgba(120,96,56,.1)}',
      '.ir-room[data-theme="light"] .ir-segBtn[data-on="1"]{background:linear-gradient(180deg,#f2d79f,#d3a558);color:#33220a}',
      '.ir-room[data-theme="light"] .ir-banner{background:rgba(201,138,134,.16);color:#8c443f;border-color:rgba(180,110,105,.45)}',
      '.ir-room[data-theme="light"] .ir-banner--info{background:rgba(217,178,106,.2);color:#6d4d13;border-color:rgba(160,120,50,.45)}',
      '.ir-room[data-theme="light"] .ir-banner--success{background:rgba(158,201,162,.22);color:#2f6b43;border-color:rgba(120,170,125,.45)}',
      '.ir-room[data-theme="light"] .ir-tag--green{background:rgba(158,201,162,.22);color:#2f6b43;border-color:rgba(120,170,125,.45)}',
      '.ir-room[data-theme="light"] .ir-empty{background:rgba(255,255,255,.5)}',
      '.ir-room[data-theme="light"] .ir-emptyTitle{color:#3a3225}',
      '.ir-room[data-theme="light"] .ir-archiveItem{background:rgba(255,255,255,.68)}',
      '.ir-room[data-theme="light"] .ir-archiveDel{background:rgba(255,255,255,.68);border-color:rgba(160,120,50,.22);color:#8a6b32}',
      '.ir-room[data-theme="light"] .ir-archiveDel:hover:not(:disabled){background:rgba(214,96,84,.14);border-color:rgba(196,84,72,.5);color:#a2453c}',
      '.ir-room[data-theme="light"] .ir-archiveConfirm{background:rgba(214,96,84,.09);border-color:rgba(196,84,72,.4);color:#8a3d34}',
      '.ir-room[data-theme="light"] .ir-btn--danger{background:rgba(214,96,84,.12);border-color:rgba(196,84,72,.5);color:#8a3d34}',
      '.ir-room[data-theme="light"] .ir-btn--danger:hover:not(:disabled){background:rgba(214,96,84,.2);border-color:rgba(180,70,60,.7);color:#72312a}',
      '.ir-room[data-theme="light"] .ir-archiveName{color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-archiveScore{color:#6d4d13}',
      '.ir-room[data-theme="light"] .ir-export{background:rgba(120,96,56,.06)}',
      '.ir-room[data-theme="light"] .ir-modalBackdrop{background:rgba(60,48,28,.34)}',
      '.ir-room[data-theme="light"] .ir-modal{background:linear-gradient(180deg,#fffdf8,#fbf6ec);box-shadow:0 30px 80px rgba(70,52,20,.28),inset 0 1px 0 #fff}',
      '.ir-room[data-theme="light"] .ir-modalIcon{background:rgba(217,178,106,.22);color:#6d4d13;border-color:rgba(160,120,50,.45)}',
      '.ir-room[data-theme="light"] .ir-modalTitle{color:#2a2114}',
      '.ir-room[data-theme="light"] .ir-modalCode{color:#6d4d13}',
      '.ir-room[data-theme="light"] .ir-modelBtn{background:rgba(255,255,255,.74);color:#4a4132}',
      '.ir-room[data-theme="light"] .ir-modelError{color:#a4524c}',
      /* 第二组：原本写死的浅色“文字色”，浅底上会看不清，统一换成深色 */
      '.ir-room[data-theme="light"] .ir-clock{color:#4a4132}',
      '.ir-room[data-theme="light"] .ir-eyebrow,.ir-room[data-theme="light"] .ir-railTitle,.ir-room[data-theme="light"] .ir-cardTitle,.ir-room[data-theme="light"] .ir-h3,.ir-room[data-theme="light"] .ir-blockTitle,.ir-room[data-theme="light"] .ir-filePath{color:#7a5618}',
      '.ir-room[data-theme="light"] .ir-label{color:#4a4132}',
      '.ir-room[data-theme="light"] .ir-preview{color:#4a4132}',
      '.ir-room[data-theme="light"] .ir-voiceHint,.ir-room[data-theme="light"] .ir-speechStatus{color:#8a6a2a}',
      '.ir-room[data-theme="light"] .ir-diffText--before{color:#8c5a55}',
      '.ir-room[data-theme="light"] .ir-diffText--after{color:#2f6b43}',
      '.ir-room[data-theme="light"] .ir-slowHint{color:#6a6152}',
      '.ir-room[data-theme="light"] .ir-task{background:rgba(217,178,106,.1);border-color:rgba(186,150,88,.4)}',
      '.ir-room[data-theme="light"] .ir-taskTitle{color:#3a3226}',
      '.ir-room[data-theme="light"] .ir-taskClock,.ir-room[data-theme="light"] .ir-taskMeta{color:#6a6152}',
      '.ir-room[data-theme="light"] .ir-taskBar{background:rgba(120,96,52,.16)}',
      '.ir-room[data-theme="light"] .ir-taskItem{color:#4a4133}',
      '.ir-room[data-theme="light"] .ir-taskItemCount{color:#7a5c1e}',
      '.ir-room[data-theme="light"] .ir-modalSubtitle{color:#6a6152}',
      '.ir-room[data-theme="light"] .ir-modalText{color:#3a3225}',
      '.ir-room[data-theme="light"] .ir-modalMetaLabel{color:#8b8071}',
      '.ir-room[data-theme="light"] .ir-archiveMeta{color:#8b8071}',
      '.ir-room[data-theme="light"] .ir-meterVal{color:#5a3f0e}',
      '.ir-room[data-theme="light"] .ir-qIndex{color:rgba(122,86,24,.55)}',
      '.ir-room[data-theme="light"] .ir-step[data-current="1"] .ir-stepState{color:#5a3f0e}',
      '.ir-room[data-theme="light"] .ir-step[data-done="1"] .ir-stepState{color:#3f7a52}',
      /* 模型下拉是 portal 到 body 的，只带 data-theme 属性，按属性单独覆盖 */
      '.ir-modelMenu[data-theme="light"]{border-color:rgba(160,120,50,.32);background:linear-gradient(180deg,rgba(255,253,248,.99),rgba(248,242,231,.99));box-shadow:0 22px 60px rgba(70,52,20,.26)}',
      '.ir-modelMenu[data-theme="light"] .ir-modelMenuTitle{color:rgba(120,96,56,.85)}',
      '.ir-modelMenu[data-theme="light"] .ir-modelGroupName{color:rgba(110,95,70,.85)}',
      '.ir-modelMenu[data-theme="light"] .ir-modelItem{color:#2a2114}',
      '.ir-modelMenu[data-theme="light"] .ir-modelItem[data-on="1"]{background:rgba(217,178,106,.22);color:#5a3f0e}',
      '.ir-modelMenu[data-theme="light"] .ir-modelLoading{color:rgba(110,95,70,.85)}',
      '.ir-modelMenu[data-theme="light"] .ir-modelError{color:#a4524c}',
    ].join('\n');

    /** 样式元素。作为 React 元素渲染，卸载时自动移除。 */
    function StyleSheet(props) {
      return h('style', { 'data-ir-style': props && props.scope ? props.scope : 'room' }, props && props.css ? props.css : '');
    }
/* ---- 30-api.js ---- */
    /* ========================================================================
     * 传输层：统一信封、超时、错误归一、录音与 WAV 打包
     * ------------------------------------------------------------------------
     * 宿主约定：所有接口都是 POST + JSON，返回 { ok:true, ...service } 或
     * HTTP 4xx/5xx + { ok:false, error:{ code, message } }。AI 类调用可能跑上
     * 一到三分钟，因此每个请求都带 AbortController 超时，且允许外部传入
     * signal（例如切换会话或关闭房间时整体取消）。
     * ====================================================================== */
    const API_BASE = '/api/interview-room';

/**
 * Uint8Array → base64。分块拼接，避免大数组触发栈溢出。
 * @param {Uint8Array} bytes - 原始字节。
 * @returns {string} base64 文本。
 */
function bytesToBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

/**
 * 从 /upload/init 的响应里取出上传会话。
 * 宿主可能直接回 `{ ok, uploadId, chunkSize }`，也可能包一层 `data`，两种都要认。
 * @param {*} created - 宿主响应。
 * @returns {{ uploadId: string, chunkSize: number }} 上传会话；缺 uploadId 时为空串。
 */
function readUploadSession(created) {
  const view = created && typeof created === 'object' ? created : {};
  const nested = view.data && typeof view.data === 'object' ? view.data : view;
  const uploadId = nested.uploadId ? String(nested.uploadId) : (view.uploadId ? String(view.uploadId) : '');
  const size = Number(nested.chunkSize || view.chunkSize || 0);
  return { uploadId: uploadId, chunkSize: size > 0 ? size : 262144 };
}

/**
 * 读取 Blob 分片并编码成 base64。
 * @param {Blob} blob - 分片。
 * @returns {Promise<string>} base64 文本。
 */
function readBlobBase64(blob) {
  if (blob && typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buffer) => bytesToBase64(new Uint8Array(buffer)));
  }
  return Promise.resolve('');
}

/**
 * 面包屑：发出去就不管，用于界面卡死时留下最后的执行位置。
 * @param {string} message - 要记录的文字。
 * @returns {void}
 */
function diag(message) {
  try {
    fetch(API_BASE + '/diag', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ msg: String(message ?? '').slice(0, 400) }),
      keepalive: true,
    }).catch(() => {});
  } catch (err) { /* 诊断失败不能影响业务 */ }
}

    const TIMEOUT = {
      state: 30000,
      presence: 20000,
      speech: 30000,
      speechConfig: 20000,
      speechTest: 30000,
      uploadInit: 20000,
      uploadChunk: 60000,
      rounds: 60000,
      plan: 900000,
      resume: 150000,
      job: 150000,
      start: 180000,
      answer: 180000,
      report: 240000,
      optimize: 900000,
      transcribe: 150000,
      reset: 30000,
      resetStep: 30000,
      artifact: 60000,
      models: 20000,
      model: 20000,
      settings: 60000,
      browserBridge: 15000,
      archive: 60000,
      archives: 30000,
      archiveGet: 30000,
      archiveDelete: 30000,
      extension: 30000,
    };

    /** 统一错误对象：code/message 直接来自宿主，可原样展示。 */
    function InterviewApiError(code, message, extra) {
      const err = extra instanceof Error ? extra : new Error(message || '');
      err.name = 'InterviewApiError';
      err.code = code || 'unknown';
      err.message = message || err.message || 'interview-room error';
      err.status = extra && typeof extra.status === 'number' ? extra.status : 0;
      err.timedOut = !!(extra && extra.timedOut);
      err.hint = extra && extra.hint ? extra.hint : '';
      return err;
    }

    function isApiError(err) {
      return !!err && err.name === 'InterviewApiError';
    }

    function buildQuery(params) {
      const list = [];
      for (const key of Object.keys(params || {})) {
        const value = params[key];
        if (value === undefined || value === null || value === '') continue;
        list.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
      }
      return list.length ? '?' + list.join('&') : '';
    }

    /**
     * 低层请求。返回完整信封（{ ok, ...payload }）；失败时抛 InterviewApiError。
     */
    function interviewRequest(method, path, options) {
      const opts = options || {};
      const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 60000;
      const url = API_BASE + path + buildQuery(opts.query);
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const externalSignal = opts.signal || null;
      let timer = null;
      let timedOut = false;
      let detach = null;

      if (controller && externalSignal) {
        if (externalSignal.aborted) controller.abort();
        else {
          const onAbort = () => {
            try { controller.abort(); } catch (e) { /* 忽略 */ }
          };
          externalSignal.addEventListener('abort', onAbort);
          detach = () => externalSignal.removeEventListener('abort', onAbort);
        }
      }

      const init = {
        method: method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      };
      if (opts.body !== undefined && opts.body !== null) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(opts.body);
      } else if (opts.raw !== undefined && opts.raw !== null) {
        /* 原始字节（简历文件）直接作为请求体：不经过 base64，避免几十 MB 字符串
           在渲染进程里反复复制造成页面假死。 */
        init.headers['Content-Type'] = opts.contentType || 'application/octet-stream';
        init.body = opts.raw;
      }
      if (controller) init.signal = controller.signal;

      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          try { if (controller) controller.abort(); } catch (e) { /* 忽略 */ }
        }, timeoutMs);
      }

      return fetch(url, init).then((response) => response.text().then((text) => ({ response, text }))).then((packed) => {
        const response = packed.response;
        const text = packed.text;
        let payload = null;
        if (text) {
          try { payload = JSON.parse(text); } catch (e) { payload = null; }
        }
        if (response.ok) {
          if (payload && typeof payload === 'object') return payload;
          return { ok: true, data: payload, raw: text };
        }
        const error = payload && payload.error ? payload.error : null;
        const message = error && error.message
          ? String(error.message)
          : '接口请求失败（HTTP ' + response.status + '）';
        throw InterviewApiError(error && error.code ? String(error.code) : 'http_' + response.status, message, {
          status: response.status,
          hint: response.status === 404 ? 'not_found' : '',
        });
      }).catch((err) => {
        if (timedOut) {
          const what = opts.timeoutLabel ? String(opts.timeoutLabel) : '模型响应';
          throw InterviewApiError('timeout', what + '超时，已等待 ' + Math.round(timeoutMs / 1000) + ' 秒，请重试。', { timedOut: true });
        }
        if (isApiError(err)) throw err;
        if (externalSignal && externalSignal.aborted) {
          throw InterviewApiError('aborted', '请求已取消。', { status: 0 });
        }
        const message = err && err.message ? String(err.message) : '网络异常';
        throw InterviewApiError('network', '无法连接宿主接口：' + message, { status: 0 });
      }).then((payload) => {
        if (timer) clearTimeout(timer);
        if (detach) detach();
        if (payload && payload.ok === false) {
          const error = payload.error || {};
          throw InterviewApiError(String(error.code || 'failed'), String(error.message || '操作失败'), { status: 200 });
        }
        return payload;
      }, (err) => {
        if (timer) clearTimeout(timer);
        if (detach) detach();
        throw err;
      });
    }

    /**
     * 会话作用域 API。sessionId/cwd 由调用方每次给出，避免闭包持有过期会话。
     */
    function createInterviewApi() {
      function post(path, body, timeoutMs, signal) {
        return interviewRequest('POST', path, { body: body, timeoutMs: timeoutMs, signal: signal });
      }

      return {
        request: interviewRequest,

        /**
         * 面包屑：界面卡死时，浏览器主线程只能靠这种「发出去就不管」的请求把线索留给宿主。
         * 用 keepalive 保证页面被强杀前请求仍会发出。
         */
        diag(message) {
          diag(message);
        },

        state(sessionId, cwd, signal) {
          return interviewRequest('POST', '/state', {
            body: { sessionId: sessionId, cwd: cwd },
            timeoutMs: TIMEOUT.state,
            signal: signal,
          });
        },

        presence(sessionId, cwd, signal) {
          return interviewRequest('POST', '/presence', {
            body: { sessionId: sessionId, cwd: cwd },
            timeoutMs: TIMEOUT.presence,
            signal: signal,
          });
        },

        browserBridgePairing(sessionId, cwd, platform, signal) {
          return post('/extension/pairing', { sessionId: sessionId, cwd: cwd, platform: platform }, TIMEOUT.browserBridge, signal);
        },

        browserBridgeStatus(sessionId, cwd, signal) {
          return post('/extension/status', { sessionId: sessionId, cwd: cwd }, TIMEOUT.browserBridge, signal);
        },

        browserBridgeRevoke(sessionId, cwd, signal) {
          return post('/extension/revoke', { sessionId: sessionId, cwd: cwd }, TIMEOUT.browserBridge, signal);
        },

        speech(sessionId, cwd, signal) {
          return post('/speech', { sessionId: sessionId, cwd: cwd }, TIMEOUT.speech, signal);
        },

        /**
         * 保存语音设置。apiKey 传空串表示“沿用已保存的 Key”，
         * 宿主按会话落盘，成功后回 settings + speech 两个块。
         */
        speechConfig(sessionId, cwd, settings, signal) {
          const value = settings || {};
          return post('/speech/config', {
            sessionId: sessionId,
            cwd: cwd,
            settings: {
              enabled: value.enabled === true,
              baseUrl: nonEmpty(value.baseUrl) ? String(value.baseUrl).trim() : '',
              apiKey: value.apiKey ? String(value.apiKey) : '',
              model: nonEmpty(value.model) ? String(value.model).trim() : '',
            },
          }, TIMEOUT.speechConfig, signal);
        },

        /**
         * 测试语音服务连通性。连接失败依然是 HTTP 200 + result.ok=false，
         * 因此这里不抛错，由界面读取 result.message 内联展示。
         */
        speechTest(sessionId, cwd, settings, signal) {
          const value = settings || {};
          return post('/speech/test', {
            sessionId: sessionId,
            cwd: cwd,
            settings: {
              baseUrl: nonEmpty(value.baseUrl) ? String(value.baseUrl).trim() : '',
              apiKey: value.apiKey ? String(value.apiKey) : '',
              model: nonEmpty(value.model) ? String(value.model).trim() : '',
            },
          }, TIMEOUT.speechTest, signal);
        },

        reset(sessionId, cwd, signal) {
          return post('/reset', { sessionId: sessionId, cwd: cwd }, TIMEOUT.reset, signal);
        },

        /**
         * 回退单个步骤：step 取 resume|job|rounds|report|optimize。
         * 返回与 /reset、/state 相同的完整快照 { state, files, progress, speech }。
         */
        resetStep(sessionId, cwd, step, signal) {
          return post('/reset-step', {
            sessionId: sessionId,
            cwd: cwd,
            step: step,
          }, TIMEOUT.resetStep, signal);
        },

        /** 可切换的模型清单：{ current, providers:[{id,name,models:[{id,name}]}] }。 */
        models(sessionId, cwd, signal) {
          return post('/models', { sessionId: sessionId, cwd: cwd }, TIMEOUT.models, signal);
        },

        /** 切换本会话使用的模型。 */
        setModel(sessionId, cwd, payload, signal) {
          const value = payload || {};
          return post('/model', {
            sessionId: sessionId,
            cwd: cwd,
            provider: value.provider,
            model: value.model,
          }, TIMEOUT.model, signal);
        },

        /** 保存插件配置（参考答案上限 / 画像字数），写回 profile 的配置层。 */
        settingsSave(sessionId, cwd, settings, signal) {
          const value = settings || {};
          return post('/settings', {
            sessionId: sessionId,
            cwd: cwd,
            settings: {
              referenceMaxChars: value.referenceMaxChars,
              profileChars: value.profileChars,
            },
          }, TIMEOUT.settings, signal);
        },

        /** 把当前会话的成果保存为一条历史归档。 */
        archive(sessionId, cwd, signal) {
          return post('/archive', { sessionId: sessionId, cwd: cwd }, TIMEOUT.archive, signal);
        },

        /** 列出当前会话的历史归档（轻量元信息）。 */
        archives(sessionId, cwd, signal) {
          return post('/archives', { sessionId: sessionId, cwd: cwd }, TIMEOUT.archives, signal);
        },

        /** 读取一条归档的完整快照（含 state / files）。 */
        archiveGet(sessionId, cwd, id, signal) {
          return post('/archive/get', {
            sessionId: sessionId,
            cwd: cwd,
            id: id,
          }, TIMEOUT.archiveGet, signal);
        },

        /** 删除一条历史归档（连同磁盘目录）。 */
        archiveDelete(sessionId, cwd, id, signal) {
          return post('/archive/delete', {
            sessionId: sessionId,
            cwd: cwd,
            id: id,
          }, TIMEOUT.archiveDelete, signal);
        },

        /**
         * 导出浏览器扩展：宿主复制一份到会话目录，同时返回 zip 的 base64。
         * 界面据此既能让用户"下载 zip"，也能直接告诉用户解压后的绝对路径。
         * @param {string} sessionId - 会话标识。
         * @param {string} cwd - 工作目录（可空）。
         * @param {AbortSignal} [signal] - 外部取消信号。
         * @returns {Promise<object>} { path, files, zipBase64, zipName } 信封。
         */
        exportExtension(sessionId, cwd, signal) {
          return post('/extension/export', { sessionId: sessionId, cwd: cwd }, TIMEOUT.extension, signal);
        },

        resume(sessionId, cwd, file, signal) {
          return post('/resume', {
            sessionId: sessionId,
            cwd: cwd,
            name: file.name,
            mime: file.mime,
            dataBase64: file.dataBase64,
          }, TIMEOUT.resume, signal);
        },

        /**
         * 原始字节上传简历（推荐路径）。
         *
         * 直接把 File 作为请求体发给 `/resume/upload`：不经过 base64 与
         * `JSON.stringify`，所以 20MB 的 PDF 也不会把渲染进程拖死。
         *
         * @param {string} sessionId - 会话标识。
         * @param {string} cwd - 工作目录（可空）。
         * @param {File} file - 用户选择的文件。
         * @returns {Promise<object>} 宿主返回的信封。
         */
        /**
         * 分片上传简历：init → 逐片 POST（JSON + base64）→ finish。
         *
         * 为什么不一次性 POST 整个文件：大请求体会在某些运行环境里被直接丢掉，
         * 表现就是「点了上传但什么也没发生」。分片把每个请求压到 256KB，
         * 并且走 JSON——那是这条链路上唯一被反复验证过的请求形态。
         */
        uploadResumeFile(sessionId, cwd, file, onProgress, signal) {
          const size = file && typeof file.size === 'number' ? file.size : 0;
          const name = (file && file.name) || '';
          if (!size) {
            return Promise.resolve({ ok: false, code: 'FILE/EMPTY', message: '文件为空，无法导入。' });
          }
          diag('resume.upload begin size=' + size + ' name=' + name);
          return interviewRequest('POST', '/upload/init', {
            body: { sessionId: sessionId, cwd: cwd || '', name: name },
            timeoutMs: TIMEOUT.uploadInit,
            timeoutLabel: '简历上传',
            signal: signal,
          }).then((created) => {
            if (!created.ok) return created;
            /*
             * 兼容两种信封：宿主直接回 { ok, uploadId, chunkSize }，也可能包一层 data。
             * 之前只读 created.data.uploadId，导致拿到 200 却拿不到会话 id，
             * 于是界面表现为「点了上传、什么也没发生」。
             */
            const session = readUploadSession(created);
            const uploadId = session.uploadId;
            if (!uploadId) {
              return { ok: false, code: 'UPLOAD/INVALID', message: '宿主没有返回上传会话，请重试。' };
            }
            const chunkSize = session.chunkSize;
            diag('resume.upload init ok ' + uploadId + ' chunk=' + chunkSize);
            let offset = 0;
            const report = (percent) => {
              if (typeof onProgress === 'function') {
                try { onProgress(percent); } catch (e) { /* 进度回调不应影响上传 */ }
              }
            };
            report(0);
            const step = () => {
              if (offset >= size) {
                diag('resume.upload finish ' + uploadId);
                return interviewRequest('POST', '/upload/finish', {
                  body: { uploadId: uploadId },
                  timeoutMs: TIMEOUT.resume,
                  timeoutLabel: '简历解析',
                  signal: signal,
                });
              }
              const end = Math.min(size, offset + chunkSize);
              const slice = typeof file.slice === 'function' ? file.slice(offset, end) : file;
              return readBlobBase64(slice).then((dataBase64) => interviewRequest('POST', '/upload/chunk', {
                body: { uploadId: uploadId, dataBase64: dataBase64 },
                timeoutMs: TIMEOUT.uploadChunk,
                timeoutLabel: '简历上传',
                signal: signal,
              })).then((sent) => {
                if (!sent.ok) {
                  diag('resume.upload chunk fail ' + JSON.stringify(sent).slice(0, 160));
                  return sent;
                }
                offset = end;
                report(Math.min(100, Math.round((offset / size) * 100)));
                return step();
              });
            };
            return step();
          });
        },

        job(sessionId, cwd, payload, signal) {
          return post('/job', {
            sessionId: sessionId,
            cwd: cwd,
            url: payload && payload.url ? payload.url : undefined,
            text: payload && payload.text ? payload.text : undefined,
          }, TIMEOUT.job, signal);
        },

        rounds(sessionId, cwd, rounds, signal) {
          return post('/rounds', { sessionId: sessionId, cwd: cwd, rounds: rounds }, TIMEOUT.rounds, signal);
        },

        plan(sessionId, cwd, rounds, top, signal) {
          return post('/plan', {
            sessionId: sessionId,
            cwd: cwd,
            rounds: rounds,
            top: typeof top === 'number' && Number.isFinite(top) ? Math.round(top) : undefined,
          }, TIMEOUT.plan, signal);
        },

        /** 停止生成：保留已生成题目，立刻返回（不等当前这题超时）。 */
        planStop(sessionId, cwd) {
          return post('/plan/stop', { sessionId: sessionId, cwd: cwd }, TIMEOUT.browserBridge);
        },

        start(sessionId, cwd, payload, signal) {
          return post('/start', {
            sessionId: sessionId,
            cwd: cwd,
            mode: payload && payload.mode ? payload.mode : 'all',
            n: payload && typeof payload.n === 'number' ? payload.n : undefined,
            rounds: payload && payload.rounds ? payload.rounds : undefined,
          }, TIMEOUT.start, signal);
        },

        answer(sessionId, cwd, payload, signal) {
          return post('/answer', {
            sessionId: sessionId,
            cwd: cwd,
            questionId: payload.questionId,
            text: payload.text,
            input: payload.input === 'voice' ? 'voice' : 'text',
          }, TIMEOUT.answer, signal);
        },

        /**
         * 一次提交本次面试的全部作答。
         * @param {string} sessionId - 会话标识。
         * @param {string|undefined} cwd - 工作目录。
         * @param {Record<string, string>} answers - 题目 id → 答案文本。
         * @param {AbortSignal} [signal] - 取消信号。
         * @returns {Promise<object>} 信封。
         */
        answerAll(sessionId, cwd, answers, signal) {
          return post('/answer/all', {
            sessionId: sessionId,
            cwd: cwd,
            answers: answers || {},
          }, TIMEOUT.answer, signal);
        },

        transcribe(sessionId, cwd, payload, signal) {
          return post('/transcribe', {
            sessionId: sessionId,
            cwd: cwd,
            audioBase64: payload.audioBase64,
            mime: payload.mime || 'audio/wav',
            language: payload.language || undefined,
          }, TIMEOUT.transcribe, signal);
        },

        report(sessionId, cwd, signal) {
          return post('/report', { sessionId: sessionId, cwd: cwd }, TIMEOUT.report, signal);
        },

        optimize(sessionId, cwd, signal) {
          return post('/optimize', { sessionId: sessionId, cwd: cwd }, TIMEOUT.optimize, signal);
        },

        /** 日志/下载直链，交给浏览器携带 cookie 打开。 */
        artifactUrl(sessionId, cwd, path) {
          return API_BASE + '/artifact' + buildQuery({ sessionId: sessionId, cwd: cwd, path: path });
        },

        openArtifact(sessionId, cwd, path) {
          const target = API_BASE + '/artifact' + buildQuery({ sessionId: sessionId, cwd: cwd, path: path });
          try {
            if (typeof window !== 'undefined' && typeof window.open === 'function') {
              const win = window.open(target, '_blank', 'noopener,noreferrer');
              if (win) return target;
            }
          } catch (e) { /* 被拦截时退回同页跳转 */ }
          try {
            if (typeof window !== 'undefined' && window.location) window.location.href = target;
          } catch (e) { /* 忽略 */ }
          return target;
        },

        /* 供冒烟测试直接验证上传会话的两种信封；界面本身用的是同一份实现。 */
        readUploadSession: readUploadSession,
      };
    }

    /** 读取文件为 base64（去掉 data URL 前缀）。 */
    function readFileBase64(file) {
      return new Promise((resolve, reject) => {
        try {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            const comma = result.indexOf(',');
            resolve(comma >= 0 ? result.slice(comma + 1) : result);
          };
          reader.onerror = () => reject(new Error('读取文件失败'));
          reader.readAsDataURL(file);
        } catch (err) {
          reject(err);
        }
      });
    }

    function guessMime(name) {
      const ext = fileExt(name);
      if (ext === 'pdf') return 'application/pdf';
      if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      if (ext === 'doc') return 'application/msword';
      if (ext === 'md' || ext === 'markdown') return 'text/markdown';
      return 'text/plain';
    }

    /** 把 File 变成 /resume 需要的载荷。 */
    function toResumePayload(file) {
      async function run() {
        const base64 = await readFileBase64(file);
        return {
          name: file.name,
          mime: file.type || guessMime(file.name),
          dataBase64: base64,
          size: file.size,
        };
      }
      return run();
    }

    /* ------------------------------------------------------------------ *
     * PCM 采集 → 16kHz / 16-bit / mono WAV
     * ------------------------------------------------------------------ */
    const WAV_SAMPLE_RATE = 16000;

    function floatToInt16(input) {
      const out = new Int16Array(input.length);
      for (let i = 0; i < input.length; i += 1) {
        let sample = input[i];
        if (sample > 1) sample = 1;
        else if (sample < -1) sample = -1;
        out[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
      }
      return out;
    }

    /** 线性重采样到 16k，足够本地 ASR 使用。 */
    function resampleTo16k(input, sourceRate) {
      if (!sourceRate || sourceRate === WAV_SAMPLE_RATE || !input.length) return input;
      const ratio = sourceRate / WAV_SAMPLE_RATE;
      const length = Math.max(1, Math.floor(input.length / ratio));
      const out = new Float32Array(length);
      for (let i = 0; i < length; i += 1) {
        const pos = i * ratio;
        const left = Math.floor(pos);
        const right = Math.min(left + 1, input.length - 1);
        const mix = pos - left;
        out[i] = input[left] * (1 - mix) + input[right] * mix;
      }
      return out;
    }

    function mergeFloat32(chunks) {
      let total = 0;
      for (let i = 0; i < chunks.length; i += 1) total += chunks[i].length;
      const merged = new Float32Array(total);
      let offset = 0;
      for (let i = 0; i < chunks.length; i += 1) {
        merged.set(chunks[i], offset);
        offset += chunks[i].length;
      }
      return merged;
    }

    function encodeWavBase64(samples, sampleRate) {
      const pcm = floatToInt16(samples);
      const dataBytes = pcm.length * 2;
      const buffer = new ArrayBuffer(44 + dataBytes);
      const view = new DataView(buffer);
      const writeString = (offset, text) => {
        for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
      };
      writeString(0, 'RIFF');
      view.setUint32(4, 36 + dataBytes, true);
      writeString(8, 'WAVE');
      writeString(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeString(36, 'data');
      view.setUint32(40, dataBytes, true);
      const bytes = new Uint8Array(buffer);
      bytes.set(new Uint8Array(pcm.buffer), 44);
      return arrayBufferToBase64(buffer);
    }

    function arrayBufferToBase64(buffer) {
      const bytes = new Uint8Array(buffer);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      try {
        return btoa(binary);
      } catch (e) {
        return '';
      }
    }

    function rmsLevel(samples) {
      if (!samples || !samples.length) return 0;
      let sum = 0;
      for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      return Math.min(1, rms * 4.2);
    }

    /**
     * 录音器：优先 WebAudio（ScriptProcessor 采集 PCM → WAV），
     * 环境不支持时退回 MediaRecorder（webm/opus）。
     */
    function createVoiceRecorder() {
      const state = {
        stream: null,
        context: null,
        source: null,
        processor: null,
        recorder: null,
        chunks: [],
        level: 0,
        mode: 'pcm',
        startedAt: 0,
        error: '',
      };

      function support() {
        const nav = typeof navigator !== 'undefined' ? navigator : null;
        const hasMedia = !!(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function');
        return {
          hasMedia,
          hasAudioContext: typeof (window.AudioContext || window.webkitAudioContext) === 'function',
          hasMediaRecorder: typeof window.MediaRecorder === 'function',
        };
      }

      function getLevel() {
        return state.level;
      }

      function reset() {
        state.chunks = [];
        state.level = 0;
        state.error = '';
      }

      function teardown() {
        try {
          if (state.processor) {
            state.processor.disconnect();
            state.processor.onaudioprocess = null;
          }
        } catch (e) { /* 忽略 */ }
        try { if (state.source) state.source.disconnect(); } catch (e) { /* 忽略 */ }
        try { if (state.context && state.context.state === 'running') state.context.close(); } catch (e) { /* 忽略 */ }
        try {
          if (state.stream) {
            const tracks = state.stream.getTracks();
            for (let i = 0; i < tracks.length; i += 1) tracks[i].stop();
          }
        } catch (e) { /* 忽略 */ }
        if (state.recorder) {
          try { state.recorder.stop(); } catch (e) { /* 忽略 */ }
        }
        state.stream = null;
        state.context = null;
        state.source = null;
        state.processor = null;
        state.recorder = null;
      }

      function startPcm(stream) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        const context = new Ctor();
        const source = context.createMediaStreamSource(stream);
        const node = context.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (event) => {
          const buffer = event.inputBuffer.getChannelData(0);
          state.chunks.push(new Float32Array(buffer));
          state.level = rmsLevel(buffer);
        };
        source.connect(node);
        // 部分浏览器需要连到目的地才会持续触发 onaudioprocess；音量近乎静音。
        node.connect(context.destination);
        state.context = context;
        state.source = source;
        state.processor = node;
        state.mode = 'pcm';
      }

      function startFallback(stream) {
        const options = {};
        try { options.mimeType = 'audio/webm;codecs=opus'; } catch (e) { /* 忽略 */ }
        const recorder = new window.MediaRecorder(stream, options);
        state.chunks = [];
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size) state.chunks.push(event.data);
        };
        recorder.start();
        state.recorder = recorder;
        state.mode = 'webm';
      }

      function start() {
        reset();
        const caps = support();
        if (!caps.hasMedia) {
          return Promise.reject(InterviewApiError('no_media', '当前环境不支持麦克风采集。', {}));
        }
        return navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }).then((stream) => {
          state.stream = stream;
          state.startedAt = Date.now();
          if (caps.hasAudioContext) {
            try {
              startPcm(stream);
              return { mode: 'pcm' };
            } catch (err) {
              state.error = err && err.message ? String(err.message) : 'AudioContext 初始化失败';
            }
          }
          if (caps.hasMediaRecorder) {
            startFallback(stream);
            return { mode: 'webm' };
          }
          teardown();
          throw InterviewApiError('no_recorder', '当前浏览器无法录制音频。', {});
        });
      }

      function stop() {
        const mode = state.mode;
        const sampleRate = state.context && state.context.sampleRate ? state.context.sampleRate : 48000;
        const startedAt = state.startedAt;

        if (mode === 'webm') {
          const recorder = state.recorder;
          const chunks = state.chunks;
          return new Promise((resolve) => {
            const finish = () => {
              const blob = new Blob(chunks, { type: 'audio/webm' });
              teardown();
              const reader = new FileReader();
              reader.onload = () => {
                const result = String(reader.result || '');
                const comma = result.indexOf(',');
                resolve({
                  audioBase64: comma >= 0 ? result.slice(comma + 1) : result,
                  mime: 'audio/webm',
                  sampleRate: 0,
                  seconds: Math.max(0.2, (Date.now() - startedAt) / 1000),
                  mode: 'webm',
                });
              };
              reader.onerror = () => resolve({ audioBase64: '', mime: 'audio/webm', sampleRate: 0, seconds: 0, mode: 'webm' });
              reader.readAsDataURL(blob);
            };
            try {
              if (recorder && recorder.state !== 'inactive') {
                recorder.onstop = finish;
                recorder.stop();
              } else {
                finish();
              }
            } catch (e) {
              finish();
            }
          });
        }

        const merged = mergeFloat32(state.chunks);
        teardown();
        const resampled = resampleTo16k(merged, sampleRate);
        const seconds = resampled.length / WAV_SAMPLE_RATE;
        const audioBase64 = resampled.length ? encodeWavBase64(resampled, WAV_SAMPLE_RATE) : '';
        return Promise.resolve({
          audioBase64: audioBase64,
          mime: 'audio/wav',
          sampleRate: WAV_SAMPLE_RATE,
          seconds: seconds,
          mode: 'pcm',
        });
      }

      function cancel() {
        teardown();
        reset();
      }

      return {
        support: support,
        start: start,
        stop: stop,
        cancel: cancel,
        getLevel: getLevel,
        mode: () => state.mode,
      };
    }
/* ---- 40-store.js ---- */
    /* ========================================================================
     * 状态层：reducer + hooks
     * ------------------------------------------------------------------------
     * 设计取舍：
     *  - 房间状态全部走 useReducer，乐观更新（选轮次、作答提交）先落本地再等宿主
     *    回包，宿主失败则通过 notice 明确告知且不做静默回滚。
     *  - 每个异步动作都经过 run()，统一维护 busy 标记与错误提示，避免面板里散落
     *    try/catch 造成 React 树崩溃。
     *  - 宿主返回的信封结构不完全一样（/state 带 state/files/progress/speech，
     *    其它动作可能直接回 state），normalizeEnvelope 负责抹平。
     * ====================================================================== */
    let noticeSeq = 0;

    function makeNotice(kind, text, code, hint, tag) {
      noticeSeq += 1;
      return {
        id: 'n' + noticeSeq,
        kind: kind === 'info' || kind === 'success' ? kind : 'error',
        text: String(text || ''),
        code: code ? String(code) : '',
        hint: hint || '',
        tag: tag ? String(tag) : '',
        at: Date.now(),
      };
    }

    function pushNotice(prev, notice) {
      if (!notice) return prev;
      // 房间顶部只保留最新一条，避免归档、模型切换等操作叠出多条横幅。
      return Object.assign({}, prev, { notices: [notice] });
    }

    /** 把宿主 / 网络错误转成 NoticeStack 可直接消费的条目（带本地化文案）。 */
    function noticeForError(error) {
      const info = errorInfo(error);
      const translate = typeof moduleT === 'function' ? moduleT : fallbackT;
      let text = '';
      const key = ERROR_KEYS[info.code];
      if (key) {
        const label = translate(key);
        if (label !== key) text = label;
      }
      if (!nonEmpty(text)) text = nonEmpty(info.message) ? info.message : translate('error.banner');
      return makeNotice('error', text, info.code, '');
    }

    /** 语音设置块：宿主默认关闭，只有用户显式启用并填齐配置时 ready 才为真。 */
    function normalizeSpeechSettings(raw) {
      if (!raw || typeof raw !== 'object') return null;
      return {
        enabled: raw.enabled === true,
        baseUrl: raw.baseUrl ? String(raw.baseUrl) : '',
        model: raw.model ? String(raw.model) : '',
        hasKey: raw.hasKey === true,
        keyHint: raw.keyHint ? String(raw.keyHint) : '',
        ready: raw.ready === true,
      };
    }

    function normalizeSpeech(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const available = raw.available === true ? true : raw.available === false ? false : undefined;
      const settings = normalizeSpeechSettings(raw.settings);
      return {
        available: available,
        hint: raw.hint ? String(raw.hint) : '',
        model: raw.model ? String(raw.model) : (settings ? settings.model : ''),
        language: raw.language ? String(raw.language) : '',
        providers: asArray(raw.providers),
        settings: settings,
        checkedAt: Date.now(),
      };
    }

    /** 插件配置块：两个数值 + 当前 DSH 环境是否允许在界面里保存。 */
    function normalizeRoomSettings(raw) {
      if (!raw || typeof raw !== 'object') return null;
      return {
        referenceMaxChars: toInt(raw.referenceMaxChars, 600),
        profileChars: toInt(raw.profileChars, 2000),
        configurable: raw.configurable === true,
      };
    }

    function looksLikeRoomState(value) {      if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
      if (typeof value.stage === 'string') return true;
      if (value.resume && (value.job || value.plan || value.rounds)) return true;
      return false;
    }

    /** 把任意动作返回信封归一为 { state, files, progress, speech, settings }。 */
    function normalizeEnvelope(envelope) {
      const out = { state: null, files: null, progress: null, speech: null, settings: null };
      if (!envelope || typeof envelope !== 'object') return out;
      const source = envelope.data && typeof envelope.data === 'object' && looksLikeRoomState(envelope.data) ? envelope.data : envelope;

      if (looksLikeRoomState(source.state)) out.state = source.state;
      else if (looksLikeRoomState(source)) out.state = source;

      if (source.files && typeof source.files === 'object') out.files = source.files;
      if (source.progress && typeof source.progress === 'object') out.progress = source.progress;
      if (source.versionInfo && typeof source.versionInfo === 'object') out.versionInfo = source.versionInfo;
      if (source.settings && typeof source.settings === 'object') out.settings = normalizeRoomSettings(source.settings);

      if (source.speech && typeof source.speech === 'object') out.speech = normalizeSpeech(source.speech);
      else if (source.available !== undefined || source.hint !== undefined) out.speech = normalizeSpeech(source);

      return out;
    }

    // 这些步骤失败时由对应面板弹窗承接（带重试），顶部通知条不再重复播报。
    const STEP_ERROR_KEYS = ['job', 'plan', 'report', 'optimize', 'answer'];

    const INITIAL_ROOM_STATE = {
      sessionId: '',
      cwd: '',
      status: 'idle', // idle | loading | ready | error
      state: null,
      files: null,
      progress: null,
      speech: null,
      settings: null,
      error: null,
      busy: '',
      busyAt: 0,
      notices: [],
      stepErrors: {},
      models: null,
      modelCurrent: null,
      modelsError: '',
      // /plan 回传的 modelUsed，用于在轮次面板核对“出题模型”是否真的换了。
      planModel: null,
      archives: null,
      archivesError: '',
      loadedAt: 0,
    };

    function createInitialRoomState(sessionId, cwd) {
      return Object.assign({}, INITIAL_ROOM_STATE, { sessionId: sessionId || '', cwd: cwd || '' });
    }

    function mergeRoomState(prev, incoming) {
      if (!incoming) return prev;
      // 保留本地乐观写入但宿主尚未返回的作答，防止刷新把用户刚提交的内容抹掉
      const base = prev || incoming;
      const next = Object.assign({}, base, incoming);
      if (prev && prev.answers && incoming.answers) {
        next.answers = Object.assign({}, prev.answers, incoming.answers);
      }
      return next;
    }

    function matchesSession(current, sessionId, cwd) {
      return !!current && current.sessionId === sessionId && current.cwd === cwd;
    }

    function dispatchForSession(dispatch, sessionRef, sessionId, cwd, action) {
      if (!action) return false;
      if (action.type !== 'session:set' && !matchesSession(sessionRef && sessionRef.current, sessionId, cwd)) return false;
      dispatch(action);
      return true;
    }

    function sessionScopedStore(current, sessionId, cwd) {
      if (matchesSession(current, sessionId, cwd)) return current;
      return Object.assign({}, current || {}, {
        sessionId: sessionId || '',
        cwd: cwd || '',
        status: 'idle',
        state: null,
        files: null,
        progress: null,
        speech: null,
        settings: null,
        error: null,
        versionInfo: null,
        modelsError: '',
        notices: [],
        busy: '',
        busyAt: 0,
        uploadPercent: 0,
        stepErrors: {},
        planModel: null,
        archives: null,
        archivesError: '',
        loadedAt: 0,
      });
    }

    function interviewRoomReducer(prev, action) {
      const act = action || {};
      switch (act.type) {
        case 'session:set': {
          const sessionId = act.sessionId || '';
          const cwd = act.cwd || '';
          if (sessionId === prev.sessionId && cwd === prev.cwd) return prev;
          return Object.assign({}, prev, {
            sessionId: sessionId,
            cwd: cwd,
            status: 'idle',
            state: null,
            files: null,
            progress: null,
            speech: null,
            settings: null,
            error: null,
            versionInfo: null,
            modelsError: '',
            notices: [],
            busy: '',
            busyAt: 0,
            uploadPercent: 0,
            stepErrors: {},
            planModel: null,
            archives: null,
            archivesError: '',
            loadedAt: 0,
          });
        }
        case 'load:start':
          return Object.assign({}, prev, {
            status: prev.state ? 'ready' : 'loading',
            error: null,
          });
        case 'load:ok': {
          const speech = act.speech || prev.speech;
          // 步骤回退/还原时宿主回传的是完整快照，必须整体覆盖，
          // 否则 mergeRoomState 会把上一轮的作答“救”回来。
          const state = act.replace ? (act.state || prev.state) : mergeRoomState(prev.state, act.state);
          return Object.assign({}, prev, {
            status: 'ready',
            state: state,
            files: act.files || prev.files,
            progress: act.progress || prev.progress,
            versionInfo: act.versionInfo || prev.versionInfo,
            speech: speech,
            settings: act.settings || prev.settings,
            error: null,
            loadedAt: Date.now(),
          });
        }
        case 'load:err':
          return Object.assign({}, prev, {
            status: prev.state ? 'ready' : 'error',
            error: act.error || null,
          });
        case 'busy':
          return Object.assign({}, prev, {
            busy: act.key || '',
            busyAt: act.key ? (prev.busyAt || Date.now()) : 0,
            uploadPercent: act.key === prev.busy ? prev.uploadPercent : 0,
          });
        case 'upload:progress':
          return Object.assign({}, prev, { uploadPercent: Math.max(0, Math.min(100, toInt(act.percent, 0))) });
        case 'notice':
          return pushNotice(prev, act.notice);
        case 'notice:dismiss': {
          const rest = (prev.notices || []).filter((item) => item.id !== act.id);
          return Object.assign({}, prev, { notices: rest });
        }
        case 'speech':
          return Object.assign({}, prev, { speech: act.speech || prev.speech });
        case 'settings':
          return Object.assign({}, prev, { settings: act.settings || prev.settings });
        case 'rounds:optimistic':
          return Object.assign({}, prev, {
            state: Object.assign({}, prev.state || {}, { rounds: act.rounds || [] }),
          });
        case 'answer:optimistic': {
          const state = prev.state || {};
          const answers = Object.assign({}, state.answers || {});
          const prevAnswer = answers[act.questionId] || {};
          answers[act.questionId] = Object.assign({}, prevAnswer, {
            text: act.text,
            at: Date.now(),
            input: act.input || 'text',
            pending: true,
          });
          return Object.assign({}, prev, { state: Object.assign({}, state, { answers: answers }) });
        }
        case 'answer:ok': {
          const state = prev.state || {};
          const answers = Object.assign({}, state.answers || {});
          const prevAnswer = answers[act.questionId] || {};
          answers[act.questionId] = Object.assign({}, prevAnswer, {
            text: act.text != null ? act.text : prevAnswer.text,
            input: act.input || prevAnswer.input || 'text',
            at: prevAnswer.at || Date.now(),
            pending: false,
            score: act.score || prevAnswer.score,
          });
          return Object.assign({}, prev, { state: Object.assign({}, state, { answers: answers }) });
        }
        case 'answer:err': {
          const state = prev.state || {};
          const answers = Object.assign({}, state.answers || {});
          const prevAnswer = answers[act.questionId];
          if (prevAnswer) answers[act.questionId] = Object.assign({}, prevAnswer, { pending: false, failed: true });
          return Object.assign({}, prev, { state: Object.assign({}, state, { answers: answers }) });
        }
        case 'step:error': {
          const key = String(act.key || '');
          if (!key) return prev;
          const info = act.error || {};
          const stepErrors = Object.assign({}, prev.stepErrors || {});
          stepErrors[key] = {
            code: info.code ? String(info.code) : '',
            message: info.message ? String(info.message) : '',
            at: Date.now(),
          };
          return Object.assign({}, prev, { stepErrors: stepErrors });
        }
        case 'step:clear': {
          const key = String(act.key || '');
          if (!key || !prev.stepErrors || !prev.stepErrors[key]) return prev;
          const stepErrors = Object.assign({}, prev.stepErrors);
          delete stepErrors[key];
          return Object.assign({}, prev, { stepErrors: stepErrors });
        }
        case 'models:ok':
          return Object.assign({}, prev, {
            models: act.models || prev.models || null,
            modelCurrent: act.current || prev.modelCurrent || null,
            modelsError: '',
          });
        case 'plan:model':
          return Object.assign({}, prev, { planModel: act.modelUsed || null });
        case 'models:err':
          return Object.assign({}, prev, {
            modelsError: act.message ? String(act.message) : 'models_failed',
          });
        case 'patch:state':
          if (!act.patch || typeof act.patch !== 'object') return prev;
          return Object.assign({}, prev, { state: mergeRoomState(prev.state, act.patch) });
        case 'archives:ok':
          return Object.assign({}, prev, {
            archives: asArray(act.archives),
            archivesError: '',
          });
        case 'archives:err':
          return Object.assign({}, prev, {
            archivesError: act.message ? String(act.message) : 'archives_failed',
          });
        default:
          return prev;
      }
    }

    function resolveCwd(props) {
      if (!props) return '';
      const direct = props.cwd || props.workingDirectory || props.projectPath || props.projectRoot;
      if (typeof direct === 'string' && direct) return direct;
      const session = props.session || props.sessionState || {};
      if (session && typeof session.cwd === 'string' && session.cwd) return session.cwd;
      if (session && session.meta && typeof session.meta.cwd === 'string') return session.meta.cwd;
      const conversation = props.conversation || {};
      if (typeof conversation.cwd === 'string' && conversation.cwd) return conversation.cwd;
      return '';
    }

    /**
     * 房间 store hook。返回 { store, api, actions }。
     * 组件只消费 actions，不直接碰 api，方便测试时替换。
     */
    function useInterviewRoom(props) {
      const sessionId = resolveSessionId(props) || '';
      // 工作目录没有直接透传时，尝试用宿主的 cwd projection 兜底。
      // useProjection 是 hook，必须无条件在顶层调用，不能塞进 resolveCwd 里。
      let projectedCwd = '';
      if (typeof props.useProjection === 'function') {
        try {
          projectedCwd = projectionId(props.useProjection('cwd'), 0);
        } catch (err) {
          projectedCwd = '';
        }
      }
      const cwd = resolveCwd(props) || projectedCwd;
      const api = React.useMemo(() => createInterviewApi(), []);
      const [store, dispatchRaw] = React.useReducer(interviewRoomReducer, undefined, () => createInitialRoomState(sessionId, cwd));
      const abortRef = React.useRef(null);
      const sessionRef = React.useRef({ sessionId: sessionId, cwd: cwd });
      // 同步记录最新作用域：旧请求在新会话切换后返回时，不能污染新会话状态。
      sessionRef.current = { sessionId: sessionId, cwd: cwd };
      const dispatch = React.useCallback((action) => {
        dispatchForSession(dispatchRaw, sessionRef, sessionId, cwd, action);
      }, [dispatchRaw, sessionId, cwd]);

      React.useEffect(() => {
        dispatch({ type: 'session:set', sessionId: sessionId, cwd: cwd });
      }, [sessionId, cwd, dispatch]);

      const load = React.useCallback((options) => {
        if (!sessionId) return Promise.resolve(null);
        const opts = options || {};
        if (abortRef.current) {
          try { abortRef.current.abort(); } catch (err) { /* 忽略 */ }
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        abortRef.current = controller;
        const signal = controller ? controller.signal : undefined;

        dispatch({ type: 'load:start' });
        return api.state(sessionId, cwd, signal).then((envelope) => {
          const norm = normalizeEnvelope(envelope);
          let speech = norm.speech;
          if (!speech && envelope && envelope.speech) speech = normalizeSpeech(envelope.speech);
          dispatch({ type: 'load:ok', state: norm.state, files: norm.files, progress: norm.progress, versionInfo: norm.versionInfo, speech: speech, settings: norm.settings });
          return envelope;
        }).catch((err) => {
          if (err && err.code === 'aborted') return null;
          dispatch({ type: 'load:err', error: errorInfo(err) });
          if (opts.notify !== false) dispatch({ type: 'notice', notice: noticeForError(err) });
          return null;
        });
      }, [api, sessionId, cwd]);

      const mutate = React.useCallback((key, call, options) => {
        const opts = options || {};
        if (!sessionId) {
          dispatch({ type: 'notice', notice: makeNotice('error', '未能解析当前会话，请从会话内重新打开面试直通室。', 'no_session') });
          return Promise.resolve(null);
        }
        dispatch({ type: 'busy', key: key });
        if (opts.optimistic) dispatch(opts.optimistic);

        /*
         * 出题 / 优化可能跑几十秒到几分钟：这两个动作期间轮询宿主状态，
         * 把 state.task 里的“第几轮第几题 / 第几段”实时显示出来。
         */
        let pollTimer = null;
        if ((key === 'plan' || key === 'optimize' || key === 'job' || key === 'report') && typeof setInterval === 'function') {
          pollTimer = setInterval(() => {
            api.state(sessionId, cwd).then((envelope) => {
              const snapshot = normalizeEnvelope(envelope);
              const next = snapshot.state;
              if (!next) return;
              const patch = { task: next.task || null };
              /* 出题时把已生成的题目也同步过来，用户能边等边看到题目在增加。 */
              if (key === 'plan' && next.plan && Array.isArray(next.plan.questions)) patch.plan = next.plan;
              dispatch({ type: 'patch:state', patch: patch });
            }).catch(() => { /* 轮询失败静默，主请求仍在进行 */ });
          }, 1200);
        }
        const stopPoll = () => {
          if (pollTimer !== null) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };

        return Promise.resolve().then(() => call(sessionId, cwd)).then((envelope) => {
          stopPoll();
          const norm = normalizeEnvelope(envelope);
          if (opts.answer) {
            const score = extractAnswerScore(envelope, opts.answer.questionId);
            dispatch({
              type: 'answer:ok',
              questionId: opts.answer.questionId,
              text: opts.answer.text,
              input: opts.answer.input,
              score: score,
            });
          }
          if (norm.state) {
            dispatch({
              type: 'load:ok',
              state: norm.state,
              files: norm.files,
              progress: norm.progress,
              speech: norm.speech, versionInfo: norm.versionInfo,
            });
          } else if (norm.speech) {
            dispatch({ type: 'speech', speech: norm.speech });
          }
          // 宿主若只回业务字段（如 /optimize 只回 optimized），也要让界面收敛到完成态。
          if (key === 'optimize' && envelope && envelope.optimized && !(norm.state && norm.state.optimized)) {
            dispatch({ type: 'patch:state', patch: { optimized: envelope.optimized } });
          }
          if (envelope && envelope.stage && !norm.state) {
            dispatch({ type: 'patch:state', patch: { stage: envelope.stage } });
          }
          dispatch({ type: 'busy', key: '' });
          if (STEP_ERROR_KEYS.indexOf(key) >= 0) dispatch({ type: 'step:clear', key: key });
          return envelope;
        }).catch((err) => {
          stopPoll();
          if (err && err.code === 'aborted') {
            dispatch({ type: 'busy', key: '' });
            return null;
          }
          if (opts.answer) dispatch({ type: 'answer:err', questionId: opts.answer.questionId });
          // 步骤级失败交给面板内弹窗（带重试），避免与顶部通知重复。
          if (STEP_ERROR_KEYS.indexOf(key) >= 0) {
            dispatch({ type: 'step:error', key: key, error: errorInfo(err) });
          } else {
            dispatch({ type: 'notice', notice: noticeForError(err) });
          }
          dispatch({ type: 'busy', key: '' });
          return null;
        });
      }, [api, sessionId, cwd]);

      const actions = React.useMemo(() => {
        // 用 self 互相引用兄弟 action（selectModel → loadModels、regeneratePlan → resetStep）。
        const self = {
          refresh: () => load({ notify: false }),
          browserBridgePairing: (platform) => api.browserBridgePairing(sessionId, cwd, platform),
          browserBridgeStatus: (targetSessionId, targetCwd, signal) => api.browserBridgeStatus(targetSessionId || sessionId, targetCwd || cwd, signal),
          browserBridgeRevoke: (targetSessionId, targetCwd, signal) => api.browserBridgeRevoke(targetSessionId || sessionId, targetCwd || cwd, signal),
          dismissNotice: (id) => dispatch({ type: 'notice:dismiss', id: id }),

          /** 关闭某个步骤的错误弹窗。 */
          dismissStepError: (key) => dispatch({ type: 'step:clear', key: key }),

          /** 读取可选模型列表；失败只记录在 store.modelsError，不弹顶部通知。 */
          loadModels: () => {
            if (!sessionId) return Promise.resolve(null);
            dispatch({ type: 'busy', key: 'models' });
            return api.models(sessionId, cwd).then((envelope) => {
              const current = envelope && envelope.current ? envelope.current : null;
              const models = {
                current: current,
                providers: asArray(envelope && envelope.providers),
              };
              dispatch({ type: 'models:ok', current: current, models: models });
              dispatch({ type: 'busy', key: '' });
              return models;
            }).catch((err) => {
              dispatch({ type: 'models:err', message: errorInfo(err).message || '' });
              dispatch({ type: 'busy', key: '' });
              return null;
            });
          },

          /** 切换当前会话使用的模型。 */
          selectModel: (payload) => {
            const provider = payload && payload.provider ? String(payload.provider) : '';
            const model = payload && payload.model ? String(payload.model) : '';
            if (!sessionId || !provider || !model) return Promise.resolve(null);
            dispatch({ type: 'busy', key: 'model' });
            return api.setModel(sessionId, cwd, { provider: provider, model: model }).then((envelope) => {
              const current = envelope && envelope.current ? envelope.current : { provider: provider, model: model };
              dispatch({ type: 'models:ok', current: current });
              const short = model.split('/').pop() || model;
              const say = moduleT || fallbackT;
              dispatch({ type: 'notice', notice: makeNotice('info', interpolate(say('model.updated'), { model: short }), '', '', 'model') });
              // 宿主现在会校验并回传真正生效的 current：再拉一次清单，胶囊立刻对齐服务端。
              return self.loadModels().then((models) => {
                dispatch({ type: 'busy', key: '' });
                return (models && models.current) || current;
              });
            }).catch((err) => {
              dispatch({ type: 'models:err', message: errorInfo(err).message || '' });
              dispatch({ type: 'busy', key: '' });
              return null;
            });
          },

          uploadResume: (file) => {
            if (!file) return Promise.resolve(null);
            if (file.size > MAX_FILE_BYTES) {
              dispatch({ type: 'notice', notice: makeNotice('error', '文件超过 25MB 上限，请压缩后重试。', 'file_too_large') });
              return Promise.resolve(null);
            }
            const ext = fileExt(file.name);
            if (RESUME_EXTS.indexOf(ext) < 0) {
              dispatch({ type: 'notice', notice: makeNotice('error', '仅支持 PDF / Word / TXT / Markdown 简历。', 'bad_ext') });
              return Promise.resolve(null);
            }
            /* 分片上传：每个请求 1MB，避免大请求体把渲染进程卡死，并回报真实进度。 */
            return mutate('resume', (sid, dir) => api.uploadResumeFile(sid, dir, file, (percent) => {
              dispatch({ type: 'upload:progress', percent: percent });
            }));
          },

          analyzeJob: (payload) => {
            const url = payload && payload.url ? String(payload.url).trim() : '';
            const text = payload && payload.text ? String(payload.text).trim() : '';
            if (!url && !text) {
              dispatch({ type: 'notice', notice: makeNotice('error', '请粘贴岗位链接，或直接粘贴 JD 文本。', 'job_empty') });
              return Promise.resolve(null);
            }
            return mutate('job', (sid, dir) => api.job(sid, dir, { url: url || undefined, text: text || undefined }));
          },

          saveRounds: (rounds) => {
            const list = asArray(rounds).map((n) => toInt(n, 0)).filter((n) => n >= 1 && n <= 3);
            if (!list.length) {
              dispatch({ type: 'notice', notice: makeNotice('error', '请至少选择一个面试轮次。', 'rounds_empty') });
              return Promise.resolve(null);
            }
            return mutate('rounds', (sid, dir) => api.rounds(sid, dir, list), {
              optimistic: { type: 'rounds:optimistic', rounds: list },
            });
          },

          /**
           * 回退单个步骤：resume|job|rounds|report|optimize。
           * 宿主回传完整快照（state/files/progress/speech），直接 load:ok 覆盖，
           * 不再重复拉 /state；随后清掉该步骤的失败弹窗。
           */
          resetStep: (step) => {
            const key = String(step || '').trim();
            if (!sessionId || !key) return Promise.resolve(null);
            dispatch({ type: 'busy', key: 'reset-step' });
            return api.resetStep(sessionId, cwd, key).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              if (norm.state) {
                dispatch({
                  type: 'load:ok',
                  state: norm.state,
                  files: norm.files || null,
                  progress: norm.progress || null,
                  speech: norm.speech, versionInfo: norm.versionInfo,
                  replace: true,
                });
              }
              dispatch({ type: 'step:clear', key: 'job' });
              dispatch({ type: 'step:clear', key: 'plan' });
              dispatch({ type: 'step:clear', key: 'report' });
              dispatch({ type: 'step:clear', key: 'optimize' });
              dispatch({ type: 'step:clear', key: 'answer' });
              // 题目被清空后，「出题模型」也必须跟着消失。
              if (key === 'rounds') dispatch({ type: 'plan:model', modelUsed: null });
              dispatch({ type: 'busy', key: '' });
              return norm;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          generatePlan: (rounds, top) => {
            const list = asArray(rounds).map((n) => toInt(n, 0)).filter((n) => n >= 1 && n <= 3);
            const topValue = top === null || top === undefined ? undefined : toInt(top, 0);
            return mutate('plan', (sid, dir) => api.plan(sid, dir, list.length ? list : undefined, topValue)).then((envelope) => {
              // 记下真正出题用的模型，轮次面板据此显示「出题模型：…」。
              if (envelope && envelope.modelUsed) {
                dispatch({ type: 'plan:model', modelUsed: envelope.modelUsed });
              }
              // 部分轮次失败但已有题目：不报错，只提示可以补齐。
              const failed = envelope && Array.isArray(envelope.failedRounds) ? envelope.failedRounds : [];
              if (failed.length) {
                const say = moduleT || fallbackT;
                dispatch({
                  type: 'notice',
                  notice: makeNotice('info', say('plan.partial').replace('{rounds}', failed.map((n) => '第 ' + n + ' 轮').join('、')), 'PLAN/PARTIAL'),
                });
              }
              return envelope;
            });
          },

          /** 重新生成题目：先回退 rounds（清题目/作答/报告/优化稿），再保存轮次并重新出题。 */
          regeneratePlan: (rounds, top) => {
            const list = asArray(rounds).map((n) => toInt(n, 0)).filter((n) => n >= 1 && n <= 3);
            return self.resetStep('rounds').then((result) => {
              if (!result) return null;
              return api.rounds(sessionId, cwd, list).then((envelope) => {
                const norm = normalizeEnvelope(envelope);
                if (norm.state) {
                  dispatch({
                    type: 'load:ok',
                    state: norm.state,
                    files: norm.files || null,
                    progress: norm.progress || null,
                    speech: norm.speech, versionInfo: norm.versionInfo,
                    replace: true,
                  });
                }
                return self.generatePlan(list, top);
              }).catch((err) => {
                dispatch({ type: 'notice', notice: noticeForError(err) });
                return null;
              });
            });
          },

          /** 停止正在进行的出题：立即返回，已生成的题目保留。 */
          stopPlan: () => api.planStop(sessionId, cwd).catch((err) => {
            dispatch({ type: 'notice', notice: noticeForError(err) });
            return null;
          }),

          startInterview: (payload) => mutate('start', (sid, dir) => api.start(sid, dir, payload || { mode: 'all' })),

          submitAnswer: (payload) => {
            const data = payload || {};
            const questionId = data.questionId;
            const text = String(data.text || '');
            if (!questionId) return Promise.resolve(null);
            if (!text.trim()) {
              dispatch({ type: 'notice', notice: makeNotice('error', '答案还是空的，写几句再提交吧。', 'answer_empty') });
              return Promise.resolve(null);
            }
            return mutate('answer', (sid, dir) => api.answer(sid, dir, {
              questionId: questionId,
              text: text,
              input: data.input === 'voice' ? 'voice' : 'text',
            }), {
              answer: { questionId: questionId, text: text, input: data.input === 'voice' ? 'voice' : 'text' },
              optimistic: { type: 'answer:optimistic', questionId: questionId, text: text, input: data.input || 'text' },
            });
          },

          /**
           * 全部提交：把界面上所有非空作答一次性交给宿主逐题评分。
           * 逐题提交容易漏题——只点最后一题的「提交」，前面的答案就停在草稿里，报告按未作答算。
           * @param {{ answers?: Record<string, string> }} payload - 题目 id → 答案文本。
           * @returns {Promise<object>} 宿主结果。
           */
          submitAllAnswers: (payload) => {
            const raw = payload && payload.answers && typeof payload.answers === 'object' ? payload.answers : {};
            const answers = {};
            Object.keys(raw).forEach((id) => {
              const text = String(raw[id] || '').trim();
              if (text !== '') answers[id] = text;
            });
            const ids = Object.keys(answers);
            if (ids.length === 0) {
              dispatch({ type: 'notice', notice: makeNotice('error', '还没有任何作答内容，先写几题再全部提交。', 'answer_empty') });
              return Promise.resolve(null);
            }
            ids.forEach((id) => {
              dispatch({ type: 'answer:optimistic', questionId: id, text: answers[id], input: 'text' });
            });
            return mutate('answer', (sid, dir) => api.answerAll(sid, dir, answers)).then((result) => {
              if (result === null || result === undefined) return result;
              const scored = Array.isArray(result.scored) ? result.scored.length : 0;
              const failed = Array.isArray(result.failed) ? result.failed : [];
              const skipped = Array.isArray(result.skipped) ? result.skipped.length : 0;
              const extra = failed.length > 0
                ? `，${failed.length} 题评分失败（${failed[0].message}）`
                : '';
              dispatch({
                type: 'notice',
                notice: makeNotice('success',
                  `已批量评分 ${scored} 题${skipped > 0 ? `，跳过 ${skipped} 题未作答` : ''}${extra}。`,
                  'answer_all'),
              });
              return result;
            });
          },

          generateReport: () => mutate('report', (sid, dir) => api.report(sid, dir)),
          optimize: () => mutate('optimize', (sid, dir) => api.optimize(sid, dir)),

          transcribe: (recording) => {
            if (!recording || !recording.audioBase64) {
              dispatch({ type: 'notice', notice: makeNotice('error', '没有录到声音，请靠近麦克风重试。', 'audio_empty') });
              return Promise.resolve(null);
            }
            return mutate('transcribe', (sid, dir) => api.transcribe(sid, dir, {
              audioBase64: recording.audioBase64,
              mime: recording.mime,
              language: 'zh',
            }));
          },

          probeSpeech: () => {
            dispatch({ type: 'busy', key: 'speech' });
            return api.speech(sessionId, cwd).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              const speech = norm.speech || (envelope && envelope.speech ? normalizeSpeech(envelope.speech) : null);
              if (speech) dispatch({ type: 'speech', speech: speech });
              dispatch({ type: 'busy', key: '' });
              return speech;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              // 探测失败不等于不可用，交给界面保持“可尝试”状态并提示
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          /**
           * 保存插件配置（参考答案上限 / 画像字数）。
           * 宿主写入 profile 的配置层后会重启插件，因此这里只负责提交与就地刷新；
           * 始终 resolve 成 { ok, message }，方便卡片内联展示。
           */
          saveSettings: (next) => {
            if (!sessionId) {
              dispatch({ type: 'notice', notice: makeNotice('error', '未能解析当前会话，请从会话内重新打开面试直通室。', 'no_session') });
              return Promise.resolve({ ok: false, message: '' });
            }
            const say = moduleT || fallbackT;
            dispatch({ type: 'busy', key: 'settings-save' });
            return api.settingsSave(sessionId, cwd, next).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              if (norm.settings) dispatch({ type: 'settings', settings: norm.settings });
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: makeNotice('info', say('rounds.settingsSaved'), 'settings_saved', '') });
              return { ok: true, message: say('rounds.settingsSaved') };
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              const info = errorInfo(err);
              // 保存成功后宿主会重启插件，请求可能被重启掐断：这种“网络层失败”按已保存处理。
              if (info.code === 'network' || info.code === 'timeout') {
                return { ok: true, message: say('rounds.settingsSaved') };
              }
              let message = nonEmpty(info.message) ? String(info.message) : '';
              const key = ERROR_KEYS[info.code];
              if (key) {
                const label = say(key);
                if (label !== key) message = label;
              }
              return { ok: false, message: message || say('rounds.settingsSaveFail') };
            });
          },

          /**
           * 保存语音设置（用户自助配置，默认关闭）。
           * 成功后就地更新 speech 块并重拉一次房间状态，让麦克风可用性立刻生效；
           * 始终 resolve 成 { ok, message }，方便弹窗内联展示而不用理解宿主错误码。
           */
          saveSpeechSettings: (settings) => {
            if (!sessionId) {
              dispatch({ type: 'notice', notice: makeNotice('error', '未能解析当前会话，请从会话内重新打开面试直通室。', 'no_session') });
              return Promise.resolve({ ok: false, message: '' });
            }
            const say = moduleT || fallbackT;
            dispatch({ type: 'busy', key: 'speech-config' });
            return api.speechConfig(sessionId, cwd, settings).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              const speech = norm.speech || (envelope && envelope.speech ? normalizeSpeech(envelope.speech) : null);
              if (speech) dispatch({ type: 'speech', speech: speech });
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: makeNotice('info', say('speech.saved'), 'speech_saved', '') });
              // 宿主已经回了新 settings，但再拉一次 /state 才能同步 available/hint。
              return load({ notify: false }).then(() => ({ ok: true, message: say('speech.saved') }));
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              const info = errorInfo(err);
              let message = nonEmpty(info.message) ? String(info.message) : '';
              const key = ERROR_KEYS[info.code];
              if (key) {
                const label = say(key);
                if (label !== key) message = label;
              }
              return { ok: false, message: message || say('speech.saveFail') };
            });
          },

          /**
           * 测试语音连接。宿主的失败也是 HTTP 200 + result.ok=false，
           * 这里统一归一为 { ok, message, models, modelAvailable }。
           */
          testSpeechSettings: (settings) => {
            return api.speechTest(sessionId, cwd, settings).then((envelope) => {
              const result = envelope && envelope.result && typeof envelope.result === 'object' ? envelope.result : (envelope || {});
              return {
                ok: result.ok === true,
                message: nonEmpty(result.message) ? String(result.message) : '',
                models: asArray(result.models),
                modelAvailable: result.modelAvailable === true,
              };
            }).catch((err) => {
              const info = errorInfo(err);
              return {
                ok: false,
                message: nonEmpty(info.message) ? String(info.message) : '',
                models: [],
                modelAvailable: false,
              };
            });
          },

          openArtifact: (relativePath) => api.openArtifact(sessionId, cwd, relativePath),
          artifactUrl: (relativePath) => api.artifactUrl(sessionId, cwd, relativePath),

          /** 一键还原：清空当前会话的房间数据，回到全新状态。 */
          reset: () => {
            dispatch({ type: 'busy', key: 'reset' });
            return api.reset(sessionId, cwd).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              if (norm.state) {
                dispatch({ type: 'load:ok', state: norm.state, files: norm.files || null, progress: norm.progress || null, speech: norm.speech, versionInfo: norm.versionInfo, replace: true });
              } else {
                dispatch({ type: 'load:start' });
              }
              dispatch({ type: 'step:clear', key: 'job' });
              dispatch({ type: 'step:clear', key: 'plan' });
              dispatch({ type: 'step:clear', key: 'report' });
              dispatch({ type: 'step:clear', key: 'optimize' });
              dispatch({ type: 'step:clear', key: 'answer' });
              dispatch({ type: 'plan:model', modelUsed: null });
              dispatch({ type: 'busy', key: '' });
              // 宿主没回 state 时主动再拉一次，避免界面停在“加载中”。
              return norm.state ? envelope : load({ notify: false });
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          /** 拉取当前会话的历史归档列表。 */
          loadArchives: () => {
            dispatch({ type: 'busy', key: 'archives' });
            return api.archives(sessionId, cwd).then((envelope) => {
              dispatch({ type: 'archives:ok', archives: envelope && envelope.archives });
              dispatch({ type: 'busy', key: '' });
              return asArray(envelope && envelope.archives);
            }).catch((err) => {
              dispatch({ type: 'archives:err', message: errorInfo(err).message });
              dispatch({ type: 'busy', key: '' });
              return null;
            });
          },

          /** 把当前成果保存为一条归档。 */
          createArchive: () => {
            dispatch({ type: 'busy', key: 'archive' });
            return api.archive(sessionId, cwd).then((envelope) => {
              const archive = envelope && envelope.archive ? envelope.archive : null;
              dispatch({ type: 'busy', key: '' });
              if (archive) {
                dispatch({ type: 'notice', notice: makeNotice('info', '已归档：' + (archive.name || archive.id || ''), 'archived', '') });
              }
              return archive;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          /** 读取一条归档的完整快照（含 state/files），不写入房间 store。 */
          fetchArchive: (id) => {
            dispatch({ type: 'busy', key: 'archive-detail' });
            return api.archiveGet(sessionId, cwd, id).then((envelope) => {
              dispatch({ type: 'busy', key: '' });
              return envelope && envelope.archive ? envelope.archive : null;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },
          /** 删除一条归档，成功后就地刷新列表。 */
          removeArchive: (id) => {
            const target = String(id || '');
            if (!target) return Promise.resolve(false);
            dispatch({ type: 'busy', key: 'archive-delete' });
            return api.archiveDelete(sessionId, cwd, target).then((envelope) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: makeNotice('info', '已删除归档：' + target, 'archiveDeleted', '') });
              return true;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return false;
            }).then((ok) => {
              /* 宿主只回删除结果，列表再拉一次，保证与磁盘一致。 */
              self.loadArchives();
              return ok;
            });
          },
          /**
           * 导出浏览器扩展：宿主复制一份到会话目录并回传 zip 的 base64。
           * 界面拿到结果后自己决定"下载 zip"还是"显示路径"。
           * @returns {Promise<object|null>} 信封 { path, files, zipBase64, zipName }。
           */
          exportExtension: () => {
            dispatch({ type: 'busy', key: 'extension' });
            return api.exportExtension(sessionId, cwd).then((envelope) => {
              dispatch({ type: 'busy', key: '' });
              return envelope && envelope.path ? envelope : null;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },
        };
        return self;
      }, [api, sessionId, cwd, load, mutate]);

      React.useEffect(() => {
        if (sessionId) load({ notify: false });
        return () => {
          if (abortRef.current) {
            try { abortRef.current.abort(); } catch (err) { /* 忽略 */ }
          }
        };
      }, [sessionId, load]);

      return { store: store, api: api, actions: actions, sessionId: sessionId, cwd: cwd, dispatch: dispatch };
    }

    /** /answer 的返回可能是 {score} / {answer:{score}} / {feedback}，逐个兜住。 */
    function extractAnswerScore(envelope, questionId) {
      if (!envelope || typeof envelope !== 'object') return null;
      const direct = envelope.score || envelope.feedback || envelope.evaluation;
      if (direct && typeof direct === 'object') return direct;
      if (envelope.answer && typeof envelope.answer === 'object') {
        const inner = envelope.answer.score || envelope.answer.feedback || envelope.answer.evaluation;
        if (inner && typeof inner === 'object') return inner;
        if (envelope.answer.total !== undefined) return envelope.answer;
      }
      const state = envelope.state;
      if (looksLikeRoomState(state) && state.answers && state.answers[questionId]) {
        return state.answers[questionId].score || null;
      }
      return null;
    }
/* ---- 50-primitives.js ---- */
    /* ========================================================================
     * 基础组件
     * ====================================================================== */
    const IR_ICON_PATHS = {
      mic: ['M12 4.2a3 3 0 0 1 3 3V12a3 3 0 0 1-6 0V7.2a3 3 0 0 1 3-3z', 'M5.2 11.4a6.8 6.8 0 0 0 13.6 0', 'M12 18.2V21'],
      micOff: ['M12 4.2a3 3 0 0 1 3 3V12a3 3 0 0 1-6 0V7.2a3 3 0 0 1 3-3z', 'M5.2 11.4a6.8 6.8 0 0 0 13.6 0', 'M12 18.2V21', 'M4 4l16 16'],
      upload: ['M12 16.5V4', 'M7 9l5-5 5 5', 'M4 17.5v1.7a1.3 1.3 0 0 0 1.3 1.3h13.4a1.3 1.3 0 0 0 1.3-1.3v-1.7'],
      link: ['M10.2 13.8a4.2 4.2 0 0 0 5.9 0l2.6-2.6a4.2 4.2 0 0 0-5.9-5.9L11.4 6.7', 'M13.8 10.2a4.2 4.2 0 0 0-5.9 0l-2.6 2.6a4.2 4.2 0 0 0 5.9 5.9l1.4-1.4'],
      layers: ['M12 3.2l8.6 4.8-8.6 4.8L3.4 8 12 3.2z', 'M3.4 12.6L12 17.4l8.6-4.8', 'M3.4 17L12 21.8l8.6-4.8'],
      trash: ['M4.6 7.2h14.8', 'M9.4 7.2V4.8h5.2v2.4', 'M6.4 7.2l.9 12.2a1.2 1.2 0 0 0 1.2 1.1h7a1.2 1.2 0 0 0 1.2-1.1l.9-12.2'],
      chart: ['M4 20.2V9.4', 'M10 20.2V3.8', 'M16 20.2v-6.4', 'M22 20.2H2'],
      wand: ['M12 3.4l1.7 4.4 4.4 1.7-4.4 1.7L12 15.6l-1.7-4.4L5.9 9.5l4.4-1.7L12 3.4z', 'M18.4 15.2l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.3z'],
      close: ['M6.2 6.2l11.6 11.6', 'M17.8 6.2L6.2 17.8'],
      chevron: ['M9.2 5.8l6.2 6.2-6.2 6.2'],
      download: ['M12 3.8v11.4', 'M7 10.6l5 5 5-5', 'M4.6 20.2h14.8'],
      refresh: ['M20.2 12a8.2 8.2 0 1 1-2.4-5.8', 'M20.4 4.2v4.4h-4.4'],
      check: ['M4.6 12.4l4.9 4.9L19.6 6.8'],
      play: ['M8.4 5.2l10.4 6.8-10.4 6.8V5.2z'],
      stop: ['M7 7h10v10H7z'],
      clock: ['M12 3.4a8.6 8.6 0 1 0 0 17.2 8.6 8.6 0 0 0 0-17.2z', 'M12 7.2V12l3.4 2'],
      resume: ['M5 4.4A1.4 1.4 0 0 1 6.4 3h9.2L19 6.4V20a1.4 1.4 0 0 1-1.4 1.4H6.4A1.4 1.4 0 0 1 5 20V4.4z', 'M8 8.4h6.4', 'M8 12h8', 'M8 15.6h5'],
      target: ['M12 3.4a8.6 8.6 0 1 0 0 17.2 8.6 8.6 0 0 0 0-17.2z', 'M12 7.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2z', 'M12 11.4a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2z'],
      alert: ['M12 3.6l8.8 15.6H3.2L12 3.6z', 'M12 9.2v4.6', 'M12 16.6v.8'],
      spark: ['M12 3.2l1.9 5.1 5.1 1.9-5.1 1.9L12 17.2l-1.9-5.1L5 10.2l5.1-1.9L12 3.2z'],
      send: ['M3.6 11.4L20.4 4l-6.6 16.6-3-6.6-7.2-2.6z', 'M11.4 14l9-10'],
      skip: ['M6 5.4l8 6.6-8 6.6V5.4z', 'M17.4 5.4v13.2'],
      cpu: ['M7.4 7.4h9.2v9.2H7.4z', 'M10 3.4v4', 'M14 3.4v4', 'M10 16.6v4', 'M14 16.6v4', 'M3.4 10h4', 'M3.4 14h4', 'M16.6 10h4', 'M16.6 14h4'],
      archive: ['M3.6 7.2h16.8v12.4a1.4 1.4 0 0 1-1.4 1.4H5a1.4 1.4 0 0 1-1.4-1.4V7.2z', 'M2.6 3.6h18.8v3.6H2.6z', 'M9.4 11.4h5.2', 'M9.4 15h5.2'],
      restore: ['M4 8.2V4.2m0 0h4m-4 0l3.4 3.4', 'M20 15.8A8 8 0 1 1 12 4a8 8 0 0 1 6.4 3.2', 'M12 8.4V12l2.6 1.6'],
      sun: ['M12 7.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4z', 'M12 2.4v2.2', 'M12 19.4v2.2', 'M2.4 12h2.2', 'M19.4 12h2.2', 'M5.3 5.3l1.6 1.6', 'M17.1 17.1l1.6 1.6', 'M18.7 5.3l-1.6 1.6', 'M6.9 17.1L5.3 18.7'],
      moon: ['M20.4 14.6A8.8 8.8 0 0 1 9.4 3.6a8.8 8.8 0 1 0 11 11z'],
      user: ['M12 4.6a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z', 'M4.8 20.2a7.2 7.2 0 0 1 14.4 0'],
      sliders: ['M4.6 7.4h9', 'M18.2 7.4h1.2', 'M4.6 16.6h3.2', 'M12.4 16.6h7', 'M15.6 5v4.8', 'M9.8 14.2v4.8'],
      chevronDown: ['M6 9.4l6 6 6-6'],
    };

    function IrIcon(props) {
      const name = props && props.name ? props.name : 'spark';
      const size = props && props.size ? props.size : 16;
      const paths = IR_ICON_PATHS[name] || IR_ICON_PATHS.spark;
      const children = [];
      for (let i = 0; i < paths.length; i += 1) {
        children.push(h('path', { d: paths[i], key: 'p' + i }));
      }
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: props && props.strokeWidth ? props.strokeWidth : 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: props && props.style ? props.style : undefined,
        className: props && props.className ? props.className : undefined,
      }, children);
    }

    /** 面板最外层错误边界：任何渲染异常都只坏掉一块，不炸掉整个会话。 */
    class IrErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
        this.reset = this.reset.bind(this);
      }

      static getDerivedStateFromError(error) {
        return { error: error || new Error('render error') };
      }

      componentDidCatch(error) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[interview-room] render error', error);
        }
      }

      reset() {
        this.setState({ error: null });
      }

      render() {
        if (!this.state.error) return this.props.children;
        const t = this.props.t || fallbackT;
        const message = this.state.error && this.state.error.message ? String(this.state.error.message) : '';
        return h('div', { className: 'ir-errorBox', role: 'alert' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 9 } },
            h(IrIcon, { name: 'alert', size: 18, style: { color: '#d9a09a' } }),
            h('strong', { style: { fontSize: 13.5, color: '#f0c9c4' } }, t('error.panelCrashed')),
          ),
          message ? h('div', { className: 'ir-mono', style: { color: 'rgba(240,201,196,.72)', wordBreak: 'break-word' } }, message) : null,
          h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: this.reset }, t('common.retry')),
        );
      }
    }

    function Shimmer(props) {
      const count = props && props.lines ? props.lines : 3;
      const items = [];
      for (let i = 0; i < count; i += 1) {
        items.push(h('div', {
          key: 's' + i,
          className: 'ir-skel',
          style: { width: i === count - 1 ? '64%' : (i % 2 === 0 ? '100%' : '86%'), height: i === 0 ? 18 : 14 },
        }));
      }
      return h('div', { className: 'ir-skelStack', 'aria-hidden': 'true' }, items);
    }

    function InlineBanner(props) {
      const kind = props && (props.kind === 'info' || props.kind === 'success') ? props.kind : 'error';
      const icon = kind === 'info' ? 'spark' : kind === 'success' ? 'check' : 'alert';
      return h('div', { className: 'ir-banner' + (kind === 'error' ? '' : ' ir-banner--' + kind), role: kind === 'error' ? 'alert' : 'status' },
        h(IrIcon, { name: icon, size: 15 }),
        h('span', { className: 'ir-bannerText' }, props && props.text ? props.text : ''),
        props && props.action ? props.action : null,
        props && typeof props.onDismiss === 'function'
          ? h('button', {
            type: 'button',
            className: 'ir-iconBtn',
            style: { width: 22, height: 22, border: 'none', background: 'transparent' },
            onClick: props.onDismiss,
            'aria-label': (props.t || fallbackT)('common.dismiss'),
          }, h(IrIcon, { name: 'close', size: 13 }))
          : null,
      );
    }

    function NoticeStack(props) {
      const notices = asArray(props && props.notices);
      const notice = notices.length ? notices[notices.length - 1] : null;
      const t = (props && props.t) || fallbackT;
      if (!notice) return null;
      return h('div', { style: { marginBottom: 14 } },
        h(InlineBanner, {
          key: notice.id,
          kind: notice.kind,
          text: notice.text,
          t: t,
          onDismiss: () => { if (props && typeof props.onDismiss === 'function') props.onDismiss(notice.id); },
        }),
      );
    }

    function EmptyState(props) {
      const t = (props && props.t) || fallbackT;
      return h('div', { className: 'ir-empty' },
        h('div', { className: 'ir-emptyIcon' }, h(IrIcon, { name: (props && props.icon) || 'spark', size: 24 })),
        h('p', { className: 'ir-emptyTitle' }, (props && props.title) || t('common.emptyTitle')),
        props && props.text ? h('p', { className: 'ir-emptyText' }, props.text) : null,
        props && props.children ? props.children : null,
      );
    }

    function SectionHead(props) {
      return h('div', { className: 'ir-h3' }, (props && props.children) || h('span', null, props && props.title ? props.title : ''));
    }

    function Ring(props) {
      const value = Math.max(0, Math.min(100, Number(props && props.value) || 0));
      const size = (props && props.size) || 78;
      const stroke = (props && props.strokeWidth) || 6;
      const radius = (size - stroke) / 2;
      const circumference = 2 * Math.PI * radius;
      const offset = circumference * (1 - value / 100);
      const color = (props && props.color) || scoreColor(value);
      const center = size / 2;
      return h('div', { className: 'ir-ring' + (size <= 48 ? ' ir-ring--sm' : ''), style: { width: size, height: size } },
        h('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, 'aria-hidden': 'true' },
          h('circle', {
            cx: center, cy: center, r: radius, fill: 'none',
            stroke: 'rgba(235,214,176,.13)', strokeWidth: stroke,
          }),
          h('circle', {
            cx: center, cy: center, r: radius, fill: 'none',
            stroke: color, strokeWidth: stroke, strokeLinecap: 'round',
            strokeDasharray: circumference,
            strokeDashoffset: offset,
            transform: 'rotate(-90 ' + center + ' ' + center + ')',
            style: { transition: 'stroke-dashoffset .8s cubic-bezier(.22,.61,.36,1)' },
          }),
        ),
        h('div', { className: 'ir-ringVal' },
          h('span', { className: 'ir-ringNum' }, String(Math.round(value))),
          props && props.caption ? h('span', { className: 'ir-ringUnit' }, props.caption) : null,
        ),
      );
    }

    function BarRow(props) {
      const value = Math.max(0, Math.min(100, Number(props && props.value) || 0));
      return h('div', { className: 'ir-barRow' },
        h('span', { className: 'ir-barName', title: props && props.label ? String(props.label) : '' }, (props && props.label) || ''),
        h('span', { className: 'ir-barTrack' },
          h('span', { className: 'ir-barFill', style: { width: value + '%' } }),
        ),
        h('span', { className: 'ir-barVal' }, String(Math.round(value))),
      );
    }

    function Meter(props) {
      const value = Math.max(0, Math.min(100, Number(props && props.value) || 0));
      return h('span', { className: 'ir-meter' },
        h('span', { className: 'ir-meterTrack' }, h('span', { className: 'ir-meterFill', style: { width: value + '%' } })),
        h('span', { className: 'ir-meterVal' }, String(Math.round(value))),
      );
    }

    function Tag(props) {
      const tone = props && props.tone ? ' ir-tag--' + props.tone : '';
      return h('span', { className: 'ir-tag' + tone, title: props && props.title ? props.title : undefined },
        (props && props.icon) ? h(IrIcon, { name: props.icon, size: 11 }) : null,
        (props && props.children) || '',
      );
    }

    function Kv(props) {
      const empty = props && (props.value === undefined || props.value === null || props.value === '');
      return h('div', { className: 'ir-kv' },
        h('span', { className: 'ir-kvLabel' }, (props && props.label) || ''),
        h('span', { className: 'ir-kvValue', 'data-empty': empty ? '1' : '0', title: empty ? undefined : String(props.value) },
          empty ? ((props && props.emptyText) || '—') : String(props.value)),
      );
    }

    function ProgressDots(props) {
      const items = asArray(props && props.items);
      const current = props && props.current ? String(props.current) : '';
      const t = (props && props.t) || fallbackT;
      return h('div', { className: 'ir-dots', role: 'list' },
        items.map((item) => {
          const id = String(item.id);
          const isCurrent = id === current;
          const answered = !!(item.answered);
          return h('button', {
            key: id,
            type: 'button',
            className: 'ir-dot',
            'data-state': answered ? 'done' : (isCurrent ? 'current' : 'todo'),
            onClick: () => { if (props && typeof props.onSelect === 'function') props.onSelect(id); },
            'aria-label': (item.label || id) + (answered ? '（' + t('interview.answered') + '）' : ''),
            'aria-current': isCurrent ? 'step' : undefined,
            title: item.label || id,
          });
        }),
      );
    }

    /** 每秒刷新的时钟，用于房间内时间展示。 */
    function useNow(intervalMs) {
      const [now, setNow] = React.useState(() => Date.now());
      React.useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), intervalMs || 1000);
        return () => clearInterval(id);
      }, [intervalMs]);
      return now;
    }

    /** 只读的会话时间线展示（开始时间 → 已用时长）。 */
    function useElapsed(startedAt) {
      const now = useNow(1000);
      if (!startedAt) return '';
      const start = typeof startedAt === 'number' ? startedAt : Date.parse(startedAt);
      if (!Number.isFinite(start)) return '';
      return fmtElapsed(start, now);
    }

    /* ========================================================================
     * 弹窗与模型选择
     * ====================================================================== */

    /**
     * 房间内嵌弹窗。Esc 在 window 捕获阶段处理并阻断冒泡，
     * 避免同时触发房间自身的 Esc 关闭（房间监听 document 捕获阶段）。
     */
    function Modal(props) {
      const t = (props && props.t) || fallbackT;
      const onClose = props && typeof props.onClose === 'function' ? props.onClose : null;
      React.useEffect(() => {
        function onKey(event) {
          if (!event || !onClose) return;
          if (event.key !== 'Escape') return;
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          onClose();
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('keydown', onKey, true);
        }
        return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('keydown', onKey, true);
          }
        };
      }, [onClose]);

      const title = props && props.title ? props.title : t('error.stepTitle');
      return h('div', {
        className: 'ir-modalBackdrop',
        role: 'presentation',
        onMouseDown: (event) => {
          if (onClose && event && event.target === event.currentTarget) onClose();
        },
      },
        h('div', {
          className: 'ir-modal' + (props && props.wide ? ' ir-modal--wide' : ''),
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title,
        },
          h('div', { className: 'ir-modalHead' },
            h('span', { className: 'ir-modalIcon' }, h(IrIcon, { name: (props && props.icon) || 'alert', size: 17 })),
            h('div', { className: 'ir-fill' },
              h('strong', { className: 'ir-modalTitle' }, title),
              props && props.subtitle ? h('p', { className: 'ir-modalSubtitle' }, props.subtitle) : null
            ),
            onClose
              ? h('button', {
                type: 'button',
                className: 'ir-iconBtn',
                'aria-label': t('common.close'),
                title: t('common.close'),
                onClick: onClose,
              }, h(IrIcon, { name: 'close', size: 14 }))
              : null
          ),
          h('div', { className: 'ir-modalBody' }, props && props.children)
        )
      );
    }

    /** 步骤失败弹窗：失败原因 + 错误码 + 重试。 */
    function StepErrorDialog(props) {
      const t = (props && props.t) || fallbackT;
      const error = props && props.error ? props.error : {};
      const code = error.code ? String(error.code) : '';
      const message = error.message ? String(error.message) : t('error.banner');
      const busy = !!(props && props.busy);
      const onRetry = props && typeof props.onRetry === 'function' ? props.onRetry : null;
      const onClose = props && typeof props.onClose === 'function' ? props.onClose : null;

      return h(Modal, {
        t: t,
        icon: 'alert',
        title: props && props.title ? props.title : t('error.stepTitle'),
        subtitle: props && props.hint ? props.hint : t('error.stepHint'),
        onClose: onClose,
      },
        h('p', { className: 'ir-modalText' }, message),
        code
          ? h('div', { className: 'ir-modalMeta' },
            h('span', { className: 'ir-modalMetaLabel' }, t('error.codeLabel')),
            h('code', { className: 'ir-modalCode' }, code)
          )
          : null,
        props && props.children ? props.children : null,
        h('div', { className: 'ir-modalFoot' },
          onRetry
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold ir-btn--sm',
              disabled: busy,
              onClick: onRetry,
            },
              h(IrIcon, { name: 'refresh', size: 12 }),
              busy ? t('common.loading') : t('error.retryStep')
            )
            : null,
          onClose
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: onClose,
            }, t('common.close'))
            : null
        )
      );
    }

    /** 模型名只显示最后一段，例如 deepseek-ai/deepseek-v4 → deepseek-v4。 */
    function modelShortName(current) {
      if (!current) return '';
      const id = current.model || current.id || '';
      if (!id) return '';
      const text = String(id);
      const parts = text.split('/');
      return parts[parts.length - 1] || text;
    }

    /** 房间右上角模型胶囊：显示当前模型，点开可切换。 */
    function ModelPill(props) {
      const t = (props && props.t) || fallbackT;
      const current = props && props.current ? props.current : null;
      const models = props && props.models ? props.models : null;
      const providers = asArray(models && models.providers);
      const busy = props && props.busy ? String(props.busy) : '';
      const error = props && props.error ? String(props.error) : '';
      const [open, setOpen] = React.useState(false);
      const [menuPos, setMenuPos] = React.useState(null);
      const rootRef = React.useRef(null);
      const btnRef = React.useRef(null);
      // 菜单通过 portal 挂到 body，避免被房间的卡片/滚动容器压住。
      const menuRef = React.useRef(null);
      const loadedRef = React.useRef(false);

      // 用 fixed 定位把菜单挂到视口，避免被房间的 header/主体层级裁切。
      const placeMenu = React.useCallback(() => {
        const node = btnRef.current;
        if (!node || typeof node.getBoundingClientRect !== 'function') return;
        const rect = node.getBoundingClientRect();
        const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
        const width = Math.min(300, Math.max(220, vw - 24));
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        setMenuPos({ top: Math.round(rect.bottom + 8), left: Math.round(left), width: width });
      }, []);

      React.useEffect(() => {
        function onDown(event) {
          if (!open) return;
          const target = event && event.target;
          const node = rootRef.current;
          const menu = menuRef.current;
          const inPill = !!(node && target && typeof node.contains === 'function' && node.contains(target));
          const inMenu = !!(menu && target && typeof menu.contains === 'function' && menu.contains(target));
          if (!inPill && !inMenu) setOpen(false);
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('mousedown', onDown, true);
        }
        return () => {
          if (typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('mousedown', onDown, true);
          }
        };
      }, [open]);

      React.useEffect(() => {
        if (!open) {
          setMenuPos(null);
          return;
        }
        placeMenu();
        function onViewport() {
          placeMenu();
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', onViewport);
          // 捕获阶段监听滚动，房间内部任意容器滚动时也能跟随按钮。
          window.addEventListener('scroll', onViewport, true);
        }
        return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('resize', onViewport);
            window.removeEventListener('scroll', onViewport, true);
          }
        };
      }, [open, placeMenu]);

      React.useEffect(() => {
        if (!open || loadedRef.current) return;
        loadedRef.current = true;
        if (props && typeof props.onLoad === 'function') props.onLoad();
      }, [open]);

      const name = modelShortName(current) || t('model.unknown');
      const loading = busy === 'models';
      const list = providers.length
        ? providers.map((provider) => h('div', { className: 'ir-modelGroup', key: String(provider.id || provider.name || '') },
          h('p', { className: 'ir-modelGroupName' }, provider.name || provider.id || ''),
          asArray(provider.models).map((model) => {
            const active = !!(current
              && String(current.provider) === String(provider.id)
              && String(current.model) === String(model.id));
            return h('button', {
              key: String(model.id || model.name || ''),
              type: 'button',
              className: 'ir-modelItem',
              'data-on': active ? '1' : '0',
              role: 'option',
              'aria-selected': active ? 'true' : 'false',
              disabled: busy === 'model',
              onClick: () => {
                if (props && typeof props.onSelect === 'function') {
                  props.onSelect({ provider: provider.id, model: model.id });
                }
                setOpen(false);
              },
            },
              h('span', { className: 'ir-modelItemName' }, model.name || model.id || ''),
              active ? h(IrIcon, { name: 'check', size: 12 }) : null
            );
          })
        ))
        : null;

      const menuStyle = menuPos
        ? {
          position: 'fixed',
          top: menuPos.top + 'px',
          left: menuPos.left + 'px',
          width: menuPos.width + 'px',
          right: 'auto',
          // 高于房间（ROOM_Z）本身，portal 到 body 后不会被任何卡片压住。
          zIndex: ROOM_Z + 20,
        }
        : { position: 'fixed', top: '0px', left: '0px', visibility: 'hidden', zIndex: ROOM_Z + 20 };

      const menu = open
        ? h('div', {
          className: 'ir-modelMenu',
          // portal 到 body 后脱离 .ir-room 作用域，主题只能靠属性带过去
          'data-theme': props && props.theme === 'light' ? 'light' : 'dark',
          ref: menuRef,
          role: 'listbox',
          'aria-label': t('model.current'),
          style: menuStyle,
        },
          h('div', { className: 'ir-modelMenuHead' },
            h('span', { className: 'ir-modelMenuTitle' }, t('model.current')),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn ir-iconBtn--sm',
              title: t('common.refresh'),
              onClick: () => {
                loadedRef.current = true;
                if (props && typeof props.onLoad === 'function') props.onLoad();
              },
            }, h(IrIcon, { name: 'refresh', size: 11 }))
          ),
          error
            ? h('p', { className: 'ir-modelError' }, error)
            : null,
          loading
            ? h('div', { className: 'ir-modelLoading' },
              h('span', { className: 'ir-pillDot', 'data-live': '1' }),
              h('span', null, t('model.loading'))
            )
            : (list || h('p', { className: 'ir-note' }, t('model.empty')))
        )
        : null;

      // 胶囊在 header 里，卡片会盖住 fixed 菜单：挂到 body 上彻底脱离层级竞争。
      const menuLayer = menu && typeof document !== 'undefined' && ReactDOM && typeof ReactDOM.createPortal === 'function'
        ? ReactDOM.createPortal(menu, document.body)
        : menu;

      return h('div', { className: 'ir-model', ref: rootRef },
        h('button', {
          type: 'button',
          className: 'ir-modelBtn',
          ref: btnRef,
          title: t('model.switch'),
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => {
            if (!open) placeMenu();
            setOpen(!open);
          },
        },
          h(IrIcon, { name: 'cpu', size: 13 }),
          h('span', { className: 'ir-modelDot', 'data-live': current ? '1' : '0' }),
          h('span', { className: 'ir-modelName' }, name),
          h(IrIcon, { name: 'chevron', size: 11, className: 'ir-modelChev' })
        ),
        menuLayer
      );
    }
/* ---- 60-entries.js ---- */
    /* ========================================================================
     * 跨槽位总线 + 两个入口（会话头部胶囊、输入区工具条）
     * ------------------------------------------------------------------------
     * 头部胶囊、输入区工具条和全屏房间分属三个 React 根，宿主之间不共享状态，
     * 因此用一个模块级极简 pub/sub 传递「房间是否打开 / 当前步骤 / 是否答题中」。
     * 它只保存 UI 意图，不保存业务数据（业务数据始终以 /state 为准）。
     * ====================================================================== */
    const ROOM_PANELS = ['resume', 'job', 'rounds', 'report', 'optimize'];
    const STEP_KEYS = ['resume', 'job', 'rounds', 'interview', 'report', 'optimize'];

    const roomBus = (function createRoomBus() {
      let snapshot = {
        open: false,
        panel: 'resume',
        sessionId: '',
        stage: '',
        live: false,
        requestAt: 0,
        answered: 0,
        total: 0,
      };
      const listeners = [];
      return {
        get() {
          return snapshot;
        },
        set(patch) {
          const next = Object.assign({}, snapshot, patch || {});
          if (next.open === snapshot.open
            && next.panel === snapshot.panel
            && next.sessionId === snapshot.sessionId
            && next.stage === snapshot.stage
            && next.live === snapshot.live
            && next.requestAt === snapshot.requestAt
            && next.answered === snapshot.answered
            && next.total === snapshot.total) {
            return snapshot;
          }
          snapshot = next;
          const copy = listeners.slice();
          for (let i = 0; i < copy.length; i += 1) {
            try { copy[i](snapshot); } catch (err) { /* 单个订阅者异常不影响其它 */ }
          }
          return snapshot;
        },
        subscribe(listener) {
          listeners.push(listener);
          return function unsubscribe() {
            const index = listeners.indexOf(listener);
            if (index >= 0) listeners.splice(index, 1);
          };
        },
      };
    })();

    function useRoomBus() {
      const [snapshot, setSnapshot] = React.useState(() => roomBus.get());
      React.useEffect(() => roomBus.subscribe(setSnapshot), []);
      return snapshot;
    }

    /* 同一会话只自动进入一次：用户手动关掉后不再反复拉起 */
    const autoOpenedSessions = {};

    function requestRoomOpen(sessionId, panel) {
      const target = ROOM_PANELS.indexOf(panel) >= 0 ? panel : 'resume';
      roomBus.set({
        open: true,
        panel: target,
        sessionId: sessionId || '',
        requestAt: Date.now(),
      });
    }

    function stageStepIndex(stage) {
      switch (stage) {
        case 'job': return 1;
        case 'rounds': return 2;
        case 'planned':
        case 'interviewing': return 3;
        case 'scored': return 4;
        case 'optimized': return 5;
        default: return 0;
      }
    }

    function readAgentPreset(props) {
      if (!props) return undefined;
      if (typeof props.useProjection === 'function') {
        try {
          const projected = props.useProjection('agentPreset');
          if (projected !== undefined && projected !== null) return projectionId(projected, 2);
        } catch (err) { /* 投影不存在时忽略 */ }
      }
      const direct = props.agentPreset
        || (props.session && props.session.agentPreset)
        || (props.sessionState && props.sessionState.agentPreset)
        || (props.conversation && props.conversation.agentPreset);
      return projectionId(direct, 2);
    }

    /* ------------------------------------------------------------ 预设门禁 */

    const PRESET_ID = 'interview-room';
    /** 插件自身上下文，供组件访问 client 服务（如 uiWorkspace）。 */
    let pluginCtx = null;
    const gateApi = createInterviewApi();
    const presenceCache = new Map();

    /**
     * 判定当前会话是否处于「面试直通室」预设。
     * 优先读槽位注入/投影，取不到时回落到宿主 /presence（服务端权威），
     * 避免客户端猜错预设导致入口整体不渲染。
     */
    function useInterviewGate(props) {
      const sessionId = resolveSessionId(props) || '';
      const hint = readAgentPreset(props) || '';
      const [presence, setPresence] = React.useState(() => (sessionId ? presenceCache.get(sessionId) || null : null));

      React.useEffect(() => {
        if (hint || !sessionId) return undefined;
        const cached = presenceCache.get(sessionId);
        if (cached) {
          setPresence(cached);
          return undefined;
        }
        let alive = true;
        gateApi.presence(sessionId).then((reply) => {
          const value = {
            presetId: reply && typeof reply.presetId === 'string' ? reply.presetId : '',
            enabled: !!(reply && reply.enabled),
          };
          presenceCache.set(sessionId, value);
          if (alive) setPresence(value);
        }).catch(() => {
          const value = { presetId: '', enabled: false };
          presenceCache.set(sessionId, value);
          if (alive) setPresence(value);
        });
        return () => { alive = false; };
      }, [hint, sessionId]);

      let interview = false;
      if (hint) interview = presetIsInterview(hint);
      else if (presence) interview = presetIsInterview(presence.presetId || undefined) || presence.enabled === true;
      return { sessionId: sessionId, interview: interview, resolved: !!(hint || presence) };
    }

    /** 空会话英雄区入口：新会话一建立就能看到「进入面试直通室」。 */
    function HeroEntry(props) {
      const t = pickT(props);
      const gate = useInterviewGate(props);
      if (!gate.interview) return null;
      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('button', {
          type: 'button',
          className: 'ir-heroEntry',
          title: t('pill.open'),
          onClick: () => requestRoomOpen(gate.sessionId, 'resume'),
        },
          h(IrIcon, { name: 'spark', size: 13, strokeWidth: 1.8 }),
          h('span', null, t('pill.label')),
        ),
      );
    }

    /**
     * 常驻入口（root 作用域，任何页面都能看到）：
     * 会话尚未建立（Hero 草稿态）时槽位不会给 sessionId，用户就没有任何入口，
     * 所以这里放一枚低调的金色悬浮按钮：已选中本预设的会话直接开门；
     * 否则以「面试直通室」预设开一个新会话。
     */
    function PresetLauncher(props) {
      const t = pickT(props);
      const gate = useInterviewGate(props);
      const [busy, setBusy] = React.useState(false);

      const enter = React.useCallback(() => {
        if (gate.sessionId) {
          requestRoomOpen(gate.sessionId, 'resume');
          return;
        }
        const ui = pluginCtx && typeof pluginCtx.get === 'function' ? pluginCtx.get('uiWorkspace') : undefined;
        if (!ui || typeof ui.startSession !== 'function') return;
        setBusy(true);
        try {
          ui.startSession(undefined, { agentPreset: PRESET_ID });
        } finally {
          setTimeout(() => setBusy(false), 1200);
        }
      }, [gate.sessionId]);

      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('button', {
          type: 'button',
          className: 'ir-fab',
          'data-busy': busy ? '1' : '0',
          title: t('pill.open'),
          'aria-label': t('pill.label'),
          onClick: enter,
        },
          h(IrIcon, { name: 'spark', size: 16, strokeWidth: 1.9 }),
          h('span', { className: 'ir-fabLabel' }, t('pill.label')),
        ),
      );
    }

    const BAR_ITEMS = [
      { key: 'resume', panel: 'resume', label: 'bar.resume', icon: 'resume' },
      { key: 'job', panel: 'job', label: 'bar.job', icon: 'link' },
      { key: 'rounds', panel: 'rounds', label: 'bar.rounds', icon: 'layers' },
      { key: 'report', panel: 'report', label: 'bar.report', icon: 'chart' },
      { key: 'optimize', panel: 'optimize', label: 'bar.optimize', icon: 'wand' },
    ];

    function HeaderPill(props) {
      const t = pickT(props);
      const bus = useRoomBus();
      const gate = useInterviewGate(props);

      /* 选中「面试直通室」后主页面直接进入面试界面：无需点击、也不跳转新会话。
       * 只有当前会话就绪（sessionId 已知）才自动开门。 */
      React.useEffect(() => {
        const id = gate.sessionId || '';
        if (!gate.interview || !id) return;
        if (autoOpenedSessions[id]) return;
        autoOpenedSessions[id] = true;
        requestRoomOpen(id, 'resume');
      }, [gate.interview, gate.sessionId]);

      if (!gate.interview) return null;

      const sessionId = gate.sessionId || '';
      const live = !!bus.live && (!bus.sessionId || !sessionId || bus.sessionId === sessionId);
      const title = live ? t('pill.live') : t('pill.open');

      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('button', {
          type: 'button',
          className: 'ir-pill',
          'data-live': live ? '1' : '0',
          title: title,
          'aria-label': title,
          onClick: () => requestRoomOpen(sessionId, 'resume'),
        },
          h('span', { className: 'ir-pillGlyph' }, h(IrIcon, { name: 'resume', size: 13, strokeWidth: 1.7 })),
          h('span', { className: 'ir-pillLabel' }, t('pill.label')),
          h('span', { className: 'ir-pillDot', 'data-live': live ? '1' : '0' }),
        ),
      );
    }

    function ComposerBar(props) {
      const t = pickT(props);
      const bus = useRoomBus();
      const gate = useInterviewGate(props);
      const sessionId = gate.sessionId;
      if (!sessionId || !gate.interview) return null;
      const stepIndex = stageStepIndex(bus.stage);

      const chips = BAR_ITEMS.map((item) => {
        const active = bus.open && bus.panel === item.panel;
        return h('button', {
          key: item.key,
          type: 'button',
          className: 'ir-chip',
          'data-active': active ? '1' : '0',
          title: t(item.label),
          'aria-label': t(item.label),
          onClick: () => requestRoomOpen(sessionId, item.panel),
        },
          h(IrIcon, { name: item.icon, size: 12 }),
          h('span', null, t(item.label)),
        );
      });

      const rail = STEP_KEYS.map((key, index) => h('span', {
        key: key,
        className: 'ir-railMiniStep',
        'data-state': index < stepIndex ? 'done' : (index === stepIndex ? 'current' : 'todo'),
      }, t('stage.' + key)));

      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('div', { className: 'ir-bar', role: 'toolbar', 'aria-label': t('bar.label') },
          h('span', { className: 'ir-barLabel' },
            h('span', { className: 'ir-barGlyph' }, h(IrIcon, { name: 'spark', size: 12, strokeWidth: 1.8 })),
            h('span', null, t('bar.label')),
          ),
          chips,
          h('div', { className: 'ir-railMini', 'aria-hidden': 'true' }, rail),
        ),
      );
    }
/* ---- 70-panels.js ---- */
    /* ========================================================================
     * 面板：简历导入 / 岗位链接 / 面试轮次
     * ====================================================================== */

    /** 面板通用加载态：标题 + 说明 + 骨架。 */
    function PanelLoading(props) {
      const t = (props && props.t) || fallbackT;
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, color: 'rgba(244,221,170,.9)', fontSize: 13 } },
          h('span', { style: { width: 8, height: 8, borderRadius: 99, background: '#f4ddaa', animation: 'ir-pulse 1.4s ease-in-out infinite' } }),
          h('span', null, (props && props.title) || t('skeleton.loading')),
        ),
        props && props.hint ? h('p', { className: 'ir-note' }, props.hint) : null,
        h(Shimmer, { lines: props && props.lines ? props.lines : 4 }),
      );
    }

    /**
     * 长任务进度卡：显示“正在做什么 + 已完成/总数 + 已用时间”。
     * 数据来自宿主 state.task（出题 / 简历优化都会实时写盘），所以刷新页面也不会丢进度。
     */
    function TaskProgress(props) {
      const t = (props && props.t) || fallbackT;
      const task = props && props.task ? props.task : null;
      const [now, setNow] = React.useState(Date.now());

      React.useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
      }, []);

      if (!task) {
        return h('div', { style: { marginTop: 16 } },
          h(PanelLoading, {
            t: t,
            title: (props && props.placeholder) || t('task.working'),
            hint: props && props.hint,
            lines: 4,
          }));
      }

      const total = Math.max(0, toInt(task.total, 0));
      const done = Math.max(0, toInt(task.done, 0));
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      const startedAt = toInt(task.startedAt, 0);
      const elapsed = startedAt > 0 ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;
      const clock = String(Math.floor(elapsed / 60)) + ':' + String(elapsed % 60).padStart(2, '0');

      return h('div', { className: 'ir-task' },
        h('div', { className: 'ir-taskTop' },
          h('span', { className: 'ir-taskDot' }),
          h('span', { className: 'ir-taskTitle' }, String(task.message || t('task.working'))),
          h('span', { className: 'ir-taskClock' }, h(IrIcon, { name: 'clock', size: 11 }), ' ' + clock),
        ),
        h('div', { className: 'ir-taskBar' },
          h('div', { className: 'ir-taskFill', style: { width: Math.max(4, pct) + '%' } })),
        h('div', { className: 'ir-taskMeta' },
          h('span', null, total > 0
            ? interpolate(t('task.progress'), { done: done, total: total })
            : t('task.preparing')),
          task.heading ? h('span', null, '· ' + String(task.heading)) : null,
        ),
        props && props.children ? props.children : null,
      );
    }

    function PanelHeadBlock(props) {
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 16 } },
        h('h3', { style: { margin: 0, fontSize: 14.5, fontWeight: 600, letterSpacing: '.04em', color: '#efe7d6' } }, (props && props.title) || ''),
        props && props.caption ? h('p', { className: 'ir-note' }, props.caption) : null,
      );
    }

    function isCompletedBridgeCapture(capture) {
      return Boolean(capture && typeof capture.id === 'string' && capture.id
        && capture.completedAt !== null && capture.completedAt !== undefined);
    }

    /** 简历导入面板。 */
    function ResumePanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const resume = state.resume || null;
      const busy = props.store && props.store.busy === 'resume';
      const [over, setOver] = React.useState(false);
      const [showPreview, setShowPreview] = React.useState(false);
      const [localMeta, setLocalMeta] = React.useState(null);

      /**
       * 选择简历文件。已有简历时先回退 resume（清空旧简历/岗位/轮次/作答/报告）。
       *
       * 文件输入框是**临时创建、挂在 body 上**的：input 一旦放在房间的 React 树里，
       * 选中文件后 busy 状态会让它被卸载，部分 Chromium/Electron 版本会在原生对话框
       * 收尾时卡住整个渲染进程。用独立 input 后，对话框生命周期与 React 无关。
       */
      function openPicker() {
        if (busy) return;
        diag('resume.pick start hasResume=' + (resume ? '1' : '0'));
        const actions = props.actions || {};
        const pre = resume && actions.resetStep ? actions.resetStep('resume') : Promise.resolve(null);
        Promise.resolve(pre).then((result) => {
          // 回退失败时保持原状（错误已走通知），不要用旧状态去覆盖。
          if (resume && actions.resetStep && !result) return;
          if (typeof document === 'undefined') return;
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.pdf,.doc,.docx,.txt,.md';
          input.style.position = 'fixed';
          input.style.left = '-10000px';
          input.style.top = '0';
          input.style.opacity = '0';
          input.setAttribute('aria-hidden', 'true');
          function cleanup() {
            if (input.parentNode) input.parentNode.removeChild(input);
          }
          input.addEventListener('change', function () {
            const files = input.files;
            diag('resume.pick chosen count=' + (files ? files.length : 0));
            cleanup();
            acceptFiles(files);
          });
          document.body.appendChild(input);
          diag('resume.pick click');
          try { input.click(); } catch (err) { cleanup(); }
        }).catch(() => { /* 回退失败会走顶部通知，不再弹选择框 */ });
      }

      function acceptFiles(files) {
        const file = files && files[0];
        if (!file || busy) return;
        diag('resume.accept name=' + file.name + ' size=' + file.size);
        setLocalMeta({ name: file.name, size: file.size, ext: fileExt(file.name) });
        setShowPreview(false);
        if (props.actions && props.actions.uploadResume) props.actions.uploadResume(file);
      }

      function acceptFiles(files) {
        const file = files && files[0];
        if (!file || busy) return;
        setLocalMeta({ name: file.name, size: file.size, ext: fileExt(file.name) });
        setShowPreview(false);
        if (props.actions && props.actions.uploadResume) props.actions.uploadResume(file);
      }

      function onDrop(event) {
        event.preventDefault();
        setOver(false);
        if (event.dataTransfer && event.dataTransfer.files) acceptFiles(event.dataTransfer.files);
      }

      const dropZone = h('div', {
        className: 'ir-drop',
        role: 'button',
        tabIndex: busy ? -1 : 0,
        'data-over': over ? '1' : '0',
        'data-busy': busy ? '1' : '0',
        'aria-label': t('resume.drop'),
        onClick: openPicker,
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openPicker();
          }
        },
        onDragOver: (event) => {
          event.preventDefault();
          if (!over) setOver(true);
        },
        onDragEnter: (event) => {
          event.preventDefault();
          if (!over) setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: onDrop,
      },
        h('span', { className: 'ir-dropIcon' }, h(IrIcon, { name: 'upload', size: 32, strokeWidth: 1.3 })),
        h('span', { className: 'ir-dropTitle' }, over ? t('resume.dropActive') : t('resume.drop')),
        h('span', { className: 'ir-dropSub' }, t('resume.accept')),
        h('span', { className: 'ir-dropSub', style: { opacity: .72 } }, t('resume.dragHint')),
      );

      if (busy) {
        const percent = typeof props.store.uploadPercent === 'number' ? props.store.uploadPercent : 0;
        const title = percent > 0 && percent < 100
          ? t('resume.uploading') + ' ' + percent + '%'
          : t('resume.parsing');
        return h('div', null,
          h(PanelHeadBlock, { title: t('resume.title'), caption: t('resume.caption') }),
          h('div', { style: { marginBottom: 14 } }, dropZone),
          h(PanelLoading, { t: t, title: title, hint: t('resume.parsingHint'), lines: 5 }),
        );
      }

      if (!resume) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('resume.title'), caption: t('resume.caption') }),
          dropZone,
          props.notice ? h('p', { className: 'ir-note', style: { marginTop: 12 } }, props.notice) : null,
        );
      }

      const chars = toInt(resume.chars, 0);
      const text = typeof resume.text === 'string' ? resume.text : '';
      const meta = localMeta && localMeta.name === resume.name ? localMeta : null;
      const rows = [
        { key: 'name', label: t('resume.name'), value: resume.name || '—' },
        { key: 'size', label: t('resume.size'), value: meta && meta.size ? fmtBytes(meta.size) : '—' },
        { key: 'chars', label: t('resume.chars'), value: interpolate(t('resume.charsValue'), { count: chars }) },
        { key: 'path', label: t('resume.path'), value: resume.path || '—' },
      ];

      return h('div', null,
        h(PanelHeadBlock, { title: t('resume.title'), caption: t('resume.caption') }),
        h('div', { className: 'ir-file' },
          h('span', { className: 'ir-fileIcon' }, (fileExt(resume.name) || 'doc').toUpperCase().slice(0, 4)),
          h('div', { className: 'ir-fileBody' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('span', { className: 'ir-fileName' }, resume.name || t('common.empty')),
              h('span', { className: 'ir-tag ir-tag--green' }, h(IrIcon, { name: 'check', size: 10 }), t('resume.imported')),
            ),
            h('div', { className: 'ir-fileMeta' },
              ...rows.map((row) => h('span', { key: row.key, style: { display: 'inline-flex', gap: 5, alignItems: 'baseline' } },
                h('span', { style: { opacity: .62 } }, row.label),
                h('span', { style: { color: '#e9e1cf' } }, row.value),
              )),
            ),
            h('div', { className: 'ir-filePath' }, resume.path || ''),
          ),
        ),
        h('div', { className: 'ir-btnRow', style: { marginTop: 14 } },
          h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: openPicker },
            h(IrIcon, { name: 'upload', size: 13 }), t('resume.replace')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setShowPreview((v) => !v),
          }, h(IrIcon, { name: 'resume', size: 13 }), showPreview ? t('resume.collapse') : t('resume.preview')),
        ),
        showPreview && text
          ? h('div', { className: 'ir-preview', style: { maxHeight: 360 } }, text)
          : null,
        !text ? h('p', { className: 'ir-note', style: { marginTop: 12 } }, t('error.EMPTY_TEXT')) : null,
      );
    }

    /** 岗位链接面板。 */
    function JobPanel(props) {
      const t = props.t || fallbackT;
      const rawStore = props.store || {};
      const sessionId = String(props.sessionId || rawStore.sessionId || '');
      const store = sessionScopedStore(rawStore, sessionId, rawStore.cwd || '');
      const state = matchesSession(rawStore, sessionId, rawStore.cwd || '') ? (props.state || {}) : {};
      const job = state.job || null;
      const analysis = (job && job.analysis) || null;
      const busy = store.busy === 'job';
      const jobError = store.stepErrors && store.stepErrors.job ? store.stepErrors.job : null;
      const [authPlatform, setAuthPlatform] = React.useState('none');
      const [url, setUrl] = React.useState(job && job.url ? String(job.url) : '');
      const [text, setText] = React.useState(job && job.jdText ? String(job.jdText) : '');
      const [showFocus, setShowFocus] = React.useState(false);
      const [pasteOpen, setPasteOpen] = React.useState(false);
      const [pasteText, setPasteText] = React.useState('');
      const [pasteHint, setPasteHint] = React.useState('');
      const submittedRef = React.useRef(false);
      const resetting = false;
      const cwd = String(rawStore.cwd || '');
      const [bridgeStatus, setBridgeStatus] = React.useState(null);
      const [bridgeInfo, setBridgeInfo] = React.useState(null);
      const [bridgeBusy, setBridgeBusy] = React.useState(false);
      const [bridgeMessage, setBridgeMessage] = React.useState('');
      const [bridgeError, setBridgeError] = React.useState('');
      const [bridgeCopied, setBridgeCopied] = React.useState(false);
      const bridgeScopeRef = React.useRef({ sessionId: sessionId, cwd: cwd });
      const lastCaptureIdRef = React.useRef('');

      // 粘贴的 JD 分析成功后自动收起弹窗。
      React.useEffect(() => {
        if (!pasteOpen || !submittedRef.current) return;
        if (busy || jobError || !analysis) return;
        submittedRef.current = false;
        setPasteOpen(false);
        setPasteText('');
      }, [pasteOpen, busy, jobError, analysis]);

      React.useEffect(() => {
        let active = true;
        const previous = bridgeScopeRef.current;
        const changed = previous.sessionId !== sessionId || previous.cwd !== cwd;
        if (changed && previous.sessionId && props.actions?.browserBridgeRevoke) {
          props.actions.browserBridgeRevoke(previous.sessionId, previous.cwd).catch(() => {});
          setBridgeStatus(null);
          setBridgeInfo(null);
          setBridgeMessage('');
          setBridgeError('');
          lastCaptureIdRef.current = '';
        }
        bridgeScopeRef.current = { sessionId: sessionId, cwd: cwd };
        const actions = props.actions || {};
        if (!sessionId || !actions.browserBridgeStatus) return () => { active = false; };
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        actions.browserBridgeStatus(sessionId, cwd, controller?.signal).then((status) => {
          if (active && status) setBridgeStatus(status);
        }).catch(() => {});
        return () => {
          active = false;
          try { controller?.abort(); } catch { /* ignore */ }
        };
      }, [sessionId, cwd, props.actions]);

      React.useEffect(() => {
        const actions = props.actions || {};
        if (!bridgeStatus || !(bridgeStatus.pending || bridgeStatus.paired || bridgeStatus.capturing) || !actions.browserBridgeStatus) return undefined;
        let active = true;
        let timer = null;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const poll = async () => {
          try {
            const status = await actions.browserBridgeStatus(sessionId, cwd, controller?.signal);
            if (!active || !status) return;
            const capture = status.latestCapture;
            if (isCompletedBridgeCapture(capture) && capture.id !== lastCaptureIdRef.current) {
              lastCaptureIdRef.current = capture.id;
              const refreshed = await actions.refresh();
              const freshState = refreshed?.state || refreshed?.data?.state || null;
              if (freshState?.job) {
                setUrl(String(freshState.job.url || ''));
                setText(String(freshState.job.jdText || ''));
              }
              if (capture.ok) {
                setBridgeMessage(t('job.bridgeImported'));
                setBridgeError('');
              } else {
                setBridgeError(capture.message || t('job.bridgeFailed'));
                setBridgeMessage('');
              }
            }
            if ((bridgeStatus.pending || bridgeStatus.paired || bridgeStatus.capturing)
              && !status.pending && !status.paired && !status.capturing && !status.latestCapture) {
              setBridgeMessage(t('job.bridgeExpired'));
            }
            setBridgeStatus(status);
            if (!status.pending && bridgeInfo) setBridgeInfo(null);
            if (status.pending || status.paired || status.capturing) timer = setTimeout(poll, 1200);
          } catch {
            if (active && (bridgeStatus.pending || bridgeStatus.paired || bridgeStatus.capturing)) timer = setTimeout(poll, 3000);
          }
        };
        timer = setTimeout(poll, 1200);
        return () => {
          active = false;
          if (timer !== null) clearTimeout(timer);
          try { controller?.abort(); } catch { /* ignore */ }
        };
      }, [bridgeStatus?.pending, bridgeStatus?.paired, bridgeStatus?.capturing, bridgeInfo?.expiresAt, sessionId, cwd, props.actions, t]);

      /**
       * Host 会在新岗位分析成功后一次性替换旧岗位与后续结果；失败时保留原进度。
       */
      function runAnalyze(payload) {
        const actions = props.actions || {};
        if (!actions.analyzeJob) return Promise.resolve(null);
        return actions.analyzeJob(payload);
      }

      function analyze() {
        if (busy || resetting) return;
        runAnalyze({ url: url, text: text });
      }

      function openPaste() {
        setPasteHint('');
        setPasteOpen(true);
      }

      function closeDialog() {
        if (props.actions && props.actions.dismissStepError) props.actions.dismissStepError('job');
        setPasteOpen(false);
        setPasteHint('');
      }

      function submitPaste() {
        const value = pasteText.trim();
        if (!value) {
          setPasteHint(t('job.pasteEmpty'));
          return;
        }
        setPasteHint('');
        submittedRef.current = true;
        runAnalyze({ text: value });
      }

      function retryFetch() {
        if (!job || !job.url) return;
        setPasteHint('');
        submittedRef.current = false;
        runAnalyze({ url: job.url });
      }

      async function createBridgePairing() {
        if (bridgeBusy || !props.actions?.browserBridgePairing) return;
        const platform = authPlatform === 'liepin' ? 'liepin' : 'boss';
        setBridgeBusy(true);
        setBridgeError('');
        setBridgeMessage('');
        setBridgeCopied(false);
        try {
          const result = await props.actions.browserBridgePairing(platform);
          if (!result?.code || !result?.origin || !Number.isFinite(Number(result.expiresAt))) throw new Error(t('job.bridgePairFail'));
          const info = {
            code: String(result.code),
            origin: String(result.origin),
            platform: result.platform === 'liepin' ? 'liepin' : platform,
            expiresAt: Number(result.expiresAt),
          };
          setBridgeInfo(info);
          setBridgeStatus({ pending: true, paired: false, capturing: false, platform: info.platform, pendingExpiresAt: info.expiresAt, latestCapture: null });
          setBridgeMessage('');
        } catch (error) {
          setBridgeError(error?.message || t('job.bridgePairFail'));
        } finally {
          setBridgeBusy(false);
        }
      }

      async function copyBridgeInfo() {
        if (!bridgeInfo) return;
        const value = JSON.stringify({ origin: bridgeInfo.origin, code: bridgeInfo.code, platform: bridgeInfo.platform });
        try {
          const clipboard = typeof globalThis !== 'undefined' ? globalThis.navigator?.clipboard : null;
          if (!clipboard?.writeText) throw new Error('clipboard unavailable');
          await clipboard.writeText(value);
          setBridgeCopied(true);
        } catch {
          setBridgeError(t('job.bridgeCopyManual'));
        }
      }

      async function revokeBridge() {
        if (!props.actions?.browserBridgeRevoke) return;
        setBridgeBusy(true);
        setBridgeError('');
        try {
          await props.actions.browserBridgeRevoke(sessionId, cwd);
          setBridgeInfo(null);
          setBridgeStatus(null);
          setBridgeMessage(t('job.bridgeDisconnected'));
          lastCaptureIdRef.current = '';
        } catch (error) {
          setBridgeError(error?.message || t('job.bridgeRevokeFail'));
        } finally {
          setBridgeBusy(false);
        }
      }

      const platformLoginUrl = authPlatform === 'boss'
        ? 'https://www.zhipin.com/web/user/?ka=header-login'
        : authPlatform === 'liepin'
          ? 'https://www.liepin.com/'
          : '';
      const bridgePairValue = bridgeInfo
        ? JSON.stringify({ origin: bridgeInfo.origin, code: bridgeInfo.code, platform: bridgeInfo.platform })
        : '';
      const bridgePlatformName = (authPlatform === 'liepin' ? '猎聘' : 'BOSS直聘');
      const bridgePanel = authPlatform === 'boss' || authPlatform === 'liepin' ? h('div', { className: 'ir-card', style: { marginBottom: 14, padding: '10px 12px' } },
        h('div', { className: 'ir-label' }, t('job.bridgeTitle')),
        h('p', { className: 'ir-note', style: { marginTop: 6 } }, interpolate(t('job.bridgePlatform'), { platform: bridgePlatformName })),
        h('p', { className: 'ir-note', style: { marginTop: 4 } }, t('job.bridgeInfo')),
        h('div', { className: 'ir-btnRow', style: { marginTop: 8 } },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            disabled: bridgeBusy || busy || resetting || bridgeStatus?.capturing,
            onClick: createBridgePairing,
          }, bridgeBusy ? t('job.bridgeWorking') : t('job.bridgePair')),
          bridgeStatus?.paired || bridgeStatus?.capturing || bridgeStatus?.pending
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              disabled: bridgeBusy || bridgeStatus?.capturing,
              onClick: revokeBridge,
            }, t('job.bridgeDisconnect'))
            : null,
        ),
        bridgeInfo
          ? h('div', { className: 'ir-field', style: { marginTop: 8 } },
            h('label', { className: 'ir-label', htmlFor: 'ir-job-bridge-info' }, t('job.bridgePairData')),
            h('textarea', { id: 'ir-job-bridge-info', className: 'ir-textarea', rows: 2, readOnly: true, value: bridgePairValue }),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: copyBridgeInfo,
            }, bridgeCopied ? t('job.bridgeCopied') : t('job.bridgeCopy')),
          )
          : null,
        bridgeStatus?.pending ? h('p', { className: 'ir-note' }, t('job.bridgeWaiting')) : null,
        bridgeStatus?.paired ? h('p', { className: 'ir-note' }, t('job.bridgeConnected')) : null,
        bridgeStatus?.capturing ? h('p', { className: 'ir-note' }, t('job.bridgeCapturing')) : null,
        bridgeMessage ? h('p', { className: 'ir-note', role: 'status' }, bridgeMessage) : null,
        bridgeError ? h('p', { className: 'ir-note', role: 'alert', style: { color: 'var(--ir-danger, #ef6d7a)' } }, bridgeError) : null,
      ) : null;

      const form = h('div', null,
        h('div', { className: 'ir-field' },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-platform' },
            h(IrIcon, { name: 'link', size: 12 }),
            h('span', null, t('job.platformLabel')),
          ),
          h('select', {
            id: 'ir-job-platform',
            className: 'ir-input',
            value: authPlatform,
            disabled: busy || resetting,
            'aria-describedby': platformLoginUrl ? 'ir-job-platform-help' : undefined,
            onChange: (event) => {
              const nextPlatform = event.target.value;
              if (bridgeStatus?.capturing) {
                // 正在分析时不让切换，避免把扩展提交的 JD 写到错误平台的面板上。
                setBridgeMessage(t('job.bridgeCapturing'));
                return;
              }
              if (bridgeStatus?.paired || bridgeStatus?.pending || bridgeInfo) {
                // 配对码与平台绑定：切换平台时作废旧配对，避免旧平台令牌继续可用。
                if (props.actions?.browserBridgeRevoke) props.actions.browserBridgeRevoke(sessionId, cwd).catch(() => {});
              }
              setAuthPlatform(nextPlatform);
              setBridgeInfo(null);
              setBridgeStatus(null);
              setBridgeError('');
              setBridgeMessage('');
              setBridgeCopied(false);
            },
          },
            h('option', { value: 'none' }, t('job.platformNone')),
            h('option', { value: 'boss' }, t('job.platformBoss')),
            h('option', { value: 'liepin' }, t('job.platformLiepin')),
          ),
        ),
        platformLoginUrl
          ? h('div', { className: 'ir-card', style: { marginBottom: 14, padding: '10px 12px' } },
            h('a', {
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              href: platformLoginUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
            }, h(IrIcon, { name: 'link', size: 12 }), t('job.openLogin')),
            h('p', { id: 'ir-job-platform-help', className: 'ir-note', style: { marginTop: 8 } }, t('job.loginInfo')),
          )
          : null,
        bridgePanel,
        h(ExtensionCard, { t: t, store: props.store, actions: props.actions }),
        h('div', { className: 'ir-field' },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-url' },
            h(IrIcon, { name: 'link', size: 12 }),
            h('span', null, t('job.urlLabel')),
            h('span', { className: 'ir-labelHint' }, t('common.optional')),
          ),
          h('input', {
            id: 'ir-job-url',
            className: 'ir-input',
            type: 'url',
            inputMode: 'url',
            placeholder: t('job.urlPlaceholder'),
            value: url,
            disabled: busy || resetting,
            onChange: (event) => setUrl(event.target.value),
          }),
        ),
        h('div', { className: 'ir-field' },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-text' },
            h(IrIcon, { name: 'resume', size: 12 }),
            h('span', null, t('job.textLabel')),
          ),
          h('textarea', {
            id: 'ir-job-text',
            className: 'ir-textarea',
            placeholder: t('job.textPlaceholder'),
            value: text,
            disabled: busy || resetting,
            onChange: (event) => setText(event.target.value),
          }),
        ),
        h('div', { className: 'ir-btnRow' },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold',
            disabled: busy || resetting || (!url.trim() && !text.trim()),
            onClick: analyze,
          },
            h(IrIcon, { name: 'spark', size: 13 }),
            busy || resetting ? t('job.analyzing') : (analysis ? t('job.reanalyze') : t('job.analyze'))),
          h('span', { className: 'ir-note' }, t('job.caption')),
        ),
        busy
          ? h(TaskProgress, {
            t: t,
            task: state.task && state.task.kind === 'job' ? state.task : null,
            placeholder: t('job.analyzing'),
            hint: t('job.analyzingHint'),
          })
          : null,
      );

      const resultCard = analysis ? h('div', { style: { marginTop: 18 } },
        h(SectionHead, null, t('job.result')),
        h('div', { className: 'ir-card' },
          h('div', { className: 'ir-grid2', style: { marginBottom: 8 } },
            h(Kv, { label: t('job.company'), value: analysis.company, emptyText: t('common.none') }),
            h(Kv, { label: t('job.role'), value: analysis.role, emptyText: t('common.none') }),
            h(Kv, { label: t('job.seniority'), value: analysis.seniority, emptyText: t('common.none') }),
            h(Kv, { label: t('job.domain'), value: analysis.domain, emptyText: t('common.none') }),
          ),
          asArray(analysis.keywords).length
            ? h('div', { style: { marginTop: 10 } },
              h('div', { className: 'ir-label', style: { marginBottom: 6 } }, t('job.keywords')),
              h('div', { className: 'ir-tags' }, asArray(analysis.keywords).map((word, i) => h(Tag, { key: 'k' + i, tone: 'gold' }, String(word)))),
            )
            : null,
          asArray(analysis.mustHave).length
            ? h('div', { style: { marginTop: 12 } },
              h('div', { className: 'ir-label', style: { marginBottom: 6 } }, t('job.must')),
              h('ul', { className: 'ir-list' }, asArray(analysis.mustHave).map((item, i) => h('li', { key: 'm' + i, className: 'ir-li' }, String(item)))),
            )
            : null,
          asArray(analysis.niceToHave).length
            ? h('div', { style: { marginTop: 12 } },
              h('div', { className: 'ir-label', style: { marginBottom: 6 } }, t('job.nice')),
              h('div', { className: 'ir-tags' }, asArray(analysis.niceToHave).map((item, i) => h(Tag, { key: 'n' + i }, String(item)))),
            )
            : null,
          h('div', { style: { marginTop: 12 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: () => setShowFocus((v) => !v),
            }, h(IrIcon, { name: 'layers', size: 12 }), t('job.roundFocus'), h('span', { style: { fontSize: 10, marginLeft: 2 } }, showFocus ? '▾' : '▸')),
            showFocus
              ? h('div', { className: 'ir-grid3', style: { marginTop: 10 } },
                [1, 2, 3].map((n) => h('div', { key: 'rf' + n, className: 'ir-card', style: { padding: '10px 12px' } },
                  h('div', { className: 'ir-label', style: { marginBottom: 6 } }, interpolate(t('job.roundN'), { n: n })),
                  asArray(analysis.roundFocus && analysis.roundFocus[String(n)]).length
                    ? h('ul', { className: 'ir-list' }, asArray(analysis.roundFocus[String(n)]).map((item, i) => h('li', { key: i, className: 'ir-li', style: { fontSize: 11.5 } }, String(item))))
                    : h('p', { className: 'ir-note' }, t('common.none')),
                )),
              )
              : null,
          ),
        ),
      ) : null;

      // 抓取失败（或用户主动粘贴）时，在面板内弹窗里补 JD 文本，而不是顶部横幅。
      const dialog = (jobError || pasteOpen) ? h(Modal, {
        t: t,
        icon: 'link',
        title: t('job.fallbackTitle'),
        subtitle: t('job.fallbackHint'),
        onClose: busy ? null : closeDialog,
      },
        jobError ? h('p', { className: 'ir-modalText' }, jobError.message) : null,
        jobError && jobError.code
          ? h('div', { className: 'ir-modalMeta' },
            h('span', { className: 'ir-modalMetaLabel' }, t('error.codeLabel')),
            h('code', { className: 'ir-modalCode' }, jobError.code))
          : null,
        h('div', { className: 'ir-field', style: { marginTop: 12 } },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-paste' },
            h(IrIcon, { name: 'resume', size: 12 }),
            h('span', null, t('job.pasteLabel')),
          ),
          h('textarea', {
            id: 'ir-job-paste',
            className: 'ir-textarea ir-textarea--tall',
            placeholder: t('job.pastePlaceholder'),
            value: pasteText,
            disabled: busy,
            onChange: (event) => setPasteText(event.target.value),
          }),
        ),
        pasteHint ? h('p', { className: 'ir-note', style: { color: '#f0b8b3' } }, pasteHint) : null,
        h('div', { className: 'ir-modalFoot' },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold ir-btn--sm',
            disabled: busy || !pasteText.trim(),
            onClick: submitPaste,
          },
            h(IrIcon, { name: 'spark', size: 12 }),
            busy ? t('job.analyzing') : t('job.pasteSubmit')),
          job && job.url
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              disabled: busy,
              onClick: retryFetch,
            }, h(IrIcon, { name: 'link', size: 12 }), t('job.retryFetch'))
            : null,
          busy ? null : h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: closeDialog,
          }, t('common.close')),
        ),
      ) : null;

      const manualPrompt = job && !analysis && !busy && !jobError ? h('div', { className: 'ir-card', style: { marginBottom: 14 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h(IrIcon, { name: 'spark', size: 15 }),
          h('div', { className: 'ir-fill' },
            h('div', { className: 'ir-h3', style: { margin: 0 } }, t('job.manualTitle')),
            h('p', { className: 'ir-note', style: { margin: '4px 0 0' } }, t('job.manualHint')),
          ),
          h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: openPaste },
            h(IrIcon, { name: 'resume', size: 12 }), t('job.manualAction')),
        ),
      ) : null;

      return h('div', null,
        h(PanelHeadBlock, { title: t('job.title'), caption: t('job.caption') }),
        manualPrompt,
        form,
        resultCard,
        dialog,
      );
    }

    const ROUND_DEFS = [
      { n: 1, name: 'rounds.r1Name', desc: 'rounds.r1Desc', focus: 'rounds.defaultFocus1' },
      { n: 2, name: 'rounds.r2Name', desc: 'rounds.r2Desc', focus: 'rounds.defaultFocus2' },
      { n: 3, name: 'rounds.r3Name', desc: 'rounds.r3Desc', focus: 'rounds.defaultFocus3' },
    ];

    function roundFocusList(analysis, n, t) {
      const list = asArray(analysis && analysis.roundFocus ? analysis.roundFocus[String(n)] : null).map(String).filter(Boolean);
      if (list.length) return list;
      return [t('rounds.defaultFocus' + n)];
    }

    /**
     * 插件设置卡片：参考答案上限 / 候选人画像字数。
     *
     * 这两项决定“一道题的参考答案写多长、画像写多细”，是用户装完插件最常想调的东西，
     * 所以放进界面而不是让他去改 profile 的 cordis.patch.yml（除了 DSH 不支持写回的情况）。
     */
    /**
     * 浏览器扩展卡片：插件装在别人电脑上时，扩展目录埋在 node_modules 深处，
     * 用户找不到也就没法"加载已解压的扩展程序"。这里给两条出口：
     * 下载 zip（解压即用），或复制到会话目录并把绝对路径显示出来。
     */
    function ExtensionCard(props) {
      const t = props.t || fallbackT;
      const store = props.store || {};
      const actions = props.actions || {};
      const busy = store.busy === 'extension';
      const [result, setResult] = React.useState(null);
      const [copied, setCopied] = React.useState(false);
      // defaultOpen 只给截图/演示场景用，正常使用默认收起。
      const [open, setOpen] = React.useState(Boolean(props.defaultOpen));

      /** base64 → 字节，用于在浏览器里直接触发下载。 */
      function base64ToBytes(text) {
        const binary = typeof atob === 'function' ? atob(text) : '';
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return bytes;
      }

      function saveZip(payload) {
        try {
          const blob = new Blob([base64ToBytes(String(payload.zipBase64 || ''))], { type: 'application/zip' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = String(payload.zipName || 'interview-room-extension.zip');
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch (err) {
          /* 下载失败不影响已经落盘的目录，路径仍然可用 */
        }
      }

      function run(download) {
        if (busy || !actions.exportExtension) return;
        actions.exportExtension().then((payload) => {
          if (!payload) return;
          setResult(payload);
          setCopied(false);
          if (download) saveZip(payload);
        });
      }

      function copyPath() {
        const value = result && result.path ? String(result.path) : '';
        if (!value) return;
        try {
          navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch (err) {
          /* 剪贴板不可用时用户仍可手动选中 */
        }
      }

      const pathText = result && result.path ? String(result.path) : '';
      const fileCount = result && Array.isArray(result.files) ? result.files.length : 0;

      return h('div', { className: 'ir-card', style: { marginTop: 14, padding: '10px 12px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
          h('span', { className: 'ir-cardTitle', style: { margin: 0 } },
            h(IrIcon, { name: 'link', size: 13 }), t('extension.title')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setOpen((prev) => !prev),
          }, h(IrIcon, { name: 'chevronDown', size: 12, style: { transform: open ? 'rotate(180deg)' : 'none' } }),
            open ? t('extension.hide') : t('extension.show')),
        ),
        open
          ? h('div', { style: { marginTop: 10 } },
            h('p', { className: 'ir-note' }, t('extension.hint')),
            h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--gold',
                disabled: busy,
                onClick: () => run(true),
              }, h(IrIcon, { name: 'download', size: 12 }), busy ? t('extension.working') : t('extension.download')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                disabled: busy,
                onClick: () => run(false),
              }, h(IrIcon, { name: 'archive', size: 12 }), t('extension.export')),
            ),
            pathText
              ? h('div', { style: { marginTop: 10 } },
                h('div', { className: 'ir-note' }, t('extension.pathLabel') + '（' + fileCount + ' 个文件）'),
                h('code', {
                  style: {
                    display: 'block',
                    marginTop: 4,
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: 'var(--dsw-alias-bg-sunken, rgba(127,127,127,0.12))',
                    fontSize: 12,
                    wordBreak: 'break-all',
                    userSelect: 'all',
                  },
                }, pathText),
                h('div', { className: 'ir-btnRow', style: { marginTop: 8 } },
                  h('button', {
                    type: 'button',
                    className: 'ir-btn ir-btn--sm ir-btn--ghost',
                    onClick: copyPath,
                  }, copied ? t('extension.copied') : t('extension.copy')),
                  h('span', { className: 'ir-note' }, t('extension.loadHint')),
                ),
              )
              : null,
          )
          : null,
      );
    }

    function RoomSettingsCard(props) {
      const t = props.t || fallbackT;
      const store = props.store || {};
      const actions = props.actions || {};
      const current = store.settings || null;
      const configurable = !!(current && current.configurable);
      const [reference, setReference] = React.useState(current ? current.referenceMaxChars : 600);
      const [profileChars, setProfileChars] = React.useState(current ? current.profileChars : 2000);
      const [result, setResult] = React.useState(null);
      const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
      const busy = store.busy === 'settings-save';

      // 宿主回传新的生效值（含别的窗口改的）时同步输入框。
      React.useEffect(() => {
        if (!current) return;
        setReference(current.referenceMaxChars);
        setProfileChars(current.profileChars);
      }, [current && current.referenceMaxChars, current && current.profileChars]);

      if (!current) return null;
      const dirty = toInt(reference, 0) !== current.referenceMaxChars || toInt(profileChars, 0) !== current.profileChars;

      function save() {
        setResult(null);
        const task = actions.saveSettings
          ? actions.saveSettings({ referenceMaxChars: toInt(reference, 600), profileChars: toInt(profileChars, 2000) })
          : Promise.resolve({ ok: false, message: '' });
        task.then((out) => setResult(out || null));
      }

      return h('div', { className: 'ir-card', style: { marginTop: 14, padding: '10px 12px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
          h('span', { className: 'ir-cardTitle', style: { margin: 0 } },
            h(IrIcon, { name: 'sliders', size: 13 }), t('rounds.settingsTitle')),
          configurable ? null : h('span', { className: 'ir-tag' }, t('rounds.settingsReadonly')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setOpen((prev) => !prev),
          }, h(IrIcon, { name: 'chevronDown', size: 12, style: { transform: open ? 'rotate(180deg)' : 'none' } }),
            open ? t('rounds.settingsHide') : t('rounds.settingsShow')),
        ),
        open
          ? h('div', { style: { marginTop: 10 } },
            h('div', { className: 'ir-field' },
              h('label', { className: 'ir-label' }, t('rounds.settingsReference')),
              h('input', {
                className: 'ir-input',
                type: 'number',
                min: 200,
                max: 2000,
                step: 100,
                value: String(reference),
                disabled: !configurable || busy,
                onChange: (event) => setReference(clamp(toInt(event.target.value, 600), 200, 2000)),
              }),
              h('p', { className: 'ir-note', style: { marginTop: 4 } }, t('rounds.settingsReferenceHint')),
            ),
            h('div', { className: 'ir-field', style: { marginTop: 10 } },
              h('label', { className: 'ir-label' }, t('rounds.settingsProfile')),
              h('input', {
                className: 'ir-input',
                type: 'number',
                min: 600,
                max: 4000,
                step: 200,
                value: String(profileChars),
                disabled: !configurable || busy,
                onChange: (event) => setProfileChars(clamp(toInt(event.target.value, 2000), 600, 4000)),
              }),
              h('p', { className: 'ir-note', style: { marginTop: 4 } }, t('rounds.settingsProfileHint')),
            ),
            h('div', { className: 'ir-btnRow', style: { marginTop: 12 } },
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                disabled: !configurable || busy || !dirty,
                onClick: save,
              }, h(IrIcon, { name: 'check', size: 12 }), busy ? t('rounds.settingsSaving') : t('rounds.settingsSave')),
              h('span', { className: 'ir-note' },
                !configurable
                  ? t('rounds.settingsReadonly')
                  : (result && result.message ? result.message : t('rounds.settingsRestartHint'))),
            ),
          )
          : null,
      );
    }

    /** 面试轮次面板：选题 → 生成题目 → 全部/Top N → 开始面试。 */
    function RoundsPanel(props) {      const t = props.t || fallbackT;
      const state = props.state || {};
      const analysis = state.job && state.job.analysis ? state.job.analysis : null;
      const plan = state.plan || null;
      const questions = asArray(plan && plan.questions);
      const total = questions.length;
      const maxSelectable = plan && plan.maxSelectable ? Math.max(1, toInt(plan.maxSelectable, total || 1)) : Math.max(1, total || 1);
      const busyPlan = props.store && props.store.busy === 'plan';
      const busyStart = props.store && props.store.busy === 'start';
      const busyReset = props.store && props.store.busy === 'reset-step';
      // /plan 回传的 modelUsed：让用户核对切换模型后是否真的换了出题模型。
      const planModel = props.store && props.store.planModel ? props.store.planModel : null;
      const planModelText = planModel
        ? [planModel.provider, planModel.model].filter(Boolean).join(' / ')
        : '';

      const initialRounds = asArray(state.rounds).length ? asArray(state.rounds).map((n) => toInt(n, 0)) : [];
      const [selected, setSelected] = React.useState(initialRounds);
      const [mode, setMode] = React.useState(plan && plan.mode === 'top' ? 'top' : 'all');
      const [topN, setTopN] = React.useState(Math.min(3, Math.max(1, total || 3)));
      /** 生成前设置的题量：null = 全部（按职级/JD 自动算，上限 20）。 */
      const [planCount, setPlanCount] = React.useState(plan && Number.isFinite(plan.top) && plan.top > 0 ? plan.top : null);
      const [showPoints, setShowPoints] = React.useState(false);
      const [showProfile, setShowProfile] = React.useState(false);
      // 候选人画像：出题前通读整份简历生成，卡片可展开查看全文。
      const profile = state.resumeProfile && typeof state.resumeProfile.text === 'string' ? state.resumeProfile : null;

      // 每次都按最新的 state.rounds 同步勾选：回退/还原/换档后不保留上一次的选择。
      React.useEffect(() => {
        setSelected(asArray(state.rounds).map((n) => toInt(n, 0)).filter((n) => n > 0));
      }, [state.rounds]);

      React.useEffect(() => {
        if (total > 0) setTopN((prev) => Math.min(Math.max(prev, 1), maxSelectable));
      }, [total, maxSelectable]);

      function toggleRound(n) {
        setSelected((prev) => {
          const exists = prev.indexOf(n) >= 0;
          const next = exists ? prev.filter((x) => x !== n) : prev.concat([n]).sort();
          return next;
        });
      }

      /**
       * 生成题目。统一走 regeneratePlan：先回退 rounds（清题目/作答/报告/优化稿），
       * 再保存轮次并重新出题；首次生成时回退是空操作，行为一致。
       */
      function generate() {
        if (busyPlan || busyReset) return;
        if (!selected.length) return;
        if (planCount !== null && planCount < selected.length) return;
        const actions = props.actions || {};
        const run = actions.regeneratePlan || actions.generatePlan;
        if (run) run(selected, planCount);
      }

      /** 生成过程中“停止并直接面试”：先打断出题，再用已生成的题进入面试。 */
      function stopAndStart() {
        const actions = props.actions || {};
        const stopped = typeof actions.stopPlan === 'function' ? actions.stopPlan() : Promise.resolve(null);
        Promise.resolve(stopped).catch(() => null).then(() => {
          if (typeof actions.startInterview !== 'function') return null;
          return actions.startInterview({ mode: 'all', rounds: selected });
        }).then((envelope) => {
          if (envelope && typeof props.onEnterInterview === 'function') props.onEnterInterview();
        }).catch(() => { /* 失败由通知条/步骤弹窗提示 */ });
      }

      function startInterview() {
        if (busyStart) return;
        const payload = mode === 'top'
          ? { mode: 'top', n: clamp(topN, 1, maxSelectable), rounds: selected }
          : { mode: 'all', rounds: selected };
        if (props.actions && props.actions.startInterview) {
          Promise.resolve(props.actions.startInterview(payload)).then((envelope) => {
            if (envelope && typeof props.onEnterInterview === 'function') props.onEnterInterview();
          });
        }
      }

      const cards = ROUND_DEFS.map((def) => {
        const on = selected.indexOf(def.n) >= 0;
        const focus = roundFocusList(analysis, def.n, t).slice(0, 4);
        return h('button', {
          key: 'r' + def.n,
          type: 'button',
          className: 'ir-roundCard',
          'data-on': on ? '1' : '0',
          'aria-pressed': on ? 'true' : 'false',
          onClick: () => toggleRound(def.n),
        },
          h('span', { className: 'ir-roundTop' },
            h('span', { className: 'ir-roundNum' }, String(def.n)),
            h('span', { className: 'ir-roundName' }, t(def.name)),
            h('span', { className: 'ir-roundCheck' }, on ? '✓' : ''),
          ),
          h('span', { className: 'ir-roundDesc' }, t(def.desc)),
          h('span', { className: 'ir-focusList' },
            focus.map((item, i) => h('span', { key: i, className: 'ir-tag' }, String(item))),
          ),
        );
      });

      const planBlock = plan && total ? h('div', { style: { marginTop: 20 } },
        h(SectionHead, null, t('rounds.planTitle')),
        planModelText
          ? h('div', { className: 'ir-btnRow', style: { marginBottom: 10 } },
            h('span', { className: 'ir-tag ir-tag--gold' },
              h(IrIcon, { name: 'cpu', size: 10 }),
              interpolate(t('rounds.planModel'), { model: planModelText })),
          )
          : null,
        h('div', { className: 'ir-planTotal', style: { marginBottom: 12 } },
          h('span', { className: 'ir-big' }, String(total)),
          h('span', { style: { fontSize: 12, color: '#d8d2c4' } }, interpolate(t('rounds.planTotal'), { count: total })),
          h('span', { className: 'ir-note', style: { marginLeft: 'auto' } }, t('rounds.planHint')),
        ),
        h('div', { className: 'ir-btnRow', style: { marginBottom: 10 } },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setShowPoints((v) => !v),
          }, h(IrIcon, { name: 'layers', size: 12 }), t(showPoints ? 'rounds.collapse' : 'rounds.expand')),
        ),
        h('div', { style: { maxHeight: 330, overflowY: 'auto', paddingRight: 4 } },
          questions.map((question, index) => h('div', { key: question.id || 'q' + index, className: 'ir-qRow' },
            h('span', { className: 'ir-qRank' }, String(index + 1)),
            h('div', { className: 'ir-qMain' },
              h('p', { className: 'ir-qText' }, String(question.question || '')),
              h('div', { className: 'ir-qMeta' },
                h('span', { className: 'ir-badge ir-badge--gold' }, interpolate(t('interview.roundBadge'), { n: question.round || 1 })),
                question.category ? h('span', { className: 'ir-badge' }, String(question.category)) : null,
                h('span', null, t('rounds.relevance')),
                h(Meter, { value: toInt(question.relevance, 0) }),
              ),
              showPoints && asArray(question.points).length
                ? h('div', { className: 'ir-tags', style: { marginTop: 4 } },
                  asArray(question.points).map((point, i) => h(Tag, { key: i }, String(point))))
                : null,
            ),
          )),
        ),
        h('div', { className: 'ir-card', style: { marginTop: 14 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('span', { className: 'ir-seg' },
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': mode === 'all' ? '1' : '0',
                onClick: () => setMode('all'),
              }, t('rounds.modeAll')),
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': mode === 'top' ? '1' : '0',
                onClick: () => setMode('top'),
              }, t('rounds.modeTop')),
            ),
            h('span', { className: 'ir-spacer' }),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              disabled: busyStart,
              onClick: startInterview,
            }, h(IrIcon, { name: 'play', size: 12 }), busyStart ? t('rounds.starting') : t('rounds.start')),
          ),
          mode === 'top'
            ? h('div', { className: 'ir-sliderRow' },
              h('span', { className: 'ir-note', style: { flex: 'none' } }, interpolate(t('rounds.topN'), { n: clamp(topN, 1, maxSelectable) })),
              h('input', {
                className: 'ir-slider',
                type: 'range',
                min: 1,
                max: maxSelectable,
                value: clamp(topN, 1, maxSelectable),
                'aria-label': t('rounds.modeTop'),
                onChange: (event) => setTopN(clamp(toInt(event.target.value, 1), 1, maxSelectable)),
                style: { background: 'linear-gradient(90deg,#d9b26a ' + Math.round(((clamp(topN, 1, maxSelectable) - 1) / Math.max(1, maxSelectable - 1)) * 100) + '%,rgba(235,214,176,.16) 0%)' },
              }),
              h('span', { className: 'ir-sliderVal' }, String(clamp(topN, 1, maxSelectable)) + ' / ' + String(total)),
            )
            : null,
        ),
      ) : null;

      const activeBlock = state.active && asArray(state.active.questionIds).length
        ? h('div', { className: 'ir-card', style: { marginTop: 14, borderColor: 'rgba(217,178,106,.36)' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('span', { className: 'ir-live', 'data-live': '1' }, h('span', { className: 'ir-liveDot' }), t('rounds.start')),
            h('span', { className: 'ir-note' }, interpolate(t('rounds.planTotal'), { count: asArray(state.active.questionIds).length })),
            h('span', { className: 'ir-spacer' }),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--gold',
              onClick: () => { if (typeof props.onEnterInterview === 'function') props.onEnterInterview(); },
            }, h(IrIcon, { name: 'play', size: 11 }), t('interview.next')),
          ),
        )
        : null;

      const profileBlock = profile
        ? h('div', { className: 'ir-card', style: { marginBottom: 14, padding: '10px 12px' } },
          h('div', { className: 'ir-btnRow', style: { justifyContent: 'space-between', alignItems: 'center' } },
            h('span', { className: 'ir-tag ir-tag--gold' },
              h(IrIcon, { name: 'user', size: 10 }),
              interpolate(t('rounds.profileTitle'), { chars: toInt(profile.chars, 0) || (profile.text || '').length })),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: () => setShowProfile((value) => !value),
            }, h(IrIcon, { name: 'layers', size: 12 }), t(showProfile ? 'rounds.collapse' : 'rounds.expand')),
          ),
          h('div', { className: 'ir-note', style: { marginTop: 6 } },
            profile.fallback ? t('rounds.profileFallback') : t('rounds.profileHint')),
          showProfile
            ? h('div', {
              style: {
                marginTop: 8,
                maxHeight: 260,
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                fontSize: 12,
                lineHeight: 1.7,
                color: 'var(--ir-ink)',
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--ir-line-soft)',
              },
            }, profile.text)
            : null,
        )
        : null;

      return h('div', null,
        h(PanelHeadBlock, { title: t('rounds.title'), caption: t('rounds.caption') }),
        profileBlock,
        asArray(state.rounds).length ? h('div', { style: { marginBottom: 10 } },
          h('span', { className: 'ir-tag ir-tag--gold' }, interpolate(t('rounds.selected'), { count: asArray(state.rounds).length })),
        ) : null,
        h('div', { className: 'ir-grid3' }, cards),
        /* 生成前设置题量：全部（自动）或指定 N 题；指定时会严格按 N 生成，省时间也省次数。 */
        h('div', { className: 'ir-card', style: { marginTop: 14, padding: '10px 12px' } },
          h('div', { className: 'ir-btnRow', style: { alignItems: 'center', flexWrap: 'wrap' } },
            h('span', { className: 'ir-note', style: { flex: 'none' } }, t('rounds.planCountLabel')),
            h('span', { className: 'ir-seg' },
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': planCount === null ? '1' : '0',
                disabled: busyPlan,
                onClick: () => setPlanCount(null),
              }, t('rounds.planCountAll')),
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': planCount !== null ? '1' : '0',
                disabled: busyPlan,
                onClick: () => setPlanCount((prev) => prev ?? Math.max(1, selected.length || 1)),
              }, t('rounds.planCountTop')),
            ),
            planCount !== null
              ? h('input', {
                className: 'ir-input',
                type: 'number',
                min: 1,
                max: 20,
                value: String(planCount),
                disabled: busyPlan,
                style: { width: 72, flex: 'none', padding: '6px 8px', textAlign: 'center' },
                'aria-label': t('rounds.planCountTop'),
                onChange: (event) => setPlanCount(clamp(toInt(event.target.value, 1), 1, 20)),
              })
              : null,
            planCount !== null
              ? h('span', { className: 'ir-note', style: { flex: 'none' } }, interpolate(t('rounds.planCountHint'), { max: 20 }))
              : null,
          ),
          planCount !== null && planCount < selected.length
            ? h('p', { className: 'ir-note', style: { color: '#f0b8b3', margin: '8px 0 0' } },
              interpolate(t('rounds.planCountTooSmall'), { rounds: selected.length }))
            : null,
        ),
        h('div', { className: 'ir-btnRow', style: { marginTop: 14 } },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold',
            disabled: busyPlan || busyReset || !selected.length || (planCount !== null && planCount < selected.length),
            onClick: generate,
          }, h(IrIcon, { name: 'spark', size: 13 }),
            busyPlan ? t('rounds.generating') : (total ? t('rounds.regenerate') : t('rounds.generate'))),
          h('span', { className: 'ir-note' }, !selected.length ? t('rounds.needOne') : t('rounds.generatingHint')),
        ),
        busyPlan
          ? h(TaskProgress, {
            t: t,
            task: state.task && state.task.kind === 'plan' ? state.task : null,
            placeholder: t('rounds.generating'),
            hint: t('rounds.generatingHint'),
          })
          : null,
        busyPlan
          ? h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: stopAndStart,
            }, h(IrIcon, { name: 'stop', size: 12 }), t('rounds.stopAndStart')),
            h('span', { className: 'ir-note' }, t('rounds.stopHint')),
          )
          : null,
        h(RoomSettingsCard, { t: t, store: props.store, actions: props.actions }),
        activeBlock,
        planBlock,
        !plan && !busyPlan
          ? h('div', { style: { marginTop: 18 } },
            h(EmptyState, { t: t, icon: 'layers', title: t('rounds.missing'), text: t('rounds.missingHint') }))
          : null,
      );
    }
/* ---- 72-panels-report.js ---- */
    /* ========================================================================
     * 面板：评分报告 / 简历优化
     * ====================================================================== */

    function pickArtifactFiles(report, files) {
      const out = { md: '', html: '', pdf: '' };
      const keys = ['md', 'html', 'pdf'];
      const direct = report && report.files && typeof report.files === 'object' ? report.files : null;
      const nested = files && files.report && typeof files.report === 'object' ? files.report : null;
      const loose = files && typeof files === 'object' ? files : null;
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        if (direct && nonEmpty(direct[key])) out[key] = direct[key];
        else if (nested && nonEmpty(nested[key])) out[key] = nested[key];
        else if (loose && nonEmpty(loose[key])) out[key] = loose[key];
      }
      return out;
    }

    function pickPlanQuestions(state) {
      const plan = state && state.plan ? state.plan : null;
      const questions = asArray(plan && plan.questions);
      const active = state && state.active ? state.active : null;
      const ids = asArray(active && active.questionIds).map(String);
      if (!ids.length) return questions;
      const map = {};
      for (let i = 0; i < questions.length; i += 1) map[String(questions[i].id)] = questions[i];
      const out = [];
      for (let i = 0; i < ids.length; i += 1) {
        if (map[ids[i]]) out.push(map[ids[i]]);
      }
      return out.length ? out : questions;
    }

    function answerScore(answer) {
      if (!answer || !answer.score) return null;
      return answer.score;
    }

    function scoreOf(answer) {
      const score = answerScore(answer);
      if (!score) return null;
      const value = typeof score.total === 'number' ? score.total : Number(score.total);
      return Number.isFinite(value) ? clamp(value, 0, 100) : null;
    }

    function dimensionEntries(score) {
      const dims = score && score.dimensions && typeof score.dimensions === 'object' ? score.dimensions : {};
      const out = [];
      for (const key of Object.keys(dims)) {
        const value = Number(dims[key]);
        if (Number.isFinite(value)) out.push({ name: key, value: clamp(value, 0, 100) });
      }
      return out;
    }

    function AnswerBlock(props) {
      const t = props.t || fallbackT;
      const value = props.value;
      const empty = !nonEmpty(value);
      return h('div', { className: 'ir-block' },
        h('p', { className: 'ir-blockTitle' }, props.title || ''),
        h('p', { className: 'ir-quote' + (empty ? ' ir-quote--muted' : '') }, empty ? (props.emptyText || t('report.noAnswerText')) : value),
      );
    }

    function AnswerAccordion(props) {
      const t = props.t || fallbackT;
      const question = props.question || {};
      const answer = props.answer || null;
      const score = answerScore(answer);
      const total = scoreOf(answer);
      const open = !!props.open;

      return h('div', { className: 'ir-acc', 'data-open': open ? '1' : '0' },
        h('button', {
          type: 'button',
          className: 'ir-accHead',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => { if (typeof props.onToggle === 'function') props.onToggle(question.id); },
        },
          h('span', { className: 'ir-accChev' }, h(IrIcon, { name: 'chevron', size: 11 })),
          h('span', { className: 'ir-accQ' }, String(question.question || '')),
          question.round ? h('span', { className: 'ir-badge' }, interpolate(t('report.roundN'), { n: question.round })) : null,
          total !== null
            ? h('span', { className: 'ir-badge ir-badge--gold' }, String(Math.round(total)) + ' ' + t('common.points'))
            : h('span', { className: 'ir-badge' }, t('report.noAnswerText')),
        ),
        open
          ? h('div', { className: 'ir-accBody' },
            h('div', { className: 'ir-grid2', style: { gap: 10 } },
              h(AnswerBlock, { t: t, title: t('report.myAnswer'), value: answer && answer.text, emptyText: t('report.noAnswerText') }),
              h(AnswerBlock, { t: t, title: t('report.reference'), value: question.reference, emptyText: t('common.none') }),
            ),
            total !== null
              ? h('div', { className: 'ir-block', style: { display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' } },
                h(Ring, { value: total, size: 56, strokeWidth: 5, caption: t('report.score') }),
                h('div', { className: 'ir-dims', style: { minWidth: 200 } },
                  dimensionEntries(score).map((dim) => h('div', { key: dim.name, className: 'ir-dimRow' },
                    h('span', { className: 'ir-dimName' }, dim.name),
                    h('span', { className: 'ir-meterTrack', style: { flex: 1 } }, h('span', { className: 'ir-meterFill', style: { width: dim.value + '%' } })),
                    h('span', { className: 'ir-dimVal' }, String(Math.round(dim.value))),
                  )),
                ),
              )
              : null,
            (score && asArray(score.hit).length) || (score && asArray(score.miss).length)
              ? h('div', { className: 'ir-grid2', style: { gap: 10, marginTop: 2 } },
                h('div', { className: 'ir-block', style: { marginTop: 8 } },
                  h('p', { className: 'ir-blockTitle' }, t('report.hitPoints')),
                  h('div', { className: 'ir-tags' }, asArray(score && score.hit).map((item, i) => h(Tag, { key: 'h' + i, tone: 'green' }, String(item)))),
                ),
                h('div', { className: 'ir-block', style: { marginTop: 8 } },
                  h('p', { className: 'ir-blockTitle' }, t('report.missPoints')),
                  h('div', { className: 'ir-tags' }, asArray(score && score.miss).map((item, i) => h(Tag, { key: 'x' + i, tone: 'rose' }, String(item)))),
                ),
              )
              : null,
            score && nonEmpty(score.betterAnswer)
              ? h(AnswerBlock, { t: t, title: t('interview.reference'), value: score.betterAnswer })
              : null,
            score && asArray(score.advice).length
              ? h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('report.advice')),
                h('ul', { className: 'ir-list' }, asArray(score.advice).map((item, i) => h('li', { key: 'a' + i, className: 'ir-li' }, String(item)))),
              )
              : null,
            score && nonEmpty(score.advice) && typeof score.advice === 'string'
              ? h(AnswerBlock, { t: t, title: t('report.advice'), value: score.advice })
              : null,
          )
          : null,
      );
    }

    /** 评分报告面板。 */
    function ReportPanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const report = state.report || null;
      const busy = props.store && props.store.busy === 'report';
      const questions = pickPlanQuestions(state);
      const answers = state.answers || {};
      const answeredCount = questions.filter((q) => answers[String(q.id)] && nonEmpty(answers[String(q.id)].text)).length;
      const artifact = pickArtifactFiles(report, props.files);
      const [openIds, setOpenIds] = React.useState([]);
      // 重新生成报告时先回退 report（只清报告+优化稿，保留作答），再重新生成。
      const [resetting, setResetting] = React.useState(false);

      function generateReport() {
        if (busy || resetting) return;
        const actions = props.actions || {};
        if (!actions.generateReport) return;
        if (!report || !actions.resetStep) {
          actions.generateReport();
          return;
        }
        setResetting(true);
        actions.resetStep('report').then((result) => {
          setResetting(false);
          if (result) actions.generateReport();
        }).catch(() => setResetting(false));
      }

      function toggle(id) {
        const key = String(id);
        setOpenIds((prev) => (prev.indexOf(key) >= 0 ? prev.filter((x) => x !== key) : prev.concat([key])));
      }

      function expandAll() {
        setOpenIds(questions.map((q) => String(q.id)));
      }

      function collapseAll() {
        setOpenIds([]);
      }

      function download(kind) {
        const path = artifact[kind];
        if (!path) {
          if (props.actions && props.actions.openArtifact) { /* 无文件时不跳转 */ }
          return;
        }
        if (props.actions && props.actions.openArtifact) props.actions.openArtifact(path);
      }

      const exportRow = h('div', { className: 'ir-export' },
        h('span', { className: 'ir-exportLabel' }, t('report.export')),
        h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !artifact.md, onClick: () => download('md') },
          h(IrIcon, { name: 'download', size: 12 }), t('report.exportMd')),
        h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !artifact.html, onClick: () => download('html') },
          h(IrIcon, { name: 'download', size: 12 }), t('report.exportHtml')),
        h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !artifact.pdf, onClick: () => download('pdf') },
          h(IrIcon, { name: 'download', size: 12 }), t('report.exportPdf')),
        (!artifact.md && !artifact.html && !artifact.pdf) ? h('span', { className: 'ir-note' }, t('optimize.noFile')) : null,
      );

      if (busy) {
        const task = state.task && state.task.kind === 'report' ? state.task : null;
        return h('div', null,
          h(PanelHeadBlock, { title: t('report.title'), caption: t('report.caption') }),
          h(TaskProgress, {
            t: t,
            task: task,
            placeholder: t('report.generating'),
            hint: t('report.generatingHint'),
          }),
        );
      }

      if (!report) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('report.title'), caption: t('report.caption') }),
          h(EmptyState, { t: t, icon: 'chart', title: t('report.noReport'), text: t('report.noReportHint') },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              style: { marginTop: 6 },
              disabled: answeredCount === 0 || resetting,
              onClick: generateReport,
            }, h(IrIcon, { name: 'spark', size: 13 }), t('report.generate')),
            h('span', { className: 'ir-note' }, interpolate(t('report.answeredN'), { n: answeredCount }) + (answeredCount === 0 ? ' · ' + t('report.needAnswers') : '')),
          ),
        );
      }

      const overall = clamp(toInt(report.overallScore, 0), 0, 100);
      const match = clamp(toInt(report.matchScore, 0), 0, 100);
      const roundScores = report.roundScores && typeof report.roundScores === 'object' ? report.roundScores : {};
      const roundKeys = Object.keys(roundScores);

      return h('div', null,
        h(PanelHeadBlock, { title: t('report.title'), caption: t('report.caption') }),
        h('div', { className: 'ir-card', style: { marginBottom: 14 } },
          h('div', { className: 'ir-fbHead' },
            h(Ring, { value: overall, size: 84, strokeWidth: 7, caption: t('report.overall') }),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 190, flex: 1 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
                h('span', { className: 'ir-label' }, t('report.match')),
                h('span', { className: 'ir-big', style: { fontSize: 22 } }, String(match)),
                h(Meter, { value: match }),
              ),
              h('div', { className: 'ir-tags' },
                h(Tag, { tone: 'gold' }, interpolate(t('report.answeredN'), { n: answeredCount })),
                report.createdAt ? h(Tag, null, interpolate(t('report.generatedAt'), { time: fmtTime(Number(report.createdAt)) || fmtDate(Number(report.createdAt)) })) : null,
              ),
            ),
          ),
          nonEmpty(report.summary) ? h('p', { className: 'ir-p', style: { marginTop: 12 } }, report.summary) : null,
        ),
        roundKeys.length
          ? h('div', null,
            h(SectionHead, null, t('report.roundScores')),
            h('div', { className: 'ir-card' },
              roundKeys.map((key) => h(BarRow, {
                key: 'rs' + key,
                label: interpolate(t('report.roundN'), { n: key }),
                value: clamp(toInt(roundScores[key], 0), 0, 100),
              })),
            ),
          )
          : null,
        (asArray(report.strengths).length || asArray(report.risks).length)
          ? h('div', { className: 'ir-grid2', style: { marginTop: 4 } },
            h('div', { style: { marginTop: 16 } },
              h(SectionHead, null, t('report.strengths')),
              h('div', { className: 'ir-tags' }, asArray(report.strengths).map((item, i) => h(Tag, { key: 's' + i, tone: 'green' }, String(item)))),
            ),
            h('div', { style: { marginTop: 16 } },
              h(SectionHead, null, t('report.risks')),
              h('div', { className: 'ir-tags' }, asArray(report.risks).map((item, i) => h(Tag, { key: 'r' + i, tone: 'rose' }, String(item)))),
            ),
          )
          : null,
        asArray(report.suggestions).length
          ? h('div', null,
            h(SectionHead, null, t('report.suggestions')),
            h('ul', { className: 'ir-list' }, asArray(report.suggestions).map((item, i) => {
              const title = item && item.title ? String(item.title) : '';
              const detail = item && item.detail ? String(item.detail) : '';
              const priority = item && item.priority ? String(item.priority) : '';
              return h('li', { key: 'sg' + i, className: 'ir-li' },
                priority ? h('span', { className: 'ir-tag ir-tag--gold', style: { marginRight: 6 } }, priority) : null,
                h('strong', { style: { color: '#efe7d6' } }, title),
                detail ? h('span', { style: { color: 'rgba(214,208,193,.86)' } }, '：' + detail) : null,
              );
            })),
          )
          : null,
        asArray(report.learningPlan).length
          ? h('div', null,
            h(SectionHead, null, t('report.learning')),
            h('ul', { className: 'ir-list' }, asArray(report.learningPlan).map((item, i) => h('li', { key: 'lp' + i, className: 'ir-li' },
              h('strong', { style: { color: '#efe7d6' } }, String(item.topic || '')),
              item.why ? h('span', null, ' · ' + String(item.why)) : null,
              item.how ? h('span', { style: { color: 'rgba(217,178,106,.86)' } }, ' → ' + String(item.how)) : null,
            ))),
          )
          : null,
        h('div', { style: { marginTop: 20 } },
          h(SectionHead, null, t('report.detail')),
          h('div', { className: 'ir-btnRow', style: { marginBottom: 9 } },
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: expandAll }, t('report.expandAll')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: collapseAll }, t('report.collapseAll')),
          ),
          questions.length
            ? questions.map((question) => h(AnswerAccordion, {
              key: String(question.id),
              t: t,
              question: question,
              answer: answers[String(question.id)] || null,
              open: openIds.indexOf(String(question.id)) >= 0,
              onToggle: toggle,
            }))
            : h('p', { className: 'ir-note' }, t('rounds.missing')),
        ),
        h('div', { style: { marginTop: 20 } },
          h(SectionHead, null, t('report.export')),
          exportRow,
          h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm',
              disabled: busy || resetting,
              onClick: generateReport,
            }, h(IrIcon, { name: 'refresh', size: 12 }), resetting ? t('report.regenerating') : t('report.regenerate')),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--gold',
              onClick: () => { if (typeof props.onOpenPanel === 'function') props.onOpenPanel('optimize'); },
            }, h(IrIcon, { name: 'wand', size: 12 }), t('optimize.title')),
          ),
        ),
      );
    }

    /** 简历优化面板。 */
    function OptimizePanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const optimized = state.optimized || null;
      const report = state.report || null;
      const busy = props.store && props.store.busy === 'optimize';
      const changes = asArray(optimized && optimized.changes);
      // 优化是最慢的一步，超过 150 秒给出「继续等待 / 重试」的软提示，避免像卡死。
      const nowTick = useNow(5000);
      const [keepWaiting, setKeepWaiting] = React.useState(false);
      const busyAt = props.store && props.store.busyAt ? props.store.busyAt : 0;
      const waited = busy && busyAt ? Math.max(0, Math.floor((nowTick - busyAt) / 1000)) : 0;
      const slow = busy && waited >= 150;
      React.useEffect(() => {
        if (!busy) setKeepWaiting(false);
      }, [busy]);

      const compare = optimized && optimized.compare && typeof optimized.compare === 'object' ? optimized.compare : {};
      const filePath = optimized && nonEmpty(optimized.file) ? optimized.file : '';

      function download(path) {
        if (!path) return;
        if (props.actions && props.actions.openArtifact) props.actions.openArtifact(path);
      }

      // 重新优化时先回退 optimize（只清优化稿与对比文件），再重新生成。
      const [resetting, setResetting] = React.useState(false);

      function runOptimize() {
        if (busy || resetting) return;
        const actions = props.actions || {};
        if (!actions.optimize) return;
        if (!optimized || !actions.resetStep) {
          actions.optimize();
          return;
        }
        setResetting(true);
        actions.resetStep('optimize').then((result) => {
          setResetting(false);
          if (result) actions.optimize();
        }).catch(() => setResetting(false));
      }

      if (busy) {
        const task = state.task && state.task.kind === 'optimize' ? state.task : null;
        const draftSections = task && task.draft && Array.isArray(task.draft.sections) ? task.draft.sections : [];
        return h('div', null,
          h(PanelHeadBlock, { title: t('optimize.title'), caption: t('optimize.caption') }),
          h(TaskProgress, {
            t: t,
            task: task,
            placeholder: t('optimize.generating'),
            hint: t('optimize.generatingHint'),
          },
            /* 已改写的板块实时列出来，让等待过程可见而不是只有转圈。 */
            draftSections.length
              ? h('div', { className: 'ir-taskList' },
                draftSections.slice(-6).map((section, index) => h('div', {
                  key: 'draft' + index,
                  className: 'ir-taskItem',
                },
                  h('span', { className: 'ir-taskItemTitle' }, String(section && section.heading ? section.heading : t('optimize.section'))),
                  h('span', { className: 'ir-taskItemCount' }, String(asArray(section && section.lines).length)),
                )),
              )
              : null,
          ),
          slow && !keepWaiting
            ? h('div', { className: 'ir-slowHint', style: { marginTop: 14 } },
              h('span', null, interpolate(t('optimize.slowHint'), { seconds: waited })),
              h('span', { className: 'ir-spacer' }),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                onClick: () => setKeepWaiting(true),
              }, t('optimize.keepWaiting')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--gold',
                onClick: () => { if (props.actions && props.actions.optimize) props.actions.optimize(); },
              }, t('optimize.retry'))
            )
            : null,
        );
      }

      if (!optimized) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('optimize.title'), caption: t('optimize.caption') }),
          h(EmptyState, { t: t, icon: 'wand', title: t('optimize.missing'), text: t('optimize.missingHint') },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              style: { marginTop: 6 },
              disabled: resetting,
              onClick: runOptimize,
            }, h(IrIcon, { name: 'wand', size: 13 }), t('optimize.generate')),
            !report ? h('span', { className: 'ir-note' }, t('optimize.needReport')) : null,
          ),
        );
      }

      return h('div', null,
        h(PanelHeadBlock, { title: t('optimize.title'), caption: t('optimize.caption') }),
        h('div', { className: 'ir-card', style: { marginBottom: 14 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h(Tag, { tone: 'green', icon: 'check' }, t('optimize.done')),
            optimized.format ? h(Tag, null, interpolate(t('optimize.fileFormat'), { format: String(optimized.format) })) : null,
            h(Tag, { tone: 'gold' }, interpolate(t('optimize.changeCount'), { count: changes.length })),
            h('span', { className: 'ir-spacer' }),
            filePath ? h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--gold', onClick: () => download(filePath) },
              h(IrIcon, { name: 'download', size: 12 }), t('optimize.download')) : null,
          ),
          h('p', { className: 'ir-note', style: { marginTop: 8 } }, t('optimize.downloadHint')),
        ),
        changes.length
          ? h('div', null,
            h(SectionHead, null, t('optimize.changes')),
            changes.map((change, index) => h('div', { key: 'chg' + index, className: 'ir-diff' },
              h('div', { className: 'ir-diffTop' },
                h('span', { className: 'ir-diffSection' }, String(change.section || interpolate(t('optimize.section'), { n: index + 1 }))),
                change.reason ? h('span', { className: 'ir-note', style: { marginLeft: 'auto' } }, String(change.reason)) : null,
              ),
              h('div', { className: 'ir-diffGrid' },
                h('div', { className: 'ir-diffCol', 'data-kind': 'before' },
                  h('span', { className: 'ir-diffLabel' }, t('optimize.before')),
                  h('p', { className: 'ir-diffText ir-diffText--before' }, String(change.before || t('common.none'))),
                ),
                h('div', { className: 'ir-diffCol', 'data-kind': 'after' },
                  h('span', { className: 'ir-diffLabel' }, t('optimize.after')),
                  h('p', { className: 'ir-diffText ir-diffText--after' }, String(change.after || t('common.none'))),
                ),
              ),
              change.reason
                ? h('div', { className: 'ir-diffReason' }, h(IrIcon, { name: 'spark', size: 12 }), h('span', null, String(change.reason)))
                : null,
            )),
          )
          : h('p', { className: 'ir-note' }, t('common.empty')),
        h('div', { style: { marginTop: 18 } },
          h(SectionHead, null, t('optimize.compare')),
          h('div', { className: 'ir-export' },
            h('span', { className: 'ir-exportLabel' }, t('optimize.compare')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !nonEmpty(compare.md), onClick: () => download(compare.md) }, t('optimize.compareMd')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !nonEmpty(compare.html), onClick: () => download(compare.html) }, t('optimize.compareHtml')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !nonEmpty(compare.pdf), onClick: () => download(compare.pdf) }, h(IrIcon, { name: 'download', size: 12 }), t('optimize.comparePdf')),
          ),
          h('p', { className: 'ir-note', style: { marginTop: 8 } }, t('optimize.scanHint')),
          h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm',
              disabled: busy || resetting,
              onClick: runOptimize,
            }, h(IrIcon, { name: 'refresh', size: 12 }), resetting ? t('optimize.regenerating') : t('optimize.regenerate')),
          ),
        ),
      );
    }
/* ---- 78-interview.js ---- */
    /* ========================================================================
     * 面试进行中
     * ====================================================================== */

    const QUESTION_LIMIT = 180; // 每题 3 分钟
    /** 语音文件上传上限，与宿主 speech.js 的 8MiB 保持一致。 */
    const MAX_AUDIO_FILE_BYTES = 8 * 1024 * 1024;
    /** 常见录音格式；mime 为空时用扩展名推断。 */
    const AUDIO_MIME_BY_EXT = {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      wav: 'audio/wav',
      webm: 'audio/webm',
      ogg: 'audio/ogg',
      oga: 'audio/ogg',
      opus: 'audio/opus',
      flac: 'audio/flac',
      aac: 'audio/aac',
      amr: 'audio/amr',
    };

    /** 根据文件名推断 MIME，供无法拿到 file.type 的浏览器兜底。 */
    function audioMimeOf(file) {
      const type = file && typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';
      if (type.indexOf('audio/') === 0) return type;
      const name = String(file && file.name ? file.name : '').toLowerCase();
      const dot = name.lastIndexOf('.');
      const ext = dot >= 0 ? name.slice(dot + 1) : '';
      return AUDIO_MIME_BY_EXT[ext] || '';
    }

    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        if (typeof FileReader !== 'function') { reject(new Error('当前浏览器不支持读取本地文件')); return; }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('读取语音文件失败'));
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const comma = result.indexOf(',');
          if (comma < 0) { reject(new Error('读取语音文件失败')); return; }
          resolve(result.slice(comma + 1));
        };
        reader.readAsDataURL(file);
      });
    }

    function joinTranscript(existing, addition) {
      const base = nonEmpty(existing) ? String(existing).replace(/\s+$/, '') : '';
      const next = nonEmpty(addition) ? String(addition).trim() : '';
      if (!next) return base;
      if (!base) return next;
      return base + (base.charAt(base.length - 1) === '\n' ? '' : '\n') + next;
    }

    function WaveBars(props) {
      const level = clamp(Number(props.level) || 0, 0, 1);
      const count = props.count || 15;
      const items = [];
      for (let i = 0; i < count; i += 1) {
        const wave = Math.abs(Math.sin(i * 1.35 + level * 9.2));
        items.push({ index: i, height: Math.round(6 + wave * (10 + level * 20)) });
      }
      return h('span', { className: 'ir-wave' },
        items.map((item) => h('span', {
          key: 'w' + item.index,
          className: 'ir-waveBar',
          style: { height: String(item.height) + 'px' },
        })),
      );
    }

    function InterviewTimer(props) {
      const remaining = clamp(Number(props.remaining) || 0, 0, QUESTION_LIMIT);
      const warn = remaining <= 10;
      const percent = (remaining / QUESTION_LIMIT) * 100;
      return h('div', { className: 'ir-timer', 'data-warn': warn ? '1' : '0' },
        h(IrIcon, { name: 'clock', size: 13 }),
        h('span', { className: 'ir-timerVal' }, fmtSeconds(remaining)),
        h('span', { className: 'ir-timerTrack' },
          h('span', { className: 'ir-timerFill', style: { width: percent + '%' } }),
        ),
        warn ? h('span', { className: 'ir-voiceHint' }, props.t ? props.t('interview.timeUp') : fallbackT('interview.timeUp')) : null,
      );
    }

    /**
     * 语音是否真正可用。
     * 宿主返回 speech.settings 时以它为准（用户没启用或没配齐都算不可用），
     * 老宿主没有 settings 时退回 available，保证兼容。
     */
    function speechUsable(speech) {
      if (!speech || typeof speech !== 'object') return false;
      const settings = speech.settings;
      if (settings && typeof settings === 'object') {
        return settings.enabled === true && settings.ready === true;
      }
      return speech.available === true;
    }

    /**
     * 「语音设置」弹窗。
     * ------------------------------------------------------------------
     * 插件要发给别的用户用，语音识别由使用者自己配置（默认关闭），因此：
     *  - 「测试连接」只读当前表单值；宿主连接失败也是 HTTP 200，直接展示 message；
     *  - 「保存」走 /speech/config，成功后由 store 重拉 /state 并关闭本弹窗；
     *  - 关闭（Esc / 遮罩 / 右上角 X）后由调用方把焦点还给触发按钮。
     */
    function VoiceSettingsDialog(props) {
      const t = props.t || fallbackT;
      const actions = props.actions || {};
      const speech = props.speech || {};
      const saved = speech.settings || {};
      const [enabled, setEnabled] = React.useState(saved.enabled === true);
      const [baseUrl, setBaseUrl] = React.useState(saved.baseUrl ? String(saved.baseUrl) : '');
      const [apiKey, setApiKey] = React.useState('');
      const [model, setModel] = React.useState(saved.model ? String(saved.model) : '');
      const [phase, setPhase] = React.useState('idle'); // idle | testing | saving
      const [status, setStatus] = React.useState(null); // { ok, text }
      const firstRef = React.useRef(null);

      React.useEffect(() => {
        const node = firstRef.current;
        if (node && typeof node.focus === 'function') {
          try { node.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
      }, []);

      const busy = phase !== 'idle';
      const keyPlaceholder = saved.keyHint ? String(saved.keyHint) : t('speech.apiKeyPlaceholder');

      function readForm() {
        return { enabled: enabled === true, baseUrl: baseUrl, apiKey: apiKey, model: model };
      }

      function runTest() {
        if (busy) return;
        if (!nonEmpty(baseUrl) || !nonEmpty(model)) {
          setStatus({ ok: false, text: t('speech.testEmpty') });
          return;
        }
        setPhase('testing');
        setStatus(null);
        const run = typeof actions.testSpeechSettings === 'function' ? actions.testSpeechSettings(readForm()) : null;
        Promise.resolve(run).then((result) => {
          setPhase('idle');
          const ok = !!(result && result.ok);
          const message = result && nonEmpty(result.message) ? String(result.message) : (ok ? t('speech.testOk') : t('speech.testFail'));
          setStatus({ ok: ok, text: message });
        }).catch((err) => {
          setPhase('idle');
          const info = errorInfo(err);
          setStatus({ ok: false, text: nonEmpty(info.message) ? String(info.message) : t('speech.testFail') });
        });
      }

      function runSave() {
        if (busy) return;
        setPhase('saving');
        setStatus(null);
        const run = typeof actions.saveSpeechSettings === 'function' ? actions.saveSpeechSettings(readForm()) : null;
        Promise.resolve(run).then((result) => {
          setPhase('idle');
          if (!result || !result.ok) {
            setStatus({ ok: false, text: result && nonEmpty(result.message) ? String(result.message) : t('speech.saveFail') });
            return;
          }
          setStatus({ ok: true, text: result.message || t('speech.saved') });
          if (typeof props.onSaved === 'function') props.onSaved();
          else if (typeof props.onClose === 'function') props.onClose();
        }).catch(() => {
          setPhase('idle');
          setStatus({ ok: false, text: t('speech.saveFail') });
        });
      }

      return h(Modal, {
        t: t,
        icon: 'mic',
        title: t('speech.title'),
        subtitle: t('speech.caption'),
        onClose: props.onClose,
      },
        h('div', { className: 'ir-speechForm' },
          h('label', { className: 'ir-switchRow' },
            h('input', {
              ref: firstRef,
              type: 'checkbox',
              className: 'ir-switchInput',
              checked: enabled === true,
              onChange: (event) => setEnabled(!!(event && event.target && event.target.checked)),
            }),
            h('span', { className: 'ir-switchLabel' }, t('speech.enable')),
          ),
          h('div', { className: 'ir-field' },
            h('span', { className: 'ir-fieldLabel' }, t('speech.baseUrl')),
            h('input', {
              type: 'url',
              className: 'ir-input',
              value: baseUrl,
              placeholder: t('speech.baseUrlPlaceholder'),
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => setBaseUrl(event && event.target ? event.target.value : ''),
            }),
          ),
          h('div', { className: 'ir-field' },
            h('span', { className: 'ir-fieldLabel' }, t('speech.apiKey')),
            h('input', {
              type: 'password',
              className: 'ir-input',
              value: apiKey,
              placeholder: keyPlaceholder,
              autoComplete: 'off',
              onChange: (event) => setApiKey(event && event.target ? event.target.value : ''),
            }),
          ),
          h('div', { className: 'ir-field', style: { marginBottom: 0 } },
            h('span', { className: 'ir-fieldLabel' }, t('speech.model')),
            h('input', {
              type: 'text',
              className: 'ir-input',
              value: model,
              placeholder: t('speech.modelPlaceholder'),
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => setModel(event && event.target ? event.target.value : ''),
            }),
          ),
          status
            ? h('p', { className: 'ir-speechStatus', 'data-ok': status.ok ? '1' : '0', role: 'status' },
              h(IrIcon, { name: status.ok ? 'check' : 'alert', size: 12 }),
              h('span', null, status.text))
            : null,
        ),
        h('div', { className: 'ir-modalFoot' },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm',
            disabled: busy,
            onClick: runTest,
          }, h(IrIcon, { name: 'link', size: 12 }), phase === 'testing' ? t('speech.testing') : t('speech.test')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--gold',
            disabled: busy,
            onClick: runSave,
          }, h(IrIcon, { name: busy ? 'clock' : 'check', size: 12 }), phase === 'saving' ? t('speech.saving') : t('speech.save')),
          h('span', { className: 'ir-spacer' }),
          saved.keyHint
            ? h('span', { className: 'ir-note' }, interpolate(t('speech.keySaved'), { hint: saved.keyHint }))
            : null,
        )
      );
    }

    /** 面试进行中面板：答题 / 语音 / 实时评分。 */
    function InterviewPanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const store = props.store || {};
      const actions = props.actions || {};
      const active = state.active || null;
      const plan = state.plan || null;
      const answers = state.answers || {};
      const speech = normalizeSpeech(store.speech || state.speech || {});
      const speechAvailable = speechUsable(speech);

      const questionMap = {};
      asArray(plan && plan.questions).forEach((question) => { if (question && question.id !== undefined) questionMap[String(question.id)] = question; });
      let ordered = [];
      if (active && asArray(active.questionIds).length) {
        ordered = asArray(active.questionIds).map((id) => questionMap[String(id)]).filter(Boolean);
      }
      if (!ordered.length) ordered = asArray(plan && plan.questions);

      const activeKey = active ? String(active.startedAt || '') + '|' + asArray(active.questionIds).join(',') : '';
      const [cursor, setCursor] = React.useState(0);
      const [draft, setDraft] = React.useState({});
      const [remaining, setRemaining] = React.useState(QUESTION_LIMIT);
      const [voice, setVoice] = React.useState({ phase: 'idle', level: 0, hint: '', transcript: '' });
      const [showReference, setShowReference] = React.useState(false);
      const textareaRef = React.useRef(null);
      const recorderRef = React.useRef(null);
      const audioInputRef = React.useRef(null);
      const rafRef = React.useRef(0);
      const busy = store.busy || '';
      const answerError = store.stepErrors && store.stepErrors.answer ? store.stepErrors.answer : null;
      /* 语音设置弹窗：打开时记住触发元素，关闭（Esc / 遮罩 / X / 保存成功）后还焦点 */
      const [settingsOpen, setSettingsOpen] = React.useState(false);
      const settingsBtnRef = React.useRef(null);
      const settingsReturnRef = React.useRef(null);

      React.useEffect(() => {
        if (!active) { setCursor(0); return; }
        const ids = asArray(active.questionIds).map(String);
        let index = 0;
        for (let i = 0; i < ids.length; i += 1) {
          const answer = answers[ids[i]];
          if (!answer || !nonEmpty(answer.text)) { index = i; break; }
          index = i;
        }
        setCursor(clamp(index, 0, Math.max(0, ids.length - 1)));
        setDraft({});
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
      }, [activeKey]);

      const current = ordered.length ? ordered[clamp(cursor, 0, ordered.length - 1)] : null;
      const currentId = current ? String(current.id) : '';

      React.useEffect(() => {
        if (!currentId) return undefined;
        setRemaining(QUESTION_LIMIT);
        const timer = setInterval(() => {
          setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
      }, [currentId]);

      React.useEffect(() => {
        if (!speechAvailable) return;
        if (textareaRef.current && typeof textareaRef.current.focus === 'function' && !current) textareaRef.current.focus();
      }, [speechAvailable, currentId]);

      React.useEffect(() => {
        if (!speechAvailable) {
          if (textareaRef.current && typeof textareaRef.current.focus === 'function') {
            try { textareaRef.current.focus(); } catch (err) { /* 忽略聚焦失败 */ }
          }
        }
      }, [speechAvailable, currentId]);

      React.useEffect(() => {
        if (voice.phase !== 'recording') return undefined;
        let cancelled = false;
        function tick() {
          if (cancelled) return;
          const recorder = recorderRef.current;
          const level = recorder && typeof recorder.getLevel === 'function' ? recorder.getLevel() : 0;
          setVoice((prev) => (prev.phase === 'recording' ? Object.assign({}, prev, { level: clamp(level, 0, 1) }) : prev));
          rafRef.current = requestAnimationFrame(tick);
        }
        rafRef.current = requestAnimationFrame(tick);
        return () => { cancelled = true; cancelAnimationFrame(rafRef.current); };
      }, [voice.phase]);

      // /state 没带 speech 时补一次探测；失败只提示一次，避免反复请求
      const probeTriedRef = React.useRef('');
      React.useEffect(() => {
        if (!activeKey) return;
        if (store.speech && typeof store.speech.available === 'boolean') return;
        if (probeTriedRef.current === activeKey) return;
        probeTriedRef.current = activeKey;
        if (typeof actions.probeSpeech === 'function') actions.probeSpeech();
      }, [activeKey, store.speech, actions]);

      const currentAnswer = current ? answers[currentId] : null;
      const score = answerScore(currentAnswer);
      const total = scoreOf(currentAnswer);
      const currentText = draft[currentId] !== undefined ? draft[currentId] : (currentAnswer && currentAnswer.text ? currentAnswer.text : '');
      const answeredCount = ordered.filter((question) => {
        const answer = answers[String(question.id)];
        return answer && nonEmpty(answer.text);
      }).length;
      const allDone = ordered.length > 0 && answeredCount >= ordered.length;

      function goTo(index) {
        const nextIndex = clamp(index, 0, Math.max(0, ordered.length - 1));
        setCursor(nextIndex);
        setDraft((prev) => {
          const copy = Object.assign({}, prev);
          /* 保留草稿，切换题目时不清空 */
          return copy;
        });
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
      }

      function ensureRecorder() {
        if (!recorderRef.current) recorderRef.current = createVoiceRecorder();
        return recorderRef.current;
      }

      function voiceErrorText(error) {
        if (isApiError(error)) {
          if (error.code === 'LLM_UNAVAILABLE') return t('interview.voiceUnavailable');
          if (error.code === 'no_media' || error.code === 'VoiceError') return t('interview.voiceDenied');
          if (nonEmpty(error.message)) return error.message;
        }
        return t('interview.voiceFail');
      }

      /** 打开语音设置：记住触发元素（麦克风或设置按钮），关闭时还焦点。 */
      function openVoiceSettings() {
        const doc = typeof document !== 'undefined' ? document : null;
        const active = doc && doc.activeElement ? doc.activeElement : null;
        const body = doc && doc.body ? doc.body : null;
        settingsReturnRef.current = active && active !== body ? active : settingsBtnRef.current;
        setSettingsOpen(true);
      }

      function closeVoiceSettings() {
        setSettingsOpen(false);
        const target = settingsReturnRef.current || settingsBtnRef.current;
        settingsReturnRef.current = null;
        if (target && typeof target.focus === 'function') {
          try { target.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
      }

      function startVoice() {
        if (!speechAvailable || voice.phase === 'recording' || voice.phase === 'transcribing' || busy === 'answer') return;

        let recorder = null;
        try { recorder = ensureRecorder(); } catch (err) { recorder = null; }
        if (!recorder || !recorder.support()) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.voiceUnavailable'), transcript: '' });
          return;
        }
        setVoice({ phase: 'preparing', level: 0, hint: '', transcript: '' });
        Promise.resolve(recorder.start()).then(() => {
          setVoice({ phase: 'recording', level: 0, hint: '', transcript: '' });
        }).catch((error) => {
          setVoice({ phase: 'idle', level: 0, hint: voiceErrorText(error), transcript: '' });
        });
      }

      /** 把转写文本追加到当前题草稿，并给出可读提示。 */
      function applyTranscript(text) {
        setDraft((prev) => {
          const copy = Object.assign({}, prev);
          copy[currentId] = joinTranscript(copy[currentId], text);
          return copy;
        });
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: text });
        if (textareaRef.current && typeof textareaRef.current.focus === 'function') {
          try { textareaRef.current.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
      }

      /** 统一转写入口：麦克风录音与上传的语音文件走同一条链路。 */
      function transcribeAudio(recording, emptyHint) {
        setVoice((prev) => Object.assign({}, prev, { phase: 'transcribing', level: 0, hint: '' }));
        Promise.resolve()
          .then(() => {
            if (!recording || !nonEmpty(recording.audioBase64)) {
              setVoice({ phase: 'idle', level: 0, hint: emptyHint || t('interview.voiceEmpty'), transcript: '' });
              return null;
            }
            return actions.transcribe ? actions.transcribe(recording) : Promise.reject(new InterviewApiError('LLM_UNAVAILABLE', t('interview.voiceUnavailable')));
          }).then((result) => {
            if (result === null || result === undefined) return;
            const text = result && typeof result.text === 'string' ? result.text : '';
            if (!nonEmpty(text)) {
              setVoice({ phase: 'idle', level: 0, hint: emptyHint || t('interview.voiceEmpty'), transcript: '' });
              return;
            }
            applyTranscript(text);
          }).catch((error) => {
            setVoice({ phase: 'idle', level: 0, hint: voiceErrorText(error), transcript: '' });
          });
      }

      function stopVoice(cancelled) {
        const recorder = recorderRef.current;
        if (!recorder || (voice.phase !== 'recording' && voice.phase !== 'preparing')) return;
        if (cancelled) {
          try { recorder.cancel(); } catch (err) { /* 忽略取消失败 */ }
          setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
          return;
        }
        setVoice((prev) => Object.assign({}, prev, { phase: 'transcribing', level: 0 }));
        Promise.resolve(recorder.stop()).then((recording) => {
          transcribeAudio(recording, t('interview.voiceEmpty'));
        });
      }

      /** 选择本地语音文件 → 读取为 base64 → 走同一 ASR 接口转写。 */
      function pickAudioFile() {
        if (busy === 'answer' || voice.phase === 'transcribing') return;
        if (!speechAvailable) { openVoiceSettings(); return; }
        const input = audioInputRef.current;
        if (!input || typeof input.click !== 'function') return;
        input.value = '';
        input.click();
      }

      function handleAudioFile(event) {
        const file = event && event.target && event.target.files ? event.target.files[0] : null;
        if (!file) return;
        if (file.size > MAX_AUDIO_FILE_BYTES) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.audioTooLarge'), transcript: '' });
          return;
        }
        const mime = audioMimeOf(file);
        if (!mime) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.audioTypeError'), transcript: '' });
          return;
        }
        setVoice({ phase: 'transcribing', level: 0, hint: t('interview.audioUploading'), transcript: '' });
        readFileAsBase64(file).then((audioBase64) => {
          transcribeAudio({ audioBase64: audioBase64, mime: mime, language: 'zh' }, t('interview.audioEmpty'));
        }).catch((error) => {
          setVoice({ phase: 'idle', level: 0, hint: voiceErrorText(error), transcript: '' });
        });
      }

      function submitAnswer() {
        if (!current || busy === 'answer') return;
        const text = String(currentText || '').trim();
        if (!nonEmpty(text)) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.emptyAnswer'), transcript: '' });
          if (textareaRef.current && typeof textareaRef.current.focus === 'function') {
            try { textareaRef.current.focus(); } catch (err) { /* 忽略聚焦失败 */ }
          }
          return;
        }
        const input = nonEmpty(voice.transcript) ? 'voice' : 'text';
        if (actions.submitAnswer) actions.submitAnswer({ questionId: current.id, text: text, input: input });
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
      }

      /**
       * 全部提交：把每道题「草稿优先、已提交兜底」的文本一起交给宿主评分。
       * 这样即使只点了最后一题的提交，前面写过的答案也不会被当成未作答。
       * @returns {void}
       */
      function submitAll() {
        if (busy === 'answer') return;
        const payload = {};
        let count = 0;
        for (const item of ordered) {
          const id = String(item.id);
          const existing = answers[id];
          const raw = draft[id] !== undefined
            ? draft[id]
            : (existing && typeof existing.text === 'string' ? existing.text : '');
          const text = String(raw || '').trim();
          if (text !== '') {
            payload[id] = text;
            count += 1;
          }
        }
        if (count === 0) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.emptyAnswer'), transcript: '' });
          return;
        }
        if (actions.submitAllAnswers) actions.submitAllAnswers({ answers: payload });
      }

      if (!active || !ordered.length) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('interview.title'), caption: t('interview.caption') }),
          h(EmptyState, { t: t, icon: 'target', title: t('interview.noActive'), text: t('interview.startHint') },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              style: { marginTop: 6 },
              onClick: () => { if (typeof props.onOpenPanel === 'function') props.onOpenPanel('rounds'); },
            }, h(IrIcon, { name: 'play', size: 13 }), t('interview.goRounds')),
          ),
        );
      }

      const micState = voice.phase === 'recording' ? 'recording' : (voice.phase === 'transcribing' ? 'transcribing' : undefined);
      /* 未启用语音时按钮文案改成「启用语音输入」，点击进入设置而不是提示按住说话 */
      const micLabel = !speechAvailable
        ? t('speech.enable')
        : (voice.phase === 'recording'
          ? t('interview.voiceRecording')
          : (voice.phase === 'transcribing' ? t('interview.voiceTranscribing') : (voice.phase === 'preparing' ? t('interview.voicePreparing') : t('interview.voiceHold'))));
      const progressItems = ordered.map((question, index) => {
        const answer = answers[String(question.id)];
        return { id: String(question.id), label: 'Q' + (index + 1), answered: !!(answer && nonEmpty(answer.text)) };
      });

      const dots = h(ProgressDots, {
        items: progressItems,
        current: clamp(cursor, 0, ordered.length - 1),
        onSelect: goTo,
        t: t,
      });

      const feedback = score
        ? h('div', { className: 'ir-feedback' },
          h('div', { className: 'ir-fbHead' },
            h(Ring, { value: total === null ? 0 : total, size: 64, strokeWidth: 6, caption: t('interview.score') }),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 180, flex: 1 } },
              h('div', { className: 'ir-dims' }, dimensionEntries(score).map((dim) => h('div', { key: 'd' + dim.name, className: 'ir-dimRow' },
                h('span', { className: 'ir-dimName' }, dim.name),
                h('span', { className: 'ir-meterTrack', style: { flex: 1 } },
                  h('span', { className: 'ir-meterFill', style: { width: dim.value + '%' } }),
                ),
                h('span', { className: 'ir-dimVal' }, String(Math.round(dim.value))),
              ))),
            ),
          ),
          (asArray(score.strengths).length || asArray(score.gaps).length)
            ? h('div', { className: 'ir-grid2', style: { gap: 10 } },
              h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.strengths')),
                h('div', { className: 'ir-tags' }, asArray(score.strengths).map((item, i) => h(Tag, { key: 'st' + i, tone: 'green' }, String(item)))),
              ),
              h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.gaps')),
                h('div', { className: 'ir-tags' }, asArray(score.gaps).map((item, i) => h(Tag, { key: 'gp' + i, tone: 'rose' }, String(item)))),
              ),
            )
            : null,
          (asArray(score.hit).length || asArray(score.miss).length)
            ? h('div', { className: 'ir-grid2', style: { gap: 10 } },
              asArray(score.hit).length ? h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.hits')),
                h('div', { className: 'ir-tags' }, asArray(score.hit).map((item, i) => h(Tag, { key: 'h' + i, tone: 'green' }, String(item)))),
              ) : null,
              asArray(score.miss).length ? h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.misses')),
                h('div', { className: 'ir-tags' }, asArray(score.miss).map((item, i) => h(Tag, { key: 'm' + i, tone: 'rose' }, String(item)))),
              ) : null,
            )
            : null,
          (score && nonEmpty(score.advice)) || (score && nonEmpty(score.betterAnswer)) || (current && nonEmpty(current.reference))
            ? h('div', { className: 'ir-block' },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('p', { className: 'ir-blockTitle', style: { margin: 0 } }, t('interview.reference')),
                h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: () => setShowReference((prev) => !prev) },
                  showReference ? t('common.close') : t('common.show')),
              ),
              showReference
                ? h('div', null,
                  score && nonEmpty(score.advice) ? h('p', { className: 'ir-p' }, score.advice) : null,
                  score && nonEmpty(score.betterAnswer) ? h('p', { className: 'ir-quote' }, score.betterAnswer) : null,
                  current && nonEmpty(current.reference) && !(score && nonEmpty(score.betterAnswer)) ? h('p', { className: 'ir-quote' }, current.reference) : null,
                )
                : null,
            )
            : null,
        )
        : null;

      return h('div', null,
        h(PanelHeadBlock, { title: t('interview.title'), caption: t('interview.caption') }),
        h('div', { className: 'ir-qCard' },
          h('div', { className: 'ir-qHead' },
            h('span', { className: 'ir-badges' },
              h('span', { className: 'ir-badge ir-badge--gold' }, interpolate(t('interview.questionN'), { n: cursor + 1, total: ordered.length })),
              current.round ? h('span', { className: 'ir-badge' }, interpolate(t('interview.roundBadge'), { n: current.round })) : null,
              current.category ? h('span', { className: 'ir-badge' }, String(current.category)) : null,
            ),
            h(InterviewTimer, { remaining: remaining, t: t }),
          ),
          h('div', { className: 'ir-qBody' },
            h('span', { className: 'ir-qIndex' }, pad2(cursor + 1)),
            h('h4', { className: 'ir-qTitle' }, String(current.question || '')),
          ),
          dots,
          h('div', { className: 'ir-answerArea' },
            h('textarea', {
              ref: textareaRef,
              className: 'ir-textarea ir-textarea--tall',
              value: currentText,
              placeholder: t('interview.answerPlaceholder'),
              onChange: (event) => {
                const value = event && event.target ? event.target.value : '';
                setDraft((prev) => { const copy = Object.assign({}, prev); copy[currentId] = value; return copy; });
              },
            }),
            h('div', { className: 'ir-voiceRow' },
              h('button', {
                type: 'button',
                className: 'ir-mic',
                'data-state': micState,
                /* 未启用语音时不真 disabled：保留可点，点击打开「语音设置」 */
                'data-locked': speechAvailable ? undefined : '1',
                'aria-disabled': speechAvailable ? undefined : 'true',
                'aria-haspopup': speechAvailable ? undefined : 'dialog',
                disabled: voice.phase === 'transcribing' || busy === 'answer',
                title: speechAvailable ? t('interview.voiceHold') : t('speech.disabledHint'),
                onPointerDown: (event) => {
                  if (event && event.preventDefault) event.preventDefault();
                  if (!speechAvailable) { openVoiceSettings(); return; }
                  startVoice();
                },
                onPointerUp: (event) => { if (event && event.preventDefault) event.preventDefault(); stopVoice(false); },
                onPointerLeave: () => { if (voice.phase === 'recording' || voice.phase === 'preparing') stopVoice(true); },
                onPointerCancel: () => { if (voice.phase === 'recording' || voice.phase === 'preparing') stopVoice(true); },
              },
                h(IrIcon, { name: speechAvailable ? 'mic' : 'micOff', size: 16 }),
                h('span', { className: 'ir-voiceState' }, micLabel),
              ),
              h('button', {
                ref: settingsBtnRef,
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-voiceSettings',
                'aria-haspopup': 'dialog',
                'aria-expanded': settingsOpen ? 'true' : 'false',
                title: t('speech.title'),
                onClick: openVoiceSettings,
              }, h(IrIcon, { name: 'cpu', size: 12 }), t('speech.title')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--ghost ir-voiceUpload',
                disabled: voice.phase === 'transcribing' || busy === 'answer',
                title: t('interview.voiceUploadHint'),
                onClick: pickAudioFile,
              }, h(IrIcon, { name: 'upload', size: 12 }),
                voice.phase === 'transcribing' && voice.hint === t('interview.audioUploading')
                  ? t('interview.audioUploading')
                  : t('interview.voiceUpload')),
              h('input', {
                ref: audioInputRef,
                type: 'file',
                accept: 'audio/*,.mp3,.m4a,.wav,.webm,.ogg,.oga,.opus,.flac,.aac,.amr',
                style: { display: 'none' },
                tabIndex: -1,
                'aria-hidden': 'true',
                onChange: handleAudioFile,
              }),
              voice.phase === 'recording' ? h(WaveBars, { level: voice.level }) : null,
              !speechAvailable
                ? h('span', { className: 'ir-voiceHint' }, speech.hint || t('speech.disabledHint'))
                : null,
              voice.hint ? h('span', { className: 'ir-voiceHint' }, voice.hint) : null,
              h('span', { className: 'ir-nowrap ir-note', style: { marginLeft: 'auto' } },
                interpolate(t('interview.answerCharCount'), { count: String(currentText || '').length }),
              ),
            ),
            h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--gold',
                disabled: busy === 'answer',
                onClick: submitAnswer,
              }, h(IrIcon, { name: busy === 'answer' ? 'clock' : 'send', size: 13 }),
                busy === 'answer' ? t('interview.submitting') : t('interview.submit')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--ghost',
                disabled: cursor <= 0,
                onClick: () => goTo(cursor - 1),
              }, t('interview.prev')),
              h('button', {
                type: 'button',
                className: 'ir-btn',
                disabled: cursor >= ordered.length - 1,
                onClick: () => goTo(cursor + 1),
              }, t('interview.next')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--ghost',
                disabled: cursor >= ordered.length - 1,
                onClick: () => goTo(cursor + 1),
              }, t('interview.skip')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--ghost',
                title: t('interview.submitAllHint'),
                disabled: busy === 'answer',
                onClick: submitAll,
              }, h(IrIcon, { name: busy === 'answer' ? 'clock' : 'layers', size: 13 }), t('interview.submitAll')),
              h('span', { className: 'ir-spacer' }),
              h('span', { className: 'ir-note' }, interpolate(t('interview.answeredCount'), { done: answeredCount, total: ordered.length })),
            ),
          ),
        ),
        feedback,
        allDone
          ? h('div', { className: 'ir-card ir-fill', style: { marginTop: 14, borderColor: 'rgba(217,178,106,.35)' } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
              h('span', { className: 'ir-badge ir-badge--gold' }, h(IrIcon, { name: 'check', size: 11 }), t('interview.answered')),
              h('strong', { style: { color: '#f2d59a', fontSize: 16 } }, t('interview.reportReady')),
              h('span', { className: 'ir-spacer' }),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--gold',
                disabled: busy === 'report',
                onClick: () => { if (actions.generateReport) actions.generateReport(); },
              }, h(IrIcon, { name: 'chart', size: 13 }), busy === 'report' ? t('interview.reporting') : t('interview.generateReport')),
              h('button', {
                type: 'button',
                className: 'ir-btn',
                onClick: () => { if (typeof props.onOpenPanel === 'function') props.onOpenPanel('report'); },
              }, t('interview.viewReport')),
            ),
          )
          : null,
        settingsOpen
          ? h(VoiceSettingsDialog, {
            t: t,
            speech: speech,
            actions: actions,
            onClose: closeVoiceSettings,
            onSaved: closeVoiceSettings,
          })
          : null,
        answerError
          ? h(StepErrorDialog, {
            t: t,
            error: answerError,
            busy: busy === 'answer',
            title: t('interview.submit'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('answer');
              submitAnswer();
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('answer'); },
          })
          : null,
      );
    }
/* ---- 80-room.js ---- */
    /* ========================================================================
     * 全屏房间
     * ====================================================================== */

    const PANEL_KEYS = ['resume', 'job', 'rounds', 'interview', 'report', 'optimize'];

    /* 主题偏好存在浏览器本地：默认深色，用户切到浅色后下次打开仍保持。 */
    const THEME_KEY = 'interview-room.theme';

    function readStoredTheme() {
      try {
        const value = window.localStorage.getItem(THEME_KEY);
        if (value === 'light' || value === 'dark') return value;
      } catch { /* 隐私模式下 localStorage 可能不可用 */ }
      return 'dark';
    }

    function storeTheme(theme) {
      try {
        window.localStorage.setItem(THEME_KEY, theme);
      } catch { /* 存不了也不影响当前会话 */ }
    }

    /**
     * 归档抽屉：列表 → 详情。详情里能回看岗位/简历/轮次/答题/评分/优化，
     * 并能直接下载当时生成的报告文件。
     */
    function ArchiveDrawer(props) {
      const t = props.t || fallbackT;
      const actions = props.actions || {};
      const store = props.store || {};
      const [detail, setDetail] = React.useState(null);
      const [detailLoading, setDetailLoading] = React.useState(false);
      const [detailError, setDetailError] = React.useState('');
      /* 删除是破坏性操作：先点删除键，再在列表上方二次确认。 */
      const [pendingDelete, setPendingDelete] = React.useState(null);
      const [deleting, setDeleting] = React.useState(false);

      const loadList = React.useCallback(() => {
        if (typeof actions.loadArchives === 'function') actions.loadArchives();
      }, [actions]);

      React.useEffect(() => { loadList(); }, [loadList]);

      const archives = asArray(store.archives);
      const creating = store.busy === 'archive';
      const listLoading = store.busy === 'archives' && !archives.length;
      const listError = store.archivesError ? String(store.archivesError) : '';

      /** 二次确认后真正删除：成功则关掉确认条，并同步刷新列表/详情。 */
      function confirmDelete() {
        if (!pendingDelete || typeof actions.removeArchive !== 'function') return;
        const target = pendingDelete;
        setDeleting(true);
        Promise.resolve(actions.removeArchive(target.id)).then((ok) => {
          setDeleting(false);
          if (!ok) return;
          setPendingDelete(null);
          if (detail && detail.id === target.id) setDetail(null);
          loadList();
        }).catch(() => setDeleting(false));
      }

      function openDetail(item) {
        if (!item) return;
        setDetailLoading(true);
        setDetailError('');
        const request = typeof actions.fetchArchive === 'function' ? actions.fetchArchive(item.id) : Promise.resolve(null);
        Promise.resolve(request).then((data) => {
          if (!data) {
            setDetailError(t('archive.error'));
            setDetailLoading(false);
            return;
          }
          setDetail(data);
          setDetailLoading(false);
        }).catch((err) => {
          setDetailError(errorInfo(err).message);
          setDetailLoading(false);
        });
      }

      let body;
      if (detail) {
        const reportFiles = pickArtifactFiles(detail.state && detail.state.report, detail.files);
        const meta = [
          [t('archive.job'), detail.jobTitle || '—'],
          [t('archive.resume'), detail.resumeName || '—'],
          [t('archive.rounds'), asArray(detail.state && detail.state.rounds).join(' / ') || '—'],
          [t('archive.answered'), (toInt(detail.answered, 0)) + ' / ' + (toInt(detail.questions, 0))],
          [t('archive.createdAt'), detail.createdAt ? fmtDate(detail.createdAt) : '—'],
          [t('archive.stage'), detail.stage ? t('stage.' + detail.stage) : '—'],
        ];
        const downloadItems = [];
        if (reportFiles.md) downloadItems.push(['md', reportFiles.md]);
        if (reportFiles.html) downloadItems.push(['html', reportFiles.html]);
        if (reportFiles.pdf) downloadItems.push(['pdf', reportFiles.pdf]);
        const optimizedFile = detail.state && detail.state.optimized && detail.state.optimized.file;
        if (optimizedFile) downloadItems.push(['optimized', optimizedFile]);
        body = h('div', { className: 'ir-archiveDetail' },
          h('div', { className: 'ir-btnRow' },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: () => { setDetail(null); setDetailError(''); },
            }, h(IrIcon, { name: 'chevron', size: 11, style: { transform: 'rotate(180deg)' } }), t('archive.back')),
            h('span', { className: 'ir-spacer' }),
            detail.overallScore !== undefined && detail.overallScore !== null
              ? h(Tag, { tone: 'gold' }, interpolate(t('archive.score'), { score: toInt(detail.overallScore, 0) }))
              : null,
          ),
          h('p', { className: 'ir-h3', style: { margin: '2px 0 0' } }, detail.name || detail.id || ''),
          h('div', { className: 'ir-archiveMetaGrid' },
            meta.map(([label, value]) => h('div', { className: 'ir-kv', key: label },
              h('span', null, label), h('strong', null, String(value))))),
          downloadItems.length
            ? h('div', { className: 'ir-archiveFoot' },
              downloadItems.map(([format, path]) => h('button', {
                key: format,
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                onClick: () => { if (actions.openArtifact) actions.openArtifact(path); },
              }, h(IrIcon, { name: 'download', size: 11 }),
                format === 'optimized' ? t('archive.optimized') : format.toUpperCase())))
            : h('p', { className: 'ir-note' }, t('archive.noFiles')),
        );
      } else if (detailLoading) {
        body = h(PanelLoading, { t: t, title: t('archive.loading'), lines: 4 });
      } else if (detailError) {
        body = h('div', null,
          h(InlineBanner, { kind: 'error', text: detailError, onDismiss: null, t: t }),
          h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: loadList },
              h(IrIcon, { name: 'refresh', size: 11 }), t('common.retry'))),
        );
      } else {
        body = h('div', { className: 'ir-archiveDetail' },
          h('div', { className: 'ir-btnRow' },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--gold',
              disabled: creating,
              onClick: () => {
                if (typeof actions.createArchive !== 'function') return;
                Promise.resolve(actions.createArchive()).then(() => loadList());
              },
            }, h(IrIcon, { name: creating ? 'refresh' : 'archive', size: 12 }),
              creating ? t('archive.creating') : t('archive.create')),
            h('span', { className: 'ir-spacer' }),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: loadList },
              h(IrIcon, { name: 'refresh', size: 11 }), t('common.refresh')),
          ),
          listError ? h(InlineBanner, { kind: 'error', text: listError, onDismiss: null, t: t }) : null,
          pendingDelete
            ? h('div', { className: 'ir-archiveConfirm' },
              h(IrIcon, { name: 'trash', size: 12 }),
              h('span', { className: 'ir-archiveConfirmText' },
                interpolate(t('archive.deleteConfirm'), { name: pendingDelete.name || pendingDelete.id || '' })),
              h('span', { className: 'ir-spacer' }),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--ghost',
                disabled: deleting,
                onClick: () => setPendingDelete(null),
              }, t('common.cancel')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--danger',
                disabled: deleting,
                onClick: confirmDelete,
              }, h(IrIcon, { name: deleting ? 'refresh' : 'trash', size: 11 }),
                deleting ? t('archive.deleting') : t('archive.delete')))
            : null,
          listLoading
            ? h(PanelLoading, { t: t, title: t('archive.loading'), lines: 3 })
            : archives.length
              ? h('div', { className: 'ir-archiveList' },
                archives.map((item, index) => h('div', {
                  key: String(item.id || index),
                  className: 'ir-archiveRow',
                },
                  h('button', {
                    type: 'button',
                    className: 'ir-archiveItem',
                    onClick: () => openDetail(item),
                  },
                    h(IrIcon, { name: 'archive', size: 14 }),
                    h('span', { className: 'ir-archiveMain' },
                      h('span', { className: 'ir-archiveName' }, item.name || item.id || ''),
                      h('span', { className: 'ir-archiveMeta' },
                        [item.jobTitle || '', item.createdAt ? fmtDate(item.createdAt) : ''].filter(Boolean).join(' · '))),
                    h('span', { className: 'ir-archiveScore' },
                      item.overallScore !== undefined && item.overallScore !== null ? String(item.overallScore) : ''),
                    h(IrIcon, { name: 'chevron', size: 12 }),
                  ),
                  /* 单独一颗删除键，避免和“点开详情”的整卡点击互相干扰。 */
                  h('button', {
                    type: 'button',
                    className: 'ir-archiveDel',
                    title: t('archive.deleteHint'),
                    'aria-label': t('archive.deleteHint'),
                    disabled: deleting && pendingDelete && pendingDelete.id === item.id,
                    onClick: () => setPendingDelete(item),
                  }, h(IrIcon, { name: 'trash', size: 12 })),
                )))
              : h(EmptyState, { t: t, icon: 'archive', title: t('archive.empty'), text: t('archive.emptyHint') }),
        );
      }

      return h(Modal, {
        t: t,
        wide: true,
        icon: 'archive',
        title: t('archive.title'),
        subtitle: t('archive.caption'),
        onClose: props.onClose,
      }, body);
    }

    /**
     * 房间根组件。注册在 shell.overlay，常驻挂载；只有 bus.open 为真时才 portal
     * 到 document.body，关闭后彻底移除，不干扰宿主布局。
     */
    function InterviewRoom(props) {
      const t = pickT(props);
      const bus = useRoomBus();
      const sessionId = bus.sessionId || resolveSessionId(props) || '';
      const merged = React.useMemo(() => Object.assign({}, props, { sessionId: sessionId }), [props, sessionId]);
      const room = useInterviewRoom(merged);
      const rawStore = room.store;
      const sessionDataMatches = matchesSession(rawStore, sessionId, room.cwd);
      const store = sessionScopedStore(rawStore, sessionId, room.cwd);
      const actions = room.actions;

      const [panel, setPanel] = React.useState('resume');
      const [confirmRestore, setConfirmRestore] = React.useState(false);
      const [archiveOpen, setArchiveOpen] = React.useState(false);
      const [theme, setTheme] = React.useState(readStoredTheme);
      const toggleTheme = React.useCallback(() => {
        setTheme((prev) => {
          const next = prev === 'light' ? 'dark' : 'light';
          storeTheme(next);
          return next;
        });
      }, []);
      React.useEffect(() => {
        setConfirmRestore(false);
        setArchiveOpen(false);
      }, [sessionId, room.cwd]);
      const containerRef = React.useRef(null);
      const openedAt = React.useRef(0);

      const state = store.state;
      const active = state && state.active ? state.active : null;
      const stage = state && state.stage ? String(state.stage) : 'idle';
      const stageIndex = stageStepIndex(stage);
      const report = state && state.report ? state.report : null;
      const isLive = !!(active && !report);
      const now = useNow(1000);
      const elapsed = useElapsed(active && active.startedAt);

      const questionIds = asArray(active && active.questionIds);
      const answers = (state && state.answers) || {};
      let total = questionIds.length;
      if (!total) {
        const plan = state && state.plan ? state.plan : null;
        total = asArray(plan && plan.questions).length;
      }
      let answered = 0;
      questionIds.forEach((id) => {
        const answer = answers[String(id)];
        if (answer && nonEmpty(answer.text)) answered += 1;
      });

      React.useEffect(() => {
        roomBus.set({
          sessionId: sessionId,
          stage: stage,
          live: isLive,
          answered: answered,
          total: total,
        });
      }, [sessionId, stage, isLive, answered, total]);

      React.useEffect(() => {
        if (!bus.open) return;
        if (nonEmpty(bus.panel) && PANEL_KEYS.indexOf(bus.panel) >= 0) setPanel(bus.panel);
        if (!openedAt.current || Date.now() - openedAt.current > 1500) openedAt.current = Date.now();
      }, [bus.open, bus.requestAt]);

      React.useEffect(() => {
        if (bus.open) actions.refresh();
      }, [bus.open, actions]);

      // 打开房间时顺带拉一次可选模型（失败只记在 store.modelsError，由胶囊菜单展示）。
      React.useEffect(() => {
        if (!bus.open) return;
        if (typeof actions.loadModels === 'function') actions.loadModels();
      }, [bus.open, actions]);

      React.useEffect(() => {
        if (!bus.open) return undefined;
        const body = document.body;
        const previousOverflow = body.style.overflow;
        const previousPadding = body.style.paddingRight;
        const scrollbar = typeof window !== 'undefined' && window.innerWidth
          ? Math.max(0, window.innerWidth - (document.documentElement ? document.documentElement.clientWidth : 0))
          : 0;
        body.style.overflow = 'hidden';
        if (scrollbar > 0) body.style.paddingRight = scrollbar + 'px';
        return () => {
          body.style.overflow = previousOverflow;
          body.style.paddingRight = previousPadding;
        };
      }, [bus.open]);

      React.useEffect(() => {
        if (!bus.open) return undefined;
        const node = containerRef.current;
        const previous = typeof document !== 'undefined' ? document.activeElement : null;
        function onKeyDown(event) {
          if (!event) return;
          if (event.key === 'Escape') {
            if (event.stopPropagation) event.stopPropagation();
            if (event.preventDefault) event.preventDefault();
            close();
            return;
          }
          if (event.key !== 'Tab' || !node) return;
          const focusables = node.querySelectorAll(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          );
          if (!focusables.length) {
            if (event.preventDefault) event.preventDefault();
            if (node.focus) node.focus();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const current = document.activeElement;
          if (!node.contains(current)) {
            if (event.preventDefault) event.preventDefault();
            if (first.focus) first.focus();
            return;
          }
          if (event.shiftKey && current === first) {
            if (event.preventDefault) event.preventDefault();
            if (last.focus) last.focus();
          } else if (!event.shiftKey && current === last) {
            if (event.preventDefault) event.preventDefault();
            if (first.focus) first.focus();
          }
        }
        document.addEventListener('keydown', onKeyDown, true);
        if (node && node.focus) {
          try { node.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
        return () => {
          document.removeEventListener('keydown', onKeyDown, true);
          try {
            if (previous && previous.focus) previous.focus();
          } catch (err) { /* 忽略聚焦失败 */ }
        };
      }, [bus.open]);

      function close() {
        setConfirmRestore(false);
        setArchiveOpen(false);
        roomBus.set({ open: false });
      }

      function doRestore() {
        setConfirmRestore(false);
        setArchiveOpen(false);
        setPanel('resume');
        if (typeof actions.reset === 'function') actions.reset();
      }

      if (!bus.open) return null;

      // 完成态以数据为准：有对应产物即视为已完成，stage 只决定“当前步”高亮。
      const evidence = [
        !!(state && state.resume && (state.resume.name || state.resume.path)),
        !!(state && state.job && state.job.analysis),
        !!(asArray(state && state.rounds).length && state && state.plan && asArray(state.plan.questions).length),
        Object.keys(answers || {}).length > 0,
        !!(state && state.report),
        !!(state && state.optimized),
      ];
      const doneCount = evidence.filter(Boolean).length;
      const progressPct = Math.max(0, Math.min(100, Math.round((doneCount / STEP_KEYS.length) * 100)));

      const rail = h('nav', { className: 'ir-rail', 'aria-label': t('room.flow') },
        h('p', { className: 'ir-railTitle' }, t('room.flow')),
        STEP_KEYS.map((key, index) => {
          // 完成态只认产物，不认上一次的 stage：还原/步骤回退后不会再残留“已完成”。
          const done = !!evidence[index];
          const current = index === stageIndex;
          return h('button', {
            key: key,
            type: 'button',
            className: 'ir-step',
            'data-done': done ? '1' : '0',
            'data-current': current ? '1' : '0',
            'aria-current': current ? 'step' : undefined,
            onClick: () => setPanel(key),
          },
            h('span', { className: 'ir-stepNum' }, done ? h(IrIcon, { name: 'check', size: 11 }) : String(index + 1)),
            h('span', { className: 'ir-stepBody' },
              h('span', { className: 'ir-stepName' }, t('stage.' + key)),
              h('span', { className: 'ir-stepState' },
                done ? t('rail.statusDone') : (current ? t('rail.statusActive') : t('rail.statusTodo'))),
            ),
          );
        }),
        h('div', { className: 'ir-railCard' },
          h('div', { className: 'ir-kv' }, h('span', null, t('room.live')), h('strong', null, isLive ? t('room.liveText') : t('room.idleText'))),
          h('div', { className: 'ir-kv' }, h('span', null, t('context.progress')), h('strong', null, answered + ' / ' + total)),
          h('div', { className: 'ir-kv' }, h('span', null, t('context.elapsed')), h('strong', null, elapsed || '00:00')),
        ),
        h('p', { className: 'ir-note', style: { padding: '0 4px', marginTop: 10 } }, t('room.shortcut')),
      );

      const job = (state && state.job) || {};
      const analysis = job.analysis && typeof job.analysis === 'object' ? job.analysis : {};
      const keywords = asArray(analysis.keywords).slice(0, 6);
      const resume = (state && state.resume) || {};
      const speech = normalizeSpeech(store.speech || {});
      const rounds = asArray(state && state.rounds);

      const aside = h('aside', { className: 'ir-side', 'aria-label': t('room.liveContext') },
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.job')),
          (analysis.role || job.title) ? h('div', null,
            h('p', { className: 'ir-p', style: { margin: '0 0 2px', color: '#efe7d6', fontWeight: 600 } }, String(analysis.role || job.title || '')),
            analysis.company ? h('p', { className: 'ir-note', style: { margin: 0 } }, String(analysis.company)) : null,
          ) : h('p', { className: 'ir-note', style: { margin: 0 } }, t('context.noJob')),
          keywords.length
            ? h('div', { className: 'ir-tags', style: { marginTop: 8 } },
              keywords.map((item, index) => h(Tag, { key: 'kw' + index, tone: 'gold' }, String(item))))
            : null,
        ),
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.resume')),
          resume.name
            ? h('div', null,
              h('p', { className: 'ir-p', style: { margin: '0 0 2px', color: '#efe7d6', fontWeight: 600 } }, String(resume.name)),
              h('p', { className: 'ir-note', style: { margin: 0 } },
                interpolate(t('resume.charsValue'), { count: toInt(resume.chars, 0) })),
            )
            : h('p', { className: 'ir-note', style: { margin: 0 } }, t('context.noResume')),
          rounds.length
            ? h('div', { className: 'ir-tags', style: { marginTop: 8 } },
              rounds.map((round) => h(Tag, { key: 'rd' + round }, interpolate(t('report.roundN'), { n: round }))))
            : null,
        ),
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.progress')),
          h('div', { className: 'ir-kv' }, h('span', null, t('context.progress')),
            h('strong', null, interpolate(t('context.progressOf'), { done: answered, total: total }))),
          h(Meter, { value: total ? Math.round((answered / total) * 100) : 0 }),
          stage !== 'idle'
            ? h('p', { className: 'ir-note', style: { marginTop: 8 } },
              h('span', { className: 'ir-badge' }, t('stage.' + (STEP_KEYS[stageIndex] || 'resume'))))
            : null,
        ),
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.voice')),
          h('div', { className: 'ir-kv' },
            h('span', null, h(IrIcon, { name: speech.available === false ? 'micOff' : 'mic', size: 12 })),
            h('strong', { style: { color: speech.available === false ? '#c58b8b' : '#d9b26a' } },
              speech.available === false ? t('context.voiceOff') : (speech.available === true ? t('context.voiceOn') : t('context.voiceProbing'))),
          ),
          speech.available === false
            ? h('p', { className: 'ir-voiceHint', style: { marginTop: 6 } }, speech.hint || t('interview.voiceUnavailable'))
            : null,
        ),
      );

      let panelNode = null;
      const panelProps = {
        t: t,
        sessionId: sessionId,
        store: store,
        state: state,
        files: store.files,
        progress: store.progress,
        speech: store.speech,
        actions: actions,
        onOpenPanel: setPanel,
        onEnterInterview: () => setPanel('interview'),
      };
      if (panel === 'resume') panelNode = h(ResumePanel, panelProps);
      else if (panel === 'job') panelNode = h(JobPanel, panelProps);
      else if (panel === 'rounds') panelNode = h(RoundsPanel, panelProps);
      else if (panel === 'interview') panelNode = h(InterviewPanel, panelProps);
      else if (panel === 'report') panelNode = h(ReportPanel, panelProps);
      else panelNode = h(OptimizePanel, panelProps);

      const loading = !state && !store.error;
      let stageBody;
      if (!sessionId) {
        stageBody = h(EmptyState, { t: t, icon: 'alert', title: t('room.noSession'), text: t('pill.open') },
          h('button', { type: 'button', className: 'ir-btn', style: { marginTop: 8 }, onClick: close }, t('room.close')),
        );
      } else if (loading) {
        stageBody = h(PanelLoading, { t: t, title: t('room.loading'), hint: t('skeleton.loading'), lines: 7 });
      } else if (!state && store.error) {
        stageBody = h(EmptyState, { t: t, icon: 'alert', title: t('room.loadFailed'), text: String(store.error.message || '') },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold',
            style: { marginTop: 8 },
            onClick: () => actions.refresh(),
          }, h(IrIcon, { name: 'refresh', size: 12 }), t('common.retry')),
        );
      } else {
        // 步骤级失败用面板内弹窗承接（带错误码与重试），不遮住整块内容。
        const stepErrors = store.stepErrors || {};
        let stepDialog = null;
        if (panel === 'rounds' && stepErrors.plan) {
          stepDialog = h(StepErrorDialog, {
            t: t,
            error: stepErrors.plan,
            busy: store.busy === 'plan',
            title: t('rounds.title'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('plan');
              if (actions.generatePlan) actions.generatePlan(asArray(state && state.rounds));
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('plan'); },
          });
        } else if (panel === 'report' && stepErrors.report) {
          stepDialog = h(StepErrorDialog, {
            t: t,
            error: stepErrors.report,
            busy: store.busy === 'report',
            title: t('report.title'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('report');
              if (actions.generateReport) actions.generateReport();
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('report'); },
          });
        } else if (panel === 'optimize' && stepErrors.optimize) {
          stepDialog = h(StepErrorDialog, {
            t: t,
            error: stepErrors.optimize,
            busy: store.busy === 'optimize',
            title: t('optimize.title'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('optimize');
              if (actions.optimize) actions.optimize();
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('optimize'); },
          });
        }
        stageBody = h(React.Fragment, null,
          h(IrErrorBoundary, { t: t, key: sessionId + ':' + panel }, panelNode),
          stepDialog,
        );
      }

      const banner = store.error && state
        ? h(InlineBanner, { kind: 'error', text: String(store.error.message || t('error.banner')), onDismiss: null, t: t })
        : null;

      const restoreDialog = sessionDataMatches && confirmRestore
        ? h(Modal, {
          t: t,
          icon: 'restore',
          title: t('room.restoreTitle'),
          subtitle: t('room.restoreHint'),
          onClose: () => setConfirmRestore(false),
        },
          h('p', { className: 'ir-modalText' }, t('room.restoreText')),
          h('div', { className: 'ir-modalFoot' },
            h('button', { type: 'button', className: 'ir-btn ir-btn--gold', onClick: doRestore },
              h(IrIcon, { name: 'restore', size: 12 }), t('room.restoreConfirm')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--ghost', onClick: () => setConfirmRestore(false) }, t('common.cancel')),
          ),
        )
        : null;

      const archiveDrawer = sessionDataMatches && archiveOpen
        ? h(ArchiveDrawer, {
          key: sessionId + ':' + room.cwd,
          t: t,
          store: store,
          actions: actions,
          onClose: () => setArchiveOpen(false),
        })
        : null;

      const strip = h('div', { className: 'ir-strip' },
        STEP_KEYS.map((key, index) => h('button', {
          key: 'strip-' + key,
          type: 'button',
          className: 'ir-chip',
          'data-active': panel === key ? '1' : '0',
          'data-done': evidence[index] ? '1' : '0',
          onClick: () => setPanel(key),
        }, t('stage.' + key))),
      );

      const tree = h('div', {
        ref: containerRef,
        className: 'ir-room',
        'data-theme': theme,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'ir-room-title',
        tabIndex: -1,
        onMouseDown: (event) => { if (event && event.target === event.currentTarget) close(); },
      },
        h(StyleSheet, { scope: 'room', css: ROOM_CSS }),
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('div', { className: 'ir-spot', 'aria-hidden': 'true' }),
        h('header', { className: 'ir-top' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 } },
            h('span', { className: 'ir-brandGlyph', 'aria-hidden': 'true' }, h(IrIcon, { name: 'target', size: 18 })),
            h('div', { style: { minWidth: 0 } },
              h('h2', { id: 'ir-room-title', className: 'ir-title' }, t('room.title')),
              h('p', { className: 'ir-subtitle' }, t('room.subtitle')),
            ),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            store.versionInfo && store.versionInfo.stale
              ? h('span', {
                className: 'ir-stale',
                title: `${t('room.staleHint')}（运行中 ${store.versionInfo.version} → 磁盘 ${store.versionInfo.diskVersion}）`,
              }, t('room.staleBadge'))
              : null,
            h(ModelPill, {
              t: t,
              theme: theme,
              current: store.modelCurrent || (store.models && store.models.current) || null,
              models: store.models,
              busy: store.busy,
              error: store.modelsError,
              onLoad: () => { if (typeof actions.loadModels === 'function') actions.loadModels(); },
              onSelect: (payload) => { if (typeof actions.selectModel === 'function') actions.selectModel(payload); },
            }),
            h('span', { className: 'ir-live', 'data-live': isLive ? '1' : '0' },
              h('span', { className: 'ir-liveDot' }),
              isLive ? t('room.liveText') : t('room.idleText')),
            h('span', { className: 'ir-clock', title: t('room.clock') }, fmtClock(now instanceof Date ? now : new Date(now))),
            store.versionInfo && store.versionInfo.version
              ? h('span', { className: 'ir-ver', title: t('room.versionHint') }, `v${store.versionInfo.version}`)
              : null,
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: theme === 'light' ? t('room.themeToDark') : t('room.themeToLight'),
              'aria-label': theme === 'light' ? t('room.themeToDark') : t('room.themeToLight'),
              'aria-pressed': theme === 'light' ? 'true' : 'false',
              onClick: toggleTheme,
            }, h(IrIcon, { name: theme === 'light' ? 'moon' : 'sun', size: 14 })),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: t('room.archiveHint'),
              'aria-label': t('room.archive'),
              onClick: () => setArchiveOpen(true),
            }, h(IrIcon, { name: 'archive', size: 14 })),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: t('room.restoreHint'),
              'aria-label': t('room.restore'),
              onClick: () => setConfirmRestore(true),
            }, h(IrIcon, { name: 'restore', size: 14 })),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: t('room.closeHint'),
              'aria-label': t('room.close'),
              onClick: close,
            }, h(IrIcon, { name: 'close', size: 15 })),
          ),
        ),
        h('div', { className: 'ir-topBar', 'aria-hidden': 'true' },
          h('div', { className: 'ir-topBarFill', style: { width: progressPct + '%' } }),
        ),
        strip,
        h(NoticeStack, { notices: store.notices, onDismiss: actions.dismissNotice, t: t }),
        restoreDialog,
        archiveDrawer,
        banner,
        h('div', { className: 'ir-body' },
          rail,
          h('main', { className: 'ir-stage' },
            h('div', { className: 'ir-stageBody' }, stageBody),
          ),
          aside,
        ),
        h('footer', { className: 'ir-foot' },
          h('span', null, t('room.footnote')),
          h('span', { className: 'ir-spacer' }),
          h('span', { className: 'ir-footSep' }, t('room.live')),
          h('span', { className: 'ir-clock' }, fmtClock(now instanceof Date ? now : new Date(now))),
        ),
      );

      const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function'
        ? ReactDOM.createPortal
        : null;
      if (createPortal && typeof document !== 'undefined' && document.body) {
        return createPortal(tree, document.body);
      }
      return tree;
    }
/* ---- 90-apply.js ---- */
    /* ========================================================================
     * 插件装配
     * ====================================================================== */

    /**
     * 安全注册槽位：优先 slots.inject(owner, cb)，回调返回值由宿主自动清理；
     * 宿主没有 inject 时退回直接 register，并捕获异常避免整个插件崩掉。
     */
    function mountSlot(ctx, name, id, order, Component) {
      /* 会话作用域槽位由宿主以 inject(sessionId) 回填 props；不声明 inject 时
       * 组件拿到的是空对象，sessionId/preset 都取不到，会导致整体不渲染。 */
      const spec = {
        name: name,
        id: id,
        order: order,
        locale: NS,
        inject: (sessionId) => ({ sessionId: sessionId }),
      };
      try {
        if (ctx && ctx.slots && typeof ctx.slots.inject === 'function') {
          ctx.slots.inject(name, () => ctx.slots.register(spec, Component));
          return;
        }
        if (ctx && ctx.slots && typeof ctx.slots.register === 'function') {
          ctx.slots.register(spec, Component);
        }
      } catch (error) {
        try {
          console.warn('[interview-room] 槽位注册失败：' + name, error);
        } catch (logError) {
          /* 忽略控制台不可用 */
        }
      }
    }

    function apply(ctx) {
      moduleT = makeT(ctx);
      pluginCtx = ctx;

      try {
        if (ctx && ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), 'interview-room: dictionaries');
        }
      } catch (error) {
        try { console.warn('[interview-room] 词典注册失败', error); } catch (logError) { /* 忽略 */ }
      }

      /* 进入会话头部：金色胶囊入口 */
      mountSlot(ctx, 'conversation.session.header.utilities', 'interview-room', 40, HeaderPill);
      /* 输入框下方：玻璃工具条 */
      mountSlot(ctx, 'conversation.composer.dock', 'interview-room-bar', 30, ComposerBar);
      /* 空会话英雄区：右侧快捷入口（新会话一建好就能看到） */
      mountSlot(ctx, 'conversation.hero.options', 'interview-room-hero', 60, HeroEntry);
      /* 全屏房间 */
      mountSlot(ctx, 'shell.overlay', 'interview-room-room', 60, InterviewRoom);
    }
    return {
      inject: ['slots', 'locale'],
      apply: apply,
      __internals: {
        HeaderPill: HeaderPill,
        ComposerBar: ComposerBar,
        InterviewRoom: InterviewRoom,
        ResumePanel: ResumePanel,
        JobPanel: JobPanel,
        isCompletedBridgeCapture: isCompletedBridgeCapture,
        RoundsPanel: RoundsPanel,
        RoomSettingsCard: RoomSettingsCard,
        InterviewPanel: InterviewPanel,
        ReportPanel: ReportPanel,
        OptimizePanel: OptimizePanel,
        IrErrorBoundary: IrErrorBoundary,
        roomBus: roomBus,
        useInterviewRoom: useInterviewRoom,
        createInterviewApi: createInterviewApi,
        interviewRoomReducer: interviewRoomReducer,
        makeNotice: makeNotice,
        dispatchForSession: dispatchForSession,
        sessionScopedStore: sessionScopedStore,
        INITIAL_ROOM_STATE: INITIAL_ROOM_STATE,
        ModelPill: ModelPill,
        StepErrorDialog: StepErrorDialog,
        Modal: Modal,
        NoticeStack: NoticeStack,
        InlineBanner: InlineBanner,
        ArchiveDrawer: ArchiveDrawer,
        VoiceSettingsDialog: VoiceSettingsDialog,
      },
    };
  },
});
