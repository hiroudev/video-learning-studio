// 共通部品。色・書体・線・角・動きの速さはすべて theme.json（= themes/<名前>.json）から読む。
// シーンのコードには色や秒数を直接書かない。これでトンマナを差し替えられる。
import {Audio, Img, Line, Node, Rect, Txt, View2D} from '@revideo/2d';
import {all, createRef, easeInOutSine, easeOutCubic, linear, sequence, useThread, ThreadGenerator} from '@revideo/core';
import manifestJson from './manifest.json';
import themeJson from './theme.json';
import silJson from './sil.json';
import {fitBoxes, fitText} from './layout.mjs';

export type Segment = {id: string; startFrame: number; durationFrames: number; audio: string; subtitle: string; show: string[]};
export type SceneDef = {id: string; pattern: string; title?: string; startFrame: number; durationFrames: number; segments: Segment[]; [k: string]: any};
export const manifest = manifestJson as unknown as {video: {fps: number; width: number; height: number}; scenes: SceneDef[]};
export const TH = themeJson as any;
export const C = TH.colors as Record<string, string>;
export const FONT = TH.font.family as string;
export const LW = TH.shape.lineWidth as number;
export const RAD = TH.shape.radius as number;
export const FPS = manifest.video.fps;
const EASES: Record<string, (t: number) => number> = {outCubic: easeOutCubic, inOutSine: easeInOutSine, linear};
export const EASE = EASES[TH.motion.ease] ?? easeOutCubic;
export const sec = (f: number) => f / FPS;
export const ENTER = sec(TH.motion.enterFrames);
export const P = (x: number, y: number): [number, number] => [x - 960, y - 540];

let fonts: Promise<unknown> | null = null;
export const loadFonts = () => (fonts ??= Promise.all([
  document.fonts.load(`400 40px "${FONT}"`), document.fonts.load(`700 40px "${FONT}"`), document.fonts.load(`500 40px "JetBrains Mono"`)]));

export function* waitUntilFrame(frame: number): ThreadGenerator {
  const thread = useThread();
  while (thread.fixed < sec(frame) - 1e-6) yield;
}

export type Reveals = Record<string, () => ThreadGenerator>;

/** 非表示にしておき、呼ばれたらその場でフェードインする（移動はしない。時間はトンマナで決まる） */
export function hideUntil(node: Node, rise = 0): () => ThreadGenerator {
  node.opacity(0);
  if (!rise) return () => node.opacity(1, ENTER, EASE);
  const y = node.position.y();
  node.position.y(y + rise);
  return () => all(node.opacity(1, ENTER, EASE), node.position.y(y, ENTER, EASE));
}

/** 渡した登場を1つずつ、前が終わってから順に出す */
export const seq = (...fs: (() => ThreadGenerator)[]) => function* () { for (const f of fs) yield* f(); };

/** 線を引くアクセント（線を描く型）。因果を見せる動きなので登場より長め */
export function drawOn(curve: any, frames = 24): () => ThreadGenerator {
  curve.end(0);
  return () => curve.end(1, sec(frames), easeInOutSine);
}

export const group = (view: View2D, els: any[]) => {
  const r = createRef<Node>();
  view.add(<Node ref={r}>{els}</Node>);
  return r();
};

/** 人のシルエット（肩の少し下まで）。画像は Codex 生成の形だけ使い、色はトンマナで塗る。
 *  kind: 1〜4（public/sil/sil<n>.png、白地を透過にしたもの）。cx: 中心x、by: 下端y、h: 高さ */
export const SIL_RATIO = silJson as Record<string, number>;
export const silhouette = (kind: number, cx: number, by: number, h: number, color: string, flip = false) => {
  const w = h * (SIL_RATIO[kind] ?? 1);
  return <Node cache position={P(cx, by - h / 2)} scale={[flip ? -1 : 1, 1]}>
    <Img src={`/sil/sil${kind}.png`} width={w} height={h} />
    <Rect width={w + 4} height={h + 4} fill={color} compositeOperation={'source-in'} />
  </Node>;
};

/** 吹き出し：本体と▽を1本の輪郭で描く（付け根に線が残らない）。tail は▽の先のx */
export const speech = (x: number, y: number, w: number, h: number, tail: number, fill: string, stroke: string) => (
  <Line points={[P(x, y), P(x + w, y), P(x + w, y + h), P(tail + 22, y + h), P(tail, y + h + 38), P(tail - 22, y + h), P(x, y + h)]}
    closed radius={Math.min(RAD, 8)} fill={fill} stroke={stroke} lineWidth={LW} lineJoin={'round'} />
);

/** 左上 (x,y) と幅・高さの箱。角はトンマナの radius */
export const box = (x: number, y: number, w: number, h: number, p: any = {}) => (
  <Rect position={P(x + w / 2, y + h / 2)} width={w} height={h} radius={RAD} {...p} />
);

/** 文字。align: l=左上, c=中央, cl=左中, cr=右中 */
export const text = (x: number, y: number, s: string, size: number, o: any = {}) => {
  const {bold, color, align, ...rest} = o;
  const off = ({c: [0, 0], cl: [-1, 0], cr: [1, 0], r: [1, -1]} as any)[align] ?? [-1, -1];
  return <Txt fontFamily={FONT} fontWeight={bold ? 700 : 400} fontSize={size} fill={color ?? C.ink}
    offset={off} position={P(x, y)} text={s} {...rest} />;
};

export const line = (pts: [number, number][], o: any = {}) => (
  <Line points={pts.map(([x, y]) => P(x, y))} stroke={o.color ?? C.ink} lineWidth={o.width ?? LW}
    endArrow={o.arrow} arrowSize={o.arrowSize ?? 14} lineCap={'round'} {...(o.ref ? {ref: o.ref} : {})} />
);

/** 見出し：左上に題名と細い区切り線（左の色線は使わない） */
function addHeader(view: View2D, scene: SceneDef) {
  if (!scene.title) return null;
  const n = group(view, [
    text(120, 64, scene.title, 50, {bold: true}),
    line([[120, 150], [1800, 150]], {color: C.line, width: 2}),
  ]);
  return hideUntil(n)();
}

/** 進行：見出し・注記・字幕・文ごとの音声。show に書かれた要素はその文の頭で出す */
export function* runScene(view: View2D, scene: SceneDef, R: Reveals): ThreadGenerator {
  const header = addHeader(view, scene);
  if (scene.tag) view.add(text(1800, 92, scene.tag, 28, {bold: true, color: C.sub, align: 'cr', stroke: C.bg, lineWidth: 8, strokeFirst: true}));
  if (scene.credit) view.add(text(1880, 1060, scene.credit, 22, {color: C.sub, align: 'cr', stroke: C.bg, lineWidth: 6, strokeFirst: true}));
  if (scene.notice) view.add(text(1800, scene.tag ? 186 : 92, `※ ${scene.notice}`, 26, {color: C.sub, align: 'cr'}));
  const refs = new Set(scene.segments.flatMap(s => s.show));
  const initial = Object.keys(R).filter(id => !refs.has(id)).map(id => R[id]());
  yield all(...(header ? [header] : []), ...(initial.length ? [sequence(sec(5), ...initial)] : []));

  const S = TH.subtitle, box_ = createRef<Rect>(), txt = createRef<Txt>();
  view.add(
    <Rect ref={box_} layout direction={'column'} alignItems={'center'} offset={[0, 1]} position={P(960, 1080 - 40)}
      fill={S.fill} radius={S.radius} padding={[14, 40]} opacity={0}
      stroke={S.border ?? null} lineWidth={S.border ? 2 : 0}>
      <Txt ref={txt} fontFamily={FONT} fontWeight={700} fontSize={S.size} lineHeight={'145%'} fill={S.color}
        textAlign={'center'} textWrap={'balance'} maxWidth={1560} text={''} />
    </Rect>,
  );
  for (const seg of scene.segments) {
    yield* waitUntilFrame(seg.startFrame);
    txt().text(seg.subtitle);
    box_().opacity(1);
    view.add(<Audio src={`/${seg.audio}`} play={true} />);
    // 同じ文で出す要素は、書いた順に前が終わってから出す
    const ids = seg.show.filter(id => R[id]);
    if (ids.length) yield (function* () { for (const id of ids) yield* R[id](); })();
  }
  yield* waitUntilFrame(scene.durationFrames);
}

// ---------------------------------------------------------------- 文字を枠に収める
let mctx: CanvasRenderingContext2D | null = null;
/** 実際の書体で文字幅を測る（loadFonts の後に使う） */
export const measureWith = (bold: boolean) => (s: string, size: number) => {
  mctx ??= document.createElement('canvas').getContext('2d')!;
  mctx.font = `${bold ? 700 : 400} ${size}px "${FONT}"`;
  return mctx.measureText(s).width;
};

/**
 * 枠に収まる大きさ・改行を決めて文字を作る。収まらないときは、シーン ID と場所を示して描画を止める（黙って切らない）。
 * x, y は中心。opts: maxW, maxH, size, minSize, maxLines, bold, color
 */
export function fitLabel(scene: SceneDef, where: string, x: number, y: number, s: string, opts: any) {
  const {maxW, maxH, size, minSize, maxLines, bold = false, lineHeight = 1.3} = opts;
  const r = fitText(String(s ?? ''), {maxW, maxH, size, minSize, maxLines, lineHeight, measure: measureWith(bold)});
  if (!r.ok) throw new Error(`[${scene.id}] ${where}「${s}」が収まりません: ${r.reason}`);
  return labelTxt(x, y, r, opts);
}

/** 収め方の決まった文字（fitText の結果）を置く */
export const labelTxt = (x: number, y: number, r: {size: number; lines: string[]}, opts: any = {}) => {
  const {bold = false, color, lineHeight = 1.3, anchor = 'center'} = opts;
  return <Txt fontFamily={FONT} fontWeight={bold ? 700 : 400} fontSize={r.size} lineHeight={r.size * lineHeight} fill={color ?? C.ink}
    textAlign={'center'} offset={anchor === 'bottom' ? [0, 1] : [0, 0]} position={P(x, y)} text={r.lines.join('\n')} />;
};

/** 横に並ぶ箱のラベルをまとめて収める。収まらなければシーン ID と場所を示して止める */
export function fitRow(scene: SceneDef, where: (i: number) => string, labels: string[], o: any) {
  const res = fitBoxes(labels, {...o, measure: measureWith(true)});
  if (res.problems.length) {
    const p = res.problems[0];
    throw new Error(`[${scene.id}] ${where(p.i)}「${labels[p.i]}」が収まりません: ${p.reason}`);
  }
  return res;
}
