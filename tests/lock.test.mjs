import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lockProblems} from '../tools/check-lock.mjs';

test('engine/package-lock.json はどの OS でも npm ci できる形', () => {
  const lock = JSON.parse(readFileSync(new URL('../engine/package-lock.json', import.meta.url), 'utf8'));
  assert.deepEqual(lockProblems(lock), []);
});

test('OS 限定の extraneous パッケージを見つける（EBADPLATFORM の原因）', () => {
  const lock = {packages: {'': {}, 'node_modules/@esbuild/aix-ppc64': {version: '0.28.2', os: ['aix'], cpu: ['ppc64'], extraneous: true}}};
  const e = lockProblems(lock);
  assert.ok(e.some((x) => x.includes('extraneous')));
  assert.ok(e.some((x) => x.includes('optional ではない')));
});
