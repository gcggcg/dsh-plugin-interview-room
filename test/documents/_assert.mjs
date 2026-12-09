/** Tiny zero-dependency test harness: prints PASS/FAIL, exit code 1 on failure. */

const failures = [];
let passed = 0;

export async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`FAIL ${name}`);
    console.log(`     ${err && err.stack ? err.stack.split('\n').slice(0, 6).join('\n     ') : String(err)}`);
  }
}

export function skip(name, reason) {
  console.log(`SKIP ${name} — ${reason}`);
}

export function eq(actual, expected, label = '') {
  if (actual !== expected) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export function ok(value, label = '') {
  if (!value) throw new Error(`${label} expected truthy, got ${JSON.stringify(value)}`);
}

export function includes(haystack, needle, label = '') {
  if (!String(haystack).includes(needle)) {
    throw new Error(`${label} missing ${JSON.stringify(needle)}`);
  }
}

export function notIncludes(haystack, needle, label = '') {
  if (String(haystack).includes(needle)) {
    throw new Error(`${label} must not contain ${JSON.stringify(needle)}`);
  }
}

/**
 * Assert that `fn` rejects with a DocumentError carrying `code` and a Chinese message.
 * @returns {Promise<any>} the thrown error
 */
export async function throwsCode(fn, code, label = '') {
  let error;
  try {
    await fn();
  } catch (err) {
    error = err;
  }
  if (!error) throw new Error(`${label} did not throw (expected code ${code})`);
  eq(error.code, code, `${label} error.code`);
  ok(/[\u4e00-\u9fff]/.test(String(error.message || '')), `${label} message must be Chinese: ${error.message}`);
  return error;
}

export function finish() {
  if (failures.length) {
    console.log(`\n${failures.length} FAILED / ${passed} passed`);
    if (typeof process.exitCode !== 'number' || process.exitCode === 0) process.exitCode = 1;
  } else {
    console.log(`\nall ${passed} checks passed`);
  }
}
