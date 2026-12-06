// Codex CLI の呼び出し（レビューと画像生成で共通）。
// プロンプトは標準入力で渡す（Windows のコマンドライン長の上限を避ける）。作業フォルダは毎回空の一時フォルダ、サンドボックスは read-only。
//
// 実行ファイルの選び方（どの OS でも、できるだけシェルを通さずに起動する）:
//  1. 環境変数 CODEX_PATH、または providers.yaml の codex_path（明示）
//  2. PATH を前から順に探す。Windows では codex.exe（デスクトップ版付属・単体版）→ codex.cmd（npm -g の入口）の順。
//     codex.cmd は中身が「node <...>\@openai\codex\bin\codex.js」なので、その js を Node で直接起動する（シェル不要）。
//     js が見つからない .cmd だけは cmd.exe 経由になるため、引数を cmd の規則で安全に囲む。
//  macOS / Linux は従来どおり PATH 上の codex をそのまま起動する。
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {providers} from './common.mjs';

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };

/**
 * Codex の実行ファイルを決める（純粋関数: テストでは platform・env・fs を差し替える）。
 * 戻り値: {kind: 'exe' | 'node' | 'cmd', file, script?} / 見つからなければ null
 */
export function resolveCodex({platform = process.platform, env = process.env, explicit = null, exists = isFile, read = (f) => readFileSync(f, 'utf8')} = {}) {
  const win = platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const classify = (file) => {
    const ext = P.extname(file).toLowerCase();
    if (win && (ext === '.cmd' || ext === '.bat')) {
      const script = shimTarget(file, {P, exists, read});
      return script ? {kind: 'node', file, script} : {kind: 'cmd', file};
    }
    return {kind: 'exe', file};
  };
  const want = explicit || env.CODEX_PATH;
  if (want) {
    const f = want.replace(/^"(.*)"$/, '$1');
    if (!exists(f)) return null;
    return classify(f);
  }
  const dirs = (env.PATH ?? env.Path ?? '').split(win ? ';' : ':').map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  const names = win ? ['codex.exe', 'codex.cmd', 'codex.bat'] : ['codex'];
  // Windows は「先に見つかった PATH の場所」を優先し、同じ場所では .exe を先にする
  for (const d of dirs) for (const n of names) { const f = P.join(d, n); if (exists(f)) return classify(f); }
  return null;
}

/** npm の .cmd 入口から、実際に動かす js を探す（中身の記述 → 決まった置き場所の順） */
function shimTarget(cmdFile, {P, exists, read}) {
  const dir = P.dirname(cmdFile);
  try {
    const m = read(cmdFile).match(/"%(?:~dp0|dp0)%\\?([^"]+?\.(?:js|mjs|cjs))"/i);
    if (m) { const f = P.join(dir, m[1]); if (exists(f)) return f; }
  } catch { /* 読めなければ次へ */ }
  const f = P.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  return exists(f) ? f : null;
}

// cmd.exe に渡す引数の囲み方（cross-spawn と同じ規則。.cmd の中で %* 展開されるため ^ を二重にする）
const META = /([()\][%!^"`<>&|;, *?])/g;
export function cmdQuote(arg) {
  let s = String(arg).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  s = `"${s}"`;
  return s.replace(META, '^$1').replace(META, '^$1');
}

/** 起動の形（command, args, shell）を作る。テストでは実行せずにこれを確かめる */
export function invocation(resolved, args, {nodePath = process.execPath} = {}) {
  if (!resolved) throw new Error('Codex CLI が見つかりません');
  if (resolved.kind === 'node') return {command: nodePath, args: [resolved.script, ...args], shell: false};
  if (resolved.kind === 'exe') return {command: resolved.file, args: [...args], shell: false};
  // js の分からない .cmd: cmd.exe /d /s /c "<file> <args>"（引数はすべて cmdQuote 済み）
  // 実行ファイルのパスは素直に "" で囲む（空白・括弧は囲めば安全。" % ! ^ を含むパスは扱わない）
  if (/["%!^]/.test(resolved.file)) throw new Error(`Codex のパスに使えない文字があります: ${resolved.file}（CODEX_PATH で別の場所を指定してください）`);
  const line = [`"${resolved.file}"`, ...args.map(cmdQuote)].join(' ');
  return {command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], shell: false, windowsVerbatimArguments: true};
}

function codexInvocation(args) {
  let explicit = null;
  try { explicit = providers().codex_path ?? null; } catch { /* 設定が無い */ }
  return invocation(resolveCodex({explicit}), args);
}

function runCodex(args, opts) {
  const inv = codexInvocation(args);
  return spawnSync(inv.command, inv.args, {shell: false, windowsHide: true, windowsVerbatimArguments: !!inv.windowsVerbatimArguments, ...opts});
}

export function codexLocation() {
  let explicit = null;
  try { explicit = providers().codex_path ?? null; } catch { /* 設定が無い */ }
  return resolveCodex({explicit});
}

export function codexVersion() {
  try {
    const r = runCodex(['--version'], {encoding: 'utf8', timeout: 30e3});
    return r.status === 0 ? r.stdout.trim() : null;
  } catch { return null; }
}

/** exec に渡す引数（シェルを通さないので、そのままの文字列で渡す） */
export function execArgs(work, cfg = {}, {schema, outFile, images = []} = {}) {
  const args = ['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-C', work];
  if (cfg.profile) args.push('-p', cfg.profile);
  if (cfg.model) args.push('-m', cfg.model);
  if (cfg.effort) args.push('-c', `model_reasoning_effort="${cfg.effort}"`);
  if (schema) args.push('--output-schema', schema);
  if (outFile) args.push('-o', outFile);
  for (const i of images) args.push('-i', i);
  args.push('-');
  return args;
}

/**
 * cfg: providers.yaml の review / image（profile, model, effort, timeout_sec）
 * 戻り値: {ok, last, usage, stdout, stderr, workDir}
 */
export function codexExec(prompt, cfg = {}, {schema, outFile, images = [], keepWork = false} = {}) {
  const work = mkdtempSync(path.join(tmpdir(), 'mv-codex-'));
  let r;
  try {
    r = runCodex(execArgs(work, cfg, {schema, outFile, images}), {
      input: prompt, encoding: 'utf8', maxBuffer: 1 << 28, timeout: (cfg.timeout_sec ?? 900) * 1000,
    });
  } catch (e) {
    r = {status: null, error: e, stdout: '', stderr: e.message};
  }
  let usage = null, last = null, model = cfg.model ?? null;
  for (const line of (r.stdout ?? '').split('\n')) {
    try {
      const d = JSON.parse(line);
      if (d.type === 'turn.completed' && d.usage) usage = d.usage;
      if (d.type === 'item.completed' && d.item?.type === 'agent_message') last = d.item.text;
      if (d.model) model = d.model;
    } catch { /* JSON 以外の行 */ }
  }
  if (!keepWork) rmSync(work, {recursive: true, force: true});
  return {ok: r.status === 0 && !r.error, timedOut: r.error?.code === 'ETIMEDOUT', last, usage, model, stdout: r.stdout, stderr: r.stderr ?? r.error?.message, workDir: work};
}

