/**
 * 面试直通室 — 评分报告排版（Markdown + 打印级 HTML）。
 *
 * 报告是「可交付物」：既能导出 PDF/HTML 给用户存档，也会原样嵌进 UI 预览，
 * 所以这里只做纯字符串拼接（无副作用），由调用方决定落盘格式。
 *
 * @module dsh-plugin-interview-room/host/report
 */

/** HTML 转义。 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 数字兜底。 */
function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
}

/** 数组兜底。 */
function list(value) {
  return Array.isArray(value) ? value.filter((item) => item !== null && item !== undefined && String(item).trim() !== '') : [];
}

/** 时间戳格式化（本地时区）。 */
export function formatTime(timestamp) {
  const date = new Date(typeof timestamp === 'number' ? timestamp : Date.now());
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 分数对应的语气词。 */
function gradeOf(score) {
  if (score >= 90) return '表现优异';
  if (score >= 80) return '达到预期';
  if (score >= 70) return '基本合格';
  if (score >= 60) return '需要加强';
  return '存在明显差距';
}

/**
 * 收集报告中需要的题目明细（只保留本次实际作答的题）。
 * @param {object} state - 会话状态。
 * @returns {Array<object>} 题目明细。
 */
export function collectAnsweredQuestions(state) {
  const questions = Array.isArray(state?.plan?.questions) ? state.plan.questions : [];
  const activeIds = Array.isArray(state?.active?.questionIds) ? state.active.questionIds : questions.map((q) => q.id);
  const byId = new Map(questions.map((question) => [question.id, question]));
  return activeIds
    .map((id) => byId.get(id))
    .filter((question) => question !== undefined)
    .map((question) => ({
      question,
      answer: state?.answers?.[question.id]?.text ?? '',
      input: state?.answers?.[question.id]?.input ?? 'text',
      score: state?.answers?.[question.id]?.score ?? null,
    }));
}

/**
 * 生成 Markdown 报告。
 * @param {object} state - 会话状态（含 plan/answers/report/job/resume）。
 * @returns {string} Markdown 文本。
 */
export function buildReportMarkdown(state) {
  const report = state?.report ?? {};
  const job = state?.job ?? {};
  const analysis = job.analysis ?? {};
  const rows = collectAnsweredQuestions(state);
  const lines = [];

  lines.push('# 面试评分报告');
  lines.push('');
  lines.push(`- 岗位：${analysis.role || job.title || '未填写'}${analysis.company ? ` · ${analysis.company}` : ''}`);
  lines.push(`- 候选人：${state?.resume?.name || '（未导入简历）'}`);
  lines.push(`- 面试轮次：${Array.isArray(state?.rounds) && state.rounds.length > 0 ? state.rounds.map((r) => `第 ${r} 轮`).join('、') : '未选择'}`);
  lines.push(`- 生成时间：${formatTime(report.createdAt)}`);
  lines.push(`- 岗位匹配度：**${num(report.matchScore)} / 100**`);
  lines.push(`- 面试总分：**${num(report.overallScore)} / 100**（${gradeOf(num(report.overallScore))}）`);
  lines.push('');

  if (typeof report.summary === 'string' && report.summary.trim() !== '') {
    lines.push('## 总体评价');
    lines.push('');
    lines.push(report.summary.trim());
    lines.push('');
  }

  const roundScores = report.roundScores !== null && typeof report.roundScores === 'object' ? report.roundScores : {};
  const roundKeys = Object.keys(roundScores).sort((a, b) => Number(a) - Number(b));
  if (roundKeys.length > 0) {
    lines.push('## 各轮次得分');
    lines.push('');
    lines.push('| 轮次 | 得分 | 评价 |');
    lines.push('| --- | --- | --- |');
    for (const key of roundKeys) {
      const score = num(roundScores[key]);
      lines.push(`| 第 ${key} 轮 | ${score} | ${gradeOf(score)} |`);
    }
    lines.push('');
  }

  for (const title of [['优势亮点', report.strengths], ['风险与短板', report.risks]]) {
    const items = list(title[1]);
    if (items.length === 0) continue;
    lines.push(`## ${title[0]}`);
    lines.push('');
    for (const item of items) lines.push(`- ${item}`);
    lines.push('');
  }

  if (rows.length > 0) {
    lines.push('## 面试题目与作答');
    lines.push('');
    rows.forEach((row, index) => {
      const score = row.score === null ? null : num(row.score.total);
      lines.push(`### ${index + 1}. [第 ${row.question.round} 轮 · ${row.question.category || '综合'}] ${row.question.question}`);
      lines.push('');
      if (score !== null) lines.push(`- 相关度：${num(row.question.relevance)} / 100　本题得分：**${score}**（${gradeOf(score)}）`);
      const dimensions = row.score?.dimensions ?? {};
      const dimensionEntries = Object.keys(dimensions);
      if (dimensionEntries.length > 0) {
        lines.push(`- 分项：${dimensionEntries.map((key) => `${key} ${num(dimensions[key])}`).join(' · ')}`);
      }
      lines.push('');
      lines.push('**我的回答**');
      lines.push('');
      lines.push(row.answer.trim() === '' ? '（未作答）' : row.answer.trim());
      lines.push('');
      if (typeof row.question.reference === 'string' && row.question.reference.trim() !== '') {
        lines.push('**参考答案**');
        lines.push('');
        lines.push(row.question.reference.trim());
        lines.push('');
      }
      if (row.score !== null) {
        const hit = list(row.score.hit);
        const miss = list(row.score.miss);
        if (hit.length > 0) lines.push(`- ✅ 命中要点：${hit.join('；')}`);
        if (miss.length > 0) lines.push(`- ⚠️ 遗漏要点：${miss.join('；')}`);
        if (typeof row.score.betterAnswer === 'string' && row.score.betterAnswer.trim() !== '') {
          lines.push('');
          lines.push('**更优示范**');
          lines.push('');
          lines.push(row.score.betterAnswer.trim());
        }
        if (typeof row.score.advice === 'string' && row.score.advice.trim() !== '') {
          lines.push('');
          lines.push(`> 建议：${row.score.advice.trim()}`);
        }
        lines.push('');
      }
    });
  }

  const suggestions = Array.isArray(report.suggestions) ? report.suggestions : [];
  if (suggestions.length > 0) {
    lines.push('## 改进建议');
    lines.push('');
    for (const item of suggestions) {
      const priority = item?.priority === 'high' ? '（高优先）' : item?.priority === 'low' ? '（低优先）' : '';
      lines.push(`- **${item?.title ?? '建议'}**${priority}：${item?.detail ?? ''}`);
    }
    lines.push('');
  }

  const plan = Array.isArray(report.learningPlan) ? report.learningPlan : [];
  if (plan.length > 0) {
    lines.push('## 学习计划');
    lines.push('');
    for (const item of plan) {
      lines.push(`- **${item?.topic ?? ''}**：${item?.why ?? ''}${item?.how ? ` → ${item.how}` : ''}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push('*本报告由「面试直通室」根据本次面试作答自动生成，评分为模型估计，仅供练习参考。*');
  lines.push('');
  return lines.join('\n');
}

/**
 * 生成打印级 HTML 报告（A4，中文排版），用于 UI 预览与 PDF 导出。
 * @param {object} state - 会话状态。
 * @returns {string} 完整 HTML 文档。
 */
export function buildReportHtml(state) {
  const report = state?.report ?? {};
  const job = state?.job ?? {};
  const analysis = job.analysis ?? {};
  const rows = collectAnsweredQuestions(state);
  const overall = num(report.overallScore);
  const match = num(report.matchScore);
  const roundScores = report.roundScores !== null && typeof report.roundScores === 'object' ? report.roundScores : {};
  const roundKeys = Object.keys(roundScores).sort((a, b) => Number(a) - Number(b));

  /** 分数环。 */
  const ring = (score, label, size = 132) => {
    const radius = (size - 16) / 2;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
    const color = score >= 80 ? '#c98a2e' : score >= 60 ? '#d9a441' : '#b4552f';
    return `<div class="ring">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="#e7e1d6" stroke-width="10"/>
        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="${color}" stroke-width="10"
          stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"
          stroke-linecap="round" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      </svg>
      <div class="ring-value"><strong>${score}</strong><span>${escapeHtml(label)}</span></div>
    </div>`;
  };

  const questionBlocks = rows
    .map((row, index) => {
      const score = row.score === null ? null : num(row.score.total);
      const dimensions = row.score?.dimensions ?? {};
      const dimensionHtml = Object.keys(dimensions)
        .map(
          (key) => `<div class="dim"><span>${escapeHtml(key)}</span>
            <div class="dim-bar"><i style="width:${Math.max(0, Math.min(100, num(dimensions[key])))}%"></i></div>
            <em>${num(dimensions[key])}</em></div>`,
        )
        .join('');
      const hit = list(row.score?.hit);
      const miss = list(row.score?.miss);
      return `<section class="question">
        <header>
          <div class="badges">
            <span class="badge round">第 ${escapeHtml(row.question.round)} 轮</span>
            <span class="badge cat">${escapeHtml(row.question.category || '综合')}</span>
            <span class="badge rel">相关度 ${num(row.question.relevance)}</span>
            ${score === null ? '<span class="badge none">未作答</span>' : `<span class="badge score">${score} 分</span>`}
          </div>
          <h3>${index + 1}. ${escapeHtml(row.question.question)}</h3>
        </header>
        ${dimensionHtml === '' ? '' : `<div class="dims">${dimensionHtml}</div>`}
        <div class="block">
          <h4>我的回答</h4>
          <p class="answer">${row.answer.trim() === '' ? '（未作答）' : escapeHtml(row.answer.trim()).replace(/\n/g, '<br/>')}</p>
        </div>
        ${typeof row.question.reference === 'string' && row.question.reference.trim() !== '' ? `<div class="block ref"><h4>参考答案</h4><p>${escapeHtml(row.question.reference.trim()).replace(/\n/g, '<br/>')}</p></div>` : ''}
        ${hit.length === 0 && miss.length === 0 ? '' : `<div class="block"><h4>要点核对</h4>
          ${hit.length === 0 ? '' : `<p class="hit">✅ 命中：${escapeHtml(hit.join('；'))}</p>`}
          ${miss.length === 0 ? '' : `<p class="miss">⚠️ 遗漏：${escapeHtml(miss.join('；'))}</p>`}</div>`}
        ${typeof row.score?.betterAnswer === 'string' && row.score.betterAnswer.trim() !== '' ? `<div class="block better"><h4>更优示范</h4><p>${escapeHtml(row.score.betterAnswer.trim()).replace(/\n/g, '<br/>')}</p></div>` : ''}
        ${typeof row.score?.advice === 'string' && row.score.advice.trim() !== '' ? `<blockquote>${escapeHtml(row.score.advice.trim())}</blockquote>` : ''}
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"/>
<title>面试评分报告 · ${escapeHtml(analysis.role || job.title || '')}</title>
<style>
  @page { size: A4; margin: 14mm 14mm 16mm; }
  :root { --ink:#241f1a; --muted:#6b6257; --gold:#a9761f; --line:#e2dacb; --paper:#fffdf8; }
  * { box-sizing: border-box; }
  body { margin:0; background:#f3efe6; color:var(--ink);
    font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Source Han Sans SC",system-ui,sans-serif;
    font-size:10.5pt; line-height:1.65; }
  .sheet { max-width:190mm; margin:0 auto; background:var(--paper); padding:12mm 13mm 16mm;
    box-shadow:0 1px 0 var(--line); }
  .head { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:2px solid var(--ink); padding-bottom:8px; }
  .head h1 { margin:0; font-size:22pt; letter-spacing:2px;
    font-family:"Songti SC","SimSun","Noto Serif CJK SC",serif; }
  .head .meta { text-align:right; color:var(--muted); font-size:9pt; }
  .scoreboard { display:flex; gap:18px; align-items:center; margin:14px 0 6px; }
  .ring { position:relative; width:132px; height:132px; flex:0 0 auto; }
  .ring-value { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .ring-value strong { font-size:22pt; line-height:1; color:var(--gold); }
  .ring-value span { font-size:8.5pt; color:var(--muted); margin-top:4px; }
  .facts { flex:1; display:grid; grid-template-columns:1fr 1fr; gap:4px 18px; }
  .facts div { border-bottom:1px dashed var(--line); padding:3px 0; font-size:10pt; }
  .facts span { color:var(--muted); margin-right:6px; }
  h2 { font-size:13pt; margin:20px 0 8px; padding-left:9px; border-left:4px solid var(--gold);
    font-family:"Songti SC","SimSun",serif; letter-spacing:1px; }
  .summary { background:#faf6ec; border:1px solid var(--line); padding:10px 12px; border-radius:4px; }
  table { width:100%; border-collapse:collapse; font-size:10pt; }
  th,td { border:1px solid var(--line); padding:5px 8px; text-align:left; }
  th { background:#f6f1e5; font-weight:600; }
  .cols { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
  .cols ul { margin:4px 0 0; padding-left:18px; }
  .question { border:1px solid var(--line); border-radius:5px; padding:10px 12px; margin:10px 0; page-break-inside:avoid; }
  .question h3 { margin:6px 0 8px; font-size:11.5pt; }
  .badges { display:flex; gap:6px; flex-wrap:wrap; }
  .badge { font-size:8pt; border-radius:999px; padding:1px 8px; border:1px solid var(--line); color:var(--muted); }
  .badge.score { background:#f4e7cd; border-color:#dcc08a; color:#7a5313; font-weight:600; }
  .badge.none { color:#a4543a; border-color:#e0b6a6; }
  .dims { display:grid; grid-template-columns:repeat(2,1fr); gap:4px 16px; margin:6px 0 10px; }
  .dim { display:flex; align-items:center; gap:6px; font-size:9pt; }
  .dim span { width:64px; color:var(--muted); }
  .dim-bar { flex:1; height:6px; background:#ece5d7; border-radius:3px; overflow:hidden; }
  .dim-bar i { display:block; height:100%; background:#c8942f; }
  .dim em { font-style:normal; width:26px; text-align:right; }
  .block h4 { margin:8px 0 3px; font-size:9.5pt; color:var(--gold); letter-spacing:.5px; }
  .block p { margin:0; }
  .answer { white-space:normal; background:#fbf8f1; border-left:3px solid #ddd2ba; padding:6px 9px; }
  .ref p { color:#3d4a3a; }
  .better p { color:#4a3c2a; }
  .hit { color:#40603a; } .miss { color:#8a4a32; }
  blockquote { margin:8px 0 0; padding:6px 10px; border-left:3px solid var(--gold); background:#faf5e9; color:#5d5142; font-size:9.5pt; }
  ol.suggestions { padding-left:20px; }
  ol.suggestions li { margin-bottom:4px; }
  .prio { color:#a4543a; font-size:8.5pt; }
  footer { margin-top:22px; border-top:1px solid var(--line); padding-top:8px; color:var(--muted); font-size:8.5pt; }
  @media print { body { background:#fff; } .sheet { box-shadow:none; margin:0; max-width:none; padding:0; } }
</style></head>
<body><div class="sheet">
  <header class="head">
    <h1>面试评分报告</h1>
    <div class="meta">
      <div>${escapeHtml(analysis.role || job.title || '目标岗位未填写')}</div>
      <div>${escapeHtml(analysis.company || '')}</div>
      <div>${escapeHtml(formatTime(report.createdAt))}</div>
    </div>
  </header>
  <div class="scoreboard">
    ${ring(overall, '面试总分')}
    ${ring(match, '岗位匹配')}
    <div class="facts">
      <div><span>候选人</span>${escapeHtml(state?.resume?.name || '（未导入简历）')}</div>
      <div><span>面试轮次</span>${Array.isArray(state?.rounds) && state.rounds.length > 0 ? escapeHtml(state.rounds.map((r) => `第 ${r} 轮`).join('、')) : '未选择'}</div>
      <div><span>题目数量</span>${rows.length}</div>
      <div><span>作答完成</span>${rows.filter((row) => row.score !== null).length} / ${rows.length}</div>
    </div>
  </div>
  ${typeof report.summary === 'string' && report.summary.trim() !== '' ? `<h2>总体评价</h2><div class="summary">${escapeHtml(report.summary.trim()).replace(/\n/g, '<br/>')}</div>` : ''}
  ${roundKeys.length === 0 ? '' : `<h2>各轮次得分</h2><table><thead><tr><th>轮次</th><th>得分</th><th>评价</th></tr></thead><tbody>
    ${roundKeys.map((key) => `<tr><td>第 ${escapeHtml(key)} 轮</td><td>${num(roundScores[key])}</td><td>${gradeOf(num(roundScores[key]))}</td></tr>`).join('')}
  </tbody></table>`}
  ${list(report.strengths).length === 0 && list(report.risks).length === 0 ? '' : `<h2>优势与风险</h2><div class="cols">
    <div><strong>优势亮点</strong><ul>${list(report.strengths).map((item) => `<li>${escapeHtml(item)}</li>`).join('') || '<li>—</li>'}</ul></div>
    <div><strong>风险短板</strong><ul>${list(report.risks).map((item) => `<li>${escapeHtml(item)}</li>`).join('') || '<li>—</li>'}</ul></div>
  </div>`}
  ${rows.length === 0 ? '' : `<h2>面试题目与作答</h2>${questionBlocks}`}
  ${Array.isArray(report.suggestions) && report.suggestions.length > 0 ? `<h2>改进建议</h2><ol class="suggestions">${report.suggestions
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item?.title ?? '')}</strong>${item?.priority === 'high' ? ' <span class="prio">[高优先]</span>' : ''}<br/>${escapeHtml(item?.detail ?? '')}</li>`,
    )
    .join('')}</ol>` : ''}
  ${Array.isArray(report.learningPlan) && report.learningPlan.length > 0 ? `<h2>学习计划</h2><table><thead><tr><th>主题</th><th>为什么</th><th>怎么做</th></tr></thead><tbody>${report.learningPlan
    .map((item) => `<tr><td>${escapeHtml(item?.topic ?? '')}</td><td>${escapeHtml(item?.why ?? '')}</td><td>${escapeHtml(item?.how ?? '')}</td></tr>`)
    .join('')}</tbody></table>` : ''}
  <footer>本报告由「面试直通室」根据本次面试作答自动生成，评分由模型估计，仅供面试练习参考。</footer>
</div></body></html>`;
}
