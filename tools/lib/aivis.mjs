// AivisSpeech Engine の起動・停止・話者モデルの確認。
// 既に同じポートで動いているエンジン（AivisSpeech アプリなど）があれば版を確かめてそれを使い、止めない。
// 自分で起動したものだけを自分で止める。
import {spawn} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {lock, PLATFORM, providers, toolsHome} from './common.mjs';

export function ttsConfig() {
  const t = providers().tts ?? {};
  const url = new URL(t.url ?? 'http://127.0.0.1:10101');
  return {url: url.origin, host: url.hostname, port: Number(url.port || 10101), engineDir: t.engine_dir ?? null};
}

/** setup が入れたエンジンのフォルダ（providers.yaml の tts.engine_dir で上書き可） */
export function engineDir() {
  const c = ttsConfig();
  if (c.engineDir) return c.engineDir;
  const a = lock().aivisspeech_engine;
  const asset = a.assets[PLATFORM];
  if (!asset) return null;
  return join(toolsHome(), 'aivisspeech', a.version, asset.dir);
}
export function engineExe() {
  const dir = engineDir(), asset = lock().aivisspeech_engine.assets[PLATFORM];
  return dir && asset ? join(dir, asset.run) : null;
}
export function installedEngineVersion() {
  const d = engineDir();
  const m = d && join(d, 'engine_manifest.json');
  return m && existsSync(m) ? JSON.parse(readFileSync(m, 'utf8')).version : null;
}

async function get(base, path, ms = 1500) {
  const r = await fetch(`${base}${path}`, {signal: AbortSignal.timeout(ms)});
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
}
export async function runningVersion() {
  try { return await get(ttsConfig().url, '/version'); } catch { return null; }
}

let child = null;
/**
 * エンジンを使える状態にする。戻り値 {version, started}
 * offline: 初回データ（BERT など）がそろったあとは true にして外部へ取りに行かせない
 */
export async function ensureEngine({offline = true, timeoutSec = 900, log = () => {}} = {}) {
  const c = ttsConfig();
  const v = await runningVersion();
  if (v) return {version: v, started: false};
  const exe = engineExe();
  if (!exe || !existsSync(exe)) throw new Error('AivisSpeech Engine が見つかりません。/make-video setup を実行してください');
  const env = {...process.env};
  if (offline) env.HF_HUB_OFFLINE = '1';
  // ループバックだけで待ち受け、Sentry（外部送信）は止める
  child = spawn(exe, ['--host', '127.0.0.1', '--port', String(c.port), '--disable_sentry'], {env, stdio: 'ignore', windowsHide: true});
  child.on('exit', () => { child = null; });
  const t0 = Date.now();
  while ((Date.now() - t0) / 1000 < timeoutSec) {
    const ver = await runningVersion();
    if (ver) { log(`エンジン起動 ${((Date.now() - t0) / 1000).toFixed(0)}秒`); return {version: ver, started: true}; }
    if (!child) throw new Error('AivisSpeech Engine が起動直後に終了しました（初回はネットワークが必要です。setup をやり直してください）');
    await new Promise((r) => setTimeout(r, 1000));
  }
  stopEngine();
  throw new Error(`AivisSpeech Engine が ${timeoutSec} 秒以内に起動しませんでした`);
}
export function stopEngine() {
  if (child) { child.kill(); child = null; }
}

export async function speakers() {
  return get(ttsConfig().url, '/speakers', 10000);
}
export async function hasStyle(styleId) {
  for (const s of await speakers()) if (s.styles.some((st) => st.id === styleId)) return s;
  return null;
}
export async function installedModels() {
  return get(ttsConfig().url, '/aivm_models', 10000);
}

/** 話者モデル（.aivmx）をエンジンに入れる。file は手元のファイル */
export async function installModelFile(file) {
  const fd = new FormData();
  fd.append('file', new Blob([readFileSync(file)]), 'model.aivmx');
  const r = await fetch(`${ttsConfig().url}/aivm_models/install`, {method: 'POST', body: fd, signal: AbortSignal.timeout(600000)});
  if (!r.ok) throw new Error(`モデルのインストールに失敗しました: ${r.status} ${await r.text()}`);
}

async function post(path, q, body) {
  const r = await fetch(`${ttsConfig().url}${path}?${new URLSearchParams(q)}`, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: body === undefined ? '' : JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
  return r;
}
/** 1文を合成して WAV を返す */
export async function synth(text, {speaker, speed = 1}) {
  const q = await (await post('/audio_query', {text, speaker})).json();
  q.speedScale = speed; q.prePhonemeLength = 0.05; q.postPhonemeLength = 0.05;
  return Buffer.from(await (await post('/synthesis', {speaker}, q)).arrayBuffer());
}

export function wavSeconds(buf) {
  let rate = 0, off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') rate = buf.readUInt32LE(off + 16); // byteRate（1秒あたりのバイト数）
    if (id === 'data') return size / rate;
    off += 8 + size + (size % 2);
  }
  throw new Error('WAV の形式が読めません');
}
