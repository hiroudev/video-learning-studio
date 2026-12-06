// 確認。通常は数秒（版・ファイル・設定）。--network でエンジンの合成と Codex の疎通、
// --full で同梱の架空サンプルを台本から公開用バンドルの検証まで通す（初回と、道具の版を上げたときだけ）。
import {existsSync, readFileSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {ENGINE, PLATFORM, ROOT, ffmpegPaths, lock, providers, readJson, run, toolsHome} from './lib/common.mjs';
import {engineExe, ensureEngine, hasStyle, installedEngineVersion, stopEngine, synth} from './lib/aivis.mjs';
import {verifyOutput} from './render.mjs';
import {codexExec, codexLocation, codexVersion} from './lib/codex.mjs';

let bad = 0;
const ok = (name, note = '') => console.log(`✓ ${name}${note ? `: ${note}` : ''}`);
const ng = (name, note) => { bad++; console.log(`✗ ${name}: ${note}`); };
const skip = (name, note) => console.log(`・ ${name}: ${note}`);

async function basic() {
  const [maj, min] = process.versions.node.split('.').map(Number);
  const [rmaj, rmin] = lock().node.min.split('.').map(Number);
  (maj > rmaj || (maj === rmaj && min >= rmin)) ? ok('Node.js', process.versions.node) : ng('Node.js', `${lock().node.min} 以上が必要`);
  existsSync(join(ROOT, 'node_modules', 'yaml')) ? ok('道具の部品') : ng('道具の部品', 'npm ci を実行してください');
  const want = lock().aivisspeech_engine.version, have = installedEngineVersion();
  have === want && existsSync(engineExe()) ? ok('AivisSpeech Engine', `${have}（${PLATFORM}）`) : ng('AivisSpeech Engine', `${have ?? '未導入'}（必要: ${want}）→ setup`);
  readJson(join(toolsHome(), 'aivis-ready.json'), null)?.version === want ? ok('音声の初回データ') : ng('音声の初回データ', '未確認 → setup');
  if (!existsSync(join(ENGINE, 'node_modules', '@revideo', 'renderer'))) ng('描画アプリ', '未導入 → setup');
  else {
    const req = createRequire(join(ENGINE, 'package.json'));
    ok('描画アプリ', `Revideo ${req('@revideo/renderer/package.json').version}`);
    const c = providers().chrome;
    const exe = c && c !== 'bundled' ? c : await req('puppeteer').executablePath();
    exe && existsSync(exe) ? ok('Chrome', exe) : ng('Chrome', '見つかりません → setup');
    const {ffmpeg, ffprobe} = ffmpegPaths();
    try { run(ffmpeg, ['-version']); run(ffprobe, ['-version']); ok('ffmpeg / ffprobe'); } catch (e) { ng('ffmpeg / ffprobe', e.message); }
  }
  const cfg = providers();
  if (cfg._missing) ng('config/providers.yaml', 'ありません → setup');
  else {
    ok('config/providers.yaml', `review=${cfg.review?.kind ?? 'none'} / image=${cfg.image?.kind ?? 'none'}`);
    if (!['none', 'codex-cli'].includes(cfg.review?.kind ?? 'none')) ng('review.kind', `未対応: ${cfg.review.kind}`);
    if (!['none', 'codex-cli', 'manual'].includes(cfg.image?.kind ?? 'none')) ng('image.kind', `未対応: ${cfg.image.kind}`);
  }
  existsSync(join(ROOT, 'config', 'prices.yaml')) ? ok('config/prices.yaml') : skip('config/prices.yaml', '無いので例の単価を使います');
  const hooks = JSON.stringify(readJson(join(ROOT, '.claude', 'settings.json'), {}).hooks ?? {});
  hooks.includes('usage collect') ? ok('利用量の記録フック') : ng('利用量の記録フック', '.claude/settings.json にありません');
}

async function network() {
  const v = lock().voices[providers().tts?.voice ?? 'aida-shigeru'];
  try {
    const {started} = await ensureEngine({offline: true});
    try {
      (await hasStyle(v.style_id)) ? ok('話者', v.label) : ng('話者', `${v.label} が入っていません → setup`);
      const wav = await synth('確認です。', {speaker: v.style_id});
      wav.length > 1000 ? ok('音声合成') : ng('音声合成', '結果が空');
    } finally { if (started) stopEngine(); }
  } catch (e) { ng('AivisSpeech Engine の起動', e.message); }
  const cfg = providers();
  if ((cfg.review?.kind ?? 'none') === 'codex-cli' || cfg.image?.kind === 'codex-cli') {
    const loc = codexLocation();
    const ver = loc && codexVersion();
    if (!ver) { ng('Codex CLI', loc ? `起動できません: ${loc.file}` : '見つかりません（PATH に codex.exe / codex.cmd / codex が無い。CODEX_PATH か providers.yaml の codex_path で場所を指定できます）'); return; }
    ok('Codex CLI', ver);
    // 機密を含まない短い疎通。接続先を勝手に切り替えない（失敗はそのまま失敗として出す）
    const r = codexExec('「OK」とだけ返してください。', {...(cfg.review ?? {}), timeout_sec: 180});
    r.ok && /OK/.test(r.last ?? '') ? ok('Codex の疎通', `${cfg.review?.profile ? `profile ${cfg.review.profile}` : '既定の接続'}`) : ng('Codex の疎通', (r.stderr ?? '').slice(-300) || '応答なし');
  } else skip('Codex', 'レビュー・画像に使わない設定');
}

async function full() {
  const id = 'doctor-sample';
  const dir = join(ROOT, 'videos', id);
  rmSync(dir, {recursive: true, force: true});
  const node = process.execPath, mv = join(ROOT, 'tools', 'mv.mjs');
  const step = (args) => run(node, [mv, ...args], {stdio: 'inherit', encoding: undefined});
  const t0 = Date.now();
  try {
    step(['init', id, '--sample']);
    step(['audio', id]);
    step(['render', id, '--trial', 's1', 's2']); // 範囲指定の書き出し（試作）
    step(['render', id]);
    step(['check', id]);
    step(['approve', id, 'script', '--by', 'doctor', '--no-review']);
    step(['approve', id, 'final', '--by', 'doctor', '--no-review']);
    step(['publish', id]);
    const pub = JSON.parse(readFileSync(join(dir, 'out', 'publish', 'publish.json'), 'utf8'));
    // 映像・音声の両方があり、尺が想定どおりか（試作・本番・公開用の3本）
    const m = JSON.parse(readFileSync(join(dir, 'out', 'render-manifest.json'), 'utf8'));
    const sc = (sid) => m.scenes.find((x) => x.id === sid);
    const trialSec = (sc('s2').startFrame + sc('s2').durationFrames - sc('s1').startFrame) / m.video.fps;
    const full = m.video.durationFrames / m.video.fps;
    verifyOutput(join(dir, 'out', `${id}-trial.mp4`), trialSec, {width: m.video.width, height: m.video.height});
    verifyOutput(join(dir, 'out', `${id}.mp4`), full, {width: m.video.width, height: m.video.height});
    verifyOutput(join(dir, 'out', 'publish', 'video.mp4'), full, {width: 1280, height: 720});
    ok('書き出した動画', `映像・音声あり。試作 ${trialSec.toFixed(1)}秒 / 本番 ${full.toFixed(1)}秒 / 公開用 720p`);
    ok('通しテスト', `${pub.duration_sec}秒の架空サンプルを ${((Date.now() - t0) / 1000).toFixed(0)}秒で書き出し（videos/${id}/out/publish）`);
  } catch (e) { ng('通しテスト', e.message.split('\n')[0]); }
}

export async function main(pos, opt) {
  await basic();
  if (opt.network || opt.full) await network();
  if (opt.full && !bad) await full();
  console.log(bad ? `\n${bad} 件の問題があります。` : '\n問題ありません。');
  if (bad) process.exitCode = 1;
}
