// 実画面キャプチャを使う型。画像と要素の位置（boxes）は tools/capture.py が台帳に書く。
// 位置を手で測らないので、画面を撮り直しても囲みや番号がずれない。
import {Circle, Img, Line, Node, Rect, blur, makeScene2D} from '@revideo/2d';
import {all, createRef, easeInOutSine, easeOutCubic} from '@revideo/core';
import {box, C, drawOn, ENTER, EASE, group, hideUntil, LW, loadFonts, P, Reveals, runScene, SceneDef, sec, seq, text} from './common';

type Box = [number, number, number, number];
const halo = {stroke: C.bg, lineWidth: 8, strokeFirst: true};

/** キャプチャを (x,y,w) の枠に置く。枠の中だけで寄れるように、中身は inner（画面座標のまま使える）に入れる */
function shot(view: any, scene: SceneDef, x: number, y: number, w: number) {
  const info = scene.imageInfo[scene.image], h = info.h * (w / info.w);
  const fr = createRef<Rect>(), inner = createRef<Node>();
  const [fx, fy] = P(x + w / 2, y + h / 2);
  view.add(<Rect ref={fr} position={[fx, fy]} width={w} height={h} clip>
    <Node ref={inner} position={[-fx, -fy]}>
      <Img src={info.src} position={[fx, fy]} width={w} height={h} />
    </Node>
  </Rect>);
  const b = (name: string, pad = 8): Box => {
    const v = info.boxes[name]; if (!v) throw new Error(`boxes に ${name} がない（${scene.image}）`);
    return [x + v[0] * w - pad, y + v[1] * h - pad, v[2] * w + pad * 2, v[3] * h + pad * 2];
  };
  return {frame: fr(), inner: inner(), x, y, w, h, src: info.src, b};
}
type Shot = ReturnType<typeof shot>;
const border = (view: any, s: Shot) => { const g = group(view, [box(s.x, s.y, s.w, s.h, {stroke: C.line, lineWidth: 2, radius: 0})]); return hideUntil(g); };

/** 枠の外を暗くして、枠に線を引く */
function spotlight(s: Shot, [bx, by, bw, bh]: Box) {
  const parts = [[s.x, s.y, s.w, by - s.y], [s.x, by + bh, s.w, s.y + s.h - by - bh],
    [s.x, by, bx - s.x, bh], [bx + bw, by, s.x + s.w - bx - bw, bh]]
    .filter(([, , w, h]) => w > 0 && h > 0).map(([x, y, w, h]) => box(x, y, w, h, {fill: C.dim, radius: 0}));
  const g = createRef<Node>(), o = createRef<Rect>();
  s.inner.add(<Node ref={g} opacity={0}>{parts}</Node>);
  s.inner.add(<Rect ref={o} position={P(bx + bw / 2, by + bh / 2)} width={bw} height={bh} stroke={C.accent} lineWidth={LW + 2} />);
  const d = drawOn(o(), 22);
  return seq(() => g().opacity(1, sec(18), EASE), d);
}

/** 個人情報などをぼかして伏せる（元画像の同じ場所をぼかしたものを上に重ねる） */
function mask(s: Shot, [bx, by, bw, bh]: Box) {
  const r = createRef<Rect>();
  s.inner.add(<Rect ref={r} position={P(bx + bw / 2, by + bh / 2)} width={bw} height={bh} clip opacity={0}>
    <Img src={s.src} width={s.w} height={s.h} position={[s.x + s.w / 2 - (bx + bw / 2), s.y + s.h / 2 - (by + bh / 2)]} filters={[blur(9)]} />
  </Rect>);
  return () => r().opacity(1, ENTER, EASE);
}

/** 手順の番号：左上の角に番号の丸を出してから、要素を線で囲む */
function step(s: Shot, n: number, [bx, by, bw, bh]: Box) {
  const o = createRef<Rect>();
  s.inner.add(<Rect ref={o} position={P(bx + bw / 2, by + bh / 2)} width={bw} height={bh} stroke={C.accent} lineWidth={LW + 1} />);
  const d = drawOn(o(), 14);
  const g = group(s.inner as any, [
    <Circle position={P(bx, by)} size={46} fill={C.accent} />,
    text(bx, by + 1, String(n), 27, {bold: true, align: 'c', color: '#FFFFFF'}),
  ]);
  return seq(hideUntil(g), d);
}

// ---------------------------------------------------------------- 画面キャプチャで注目箇所を示す
export const shotfocus = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const s = shot(view, scene, 310, 170, 1300);
  const R: Reveals = {};
  const fr = hideUntil(s.frame), bd = border(view, s);
  R.image = () => all(fr(), bd());
  if (scene.mask) {
    const ms = (scene.mask as string[]).map(n => mask(s, s.b(n, 2)));
    R.mask = () => all(...ms.map(f => f()));
  }
  const steps = (scene.steps ?? []) as string[];
  if (steps.length) R.steps = seq(...steps.map((n, i) => step(s, i + 1, s.b(n))));
  if (scene.focus) R.focus = spotlight(s, s.b(scene.focus));
  yield* runScene(view, scene, R);
});

// ---------------------------------------------------------------- 画面キャプチャで操作を追う（カーソル → クリック → 寄る）
export const shotclick = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
  yield loadFonts();
  const s = shot(view, scene, 310, 170, 1300);
  const [bx, by, bw, bh] = s.b(scene.target, 6), tx = bx + bw / 2, ty = by + bh / 2;
  // 前の場面で伏せたところは、最初から伏せたまま出す
  const shows = [hideUntil(s.frame), border(view, s), ...((scene.mask ?? []) as string[]).map(n => mask(s, s.b(n, 2)))];
  const R: Reveals = {image: () => all(...shows.map(f => f()))};
  const ring = createRef<Circle>(), out = createRef<Rect>(), cur = createRef<Line>();
  s.inner.add(<Circle ref={ring} position={P(tx, ty)} size={20} stroke={C.accent} lineWidth={4} opacity={0} />);
  s.inner.add(<Rect ref={out} position={P(tx, ty)} width={bw} height={bh} stroke={C.accent} lineWidth={LW + 1} />);
  if (scene.label) R.label = hideUntil(group(s.inner as any, [text(bx + bw, by + bh + 30, scene.label, 30, {bold: true, align: 'cr', color: C.accent, ...halo})]));
  // カーソル（矢印）。先端が position の位置に来る形。いちばん上に置く
  s.inner.add(<Line ref={cur} points={[[0, 0], [0, 34], [9, 26], [16, 41], [22, 38], [15, 24], [26, 24]]} closed
    fill={'#FFFFFF'} stroke={'#111111'} lineWidth={2} position={P(960, 640)} opacity={0} />);
  const drawOut = drawOn(out(), 18);
  R.move = function* () {
    yield* cur().opacity(1, ENTER, EASE);
    yield* cur().position(P(tx - 4, ty - 2), sec(36), easeInOutSine);
    // クリックは1回だけ、輪が広がって消える
    ring().opacity(1);
    yield* all(ring().size(80, sec(14), easeOutCubic), ring().opacity(0, sec(14)));
    yield* drawOut();
  } as any;
  // 寄る：目標を枠の中央へ。ただし画像の端が枠の内側に入らない範囲で止める
  const Z = (scene.zoom as number) ?? 1.6;
  const [cx, cy] = P(tx, ty), [x0, y0] = P(s.x, s.y), [x1, y1] = P(s.x + s.w, s.y + s.h), [fcx, fcy] = P(s.x + s.w / 2, s.y + s.h / 2);
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const px = clamp(fcx - cx * Z, x1 * (1 - Z), x0 * (1 - Z)), py = clamp(fcy - cy * Z, y1 * (1 - Z), y0 * (1 - Z));
  // inner は position = -枠中心 で置いてあるので、その分を足す
  const [ix, iy] = [s.inner.position.x(), s.inner.position.y()];
  R.zoom = () => all(s.inner.scale(Z, sec(40), easeInOutSine), s.inner.position([ix + px, iy + py], sec(40), easeInOutSine));
  yield* runScene(view, scene, R);
});
