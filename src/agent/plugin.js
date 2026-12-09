/**
 * 面试直通室的 Agent 工具（预设作用域）。
 *
 * 该插件只被「面试直通室」预设的 `plugins` 列表挂载，所以工具只在面试会话里
 * 出现；它本身不含任何业务逻辑，全部转发给宿主服务实例（同一份实现，另一种
 * 调用者）。模型可以用它代为操作房间：导入简历、分析岗位、出题、开始面试、
 * 提交作答、生成报告、优化简历。
 *
 * @module dsh-plugin-interview-room/agent
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getActiveService } from '../host/registry.js';

/** 稳定插件名。 */
export const name = 'interview-room-agent';

/** 工具需要 tools 服务。 */
export const inject = ['tools'];

/** 工具名。 */
export const TOOL_NAME = 'interview_room';

/**
 * 安装工具。
 * @param {object} ctx - 预设作用域的插件上下文。
 * @returns {void}
 */
export function apply(ctx) {
  /** 取服务：优先上下文服务，回退模块注册表。 */
  const serviceOf = () => {
    let service;
    try {
      service = typeof ctx.get === 'function' ? ctx.get('interviewRoom') : undefined;
    } catch {
      service = undefined;
    }
    if (service === undefined) {
      try {
        service = ctx.interviewRoom;
      } catch {
        service = undefined;
      }
    }
    return service ?? getActiveService();
  };

  const disposer = ctx.tools.register({
    name: TOOL_NAME,
    description: [
      '操作「面试直通室」：管理模拟面试的完整流程（简历导入、岗位分析、生成面试题、开始面试、提交作答并评分、生成评分报告、优化简历）。',
      '当用户在这个会话里要求面试相关操作时使用；面试的主要界面在会话顶部的「面试直通室」按钮里，工具与界面共享同一份状态。',
      'action 取值：status（查看当前进度）、import_resume（path 指向本地简历文件）、set_job（url 或 text）、set_rounds（rounds 数组）、plan、start（mode=all|top，n）、answer（questionId+text）、report、optimize。',
    ].join('\n'),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'import_resume', 'set_job', 'set_rounds', 'plan', 'start', 'answer', 'answer_all', 'report', 'optimize'],
          description: '要执行的操作。',
        },
        path: { type: 'string', description: 'import_resume 用：本地简历文件绝对路径（pdf/docx/txt/md）。' },
        url: { type: 'string', description: 'set_job 用：招聘页面链接。' },
        text: { type: 'string', description: 'set_job 用：岗位 JD 文本；answer 用：候选人的回答。' },
        rounds: { type: 'array', items: { type: 'integer' }, description: 'set_rounds 用：面试轮次数组，例如 [1,2]。' },
        mode: { type: 'string', enum: ['all', 'top'], description: 'start 用：作答全部题目或相关度最高的前 n 题。' },
        n: { type: 'integer', description: 'start 用：mode=top 时的题目数量。' },
        questionId: { type: 'string', description: 'answer 用：题目 id（来自 plan/status 的结果）。' },
        answers: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'answer_all 用：{ 题目id: 回答文本 }，把本次面试所有已作答内容一次性提交评分。',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          summary: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: typeof value?.summary === 'string' ? value.summary : '已完成' }],
    },
    async execute(args, exec) {
      const service = serviceOf();
      if (service === undefined) {
        return { ok: false, summary: '面试直通室服务尚未就绪：请确认插件已安装并启用。' };
      }
      const sessionId = sessionIdOf(exec);
      if (sessionId === undefined) {
        return { ok: false, summary: '无法确定当前会话，操作未执行。' };
      }

      let cwd;
      try {
        const wd = ctx.get?.('workingDirectory');
        cwd = wd !== undefined && typeof wd.ensure === 'function' ? await wd.ensure(exec.agent, exec.signal) : undefined;
      } catch {
        cwd = undefined;
      }

      const base = { sessionId, ...(typeof cwd === 'string' && cwd !== '' ? { cwd } : {}) };
      const action = typeof args?.action === 'string' ? args.action : '';

      try {
        switch (action) {
          case 'status': {
            const info = await service.describe(base);
            return { ok: true, summary: summarizeStatus(info) };
          }
          case 'import_resume': {
            const filePath = typeof args?.path === 'string' ? args.path.trim() : '';
            if (filePath === '') return { ok: false, summary: '请提供简历文件的绝对路径。' };
            const absolute = path.resolve(filePath);
            const bytes = await readFile(absolute);
            const result = await service.importResume({ ...base, name: path.basename(absolute), dataBase64: bytes.toString('base64') });
            return {
              ok: true,
              summary: `已导入简历「${result.resume.name}」，解析出 ${result.resume.chars} 个字符，保存在 ${result.resume.path}。`,
            };
          }
          case 'set_job': {
            const result = await service.setJob({ ...base, url: args?.url, text: args?.text });
            const analysis = result.job.analysis ?? {};
            return {
              ok: true,
              summary: `已记录岗位：${analysis.company || '（公司未识别）'} · ${analysis.role || '（岗位未识别）'}；关键词：${(analysis.keywords ?? []).slice(0, 8).join('、') || '无'}。`,
            };
          }
          case 'set_rounds': {
            const result = await service.setRounds({ ...base, rounds: Array.isArray(args?.rounds) ? args.rounds : [] });
            return { ok: true, summary: `已选择面试轮次：${result.rounds.map((round) => `第 ${round} 轮`).join('、')}。` };
          }
          case 'plan': {
            const result = await service.planInterview({ ...base, rounds: Array.isArray(args?.rounds) ? args.rounds : undefined });
            const lines = result.plan.questions
              .slice(0, 12)
              .map((question) => `- [${question.id}] 第${question.round}轮/${question.category} 相关度${question.relevance}：${question.question}`);
            return { ok: true, summary: `共生成 ${result.plan.total} 道面试题（已按相关度排序）：\n${lines.join('\n')}` };
          }
          case 'start': {
            const result = await service.startInterview({ ...base, mode: args?.mode === 'top' ? 'top' : 'all', n: args?.n });
            return {
              ok: true,
              summary: `面试已开始，共 ${result.active.questionIds.length} 题。请用户作答，可用 answer 动作逐题提交。`,
            };
          }
          case 'answer': {
            const result = await service.submitAnswer({
              ...base,
              questionId: args?.questionId,
              text: args?.text,
              input: 'text',
            });
            const score = result.answer.score;
            return {
              ok: true,
              summary: `第 ${result.progress.answered}/${result.progress.total} 题已评分：${score.total} 分。亮点：${(score.strengths ?? []).slice(0, 3).join('；') || '—'}；待改进：${(score.gaps ?? []).slice(0, 3).join('；') || '—'}。`,
            };
          }
          case 'answer_all': {
            const answers = args?.answers !== null && typeof args?.answers === 'object' ? args.answers : {};
            const result = await service.submitAllAnswers({ ...base, answers });
            const failedText = result.failed.length > 0
              ? `；${result.failed.length} 题评分失败（${result.failed[0].message}）`
              : '';
            return {
              ok: true,
              summary: `已批量评分 ${result.scored.length} 题，进度 ${result.progress.answered}/${result.progress.total}${result.skipped.length > 0 ? `；${result.skipped.length} 题没有作答已跳过` : ''}${failedText}。`,
            };
          }
          case 'report': {
            const result = await service.buildReport(base);
            const report = result.report;
            return {
              ok: true,
              summary: `评分报告已生成：岗位匹配度 ${report.matchScore}，面试总分 ${report.overallScore}。文件：${Object.entries(report.files ?? {})
                .map(([format, file]) => `${format}=${file}`)
                .join('，')}。`,
            };
          }
          case 'optimize': {
            const result = await service.optimizeResume(base);
            return {
              ok: true,
              summary: `简历已优化并保存为 ${result.optimized.file}（共 ${result.optimized.changes.length} 处修改）。对比报告：${Object.entries(
                result.optimized.compare ?? {},
              )
                .map(([format, file]) => `${format}=${file}`)
                .join('，')}。`,
            };
          }
          default:
            return { ok: false, summary: `未知操作：${action || '（空）'}` };
        }
      } catch (error) {
        return { ok: false, summary: `操作失败：${error?.message ?? '未知错误'}` };
      }
    },
  });

  ctx.effect(() => () => disposer?.(), 'interview-room: tool');
}

/**
 * 从工具执行上下文里取会话标识。
 * @param {object} exec - 工具执行上下文。
 * @returns {string|undefined} 会话标识。
 */
function sessionIdOf(exec) {
  const candidates = [exec?.agent?.session?.id, exec?.agent?.id, exec?.session?.id, exec?.agent?.session?.header?.id];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '') return candidate;
  }
  return undefined;
}

/**
 * 把状态摘要渲染成给模型看的文本。
 * @param {object} info - `service.describe()` 的返回值。
 * @returns {string} 摘要文本。
 */
function summarizeStatus(info) {
  const lines = [`阶段：${info.stage}`, `目录：${info.cwd}`];
  lines.push(info.resume === null ? '简历：未导入' : `简历：${info.resume.name}（${info.resume.chars} 字）`);
  lines.push(
    info.job === null
      ? '岗位：未填写'
      : `岗位：${info.job.company || '未知公司'} · ${info.job.role || '未知岗位'}${(info.job.keywords ?? []).length > 0 ? `；关键词：${info.job.keywords.slice(0, 6).join('、')}` : ''}`,
  );
  lines.push(`轮次：${Array.isArray(info.rounds) && info.rounds.length > 0 ? info.rounds.map((round) => `第${round}轮`).join('、') : '未选择'}`);
  if (info.plan !== null) lines.push(`题目：共 ${info.plan.total} 题；已答 ${info.progress.answered}/${info.progress.total}`);
  if (info.report !== null) {
    lines.push(`报告：总分 ${info.report.overallScore}，匹配度 ${info.report.matchScore}`);
  }
  if (info.optimized !== null) lines.push(`简历优化：${info.optimized.file}（${info.optimized.changes} 处修改）`);
  return lines.join('\n');
}
