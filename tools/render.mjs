// manifest.json と選んだ見た目（themes/<名前>.json）で 1080p の mp4 を描画し、レンダリング記録を残す。
// 使い方: node tools/mv.mjs render <video_id> [--trial <開始シーンID> [<終了シーンID>]] [--draft] [--workers N]
//   --trial は試作用（out/<id>-trial.mp4、記録は残さず公開にも使わない）
//   --draft は下書き（1秒10コマで全編を描き、out/draft-steps.jpg を作る。記録は残さず公開にも使わない）
//   --workers は並列で描く数（既定は CPU 数から。1 なら並列にしない）
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {cpus} from 'node:os';
import {ENGINE, ROOT, ffmpegPaths, jstIso, jstStamp, providers, run, runLive, sha256File, writeJson} from './lib/common.mjs';
import {buildNarration} from './lib/narration.mjs';
import {currentInputs, loadScenes, paths, recordStage, status} from './lib/video.mjs';
import {probe, stepFrames} from './check.mjs';

const LOCK = join(ROOT, '.make-video', 'render.lock');

function syncDir(src, dst, keep) {
  mkdirSync(dst, {recursive: true});
  for (const f of keep) if (!existsSync(join(dst, f))) copyFileSync(join(src, f), join(dst, f));
  for (const f of readdirSync(dst)) if (!keep.includes(f)) rmSync(join(dst, f), {recursive: true, force: true});
}

/** 描画アプリに manifest・見た目・音声・画像を置く */
function stage(id, themeName) {
  const p = paths(id);
  const m = JSON.parse(readFileSync(p.manifest, 'utf8'));
  const th = JSON.parse(readFileSync(join(ROOT, 'themes', `${themeName}.json`), 'utf8'));
  writeFileSync(join(ENGINE, 'src', 'manifest.json'), JSON.stringify(m));
  writeFileSync(join(ENGINE, 'src', 'theme.json'), JSON.stringify(th, null, 2));
  writeFileSync(join(ENGINE, 'src', 'theme.css'),
    `@font-face { font-family: "${th.font.family}"; font-weight: 400; src: url("/fonts/${th.font.regular}"); }\n` +
    `@font-face { font-family: "${th.font.family}"; font-weight: 700; src: url("/fonts/${th.font.bold}"); }\n` +
    `@font-face { font-family: "JetBrains Mono"; font-weight: 500; src: url("/fonts/JetBrainsMono_500Medium.ttf"); }\n`);
  const wavs = [...new Set(m.scenes.flatMap((s) => s.segments.map((g) => g.audio.split('/').pop())))];
  syncDir(p.audio, join(ENGINE, 'public', 'audio'), wavs);
  const imgDst = join(ENGINE, 'public', 'images');
  rmSync(imgDst, {recursive: true, force: true});
  const imgs = m.scenes.flatMap((s) => Object.values(s.imageInfo ?? {}).map((i) => i.src.split('/').pop()));
  if (imgs.length) syncDir(join(p.images, 'approved'), join(imgDst, id), [...new Set(imgs)]);
  return m;
}

/**
 * 書き出した動画に映像と音声の両方があり、尺が想定どおりかを確かめる（ライブラリの既定値の変化などで黙って壊れないように）。
 * 外れたら例外。tolerance は秒。
 */
export function verifyOutput(file, expectSec, {width, height, tolerance = 0.5} = {}) {
  const info = probe(file);
  const e = [];
  if (!info.v) e.push('映像のストリームがありません');
  if (!info.a) e.push('音声のストリームがありません');
  if (info.v && width && (info.v.width !== width || info.v.height !== height)) e.push(`解像度が ${info.v.width}x${info.v.height}（想定 ${width}x${height}）`);
  if (!(Math.abs(info.duration - expectSec) <= tolerance)) e.push(`尺が ${info.duration?.toFixed?.(2)}秒（想定 ${expectSec.toFixed(2)}秒）`);
  if (e.length) throw new Error(`書き出した動画に問題があります（${file}）:\n- ${e.join('\n- ')}`);
  return info;
}

/**
 * 並列で描く数。--workers / 環境変数 MV_WORKERS / providers.yaml の render_workers の順に見て、無ければ CPU 数から決める。
 * 1つあたり Chrome と開発サーバを1組立ち上げる（メモリはおよそ 0.5〜1GB ずつ）ので、4 までにする。
 */
export function renderWorkers(opt = {}) {
  const v = Number(opt.workers ?? process.env.MV_WORKERS ?? providers().render_workers);
  if (Number.isInteger(v) && v >= 1) return Math.min(v, 8);
  return Math.max(1, Math.min(4, Math.floor(cpus().length / 3)));
}

/**
 * Revideo で映像を描き、manifest から組み立てた音声を合わせて out に書く（並列描画で音声が崩れないように、音声は常にこちらで作る）。
 * 映像は再符号化しない。合わせた結果を確かめてから out を置き換える（失敗しても前の動画は残る）。途中のファイルは必ず消す。
 */
async function renderTo(out, m, dir, env, range = null) {
  const visual = `${out}.visual.mp4`, wav = `${out}.narration.wav`, tmp = `${out}.tmp.mp4`;
  try {
    await runLive(process.execPath, ['render.mjs', visual, ...(range ? range.map(String) : [])], {cwd: ENGINE, env});
    buildNarration(m, dir, wav, range);
    const {ffmpeg} = ffmpegPaths();
    run(ffmpeg, ['-y', '-loglevel', 'error', '-i', visual, '-i', wav, '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', tmp]);
    const sec = range ? range[1] - range[0] : m.video.durationFrames / m.video.fps;
    verifyOutput(tmp, sec, {width: m.video.width, height: m.video.height});
    renameSync(tmp, out);
  } finally {
    for (const f of [visual, wav, tmp]) rmSync(f, {force: true});
  }
}

/**
 * 下書き用に、manifest の時刻を少ないコマ数（fps）に描き直す。シーンの長さをコマ単位に丸めてから積み上げるので、
 * 映像・音声・途中段階の画像が同じ時刻表を使い、後ろのシーンほどずれていくことがない。
 */
export function retime(m, fps) {
  const k = fps / m.video.fps, r = (f) => Math.round(f * k);
  let start = 0;
  const scenes = m.scenes.map((sc) => {
    const segments = sc.segments.map((g) => ({...g, startFrame: r(g.startFrame), durationFrames: Math.max(1, r(g.durationFrames))}));
    const end = Math.max(...segments.map((g) => g.startFrame + g.durationFrames));
    const d = Math.max(r(sc.durationFrames), end);
    const out = {...sc, startFrame: start, durationFrames: d, segments};
    start += d;
    return out;
  });
  return {...m, video: {...m.video, fps, durationFrames: start}, scenes};
}

function chromePath() {
  const c = providers().chrome;
  return c && c !== 'bundled' ? c : undefined;
}

export async function main([id, ...rest], opt) {
  const p = paths(id);
  const st = status(id);
  if (st.stages.audio !== 'done') throw new Error('音声（audio）が済んでいない、または台本・画像が変わっています。先に audio を実行してください');
  const sc = loadScenes(id);
  (await import('./lint.mjs')).main([id]); // 描画前の入力点検（error があれば止まる）
  const themeName = sc.theme ?? 'standard';
  if (existsSync(LOCK)) throw new Error(`別の描画が実行中です（${LOCK}）。止まっている場合はこのファイルを消してください`);
  mkdirSync(join(ROOT, '.make-video'), {recursive: true});
  writeFileSync(LOCK, `${process.pid} ${jstIso()}`);
  const t0 = Date.now();
  try {
    const m = stage(id, themeName);
    const workers = renderWorkers(opt);
    const env = {...process.env, CHROME_PATH: chromePath() ?? '', MV_WORKERS: String(workers)};
    if (opt.trial) {
      const from = opt.trial === true ? m.scenes[0].id : opt.trial, to = rest[0] ?? from;
      const a = m.scenes.find((s) => s.id === from), b = m.scenes.find((s) => s.id === to);
      if (!a || !b) throw new Error('シーン ID が見つかりません');
      const range = [a.startFrame / m.video.fps, (b.startFrame + b.durationFrames) / m.video.fps];
      const out = join(p.out, `${id}-trial.mp4`);
      await renderTo(out, m, p.dir, env, range);
      // 試作でも、各文の終わりの画面を出す（利用者に見せる前に作成者が確かめる）
      const sel = m.scenes.slice(m.scenes.indexOf(a), m.scenes.indexOf(b) + 1);
      stepFrames(out, m, sel, join(p.out, 'trial-steps'), join(p.out, 'trial-steps.jpg'), range[0]);
      console.log(`試作の途中段階: ${join(p.out, 'trial-steps.jpg')}`);
      console.log(`試作: ${out}（${(range[1] - range[0]).toFixed(1)}秒、${((Date.now() - t0) / 1000).toFixed(0)}秒で描画）`);
      return;
    }
    if (opt.draft) {
      // 下書き: 1秒10コマで描き、各文の終わりの画面を出すだけ（記録は残さず、公開には使えない）。
      // 台本や図を直しながら見た目を確かめるときに使う。動きの滑らかさは本番の render で確かめる
      const out = join(p.out, `${id}-draft.mp4`);
      mkdirSync(p.out, {recursive: true});
      const dm = retime(m, 10);
      writeFileSync(join(ENGINE, 'src', 'manifest.json'), JSON.stringify(dm));
      await renderTo(out, dm, p.dir, env);
      stepFrames(out, dm, dm.scenes, join(p.out, 'draft-steps'), join(p.out, 'draft-steps.jpg'), 0);
      console.log(`下書きの途中段階: ${join(p.out, 'draft-steps.jpg')}`);
      console.log(`下書き: ${out}（1秒10コマ、${workers}並列、${((Date.now() - t0) / 1000).toFixed(0)}秒で描画）`);
      return;
    }
    const buildId = `${jstStamp()}-${id}`;
    mkdirSync(p.out, {recursive: true});
    copyFileSync(p.manifest, p.renderManifest);
    const manifestSha = await sha256File(p.renderManifest);
    await renderTo(p.video1080, m, p.dir, env);
    const videoSha = await sha256File(p.video1080);
    writeJson(p.renderRecord, {build_id: buildId, manifest_sha256: manifestSha, video_1080p: `out/${id}.mp4`, video_1080p_sha256: videoSha, rendered_at: jstIso()});
    const cur = currentInputs(id);
    recordStage(id, 'render', {manifest: cur.manifest, assets: cur.assets, engine: cur.engine, video: videoSha, build_id: buildId, theme: themeName, seconds: Math.round((Date.now() - t0) / 1000)});
    console.log(JSON.stringify({video: id, build_id: buildId, theme: themeName, workers, seconds: Math.round((Date.now() - t0) / 1000)}));
  } finally {
    rmSync(LOCK, {force: true});
  }
}
