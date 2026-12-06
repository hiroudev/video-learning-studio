// パターン集の残りの型とアクセント。色・動きはトンマナから読む（common.tsx）。
import {Circle, Line, Node, Rect, Txt, makeScene2D} from '@revideo/2d';
import {all, createRef, easeInOutSine, sequence} from '@revideo/core';
import {box, C, drawOn, fitLabel, seq, ENTER, EASE, FONT, group, hideUntil, line, loadFonts, LW, P, RAD, Reveals, runScene, SceneDef, sec, silhouette, speech, text} from './common';
import {DIM} from './layout.mjs';

const rev = (view: any, els: any[], rise?: number) => hideUntil(group(view, els), rise);
const MONO = 'JetBrains Mono';
const fade = (n: Node) => { n.opacity(0); return () => n.opacity(1, ENTER, EASE); };

// ---------------------------------------------------------------- 流れ・シーケンス
export const flow = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const D = DIM.flow;
  const actors = scene.actors as string[], xs = actors.map((_, i) => 480 + i * D.pitch);
  const msgs = scene.messages as {id: string; from: number; to: number; label: string; token?: boolean}[];
  if (actors.length > D.maxActors) throw new Error(`[${scene.id}] flow の登場者は ${D.maxActors} つまでです（${actors.length}）`);
  if (msgs.length > D.maxMessages) throw new Error(`[${scene.id}] flow のやり取りは ${D.maxMessages} 本までです（${msgs.length}）。シーンを分けてください`);
  const R: Reveals = {};
  R.actors = rev(view, actors.flatMap((a, i) => [
    box(xs[i] - D.actorW / 2, 200, D.actorW, 80, {fill: C.panel, stroke: C.ink, lineWidth: LW}),
    fitLabel(scene, `actors[${i}]`, xs[i], 240, a, {maxW: D.actorW - 28, maxH: 72, size: D.actorSize, minSize: D.actorMin, maxLines: 2, bold: true}),
    line([[xs[i], 290], [xs[i], 880]], {color: C.line, width: 2}),
  ]));
  msgs.forEach((m, i) => {
    const y = 360 + i * 120, x1 = xs[m.from], x2 = xs[m.to], dir = Math.sign(x2 - x1);
    if (x1 === undefined || x2 === undefined || !dir) throw new Error(`[${scene.id}] messages の ${m.id}: from / to が不正です`);
    const a = createRef<Line>();
    view.add(line([[x1 + dir * 8, y], [x2 - dir * 8, y]], {color: m.token ? C.accent : C.ink, arrow: true, ref: a}));
    const draw = drawOn(a(), 14);
    // ラベルは矢印の上、両側の縦線の間に収める（2行まで。下端を矢印の少し上にそろえる）
    const lab = rev(view, [fitLabel(scene, `messages ${m.id}`, (x1 + x2) / 2, y - 12, m.label,
      {maxW: Math.abs(x2 - x1) - 48, maxH: 90, size: D.labelSize, minSize: D.labelMin, maxLines: 2, color: m.token ? C.accent : C.ink, anchor: 'bottom'})], 0);
    if (!m.token) { R[m.id] = () => all(draw(), lab()); return; }
    const dot = createRef<Circle>();
    view.add(<Circle ref={dot} position={P(x1, y)} size={30} fill={C.accent} opacity={0} />);
    R[m.id] = function* () { yield* all(draw(), lab()); yield* dot().opacity(1, sec(4)); yield* dot().position(P(x2 - dir * 24, y), sec(36), easeInOutSine); };
  });
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 階層・レイヤー
export const layer = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const ls = scene.layers as string[], H = 110, G = 18, W = 900, X = 510, Y0 = 230;
  const R: Reveals = {};
  const bg = createRef<Rect>();
  const fi = scene.focus as number;
  view.add(<Rect ref={bg} position={P(X + W / 2, Y0 + fi * (H + G) + H / 2)} width={W} height={H} radius={RAD} fill={C.soft} stroke={C.accent} lineWidth={LW} opacity={0} />);
  const shows = ls.map((l, i) => rev(view, [
    box(X, Y0 + i * (H + G), W, H, {stroke: C.ink, lineWidth: LW}),
    text(X + W / 2, Y0 + i * (H + G) + H / 2, l, 40, {bold: true, align: 'c'}),
  ]));
  R.layers = seq(...shows.slice().reverse());
  R.focus = () => bg().opacity(1, ENTER, EASE);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 2×2 マトリクス
export const matrix = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const X0 = 560, X1 = 1360, Y0 = 210, Y1 = 850, CX = (X0 + X1) / 2, CY = (Y0 + Y1) / 2;
  const R: Reveals = {};
  R.axes = rev(view, [
    line([[X0, CY], [X1, CY]], {color: C.line, width: 2, arrow: true, arrowSize: 12}), line([[CX, Y1], [CX, Y0]], {color: C.line, width: 2, arrow: true, arrowSize: 12}),
    text(X1 + 24, CY, `${scene.xLabel} →`, 30, {bold: true, color: C.sub, align: 'cl'}), text(CX, Y0 - 30, `${scene.yLabel} ↑`, 30, {bold: true, color: C.sub, align: 'c'}),
  ], 0);
  const pts = scene.points as {label: string; x: number; y: number; focus?: boolean}[];
  const map = (p: any) => [X0 + p.x * (X1 - X0), Y1 - p.y * (Y1 - Y0)];
  const shows = pts.map(p => { const [x, y] = map(p); return rev(view, [
    <Circle position={P(x, y)} size={30} fill={C.ink} />, text(x + 28, y, p.label, 30, {align: 'cl', stroke: C.bg, lineWidth: 10, strokeFirst: true})], 0); });
  R.points = seq(...shows);
  const f = pts.find(p => p.focus)!; const [fx, fy] = map(f);
  const ring = createRef<Circle>();
  view.add(<Circle ref={ring} position={P(fx, fy)} size={44} fill={C.accent} opacity={0} />);
  const lab = rev(view, [text(fx, fy + 56, scene.focusLabel, 32, {bold: true, color: C.accent, align: 'c', stroke: C.bg, lineWidth: 10, strokeFirst: true})], 0);
  R.focus = () => all(ring().opacity(1, ENTER, EASE), lab());
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 数字で語る（棒）
export const bars = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const items = scene.items as {label: string; value: number}[], max = Math.max(...items.map(i => i.value));
  const BW = 150, G = 90, X0 = 960 - (items.length * BW + (items.length - 1) * G) / 2, BASE = 820, HMAX = 520;
  const R: Reveals = {};
  view.add(line([[X0 - 40, BASE], [X0 + items.length * (BW + G) - G + 40, BASE]], {color: C.sub, width: 2}));
  const grows = items.map((it, i) => {
    const x = X0 + i * (BW + G), h = it.value / max * HMAX, foc = i === scene.focus;
    const r = createRef<Rect>();
    view.add(<Rect ref={r} offset={[0, 1]} position={P(x + BW / 2, BASE)} width={BW} height={0} fill={foc ? C.accent : C.line} />);
    view.add(text(x + BW / 2, BASE + 40, it.label, 32, {align: 'c', color: C.sub}));
    const v = rev(view, [text(x + BW / 2, BASE - h - 34, `${it.value}${scene.unit}`, foc ? 40 : 32, {bold: foc, align: 'c', color: foc ? C.accent : C.ink})], 0);
    return function* () { yield* r().height(h, sec(18), EASE); yield* v(); };
  });
  R.bars = seq(...grows);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 分解ツリー
export const tree = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const W = 330, H = 90, X = [140, 640, 1300];
  const R: Reveals = {};
  const node = (x: number, y: number, s: string, hot = false, w = W) => [
    box(x, y - H / 2, w, H, {fill: hot ? C.soft : C.panel, stroke: hot ? C.accent : C.ink, lineWidth: LW}),
    text(x + w / 2, y, s, 36, {bold: true, align: 'c', color: hot ? C.accent : C.ink}),
  ];
  const kids = scene.children as {label: string; hot?: boolean; children?: string[]}[];
  const RY = 540, ys = kids.map((_, i) => 300 + i * 240);
  R.root = rev(view, node(X[0], RY, scene.root));
  // 角折れ線：親の右から中間で縦に分かれ、子の左へ水平に入る
  const elbow = (x0: number, y0: number, x1: number, y1: number): [number, number][] => { const m = (x0 + x1) / 2; return [[x0, y0], [m, y0], [m, y1], [x1, y1]]; };
  const l1 = kids.map((k, i) => rev(view, [line(elbow(X[0] + W, RY, X[1], ys[i]), {color: k.hot ? C.accent : C.sub, width: k.hot ? LW + 1 : 2}), ...node(X[1], ys[i], k.label, k.hot)], 0));
  R.level1 = seq(...l1);
  const hi = kids.findIndex(k => k.hot);
  const sub = kids[hi].children ?? [];
  const l2 = sub.map((s, j) => { const y = ys[hi] - 70 + j * 140; return rev(view, [line(elbow(X[1] + W, ys[hi], X[2], y), {color: C.accent, width: LW}), ...node(X[2], y, s, false, 400)], 0); });
  R.level2 = seq(...l2);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 画面操作の再現
export const ui = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const X = 300, Y = 200, W = 1320, H = 640;
  view.add(box(X, Y, W, H, {fill: '#FFFFFF', stroke: C.line, lineWidth: 2, radius: 0}));
  view.add(box(X, Y, W, 56, {fill: '#E8ECF1', radius: 0}));
  view.add(text(X + 24, Y + 28, scene.app, 24, {color: '#4A5568', align: 'cl'}));
  view.add(box(X, Y + 56, 260, H - 56, {fill: '#F1F4F8', radius: 0}));
  (scene.menu as string[]).forEach((m, i) => view.add(text(X + 30, Y + 110 + i * 60, m, 26, {color: i === 0 ? '#16294A' : '#5B6B82', bold: i === 0, align: 'cl'})));
  (scene.fields as string[]).forEach((f, i) => {
    view.add(text(X + 320, Y + 120 + i * 110, f, 26, {color: '#5B6B82', align: 'cl'}));
    view.add(box(X + 320, Y + 145 + i * 110, 560, 50, {fill: '#FFFFFF', stroke: '#B8C2CF', lineWidth: 2, radius: 4}));
  });
  const bx = X + 320, by = Y + 470;
  view.add(box(bx, by, 200, 60, {fill: '#2F6FB3', radius: 4}));
  view.add(text(bx + 100, by + 30, scene.button, 26, {bold: true, color: '#FFFFFF', align: 'c'}));
  const R: Reveals = {};
  const cur = createRef<Line>();
  view.add(<Line ref={cur} points={[[0, 0], [0, 44], [11, 34], [19, 52], [27, 48], [19, 31], [33, 31]]} closed fill={'#111'} stroke={'#fff'} lineWidth={2}
    position={P(X + W - 200, Y + H - 120)} />);
  const frame = createRef<Rect>();
  view.add(<Rect ref={frame} position={P(bx + 100, by + 30)} width={236} height={92} stroke={C.accent} lineWidth={LW + 2} radius={RAD} opacity={0} />);
  R.cursor = () => cur().position(P(bx + 150, by + 38), sec(30), easeInOutSine);
  R.frame = () => frame().opacity(1, ENTER, EASE);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- コードとターミナル（行の強調／差分）
export const code = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const lines = scene.lines as string[], X = 360, Y = 220, W = 1200, LH = 64;
  view.add(box(X, Y, W, lines.length * LH + 60, {fill: '#0F1724', radius: RAD}));
  const R: Reveals = {};
  const hl = createRef<Rect>();
  view.add(<Rect ref={hl} position={P(X + W / 2, Y + 30 + (scene.focus as number) * LH + LH / 2)} width={W} height={LH} fill={C.accent} opacity={0} />);
  const txts: Txt[] = [];
  lines.forEach((l, i) => {
    view.add(text(X + 40, Y + 30 + i * LH + LH / 2, String(i + 1), 28, {color: '#5E6B7D', align: 'cl', fontFamily: MONO}));
    const t = createRef<Txt>();
    view.add(<Txt ref={t} fontFamily={MONO} fontWeight={500} fontSize={32} fill={'#E6EDF3'} offset={[-1, 0]} position={P(X + 110, Y + 30 + i * LH + LH / 2)} text={l} />);
    txts.push(t());
  });
  R.focus = () => hl().opacity(0.28, ENTER, EASE);
  if (scene.change) {
    const t = txts[scene.focus as number];
    const plus = rev(view, [text(X + W - 30, Y + 30 + (scene.focus as number) * LH + LH / 2, '＋', 34, {bold: true, color: C.accent, align: 'cr'})], 0);
    R.change = function* () { yield* t.opacity(0, sec(8)); t.text(scene.change); t.fill('#FFFFFF'); yield* all(t.opacity(1, sec(10)), plus()); } as any;
  }
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 人シルエットのミニシナリオ
export const talk = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  view.add(silhouette(3, 560, 900, 340, C.sub));
  view.add(silhouette(4, 1360, 900, 340, C.ink));
  const R: Reveals = {};
  const bubble = (x: number, y: number, w: number, s: string, tail: number, hot: boolean) => rev(view, [
    speech(x, y, w, 112, tail, hot ? C.soft : C.panel, hot ? C.accent : C.ink),
    text(x + w / 2, y + 56, s, 38, {bold: true, align: 'c', color: hot ? C.accent : C.ink}),
  ], 0);
  const b = scene.bubbles as string[];
  R.b1 = bubble(260, 280, 640, b[0], 560, false);
  R.b2 = bubble(1020, 380, 680, b[1], 1360, true);
  R.point = rev(view, [text(960, 220, scene.point, 46, {bold: true, align: 'c'})]);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 判断フロー＋例外
export const decision = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const cx = 960, cy = 400, dw = 260, dh = 150;
  const R: Reveals = {};
  R.q = rev(view, [
    <Line points={[P(cx, cy - dh), P(cx + dw, cy), P(cx, cy + dh), P(cx - dw, cy)]} closed fill={C.panel} stroke={C.ink} lineWidth={LW} />,
    text(cx, cy, scene.question, 38, {bold: true, align: 'c'})]);
  R.yes = rev(view, [line([[cx + dw, cy], [1420, cy]], {arrow: true}), text(1340, cy - 34, 'はい', 28, {color: C.sub, align: 'c'}),
    box(1430, cy - 55, 320, 110, {fill: C.panel, stroke: C.ink, lineWidth: LW}), text(1590, cy, scene.yes, 36, {bold: true, align: 'c'})], 0);
  R.no = rev(view, [line([[cx, cy + dh], [cx, 720]], {arrow: true}), text(cx + 24, 640, 'いいえ', 28, {color: C.sub}),
    box(cx - 170, 730, 340, 100, {fill: C.panel, stroke: C.ink, lineWidth: LW}), text(cx, 780, scene.no, 36, {bold: true, align: 'c'})], 0);
  const ex = createRef<Line>();
  view.add(<Line ref={ex} points={[P(cx - dw, cy), P(420, cy), P(420, 720)]} stroke={C.accent} lineWidth={LW + 1} lineDash={[14, 10]} endArrow arrowSize={14} />);
  const drawEx = drawOn(ex(), 24);
  const exb = rev(view, [box(240, 730, 360, 100, {fill: C.soft, stroke: C.accent, lineWidth: LW}), text(420, 780, scene.exception, 34, {bold: true, color: C.accent, align: 'c'}),
    text(560, cy - 34, '例外', 28, {bold: true, color: C.accent, align: 'c'})], 0);
  R.exception = seq(drawEx, exb);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 手順の実演 → 類題
export const worked = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  view.add(text(560, 230, '例題', 34, {bold: true, color: C.sub, align: 'c'}));
  view.add(text(1360, 230, '類題', 34, {bold: true, color: C.accent, align: 'c'}));
  view.add(line([[960, 210], [960, 820]], {color: C.line, width: 2}));
  const steps = scene.steps as string[], tries = scene.tries as string[];
  const marks = steps.map((s, i) => {
    const y = 330 + i * 140;
    view.add(text(330, y, s, 36, {align: 'cl'}));
    const ck = createRef<Line>();
    view.add(<Line ref={ck} points={[P(250, y), P(268, y + 18), P(300, y - 20)]} stroke={C.accent} lineWidth={LW + 3} lineCap={'round'} lineJoin={'round'} />);
    return drawOn(ck(), 10);
  });
  R.steps = seq(...marks);
  const ts = tries.map((s, i) => rev(view, [text(1120, 330 + i * 140, s, 36, {align: 'cl', color: i === tries.length - 1 ? C.accent : C.ink})], 0));
  R.tries = seq(...ts);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- タイムライン
export const timeline = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const ev = scene.events as {time: string; label: string}[], X0 = 260, X1 = 1660, Y = 520;
  const xs = ev.map((_, i) => X0 + i * (X1 - X0) / (ev.length - 1));
  const R: Reveals = {};
  R.line = rev(view, [line([[X0 - 60, Y], [X1 + 60, Y]], {color: C.ink, width: LW}), ...ev.flatMap((e, i) => [
    <Circle position={P(xs[i], Y)} size={26} fill={C.ink} />,
    text(xs[i], Y + 60, e.time, 32, {color: C.sub, align: 'c'}),
    text(xs[i], Y - 70, e.label, 34, {bold: true, align: 'c'}),
  ])], 0);
  const fi = scene.focus as number;
  const ring = createRef<Circle>();
  view.add(<Circle ref={ring} position={P(xs[0], Y)} size={52} stroke={C.accent} lineWidth={LW + 2} opacity={0} />);
  R.move = function* () { yield* ring().opacity(1, ENTER, EASE); yield* ring().position(P(xs[fi], Y), sec(36), easeInOutSine); };
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 振り返り
export const recap = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  R.head = rev(view, [text(960, 260, scene.heading, 56, {bold: true, align: 'c'})]);
  const items = scene.items as string[];
  const shows = items.map((s, i) => {
    const y = 420 + i * 120;
    const ck = createRef<Line>();
    view.add(<Line ref={ck} points={[P(520, y), P(540, y + 20), P(576, y - 22)]} stroke={C.accent} lineWidth={LW + 3} lineCap={'round'} lineJoin={'round'} />);
    const d = drawOn(ck(), 10);
    const t = rev(view, [text(620, y, s, 40, {align: 'cl'})], 0);
    return seq(t, d);
  });
  R.items = seq(...shows);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 用語の定着
export const term = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  R.word = rev(view, [text(960, 380, scene.word, 96, {bold: true, align: 'c'}), text(960, 470, scene.reading, 32, {color: C.sub, align: 'c'})]);
  R.def = rev(view, [line([[700, 540], [1220, 540]], {color: C.line, width: 2}), text(960, 610, scene.definition, 42, {align: 'c'})]);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 補足教材へのつなぎ
export const next = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  view.add(box(300, 330, 480, 270, {fill: C.ink, radius: RAD}));
  view.add(<Line points={[P(510, 410), P(510, 520), P(600, 465)]} closed fill={C.bg} />);
  view.add(text(540, 650, 'この動画', 32, {color: C.sub, align: 'c'}));
  const ar = createRef<Line>();
  view.add(line([[830, 465], [1060, 465]], {color: C.accent, width: LW + 2, arrow: true, arrowSize: 18, ref: ar}));
  const d = drawOn(ar(), 16);
  const doc = rev(view, [
    <Line points={[P(1120, 300), P(1440, 300), P(1520, 380), P(1520, 640), P(1120, 640)]} closed fill={C.panel} stroke={C.ink} lineWidth={LW} />,
    ...[0, 1, 2, 3].map(i => box(1170, 400 + i * 50, i % 2 ? 220 : 300, 14, {fill: C.line, radius: 0})),
    text(1320, 700, scene.material, 32, {bold: true, color: C.accent, align: 'c'}),
  ]);
  R.link = seq(d, doc);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- アクセント：線を描く
export const pen = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  R.msg = rev(view, [text(960, 360, scene.message, 64, {bold: true, align: 'c'})]);
  const ul = createRef<Line>();
  const w = scene.message.length * 64;
  view.add(line([[960 - w / 2 + 20, 420], [960 + w / 2 - 20, 420]], {color: C.accent, width: LW + 3, ref: ul}));
  const d1 = drawOn(ul(), 22);
  view.add(box(520, 600, 300, 110, {fill: C.panel, stroke: C.ink, lineWidth: LW}));
  view.add(text(670, 655, scene.from, 36, {bold: true, align: 'c'}));
  view.add(box(1100, 600, 300, 110, {fill: C.panel, stroke: C.ink, lineWidth: LW}));
  view.add(text(1250, 655, scene.to, 36, {bold: true, align: 'c'}));
  const arc = createRef<Line>();
  view.add(<Line ref={arc} points={[P(670, 590), P(670, 520), P(1250, 520), P(1250, 586)]} radius={60} stroke={C.accent} lineWidth={LW + 2} endArrow arrowSize={16} />);
  const d2 = drawOn(arc(), 26);
  R.under = d1;
  R.arc = d2;
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- アクセント：カメラワーク
export const camera = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const R: Reveals = {};
  const world = createRef<Node>();
  const parts = scene.parts as string[], W = 300, H = 120, G = 60, X0 = 960 - (parts.length * W + (parts.length - 1) * G) / 2, Y = 470;
  const fi = scene.focus as number, fx = X0 + fi * (W + G) + W / 2;
  view.add(<Node ref={world}>{[
    ...parts.flatMap((p, i) => [
      box(X0 + i * (W + G), Y, W, H, {fill: i === fi ? C.soft : C.panel, stroke: i === fi ? C.accent : C.ink, lineWidth: LW}),
      text(X0 + i * (W + G) + W / 2, Y + H / 2, p, 36, {bold: true, align: 'c'}),
      ...(i < parts.length - 1 ? [line([[X0 + i * (W + G) + W + 6, Y + H / 2], [X0 + (i + 1) * (W + G) - 6, Y + H / 2]], {color: C.sub, arrow: true, arrowSize: 10})] : []),
    ]),
    ...(scene.details as string[]).map((d, j) => text(fx, Y + H + 30 + j * 30, d, 20, {align: 'c', color: C.sub})),
  ]}</Node>);
  const Z = 2.4, target: [number, number] = [-(fx - 960) * Z, -(Y + H / 2 + 50 - 540) * Z];
  R.zoom = () => all(world().scale(Z, sec(30), easeInOutSine), world().position(target, sec(30), easeInOutSine));
  R.back = () => all(world().scale(1, sec(30), easeInOutSine), world().position([0, 0], sec(30), easeInOutSine));
  yield* runScene(view, scene, R);
});
