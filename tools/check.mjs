// 描画した動画の機械点検と、シーンごとの一覧画像（人と Codex が見る）。
// 使い方: node tools/mv.mjs check <video_id>
// 点検: 映像・音声の形式、尺と manifest の差、最後の字幕が尺を超えないこと、字幕の表示時間が短すぎないこと。
// 一覧画像: 各シーンの「完成状態」（最後の文が出ているところ）を 4 列に並べる。
import {copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ffmpegPaths, run, sha256File} from './lib/common.mjs';
import {paths, recordStage, status} from './lib/video.mjs';

export function probe(file) {
  const {ffprobe} = ffmpegPaths();
  const r = run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,sample_rate', '-of', 'json', file]);
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  return {duration: Number(j.format.duration), v, a};
}

/**
 * 各文の終わりの画面を steps/ に書き出し、一覧（sheet）を作る。offsetSec は動画の先頭が manifest の何秒目か（試作用）。
 * 戻り値: {index: 番号表の行}
 */
export function stepFrames(video, m, scenes, stepsDir, sheet, offsetSec = 0) {
  const {ffmpeg} = ffmpegPaths();
  const fps = m.video.fps;
  rmSync(stepsDir, {recursive: true, force: true});
  mkdirSync(stepsDir, {recursive: true});
  const index = [], files = [];
  let k = 0;
  for (const s of scenes) {
    s.segments.forEach((g, j) => {
      const endLocal = j + 1 < s.segments.length ? s.segments[j + 1].startFrame - 2 : s.durationFrames - Math.round(fps * 0.4);
      const t = (s.startFrame + endLocal) / fps - offsetSec;
      const name = `${String(++k).padStart(3, '0')}_${s.id}_${g.id}.jpg`;
      run(ffmpeg, ['-y', '-loglevel', 'error', '-ss', Math.max(0, t).toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '3', join(stepsDir, name)]);
      files.push(name);
      index.push(`| ${k} | ${s.id} | ${g.id} | ${(g.show ?? []).join(', ') || '-'} | ${g.subtitle.replace(/\|/g, '/')} |`);
    });
  }
  const tmp = `${stepsDir}.tmp`;
  rmSync(tmp, {recursive: true, force: true});
  mkdirSync(tmp, {recursive: true});
  files.forEach((f, i) => copyFileSync(join(stepsDir, f), join(tmp, `s${String(i + 1).padStart(3, '0')}.jpg`)));
  run(ffmpeg, ['-y', '-loglevel', 'error', '-framerate', '1', '-start_number', '1', '-i', join(tmp, 's%03d.jpg'),
    '-vf', `scale=480:-2,tile=4x${Math.ceil(k / 4)}:padding=6:color=white`, '-frames:v', '1', '-q:v', '4', sheet]);
  rmSync(tmp, {recursive: true, force: true});
  return {index};
}

export async function main([id]) {
  const p = paths(id);
  const st = status(id);
  if (st.stages.render !== 'done') throw new Error('描画（render）が済んでいない、または古くなっています');
  const m = JSON.parse(readFileSync(p.renderManifest, 'utf8'));
  const fps = m.video.fps;
  const info = probe(p.video1080);
  const problems = [], notes = [];
  if (info.v?.codec_name !== 'h264') problems.push(`映像が H.264 ではありません（${info.v?.codec_name}）`);
  if (!info.a) problems.push('音声がありません');
  const expect = m.video.durationFrames / fps;
  if (Math.abs(info.duration - expect) > 0.5) problems.push(`尺 ${info.duration.toFixed(2)}秒 と manifest ${expect.toFixed(2)}秒 の差が 0.5 秒を超えます`);
  let lastEnd = 0, short = [];
  for (const sc of m.scenes) for (const sg of sc.segments) {
    const end = (sc.startFrame + sg.startFrame + sg.durationFrames) / fps;
    lastEnd = Math.max(lastEnd, end);
    const sec = sg.durationFrames / fps, chars = sg.subtitle.length;
    if (chars / sec > 12) short.push(`${sg.id}（${chars}字を${sec.toFixed(1)}秒）`);
  }
  if (lastEnd > info.duration + 0.05) problems.push(`最後の字幕（${lastEnd.toFixed(2)}秒）が動画の尺を超えます`);
  if (short.length) notes.push(`字幕が速すぎる文（1秒12字超）: ${short.join('、')}`);
  const long = m.scenes.flatMap((s) => s.segments).filter((g) => g.subtitle.length > 60).map((g) => g.id);
  if (long.length) notes.push(`字幕が60字を超える文（3行になりやすい）: ${long.join('、')}`);

  // 一覧画像
  const lintItems = (await import('./lint.mjs')).main([id], {quietFail: true});
  const {ffmpeg} = ffmpegPaths();
  const tmp = join(p.out, 'frames');
  rmSync(tmp, {recursive: true, force: true});
  mkdirSync(tmp, {recursive: true});
  m.scenes.forEach((s, i) => {
    const t = (s.startFrame + s.durationFrames - Math.round(fps * 0.4)) / fps;
    run(ffmpeg, ['-y', '-loglevel', 'error', '-ss', t.toFixed(3), '-i', p.video1080, '-frames:v', '1', '-vf', 'scale=640:-2', join(tmp, `${String(i).padStart(3, '0')}.png`)]);
  });
  const cols = 4, rows = Math.ceil(m.scenes.length / cols);
  run(ffmpeg, ['-y', '-loglevel', 'error', '-framerate', '1', '-i', join(tmp, '%03d.png'), '-vf', `tile=${cols}x${rows}:padding=8:color=white`, '-frames:v', '1', '-q:v', '3', p.sheet]);

  // 段階表示の途中：各文の終わり（次の文で新しい要素が出る直前）の画面。完成状態では隠れる重なり・はみ出しを見るため
  const {index: stepIndex} = stepFrames(p.video1080, m, m.scenes, join(p.out, 'steps'), join(p.out, 'sheet-steps.jpg'));

  const mmss = (t) => `${Math.floor(t / 60)}分${String(Math.round(t % 60)).padStart(2, '0')}秒`;
  const md = [`# 点検: ${id}`, '', `- 尺: ${mmss(info.duration)}（${info.duration.toFixed(2)}秒、manifest との差 ${(info.duration - expect).toFixed(2)}秒）`,
    `- 形式: ${info.v?.codec_name} ${info.v?.width}x${info.v?.height} / ${info.a?.codec_name ?? '音声なし'}`,
    `- シーン ${m.scenes.length} / 文 ${m.scenes.reduce((n, s) => n + s.segments.length, 0)}`,
    `- 一覧画像: out/sheet.jpg（各シーンの完成状態、左上から右へ）`,
    `- 途中段階: out/sheet-steps.jpg と out/steps/（各文の終わりの画面。番号は下の表）`, '',
    problems.length ? `## 問題（直すまで先へ進めない）\n\n${problems.map((x) => `- ${x}`).join('\n')}` : '## 問題\n\nなし',
    '', notes.length ? `## 気づき（人が判断）\n\n${notes.map((x) => `- ${x}`).join('\n')}` : '', '',
    lintItems.length ? `## 入力点検の注意（文字幅は見積もり）\n\n${lintItems.map((x) => `- [${x.scene}] ${x.where}: ${x.msg}`).join('\n')}` : '', '',
    '## 自動で確かめたこと・確かめていないこと', '',
    '- 自動: 形式・尺・音声の有無・字幕の速さと長さ。図の型のうち build / map / flow は、文字が枠に収まるか・数の上限を描画前と描画時に確認（収まらなければ描画が止まる）。',
    '- 自動では見ていない: 要素どうしの接触・重なり（矢印と文字、囲みと隣の箱など）、compare / doc / code / tree など自動で収めない型の文字、画像の上の文字、色の見やすさ。',
    '- 自動の点検が通っても、見やすさの保証ではありません。', '',
    '## 人が確認すること', '',
    '- out/sheet-steps.jpg で、途中段階を含めて文字のはみ出し・重なり・画面外がないか（特に自動では見ていない型）',
    '- 音声付きで最初から最後まで通して見る（読み間違い・間・音切れ・画面と話の対応）',
    '- 文字の詰まり、強調の多さ、左の色線カードのような装飾がないか', '',
    '## 途中段階の番号', '', '| No. | シーン | 文 | この文で出す要素 | 字幕 |', '| --- | --- | --- | --- | --- |', ...stepIndex];
  writeFileSync(p.check, md.join('\n') + '\n');
  rmSync(tmp, {recursive: true, force: true});
  if (problems.length) {
    console.log(md.join('\n'));
    throw new Error('点検で問題が見つかりました');
  }
  recordStage(id, 'check', {video: await sha256File(p.video1080), duration: info.duration});
  console.log(`点検 OK: ${p.check} / ${p.sheet}${notes.length ? `\n${notes.join('\n')}` : ''}`);
}
