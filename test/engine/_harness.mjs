/**
 * 极简测试框架（无依赖）：每个测试文件独立进程运行，打印 PASS/FAIL，
 * 有失败时 process.exitCode = 1，由 run-all.mjs 汇总退出码。
 */

const cases = [];
let suiteName = 'engine';

export function suite(name) {
  suiteName = name;
  return {
    test(title, fn) {
      if (typeof fn !== 'function') throw new Error(`测试「${title}」缺少执行函数`);
      cases.push({ title, fn });
    },
    async run() {
      let pass = 0;
      let fail = 0;
      for (const item of cases) {
        try {
          await item.fn();
          pass += 1;
          console.log(`PASS [${suiteName}] ${item.title}`);
        } catch (err) {
          fail += 1;
          console.log(`FAIL [${suiteName}] ${item.title}`);
          const detail = err && err.message ? err.message : String(err);
          console.log(`      ${detail.split('\n').join('\n      ')}`);
        }
      }
      console.log(`\n${suiteName}: ${pass} passed, ${fail} failed, ${cases.length} total`);
      if (fail > 0) process.exitCode = 1;
    },
  };
}

export function assert(condition, message = '断言失败') {
  if (!condition) throw new Error(message);
}

export function assertEqual(actual, expected, message = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message ? `${message}：` : ''}期望 ${e}，实际 ${a}`);
}

export function assertIntInRange(value, min, max, label = '数值') {
  assert(Number.isInteger(value), `${label} 必须是整数，实际 ${JSON.stringify(value)}`);
  assert(value >= min && value <= max, `${label} 必须在 ${min}-${max} 之间，实际 ${value}`);
}

export function assertStringArray(value, label = '数组', { min = 0, max = Infinity, itemMax = Infinity } = {}) {
  assert(Array.isArray(value), `${label} 必须是数组，实际 ${typeof value}`);
  assert(value.length >= min, `${label} 至少 ${min} 项，实际 ${value.length}`);
  assert(value.length <= max, `${label} 最多 ${max} 项，实际 ${value.length}`);
  for (const item of value) {
    assert(typeof item === 'string', `${label} 的每一项必须是字符串，实际 ${JSON.stringify(item)}`);
    assert(item.trim().length > 0, `${label} 不能包含空字符串`);
    assert(item.length <= itemMax, `${label} 单项最多 ${itemMax} 字，实际 ${item.length}`);
  }
}

/** 断言 Promise 抛错且 code 匹配，返回错误对象。 */
export async function assertThrowsCode(fn, code, message = '') {
  try {
    await fn();
  } catch (err) {
    if (err && err.code === code) return err;
    throw new Error(`${message ? `${message}：` : ''}期望错误码 ${code}，实际 ${err && (err.code || err.message)}`);
  }
  throw new Error(`${message ? `${message}：` : ''}期望抛出 ${code}，但函数正常返回`);
}
