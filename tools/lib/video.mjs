// 1本の動画のファイル構成と、工程ごとの「入力の指紋」。
// state.json に各工程の入力・出力のハッシュを記録し、今のファイルと比べて「古くなった工程」を判定する。
// 台本を直せば音声以降が、音声を作り直せば描画以降が、自動的に「やり直しが必要」になる。
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import YAML from 'yaml';
import {ENGINE, ROOT, jstIso, readJson, sha256, sha256FileSync, videoDir, writeJson} from './common.mjs';

export function paths(id) {
  const d = videoDir(id);
  return {
    dir: d,
    scenes: join(d, 'scenes.yaml'),
    meta: join(d, 'meta.yaml'),
    reading: join(d, 'reading.csv'),
    script: join(d, 'script.md'),
    manifest: join(d, 'manifest.json'),
    audio: join(d, 'audio'),
    images: join(d, 'images'),
    imagesJson: join(d, 'images', 'images.json'),
    out: join(d, 'out'),
    video1080: join(d, 'out', `${id}.mp4`),
    renderManifest: join(d, 'out', 'render-manifest.json'),
    renderRecord: join(d, 'out', 'render-record.json'),
    sheet: join(d, 'out', 'sheet.jpg'),
    check: join(d, 'out', 'check.md'),
    publish: join(d, 'out', 'publish'),
    reviews: join(d, 'reviews'),
    zh: join(d, 'zh-CN.json'),
    state: join(d, 'state.json'),
  };
}

export const loadScenes = (id) => YAML.parse(readFileSync(paths(id).scenes, 'utf8'));
export const loadMeta = (id) => YAML.parse(readFileSync(paths(id).meta, 'utf8'));

const fileHash = (p) => (existsSync(p) ? sha256FileSync(p) : null);

/** 描画アプリのコード（src の tsx）とテーマのハッシュ。見た目が変わったら描画をやり直す */
export function engineHash(themeName, engineDir = ENGINE) {
  // 型のコード（.tsx）、共有の処理（layout.mjs など）、人型の比率（sil.json）、書き出し方式（render.mjs）。
  // 動画ごとに置く manifest.json・theme.json・theme.css は除く
  const PER_VIDEO = new Set(['manifest.json', 'theme.json', 'theme.css']);
  const parts = readdirSync(join(engineDir, 'src')).filter((f) => /\.(tsx|ts|mjs|js|json)$/.test(f) && !PER_VIDEO.has(f)).sort()
    .flatMap((f) => [Buffer.from(`\0${f}\0`), readFileSync(join(engineDir, 'src', f))]);
  parts.push(readFileSync(join(engineDir, 'render.mjs')));
  parts.push(readFileSync(join(ROOT, 'themes', `${themeName}.json`)));
  return sha256(Buffer.concat(parts));
}

/** manifest が参照する音声・画像の実ファイルの指紋。差し替え・削除で描画以降をやり直しにする */
export function assetsHash(id) {
  const p = paths(id);
  if (!existsSync(p.manifest)) return null;
  const m = JSON.parse(readFileSync(p.manifest, 'utf8'));
  const refs = new Set();
  for (const sc of m.scenes ?? []) {
    for (const g of sc.segments ?? []) if (g.audio) refs.add(join(p.dir, g.audio));
    for (const i of Object.values(sc.imageInfo ?? {})) refs.add(join(p.images, 'approved', i.src.split('/').pop()));
  }
  return sha256([...refs].sort().map((f) => `${f.slice(p.dir.length)}=${fileHash(f) ?? 'missing'}`).join('\n'));
}

/** 今のファイルから計算した、各工程の入力の指紋 */
export function currentInputs(id) {
  const p = paths(id);
  const scenesH = fileHash(p.scenes);
  const sc = scenesH ? loadScenes(id) : null;
  return {
    script: sha256([scenesH, fileHash(p.reading)].join(':')),
    meta: fileHash(p.meta),
    images: fileHash(p.imagesJson),
    manifest: fileHash(p.manifest),
    assets: assetsHash(id),
    engine: sc ? engineHash(sc.theme ?? 'standard') : null,
    video: fileHash(p.video1080),
  };
}

export const loadState = (id) => readJson(paths(id).state, {stages: {}, approvals: {}, bundle_rev: 0});
export const saveState = (id, s) => writeJson(paths(id).state, s);

export function recordStage(id, stage, data) {
  const s = loadState(id);
  s.stages[stage] = {...data, at: jstIso()};
  saveState(id, s);
}

/** 工程ごとの状態。done / stale（入力が変わった）/ missing */
export function status(id) {
  const s = loadState(id), cur = currentInputs(id);
  const st = (name, ok) => (!s.stages[name] ? 'missing' : ok ? 'done' : 'stale');
  const a = s.stages.audio, r = s.stages.render, c = s.stages.check;
  const out = {
    audio: st('audio', a && a.script === cur.script && a.images === cur.images && a.manifest === cur.manifest && a.assets === cur.assets),
    render: st('render', r && r.manifest === cur.manifest && r.assets === cur.assets && r.engine === cur.engine && r.video === cur.video),
    check: st('check', c && c.video === cur.video),
  };
  if (out.audio !== 'done') { if (out.render === 'done') out.render = 'stale'; }
  if (out.render !== 'done') { if (out.check === 'done') out.check = 'stale'; }
  const ap = s.approvals ?? {};
  const approvals = {
    script: ap.script ? (ap.script.hash === cur.script ? 'valid' : 'invalid') : 'none',
    final: ap.final ? (ap.final.hash === cur.video && ap.final.script === cur.script ? 'valid' : 'invalid') : 'none',
  };
  return {stages: out, approvals, inputs: cur};
}

/** 人の承認を記録する。承認したときの対象のハッシュを残すので、あとで中身が変われば無効になる */
export function approve(id, what, by) {
  const s = loadState(id), cur = currentInputs(id);
  if (what === 'script') s.approvals.script = {hash: cur.script, by, at: jstIso()};
  else if (what === 'final') {
    const st = status(id);
    if (st.stages.check !== 'done') throw new Error('点検（check）が済んでいない、または古いので完成の承認はできません');
    s.approvals.final = {hash: cur.video, script: cur.script, by, at: jstIso()};
  } else throw new Error(`承認の種類が不正です: ${what}（script / final）`);
  saveState(id, s);
}
