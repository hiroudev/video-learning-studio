// 図の文字を枠に収める処理（engine/src/layout.mjs）。描画と描画前の点検の両方が使う
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimateWidth, fitDiagramBox, fitText, rowLayout, tokens, wrapAt, DIM} from '../engine/src/layout.mjs';
import {lintSpec} from '../tools/lint.mjs';

const est = (s, size) => estimateWidth(s, size, true);
const P = new Set(['build', 'map', 'flow', 'compare', 'code', 'key', 'diagram']);

test('数字と単位・英単語は分けない、句読点は行頭に来ない', () => {
  assert.deepEqual(tokens('残高1000円を読む'), ['残', '高', '1000円', 'を', '読', 'む']);
  assert.deepEqual(tokens('HTTP/2 で送る。'), ['HTTP/2', ' ', 'で', '送', 'る。']);
  assert.deepEqual(tokens('（注）です'), ['（注）', 'で', 'す']);
});

test('長い日本語ラベルは改行して枠に収める（例: 二人とも1100円に更新）', () => {
  const D = DIM.build, w = rowLayout(3, {gap: D.gap, maxW: D.maxW, minW: D.minW}).w;
  for (const s of ['最初の残高 1000円', '二人が同じ残高を読む', '二人とも1100円に更新']) {
    const r = fitText(s, {maxW: w - D.pad * 2, maxH: D.h - D.pad, size: D.size, minSize: D.minSize, maxLines: D.maxLines, measure: est});
    assert.ok(r.ok, `${s}: ${r.reason}`);
    for (const l of r.lines) assert.ok(est(l, r.size) <= w - D.pad * 2, `${s} の「${l}」が幅を超える`);
    assert.ok(!r.lines.some((l) => /^[、。）]/.test(l)), '行頭禁則');
    assert.ok(r.lines.join('').replace(/ /g, '') === s.replace(/ /g, ''), '文字を落とさない');
  }
});

test('明示改行を守る', () => {
  const r = wrapAt('Aの読み取り\nBの読み取り', 30, 1000, est);
  assert.deepEqual(r.lines, ['Aの読み取り', 'Bの読み取り']);
});

test('縮めても収まらなければ ok: false と理由（黙って切らない）', () => {
  const r = fitText('とても長い説明文がずっと続いていて三行にも収まらないほどの長さになっているラベル', {maxW: 280, maxH: 108, size: 40, minSize: 28, maxLines: 3, measure: est});
  assert.equal(r.ok, false);
  assert.match(r.reason, /行に収まりません|高さ/);
  const w = fitText('ThreadLocalTransactionSynchronizationManager', {maxW: 280, size: 40, minSize: 28, maxLines: 3, measure: est});
  assert.equal(w.ok, false);
  assert.match(w.reason, /1語が長すぎ/);
});

test('最小文字サイズより小さくはしない', () => {
  const r = fitText('二人とも1100円に更新して残高が合わなくなる', {maxW: 200, maxH: 1000, size: 40, minSize: 30, maxLines: 9, measure: est});
  assert.ok(r.size >= 30);
});

test('画面幅に収まらないノード数を検出する', () => {
  const D = DIM.build;
  assert.equal(rowLayout(4, {gap: D.gap, maxW: D.maxW, minW: D.minW}).ok, true);
  assert.equal(rowLayout(8, {gap: D.gap, maxW: D.maxW, minW: D.minW}).ok, false);
});

test('入力点検: build のノード数・長すぎるラベル・存在しない mark をシーン ID つきで返す', () => {
  const spec = {scenes: [
    {id: 'b1', pattern: 'build', nodes: Array.from({length: 8}, (_, i) => ({id: `n${i}`, label: 'x'})), segments: []},
    {id: 'b2', pattern: 'build', nodes: [{id: 'n1', label: 'ThreadLocalTransactionSynchronizationManager'}, {id: 'n2', label: '読む'}], mark: 'n9', segments: []},
    {id: 'b3', pattern: 'build', nodes: [{id: 'n1', label: '最初の残高 1000円'}, {id: 'n2', label: '二人が同じ残高を読む'}, {id: 'n3', label: '二人とも1100円に更新'}],
      mark: 'n3', mark_label: '更新が1回分消える', segments: [{id: 'b3-1', subtitle: '短い字幕です。'}]},
    {id: 'x', pattern: 'nosuch', segments: []},
  ]};
  const r = lintSpec(spec, {patterns: P});
  const errs = r.filter((x) => x.level === 'error').map((x) => `${x.scene}:${x.where}`);
  assert.ok(errs.includes('b1:nodes'));
  assert.ok(errs.includes('b2:ノード n1'));
  assert.ok(errs.includes('b2:mark'));
  assert.ok(errs.includes('x:pattern'));
  assert.ok(!errs.some((e) => e.startsWith('b3')), JSON.stringify(r.filter((x) => x.scene === 'b3')));
});

test('入力点検: flow の数の上限と長い字幕', () => {
  const spec = {scenes: [{id: 'f1', pattern: 'flow', actors: ['A', 'B', 'C', 'D'], messages: [{id: 'm1', from: 0, to: 5, label: 'x'}],
    segments: [{id: 'f1-1', text: 'とても長い字幕の文が続いていて、二行にはとても収まりそうにないほどの長さになっているので、文を分けたほうがよいと分かる例です。さらに続きます。'}]}]};
  const r = lintSpec(spec, {patterns: P});
  assert.ok(r.some((x) => x.where === 'actors' && x.level === 'error'));
  assert.ok(r.some((x) => x.where === 'messages m1' && x.level === 'error'));
  assert.ok(r.some((x) => x.where.startsWith('字幕') && x.level === 'warn'));
});

test('入力点検: diagram の要素・色・画面外・show のグループ名', () => {
  const spec = {scenes: [{id: 'd1', pattern: 'diagram', title: '見出し', elements: [
    {t: 'box', x: 100, y: 200, w: 320, h: 120, text: 'スレッドA', sub: '太郎の送金'},
    {g: 'a', t: 'arrow', pts: [[260, 320], [260, 480]]},
    {g: 'a', t: 'box', x: 100, y: 480, w: 200, h: 80, text: 'とても長い長い長いラベルをここに入れて収まらないことを確かめる'},
    {g: 'b', t: 'box', x: 1800, y: 900, w: 300, h: 100, text: '外', fill: '#ffffff'},
    {g: 'c', t: 'star', x: 0, y: 0},
  ], segments: [{id: 'd1-1', text: '短い文。', show: ['a', 'zz']}]}]};
  const r = lintSpec(spec, {patterns: P});
  const has = (where, level) => r.some((x) => x.where.startsWith(where) && x.level === level);
  assert.ok(!r.some((x) => x.where === 'elements[0]'), JSON.stringify(r)); // 箱1は収まる
  assert.ok(has('elements[2]', 'error'));   // 長すぎる文字
  assert.ok(r.some((x) => x.where === 'elements[3](b)' && /fill/.test(x.msg)));   // 色コード
  assert.ok(r.some((x) => x.where === 'elements[3](b)' && /画面/.test(x.msg)));   // 画面外
  assert.ok(has('elements[4]', 'error'));   // 未知の要素
  assert.ok(r.some((x) => x.where.startsWith('show') && /zz/.test(x.msg)));
});

test('diagram の箱: 文字と補足を縦に収める', () => {
  const m = () => (s, size) => [...s].length * size;
  const ok = fitDiagramBox({w: 320, h: 120, text: 'スレッドA', sub: '太郎の送金'}, m);
  assert.ok(ok.ok, ok.reason);
  assert.ok(ok.height <= 120 - 28);
  assert.equal(fitDiagramBox({w: 200, h: 60, text: '一二三四五六七八九十一二三四五六七八九十'}, m).ok, false);
});

test('入力点検: diagram で引用符の無い「,」が項目を切ったことに気づく', async () => {
  const YAML = (await import('yaml')).default;
  const sc = YAML.parse('{id: d2, pattern: diagram, elements: [{t: note, text: Aの3,000円が消えた}], segments: []}');
  const r = lintSpec({scenes: [sc]}, {patterns: P});
  assert.ok(r.some((x) => x.level === 'error' && /知らない項目/.test(x.msg)), JSON.stringify(r));
});

test('diagram の箱: 補足のために本文を縮める・小さい指定でも落ちない', () => {
  const m = () => (s, size) => [...s].length * size;
  assert.ok(fitDiagramBox({w: 320, h: 150, text: 'あいうえおかきくけこ', sub: '補足'}, m).ok);
  assert.ok(fitDiagramBox({w: 320, h: 120, text: '短い', sub: '補足', sub_size: 20}, m).ok);
});

test('入力点検: 折り返す text と pill の画面外', () => {
  const sc = {id: 'd3', pattern: 'diagram', elements: [
    {t: 'text', x: 1800, y: 300, w: 400, text: 'あいうえおかきくけこ'},
    {t: 'pill', x: 1850, y: 400, text: 'とても長いラベル'},
  ], segments: []};
  const r = lintSpec({scenes: [sc]}, {patterns: P});
  assert.ok(r.some((x) => x.where === 'elements[0]' && /画面/.test(x.msg)), JSON.stringify(r));
  assert.ok(r.some((x) => x.where === 'elements[1]' && /画面|帯/.test(x.msg)), JSON.stringify(r));
});
