/* ============================================================================
 * 面试直通室 · 构建脚本
 * ----------------------------------------------------------------------------
 * 把 src/client/parts/*.js 按顺序拼成单文件 client.js，并把 locale/zh.json、
 * locale/en.json 原样注入 10-i18n.js 的两个占位符。产物是普通脚本，由宿主
 * 的 __ModuleLoader__ 执行。
 *
 * 用法：node test/client/build-client.mjs
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const partsDir = path.join(root, 'src', 'client', 'parts');

const ORDER = [
  '00-head.js',
  '10-i18n.js',
  '20-css.js',
  '30-api.js',
  '40-store.js',
  '50-primitives.js',
  '60-entries.js',
  '70-panels.js',
  '72-panels-report.js',
  '78-interview.js',
  '80-room.js',
  '90-apply.js',
];

const readJson = (file) => {
  const text = fs.readFileSync(path.join(root, 'locale', file), 'utf8');
  return JSON.parse(text);
};

const zh = readJson('zh.json');
const en = readJson('en.json');

const missingParts = ORDER.filter((file) => !fs.existsSync(path.join(partsDir, file)));
if (missingParts.length) {
  console.error('[build] 缺少片段：' + missingParts.join(', '));
  process.exit(1);
}

const injectLocale = (source, placeholder, value) => {
  const marker = '/*' + placeholder + '*/null';
  if (source.indexOf(marker) < 0) {
    console.error('[build] 未找到占位符 ' + placeholder);
    process.exit(1);
  }
  const json = JSON.stringify(value, null, 2);
  return source.split(marker).join(json);
};

const chunks = ORDER.map((file) => {
  const filePath = path.join(partsDir, file);
  let source = fs.readFileSync(filePath, 'utf8');
  if (file === '10-i18n.js') {
    source = injectLocale(source, '__I18N_ZH__', zh);
    source = injectLocale(source, '__I18N_EN__', en);
  }
  return '/* ---- ' + file + ' ---- */\n' + source.replace(/\s+$/, '') + '\n';
});

const header = [
  '/* ============================================================================',
  ' * 面试直通室 · client.js（自动生成，请勿直接修改）',
  ' * 源文件：src/client/parts/*.js；构建：node test/client/build-client.mjs',
  ' * 生成时间：' + new Date().toISOString(),
  ' * ========================================================================== */',
  '',
].join('\n');

const tail = [
  '    return {',
  "      inject: ['slots', 'locale'],",
  '      apply: apply,',
  '      __internals: {',
  '        HeaderPill: HeaderPill,',
  '        ComposerBar: ComposerBar,',
  '        InterviewRoom: InterviewRoom,',
  '        ResumePanel: ResumePanel,',
  '        JobPanel: JobPanel,',
  '        isCompletedBridgeCapture: isCompletedBridgeCapture,',
  '        RoundsPanel: RoundsPanel,',
  '        RoomSettingsCard: RoomSettingsCard,',
  '        InterviewPanel: InterviewPanel,',
  '        ReportPanel: ReportPanel,',
  '        OptimizePanel: OptimizePanel,',
  '        IrErrorBoundary: IrErrorBoundary,',
  '        roomBus: roomBus,',
  '        useInterviewRoom: useInterviewRoom,',
  '        createInterviewApi: createInterviewApi,',
  '        interviewRoomReducer: interviewRoomReducer,',
  '        makeNotice: makeNotice,',
  '        dispatchForSession: dispatchForSession,',
  '        sessionScopedStore: sessionScopedStore,',
  '        INITIAL_ROOM_STATE: INITIAL_ROOM_STATE,',
  '        ModelPill: ModelPill,',
  '        StepErrorDialog: StepErrorDialog,',
  '        Modal: Modal,',
  '        NoticeStack: NoticeStack,',
  '        InlineBanner: InlineBanner,',
  '        ArchiveDrawer: ArchiveDrawer,',
  '        VoiceSettingsDialog: VoiceSettingsDialog,',
  '      },',
  '    };',
  '  },',
  '});',
  '',
].join('\n');

const output = header + chunks.join('') + tail;
const target = path.join(root, 'client.js');
fs.writeFileSync(target, output, 'utf8');

const bytes = Buffer.byteLength(output, 'utf8');
const lines = output.split('\n').length;
console.log('[build] client.js 已生成：' + target);
console.log('[build] ' + lines + ' 行 / ' + (bytes / 1024).toFixed(1) + ' KB / ' + ORDER.length + ' 个片段');
