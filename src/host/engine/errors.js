/**
 * 面试直通室 — engine 错误类型。
 *
 * 宿主按 err.code 决定如何向用户提示：
 * - ENGINE_MISSING_INPUT：调用方缺少必要输入（没有 JD、没有简历、没有已评分作答），
 *   属于流程问题，宿主应提示用户补全前置步骤，而不是重试模型。
 * - ENGINE_BAD_OUTPUT：模型返回的结构无法修复，宿主可以重试一次或提示换模型。
 */

export const ENGINE_MISSING_INPUT = 'ENGINE_MISSING_INPUT';
export const ENGINE_BAD_OUTPUT = 'ENGINE_BAD_OUTPUT';

/**
 * 构造带 code 的 Error（不污染原型链，保持可序列化提示）。
 * @param {string} code
 * @param {string} message 中文提示，可直接展示给用户
 * @param {unknown} [cause]
 */
export function makeError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause !== undefined) err.cause = cause;
  return err;
}

export const missingInput = (message) => makeError(ENGINE_MISSING_INPUT, message);
export const badOutput = (message, cause) => makeError(ENGINE_BAD_OUTPUT, message, cause);
