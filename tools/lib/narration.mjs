// 音声トラックを manifest から直接組み立てる。
// Revideo の複数ワーカー描画は、区切りの前後で音声が重なって大きくなることがある（0.11.0 で確認）。
// そこで映像だけを Revideo で描き、音声は manifest の時刻どおりに WAV を並べて作り、最後に ffmpeg で合わせる。
// 文どうしは重ならないので、足し合わせずに置くだけでよい（音量も元の WAV のまま）。
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

/** WAV（PCM 16bit）を読む。fmt と data の塊を探す */
export function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('WAV ではありません');
  let fmt = null, data = null;
  for (let o = 12; o + 8 <= buf.length;) {
    const id = buf.toString('ascii', o, o + 4), size = buf.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = {format: buf.readUInt16LE(o + 8), channels: buf.readUInt16LE(o + 10), rate: buf.readUInt32LE(o + 12), bits: buf.readUInt16LE(o + 22)};
    if (id === 'data') data = buf.subarray(o + 8, Math.min(buf.length, o + 8 + size));
    o += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV の fmt / data が見つかりません');
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error(`PCM 16bit 以外の WAV には対応していません（format ${fmt.format}, ${fmt.bits}bit）`);
  return {...fmt, data};
}

export function wavBytes(pcm, {rate, channels}) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/**
 * manifest の各文の音声を、その時刻に置いた1本の WAV を作る。
 * dir: 動画フォルダ（seg.audio は "audio/<hash>.wav"）。range: [開始秒, 終了秒]（試作用。省略時は全編）
 */
export function buildNarration(m, dir, outFile, range = null) {
  const fps = m.video.fps, total = m.video.durationFrames / fps;
  const [from, to] = range ?? [0, total];
  let fmt = null;
  const items = [];
  for (const sc of m.scenes) for (const g of sc.segments) {
    const w = readWav(readFileSync(join(dir, g.audio)));
    fmt ??= w;
    if (w.rate !== fmt.rate || w.channels !== fmt.channels) throw new Error(`音声の形式がそろっていません（${g.id}）`);
    items.push({t: (sc.startFrame + g.startFrame) / fps, pcm: w.data});
  }
  if (!fmt) throw new Error('音声がありません');
  const frame = fmt.channels * 2, at = (sec) => Math.round(sec * fmt.rate) * frame;
  const out = Buffer.alloc(at(to - from));
  for (const it of items) {
    const start = at(it.t - from);
    // 範囲の前から始まる文は途中から、範囲の後ろにはみ出す分は切る
    const src = start < 0 ? it.pcm.subarray(Math.min(it.pcm.length, -start)) : it.pcm;
    const dst = Math.max(0, start);
    if (dst >= out.length) continue;
    src.copy(out, dst, 0, Math.min(src.length, out.length - dst));
  }
  writeFileSync(outFile, wavBytes(out, fmt));
  return {seconds: out.length / frame / fmt.rate, rate: fmt.rate};
}
