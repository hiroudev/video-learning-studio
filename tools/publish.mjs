// 公開用バンドル（成果物ルール v1.1）を out/publish/ に書き出す。
// 使い方: node tools/mv.mjs publish <video_id>
// 条件: 台本の承認と完成の承認が、今のファイルに対して有効であること。検証を1つでも外れたら作らない。
// 中国語訳（zh-CN.json）は reviewed: true のときだけ入れる（未確認の訳は下書きとして videos/<id>/zh-CN.json に残す）。
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ffmpegPaths, ID_RE, jstIso, readJson, run, sha256File, writeJson} from './lib/common.mjs';
import {loadMeta, loadState, paths, saveState, status} from './lib/video.mjs';
import {probe} from './check.mjs';
import {schemaErrors} from './lib/schema.mjs';

const KANA = /[぀-ヿ]/;
const TRAD = /[這們說個會與為時開發]/;
const clean = (s) => typeof s === 'string' && s === s.trim() && !/<[a-z/][^>]*>/i.test(s);

function chaptersOf(m) {
  const ch = [];
  for (const sc of m.scenes) if (sc.chapter) ch.push({id: sc.chapter_id ?? `ch-${sc.id}`, start_scene: sc.id, title: sc.chapter});
  if (!ch.length || ch[0].start_scene !== m.scenes[0].id) ch.unshift({id: 'opening', start_scene: m.scenes[0].id, title: 'はじめに'});
  return ch;
}

function validate(meta, m, files, dir, id, record) {
  const e = [...schemaErrors('publish', meta)];
  const req = ['schema_version', 'video_id', 'build_id', 'bundle_rev', 'published_at', 'project', 'series', 'title', 'subtitle', 'audience', 'summary', 'authors',
    'language', 'duration_sec', 'subtitle_kind', 'notices', 'sources', 'chapters', 'files', 'translations'];
  for (const k of req) if (!(k in meta)) e.push(`publish.json に ${k} がありません`);
  for (const k of Object.keys(meta)) if (!req.includes(k)) e.push(`publish.json に仕様外の項目 ${k} があります`);
  if (meta.video_id !== id || m.video.id !== id) e.push('video_id が manifest・フォルダ名と一致しません');
  if (meta.build_id !== record.build_id) e.push('build_id が render-record.json と一致しません');
  if (!ID_RE.test(meta.project?.id ?? '')) e.push('project.id が不正です');
  if (meta.series && (!ID_RE.test(meta.series.id ?? '') || !(Number.isInteger(meta.series.episode) && meta.series.episode >= 1))) e.push('series が不正です');
  for (const k of ['title', 'audience', 'summary']) if (!meta[k] || !clean(meta[k])) e.push(`${k} が空、または前後の空白・HTML を含みます`);
  if (meta.summary && meta.summary.length > 200) e.push('summary が200字を超えます');
  if (!Array.isArray(meta.authors) || !meta.authors.length || meta.authors.some((a) => !a.name?.trim())) e.push('authors（作成者名）が必要です');
  const ids = meta.chapters.map((c) => c.id), order = m.scenes.map((s) => s.id);
  if (new Set(ids).size !== ids.length || ids.some((x) => !ID_RE.test(x))) e.push('章 ID が重複・不正です');
  const idx = meta.chapters.map((c) => order.indexOf(c.start_scene));
  if (idx[0] !== 0 || idx.some((x, i) => x < 0 || (i && x <= idx[i - 1]))) e.push('章が先頭シーンから始まっていない、または順序が不正です');
  const names = readdirSync(dir).filter((f) => f !== 'publish.json').sort();
  if (JSON.stringify(names) !== JSON.stringify(Object.keys(files).sort())) e.push('files とバンドルの中身が一致しません');
  const sids = new Set(), gids = new Set();
  for (const sc of m.scenes) {
    if (!ID_RE.test(sc.id) || sids.has(sc.id)) e.push(`シーン ID ${sc.id} が不正・重複`); sids.add(sc.id);
    for (const g of sc.segments) {
      if (!ID_RE.test(g.id) || gids.has(g.id)) e.push(`segment ID ${g.id} が不正・重複`); gids.add(g.id);
      if (!g.transcript?.trim()) e.push(`segment ${g.id} に transcript がありません`);
    }
  }
  const text = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  if (/\/Users\/|[A-Z]:\\\\Users\\\\|\/home\//.test(text)) e.push('バンドルに個人の PC のパスが含まれています');
  return e;
}

function zhProblems(zh, meta, m) {
  const e = [...schemaErrors('zh-CN', zh)];
  if (e.length) return e;
  if (zh.video_id !== meta.video_id || zh.source_build_id !== meta.build_id) e.push('zh-CN.json の video_id / source_build_id が一致しません（訳し直しが必要）');
  const segs = m.scenes.flatMap((s) => s.segments);
  if (Object.keys(zh.segments ?? {}).sort().join() !== segs.map((g) => g.id).sort().join()) e.push('zh-CN.json の segments が manifest と一致しません');
  for (const g of segs) if (zh.segments?.[g.id]?.ja !== g.transcript) e.push(`zh-CN.json ${g.id} の ja が transcript と違います`);
  for (const k of ['title', 'audience', 'summary']) if (zh[k]?.ja !== meta[k]) e.push(`zh-CN.json ${k}.ja が publish.json と違います`);
  if ((zh.subtitle?.ja ?? null) !== meta.subtitle) e.push('zh-CN.json subtitle.ja が publish.json と違います');
  if (JSON.stringify((zh.notices ?? []).map((n) => n.ja)) !== JSON.stringify(meta.notices)) e.push('zh-CN.json notices の ja が publish.json と違います');
  const chs = meta.chapters;
  if (Object.keys(zh.chapters ?? {}).sort().join() !== chs.map((c) => c.id).sort().join()) e.push('zh-CN.json の chapters が章と一致しません');
  for (const c of chs) if (zh.chapters?.[c.id]?.ja !== c.title) e.push(`zh-CN.json 章 ${c.id} の ja が章名と違います`);
  const all = JSON.stringify([zh.title, zh.subtitle, zh.audience, zh.summary, ...zh.notices, ...Object.values(zh.chapters), ...Object.values(zh.segments)].map((x) => x?.zh));
  if (KANA.test(all)) e.push('zh-CN.json にかなが残っています');
  if (TRAD.test(all)) e.push('zh-CN.json に繁体字が含まれています');
  return e;
}

export async function main([id], opt) {
  const p = paths(id);
  const st = status(id);
  if (st.stages.check !== 'done') throw new Error('点検（check）が済んでいない、または古くなっています');
  if (st.approvals.script !== 'valid') throw new Error('台本の承認がありません、または承認後に台本が変わりました（approve script）');
  if (st.approvals.final !== 'valid') throw new Error('完成動画の承認がありません、または承認後に動画が変わりました（approve final）');
  const record = readJson(p.renderRecord);
  if ((await sha256File(p.video1080)) !== record.video_1080p_sha256) throw new Error('1080p 動画のハッシュが render-record.json と違います。描画し直してください');
  if ((await sha256File(p.renderManifest)) !== record.manifest_sha256) throw new Error('render-manifest.json のハッシュが記録と違います');
  const m = JSON.parse(readFileSync(p.renderManifest, 'utf8'));
  const src = loadMeta(id);

  const tmp = `${p.publish}.tmp`;
  rmSync(tmp, {recursive: true, force: true});
  mkdirSync(tmp, {recursive: true});
  const {ffmpeg} = ffmpegPaths();
  console.log('720p に変換しています…');
  run(ffmpeg, ['-y', '-loglevel', 'error', '-i', p.video1080, '-vf', 'scale=1280:720:flags=lanczos', '-r', String(m.video.fps),
    '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'medium',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', join(tmp, 'video.mp4')]);
  const s1 = m.scenes[0];
  const posterT = (s1.startFrame + s1.durationFrames - Math.round(m.video.fps * 0.4)) / m.video.fps;
  run(ffmpeg, ['-y', '-loglevel', 'error', '-ss', posterT.toFixed(3), '-i', p.video1080, '-frames:v', '1', '-vf', 'scale=1280:720', '-q:v', '3', join(tmp, 'poster.jpg')]);
  copyFileSync(p.renderManifest, join(tmp, 'manifest.json'));

  const state = loadState(id);
  const prev = readJson(join(p.publish, 'publish.json'), null);
  const bundleRev = Math.max(state.bundle_rev ?? 0, prev?.bundle_rev ?? 0) + 1;
  const meta = {
    schema_version: 1, video_id: id, build_id: record.build_id, bundle_rev: bundleRev, published_at: jstIso(),
    project: src.project, series: src.series ?? null, title: src.title, subtitle: src.subtitle ?? null, audience: src.audience,
    summary: src.summary, authors: src.authors, language: 'ja',
    duration_sec: Math.round((m.video.durationFrames / m.video.fps) * 100) / 100, subtitle_kind: 'speech',
    notices: src.notices ?? [], sources: (src.sources ?? []).map((s) => ({title: s.title, url: s.url ?? null, date: s.date ?? null})),
    chapters: chaptersOf(m), files: {}, translations: [],
  };
  // 中国語訳: 人が確認済み（reviewed: true）で、今の版と合っているときだけ入れる
  if (existsSync(p.zh)) {
    const zh = JSON.parse(readFileSync(p.zh, 'utf8'));
    const zp = zhProblems(zh, meta, m);
    if (zh.reviewed !== true) console.log('中国語訳は未確認（reviewed: false）なので、このバンドルには入れません');
    else if (zp.length) console.log(`中国語訳を入れません:\n- ${zp.join('\n- ')}`);
    else { copyFileSync(p.zh, join(tmp, 'zh-CN.json')); meta.translations = ['zh-CN']; }
  }
  for (const f of readdirSync(tmp)) {
    const fp = join(tmp, f);
    meta.files[f] = {sha256: await sha256File(fp), bytes: statSync(fp).size};
  }
  const pv = probe(join(tmp, 'video.mp4'));
  Object.assign(meta.files['video.mp4'], {duration_sec: Math.round(pv.duration * 100) / 100, width: pv.v.width, height: pv.v.height});
  const errs = validate(meta, m, meta.files, tmp, id, record);
  if (pv.v.width !== 1280 || pv.v.height !== 720 || pv.v.codec_name !== 'h264' || pv.a?.codec_name !== 'aac') errs.push('video.mp4 が 1280x720 / H.264 / AAC ではありません');
  if (Math.abs(pv.duration - meta.duration_sec) > 0.5) errs.push('video.mp4 の尺と duration_sec の差が 0.5 秒を超えます');
  if (errs.length) {
    rmSync(tmp, {recursive: true, force: true});
    throw new Error(`検証で止めました:\n- ${errs.join('\n- ')}`);
  }
  writeJson(join(tmp, 'publish.json'), meta);
  // 入れ替え（失敗したら元に戻す）
  const old = `${p.publish}.old`;
  rmSync(old, {recursive: true, force: true});
  if (existsSync(p.publish)) renameSync(p.publish, old);
  try { renameSync(tmp, p.publish); } catch (e) { if (existsSync(old)) renameSync(old, p.publish); throw e; }
  rmSync(old, {recursive: true, force: true});
  state.bundle_rev = bundleRev;
  state.stages.publish = {build_id: record.build_id, bundle_rev: bundleRev, at: jstIso()};
  saveState(id, state);
  console.log(JSON.stringify({video: id, build_id: record.build_id, bundle_rev: bundleRev, translations: meta.translations, dir: p.publish}));
}
