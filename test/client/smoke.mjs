/* ============================================================================
 * 面试直通室 · 浏览器产物冒烟测试
 * ----------------------------------------------------------------------------
 * 无浏览器环境下验证：
 *   1. client.js 能被 __ModuleLoader__ 加载，factory 返回正确的插件形态；
 *   2. apply() 在 right owner 槽位上注册恰好 3 个组件；
 *   3. 每个组件用最小 props 调用都不抛错、返回合法元素；
 *   4. locale/zh.json、locale/en.json 结构对齐，client.js 里出现的每个 t()
 *      字面量键都能在 zh 词典里找到（缺键会直接 FAIL）。
 *
 * 用法：node test/client/smoke.mjs
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const clientPath = path.join(root, 'client.js');

let passed = 0;
const failures = [];

function check(label, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('  PASS  ' + label);
  } else {
    failures.push(label + (detail ? ' :: ' + detail : ''));
    console.log('  FAIL  ' + label + (detail ? ' :: ' + detail : ''));
  }
}

/* ------------------------------------------------------------- 运行环境 stub */

earlyStub();
function earlyStub() {
  globalThis.window = {
    __ModuleLoader__: {
      load(spec) {
        globalThis.__capturedSpec = spec;
      },
    },
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame() {
      return 1;
    },
    cancelAnimationFrame() {},
    matchMedia() {
      return { matches: false, addEventListener() {}, removeEventListener() {} };
    },
  };
  globalThis.document = {
    body: {
      style: {},
      appendChild() {},
      removeChild() {},
      contains() {
        return false;
      },
    },
    documentElement: { clientWidth: 1440 },
    activeElement: null,
    createElement() {
      return { style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} };
    },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll() {
      return [];
    },
  };
  globalThis.requestAnimationFrame = window.requestAnimationFrame;
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame;
  globalThis.setInterval = globalThis.setInterval || (() => 0);
  globalThis.clearInterval = globalThis.clearInterval || (() => {});
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get() { return 'application/json'; } },
    async json() {
      return { ok: true, state: {}, speech: { available: false } };
    },
    async text() {
      return '';
    },
  });
}

/* ------------------------------------------------------------------ React mock */

function createReactMock() {
  class Component {
    constructor(props) {
      this.props = props || {};
      this.state = {};
    }
    setState(patch) {
      this.state = Object.assign({}, this.state, typeof patch === 'function' ? patch(this.state) : patch);
    }
    forceUpdate() {}
    render() {
      return null;
    }
  }
  Component.getDerivedStateFromError = function () {
    return { failed: true };
  };

  class PureComponent extends Component {}

  const React = {
    createElement(type, props, ...children) {
      return {
        __element: true,
        type,
        props: props || {},
        children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
      };
    },
    Fragment: 'Fragment',
    StrictMode: 'StrictMode',
    Component,
    PureComponent,
    createContext() {
      return { Provider: 'Provider', Consumer: 'Consumer', displayName: 'Ctx' };
    },
    useContext() {
      return {};
    },
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, function noopSet() {}];
    },
    useReducer(reducer, initialArg, init) {
      const state = typeof init === 'function' ? init(initialArg) : initialArg;
      return [state, function noopDispatch() {}];
    },
    useEffect() {},
    useLayoutEffect() {},
    useMemo(fn) {
      return fn();
    },
    useCallback(fn) {
      return fn;
    },
    useRef(initial) {
      return { current: initial };
    },
    useImperativeHandle() {},
    memo(component) {
      return component;
    },
    forwardRef(component) {
      return component;
    },
    Children: {
      map(children, fn) {
        return (Array.isArray(children) ? children : [children]).map((child, index) => fn(child, index));
      },
      toArray(children) {
        return Array.isArray(children) ? children : [children];
      },
      count(children) {
        return (Array.isArray(children) ? children : [children]).length;
      },
      only(children) {
        return children;
      },
    },
  };
  return React;
}

const React = createReactMock();
const ReactDOM = {
  createPortal(node) {
    return node;
  },
  render() {},
  unmountComponentAtNode() {},
  findDOMNode() {
    return null;
  },
};
const mockRequire = (id) => {
  if (id === 'react') return React;
  if (id === 'react-dom') return ReactDOM;
  if (id === 'react-dom/client') return { createPortal: ReactDOM.createPortal };
  throw new Error('unexpected require: ' + id);
};

/* ------------------------------------------------------------------ 加载产物 */

const source = fs.readFileSync(clientPath, 'utf8');
check('client.js 存在且非空', source.length > 1000, String(source.length) + ' bytes');

let bootError = null;
try {
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', source)(
    globalThis.window,
    globalThis.document,
    globalThis.requestAnimationFrame,
    globalThis.cancelAnimationFrame,
  );
} catch (error) {
  bootError = error;
}
check('client.js 可执行（无语法/顶层异常）', !bootError, bootError && bootError.message);

const spec = globalThis.__capturedSpec;
check('__ModuleLoader__.load 被调用', !!spec);
if (!spec) {
  console.log('\n致命错误：产物没有注册到 __ModuleLoader__，后续检查跳过。');
  process.exit(1);
}
check('插件 id 正确', spec.id === 'dsh-plugin-interview-room', String(spec.id));

let plugin = null;
try {
  plugin = spec.factory(mockRequire);
} catch (error) {
  check('factory 可执行', false, error.message);
}
check('factory 返回插件对象', !!plugin);
check('inject 声明 slots/locale', Array.isArray(plugin.inject)
  && plugin.inject.indexOf('slots') >= 0
  && plugin.inject.indexOf('locale') >= 0,
  JSON.stringify(plugin.inject));
check('apply 是函数', typeof plugin.apply === 'function');

/* ------------------------------------------------------------------ 槽位注册 */

const registrations = [];
const dictionaryRegistrations = [];
const ctx = {
  effect(fn) {
    const dispose = fn();
    return typeof dispose === 'function' ? dispose : () => {};
  },
  locale: {
    register(namespace, dicts) {
      dictionaryRegistrations.push({ namespace, dicts });
      return () => {};
    },
    bind() {
      return () => undefined; // 模拟宿主词典尚未加载，走 zh 兜底
    },
  },
  slots: {
    inject(owner, factory) {
      factory();
    },
    register(slotSpec, component) {
      registrations.push({ spec: slotSpec, component });
      return () => {};
    },
  },
};

let applyError = null;
try {
  plugin.apply(ctx);
} catch (error) {
  applyError = error;
}
check('apply 不抛错', !applyError, applyError && applyError.message);
check('注册恰好 4 个槽位', registrations.length === 4, 'got ' + registrations.length);

const expected = [
  ['conversation.session.header.utilities', 'interview-room', 40],
  ['conversation.composer.dock', 'interview-room-bar', 30],
  ['conversation.hero.options', 'interview-room-hero', 60],
  ['shell.overlay', 'interview-room-room', 60],
];
expected.forEach(([name, id, order], index) => {
  const entry = registrations[index];
  const label = '槽位 #' + (index + 1) + ' ' + name + '/' + id;
  if (!entry) {
    check(label, false, 'missing');
    return;
  }
  check(label + ' · name', entry.spec.name === name, String(entry.spec.name));
  check(label + ' · id', entry.spec.id === id, String(entry.spec.id));
  check(label + ' · order', entry.spec.order === order, String(entry.spec.order));
  check(label + ' · locale', entry.spec.locale === 'interview-room', String(entry.spec.locale));
  check(label + ' · component', typeof entry.component === 'function');
});

check('词典注册命名空间 interview-room', dictionaryRegistrations.length === 1
  && dictionaryRegistrations[0].namespace === 'interview-room', String(dictionaryRegistrations.length));
if (dictionaryRegistrations.length) {
  const dicts = dictionaryRegistrations[0].dicts || {};
  check('词典同时含 zh / en', !!dicts.zh && !!dicts.en);
  check('zh meta.title 存在', !!(dicts.zh && dicts.zh.meta && dicts.zh.meta.title), JSON.stringify(dicts.zh && dicts.zh.meta));
  check('en meta.title 存在', !!(dicts.en && dicts.en.meta && dicts.en.meta.title), JSON.stringify(dicts.en && dicts.en.meta));
}

/* ------------------------------------------------------------------ 组件渲染 */

const internals = plugin.__internals || {};
const t = (key) => key;

// 通知状态只保留最新一条；即使旧状态里有多个，也只渲染最新一条。
const oldNotices = [
  { id: 'notice-archive', kind: 'info', text: '已归档', tag: 'archive' },
  { id: 'notice-model-old', kind: 'info', text: '旧模型', tag: 'model' },
];
const latestNotice = { id: 'notice-model-latest', kind: 'info', text: '已切换到新模型', tag: 'model' };
if (typeof internals.interviewRoomReducer === 'function' && internals.INITIAL_ROOM_STATE) {
  const noticeState = Object.assign({}, internals.INITIAL_ROOM_STATE, {
    sessionId: 'session-one', cwd: 'C:/one', notices: oldNotices,
    state: { resume: { name: 'old-session-resume.pdf' } }, files: { resume: 'old-session-resume.pdf' },
    stepErrors: { job: { message: '旧会话错误' } }, archives: [{ id: 'old-archive' }],
    modelsError: '旧会话模型列表错误',
    busy: 'archive', busyAt: 123, uploadPercent: 42,
  });
  const nextNoticeState = internals.interviewRoomReducer(noticeState, { type: 'notice', notice: latestNotice });
  check('通知状态只保留最新一条', nextNoticeState.notices.length === 1
    && nextNoticeState.notices[0].id === latestNotice.id);
  const dismissedNoticeState = internals.interviewRoomReducer(nextNoticeState, {
    type: 'notice:dismiss', id: latestNotice.id,
  });
  check('关闭最新通知后通知区清空', dismissedNoticeState.notices.length === 0);
  const changedSessionState = internals.interviewRoomReducer(nextNoticeState, {
    type: 'session:set', sessionId: 'session-two', cwd: 'C:/two',
  });
  check('切换会话时清除上一会话通知', changedSessionState.notices.length === 0);
  check('切换会话时清理旧会话忙碌状态', changedSessionState.busy === ''
    && changedSessionState.busyAt === 0 && changedSessionState.uploadPercent === 0);
  check('切换会话时清理旧会话数据和步骤错误', changedSessionState.state === null
    && changedSessionState.files === null && Object.keys(changedSessionState.stepErrors).length === 0
    && changedSessionState.archives === null && changedSessionState.modelsError === '');
  const staleDispatches = [];
  const staleAccepted = internals.dispatchForSession((action) => staleDispatches.push(action), {
    current: { sessionId: 'session-two', cwd: 'C:/two' },
  }, 'session-one', 'C:/one', { type: 'notice', notice: latestNotice });
  check('旧会话异步通知被拦截', staleAccepted === false && staleDispatches.length === 0);
  const scopedStore = internals.sessionScopedStore(noticeState, 'session-two', 'C:/two');
  check('会话标识切换后旧数据在首帧不可见', scopedStore.sessionId === 'session-two'
    && scopedStore.state === null && scopedStore.files === null && scopedStore.notices.length === 0
    && scopedStore.stepErrors && Object.keys(scopedStore.stepErrors).length === 0 && scopedStore.modelsError === '');
} else {
  check('通知 reducer 可测试', false, '缺少 interviewRoomReducer / INITIAL_ROOM_STATE');
}
if (typeof internals.NoticeStack === 'function') {
  const noticeView = internals.NoticeStack({ notices: oldNotices.concat(latestNotice), t: t });
  check('通知组件只渲染最新一条', !!noticeView && noticeView.children.length === 1
    && noticeView.children[0].props.text === latestNotice.text);
  const successNotice = internals.makeNotice('success', '批量评分完成');
  const successView = internals.NoticeStack({ notices: [successNotice], t: t });
  const successBannerElement = successView && successView.children[0];
  const successBanner = successBannerElement && typeof internals.InlineBanner === 'function'
    ? internals.InlineBanner(successBannerElement.props)
    : null;
  check('成功通知使用成功样式和 status 语义', !!successBanner
    && successBanner.props.className.indexOf('ir-banner--success') >= 0
    && successBanner.props.role === 'status'
    && successBanner.children[0].props.name === 'check');
} else {
  check('通知组件可测试', false, '缺少 NoticeStack');
}
if (typeof internals.makeNotice === 'function') {
  check('makeNotice 保留 success 类型', internals.makeNotice('success', '完成').kind === 'success');
} else {
  check('makeNotice 可测试', false, '缺少 makeNotice');
}

const emptyStore = {
  sessionId: 's1',
  cwd: 'C:/proj',
  state: null,
  files: null,
  progress: null,
  speech: { available: false, hint: '当前未检测到可用的语音模型，请手写输入答案' },
  error: null,
  busy: '',
  notices: [],
};
const sampleState = {
  stage: 'interviewing',
  resume: { name: 'resume.pdf', ext: 'pdf', path: 'resume.pdf', chars: 1234 },
  job: {
    url: 'https://example.com/job/1',
    title: '高级前端工程师',
    company: '示例科技',
    analysis: {
      company: '示例科技',
      role: '高级前端工程师',
      seniority: '高级',
      domain: 'SaaS',
      mustHave: ['React'],
      niceToHave: ['Node.js'],
      keywords: ['React', 'TypeScript', '性能优化'],
      roundFocus: { 1: ['基础'], 2: ['项目'], 3: ['综合'] },
    },
  },
  rounds: [1, 2],
  plan: {
    total: 2,
    maxSelectable: 2,
    questions: [
      { id: 'q1', round: 1, category: '基础', question: '介绍一下你自己', relevance: 92, points: ['结构'], reference: '参考 1' },
      { id: 'q2', round: 2, category: '项目', question: '讲讲最有挑战的项目', relevance: 81, points: ['STAR'], reference: '参考 2' },
    ],
  },
  active: { startedAt: Date.now() - 65_000, mode: 'all', questionIds: ['q1', 'q2'] },
  answers: {
    q1: {
      text: '我是一名前端工程师。',
      input: 'text',
      score: {
        total: 82,
        dimensions: { 专业能力: 85, 逻辑表达: 78, 岗位匹配: 82, 表达深度: 80 },
        hit: ['结构清晰'],
        miss: ['量化结果'],
        strengths: ['表达自然'],
        gaps: ['缺少数据'],
        advice: '补充量化指标',
        betterAnswer: '参考回答……',
      },
    },
  },
  report: {
    createdAt: Date.now(),
    overallScore: 82,
    matchScore: 78,
    roundScores: { 1: 80, 2: 76 },
    summary: '整体不错',
    strengths: ['表达'],
    risks: ['深度'],
    suggestions: [{ title: '补充案例', detail: '多讲结果', priority: '高' }],
    learningPlan: [{ topic: '系统设计', why: '补短板', how: '每周一题' }],
    files: { md: 'report.md', html: 'report.html', pdf: 'report.pdf' },
  },
  optimized: {
    createdAt: Date.now(),
    format: 'md',
    file: 'optimized.md',
    compare: { md: 'compare.md', html: 'compare.html', pdf: 'compare.pdf' },
    changes: [{ section: '工作经历', before: '负责前端', after: '主导前端架构', reason: '体现主导' }],
  },
};

const storeWithSample = Object.assign({}, emptyStore, {
  state: sampleState,
  files: { report: sampleState.report.files },
  speech: { available: true, hint: '' },
});

const panelProps = {
  t,
  store: storeWithSample,
  state: sampleState,
  files: storeWithSample.files,
  progress: null,
  speech: storeWithSample.speech,
  actions: {},
  onOpenPanel() {},
};

const staleJobState = Object.assign({}, sampleState, {
  job: { url: 'https://old.example/jobs/old', jdText: '旧会话私密 JD', title: '旧会话岗位', analysis: null },
});
const staleJobStore = Object.assign({}, storeWithSample, {
  sessionId: 'old-session', cwd: 'C:/old', status: 'ready', state: staleJobState,
});
const nextSessionJobPanel = internals.JobPanel(Object.assign({}, panelProps, {
  sessionId: 'new-session', store: staleJobStore, state: staleJobState,
}));
const nextSessionJobUrl = collectByType(nextSessionJobPanel, 'input').find((node) => node.props.id === 'ir-job-url');
const nextSessionJobText = collectByType(nextSessionJobPanel, 'textarea').find((node) => node.props.id === 'ir-job-text');
check('岗位面板会话不匹配时不显示旧 URL 或 JD', !!nextSessionJobUrl && !!nextSessionJobText
  && nextSessionJobUrl.props.value === '' && nextSessionJobText.props.value === '');

const cases = [
  ['HeaderPill', { sessionId: 's1', t, agentPreset: 'interview-room' }],
  ['ComposerBar', { sessionId: 's1', t, agentPreset: 'interview-room' }],
  ['ResumePanel', panelProps],
  ['JobPanel', panelProps],
  ['RoundsPanel', panelProps],
  ['InterviewPanel', panelProps],
  ['ReportPanel', panelProps],
  ['OptimizePanel', panelProps],
];

cases.forEach(([name, props]) => {
  const component = internals[name];
  if (typeof component !== 'function') {
    check(name + ' 由 __internals 暴露', false, typeof component);
    return;
  }
  let result = null;
  let error = null;
  try {
    result = component(props);
  } catch (thrown) {
    error = thrown;
  }
  check(name + ' 渲染不抛错', !error, error && (error.stack || error.message));
  check(name + ' 返回非空元素', !!result && result.__element === true,
    result === null ? 'null' : typeof result);
});

// 候选人画像卡片：有 resumeProfile 时展示，没有时整块不出现
if (typeof internals.RoundsPanel === 'function') {
  const profileState = Object.assign({}, panelProps.state, {
    resumeProfile: { text: '张三，5 年前端，主导交易链路重构。', chars: 18, targetChars: 2000, fallback: false },
  });
  const withProfileText = collectText(internals.RoundsPanel(Object.assign({}, panelProps, { state: profileState })));
  check('画像卡片展示标题与字数', withProfileText.includes('rounds.profileTitle'));
  check('画像卡片展示来源说明', withProfileText.includes('rounds.profileHint'));
  const withoutProfileText = collectText(internals.RoundsPanel(panelProps));
  check('无画像时不渲染画像卡片', !withoutProfileText.includes('rounds.profileTitle'));
}

// 插件设置卡片：可写回时给出保存按钮，不支持写回时给只读提示
if (typeof internals.RoomSettingsCard === 'function') {
  const render = (configurable) => internals.RoomSettingsCard({
    t,
    store: { settings: { referenceMaxChars: 600, profileChars: 2000, configurable }, busy: '' },
    actions: {},
  });
  const writableText = collectText(render(true));
  check('设置卡片展示标题', writableText.includes('rounds.settingsTitle'));
  check('设置卡片默认收起', writableText.includes('rounds.settingsShow'));
  const readonlyText = collectText(render(false));
  check('不支持写回时展示只读态', readonlyText.includes('rounds.settingsReadonly'));
}

// 空状态（store 全空）也要能渲染
const emptyPanelProps = {
  t,
  store: emptyStore,
  state: {},
  files: null,
  progress: null,
  speech: emptyStore.speech,
  actions: {},
  onOpenPanel() {},
};
['ResumePanel', 'JobPanel', 'RoundsPanel', 'InterviewPanel', 'ReportPanel', 'OptimizePanel'].forEach((name) => {
  const component = internals[name];
  let error = null;
  let result = null;
  try {
    result = component(emptyPanelProps);
  } catch (thrown) {
    error = thrown;
  }
  check(name + ' 空状态渲染不抛错', !error, error && (error.stack || error.message));
  check(name + ' 空状态返回非空元素', !!result && result.__element === true, result === null ? 'null' : typeof result);
});

// 房间关闭时应当返回 null（不 portal、不占位）
if (typeof internals.InterviewRoom === 'function') {
  let error = null;
  let result = null;
  try {
    result = internals.InterviewRoom({ sessionId: 's1', t });
  } catch (thrown) {
    error = thrown;
  }
  check('InterviewRoom 关闭态不抛错', !error, error && (error.stack || error.message));
  check('InterviewRoom 关闭态返回 null', result === null, String(result));
}

// 样式必须随任意一个入口一起注入，否则界面完全无样式
function collectStyleScopes(node, out) {
  if (!node || typeof node !== 'object') return out;
  // StyleSheet 组件元素：带有 css + scope 两个 props
  if (node.props && node.props.css && typeof node.props.scope === 'string') out.push(node.props.scope);
  if (node.type === 'style' && node.props) out.push(String(node.props['data-ir-style'] || ''));
  const nested = node.props && node.props.children;
  if (nested) (Array.isArray(nested) ? nested : [nested]).forEach((child) => collectStyleScopes(child, out));
  if (Array.isArray(node.children)) node.children.forEach((child) => collectStyleScopes(child, out));
  return out;
}

{
  const pillScopes = collectStyleScopes(internals.HeaderPill({ sessionId: 's1', t, agentPreset: 'interview-room' }), []);
  check('HeaderPill 注入 shell 样式', pillScopes.indexOf('shell') >= 0, JSON.stringify(pillScopes));
  const barScopes = collectStyleScopes(internals.ComposerBar({ sessionId: 's1', t, agentPreset: 'interview-room' }), []);
  check('ComposerBar 注入 shell 样式', barScopes.indexOf('shell') >= 0, JSON.stringify(barScopes));
}

// 打开状态：portal 后的三段式布局要能完整渲染出来
if (internals.roomBus && typeof internals.roomBus.set === 'function' && typeof internals.InterviewRoom === 'function') {
  internals.roomBus.set({
    open: true,
    panel: 'resume',
    sessionId: 's1',
    requestAt: Date.now(),
    stage: 'interviewing',
    live: true,
    answered: 1,
    total: 2,
  });
  let openError = null;
  let openTree = null;
  try {
    openTree = internals.InterviewRoom({ sessionId: 's1', cwd: 'C:/proj', t });
  } catch (thrown) {
    openError = thrown;
  }
  check('InterviewRoom 打开态渲染不抛错', !openError, openError && (openError.stack || openError.message));
  check('InterviewRoom 打开态返回非空元素', !!openTree && openTree.__element === true,
    openTree === null ? 'null' : typeof openTree);

  const classes = [];
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.props) {
      const className = node.props.className;
      if (className) classes.push(Array.isArray(className) ? className.join(' ') : String(className));
      const nested = node.props.children;
      if (nested) (Array.isArray(nested) ? nested : [nested]).forEach(walk);
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  })(openTree);
  const hasClass = (needle) => classes.some((name) => name.indexOf(needle) >= 0);
  check('打开态含 .ir-room 对话框容器', hasClass('ir-room'));
  check('打开态含左侧步骤栏 .ir-rail', hasClass('ir-rail'));
  check('打开态含舞台 .ir-stage', hasClass('ir-stage'));
  check('打开态含右侧上下文栏 .ir-side', hasClass('ir-side'));
  check('打开态含 6 个步骤 .ir-step', classes.filter((name) => name.indexOf('ir-step') >= 0).length >= 6,
    String(classes.filter((name) => name.indexOf('ir-step') >= 0).length));
  const roomScopes = collectStyleScopes(openTree, []);
  check('打开态注入 room 样式', roomScopes.indexOf('room') >= 0, JSON.stringify(roomScopes));
  check('打开态注入 shell 样式（复用 chip 等）', roomScopes.indexOf('shell') >= 0, JSON.stringify(roomScopes));
  const headerButtons = collectByClass(openTree, 'ir-iconBtn');
  const headerLabels = headerButtons.map((button) => String((button.props && button.props['aria-label']) || ''));
  const hasArchiveBtn = headerLabels.indexOf('归档') >= 0 || headerLabels.indexOf('room.archive') >= 0;
  const hasRestoreBtn = headerLabels.indexOf('一键还原') >= 0 || headerLabels.indexOf('room.restore') >= 0;
  check('打开态含归档按钮', hasArchiveBtn, JSON.stringify(headerLabels));
  check('打开态含一键还原按钮', hasRestoreBtn && headerLabels.length >= 3, JSON.stringify(headerLabels));

  /* 主题：默认深色，头部有切换按钮，room 样式里带浅色覆盖 */
  const roomRoot = collectByClass(openTree, 'ir-room')[0];
  check('房间根节点带 data-theme，默认深色', !!roomRoot && roomRoot.props['data-theme'] === 'dark',
    roomRoot && String(roomRoot.props['data-theme']));
  const hasThemeBtn = headerLabels.some((label) => label.indexOf('浅色') >= 0 || label.indexOf('dark background') >= 0);
  check('头部含主题切换按钮', hasThemeBtn, JSON.stringify(headerLabels));

  let roomCss = '';
  (function collectRoomCss(node) {
    if (!node || typeof node !== 'object') return;
    const props = node.props || {};
    if (props.css && props.scope === 'room') roomCss += String(props.css);
    const nested = props.children;
    if (nested) (Array.isArray(nested) ? nested : [nested]).forEach(collectRoomCss);
    if (Array.isArray(node.children)) node.children.forEach(collectRoomCss);
  })(openTree);
  check('浅色主题样式已注入', roomCss.indexOf('.ir-room[data-theme="light"]') >= 0, String(roomCss.length));
  check('浅色主题换了一套变量', roomCss.indexOf('--ir-ink:#241d13') >= 0);
  check('浅色主题覆盖了输入框底色', roomCss.indexOf('.ir-room[data-theme="light"] .ir-input') >= 0);
  check('浅色主题覆盖了弹窗底色', roomCss.indexOf('.ir-room[data-theme="light"] .ir-modal') >= 0);
  internals.roomBus.set({ open: false, sessionId: '', requestAt: Date.now() });
} else {
  check('roomBus / InterviewRoom 可供打开态测试', false, 'missing');
}

// 错误边界：构造一个会抛错的子组件，调用边界实例方法
if (typeof internals.IrErrorBoundary === 'function') {
  const boundary = new internals.IrErrorBoundary({ t, children: null });
  check('IrErrorBoundary 有 getDerivedStateFromError', typeof internals.IrErrorBoundary.getDerivedStateFromError === 'function');
  let boundaryError = null;
  // componentDidCatch 会向 stderr 打印错误，这里静音以免污染测试输出
  const originalConsoleError = console.error;
  console.error = function () {};
  try {
    boundary.componentDidCatch(new Error('boom'));
  } catch (thrown) {
    boundaryError = thrown;
  } finally {
    console.error = originalConsoleError;
  }
  check('IrErrorBoundary componentDidCatch 不抛错', !boundaryError, boundaryError && boundaryError.message);
  // 模拟 React 在 render 抛出后应用 getDerivedStateFromError 的结果
  boundary.state = Object.assign({}, boundary.state, { error: new Error('boom') });
  const fallback = boundary.render();
  check('IrErrorBoundary 渲染兜底界面', !!fallback && fallback.__element === true, fallback === null ? 'null' : typeof fallback);
}

/* ------------------------------------- 新增：模型选择 / 步骤错误弹窗 / 兜底 */

function walkTree(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.__element) visit(node);
  const nested = node.props && node.props.children;
  if (nested) (Array.isArray(nested) ? nested : [nested]).forEach((child) => walkTree(child, visit));
  if (Array.isArray(node.children)) node.children.forEach((child) => walkTree(child, visit));
}

function collectByClass(node, needle) {
  const found = [];
  walkTree(node, (element) => {
    const className = element.props && element.props.className;
    if (!className) return;
    const tokens = (Array.isArray(className) ? className.join(' ') : String(className))
      .split(/\s+/).filter(Boolean);
    if (tokens.indexOf(needle) >= 0) found.push(element);
  });
  return found;
}

function collectText(node) {
  const parts = [];
  walkTree(node, (element) => {
    const collected = [];
    if (Array.isArray(element.children)) collected.push.apply(collected, element.children);
    const children = element.props && element.props.children;
    if (children !== undefined && children !== null) {
      (Array.isArray(children) ? children : [children]).forEach((child) => collected.push(child));
    }
    collected.forEach((child) => {
      if (typeof child === 'string' || typeof child === 'number') parts.push(String(child));
    });
  });
  return parts.join(' ');
}

function collectByType(node, type) {
  const found = [];
  walkTree(node, (element) => {
    if (element.type === type) found.push(element);
  });
  return found;
}

// ModelPill：关闭态显示当前模型 / 占位名
{
  const sampleModels = {
    current: { provider: 'deepseek', model: 'deepseek-v4' },
    providers: [
      { id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-v4', name: 'V4 Pro' }, { id: 'deepseek-v3', name: 'V3' }] },
      { id: 'moonshot', name: 'Moonshot', models: [{ id: 'kimi-k2', name: 'Kimi K2' }] },
    ],
  };
  let pillError = null;
  let pillTree = null;
  try {
    pillTree = internals.ModelPill({
      t: t,
      current: sampleModels.current,
      models: sampleModels,
      busy: '',
      error: '',
      onLoad: function () {},
      onSelect: function () {},
    });
  } catch (thrown) {
    pillError = thrown;
  }
  check('ModelPill 渲染不抛错', !pillError, pillError && (pillError.stack || pillError.message));
  check('ModelPill 显示当前模型短名', collectText(pillTree).indexOf('deepseek-v4') >= 0, collectText(pillTree));
  check('ModelPill 未展开时不渲染菜单', collectByClass(pillTree, 'ir-modelMenu').length === 0);
  check('ModelPill 有入口按钮', collectByClass(pillTree, 'ir-modelBtn').length === 1);

  let emptyPill = null;
  try {
    emptyPill = internals.ModelPill({ t: t, current: null, models: null, busy: '', error: '', onLoad: function () {}, onSelect: function () {} });
  } catch (thrown) {
    pillError = thrown;
  }
  check('ModelPill 无模型时显示占位名', !pillError && collectText(emptyPill).indexOf('model.unknown') >= 0, collectText(emptyPill));

  // 展开态：把首个 useState 的初值临时改成 true（React mock 是同一个对象引用）
  const originalUseState = React.useState;
  let openTree = null;
  try {
    React.useState = function useState() { return [true, function () {}]; };
    openTree = internals.ModelPill({
      t: t,
      current: sampleModels.current,
      models: sampleModels,
      busy: '',
      error: '',
      onLoad: function () {},
      onSelect: function (picked) { globalThis.__pickedModel = picked; },
    });
  } catch (thrown) {
    pillError = thrown;
  } finally {
    React.useState = originalUseState;
  }
  check('ModelPill 展开态渲染不抛错', !pillError, pillError && (pillError.stack || pillError.message));
  check('ModelPill 展开态渲染下拉菜单', collectByClass(openTree, 'ir-modelMenu').length === 1);
  const menuNodes = collectByClass(openTree, 'ir-modelMenu');
  const menuStyle = menuNodes.length ? (menuNodes[0].props.style || {}) : {};
  check('ModelPill 下拉使用 fixed 定位避免被面板裁切',
    menuStyle.position === 'fixed' && Number(menuStyle.zIndex) >= 30, JSON.stringify(menuStyle));
  const modelItems = collectByClass(openTree, 'ir-modelItem');
  check('ModelPill 展开态按供应商列出模型', modelItems.length === 3, String(modelItems.length));
  check('ModelPill 展开态含供应商名', collectText(openTree).indexOf('DeepSeek') >= 0, collectText(openTree));
  if (modelItems.length) {
    globalThis.__pickedModel = null;
    modelItems[0].props.onClick();
    check('ModelPill 点击模型回调 onSelect',
      !!globalThis.__pickedModel && globalThis.__pickedModel.provider === 'deepseek'
        && globalThis.__pickedModel.model === 'deepseek-v4',
      JSON.stringify(globalThis.__pickedModel));
  }
}

// StepErrorDialog：错误码 + 消息 + 重试按钮
{
  let dialog = null;
  let dialogError = null;
  try {
    dialog = internals.StepErrorDialog({
      t: t,
      error: { code: 'LLM/EMPTY', message: '模型返回为空' },
      busy: false,
      onRetry: function () {},
      onClose: function () {},
    });
  } catch (thrown) {
    dialogError = thrown;
  }
  check('StepErrorDialog 渲染不抛错', !dialogError, dialogError && (dialogError.stack || dialogError.message));
  const dialogText = collectText(dialog);
  check('StepErrorDialog 展示错误码', dialogText.indexOf('LLM/EMPTY') >= 0, dialogText);
  check('StepErrorDialog 展示错误消息', dialogText.indexOf('模型返回为空') >= 0, dialogText);
  check('StepErrorDialog 含重试按钮', dialogText.indexOf('error.retryStep') >= 0, dialogText);
  check('StepErrorDialog 使用弹窗容器', collectByType(dialog, internals.Modal).length === 1);
}

// JobPanel：抓取失败时在面板内弹窗收 JD，而不是顶部横幅
{
  const failedState = Object.assign({}, sampleState, { job: { url: 'https://example.com/job/1', analysis: null } });
  const failedStore = Object.assign({}, emptyStore, {
    state: failedState,
    stepErrors: { job: { code: 'JOB/FETCH_FAILED', message: '抓取失败，请粘贴 JD' } },
  });
  let panelError = null;
  let panelTree = null;
  try {
    panelTree = internals.JobPanel(Object.assign({}, panelProps, { store: failedStore, state: failedState }));
  } catch (thrown) {
    panelError = thrown;
  }
  check('JobPanel 抓取失败时不抛错', !panelError, panelError && (panelError.stack || panelError.message));
  const platformSelect = collectByType(panelTree, 'select').find((node) => node.props.id === 'ir-job-platform');
  check('岗位面板包含登录平台单选下拉', !!platformSelect && platformSelect.props.value === 'none');
  const platformOptions = platformSelect ? collectByType(platformSelect, 'option') : [];
  check('平台下拉含无需登录、BOSS直聘、猎聘三项', platformOptions.length === 3
    && platformOptions.map((option) => option.props.value).join(',') === 'none,boss,liepin');
  const officialLoginLinks = collectByType(panelTree, 'a').filter((node) => String(node.props.href || '').indexOf('zhipin.com') >= 0
    || String(node.props.href || '').indexOf('liepin.com') >= 0);
  check('无需授权时不显示平台登录链接', officialLoginLinks.length === 0);
  const originalUseState = React.useState;
  function renderJobPanelForPlatform(platform) {
    let hookIndex = 0;
    React.useState = function (initial) {
      const initialValue = typeof initial === 'function' ? initial() : initial;
      const value = hookIndex === 0 ? platform : initialValue;
      hookIndex += 1;
      return [value, function () {}];
    };
    try {
      return internals.JobPanel(panelProps);
    } finally {
      React.useState = originalUseState;
    }
  }
  const bossTree = renderJobPanelForPlatform('boss');
  const bossLink = collectByType(bossTree, 'a').find((node) => node.props.href === 'https://www.zhipin.com/web/user/?ka=header-login');
  check('BOSS直聘登录链接使用用户提供的官网地址', !!bossLink
    && bossLink.props.target === '_blank' && bossLink.props.rel === 'noopener noreferrer');
  const liepinTree = renderJobPanelForPlatform('liepin');
  const liepinLink = collectByType(liepinTree, 'a').find((node) => node.props.href === 'https://www.liepin.com/');
  check('猎聘登录链接使用用户提供的官网地址', !!liepinLink
    && liepinLink.props.target === '_blank' && liepinLink.props.rel === 'noopener noreferrer');
  check('登录说明明确扩展仅在用户点击后读取可见 JD，且不读密码或 Cookie', !!bossTree
    && collectText(bossTree).indexOf('job.loginInfo') >= 0
    && collectText(bossTree).indexOf('job.bridgeTitle') >= 0
    && collectText(bossTree).indexOf('job.bridgePair') >= 0);
  const bossSelect = collectByType(bossTree, 'select').find((node) => node.props.id === 'ir-job-platform');
  const loginHelp = collectByType(bossTree, 'p').find((node) => node.props.id === 'ir-job-platform-help');
  check('登录限制说明与平台下拉关联供读屏使用', !!bossSelect && !!loginHelp
    && bossSelect.props['aria-describedby'] === loginHelp.props.id);
  const zhJob = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'zh.json'), 'utf8')).job;
  const enJob = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'en.json'), 'utf8')).job;
  check('中英文说明明确只读可见 JD、不读取密码或 Cookie，并允许手动粘贴兜底',
    zhJob.loginInfo.includes('只读取你点击后页面上可见的职位描述/要求')
      && zhJob.loginInfo.includes('不读取密码或 Cookie')
      && enJob.loginInfo.includes('reads only the visible description/requirements after your click')
      && enJob.loginInfo.includes('not passwords or cookies')
      && zhJob.loginInfo.includes('手动粘贴') && enJob.loginInfo.includes('manual paste remains available'));
  check('配对范围和一次性限制在中英文文案中披露',
    zhJob.bridgeInfo.includes('限一次 JD') && zhJob.bridgeInfo.includes('当前面试会话')
      && enJob.bridgeInfo.includes('allows one JD') && enJob.bridgeInfo.includes('this interview session'));
  check('JobPanel 抓取失败时弹出 JD 粘贴窗', collectByType(panelTree, internals.Modal).length === 1);
  const textareas = collectByClass(panelTree, 'ir-textarea');
  check('JobPanel 弹窗内含 JD 输入框', textareas.length >= 1, String(textareas.length));
  const failedText = collectText(panelTree);
  check('JobPanel 弹窗展示失败原因与错误码',
    failedText.indexOf('抓取失败，请粘贴 JD') >= 0 && failedText.indexOf('JOB/FETCH_FAILED') >= 0, failedText);

  // 成功但缺 analysis：显示轻量提示卡，不弹窗、不出现旧横幅
  const manualState = Object.assign({}, sampleState, { job: { url: 'https://example.com/job/1', analysis: null } });
  const manualStore = Object.assign({}, emptyStore, { state: manualState, stepErrors: {} });
  let manualTree = null;
  try {
    manualTree = internals.JobPanel(Object.assign({}, panelProps, { store: manualStore, state: manualState }));
  } catch (thrown) {
    panelError = thrown;
  }
  const manualText = collectText(manualTree);
  check('JobPanel 缺分析时展示手动粘贴入口', !panelError && manualText.indexOf('job.manualAction') >= 0, manualText);
  check('JobPanel 缺分析时不弹窗', collectByType(manualTree, internals.Modal).length === 0);
  check('JobPanel 不再使用旧顶部横幅', manualText.indexOf('job.missingHint') < 0 && failedText.indexOf('job.missingHint') < 0);

  // 猎聘与 BOSS 共用同一套扩展：两个平台都要出现扩展配对卡，并提示当前平台。
  const liepinText = collectText(liepinTree);
  check('猎聘登录后同样展示浏览器扩展配对卡', !!liepinTree
    && liepinText.indexOf('job.bridgeTitle') >= 0
    && liepinText.indexOf('job.bridgePair') >= 0);
  check('扩展配对卡说明当前绑定的是哪个平台', !!bossTree && !!liepinTree
    && collectText(bossTree).indexOf('job.bridgePlatform') >= 0
    && liepinText.indexOf('job.bridgePlatform') >= 0);
  check('无需登录时不显示扩展配对卡',
    collectText(panelTree).indexOf('job.bridgeTitle') < 0);
}

// 语音文件上传：没有麦克风的机器也能把录音转成答案草稿
if (typeof internals.InterviewPanel === 'function') {
  let voiceTree = null;
  let voiceError = null;
  try {
    voiceTree = internals.InterviewPanel(panelProps);
  } catch (thrown) {
    voiceError = thrown;
  }
  check('InterviewPanel 渲染作答区不抛错', !voiceError, voiceError && (voiceError.stack || voiceError.message));
  const uploadButtons = collectByClass(voiceTree, 'ir-voiceUpload');
  check('作答区提供“上传语音”按钮', uploadButtons.length === 1, String(uploadButtons.length));
  check('上传语音按钮带格式与大小提示', uploadButtons.length === 1
    && uploadButtons[0].props.title === 'interview.voiceUploadHint'
    && uploadButtons[0].props.type === 'button');
  const audioInput = collectByType(voiceTree, 'input').find((node) => node.props.type === 'file');
  check('上传语音背后是一个隐藏的音频文件选择器', !!audioInput
    && audioInput.props.style && audioInput.props.style.display === 'none'
    && String(audioInput.props.accept).indexOf('.mp3') >= 0
    && typeof audioInput.props.onChange === 'function');
  const zhInterview = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'zh.json'), 'utf8')).interview;
  const enInterview = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'en.json'), 'utf8')).interview;
  check('语音上传相关文案中英文齐全',
    !!zhInterview.voiceUpload && !!zhInterview.voiceUploadHint && !!zhInterview.audioTooLarge
      && !!zhInterview.audioTypeError && !!zhInterview.audioUploading
      && !!enInterview.voiceUpload && !!enInterview.voiceUploadHint && !!enInterview.audioTooLarge
      && !!enInterview.audioTypeError && !!enInterview.audioUploading);
}

if (typeof internals.isCompletedBridgeCapture === 'function') {
  check('扩展分析进行中时不把占位捕获状态当成失败', !internals.isCompletedBridgeCapture({ id: 'capture-1', completedAt: null, ok: false }));
  check('扩展分析成功或失败结束后都识别为可同步状态',
    internals.isCompletedBridgeCapture({ id: 'capture-1', completedAt: Date.now(), ok: true })
      && internals.isCompletedBridgeCapture({ id: 'capture-2', completedAt: Date.now(), ok: false }));
}

// ArchiveDrawer：列表、创建入口、空态
if (typeof internals.ArchiveDrawer === 'function') {
  const archivesStore = Object.assign({}, emptyStore, {
    archives: [
      { id: 'a2', name: '张三 · 前端工程师 · 12-01 18:20', createdAt: Date.now(), jobTitle: '前端工程师', resumeName: 'resume.pdf', overallScore: 86, matchScore: 80, questions: 6, answered: 6 },
      { id: 'a1', name: '张三 · 前端工程师 · 12-01 14:05', createdAt: Date.now() - 3600_000, jobTitle: '前端工程师', resumeName: 'resume.pdf', overallScore: 79, matchScore: 75, questions: 6, answered: 6 },
    ],
    busy: '',
    archivesError: '',
  });
  const archiveActions = {
    loadArchives() {},
    createArchive() { return Promise.resolve(null); },
    fetchArchive() { return Promise.resolve(null); },
    openArtifact() {},
  };
  let drawer = null;
  let drawerError = null;
  try {
    drawer = internals.ArchiveDrawer({ t, store: archivesStore, actions: archiveActions, onClose() {} });
  } catch (thrown) {
    drawerError = thrown;
  }
  const drawerText = collectText(drawer);
  check('ArchiveDrawer 渲染不抛错', !drawerError, drawerError && (drawerError.stack || drawerError.message));
  check('ArchiveDrawer 是一个 modal 抽屉', collectByType(drawer, internals.Modal).length === 1);
  check('ArchiveDrawer 列出全部归档', collectByClass(drawer, 'ir-archiveItem').length === 2,
    String(collectByClass(drawer, 'ir-archiveItem').length));
  check('ArchiveDrawer 展示归档名称与岗位', drawerText.indexOf('前端工程师') >= 0 && drawerText.indexOf('86') >= 0, drawerText);
  check('ArchiveDrawer 提供保存入口', drawerText.indexOf('archive.create') >= 0, drawerText);

  const emptyDrawer = internals.ArchiveDrawer({
    t,
    store: Object.assign({}, emptyStore, { archives: [], busy: '', archivesError: '' }),
    actions: archiveActions,
    onClose() {},
  });
  let emptyTitleFound = false;
  walkTree(emptyDrawer, (element) => {
    if (element.props && String(element.props.title || '').indexOf('archive.empty') >= 0) emptyTitleFound = true;
  });
  check('ArchiveDrawer 空态显示空提示', emptyTitleFound, collectText(emptyDrawer));
}

// reducer：步骤错误记录 / 清除、模型列表合并
{
  const reducer = internals.interviewRoomReducer;
  const base = internals.INITIAL_ROOM_STATE;
  const withError = reducer(base, {
    type: 'step:error',
    key: 'job',
    error: { code: 'JOB/FETCH_FAILED', message: '抓取失败' },
  });
  check('reducer 记录步骤错误', !!(withError.stepErrors && withError.stepErrors.job
    && withError.stepErrors.job.code === 'JOB/FETCH_FAILED'), JSON.stringify(withError.stepErrors));
  const cleared = reducer(withError, { type: 'step:clear', key: 'job' });
  check('reducer 清除步骤错误', !cleared.stepErrors.job, JSON.stringify(cleared.stepErrors));
  const withModels = reducer(base, {
    type: 'models:ok',
    current: { provider: 'p', model: 'a' },
    models: { providers: [{ id: 'p', name: 'P', models: [{ id: 'a', name: 'A' }] }] },
  });
  check('reducer 写入模型列表', !!(withModels.models && withModels.models.providers.length === 1), JSON.stringify(withModels.models));
  const nextCurrent = reducer(withModels, { type: 'models:ok', current: { provider: 'p', model: 'b' } });
  check('reducer 切换模型时保留供应商列表',
    !!(nextCurrent.models && nextCurrent.models.providers.length === 1
      && nextCurrent.modelCurrent.model === 'b'), JSON.stringify(nextCurrent.modelCurrent));

  // 归档：列表 / 错误 / 局部状态补丁（优化结果兜底）
  const withArchives = reducer(base, { type: 'archives:ok', archives: [{ id: 'a1', name: '归档一' }] });
  check('reducer 写入归档列表', !!(withArchives.archives && withArchives.archives.length === 1), JSON.stringify(withArchives.archives));
  const archivesErr = reducer(withArchives, { type: 'archives:err', message: '读取失败' });
  check('reducer 归档错误保留列表', !!(archivesErr.archivesError && archivesErr.archives.length === 1),
    JSON.stringify(archivesErr.archivesError));
  const withOptimized = reducer(base, {
    type: 'patch:state',
    patch: { optimized: { file: 'optimized.md' }, stage: 'optimized' },
  });
  check('reducer patch:state 合并优化结果',
    !!(withOptimized.state && withOptimized.state.optimized && withOptimized.state.optimized.file === 'optimized.md'
      && withOptimized.state.stage === 'optimized'), JSON.stringify(withOptimized.state));
  const mergedAgain = reducer(withOptimized, { type: 'patch:state', patch: { report: { overallScore: 80 } } });
  check('reducer patch:state 不丢失已有字段',
    !!(mergedAgain.state.optimized && mergedAgain.state.report && mergedAgain.state.report.overallScore === 80),
    JSON.stringify(mergedAgain.state));
}

// API：/models 与 /model 的请求形状
if (typeof internals.createInterviewApi === 'function') {
  const api = internals.createInterviewApi();
  // 上传会话的两种信封都要认得出（宿主直接回顶层字段时，曾经读不到 uploadId）
  const flat = api.readUploadSession({ ok: true, uploadId: 'u-flat', chunkSize: 4096 });
  check('readUploadSession 认顶层 uploadId', flat.uploadId === 'u-flat' && flat.chunkSize === 4096, JSON.stringify(flat));
  const nested = api.readUploadSession({ ok: true, data: { uploadId: 'u-nested', chunkSize: 8192 } });
  check('readUploadSession 认 data 包裹', nested.uploadId === 'u-nested' && nested.chunkSize === 8192, JSON.stringify(nested));
  const missing = api.readUploadSession({ ok: true });
  check('readUploadSession 缺 id 时返回空串', missing.uploadId === '', JSON.stringify(missing));
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function recordedFetch(url, init) {
    calls.push({ url: String(url), init: init || {} });
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get() { return 'application/json'; } },
      async text() {
        return JSON.stringify({ ok: true, current: { provider: 'p', model: 'm' }, providers: [{ id: 'p', name: 'P', models: [] }] });
      },
    });
  };
  try {
    const envelope = await api.models('s1', 'C:/proj');
    check('api.models 返回信封', !!(envelope && envelope.ok === true), JSON.stringify(envelope));
    const first = calls[0] || { url: '', init: {} };
    check('api.models 命中 /models', first.url.indexOf('/api/interview-room/models') >= 0, first.url);
    const firstBody = first.init.body ? JSON.parse(first.init.body) : {};
    check('api.models 发送 sessionId/cwd', firstBody.sessionId === 's1' && firstBody.cwd === 'C:/proj', JSON.stringify(firstBody));
    await api.setModel('s1', 'C:/proj', { provider: 'deepseek', model: 'deepseek-v4' });
    const second = calls[1] || { url: '', init: {} };
    check('api.setModel 命中 /model', second.url.indexOf('/api/interview-room/model') >= 0, second.url);
    const secondBody = second.init.body ? JSON.parse(second.init.body) : {};
    check('api.setModel 发送 provider/model',
      secondBody.provider === 'deepseek' && secondBody.model === 'deepseek-v4', JSON.stringify(secondBody));
  } catch (thrown) {
    check('模型接口请求不抛错', false, thrown && (thrown.stack || thrown.message));
  } finally {
    globalThis.fetch = originalFetch;
  }
} else {
  check('__internals 暴露 createInterviewApi', false);
}

// API：浏览器扩展配对状态只走 DSH 同源、session-scoped 控制端点
if (typeof internals.createInterviewApi === 'function') {
  const api = internals.createInterviewApi();
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function bridgeFetch(url, init) {
    calls.push({ url: String(url), init: init || {} });
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get() { return 'application/json'; } },
      async text() { return JSON.stringify({ ok: true, pending: true }); },
    });
  };
  try {
    await api.browserBridgePairing('s1', 'C:/proj');
    await api.browserBridgeStatus('s1', 'C:/proj');
    await api.browserBridgeRevoke('s1', 'C:/proj');
    check('配对控制接口只命中三个内部路由', calls.map((item) => new URL(item.url, 'http://dsh.local').pathname).join(',')
      === '/api/interview-room/extension/pairing,/api/interview-room/extension/status,/api/interview-room/extension/revoke');
    const requestsAreScoped = calls.every((item) => {
      const body = item.init.body ? JSON.parse(item.init.body) : {};
      return item.init.method === 'POST' && item.init.credentials === 'same-origin'
        && body.sessionId === 's1' && body.cwd === 'C:/proj';
    });
    check('配对控制请求均为同源 POST 且绑定 sessionId/cwd', requestsAreScoped);
  } catch (error) {
    check('浏览器扩展配对控制请求不抛错', false, error && (error.stack || error.message));
  } finally {
    globalThis.fetch = originalFetch;
  }
} else {
  check('配对控制 API 暴露给客户端', false);
}

// API：/archive、/archives、/archive/get 的请求形状
if (typeof internals.createInterviewApi === 'function') {
  const api = internals.createInterviewApi();
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function archiveFetch(url, init) {
    calls.push({ url: String(url), init: init || {} });
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get() { return 'application/json'; } },
      async text() {
        return JSON.stringify({ ok: true, archive: { id: 'a1' }, archives: [] });
      },
    });
  };
  try {
    await api.archive('s1', 'C:/proj');
    await api.archives('s1', 'C:/proj');
    await api.archiveGet('s1', 'C:/proj', 'a1');
    const urls = calls.map((call) => call.url);
    check('api.archive 命中 /archive', urls[0].indexOf('/api/interview-room/archive') >= 0
      && urls[0].indexOf('/archives') < 0, urls[0]);
    check('api.archives 命中 /archives', urls[1].indexOf('/api/interview-room/archives') >= 0, urls[1]);
    check('api.archiveGet 命中 /archive/get', urls[2].indexOf('/api/interview-room/archive/get') >= 0, urls[2]);
    const bodies = calls.map((call) => (call.init.body ? JSON.parse(call.init.body) : {}));
    check('归档接口均携带 sessionId/cwd',
      bodies.every((body) => body.sessionId === 's1' && body.cwd === 'C:/proj'), JSON.stringify(bodies));
    check('api.archiveGet 携带归档 id', bodies[2].id === 'a1', JSON.stringify(bodies[2]));
  } catch (thrown) {
    check('归档接口请求不抛错', false, thrown && (thrown.stack || thrown.message));
  } finally {
    globalThis.fetch = originalFetch;
  }
}

/* ------------------------------------------------------------- 词典完整性检查 */

const zh = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'zh.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'en.json'), 'utf8'));

function flattenKeys(node, prefix, out) {
  if (typeof node === 'string') {
    out.push(prefix);
    return out;
  }
  if (Array.isArray(node)) {
    out.push(prefix);
    return out;
  }
  if (node && typeof node === 'object') {
    Object.keys(node).forEach((key) => flattenKeys(node[key], prefix ? prefix + '.' + key : key, out));
    return out;
  }
  out.push(prefix);
  return out;
}

const zhKeys = new Set(flattenKeys(zh, '', []));
const enKeys = new Set(flattenKeys(en, '', []));

check('zh meta.title 存在', zhKeys.has('meta.title'));
check('zh meta.description 存在', zhKeys.has('meta.description'));
check('en meta.title 存在', enKeys.has('meta.title'));
check('en meta.description 存在', enKeys.has('meta.description'));

const zhOnly = [...zhKeys].filter((key) => !enKeys.has(key));
const enOnly = [...enKeys].filter((key) => !zhKeys.has(key));
check('zh/en 键集合一致', zhOnly.length === 0 && enOnly.length === 0,
  'zhOnly=' + JSON.stringify(zhOnly.slice(0, 8)) + ' enOnly=' + JSON.stringify(enOnly.slice(0, 8)));
check('zh 键数量 > 120', zhKeys.size > 120, String(zhKeys.size));

// 抽取 client.js 中的字面量词典键
const usedKeys = new Set();
const keyPattern = /\b(?:fallbackT|moduleT|pickT|t)\(\s*'([A-Za-z0-9_.]+)'\s*[,)]/g;
let match = keyPattern.exec(source);
while (match) {
  usedKeys.add(match[1]);
  match = keyPattern.exec(source);
}
const missingKeys = [...usedKeys].filter((key) => !zhKeys.has(key));
check('client.js 用到的 t() 字面量键全部存在于 zh 词典', missingKeys.length === 0,
  JSON.stringify(missingKeys));
check('抽取到的词典键数量合理', usedKeys.size > 60, String(usedKeys.size));

// 动态拼接的键族做显式存在性检查
['resume', 'job', 'rounds', 'interview', 'report', 'optimize'].forEach((key) => {
  check('stage.' + key + ' 存在', zhKeys.has('stage.' + key));
});
['statusDone', 'statusActive', 'statusTodo'].forEach((key) => {
  check('rail.' + key + ' 存在', zhKeys.has('rail.' + key));
});
['1', '2', '3'].forEach((n) => {
  check('rounds.r' + n + 'Name 存在', zhKeys.has('rounds.r' + n + 'Name'));
});
['profileTitle', 'profileHint', 'profileFallback'].forEach((key) => {
  check('rounds.' + key + ' 存在', zhKeys.has('rounds.' + key));
});
['settingsTitle', 'settingsShow', 'settingsHide', 'settingsReference', 'settingsProfile', 'settingsSave', 'settingsSaved', 'settingsReadonly'].forEach((key) => {
  check('rounds.' + key + ' 存在', zhKeys.has('rounds.' + key));
});

/* --------------------------------------------------------------------- 汇总 */

// API：「全部提交」打到 /answer/all，并把答案表原样带过去
if (typeof internals.createInterviewApi === 'function') {
  const api = internals.createInterviewApi();
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function answerAllFetch(url, init) {
    calls.push({ url: String(url), init: init || {} });
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get() { return 'application/json'; } },
      async text() { return JSON.stringify({ ok: true, scored: ['q1'], failed: [], skipped: [], progress: { total: 1, answered: 1, remaining: 0, percent: 100 } }); },
    });
  };
  try {
    const envelope = await api.answerAll('s1', 'C:/proj', { q1: '我的回答' });
    check('api.answerAll 返回信封', !!(envelope && envelope.ok === true), JSON.stringify(envelope));
    const first = calls[0] || { url: '', init: {} };
    check('api.answerAll 命中 /answer/all', first.url.indexOf('/api/interview-room/answer/all') >= 0, first.url);
    const body = first.init.body ? JSON.parse(first.init.body) : {};
    check('api.answerAll 发送 sessionId/cwd/answers',
      body.sessionId === 's1' && body.cwd === 'C:/proj' && body.answers && body.answers.q1 === '我的回答', JSON.stringify(body));
  } catch (thrown) {
    check('全部提交接口不抛错', false, thrown && (thrown.stack || thrown.message));
  } finally {
    globalThis.fetch = originalFetch;
  }
} else {
  check('__internals 暴露 createInterviewApi（全部提交）', false);
}

// 归档删除接口：POST /archive/delete，payload 带 sessionId/cwd/id
if (typeof internals.createInterviewApi === 'function') {
  const api = internals.createInterviewApi();
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function archiveDeleteFetch(url, init) {
    calls.push({ url: String(url), init: init || {} });
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get() { return 'application/json'; } },
      async text() { return JSON.stringify({ ok: true, removed: 'a-1' }); },
    });
  };
  try {
    await api.archiveDelete('s1', 'C:/proj', 'a-1');
    const first = calls[0] || { url: '', init: {} };
    check('api.archiveDelete 命中 /archive/delete', first.url.indexOf('/api/interview-room/archive/delete') >= 0, first.url);
    const body = first.init.body ? JSON.parse(first.init.body) : {};
    check('api.archiveDelete 发送 sessionId/cwd/id',
      body.sessionId === 's1' && body.cwd === 'C:/proj' && body.id === 'a-1', JSON.stringify(body));
  } catch (thrown) {
    check('归档删除接口不抛错', false, thrown && (thrown.stack || thrown.message));
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// 进度条：报告与岗位画像的忙碌态都改走 TaskProgress（绑定各自的 task.kind）
check('报告忙碌态使用任务进度', source.indexOf("state.task.kind === 'report'") >= 0);
check('岗位忙碌态使用任务进度', source.indexOf("state.task.kind === 'job'") >= 0);
check('归档删除按钮样式已打包', source.indexOf('.ir-archiveDel{') >= 0);

// 出题控制：题量 Top、随时停止、图标
check('出题页可设题量 Top', source.indexOf('rounds.planCountLabel') >= 0);
check('题量过小的提示存在', source.indexOf('rounds.planCountTooSmall') >= 0);
check('生成中可停止并进入面试', source.indexOf('stopAndStart') >= 0 && source.indexOf('actions.stopPlan') >= 0);
check('stop 图标已打包', source.indexOf("stop: ['M7 7h10v10H7z']") >= 0);

// 插件配置：界面里改参考答案上限 / 画像字数
check('保存配置接口已接入', source.indexOf("'/settings'") >= 0 && source.indexOf('api.settingsSave') >= 0);
check('配置卡片可展开', source.indexOf('rounds.settingsTitle') >= 0 && source.indexOf('settingsShow') >= 0);
check('配置项含参考答案上限与画像字数', source.indexOf('rounds.settingsReference') >= 0 && source.indexOf('rounds.settingsProfile') >= 0);
check('配置只读时给出提示', source.indexOf('rounds.settingsReadonly') >= 0);
check('planStop 接口已接入', source.indexOf("api.planStop") >= 0 && source.indexOf("'/plan/stop'") >= 0);

// 浏览器扩展导出：npm 安装后扩展目录藏在依赖里，界面要能一键拿走
check('扩展导出接口已接入', source.indexOf("'/extension/export'") >= 0 && source.indexOf('api.exportExtension') >= 0);
check('扩展卡片存在', source.indexOf('extension.title') >= 0 && source.indexOf('extension.download') >= 0);
check('扩展 zip 可直接下载', source.indexOf('base64ToBytes') >= 0 && source.indexOf("anchor.download") >= 0);

const total = passed + failures.length;
console.log('\n' + '='.repeat(64));
console.log('结果：' + passed + ' / ' + total + ' 通过');
if (failures.length) {
  console.log('\n失败明细：');
  failures.forEach((item) => console.log('  - ' + item));
  console.log('='.repeat(64));
  process.exit(1);
}
console.log('全部通过 ✔');
console.log('='.repeat(64));
