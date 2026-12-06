// Codex の実行ファイルの選び方と引数を、本物の Codex を呼ばずに確かめる
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cmdQuote, execArgs, invocation, resolveCodex} from '../tools/lib/codex.mjs';

const fs = (files) => ({exists: (f) => f in files, read: (f) => files[f]});

test('Windows: PATH 上の codex.exe（デスクトップ版付属）を直接起動する', () => {
  const env = {PATH: 'C:\\Windows;C:\\Program Files\\Codex\\resources;C:\\Users\\u\\AppData\\Roaming\\npm'};
  const files = {'C:\\Program Files\\Codex\\resources\\codex.exe': '', 'C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd': ''};
  const r = resolveCodex({platform: 'win32', env, ...fs(files)});
  assert.deepEqual(r, {kind: 'exe', file: 'C:\\Program Files\\Codex\\resources\\codex.exe'});
  const inv = invocation(r, ['--version']);
  assert.equal(inv.command, 'C:\\Program Files\\Codex\\resources\\codex.exe');
  assert.deepEqual(inv.args, ['--version']);
  assert.equal(inv.shell, false);
});

test('Windows: 同じ場所に .exe と .cmd があれば .exe を選ぶ', () => {
  const files = {'C:\\bin\\codex.cmd': '', 'C:\\bin\\codex.exe': ''};
  assert.equal(resolveCodex({platform: 'win32', env: {PATH: 'C:\\bin'}, ...fs(files)}).kind, 'exe');
});

test('Windows: npm の codex.cmd は中の codex.js を Node で直接起動する（シェルを通さない）', () => {
  const npm = 'C:\\Users\\u\\AppData\\Roaming\\npm';
  const shim = '@ECHO off\r\n"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';
  const files = {[`${npm}\\codex.cmd`]: shim, [`${npm}\\node_modules\\@openai\\codex\\bin\\codex.js`]: ''};
  const r = resolveCodex({platform: 'win32', env: {Path: `"${npm}"`}, ...fs(files)});
  assert.equal(r.kind, 'node');
  const inv = invocation(r, ['exec', '-C', 'C:\\Temp\\a b', '-'], {nodePath: 'C:\\Program Files\\nodejs\\node.exe'});
  assert.equal(inv.command, 'C:\\Program Files\\nodejs\\node.exe');
  assert.deepEqual(inv.args, [`${npm}\\node_modules\\@openai\\codex\\bin\\codex.js`, 'exec', '-C', 'C:\\Temp\\a b', '-']);
  assert.equal(inv.shell, false);
});

test('Windows: 中身の分からない .cmd だけは cmd.exe 経由で、引数を囲む', () => {
  const r = resolveCodex({platform: 'win32', env: {PATH: 'D:\\tools x'}, ...fs({'D:\\tools x\\codex.cmd': 'something'})});
  assert.deepEqual(r, {kind: 'cmd', file: 'D:\\tools x\\codex.cmd'});
  const inv = invocation(r, ['-c', 'model_reasoning_effort="medium"', 'a&b']);
  assert.equal(inv.windowsVerbatimArguments, true);
  assert.deepEqual(inv.args.slice(0, 3), ['/d', '/s', '/c']);
  assert.ok(inv.args[3].startsWith('""D:\\tools x\\codex.cmd" '));
  assert.ok(!/[^^]&/.test(inv.args[3]), '& は ^ で無効化される');
});

test('cmdQuote: 引用符・メタ文字・末尾の円記号', () => {
  assert.equal(cmdQuote('abc'), '^^^"abc^^^"');
  assert.equal(cmdQuote('a&b'), '^^^"a^^^&b^^^"');
  assert.equal(cmdQuote('x"y'), '^^^"x\\^^^"y^^^"');
  assert.equal(cmdQuote('C:\\dir\\'), '^^^"C:\\dir\\\\^^^"');
});

test('CODEX_PATH（空白を含むパス、引用符つき）を優先する', () => {
  const f = 'C:\\Program Files\\OpenAI\\codex.exe';
  const r = resolveCodex({platform: 'win32', env: {CODEX_PATH: `"${f}"`, PATH: 'C:\\bin'}, ...fs({[f]: '', 'C:\\bin\\codex.exe': ''})});
  assert.deepEqual(r, {kind: 'exe', file: f});
});

test('macOS / Linux: PATH 上の codex をそのまま起動する', () => {
  const r = resolveCodex({platform: 'darwin', env: {PATH: '/usr/bin:/opt/homebrew/bin'}, ...fs({'/opt/homebrew/bin/codex': ''})});
  assert.deepEqual(r, {kind: 'exe', file: '/opt/homebrew/bin/codex'});
  assert.deepEqual(invocation(r, ['--version']), {command: '/opt/homebrew/bin/codex', args: ['--version'], shell: false});
});

test('見つからなければ null', () => {
  assert.equal(resolveCodex({platform: 'win32', env: {PATH: 'C:\\bin'}, ...fs({})}), null);
  assert.equal(resolveCodex({platform: 'linux', env: {CODEX_PATH: '/nope'}, ...fs({})}), null);
});

test('exec の引数: 空白を含むパスも1つの引数のまま、プロンプトは標準入力（-）', () => {
  const a = execArgs('C:\\Temp\\mv codex', {profile: 'azure-review', effort: 'medium'}, {schema: 'C:\\a b\\s.json', images: ['C:\\x y\\i.jpg']});
  assert.deepEqual(a, ['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-C', 'C:\\Temp\\mv codex', '-p', 'azure-review',
    '-c', 'model_reasoning_effort="medium"', '--output-schema', 'C:\\a b\\s.json', '-i', 'C:\\x y\\i.jpg', '-']);
});
