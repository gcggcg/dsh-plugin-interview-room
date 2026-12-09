/**
 * 面试直通室 — 插件配置（DSH 设置 → 插件 → 面试直通室 里可视化编辑）。
 *
 * 以前只能手改 profile 的 `cordis.patch.yml`，装上插件的人改不到；导出 `Config`
 * 后 DSH 会自动生成配置表单，改完保存即写入 profile 配置并即时生效（插件会用
 * `normalizeSettings` 再把值夹到合法区间，防止填错把流程弄崩）。
 *
 * @module dsh-plugin-interview-room/host-config
 */

import Schema from '@deepseek-ai/schemastery';

export const Config = Schema.object({
  referenceMaxChars: Schema.number()
    .min(200)
    .max(2000)
    .default(600)
    .description(
      '每题参考答案的字数上限（默认 600，可调 200–2000）。调小：出题更快、答案更短；调大：参考答案更完整，但单题生成更慢。',
    ),

  profileChars: Schema.number()
    .min(600)
    .max(4000)
    .default(2000)
    .description(
      '候选人画像的目标字数（默认 2000，可调 600–4000）。画像越长，出题与评分看到的简历细节越多，但生成画像也更慢。',
    ),
});
