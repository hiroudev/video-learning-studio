// 共通部品: パス、設定の読み込み、ハッシュ、子プロセス、時刻。
// Windows と macOS の両方で動くように、パスは path.join、外部コマンドは spawn の引数配列で呼ぶ（シェルを通さない）。
import {createHash} from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {homedir, platform, arch} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ENGINE = join(ROOT, 'engine');
export const IS_WIN = platform() === 'win32';
export const PLATFORM = `${platform()}-${arch()}`;

/** 道具（AivisSpeech Engine など）を置く場所。作業フォルダとは分ける */
export function toolsHome() {
  if (process.env.MV_TOOLS_HOME) return process.env.MV_TOOLS_HOME;
  const base = IS_WIN ? (process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'))
    : platform() === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : (process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'));
  const dir = join(base, 'video-learning-studio');
  // 旧名（learning-video-studio）で導入済みなら、取得し直さずにそのまま移す
  const old = join(base, 'learning-video-studio');
  if (!existsSync(dir) && existsSync(old)) { try { renameSync(old, dir); } catch { return old; } }
  return dir;
}

export const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);
export const readYaml = (p, fallback) => (existsSync(p) ? YAML.parse(readFileSync(p, 'utf8')) : fallback);

/** 途中で止まっても壊れたファイルを残さない書き込み */
export function writeAtomic(p, data) {
  mkdirSync(dirname(p), {recursive: true});
  const tmp = `${p}.tmp-${process.pid}`;
  writeFileSync(tmp, data);
  rmSync(p, {force: true});
  renameSync(tmp, p);
}
export const writeJson = (p, v) => writeAtomic(p, JSON.stringify(v, null, 2) + '\n');

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export function sha256File(p) {
  return new Promise((ok, ng) => {
    const h = createHash('sha256');
    createReadStream(p).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', ng);
  });
}
export const sha256FileSync = (p) => sha256(readFileSync(p));

export const lock = () => readJson(join(ROOT, 'tools.lock.json'));

/** providers.yaml（PCごとの設定）。無ければ例を読んで「未設定」と分かるようにする */
export function providers() {
  const p = join(ROOT, 'config', 'providers.yaml');
  const cfg = readYaml(p, null);
  if (!cfg) return {_missing: true, ...readYaml(join(ROOT, 'config', 'providers.example.yaml'), {})};
  return cfg;
}
export function prices() {
  return readYaml(join(ROOT, 'config', 'prices.yaml'), null) ?? readYaml(join(ROOT, 'config', 'prices.example.yaml'), {});
}

/** ffmpeg / ffprobe の場所。設定 > engine の npm パッケージ（OS 別に入る） */
export function ffmpegPaths() {
  const cfg = providers();
  const req = createRequire(join(ENGINE, 'package.json'));
  const pick = (key, pkg) => {
    if (cfg?.[key] && cfg[key] !== 'auto') return cfg[key];
    try { return req(pkg).path; } catch { return null; }
  };
  return {ffmpeg: pick('ffmpeg', '@ffmpeg-installer/ffmpeg'), ffprobe: pick('ffprobe', '@ffprobe-installer/ffprobe')};
}

/** 子プロセス（シェルなし）。出力を返す */
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {encoding: 'utf8', maxBuffer: 1 << 28, ...opts});
  if (r.error) throw r.error;
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} … が失敗しました (${r.status})\n${(r.stderr || r.stdout || '').slice(-2000)}`);
  }
  return r;
}
export function runLive(cmd, args, opts = {}) {
  return new Promise((ok, ng) => {
    const p = spawn(cmd, args, {stdio: 'inherit', ...opts});
    p.on('error', ng);
    p.on('exit', (code) => (code === 0 ? ok() : ng(new Error(`${cmd} が終了コード ${code} で止まりました`))));
  });
}

/** 日本時間の ISO 文字列（+09:00） */
export function jstIso(d = new Date()) {
  const t = new Date(d.getTime() + 9 * 3600e3).toISOString().replace('Z', '');
  return `${t.slice(0, 19)}+09:00`;
}
export const jstStamp = (d = new Date()) => jstIso(d).slice(0, 19).replace(/[-:]/g, '');

export const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export function videoDir(id) {
  if (!ID_RE.test(id ?? '')) throw new Error(`動画 ID が不正です: ${id}（英小文字・数字・ハイフン）`);
  return join(ROOT, 'videos', id);
}
export function courseDir(id) {
  if (!ID_RE.test(id ?? '')) throw new Error(`シリーズ ID が不正です: ${id}`);
  return join(ROOT, 'courses', id);
}

export function die(msg) {
  console.error(`エラー: ${msg}`);
  process.exit(1);
}

/** 引数: 位置引数と --key value / --flag */
export function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return {pos, opt};
}

/** 個人のパス・ユーザー名を伏せる（レポート用） */
export function mask(s) {
  const home = homedir();
  let out = String(s).split(home).join('~');
  const user = process.env.USERNAME ?? process.env.USER;
  if (user && user.length > 2) out = out.split(user).join('<user>');
  return out;
}
