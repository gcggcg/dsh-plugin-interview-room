# 面试直通室 — 内部契约（所有模块必须遵守）

插件包名：`dsh-plugin-interview-room`，位于 `E:\project\deepseek-tool\dsh-plugin-interview-room`。
运行时：Node 24 ESM，无构建步骤，浏览器端为 `window.__ModuleLoader__` 惰性工厂。

## 目录职责（写入范围，禁止越界）

| 路径 | 负责人 | 说明 |
| --- | --- | --- |
| `index.js`, `cordis.patch.yml`, `package.json`, `locale/`, `icon.svg`, `README.md` | lead | 宿主插件入口、bundle 补丁、预设声明 |
| `src/host/plugin.js`, `src/host/http.js`, `src/host/state.js`, `src/host/llm.js`, `src/host/speech.js`, `src/host/service.js`, `src/host/paths.js`, `src/agent/plugin.js` | lead | 宿主核心 |
| `src/host/engine/*.js` | ai-engine | 纯 AI 提示词/编排 |
| `src/host/documents/*.js` | docs-engine | 简历解析、DOCX/PDF 生成、对比报告 |
| `client.js`, `src/client/*.js`, `locale/zh.json`, `locale/en.json`, `icon.svg` | client-ui | 浏览器 UI |
| `test/*.mjs` | 各自 | 单测 |

## 会话态落盘布局

```
<cwd>/.interview-room/
  sessions/<sessionId>/state.json
  sessions/<sessionId>/files/resume/<原名>
  sessions/<sessionId>/files/resume/optimized/<原名>
  sessions/<sessionId>/files/reports/<report.md|report.html|report.pdf>
  sessions/<sessionId>/files/compare/<对比报告.md|.html|.pdf>
```

`state.json` 结构（版本化，任何模块只读自己关心的字段）：

```json
{
  "version": 1,
  "sessionId": "…",
  "cwd": "E:\\…",
  "stage": "idle|resume|job|rounds|planned|interviewing|scored|optimized",
  "createdAt": 0, "updatedAt": 0,
  "resume": { "name": "张三.pdf", "ext": "pdf", "path": "…", "text": "…", "chars": 1234 },
  "job": { "url": "…", "title": "", "company": "", "jdText": "…",
           "analysis": { "company": "", "role": "", "seniority": "", "mustHave": [], "niceToHave": [],
                         "keywords": [], "domain": "",
                         "roundFocus": { "1": [], "2": [], "3": [] } } },
  "rounds": [1,2,3],
  "plan": { "createdAt": 0, "total": 12, "maxSelectable": 12,
            "questions": [{ "id": "q1", "round": 1, "category": "技术深度", "question": "…",
                            "relevance": 92, "points": ["…"], "reference": "…" }] },
  "active": { "startedAt": 0, "mode": "all|top", "questionIds": ["q1"] },
  "answers": { "q1": { "text": "…", "at": 0, "input": "voice|text", "score": {
      "total": 78, "dimensions": { "专业能力": 80, "逻辑表达": 75, "岗位匹配": 82, "表达深度": 74 },
      "hit": ["…"], "miss": ["…"], "strengths": ["…"], "gaps": ["…"], "betterAnswer": "…", "advice": "…" } } },
  "report": { "createdAt": 0, "matchScore": 78, "overallScore": 81,
              "roundScores": { "1": 80, "2": 82 }, "summary": "…", "strengths": [], "risks": [],
              "suggestions": [{ "title": "", "detail": "", "priority": "high|medium|low" }],
              "learningPlan": [{ "topic": "", "why": "", "how": "" }],
              "files": { "md": "…", "html": "…", "pdf": "…" } },
  "optimized": { "createdAt": 0, "format": "pdf|docx|md|txt",
                 "file": "…", "compare": { "md": "…", "html": "…", "pdf": "…" },
                 "changes": [{ "section": "", "before": "", "after": "", "reason": "" }] }
}
```

## 模块接口（其他模块按此调用，不得改动签名）

### `src/host/documents/index.js`

```js
export async function extractText({ name, ext, bytes }) // -> { text, meta }
export async function writeResume({ format, dir, baseName, doc }) // -> { path, format }
export async function renderHtmlToPdf({ html, outPath }) // -> { path }
export function buildResumeHtml(doc)
export function buildResumeMarkdown(doc)
export async function writeDocx({ doc, outPath }) // -> { path }
export function buildCompareHtml({ title, changes, summary })
export function buildCompareMarkdown({ title, changes, summary })
```

- `doc` = `{ name, title, contact: string[], sections: [{ heading, lines: string[] }] }`
- `format` ∈ `pdf | docx | md | txt`，必须与原简历上传格式一致（`.doc` 视为 `docx` 输出，并在 change 说明中注明）。
- `renderHtmlToPdf` 用本机 Edge headless（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`），失败时抛错并带明文原因。
- 解析必须支持：`.pdf`（含 FlateDecode 与 ToUnicode 中文）、`.docx`（zlib inflate + word/document.xml）、`.doc`（回退：提示用户另存为 docx）、`.txt/.md`。
- 全部为纯 Node（node:zlib、node:fs/promises），禁止 npm 依赖。

### `src/host/engine/index.js`

```js
export async function analyzeJob({ callJson, resumeText, jdText, url })
export async function planQuestions({ callJson, resumeText, job, rounds })
export async function scoreAnswer({ callJson, resumeText, job, question, answer, round })
export async function buildReport({ callJson, state })
export async function optimizeResume({ callJson, resumeText, job, report })
```

- `callJson(system, user, { maxTokens })` 由宿主注入，返回**已解析的 JSON 对象**（宿主负责重试/纠错/超时），engine 不直接调用模型。
- 所有提示词用中文；返回结构必须与 `state.json` 里的对应字段完全一致；任何缺字段由宿主兜底，但 engine 不得返回未定义字段名。
- `planQuestions` 必须返回 `{ total, questions: [...] }`，每题 `relevance` 为 0-100 整数，且 `questions` 已按 relevance 降序排列；题目总数量根据岗位职级/轮次动态决定（轮次 1 基础 8 题、轮次 2 深挖 6 题、轮次 3 综合/HR 5 题，可按 JD 与简历调整 ±40%，3 轮合计不超过 20）。
- `scoreAnswer` 必须返回 `{ total, dimensions, hit, miss, strengths, gaps, betterAnswer, advice }`。
- `buildReport` 必须返回 `{ matchScore, overallScore, roundScores, summary, strengths, risks, suggestions, learningPlan }`。
- `optimizeResume` 必须返回 `{ doc: { name, title, contact, sections }, changes: [{ section, before, after, reason }], summary }`。

### 宿主 `llm.js`

```js
export function createLlm(ctx, { logger }) // -> { callJson(system, user, opts), available() }
```

`callJson` 使用 `ctx.agentDefaultModel.currentSelection()` 的 provider/model，通过 `ctx.llm.stream({...})` 聚合文本，剥离 ```json 围栏后 `JSON.parse`，失败重试一次并做括号修复。

### HTTP 契约（客户端只允许调用这些）

前缀 `/api/interview-room`，全部 `POST` + `application/json`，`credentials: same-origin`；
上传类 `dataBase64`，上限 25MB；错误响应统一 `{ "error": { "code": "…", "message": "…" } }`。

| 路径 | 请求 | 响应 |
| --- | --- | --- |
| `/presence` | `{ sessionId }` | `{ enabled, presetId, pluginVersion }` |
| `/state` | `{ sessionId, cwd? }` | `{ state, files }` |
| `/resume` | `{ sessionId, cwd?, name, mime, dataBase64 }` | `{ resume }` |
| `/job` | `{ sessionId, cwd?, url?, text? }` | `{ job }` |
| `/rounds` | `{ sessionId, cwd?, rounds: number[] }` | `{ rounds }` |
| `/plan` | `{ sessionId, cwd?, top? }` | `{ plan: { total, questions } }` |
| `/plan/stop` | `{ sessionId, cwd? }` | `{ state, stopped, generated }` |
| `/settings` | `{ sessionId, cwd?, settings: { referenceMaxChars?, profileChars? } }` | `{ settings: { referenceMaxChars, profileChars, configurable }, restarting }` |
| `/start` | `{ sessionId, cwd?, mode: "all"\|"top", n? }` | `{ active }` |
| `/answer` | `{ sessionId, cwd?, questionId, text, input }` | `{ answer, progress }` |
| `/transcribe` | `{ sessionId, cwd?, audioBase64, mime, language? }` | `{ text, seconds }` |
| `/speech` | `{ sessionId }` | `{ available, providers, hint }` |
| `/report` | `{ sessionId, cwd? }` | `{ report }` |
| `/optimize` | `{ sessionId, cwd? }` | `{ optimized }` |
| `/artifact` | `{ sessionId, cwd?, path }` | `{ url }`（GET 下载：`/api/interview-room/artifact?sessionId=&cwd=&path=`） |
| `/reset` | `{ sessionId, cwd? }` | `{ state }` |

`cwd` 可选：客户端不知道时可省略，宿主自行解析（`ctx.agents.get(sessionId)` → `workingDirectory.get(session)`，失败则用 `workingDirectory.defaultDirectory`）。若提供，必须是绝对路径且存在。

### 客户端 UI 契约

- 入口一：`conversation.session.header.utilities` 注册 `id: 'interview-room'` 的胶囊按钮（props 含 `sessionId`）→ 打开全屏房间。
- 入口二：`conversation.composer.dock` 注册工具条（若 props 能拿到 `sessionId` 才渲染，否则返回 `null`）。
- 全屏房间：`shell.overlay` 注册，`position: fixed` 全屏，`z-index` 高于普通内容；只在打开时渲染。
- 全屏房间 5 个功能页：简历导入 / 岗位链接 / 面试轮次 / 评分报告 / 简历优化；底部固定「开始面试」流程条。
- 语音：先 `/speech` 探测；`available` 时显示麦克风（MediaRecorder → base64 → `/transcribe`），否则明确提示「当前未检测到可用的语音模型，请手写输入答案」，并且绝不隐藏文本输入框。
- 文案全部走 `ctx.locale.register(NS, { zh, en })` + `ctx.locale.bind(NS)`，NS = `interview-room`。
- 样式只用 CSS 变量 `--dsw-alias-*` 提供的主题色做底色/边框，允许自有强调色；不使用 iframe、不改 `document.body`、不读取其他插件 DOM。
