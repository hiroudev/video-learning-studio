// scenes.yaml → 文ごとの WAV（AivisSpeech）→ manifest.json と script.md
// - segment ID が無い文には ID を振り、scenes.yaml に書き戻す（既存の ID は変えない。消した ID は使い回さない）
// - transcript = 台本の文（読み置換の前）。narration = 読み上げ用（reading.csv と segment の narration）
// - WAV は「エンジン版 + 話者 + 速度 + 読み上げ文」のハッシュでキャッシュする
import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import YAML from 'yaml';
import {ID_RE, sha256, sha256FileSync, writeAtomic, writeJson} from './lib/common.mjs';
import {ensureEngine, installedEngineVersion, runningVersion, stopEngine, synth, wavSeconds} from './lib/aivis.mjs';
import {currentInputs, loadState, paths, recordStage} from './lib/video.mjs';
import {renderScript} from './script.mjs';

/** segment ID の付与。sN-1, sN-2 … のうち、過去に使った番号（state.used_ids）は避ける */
export function assignIds(id) {
  const p = paths(id);
  const doc = YAML.parseDocument(readFileSync(p.scenes, 'utf8'));
  const st = loadState(id);
  const used = new Set(st.used_ids ?? []);
  const scenes = doc.get('scenes');
  const seenScene = new Set();
  let changed = false;
  for (const sc of scenes.items) {
    const sid = sc.get('id');
    if (!ID_RE.test(sid ?? '')) throw new Error(`シーン ID が不正です: ${sid}`);
    if (seenScene.has(sid)) throw new Error(`シーン ID が重複しています: ${sid}`);
    seenScene.add(sid);
    const segs = sc.get('segments');
    const here = new Set(segs.items.map((s) => s.get('id')).filter(Boolean));
    for (const s of segs.items) {
      if (s.get('id')) continue;
      let n = 1;
      while (here.has(`${sid}-${n}`) || used.has(`${sid}-${n}`)) n++;
      s.set('id', `${sid}-${n}`);
      here.add(`${sid}-${n}`);
      changed = true;
    }
  }
  if (changed) writeAtomic(p.scenes, doc.toString({lineWidth: 0}));
  return changed;
}

function readingTable(file) {
  if (!existsSync(file)) return null;
  const rows = readFileSync(file, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).slice(1)
    .map((l) => l.split(',')).filter((c) => c[0]).map(([k, v]) => [k.trim(), (v ?? '').trim()]);
  rows.sort((a, b) => b[0].length - a[0].length);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const an = (ch) => /[A-Za-z0-9]/.test(ch);
  const re = new RegExp(rows.map(([k]) => (an(k[0]) ? '(?<![A-Za-z0-9])' : '') + esc(k) + (an(k.at(-1)) ? '(?![A-Za-z0-9])' : '')).join('|'), 'g');
  const map = new Map(rows);
  return (t) => t.replace(re, (m) => map.get(m));
}

function imageInfo(id, ids) {
  const p = paths(id);
  if (!ids.length) return null;
  const book = existsSync(p.imagesJson) ? JSON.parse(readFileSync(p.imagesJson, 'utf8')) : {};
  const info = {}, sources = new Set();
  for (const iid of ids) {
    const e = book[iid];
    if (!e) throw new Error(`images.json に画像 ${iid} がありません（images request / ingest / approve）`);
    if (!e.approved || !e.file) throw new Error(`画像 ${iid} はまだ採用されていません（images approve ${id} ${iid} <候補>）`);
    const f = join(p.dir, e.file), b = readFileSync(f);
    if (sha256(b) !== e.sha256) throw new Error(`画像 ${iid} のファイルが採用時と変わっています`);
    if (b.readUInt32BE(12) !== 0x49484452) throw new Error(`画像 ${iid} は PNG ではありません`);
    info[iid] = {src: `/images/${id}/${e.file.split('/').pop()}`, w: b.readUInt32BE(16), h: b.readUInt32BE(20), boxes: e.boxes ?? {}, transparent: !!e.transparent};
    if (e.source !== 'capture') sources.add(e.source_label ?? e.source);
  }
  return {info, credit: sources.size ? `イラスト：生成画像（${[...sources].join('・')}）` : null};
}

export async function main([id]) {
  const p = paths(id);
  if (!existsSync(p.scenes)) throw new Error(`${p.scenes} がありません`);
  assignIds(id);
  const spec = YAML.parse(readFileSync(p.scenes, 'utf8'));
  const reading = readingTable(p.reading);
  const {fps} = spec.video;
  if (spec.video.id !== id) throw new Error(`scenes.yaml の video.id（${spec.video.id}）がフォルダ名（${id}）と違います`);
  mkdirSync(p.audio, {recursive: true});
  const ms2f = (ms) => Math.round((ms / 1000) * fps);
  let engineVersion = null, made = 0, frame = 0;
  const scenes = [];
  const allSegIds = [];
  try {
    for (const sc of spec.scenes) {
      const start = frame;
      let local = ms2f(spec.timing.scene_lead_ms);
      const segs = [];
      for (const [i, sg] of sc.segments.entries()) {
        const narration = sg.narration ?? (reading ? reading(sg.text) : sg.text);
        const keyBase = {s: spec.voice.speaker, v: spec.voice.speed, t: narration};
        // キャッシュの鍵にエンジンの版を含める。動いているエンジンが無ければ導入済みの版を使う
        engineVersion ??= (await runningVersion()) ?? installedEngineVersion();
        if (!engineVersion) throw new Error('AivisSpeech Engine の版が分かりません。setup を実行してください');
        const key = sha256(JSON.stringify({e: engineVersion, ...keyBase})).slice(0, 16);
        const file = `${key}.wav`, path = join(p.audio, file);
        if (!existsSync(path)) {
          const {version} = await ensureEngine();
          if (version !== engineVersion) throw new Error(`エンジンの版が想定（${engineVersion}）と違います: ${version}`);
          writeFileSync(path, await synth(narration, {speaker: spec.voice.speaker, speed: spec.voice.speed}));
          made++;
        }
        const dur = Math.ceil(wavSeconds(readFileSync(path)) * fps);
        segs.push({id: sg.id, startFrame: local, durationFrames: dur, audio: `audio/${file}`,
          transcript: sg.text, subtitle: sg.sub ?? sg.text, narration, show: sg.show ?? []});
        allSegIds.push(sg.id);
        local += dur;
        if (i < sc.segments.length - 1) local += ms2f(sg.pause_after_ms ?? spec.voice.pause_after_ms);
      }
      local += ms2f(spec.timing.scene_tail_ms);
      const {segments, ...rest} = sc;
      const img = imageInfo(id, [sc.image, ...(sc.images ?? [])].filter(Boolean));
      if (img) { rest.imageInfo = img.info; if (img.credit) rest.credit = img.credit; }
      scenes.push({...rest, startFrame: start, durationFrames: local, segments: segs});
      frame += local;
    }
  } finally {
    stopEngine();
  }
  if (new Set(allSegIds).size !== allSegIds.length) throw new Error('segment ID が重複しています');
  const manifest = {video: {...spec.video, durationFrames: frame}, voice: {...spec.voice, engineVersion}, scenes};
  writeJson(p.manifest, manifest);
  writeFileSync(p.script, renderScript(spec, manifest));
  // 使った ID を覚えておき、消した ID を別の文に使い回さない
  const st = loadState(id);
  const used = new Set([...(st.used_ids ?? []), ...allSegIds, ...spec.scenes.map((s) => s.id)]);
  const cur = currentInputs(id);
  recordStage(id, 'audio', {script: cur.script, images: cur.images, manifest: sha256FileSync(p.manifest), assets: currentInputs(id).assets, engine_version: engineVersion});
  const s2 = loadState(id); s2.used_ids = [...used].sort(); writeJson(p.state, s2);
  console.log(JSON.stringify({video: id, generated: made, sentences: allSegIds.length, seconds: +(frame / fps).toFixed(1)}));
}
