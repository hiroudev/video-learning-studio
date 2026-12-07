// レビュー役（Codex など）に見てもらう。結果は決まった形（schemas/review.schema.json）で受け取り、合否に使う。
//   review outline <series>   … 骨子（brief.yaml・series.md・sources.md）
//   review script <video>     … 台本（script.md と、出典の要点 sources.md）
//   review final <video>      … 完成動画の一覧画像（sheet.jpg）と点検結果
// 失敗・タイムアウト・kind: none は「未レビュー」と記録し、「指摘なし」とは区別する。
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT, courseDir, jstIso, jstStamp, providers, sha256, videoDir, writeJson} from './lib/common.mjs';
import {codexExec} from './lib/codex.mjs';
import {assertAllowed} from './lib/policy.mjs';
import {currentInputs, loadMeta, loadState, paths, saveState, status} from './lib/video.mjs';
import {recordCodex} from './usage.mjs';

const COMMON = `あなたは社内研修動画のレビュアーです。日本語で答えてください。
- 対象者は社員。従来の教材ややり方を下げる言い方（「古い」「遅れている」など）は指摘してください。
- 直すべき点だけを指摘し、好みの問題は severity: low にしてください。重大な事実誤り・誤解を招く表現・公開できない内容は high。
- 指摘には場所（シーン ID / segment ID など）と根拠を必ず書いてください。確かめられなかったことは unchecked に書いてください。
- 指摘が無ければ status: ok、findings は空にしてください。`;

const VIEW = {
  outline: `骨子を見てください。観点: 対象者と前提知識に対して順番と粒度が合っているか、到達行動に届くか、回どうしの抜け・重複、1本の長さと全体の上限に収まるか、資料の範囲を超えた主張がないか。`,
  script: `台本を見てください。観点: (1) 事実の誤りの疑い（出典番号 S1… と要点を照らす。出典の無い断定は指摘）、(2) わかりにくい所（用語の説明不足、1文が長い、話の飛躍）、(3) 画面（型と表示内容）と話が対応しているか、(4) 字幕として読みやすいか（1文60字以内が目安）、(5) 従来のやり方を下げる言い方、(6) 画面が話の中身を見せているか（型の空欄を埋めただけで、どの話にも当てはまる一般論の図になっていないか。仕組み・因果のシーンは、字幕を消して図だけで何が起きたか追えるか。episode.md があれば、ねらいと画面の設計が scenes に反映されているか）。`,
  final: `完成動画の一覧画像（各シーンの完成状態、左上から右へシーン順）と点検結果を見てください。観点: 文字の詰まり・はみ出し、強調や装飾の多さ、左の色線つきカードや意味のない丸いラベルのような「AI っぽい」装飾、読みにくい配色、画面どうしの一貫性。`,
};

function sourcesFor(series) {
  const f = join(courseDir(series), 'sources.md');
  return existsSync(f) ? readFileSync(f, 'utf8') : '（sources.md がありません）';
}

export async function main([target, id]) {
  const cfg = providers().review ?? {kind: 'none'};
  let series, files = [], images = [], outDir, inputHash;
  if (target === 'outline') {
    series = id;
    const d = courseDir(series);
    files = ['brief.yaml', 'series.md', 'sources.md'].map((f) => [f, join(d, f)]);
    outDir = join(d, 'reviews');
  } else if (['script', 'final'].includes(target)) {
    const p = paths(id), meta = loadMeta(id);
    series = meta.series?.id ?? meta.project.id;
    outDir = p.reviews;
    // 見る物（script.md・sheet.jpg）が今の台本・動画から作られたものでなければ、レビューしない
    const st = status(id).stages;
    if (target === 'script' && st.audio !== 'done') throw new Error('script.md が今の台本から作られていません。先に audio を実行してください');
    if (target === 'final' && st.check !== 'done') throw new Error('sheet.jpg が今の動画から作られていません。先に render と check を実行してください');
    files = [['script.md', p.script]];
    // 台本の下書き（ねらい・画面の設計）があれば一緒に見せる
    const ep = join(videoDir(id), 'episode.md');
    if (target === 'script' && existsSync(ep)) files.push(['episode.md（台本の下書き）', ep]);
    if (target === 'final') { files.push(['check.md', p.check]); images = [p.sheet]; }
  } else throw new Error('review outline <series> | script <video> | final <video>');
  for (const [n, f] of files) if (!existsSync(f)) throw new Error(`${n} がありません（${f}）`);
  const body = files.map(([n, f]) => `===== ${n} =====\n${readFileSync(f, 'utf8')}`).join('\n\n');
  const extra = target === 'script' ? `\n\n===== sources.md（出典の要点）=====\n${sourcesFor(series)}` : '';
  const prompt = `${COMMON}\n\n${VIEW[target]}\n\n${body}${extra}`;
  inputHash = sha256(prompt + images.map((i) => readFileSync(i).toString('base64')).join(''));
  mkdirSync(outDir, {recursive: true});
  const stamp = jstStamp();
  const base = join(outDir, `${target}-${stamp}`);
  let result;
  if ((cfg.kind ?? 'none') === 'none') {
    result = {status: 'unreviewed', reason: 'レビュー役が設定されていません（kind: none）'};
  } else if (cfg.kind === 'codex-cli') {
    assertAllowed(series, 'review');
    const r = codexExec(prompt, cfg, {schema: join(ROOT, 'schemas', 'review.schema.json'), outFile: `${base}.raw.json`, images});
    if (r.usage) recordCodex(r.usage, `review-${target}`, r.model ?? cfg.model ?? cfg.profile ?? 'codex');
    let parsed = null;
    try { parsed = JSON.parse(readFileSync(`${base}.raw.json`, 'utf8')); } catch { /* 失敗 */ }
    if (!r.ok || !parsed) result = {status: 'unreviewed', reason: r.timedOut ? 'タイムアウト' : `Codex の実行に失敗（${(r.stderr ?? '').slice(-300)}）`};
    else result = parsed;
  } else throw new Error(`未対応のレビュー役です: ${cfg.kind}`);
  result.reviewed_at = jstIso();
  result.reviewer = cfg.kind === 'none' ? null : {kind: cfg.kind, profile: cfg.profile ?? null, model: cfg.model ?? null};
  result.input_hash = inputHash;
  writeJson(`${base}.json`, result);
  const high = (result.findings ?? []).filter((f) => f.severity === 'high').length;
  const md = [`# レビュー（${target}）${id}`, '', `- 結果: ${result.status}${result.reason ? `（${result.reason}）` : ''}`, `- 所見: ${result.summary ?? '-'}`, '',
    ...(result.findings ?? []).map((f) => `- **${f.severity}** ${f.location}: ${f.problem}\n  - 根拠: ${f.evidence}\n  - 案: ${f.suggestion}`),
    ...(result.unchecked?.length ? ['', '確かめられなかったこと:', ...result.unchecked.map((u) => `- ${u}`)] : [])];
  writeFileSync(`${base}.md`, md.join('\n') + '\n');
  if (target !== 'outline') {
    const s = loadState(id);
    s.reviews ??= {};
    s.reviews[target] = {status: result.status, high, file: `reviews/${target}-${stamp}.md`, input: target === 'script' ? currentInputs(id).script : currentInputs(id).video, at: result.reviewed_at};
    saveState(id, s);
  }
  console.log(md.join('\n'));
}
