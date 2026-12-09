/**
 * Run every documents test file in a child process and aggregate the exit code.
 *
 *   node test/documents/run-all.mjs
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = [
  'docx-roundtrip.mjs',
  'extract-text.mjs',
  'builders.mjs',
  'write-resume.mjs',
  'render-pdf.mjs',
  'robustness.test.mjs',
];

let failed = 0;
for (const file of files) {
  console.log(`\n== ${file} ==`);
  const code = await run(path.join(here, file));
  if (code !== 0) failed += 1;
}

console.log(`\n${files.length - failed}/${files.length} test files passed`);
process.exitCode = failed ? 1 : 0;

function run(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file], { stdio: 'inherit', windowsHide: true });
    child.on('error', (err) => {
      console.error(`failed to start ${file}: ${err.message}`);
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}
