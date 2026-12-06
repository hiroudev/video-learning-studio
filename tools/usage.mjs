// 利用量と費用の目安。
//   mark start|end <series> <video|-> <stage>  … 工程の区切りを記録（スキルが工程の出入りで呼ぶ）
//   collect                                    … Claude Code の会話記録から利用量を拾う（Stop / SubagentStop フックから呼ぶ。手でも可）
//   report [<series>] [--video <id>]           … 動画別・工程別の集計を usage/report-*.md に書く
// 利用量は「区切りの時刻」で工程に当てはめる。どの区切りにも入らない利用は「未分類」として別に出す。
// 金額は config/prices.yaml の単価による目安で、請求額ではない。単価が無いものは「算定不可」と出す。
import {appendFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, closeSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {ROOT, jstIso, prices, readJson, writeJson} from './lib/common.mjs';

const U = join(ROOT, 'usage');
const F = {marks: join(U, 'marks.jsonl'), claude: join(U, 'claude.jsonl'), codex: join(U, 'codex.jsonl'), images: join(U, 'images.jsonl'), cursors: join(U, 'cursors.json'), gaps: join(U, 'gaps.jsonl')};
const append = (f, o) => { mkdirSync(U, {recursive: true}); appendFileSync(f, JSON.stringify(o) + '\n'); };
// Claude Code から呼ばれたときの会話 ID。工程の区切りと利用量を同じ会話どうしで結びつける（別の会話の分を混ぜない）
const SESSION = process.env.CLAUDE_CODE_SESSION_ID || null;
const sameSession = (a, b) => !a || !b || a === b;
const readLines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

export function mark(event, series, video, stage) {
  if (!['start', 'end'].includes(event)) throw new Error('mark は start か end');
  append(F.marks, {t: new Date().toISOString(), event, series, video: video === '-' ? null : video, stage, session: SESSION});
}

/** いま開いている工程（直近の start で、まだ end していないもの） */
export function currentContext(session = SESSION) {
  const open = new Map();
  for (const m of readLines(F.marks)) {
    if (!sameSession(m.session, session)) continue;
    const k = `${m.series}/${m.video}/${m.stage}`;
    if (m.event === 'start') open.set(k, m); else open.delete(k);
  }
  return [...open.values()].at(-1) ?? null;
}

const ctxOf = () => { const c = currentContext(); return c ? {series: c.series, video: c.video, stage: c.stage} : null; };
export function recordCodex(usage, purpose, model) {
  append(F.codex, {t: new Date().toISOString(), purpose, model, session: SESSION, ctx: ctxOf(), ...usage});
}
export function recordImages(provider, generated, purpose) {
  append(F.images, {t: new Date().toISOString(), provider, generated, purpose, session: SESSION, ctx: ctxOf()});
}

/** 会話記録（JSONL）の増えた分だけを読む。書きかけの最後の行は次回に回す */
function scanFile(file, cursors, out, gaps) {
  const size = statSync(file).size;
  const from = cursors[file] ?? 0;
  if (size <= from) return;
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(size - from);
  readSync(fd, buf, 0, buf.length, from);
  closeSync(fd);
  const lastNl = buf.lastIndexOf(0x0a);
  if (lastNl < 0) return;
  for (const line of buf.subarray(0, lastNl).toString('utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let d;
    try { d = JSON.parse(line); } catch { gaps.push({file, reason: 'parse'}); continue; }
    const u = d?.message?.usage;
    if (d.type !== 'assistant' || !u) continue;
    if (typeof u.input_tokens !== 'number' || typeof u.output_tokens !== 'number') { gaps.push({file, reason: 'shape', id: d.message?.id}); continue; }
    out.push({
      t: d.timestamp, session: d.sessionId, id: d.message.id ?? d.requestId, model: d.message.model,
      input: u.input_tokens, output: u.output_tokens, cache_read: u.cache_read_input_tokens ?? 0,
      cache_write_5m: u.cache_creation?.ephemeral_5m_input_tokens ?? (u.cache_creation ? 0 : u.cache_creation_input_tokens ?? 0),
      cache_write_1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
      web_search: u.server_tool_use?.web_search_requests ?? 0,
    });
  }
  cursors[file] = from + lastNl + 1;
}

function transcriptFiles(dir) {
  const files = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f.endsWith('.jsonl')) files.push(p);
    else if (existsSync(join(p, 'subagents'))) for (const s of readdirSync(join(p, 'subagents'))) if (s.endsWith('.jsonl')) files.push(join(p, 'subagents', s));
  }
  return files;
}

/** フックから: 標準入力の JSON に transcript_path がある。手で呼ぶときは --dir で会話記録のフォルダを渡す */
export async function collect(opt) {
  let dir = opt.dir;
  if (!dir && !process.stdin.isTTY) {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    try { const j = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (j.transcript_path) dir = dirname(j.transcript_path); } catch { /* 空 */ }
  }
  dir ??= readJson(F.cursors, {})._dir;
  if (!dir || !existsSync(dir)) return; // フックは失敗させない
  const cursors = readJson(F.cursors, {});
  cursors._dir = dir;
  const out = [], gaps = [];
  for (const f of transcriptFiles(dir)) scanFile(f, cursors, out, gaps);
  mkdirSync(U, {recursive: true});
  if (out.length) appendFileSync(F.claude, out.map((o) => JSON.stringify(o)).join('\n') + '\n');
  for (const g of gaps) append(F.gaps, {...g, at: jstIso()});
  writeJson(F.cursors, cursors);
}

// ---- 集計 ----------------------------------------------------------------------
function intervals() {
  const ms = readLines(F.marks).sort((a, b) => a.t.localeCompare(b.t));
  const res = [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (m.event !== 'start') continue;
    const end = ms.slice(i + 1).find((x) => x.series === m.series && x.video === m.video && x.stage === m.stage && x.event === 'end');
    const nextStart = ms.slice(i + 1).find((x) => x.event === 'start' && sameSession(x.session, m.session));
    const until = [end?.t, nextStart?.t].filter(Boolean).sort()[0] ?? '9999';
    res.push({...m, until});
  }
  return res;
}
const where = (iv, t, session) => [...iv].reverse().find((x) => x.t <= t && t < x.until && sameSession(x.session, session)) ?? null;
// 道具が記録した利用量は、記録時に開いていた工程（ctx）をそのまま使う
const placeOf = (iv, r) => (r.ctx ? {...r.ctx} : where(iv, r.t, r.session));

function priceFor(table, model) {
  if (!table || !model) return null;
  const base = model.replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
  return table[model] ?? table[base] ?? null;
}

function cost(rec, kind, P) {
  if (kind === 'claude') {
    const p = priceFor(P.claude, rec.model);
    if (!p) return null;
    return (rec.input * p.input + rec.output * p.output + rec.cache_read * p.cache_read + rec.cache_write_5m * p.cache_write_5m + rec.cache_write_1h * p.cache_write_1h) / 1e6
      + rec.web_search * (P.web_search_per_1000 ?? 0) / 1000;
  }
  if (kind === 'codex') {
    const p = priceFor(P.codex, rec.model);
    if (!p || p.input == null) return null;
    const cached = rec.cached_input_tokens ?? 0;
    return ((rec.input_tokens - cached) * p.input + cached * (p.cached_input ?? p.input) + rec.output_tokens * p.output) / 1e6;
  }
  if (kind === 'images') {
    const p = P.images?.[rec.provider];
    return p == null ? null : rec.generated * p;
  }
  return null;
}

export function report(series, opt) {
  const P = prices(), iv = intervals();
  const first = iv[0]?.t ?? '0000';
  const dedup = new Map();
  for (const r of readLines(F.claude)) if (r.t >= first) dedup.set(r.id, r); // 同じ応答は最後の行だけ
  const rows = new Map();
  const add = (ctx, kind, rec) => {
    const key = ctx ? `${ctx.video ?? '（シリーズ共通）'}\t${ctx.stage}` : '（未分類）\t-';
    if (series && (!ctx || ctx.series !== series)) return; // シリーズ指定時は、そのシリーズの工程に入った分だけ
    if (ctx && opt.video && ctx.video !== opt.video) return;
    const r = rows.get(key) ?? {claudeIn: 0, claudeOut: 0, claudeCache: 0, codexRuns: 0, codexTok: 0, images: 0, usd: 0, unknown: 0};
    const c = cost(rec, kind, P);
    if (c == null) r.unknown++; else r.usd += c;
    if (kind === 'claude') { r.claudeIn += rec.input + rec.cache_write_5m + rec.cache_write_1h; r.claudeOut += rec.output; r.claudeCache += rec.cache_read; }
    if (kind === 'codex') { r.codexRuns++; r.codexTok += rec.input_tokens + rec.output_tokens; }
    if (kind === 'images') r.images += rec.generated;
    rows.set(key, r);
  };
  for (const r of dedup.values()) add(where(iv, r.t, r.session), 'claude', r);
  for (const r of readLines(F.codex)) add(placeOf(iv, r), 'codex', r);
  for (const r of readLines(F.images)) add(placeOf(iv, r), 'images', r);
  const fx = P.fx_jpy_per_usd ?? null;
  const yen = (usd) => (fx ? `約 ¥${Math.round(usd * fx).toLocaleString('ja-JP')}` : `約 $${usd.toFixed(2)}`);
  const M = (n) => (n / 1e6).toFixed(2);
  const lines = [`# 利用量と費用の目安${series ? `（${series}${opt.video ? ` / ${opt.video}` : ''}）` : ''}`, '',
    `作成: ${jstIso()} / 単価: config/prices.yaml（${P.effective ?? '日付なし'}）${fx ? ` / 為替 1USD=${fx}円` : ''}`, '',
    '金額は単価表による目安で、請求額ではありません。サブスクリプションで使った分は「従量課金ならいくらか」の参考額です。', '',
    '| 動画 | 工程 | Claude 入力 (M tok) | Claude キャッシュ読み (M tok) | Claude 出力 (M tok) | Codex | 画像 | 金額の目安 | 算定不可 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
  let total = 0, unknown = 0;
  for (const [k, r] of [...rows.entries()].sort()) {
    const [v, s] = k.split('\t');
    total += r.usd; unknown += r.unknown;
    lines.push(`| ${v} | ${s} | ${M(r.claudeIn)} | ${M(r.claudeCache)} | ${M(r.claudeOut)} | ${r.codexRuns}回 | ${r.images}枚 | ${yen(r.usd)} | ${r.unknown || ''} |`);
  }
  const gaps = readLines(F.gaps).length;
  lines.push('', `合計 ${yen(total)}（算定不可 ${unknown} 件、読めなかった記録 ${gaps} 件）`);
  mkdirSync(U, {recursive: true});
  const name = join(U, `report-${series ?? 'all'}${opt.video ? `-${opt.video}` : ''}.md`);
  writeFileSync(name, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  return name;
}

export async function main([sub, ...rest], opt) {
  if (sub === 'mark') return mark(...rest);
  if (sub === 'collect') return collect(opt);
  if (sub === 'report') return report(rest[0], opt);
  throw new Error('usage mark|collect|report');
}
