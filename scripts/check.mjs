#!/usr/bin/env node
// Syntax-checks every module in src/, test/ and scripts/ plus the root scripts,
// so new files are covered without editing package.json.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const files = ['serve.js', 'serve-handler.js', 'sw.js', 'ecosystem.config.cjs'].map((f) => join(ROOT, f));
for (const dir of ['src', 'test', 'scripts']) {
  for (const name of readdirSync(join(ROOT, dir))) {
    if (/\.(js|mjs)$/.test(name)) files.push(join(ROOT, dir, name));
  }
}
let failed = 0;
for (const file of files) {
  const res = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (res.status !== 0) failed++;
}
console.log(`${files.length - failed}/${files.length} files passed the syntax check`);
process.exit(failed ? 1 : 0);
