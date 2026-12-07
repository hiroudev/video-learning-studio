// 図の中の文字を枠に収める（改行・縮小・収まらないときの判定）。
// 描画（ブラウザ、実際の書体で幅を測る）と、描画前の点検（Node、幅を少し大きめに見積もる）の両方から使う。
// 文字を黙って切ることはしない。収まらなければ ok: false と理由を返し、呼び出し側が止める・警告する。

// 行頭に置かない文字（閉じ括弧・句読点・小書きなど）と、行末に置かない文字（開き括弧）
const NO_START = new Set([...'、。，．,.!?！？）)]］｝」』】〉》〕ー〜…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ%％・:：;；']);
const NO_END = new Set([...'（([［｛「『【〈《〔']);
const isWide = (ch) => /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦　-〿぀-ヿ]/.test(ch);
// 英数字の並び（単語・数値・数値＋単位）は分けない。「1000円」「v2.1」「HTTP/2」なども1つの塊として扱う
const isWordChar = (ch) => /[A-Za-z0-9_.\-+/#%$@&'’]/.test(ch);

/** 改行してよい位置で区切った「塊」の列（明示改行 \n は別に扱う） */
export function tokens(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (isWordChar(ch)) {
      let j = i;
      while (j < s.length && isWordChar(s[j])) j++;
      // 数字の直後の単位（円・件・個・人・% など1文字）は数字と離さない
      if (/[0-9]$/.test(s.slice(i, j)) && j < s.length && /[円件個人回分秒時日月年歳本枚台倍％%]/.test(s[j])) j++;
      out.push(s.slice(i, j)); i = j; continue;
    }
    if (ch === ' ') { out.push(' '); i++; continue; }
    out.push(ch); i++;
  }
  // 禁則: 行頭禁止の文字は前の塊にくっつけ、行末禁止の文字は次の塊にくっつける
  const merged = [];
  for (const t of out) {
    if (merged.length && NO_START.has(t[0])) merged[merged.length - 1] += t;
    else if (merged.length && NO_END.has(merged[merged.length - 1].slice(-1))) merged[merged.length - 1] += t;
    else merged.push(t);
  }
  return merged;
}

/** 幅の見積もり（Node 用）。全角は 1.0em、英数字は 0.62em、空白は 0.3em。実際より少し大きめになるようにしている */
export function estimateWidth(s, size, bold = false) {
  let w = 0;
  for (const ch of s) w += ch === ' ' ? 0.3 : isWide(ch) ? 1.0 : /[A-Z@#%&mwMW]/.test(ch) ? 0.72 : 0.62;
  return w * size * (bold ? 1.04 : 1);
}

const cls = (t) => (t === ' ' ? 'S' : /^[A-Za-z0-9]/.test(t) ? 'A' : /^[\u3040-\u309F]/.test(t) ? 'H' : /^[\u30A0-\u30FF\uFF66-\uFF9F]/.test(t) ? 'K' : 'C');

/**
 * 文節に近い「句」に分ける（形態素解析はしない簡易版）。
 * ひらがなの後に漢字・カタカナ・英数字が来る所、空白、英数字とそれ以外の境目で区切る。
 * 例: 「二人が同じ残高を読む」→ 二人が / 同じ / 残高を / 読む、「シングルトンの落とし穴」→ シングルトンの / 落とし / 穴
 */
export function phrases(s) {
  const out = [];
  let prev = null;
  for (const t of tokens(s)) {
    const c = cls(t);
    const brk = !out.length || c === 'S' || prev === 'S' || (prev === 'H' && c !== 'H') || (prev !== 'A' && c === 'A') || (prev === 'A' && c !== 'A' && c !== 'H');
    if (brk) out.push([t]); else out[out.length - 1].push(t);
    prev = c;
  }
  return out.map((p) => p.join(''));
}

/**
 * 決まった文字サイズで、幅 maxW に収まるよう行に分ける。
 * strict: 句の途中では改行しない（句が幅を超えれば overflow）。strict でなければ、幅を超える句だけ文字の境目で分ける。
 */
export function wrapAt(s, size, maxW, measure, {strict = false} = {}) {
  const lines = [];
  for (const para of String(s).split('\n')) {
    let cur = '';
    const push = (t) => {
      const next = cur + t;
      if (!cur || measure(next.trimEnd(), size) <= maxW) { cur = next; return; }
      lines.push(cur.trimEnd());
      cur = t === ' ' ? '' : t;
    };
    for (const ph of phrases(para)) {
      if (!strict && measure(ph.trim(), size) > maxW) { for (const t of tokens(ph)) push(t); continue; }
      push(ph);
    }
    lines.push(cur.trimEnd());
  }
  const widest = Math.max(...lines.map((l) => measure(l, size)));
  return {lines, widest, overflow: widest > maxW + 0.5};
}

/**
 * 枠（maxW × maxH）に収まる文字サイズと改行を決める。
 * size: 基本の大きさ。収まらなければ step ずつ minSize まで縮める。maxLines を超える改行はしない。
 * 戻り値: {ok, size, lines, shrunk, reason}
 */
export function fitText(s, {maxW, maxH = Infinity, size, minSize = Math.round(size * 0.75), maxLines = 3, lineHeight = 1.3, step = 2, measure}) {
  let last = null;
  // まず句の途中で切らずに収まる大きさを探し、無ければ語の途中でも改行する
  for (const strict of [true, false]) {
    for (let fs = size; fs >= minSize; fs -= step) {
      const r = wrapAt(s, fs, maxW, measure, {strict});
      const h = r.lines.length * fs * lineHeight;
      if (!strict || !last) last = {fs, r, h};
      if (!r.overflow && r.lines.length <= maxLines && h <= maxH) return {ok: true, size: fs, lines: r.lines, shrunk: fs < size, height: h, midword: !strict};
    }
  }
  const {fs, r, h} = last;
  const reason = r.overflow ? `1語が長すぎて幅 ${Math.round(maxW)}px に収まりません（「${r.lines.find((l) => measure(l, fs) > maxW)}」）`
    : r.lines.length > maxLines ? `${maxLines} 行に収まりません（最小 ${minSize}px で ${r.lines.length} 行）`
      : `高さ ${Math.round(maxH)}px に収まりません（最小 ${minSize}px で ${Math.round(h)}px）`;
  return {ok: false, size: fs, lines: r.lines, shrunk: true, reason};
}

/**
 * 横に並べる箱の幅を決める。areaW に n 個と間隔 gap が収まらないとき（箱幅が minW 未満）は ok: false
 */
export function rowLayout(n, {areaW = 1680, gap, maxW, minW}) {
  const w = Math.min(maxW, (areaW - (n - 1) * gap) / n);
  return {ok: w >= minW, w, x0: 960 - (n * w + (n - 1) * gap) / 2, reason: w >= minW ? null : `${n} 個は画面幅に収まりません（1個あたり ${Math.round(w)}px、最低 ${minW}px）`};
}

// 型ごとの寸法（描画と点検で同じ値を使う）
export const DIM = {
  // h は最小の高さ。文字が多いときは hMax まで全部の箱を同じ高さで伸ばす
  build: {gap: 110, maxW: 330, minW: 200, h: 130, hMax: 210, pad: 20, size: 40, minSize: 28, maxLines: 3, markW: 640, markSize: 36, markMin: 28},
  map: {gap: 60, maxW: 330, minW: 180, h: 120, hMax: 170, pad: 16, size: 40, minSize: 28, maxLines: 3},
  flow: {actorW: 300, actorSize: 36, actorMin: 26, labelSize: 30, labelMin: 24, pitch: 480, maxActors: 3, maxMessages: 5},
};

/** 箱に入れるラベルをまとめて収め、全部が入る共通の高さを返す（h〜hMax）。収まらないものは problems に */
export function fitBoxes(labels, {w, h, hMax, pad, size, minSize, maxLines, measure, lineHeight = 1.3}) {
  const fits = labels.map((s) => fitText(String(s ?? ''), {maxW: w - pad * 2, maxH: hMax - pad * 2, size, minSize, maxLines, lineHeight, measure}));
  const need = Math.max(0, ...fits.filter((r) => r.ok).map((r) => r.height));
  return {fits, h: Math.max(h, Math.ceil(need + pad * 2)), problems: fits.map((r, i) => (r.ok ? null : {i, reason: r.reason})).filter(Boolean)};
}

// ---------------------------------------------------------------- diagram（自由に組む図）の寸法と収め方
// 描画（scenes5.tsx）と点検（tools/lint.mjs）で同じ決まりを使う
export const DIAGRAM = {
  colors: ['ink', 'sub', 'line', 'accent', 'soft', 'panel', 'bg', 'onAccent'],
  box: {pad: 20, padY: 14, size: 34, minSize: 28, maxLines: 3, subSize: 26, subMin: 22, subLines: 2, gap: 8},
  text: {size: 32, minSize: 26, maxLines: 3},
  pill: {size: 30, padX: 24, padY: 10},
  note: {size: 40, minSize: 30, maxW: 1500},
  safe: {top: 170, bottom: 880, left: 40, right: 1880}, // 見出しの下〜字幕の上
};

/**
 * diagram の box の文字（text と sub）を箱に収める。measure(bold) は (s, size) => 幅 を返す関数を作る関数。
 * 戻り値: {ok, main, sub, height, reason, midword, shrunk}
 */
export function fitDiagramBox(e, measure) {
  const D = DIAGRAM.box, pad = e.pad ?? D.pad;
  const maxW = e.w - pad * 2, maxH = e.h - (e.pad_y ?? D.padY) * 2;
  const size = e.size ?? D.size, minSize = Math.min(size, D.minSize);
  const subSize = e.sub_size ?? D.subSize, subMin = Math.min(subSize, D.subMin);
  const fitSub = (room) => fitText(String(e.sub), {maxW, maxH: room, size: subSize, minSize: subMin, maxLines: D.subLines, measure: measure(false)});
  if (!e.text) {
    const sub = e.sub ? fitSub(maxH) : null;
    if (sub && !sub.ok) return {ok: false, reason: `sub: ${sub.reason}`, sub};
    return {ok: true, main: null, sub, height: sub?.height ?? 0, midword: !!sub?.midword, shrunk: !!sub?.shrunk};
  }
  // 本文を大きい順に試し、残りの高さに補足（sub）が入る最初の大きさを使う
  let fail = null;
  for (let fs = size; fs >= minSize; fs -= 2) {
    const main = fitText(String(e.text), {maxW, maxH, size: fs, minSize: fs, maxLines: D.maxLines, measure: measure(e.bold !== false)});
    if (!main.ok) { fail ??= {reason: main.reason, main}; continue; }
    if (!e.sub) return {ok: true, main: {...main, shrunk: fs < size}, sub: null, height: main.height, midword: main.midword, shrunk: fs < size};
    const sub = fitSub(maxH - main.height - D.gap);
    if (!sub.ok) { fail = {reason: `sub: ${sub.reason}`, main, sub}; continue; }
    return {ok: true, main, sub, height: main.height + D.gap + sub.height, midword: !!(main.midword || sub.midword), shrunk: fs < size || sub.shrunk};
  }
  return {ok: false, ...(fail ?? {reason: '収まりません'})};
}
