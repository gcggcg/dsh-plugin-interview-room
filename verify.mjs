/**
 * 面试直通室 — 一键离线自检。
 *
 * 依次跑：宿主核心单测 → 宿主入口安装冒烟 → 完整业务流程（真机 PDF 渲染）
 * → 引擎提示词与校验 → 简历读写与 PDF 渲染 → 客户端产物冒烟。
 *
 * 用法：node verify.mjs
 *
 * @module dsh-plugin-interview-room/verify
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 依次执行的检查。 */
const STEPS = [
  { label: '宿主核心单元测试', args: ['--test', 'test/host-core.test.mjs'] },
  { label: '宿主入口安装冒烟', args: ['--test', 'test/host-load.test.mjs'] },
  { label: '插件配置（DSH 设置面板）', args: ['--test', 'test/config.test.mjs'] },
  { label: '浏览器扩展桥接鉴权与岗位边界', args: ['--test', 'test/browser-bridge.test.mjs'] },
  { label: '浏览器扩展 manifest 与可见 JD 抽取', args: ['--test', 'test/browser-extension.test.mjs'] },
  { label: '浏览器扩展导出（zip / 会话目录）', args: ['--test', 'test/extension-export.test.mjs'] },
  { label: '完整面试流程（含 PDF 渲染）', args: ['--test', 'test/service-flow.test.mjs'] },
  { label: '轮次选择回归（多选/改选）', args: ['--test', 'test/rounds.test.mjs'] },
  { label: '模型清单与切换接口', args: ['--test', 'test/models.test.mjs'] },
  { label: '房间内模型切换生效（llm.setModel）', args: ['--test', 'test/llm-model.test.mjs'] },
  { label: '归档与一键还原', args: ['--test', 'test/archive.test.mjs'] },
  { label: '逐步重置（重导入/重解析/重出题/重报告/重优化）', args: ['--test', 'test/reset-step.test.mjs'] },
  { label: '简历原始字节上传路由', args: ['--test', 'test/upload-route.test.mjs'] },
  { label: '简历分片上传（init/chunk/finish）', args: ['--test', 'test/upload-chunk.test.mjs'] },
  { label: '远程 ASR 语音转写', args: ['--test', 'test/speech.test.mjs'] },
  { label: 'ASR 配置读写与连接测试', args: ['--test', 'test/speech-settings.test.mjs'] },
  { label: '源码编码守卫（防乱码）', args: ['--test', 'test/encoding.test.mjs'] },
  { label: '引擎：提示词 / 规划 / 评分 / 报告 / 优化', args: ['test/engine/run-all.mjs'] },
  { label: '文档：抽取 / 生成 / 渲染 / 对比', args: ['test/documents/run-all.mjs'] },
];

if (existsSync(path.join(here, 'test/client/smoke.mjs'))) {
  STEPS.push({ label: '客户端产物冒烟', args: ['test/client/smoke.mjs'] });
}

let failed = 0;
for (const step of STEPS) {
  process.stdout.write(`\n▶ ${step.label}\n`);
  const result = spawnSync(process.execPath, step.args, { cwd: here, stdio: 'inherit', shell: false });
  if (result.status !== 0) {
    failed += 1;
    process.stdout.write(`✖ ${step.label} 失败（exit ${result.status}）\n`);
  }
}

process.stdout.write(`\n${failed === 0 ? '✔ 全部检查通过' : `✖ ${failed} 项检查失败`}\n`);
process.exitCode = failed === 0 ? 0 : 1;
