// 音声トラックを manifest の時刻どおりに組み立てる（tools/lib/narration.mjs）
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildNarration, readWav, wavBytes} from '../tools/lib/narration.mjs';

const RATE = 1000;
const tone = (n, v) => { const b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(v, i * 2); return b; };

test('各文の音声を、その時刻に置いた1本の WAV にする（範囲指定つき）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mv-narr-'));
  mkdirSync(join(dir, 'audio'));
  writeFileSync(join(dir, 'audio', 'a.wav'), wavBytes(tone(500, 100), {rate: RATE, channels: 1}));
  writeFileSync(join(dir, 'audio', 'b.wav'), wavBytes(tone(300, 200), {rate: RATE, channels: 1}));
  const m = {video: {fps: 10, durationFrames: 30}, scenes: [
    {startFrame: 0, segments: [{id: 'x', startFrame: 2, audio: 'audio/a.wav'}]},
    {startFrame: 15, segments: [{id: 'y', startFrame: 5, audio: 'audio/b.wav'}]},
  ]};
  const out = join(dir, 'n.wav');
  assert.equal(buildNarration(m, dir, out).seconds, 3);
  const w = readWav(readFileSync(out));
  const at = (sec) => w.data.readInt16LE(Math.round(sec * RATE) * 2);
  assert.equal(at(0.1), 0);    // 文の前は無音
  assert.equal(at(0.3), 100);  // x は 0.2 秒から 0.5 秒間
  assert.equal(at(0.8), 0);
  assert.equal(at(2.1), 200);  // y は 2.0 秒から
  // 範囲 [0.5, 2.5]: x は途中から（0.5〜0.7 秒）、y は 1.5 秒から
  const r = join(dir, 'r.wav');
  assert.equal(buildNarration(m, dir, r, [0.5, 2.5]).seconds, 2);
  const w2 = readWav(readFileSync(r));
  const at2 = (sec) => w2.data.readInt16LE(Math.round(sec * RATE) * 2);
  assert.equal(at2(0.1), 100);
  assert.equal(at2(0.3), 0);
  assert.equal(at2(1.6), 200);
});

test('下書き用の時刻表: シーンをコマ単位に丸めて積み上げる（ずれが積もらない）', async () => {
  const {retime} = await import('../tools/render.mjs');
  const scenes = Array.from({length: 30}, (_, i) => ({id: `s${i}`, startFrame: i * 31, durationFrames: 31,
    segments: [{id: `g${i}`, startFrame: 4, durationFrames: 20}]}));
  const d = retime({video: {fps: 30, durationFrames: 930}, scenes}, 10);
  let t = 0;
  for (const sc of d.scenes) { assert.equal(sc.startFrame, t); t += sc.durationFrames; }
  assert.equal(d.video.durationFrames, t);
  assert.equal(d.video.fps, 10);
  // 30 シーン × 1.033 秒 = 31 秒。丸めた合計との差は 1 シーンあたり半コマ以内
  assert.ok(Math.abs(t / 10 - 31) <= 30 * 0.05 + 1e-9);
});
