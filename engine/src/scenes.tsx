// パターン集の型を Revideo のシーンにしたもの（問いと答え・全体地図・段階ビルド図・資料フォーカス・対応比較・キーメッセージ）。
// 色や動きの値は common.tsx 経由でトンマナから読む。
import {Circle, Line, Rect, makeScene2D} from '@revideo/2d';
import {all, createRef, sequence} from '@revideo/core';
import {box, C, drawOn, seq, ENTER, EASE, fitLabel, fitRow, group, labelTxt, hideUntil, line, loadFonts, LW, P, Reveals, runScene, SceneDef, sec, text} from './common';
import {DIM, rowLayout} from './layout.mjs';

// ---------------------------------------------------------------- 問いと答え
export const question = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  R.question = hideUntil(group(view, [text(960, 400, scene.question, 76, {bold: true, align: 'c'})]));
  const ul = createRef<Line>();
  view.add(line([[560, 470], [1360, 470]], {color: C.accent, width: LW + 2, ref: ul}));
  const drawUl = drawOn(ul(), 20);
  const ans = group(view, [text(960, 600, scene.answer, 44, {align: 'c', color: C.sub})]);
  const showAns = hideUntil(ans);
  R.answer = () => all(drawUl(), showAns());
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 全体地図と現在地
export const map = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const D = DIM.map;
  const steps = scene.steps as string[];
  const row = rowLayout(steps.length, {gap: D.gap, maxW: D.maxW, minW: D.minW});
  if (!row.ok) throw new Error(`[${scene.id}] map の steps: ${row.reason}`);
  const W = row.w, G = D.gap, X0 = row.x0;
  const fr = fitRow(scene, (i) => `steps[${i}]`, steps, {w: W, h: D.h, hMax: D.hMax, pad: D.pad, size: D.size, minSize: D.minSize, maxLines: D.maxLines});
  const H = fr.h, Y = 490 - H / 2;
  const lab = (i: number, color?: string) => labelTxt(X0 + i * (W + G) + W / 2, Y + H / 2, fr.fits[i], {bold: true, color});
  const cells: Rect[] = [];
  const nodes = steps.map((s, i) => {
    const r = createRef<Rect>(), x = X0 + i * (W + G);
    const els = [
      <Rect ref={r} position={[x + W / 2 - 960, Y + H / 2 - 540]} width={W} height={H} radius={0}
        fill={C.panel} stroke={C.line} lineWidth={LW} />,
      lab(i),
      ...(i < steps.length - 1 ? [line([[x + W + 10, Y + H / 2], [x + W + G - 10, Y + H / 2]], {color: C.sub, arrow: true, arrowSize: 12})] : []),
    ];
    const g = group(view, els);
    cells.push(r());
    return hideUntil(g);
  });
  const R: Reveals = {steps: seq(...nodes)};
  const cur = scene.current as number, cx = X0 + cur * (W + G) + W / 2;
  const here = group(view, [text(cx, Y + H + 55, 'いまここ', 34, {bold: true, color: C.accent, align: 'c'})]);
  const showHere = hideUntil(here);
  // 塗った箱の上では文字色を onAccent に（文字を重ねてフェード）
  const onTxt = group(view, [lab(cur, C.onAccent)]);
  onTxt.opacity(0);
  R.current = () => all(cells[cur].fill(C.accent, ENTER, EASE), cells[cur].stroke(C.accent, ENTER, EASE),
    onTxt.opacity(1, ENTER, EASE), showHere());
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 段階ビルド図＋線を描く
// 箱の幅はノード数から決め、ラベルは箱の内側に収まるよう改行・縮小する（最小 28px）。収まらなければ止める。
// 注目の囲み（mark）の下の言葉は mark_label で指定する。未指定なら囲みだけ。
export const build = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const D = DIM.build;
  const nodes = scene.nodes as {id: string; label: string}[];
  const row = rowLayout(nodes.length, {gap: D.gap, maxW: D.maxW, minW: D.minW});
  if (!row.ok) throw new Error(`[${scene.id}] build のノード: ${row.reason}`);
  const W = row.w, G = D.gap, X0 = row.x0;
  const fr = fitRow(scene, (i) => `ノード ${nodes[i].id}`, nodes.map(n => n.label), {w: W, h: D.h, hMax: D.hMax, pad: D.pad, size: D.size, minSize: D.minSize, maxLines: D.maxLines});
  const H = fr.h, Y = 485 - H / 2;
  const R: Reveals = {};
  const xs: number[] = [];
  nodes.forEach((n, i) => {
    const x = X0 + i * (W + G); xs.push(x);
    const els = [
      box(x, Y, W, H, {fill: C.panel, stroke: C.ink, lineWidth: LW}),
      labelTxt(x + W / 2, Y + H / 2, fr.fits[i], {bold: true}),
    ];
    const g = group(view, els);
    const show = hideUntil(g);
    if (i === 0) { R[n.id] = show; return; }
    const a = createRef<Line>();
    view.add(line([[x - G + 12, Y + H / 2], [x - 12, Y + H / 2]], {color: C.ink, arrow: true, ref: a}));
    const draw = drawOn(a(), 12);
    R[n.id] = seq(draw, show);
  });
  if (scene.mark) {
    const mi = nodes.findIndex(n => n.id === scene.mark);
    if (mi < 0) throw new Error(`[${scene.id}] mark「${scene.mark}」が nodes にありません`);
    const mx = xs[mi] + W / 2;
    const ring = createRef<Circle>();
    view.add(<Circle ref={ring} position={[mx - 960, Y + H / 2 - 540]} size={[W + 90, H + 110]}
      stroke={C.accent} lineWidth={LW + 3} startAngle={-90} endAngle={270} />);
    const drawRing = drawOn(ring(), 26);
    if (scene.mark_label) {
      const lx = Math.min(Math.max(mx, 120 + D.markW / 2), 1800 - D.markW / 2);
      const label = hideUntil(group(view, [fitLabel(scene, '注目の言葉 mark_label', lx, Y + H + 110, scene.mark_label,
        {maxW: D.markW, maxH: 110, size: D.markSize, minSize: D.markMin, maxLines: 2, bold: true, color: C.accent})]));
      R.mark = seq(drawRing, label);
    } else R.mark = drawRing;
  }
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 資料フォーカス＋スポットライト
export const doc = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const cols = scene.cols as string[], rows = scene.rows as string[][];
  const CW = [220, 260, 260, 320, 380], X0 = 960 - CW.reduce((a, b) => a + b) / 2, Y0 = 250, HH = 84, RH = 96;
  const TW = CW.reduce((a, b) => a + b);
  const cx = (j: number) => X0 + CW.slice(0, j).reduce((a, b) => a + b, 0);
  const els: any[] = [box(X0, Y0, TW, HH, {fill: C.panel, radius: 0})];
  cols.forEach((c, j) => els.push(text(j ? cx(j) + CW[j] - 30 : cx(j) + 30, Y0 + HH / 2, c, 32, {bold: true, color: C.sub, align: j ? 'cr' : 'cl'})));
  rows.forEach((r, i) => {
    const y = Y0 + HH + i * RH;
    els.push(line([[X0, y], [X0 + TW, y]], {color: C.line, width: 2}));
    r.forEach((v, j) => els.push(text(j ? cx(j) + CW[j] - 30 : cx(j) + 30, y + RH / 2, v, 38, {bold: j === 0, align: j ? 'cr' : 'cl'})));
  });
  els.push(line([[X0, Y0 + HH + rows.length * RH], [X0 + TW, Y0 + HH + rows.length * RH]], {color: C.ink, width: 2}));
  const R: Reveals = {table: hideUntil(group(view, els))};
  // 注目：周りは暗くせず、注目行をオレンジの枠で囲むだけ（枠は表の幅に収める）
  const fy = Y0 + HH + (scene.focus as number) * RH;
  const fr = createRef<Rect>();
  view.add(<Rect ref={fr} position={P(X0 + TW / 2, fy + RH / 2)} width={TW} height={RH} stroke={C.accent} lineWidth={LW + 1} />);
  R.spot = drawOn(fr(), 20);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 対応比較
export const compare = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const rows = scene.rows as string[][];
  const XL = 160, XA = 580, XB = 1180, WA = 560, WB = 580, Y0 = 250, HH = 80, RH = 130;
  const head = group(view, [
    text(XA + 30, Y0 + HH / 2, scene.left, 36, {bold: true, color: C.sub, align: 'cl'}),
    text(XB + 30, Y0 + HH / 2, scene.right, 36, {bold: true, color: C.accent, align: 'cl'}),
    line([[XL, Y0 + HH], [XB + WB, Y0 + HH]], {color: C.ink, width: 2}),
  ]);
  const rowsShow = rows.map((r, i) => {
    const y = Y0 + HH + i * RH;
    return hideUntil(group(view, [
      text(XL, y + RH / 2, r[0], 34, {bold: true, color: C.sub, align: 'cl'}),
      text(XA + 30, y + RH / 2, r[1], 38, {align: 'cl'}),
      text(XB + 30, y + RH / 2, r[2], 38, {bold: true, align: 'cl'}),
      line([[XL, y + RH], [XB + WB, y + RH]], {color: C.line, width: 2}),
    ]));
  });
  const R: Reveals = {rows: seq(hideUntil(head), ...rowsShow)};
  const fy = Y0 + HH + (scene.focus as number) * RH;
  const hl = createRef<Rect>();
  view.add(<Rect ref={hl} position={[XB + WB / 2 - 960, fy + RH / 2 - 540]} width={WB} height={RH - 12}
    fill={C.soft} stroke={C.accent} lineWidth={LW} opacity={0} />);
  hl().moveToBottom();
  R.focus = () => hl().opacity(1, ENTER, EASE);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- キーメッセージ（中央）
export const key = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  const msg = hideUntil(group(view, [text(960, 420, scene.message, 76, {bold: true, align: 'c'})]));
  const ul = createRef<Line>();
  view.add(line([[600, 500], [1320, 500]], {color: C.accent, width: LW + 2, ref: ul}));
  const draw = drawOn(ul(), 20);
  R.message = seq(msg, draw);
  R.sub = hideUntil(group(view, [text(960, 620, scene.sub, 40, {color: C.sub, align: 'c'})]));
  yield* runScene(view, scene, R);
});
