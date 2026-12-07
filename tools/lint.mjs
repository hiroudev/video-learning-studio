// 描画前の入力点検。scenes.yaml を見て、図の文字がはみ出しそうな所・画面に収まらない数・型の取り違えを先に見つける。
//   node tools/mv.mjs lint <video>      （render の前にも自動で走る。error があれば描画しない）
// 文字幅は実際の書体ではなく「少し大きめの見積もり」で測る。ここを通っても見やすさの保証ではない。
// 描画時は実際の書体で測り直し、収まらなければシーン ID を示して止まる（engine/src/layout.mjs を共有）。
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {ENGINE, ROOT} from './lib/common.mjs';
import {loadScenes} from './lib/video.mjs';
import {DIAGRAM, DIM, estimateWidth, fitDiagramBox, fitText, rowLayout} from '../engine/src/layout.mjs';

const est = (bold) => (s, size) => estimateWidth(s, size, bold);

/** engine/src にある型の名前（export const <名前> = (scene) => makeScene2D…） */
export function knownPatterns() {
  const names = new Set();
  for (const f of readdirSync(join(ENGINE, 'src')).filter((x) => x.endsWith('.tsx'))) {
    for (const m of readFileSync(join(ENGINE, 'src', f), 'utf8').matchAll(/^export const (\w+) = \(scene: SceneDef\) => makeScene2D/gm)) names.add(m[1]);
  }
  return names;
}

/** 点検の本体（テストから直接呼べるよう、scenes の中身を受け取る） */
export function lintSpec(spec, {patterns = knownPatterns(), subtitle = {size: 40, maxW: 1560 - 80}} = {}) {
  const out = [];
  const add = (level, scene, where, msg) => out.push({level, scene, where, msg});
  // 見積もりは実際より大きめ。見積もりで収まらず、15% 小さく見ても収まらないものだけを error にし、
  // その間は「描画時に実際の書体で判定する」注意にする（描画時に収まらなければ、そこで止まる）
  const fit = (sc, where, s, o, bold = false) => {
    const r = fitText(String(s ?? ''), {...o, measure: est(bold)});
    if (!r.ok) {
      const loose = fitText(String(s ?? ''), {...o, measure: (x, size) => estimateWidth(x, size, bold) * 0.85});
      if (loose.ok) add('warn', sc.id, where, `「${s}」は見積もりでは収まらない可能性があります（${r.reason}）。描画時に実際の書体で判定します`);
      else add('error', sc.id, where, `「${s}」${r.reason}`);
    } else if (r.midword) add('warn', sc.id, where, `「${s}」は語の途中で改行します（${r.lines.join(' / ')}、見積もり）。短い言い方にするか、箱の数を減らしてください`);
    else if (r.shrunk) add('warn', sc.id, where, `「${s}」は ${o.size}px では収まらず ${r.size}px に縮めます（見積もり）`);
    return r;
  };
  const box = (D, w) => ({maxW: w - D.pad * 2, maxH: D.hMax - D.pad * 2, size: D.size, minSize: D.minSize, maxLines: D.maxLines});
  for (const sc of spec.scenes ?? []) {
    if (!patterns.has(sc.pattern)) { add('error', sc.id, 'pattern', `未知の型です: ${sc.pattern}`); continue; }
    if (sc.pattern === 'build') {
      const D = DIM.build, n = sc.nodes ?? [];
      const row = rowLayout(n.length, {gap: D.gap, maxW: D.maxW, minW: D.minW});
      if (!row.ok) add('error', sc.id, 'nodes', row.reason);
      else for (const nd of n) fit(sc, `ノード ${nd.id}`, nd.label, box(D, row.w), true);
      if (sc.mark && !n.some((x) => x.id === sc.mark)) add('error', sc.id, 'mark', `mark「${sc.mark}」が nodes にありません`);
      if (sc.mark_label) fit(sc, 'mark_label', sc.mark_label, {maxW: D.markW, maxH: 110, size: D.markSize, minSize: D.markMin, maxLines: 2}, true);
    }
    if (sc.pattern === 'map') {
      const D = DIM.map, st = sc.steps ?? [];
      const row = rowLayout(st.length, {gap: D.gap, maxW: D.maxW, minW: D.minW});
      if (!row.ok) add('error', sc.id, 'steps', row.reason);
      else st.forEach((s, i) => fit(sc, `steps[${i}]`, s, box(D, row.w), true));
      if (!(sc.current >= 0 && sc.current < st.length)) add('error', sc.id, 'current', `current が steps の範囲外です（${sc.current}）`);
    }
    if (sc.pattern === 'flow') {
      const D = DIM.flow, ac = sc.actors ?? [], ms = sc.messages ?? [];
      if (ac.length > D.maxActors) add('error', sc.id, 'actors', `登場者は ${D.maxActors} つまでです（${ac.length}）`);
      if (ms.length > D.maxMessages) add('error', sc.id, 'messages', `やり取りは ${D.maxMessages} 本までです（${ms.length}）。シーンを分けてください`);
      ac.forEach((a, i) => fit(sc, `actors[${i}]`, a, {maxW: D.actorW - 28, maxH: 72, size: D.actorSize, minSize: D.actorMin, maxLines: 2}, true));
      for (const m of ms) {
        if (!(m.from in ac) || !(m.to in ac) || m.from === m.to) { add('error', sc.id, `messages ${m.id}`, 'from / to が不正です'); continue; }
        fit(sc, `messages ${m.id}`, m.label, {maxW: Math.abs(m.to - m.from) * D.pitch - 48, maxH: 90, size: D.labelSize, minSize: D.labelMin, maxLines: 2});
      }
    }
    if (sc.pattern === 'diagram') lintDiagram(sc, add, fit);
    // 自動で収める仕組みが未対応の型：はみ出しの目安だけ見る（描画後に目視で確かめる）
    if (sc.pattern === 'compare') {
      for (const [i, r] of (sc.rows ?? []).entries()) {
        [[r[0], 400, 34, true], [r[1], 560, 38, false], [r[2], 560, 38, true]].forEach(([s, w, size, b], j) => {
          if (estimateWidth(String(s ?? ''), size, b) > w) add('warn', sc.id, `rows[${i}][${j}]`, `「${s}」は列幅を超えそうです（compare は自動で改行しません）`);
        });
      }
    }
    if (sc.pattern === 'code') {
      (sc.lines ?? []).forEach((l, i) => { if (String(l).length * 0.6 * 32 > 1200 - 150) add('warn', sc.id, `lines[${i}]`, `${String(l).length} 文字は枠を超えそうです（code は自動で折り返しません。1行 55 文字が目安）`); });
      if ((sc.lines ?? []).length > 10) add('warn', sc.id, 'lines', `${sc.lines.length} 行は画面に収まらない可能性があります（10 行まで）`);
    }
    // 字幕: 見積もりで3行以上になる文は、図に重なりやすい
    for (const sg of sc.segments ?? []) {
      const r = fitText(String(sg.sub ?? sg.text ?? ''), {maxW: subtitle.maxW, size: subtitle.size, minSize: subtitle.size, maxLines: 2, measure: est(true)});
      if (!r.ok) add('warn', sc.id, `字幕 ${sg.id ?? ''}`.trim(), `${r.lines.length} 行になりそうです（2 行まで。文を分けてください）`);
    }
  }
  return out;
}

const TYPES = new Set(['box', 'text', 'pill', 'arrow', 'line', 'circle', 'frame', 'note']);
const KEYS = new Set(['g', 't', 'x', 'y', 'w', 'h', 'r', 'pts', 'text', 'sub', 'size', 'sub_size', 'fill', 'stroke', 'color', 'sub_color', 'dash', 'width', 'align', 'bold', 'pad', 'pad_y', 'both']);

/** diagram（自由に組む図）の点検: 要素の種類・色・画面内に収まるか・箱の文字・show のグループ名 */
function lintDiagram(sc, add, fit) {
  const els = sc.elements ?? [], S = DIAGRAM.safe, groups = new Set();
  if (!els.length) add('error', sc.id, 'elements', 'elements がありません');
  if (els.length > 40) add('warn', sc.id, 'elements', `要素が ${els.length} 個あります。1画面に詰め込みすぎていないか確かめてください`);
  const top = sc.title ? S.top : 40;
  els.forEach((e, i) => {
    const at = `elements[${i}]${e.g ? `(${e.g})` : ''}`;
    if (e.g) groups.add(e.g);
    if (!TYPES.has(e.t)) { add('error', sc.id, at, `t「${e.t}」は使えません（${[...TYPES].join(', ')}）`); return; }
    // { } の中で「,」を含む文字を引用符で囲まないと、YAML がそこで切って別の項目にしてしまう
    const odd = Object.keys(e).filter((k) => !KEYS.has(k));
    if (odd.length) add('error', sc.id, at, `知らない項目 ${odd.join(', ')} があります。{ } の中で「,」や「:」を含む文字は "…" で囲んでください`);
    for (const k of ['fill', 'stroke', 'color', 'sub_color']) {
      const v = e[k];
      if (v !== undefined && !(k === 'stroke' && v === 'none') && !DIAGRAM.colors.includes(v)) add('error', sc.id, at, `${k}「${v}」は使えません（トンマナの名前 ${DIAGRAM.colors.join(', ')} から選ぶ）`);
    }
    // 位置: 画面外は error、見出し・字幕の帯にかかるものは warn
    const pts = e.t === 'arrow' || e.t === 'line' ? (e.pts ?? [])
      : e.t === 'circle' ? [[e.x - e.r, e.y - e.r], [e.x + e.r, e.y + e.r]]
        : e.t === 'note' ? [[960, e.y ?? 800]]
          : e.t === 'text' && e.w ? [[e.x, e.y], [e.x + e.w, e.y + (e.size ?? DIAGRAM.text.size) * 1.3]]
            : e.t === 'pill' ? (() => { const hw = estimateWidth(String(e.text ?? ''), e.size ?? DIAGRAM.pill.size, true) / 2 + DIAGRAM.pill.padX; return [[e.x - hw, e.y], [e.x + hw, e.y]]; })()
          : e.w && e.h ? [[e.x, e.y], [e.x + e.w, e.y + e.h]] : [[e.x, e.y]];
    if ((e.t === 'arrow' || e.t === 'line') && pts.length < 2) add('error', sc.id, at, 'pts に2点以上が必要です');
    if (['box', 'frame'].includes(e.t) && !(e.w > 0 && e.h > 0)) add('error', sc.id, at, 'w と h が必要です');
    if (pts.some(([x, y]) => !(Number.isFinite(x) && Number.isFinite(y)))) { add('error', sc.id, at, '座標が数値ではありません'); return; }
    if (pts.some(([x, y]) => x < 0 || x > 1920 || y < 0 || y > 1080)) add('error', sc.id, at, '画面（1920×1080）の外に出ます');
    else if (pts.some(([x, y]) => y < top || y > S.bottom || x < S.left || x > S.right)) add('warn', sc.id, at, `見出し・字幕の帯にかかります（目安: x ${S.left}〜${S.right}、y ${top}〜${S.bottom}）`);
    if (e.t === 'box' && (e.text || e.sub)) {
      const r = fitDiagramBox(e, est);
      if (!r.ok) {
        const loose = fitDiagramBox(e, (b) => (x, size) => estimateWidth(x, size, b) * 0.85);
        add(loose.ok ? 'warn' : 'error', sc.id, at, `箱「${e.text ?? e.sub}」${loose.ok ? 'は見積もりでは収まらない可能性があります' : 'が収まりません'}（${r.reason}）`);
      } else if (r.midword) add('warn', sc.id, at, `「${e.text ?? ''}${e.sub ? ` / ${e.sub}` : ''}」は語の途中で改行します（見積もり）`);
    }
    if (e.t === 'text' && e.w) fit(sc, at, e.text, {maxW: e.w, size: e.size ?? DIAGRAM.text.size, minSize: Math.min(e.size ?? DIAGRAM.text.size, DIAGRAM.text.minSize), maxLines: DIAGRAM.text.maxLines}, !!e.bold);
    if (e.t === 'text' && !e.w && estimateWidth(String(e.text ?? ''), e.size ?? DIAGRAM.text.size, !!e.bold) + (e.x ?? 0) > 1900) add('warn', sc.id, at, `「${e.text}」は画面の右端を超えそうです（w を書くと折り返します）`);
    if (e.t === 'note') fit(sc, at, e.text, {maxW: DIAGRAM.note.maxW - 80, size: e.size ?? DIAGRAM.note.size, minSize: Math.min(e.size ?? DIAGRAM.note.size, DIAGRAM.note.minSize), maxLines: 2}, true);
  });
  for (const sg of sc.segments ?? []) for (const id of sg.show ?? []) {
    if (!groups.has(id)) add('error', sc.id, `show ${sg.id ?? ''}`.trim(), `「${id}」という g の要素がありません`);
  }
}

export function main([id], opt = {}) {
  const spec = loadScenes(id);
  const theme = JSON.parse(readFileSync(join(ROOT, 'themes', `${spec.theme ?? 'standard'}.json`), 'utf8'));
  const items = lintSpec(spec, {subtitle: {size: theme.subtitle?.size ?? 40, maxW: 1560}});
  const errors = items.filter((x) => x.level === 'error'), warns = items.filter((x) => x.level === 'warn');
  for (const x of items) console.log(`${x.level === 'error' ? '✗' : '!'} [${x.scene}] ${x.where}: ${x.msg}`);
  console.log(`入力点検: エラー ${errors.length} 件 / 注意 ${warns.length} 件（文字幅は見積もり。通っても見やすさの保証ではありません。描画後に途中段階の画像を目で確かめてください）`);
  if (errors.length && !opt.quietFail) throw new Error('入力点検でエラーがありました。scenes.yaml を直してください');
  return items;
}
