#!/usr/bin/env node
// /make-video の道具の入口。node tools/mv.mjs <コマンド> …
//   setup / doctor [--network|--full]                 初回セットアップと確認
//   policy check <series>                             資料の扱いと送信先の確認（資料を読む前に）
//   catalog [--theme <名前>]                          表現パターン集（カタログ動画）を手元で作り直す
//   lint <id>                                          描画前の入力点検（図の文字のはみ出し・数の上限・字幕の行数。render の前にも自動で走る）
//   init <video_id> --series <id> [--episode N] [--sample]   動画フォルダを作る
//   audio <video_id>                                  音声と manifest（scenes.yaml から）
//   script <video_id>                                 台本 script.md を書き出す
//   render <video_id> [--trial <scene> [<scene>]] [--draft] [--workers N]   描画（--draft は1秒10コマの下書き）
//   check <video_id>                                  点検と一覧画像
//   review outline <series> | script <id> | final <id> レビュー役に見てもらう
//   approve <video_id> script|final --by <名前> [--accept-review] [--no-review]
//   publish <video_id>                                公開用バンドル
//   images request|ingest|approve|list <video_id> …   画像
//   usage mark|collect|report …                       利用量と費用の目安
//   status <video_id>                                 工程の状態
import {cpSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {ROOT, courseDir, die, parseArgs, readYaml, videoDir} from './lib/common.mjs';
import {approve, loadState, status} from './lib/video.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const {pos, opt} = parseArgs(rest);

async function initVideo([id]) {
  const dir = videoDir(id);
  if (existsSync(join(dir, 'scenes.yaml'))) throw new Error(`${dir} は既にあります`);
  mkdirSync(dir, {recursive: true});
  // --sample は demo（動作確認用）、--sample <名前> は samples/<名前>（layout など）
  const tpl = opt.sample ? join(ROOT, 'samples', opt.sample === true ? 'demo' : opt.sample) : join(ROOT, '.claude', 'skills', 'make-video', 'templates');
  if (!existsSync(join(tpl, 'scenes.yaml'))) throw new Error(`見本がありません: ${tpl}`);
  for (const f of ['scenes.yaml', 'meta.yaml']) {
    const doc = YAML.parseDocument(readFileSync(join(tpl, f), 'utf8'));
    if (f === 'scenes.yaml') doc.setIn(['video', 'id'], id);
    if (f === 'meta.yaml' && opt.series) {
      // シリーズ名・本数は骨子（courses/<series>/brief.yaml）から写す。無ければ公開時の検証で止まる
      const brief = readYaml(join(courseDir(opt.series), 'brief.yaml'), {});
      const title = brief.series?.title;
      doc.set('series', {id: opt.series, title, episode: Number(opt.episode ?? 1), total: brief.episodes ?? brief.total});
      doc.set('project', {id: opt.series, title});
      if (brief.authors) doc.set('authors', brief.authors);
    }
    writeFileSync(join(dir, f), doc.toString({lineWidth: 0}));
  }
  if (opt.sample && existsSync(join(tpl, 'reading.csv'))) cpSync(join(tpl, 'reading.csv'), join(dir, 'reading.csv'));
  // 台本の下書き（話と画面を先に決める）。見本のときは作らない
  if (!opt.sample) writeFileSync(join(dir, 'episode.md'), readFileSync(join(tpl, 'episode.md'), 'utf8').replace('VIDEO_ID', id));
  console.log(`作成: ${dir}`);
}

function approveCmd([id, what]) {
  if (!opt.by) throw new Error('--by <承認した人の名前> が必要です');
  const s = loadState(id), st = status(id);
  const target = what === 'script' ? 'script' : 'final';
  const rv = s.reviews?.[target];
  const curInput = target === 'script' ? st.inputs.script : st.inputs.video;
  if (!opt['no-review']) {
    if (!rv || rv.input !== curInput) throw new Error(`今の${what === 'script' ? '台本' : '動画'}に対するレビューがありません（review ${target} ${id}）。レビューなしで進めるなら --no-review`);
    if (rv.status === 'unreviewed') throw new Error(`レビューが実行できていません（${rv.file}）。--no-review で進めるか、やり直してください`);
    if (rv.high > 0 && !opt['accept-review']) throw new Error(`重要な指摘（high）が ${rv.high} 件あります（${rv.file}）。直すか、人が「このままでよい」と決めたら --accept-review`);
  }
  approve(id, what, opt.by);
  const s2 = loadState(id);
  s2.approvals[what].review = opt['no-review'] ? 'skipped' : opt['accept-review'] ? 'accepted-with-findings' : 'passed';
  writeFileSync(join(videoDir(id), 'state.json'), JSON.stringify(s2, null, 2) + '\n');
  console.log(`承認を記録しました: ${id} ${what}（${opt.by}）`);
}

/**
 * 表現パターン集（カタログ動画）を手元で作り直す。台本と画像は samples/catalog/ にあり、動画ファイルはリポジトリに入れない。
 * 音声 → 描画 → 点検まで行い、videos/pattern-catalog/out/pattern-catalog.mp4 に書き出す。
 */
async function catalogCmd() {
  const id = 'pattern-catalog', dir = videoDir(id), src = join(ROOT, 'samples', 'catalog');
  // 台本・画像は毎回 samples から写し直す（手元で直したい場合は videos/ 側ではなく samples/catalog を直す）
  mkdirSync(dir, {recursive: true});
  for (const f of ['scenes.yaml', 'meta.yaml']) cpSync(join(src, f), join(dir, f));
  cpSync(join(src, 'images'), join(dir, 'images'), {recursive: true});
  if (opt.theme) {
    if (!existsSync(join(ROOT, 'themes', `${opt.theme}.json`))) throw new Error(`テーマがありません: ${opt.theme}`);
    const doc = YAML.parseDocument(readFileSync(join(dir, 'scenes.yaml'), 'utf8'));
    doc.set('theme', opt.theme);
    writeFileSync(join(dir, 'scenes.yaml'), doc.toString({lineWidth: 0}));
  }
  await (await import('./audio.mjs')).main([id], opt);
  await (await import('./render.mjs')).main([id], {});
  await (await import('./check.mjs')).main([id], {});
  console.log(`できました: ${join(dir, 'out', `${id}.mp4`)}`);
}

const table = {
  catalog: () => catalogCmd(),
  setup: async () => (await import('./setup.mjs')).main(rest, opt),
  doctor: async () => (await import('./doctor.mjs')).main(pos, opt),
  policy: async () => (await import('./lib/policy.mjs')).main(pos, opt),
  init: () => initVideo(pos),
  lint: async () => (await import('./lint.mjs')).main(pos, opt),
  audio: async () => (await import('./audio.mjs')).main(pos, opt),
  script: async () => (await import('./script.mjs')).main(pos, opt),
  render: async () => (await import('./render.mjs')).main(pos, opt),
  check: async () => (await import('./check.mjs')).main(pos, opt),
  review: async () => (await import('./review.mjs')).main(pos, opt),
  approve: () => approveCmd(pos),
  publish: async () => (await import('./publish.mjs')).main(pos, opt),
  images: async () => (await import('./images.mjs')).main(pos, opt),
  usage: async () => (await import('./usage.mjs')).main(pos, opt),
  status: () => console.log(JSON.stringify(status(pos[0]), null, 2)),
};

/**
 * プロキシ環境では、Node の fetch にプロキシを使わせ（NODE_USE_ENV_PROXY）、ローカルの音声エンジン
 * （127.0.0.1）への通信は必ず除外する（NO_PROXY）。足りなければ設定を足して自分を起動し直す。
 */
function proxyEnvFix() {
  const env = process.env;
  if (!(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy)) return null;
  const list = (env.NO_PROXY || env.no_proxy || '').split(',').map((s) => s.trim()).filter(Boolean);
  const missing = ['localhost', '127.0.0.1', '::1'].filter((h) => !list.includes(h));
  if (env.NODE_USE_ENV_PROXY === '1' && !missing.length) return null;
  const noProxy = [...list, ...missing].join(',');
  return {...env, NODE_USE_ENV_PROXY: '1', NO_PROXY: noProxy, no_proxy: noProxy};
}

const fixed = proxyEnvFix();
if (fixed) {
  const r = spawnSync(process.execPath, process.argv.slice(1), {env: fixed, stdio: 'inherit'});
  process.exit(r.status ?? 1);
}

if (!table[cmd]) die(`コマンドが不明です: ${cmd ?? '(なし)'}\n先頭のコメントに一覧があります（tools/mv.mjs）`);
try {
  await table[cmd]();
} catch (e) {
  // フックから呼ばれる collect は作業を止めない
  if (cmd === 'usage' && pos[0] === 'collect') process.exit(0);
  die(e.message);
}
