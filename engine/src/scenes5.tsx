// diagram: 決まった型に当てはめず、座標つきの要素を並べて図を組む型。
// 台本（episode.md）の「画面」に書いた図を、そのまま写すために使う。
// elements: [{g: 表示グループ, t: box|text|pill|arrow|line|circle|frame|note, ...}]
//   g が無い要素、または g がどの文の show にも無い要素は、シーンの最初から出す。
//   色はトンマナの名前（ink, sub, line, accent, soft, panel, bg, onAccent）だけ。色コードは書かない。
import {Circle, Line, Node, Rect, Txt, makeScene2D} from '@revideo/2d';
import {createRef} from '@revideo/core';
import {C, drawOn, ENTER, EASE, FONT, LW, loadFonts, measureWith, P, RAD, Reveals, runScene, SceneDef, seq, text} from './common';
import {DIAGRAM, fitDiagramBox, fitText} from './layout.mjs';

const col = (scene: SceneDef, c: string | undefined, d: string) => {
  const name = c ?? d;
  if (!DIAGRAM.colors.includes(name)) throw new Error(`[${scene.id}] 色「${name}」は使えません（${DIAGRAM.colors.join(', ')} から選ぶ）`);
  return C[name];
};
const dashOf = (e: any) => (e.dash ? [14, 10] : []);

/** 中心 (cx, cy) に、収め方の決まった複数行の文字を置く */
const lines = (cx: number, cy: number, r: {size: number; lines: string[]}, o: {bold?: boolean; color: string; left?: number}) => (
  <Txt fontFamily={FONT} fontWeight={o.bold ? 700 : 400} fontSize={r.size} lineHeight={r.size * 1.3} fill={o.color}
    textAlign={o.left !== undefined ? 'left' : 'center'} offset={o.left !== undefined ? [-1, 0] : [0, 0]}
    position={P(o.left ?? cx, cy)} text={r.lines.join('\n')} />
);

function boxEl(scene: SceneDef, e: any, i: number) {
  const f = fitDiagramBox(e, measureWith);
  if (!f.ok) throw new Error(`[${scene.id}] elements[${i}] の箱「${e.text ?? e.sub}」が収まりません: ${f.reason}`);
  const cx = e.x + e.w / 2, cy = e.y + e.h / 2, top = cy - f.height / 2;
  const left = e.align === 'left' ? e.x + (e.pad ?? DIAGRAM.box.pad) : undefined;
  const els: any[] = [
    <Rect position={P(cx, cy)} width={e.w} height={e.h} radius={RAD} fill={col(scene, e.fill, 'panel')}
      stroke={e.stroke === 'none' ? null : col(scene, e.stroke, 'line')} lineWidth={e.stroke === 'none' ? 0 : (e.width ?? LW)} lineDash={dashOf(e)} />,
  ];
  if (f.main) els.push(lines(cx, top + f.main.height / 2, f.main, {bold: e.bold !== false, color: col(scene, e.color, 'ink'), left}));
  if (f.sub) els.push(lines(cx, top + (f.main ? f.main.height + DIAGRAM.box.gap : 0) + f.sub.height / 2, f.sub, {color: col(scene, e.sub_color, 'sub'), left}));
  return els;
}

function textEl(scene: SceneDef, e: any, i: number) {
  const D = DIAGRAM.text, color = col(scene, e.color, 'ink');
  if (!e.w) return [text(e.x, e.y, String(e.text), e.size ?? D.size, {bold: !!e.bold, color, align: e.align ?? 'l'})];
  const r = fitText(String(e.text), {maxW: e.w, size: e.size ?? D.size, minSize: Math.min(e.size ?? D.size, D.minSize), maxLines: D.maxLines, measure: measureWith(!!e.bold)});
  if (!r.ok) throw new Error(`[${scene.id}] elements[${i}] の文字「${e.text}」が収まりません: ${r.reason}`);
  // w があるときは (x, y) を左上として、幅 w の中で折り返す（align: center なら幅の中央にそろえる）
  const center = e.align === 'center' || e.align === 'c';
  return [lines(e.x + e.w / 2, e.y + r.height / 2, r, {bold: !!e.bold, color, left: center ? undefined : e.x})];
}

function pillEl(scene: SceneDef, e: any) {
  const D = DIAGRAM.pill;
  return [
    <Rect layout padding={[D.padY, D.padX]} position={P(e.x, e.y)} radius={RAD} fill={col(scene, e.fill, 'accent')}>
      <Txt fontFamily={FONT} fontWeight={700} fontSize={e.size ?? D.size} fill={col(scene, e.color, 'onAccent')} text={String(e.text)} />
    </Rect>,
  ];
}

function noteEl(scene: SceneDef, e: any, i: number) {
  const D = DIAGRAM.note;
  const r = fitText(String(e.text), {maxW: D.maxW - 80, size: e.size ?? D.size, minSize: Math.min(e.size ?? D.size, D.minSize), maxLines: 2, measure: measureWith(true)});
  if (!r.ok) throw new Error(`[${scene.id}] elements[${i}] の注記「${e.text}」が収まりません: ${r.reason}`);
  const w = Math.min(D.maxW, Math.max(...r.lines.map((l) => measureWith(true)(l, r.size))) + 80), h = r.height + 36, y = e.y ?? 800;
  return [
    <Rect position={P(960, y)} width={w} height={h} radius={RAD} fill={col(scene, e.fill, 'soft')} />,
    lines(960, y, r, {bold: true, color: col(scene, e.color, 'ink')}),
  ];
}

export const diagram = (scene: SceneDef) => makeScene2D(scene.id, function* (view) {
    yield loadFonts();
    const fades = new Map<string, any[]>();
    const frames = new Map<string, any[]>();
    const push = (m: Map<string, any[]>, g: string, v: any) => { if (!m.has(g)) m.set(g, []); m.get(g)!.push(v); };
    (scene.elements as any[] ?? []).forEach((e, i) => {
      const g = e.g ?? '_base';
      switch (e.t) {
        case 'box': boxEl(scene, e, i).forEach((n) => push(fades, g, n)); break;
        case 'text': textEl(scene, e, i).forEach((n) => push(fades, g, n)); break;
        case 'pill': pillEl(scene, e).forEach((n) => push(fades, g, n)); break;
        case 'note': noteEl(scene, e, i).forEach((n) => push(fades, g, n)); break;
        case 'arrow': case 'line':
          push(fades, g, <Line points={(e.pts as [number, number][]).map(([x, y]) => P(x, y))} stroke={col(scene, e.color, 'ink')}
            lineWidth={e.width ?? LW + 1} endArrow={e.t === 'arrow'} startArrow={!!e.both} arrowSize={16} lineCap={'round'} lineDash={dashOf(e)} />);
          break;
        case 'circle':
          push(fades, g, <Circle position={P(e.x, e.y)} size={e.r * 2} fill={col(scene, e.fill, 'accent')} />);
          if (e.text) push(fades, g, text(e.x, e.y, String(e.text), e.size ?? 30, {bold: true, color: col(scene, e.color, 'onAccent'), align: 'c'}));
          break;
        case 'frame': push(frames, g, {...e, color: col(scene, e.color, 'accent')}); break; // 強調の囲み。あとで最前面に置く
        default: throw new Error(`[${scene.id}] elements[${i}] の t「${e.t}」は使えません（box, text, pill, arrow, line, circle, frame, note）`);
      }
    });
    const R: Reveals = {};
    const steps = new Map<string, (() => any)[]>();
    for (const [g, els] of fades) {
      const n = createRef<Node>();
      view.add(<Node ref={n} opacity={0}>{els}</Node>);
      steps.set(g, [() => n().opacity(1, ENTER, EASE)]);
    }
    // 囲みはグループの他の要素が出たあとに線を引く（最前面）
    for (const [g, fs] of frames) for (const e of fs) {
      const r = createRef<Rect>();
      view.add(<Rect ref={r} position={P(e.x + e.w / 2, e.y + e.h / 2)} width={e.w} height={e.h} radius={RAD}
        stroke={e.color} lineWidth={LW + 2} lineDash={dashOf(e)} />);
      if (!steps.has(g)) steps.set(g, []);
      steps.get(g)!.push(drawOn(r(), 22));
    }
    for (const [g, st] of steps) R[g] = seq(...st);
    yield* runScene(view, scene, R);
  });
