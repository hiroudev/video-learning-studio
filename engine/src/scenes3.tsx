// 画像生成を使う型。画像は scenes の image / images に ID で書き、manifest の imageInfo から読む。
// 画像には文字を入れず、文字・囲み・線はすべてここ（コード）で重ねる。
import {Circle, Img, Line, Node, Rect, makeScene2D} from '@revideo/2d';
import {all, createRef, easeInOutSine, linear} from '@revideo/core';
import {box, C, drawOn, ENTER, EASE, group, hideUntil, line, loadFonts, LW, P, Reveals, runScene, SceneDef, sec, seq, silhouette, speech, text} from './common';

const rev = (view: any, els: any[]) => hideUntil(group(view, els));
const halo = {stroke: C.bg, lineWidth: 10, strokeFirst: true};

/** 画像を (x,y,w,h) の枠に「覆う」形で置く（はみ出しは切る）。fx,fy は枠内の割合 → 画面座標 */
function frame(view: any, scene: SceneDef, id: string, x: number, y: number, w: number, h: number, border = true) {
  const info = scene.imageInfo[id], k = Math.max(w / info.w, h / info.h);
  const img = createRef<Img>(), clip = createRef<Rect>();
  view.add(<Rect ref={clip} clip position={P(x + w / 2, y + h / 2)} width={w} height={h} stroke={border ? C.line : null} lineWidth={border ? 2 : 0}>
    <Img ref={img} src={info.src} width={info.w * k} height={info.h * k} />
  </Rect>);
  return {clip: clip(), img: img(), at: (fx: number, fy: number): [number, number] => [x + fx * w, y + fy * h]};
}
const full = (view: any, scene: SceneDef, id: string) => frame(view, scene, id, 0, 0, 1920, 1080, false);

/** 枠の中の割合座標で囲みと引き出し線とラベルを置く */
function callout(view: any, f: ReturnType<typeof frame>, c: any) {
  const [x, y] = f.at(c.x, c.y), [x2, y2] = f.at(c.x + c.w, c.y + c.h), [lx, ly] = [c.lx, c.ly];
  const r = createRef<Rect>();
  view.add(<Rect ref={r} position={P((x + x2) / 2, (y + y2) / 2)} width={x2 - x} height={y2 - y} stroke={C.accent} lineWidth={LW + 2} />);
  const drawR = drawOn(r(), 22);
  const near: [number, number] = [lx < x ? x : lx > x2 ? x2 : (x + x2) / 2, ly < y ? y : ly > y2 ? y2 : (y + y2) / 2];
  const ld = createRef<Line>();
  view.add(line([near, [lx, ly]], {color: C.accent, width: LW, ref: ld}));
  const drawL = drawOn(ld(), 10);
  const lab = rev(view, [
    <Rect layout position={P(lx, ly)} offset={[lx < near[0] ? 1 : -1, 0]} padding={[10, 18]} fill={C.bg} stroke={C.accent} lineWidth={2}>
      {text(0, 0, c.label, 34, {bold: true, color: C.accent})}
    </Rect>,
  ]);
  return seq(drawR, drawL, lab);
}

// ---------------------------------------------------------------- 表紙・章扉の情景
export const imgcover = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const f = full(view, scene, scene.image);
  yield f.img.scale(1.05, sec(scene.durationFrames), linear);
  const band = createRef<Rect>();
  view.add(<Rect ref={band} position={P(960, 500)} width={1920} height={260} fill={C.bg} opacity={0} />);
  const R: Reveals = {};
  R.band = () => band().opacity(0.9, ENTER, EASE);
  R.title = rev(view, [text(960, 470, scene.heading, 72, {bold: true, align: 'c'})]);
  R.sub = rev(view, [text(960, 560, scene.sub, 34, {color: C.sub, align: 'c'})]);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- シリーズ共通のスタイル
export const imgstyle = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const ids = scene.images as string[], W = 520, H = 293, G = 40, X0 = 960 - (ids.length * W + (ids.length - 1) * G) / 2;
  const shows = ids.map((id, i) => { const f = frame(view, scene, id, X0 + i * (W + G), 330, W, H); return hideUntil(f.clip); });
  const R: Reveals = {images: seq(...shows)};
  R.rule = rev(view, [text(960, 740, scene.rule, 38, {bold: true, align: 'c'})]);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 場面設定（背景は生成、人と吹き出しはコード）
export const imgstage = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  full(view, scene, scene.image);
  view.add(silhouette(1, 620, 1080, 400, '#16294A'));
  view.add(silhouette(2, 1300, 1080, 400, '#5B6B82'));
  const bubble = (x: number, y: number, w: number, s: string, tail: number) => rev(view, [
    speech(x, y, w, 112, tail, '#FFFFFF', '#16294A'),
    text(x + w / 2, y + 56, s, 38, {bold: true, align: 'c', color: '#16294A'}),
  ]);
  const b = scene.bubbles as string[];
  const R: Reveals = {b1: bubble(300, 520, 640, b[0], 620), b2: bubble(1000, 470, 640, b[1], 1300)};
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 比喩イラスト＋図
export const imgmeta = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  // 透過画像は枠なしで置き、背景つきの画像は枠に収める
  const info = scene.imageInfo[scene.image];
  let node: any;
  if (info.transparent) {
    const k = Math.min(900 / info.w, 600 / info.h);
    node = group(view, [<Img src={info.src} position={P(590, 520)} width={info.w * k} height={info.h * k} />]);
  } else node = frame(view, scene, scene.image, 140, 250, 900, 506).clip;
  const R: Reveals = {image: hideUntil(node)};
  const steps = scene.steps as string[];
  const shows = steps.map((s, i) => rev(view, [
    box(1180, 270 + i * 170, 600, 110, {fill: i === steps.length - 1 ? C.soft : C.panel, stroke: i === steps.length - 1 ? C.accent : C.ink, lineWidth: LW}),
    text(1480, 325 + i * 170, s, 36, {bold: true, align: 'c', color: i === steps.length - 1 ? C.accent : C.ink}),
    ...(i ? [line([[1480, 270 + i * 170 - 52], [1480, 270 + i * 170 - 8]], {color: C.sub, arrow: true, arrowSize: 12})] : []),
  ]));
  R.steps = seq(...shows);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 注釈つきイラスト
export const imgnote = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const f = frame(view, scene, scene.image, 380, 200, 1160, 652);
  const R: Reveals = {image: hideUntil(f.clip)};
  (scene.callouts as any[]).forEach(c => { R[c.id] = callout(view, f, c); });
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 同じ場面で 問い → 考える時間 → 解説
export const imgquiz = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const f = frame(view, scene, scene.image, 360, 300, 1200, 675);
  const R: Reveals = {image: hideUntil(f.clip)};
  R.question = rev(view, [text(960, 190, scene.question, 44, {bold: true, align: 'c'})]);
  const wait = rev(view, [text(960, 252, '考えてみましょう', 30, {color: C.sub, align: 'c'})]);
  R.wait = wait;
  const c = scene.answer;
  const [x, y] = f.at(c.x, c.y), [x2, y2] = f.at(c.x + c.w, c.y + c.h);
  const ring = createRef<Circle>();
  view.add(<Circle ref={ring} position={P((x + x2) / 2, (y + y2) / 2)} size={[x2 - x, y2 - y]} stroke={C.accent} lineWidth={LW + 4} startAngle={-90} endAngle={270} />);
  const d = drawOn(ring(), 26);
  const lab = rev(view, [
    <Rect layout position={P((x + x2) / 2, y2 + 44)} padding={[10, 18]} fill={C.bg} stroke={C.accent} lineWidth={2}>
      {text(0, 0, c.label, 34, {bold: true, color: C.accent})}
    </Rect>,
  ]);
  R.answer = seq(d, lab);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- Before / After（同じ原画の部分編集）
export const imgba = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const W = 780, H = 439, Y = 300, XA = 140, XB = 1000;
  const a = frame(view, scene, scene.images[0], XA, Y, W, H), b = frame(view, scene, scene.images[1], XB, Y, W, H);
  view.add(text(XA + W / 2, Y - 40, scene.left, 36, {bold: true, color: C.sub, align: 'c'}));
  view.add(text(XB + W / 2, Y - 40, scene.right, 36, {bold: true, color: C.accent, align: 'c'}));
  const R: Reveals = {before: hideUntil(a.clip), after: hideUntil(b.clip)};
  const h = scene.diff, rects = [a, b].map(fr => {
    const [x, y] = fr.at(h.x, h.y), [x2, y2] = fr.at(h.x + h.w, h.y + h.h);
    const r = createRef<Rect>();
    view.add(<Rect ref={r} position={P((x + x2) / 2, (y + y2) / 2)} width={x2 - x} height={y2 - y} stroke={C.accent} lineWidth={LW + 2} />);
    return drawOn(r(), 18);
  });
  R.diff = function* () { yield* all(rects[0](), rects[1]()); };
  R.note = rev(view, [text(960, 820, scene.note, 34, {align: 'c', color: C.sub})]);
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- ゆっくり寄るイラスト
export const imgzoom = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const f = full(view, scene, scene.image);
  const [fx, fy] = scene.focus as [number, number], Z = 1.18;
  const R: Reveals = {};
  R.zoom = () => all(f.img.scale(Z, sec(150), easeInOutSine), f.img.position([-(fx - 0.5) * 1920 * (Z - 1), -(fy - 0.5) * 1080 * (Z - 1)], sec(150), easeInOutSine));
  yield* runScene(view, scene, R);
});
