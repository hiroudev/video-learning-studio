// 初回セットアップ。何度実行しても同じ結果になる（各手順は「実物を確かめて」済みなら飛ばす）。
// 使い方: node tools/mv.mjs setup [--engine-archive <7zファイル>] [--voice-file <.aivmx>] [--chrome <chrome.exe のパス>]
//                                [--accept-model-update] [--skip-engine-app]
// システム設定（PATH の恒久変更、レジストリ、PowerShell の実行ポリシー）は変えない。
import {chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync} from 'node:fs';
import YAML from 'yaml';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {createWriteStream} from 'node:fs';
import {Readable} from 'node:stream';
import {ENGINE, IS_WIN, PLATFORM, ROOT, jstIso, lock, mask, providers, readJson, run, runLive, sha256File, toolsHome, writeJson} from './lib/common.mjs';
import {lockProblems} from './check-lock.mjs';
import {engineDir, engineExe, ensureEngine, hasStyle, installModelFile, installedEngineVersion, runningVersion, stopEngine, synth} from './lib/aivis.mjs';

const report = [];
const step = (name, status, note = '') => {
  report.push({name, status, note: mask(note)});
  console.log(`${status === 'ok' ? '✓' : status === 'skip' ? '・' : status === 'warn' ? '!' : '✗'} ${name}${note ? `: ${mask(note)}` : ''}`);
};

async function download(url, dest, {sha256, bytes, label}) {
  if (existsSync(dest) && (await sha256File(dest)) === sha256) return 'cached';
  mkdirSync(join(dest, '..'), {recursive: true});
  const tmp = `${dest}.part`;
  console.log(`  ${label} を取得しています（約${Math.round((bytes ?? 0) / 1e6)}MB）…`);
  const r = await fetch(url, {redirect: 'follow', signal: AbortSignal.timeout(3600e3)});
  if (!r.ok) throw new Error(`${label} の取得に失敗しました: HTTP ${r.status}`);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(tmp));
  const got = await sha256File(tmp);
  if (sha256 && got !== sha256) {
    rmSync(tmp, {force: true});
    const e = new Error(`${label} のハッシュが tools.lock.json と一致しません（取得: ${got}）`);
    e.hash = got;
    throw e;
  }
  renameSync(tmp, dest);
  return 'downloaded';
}

function preflight() {
  const [maj, min] = process.versions.node.split('.').map(Number);
  const [rmaj, rmin] = lock().node.min.split('.').map(Number);
  if (maj < rmaj || (maj === rmaj && min < rmin)) throw new Error(`Node.js ${lock().node.min} 以上が必要です（今は ${process.versions.node}）`);
  step('Node.js', 'ok', process.versions.node);
  if (!lock().aivisspeech_engine.assets[PLATFORM]) throw new Error(`この環境（${PLATFORM}）向けの AivisSpeech Engine は tools.lock.json にありません`);
  if (/[^\x20-\x7e]/.test(ROOT)) step('作業フォルダ', 'warn', `パスに英数字以外が含まれます（${ROOT}）。C:\\work\\video のような短い英数字のパスを推奨`);
  if (/OneDrive/i.test(ROOT)) step('作業フォルダ', 'warn', 'OneDrive 配下は同期で動画や音声が壊れることがあります。別の場所を推奨');
  for (const dir of [ROOT, toolsHome()]) {
    mkdirSync(dir, {recursive: true});
    const probe = join(dir, `.write-test-${process.pid}`);
    writeFileSync(probe, 'x'); rmSync(probe);
  }
  step('書き込み権限', 'ok', `作業: ${ROOT} / 道具: ${toolsHome()}`);
  try {
    const s = statfsSync(toolsHome());
    const free = (s.bavail * s.bsize) / 1e9;
    step('空き容量', free < 4 ? 'warn' : 'ok', `${free.toFixed(1)}GB（エンジン・音声モデル・Chrome で約2.5GB 使います）`);
  } catch { /* statfs が使えない環境 */ }
  const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
  step('プロキシ', 'ok', proxy ? `使用（${proxy.replace(/\/\/[^@/]*@/, '//***@')}）` : 'なし');
  if (process.env.NODE_EXTRA_CA_CERTS) step('社内証明書', 'ok', 'NODE_EXTRA_CA_CERTS を使用');
}

function sevenZip() {
  const req = createRequire(join(ROOT, 'package.json'));
  const p = req('7zip-bin').path7za;
  if (!IS_WIN) chmodSync(p, 0o755); // npm から入れると実行権限が付かないことがある
  return p;
}

async function installEngine(opt) {
  const a = lock().aivisspeech_engine, asset = a.assets[PLATFORM];
  if (installedEngineVersion() === a.version && existsSync(engineExe())) {
    step('AivisSpeech Engine', 'skip', `${a.version} は導入済み`);
    return;
  }
  const archive = opt['engine-archive'] ?? join(toolsHome(), 'downloads', asset.url.split('/').pop());
  if (opt['engine-archive']) {
    if ((await sha256File(archive)) !== asset.sha256) throw new Error('指定したエンジンのファイルのハッシュが tools.lock.json と一致しません');
  } else {
    await download(asset.url, archive, {sha256: asset.sha256, bytes: asset.bytes, label: `AivisSpeech Engine ${a.version}`});
  }
  const base = join(toolsHome(), 'aivisspeech', a.version);
  const tmp = `${base}.tmp`;
  rmSync(tmp, {recursive: true, force: true});
  mkdirSync(tmp, {recursive: true});
  run(sevenZip(), ['x', '-y', `-o${tmp}`, archive], {stdio: 'ignore', encoding: undefined});
  if (!existsSync(join(tmp, asset.dir, asset.run))) throw new Error('展開したエンジンに実行ファイルがありません');
  if (!IS_WIN) chmodSync(join(tmp, asset.dir, asset.run), 0o755);
  rmSync(base, {recursive: true, force: true});
  renameSync(tmp, base);
  step('AivisSpeech Engine', 'ok', `${a.version} を ${engineDir()} に展開`);
}

async function installVoice(opt) {
  const readyFile = join(toolsHome(), 'aivis-ready.json');
  const ready = readJson(readyFile, null);
  const want = lock().aivisspeech_engine.version;
  const running = await runningVersion();
  if (running && running !== want) {
    throw new Error(`ポート 10101 で別の版（${running}）の AivisSpeech が動いています。アプリを閉じてから setup をやり直してください`);
  }
  // 初回データ（BERT など）がそろうまでは外部取得を許す
  const offline = Boolean(ready && ready.version === want);
  const {started} = await ensureEngine({offline, log: (m) => step('エンジン起動', 'ok', m)});
  try {
    const voices = lock().voices;
    const voiceId = providers().tts?.voice ?? 'aida-shigeru';
    const v = voices[voiceId];
    if (!v) throw new Error(`tools.lock.json に話者 ${voiceId} がありません`);
    if (await hasStyle(v.style_id)) step(`話者モデル（${v.label}）`, 'skip', '導入済み');
    else {
      let file = opt['voice-file'];
      if (!file) {
        file = join(toolsHome(), 'downloads', `${v.aivm_uuid}.aivmx`);
        try {
          await download(v.url, file, {sha256: v.sha256, bytes: v.bytes, label: `話者モデル ${v.label}`});
        } catch (e) {
          if (!e.hash || !opt['accept-model-update']) {
            throw new Error(`${e.message}\n  AivisHub 側でモデルが更新された可能性があります。声が変わってよければ --accept-model-update を付けて再実行し、tools.lock.json の sha256 を更新してください`);
          }
          await download(v.url, file, {sha256: e.hash, bytes: v.bytes, label: `話者モデル ${v.label}（更新版）`});
          step('話者モデルの更新', 'warn', `新しいハッシュ ${e.hash} を tools.lock.json に反映してください`);
        }
      }
      await installModelFile(file);
      if (!(await hasStyle(v.style_id))) throw new Error('話者モデルを入れましたが、指定のスタイル ID が見つかりません');
      step(`話者モデル（${v.label}）`, 'ok', `ライセンス: ${v.license}`);
    }
    const wav = await synth('セットアップの確認です。', {speaker: v.style_id});
    if (wav.length < 1000) throw new Error('音声合成の結果が空です');
    writeJson(readyFile, {version: want, at: jstIso()});
    step('音声合成テスト', 'ok', `${wav.length} バイト`);
  } finally {
    if (started) stopEngine();
  }
}

async function installEngineApp(opt) {
  const chrome = opt.chrome ?? providers().chrome;
  const env = {...process.env};
  if (chrome && chrome !== 'bundled') {
    if (!existsSync(chrome)) throw new Error(`指定の Chrome が見つかりません: ${chrome}`);
    env.PUPPETEER_SKIP_DOWNLOAD = '1';
  }
  const npm = IS_WIN ? 'npm.cmd' : 'npm';
  // lockfile が他 OS で npm ci できない形（extraneous な OS 限定パッケージなど）なら、入れる前に止める
  const lp = lockProblems(readJson(join(ENGINE, 'package-lock.json'), {}));
  if (lp.length) throw new Error(`engine/package-lock.json に問題があります（npm ci が失敗します）:\n- ${lp.slice(0, 5).join('\n- ')}`);
  const marker = join(ENGINE, 'node_modules', '.package-lock.json');
  if (!existsSync(marker)) {
    console.log('  描画アプリの部品を入れています（npm ci）…');
    await runLive(npm, ['ci', '--no-audit', '--no-fund'], {cwd: ENGINE, env, shell: IS_WIN});
  }
  step('描画アプリ（Revideo 0.11.0）', 'ok');
  // 実際に Chrome を起動できるかを確かめる
  const req = createRequire(join(ENGINE, 'package.json'));
  const puppeteer = req('puppeteer');
  let exe = chrome && chrome !== 'bundled' ? chrome : await puppeteer.executablePath();
  if (!exe || !existsSync(exe)) {
    // npm の設定で postinstall が止められていた場合に備え、Chrome を明示的に取得する
    console.log('  Chrome（描画用）を取得しています…');
    await runLive(process.execPath, [join(ENGINE, 'node_modules', 'puppeteer', 'install.mjs')], {cwd: ENGINE, env});
    exe = await puppeteer.executablePath();
  }
  if (!exe || !existsSync(exe)) throw new Error('Chrome が見つかりません。社内から取得できない場合は --chrome で既存の Chrome を指定してください');
  const b = await puppeteer.launch({executablePath: exe, headless: true});
  await b.close();
  step('Chrome', 'ok', exe);
  if (opt.chrome && opt.chrome !== providers().chrome) {
    // --chrome の指定を描画・doctor でも使えるよう config/providers.yaml に残す（コメントは保つ）
    const f = join(ROOT, 'config', 'providers.yaml');
    const doc = YAML.parseDocument(readFileSync(f, 'utf8'));
    doc.set('chrome', opt.chrome);
    writeFileSync(f, doc.toString({lineWidth: 0}));
    step('Chrome の指定を保存', 'ok', 'config/providers.yaml の chrome');
  }
  const ff = req('@ffmpeg-installer/ffmpeg').path, fp = req('@ffprobe-installer/ffprobe').path;
  if (!IS_WIN) for (const f of [ff, fp]) chmodSync(f, 0o755);
  run(ff, ['-version']); run(fp, ['-version']);
  step('ffmpeg / ffprobe', 'ok', ff);
}

function ensureConfig() {
  for (const name of ['providers', 'prices']) {
    const dst = join(ROOT, 'config', `${name}.yaml`);
    if (existsSync(dst)) { step(`config/${name}.yaml`, 'skip', 'あり（上書きしない）'); continue; }
    copyFileSync(join(ROOT, 'config', `${name}.example.yaml`), dst);
    step(`config/${name}.yaml`, 'ok', '例から作成。内容はスキルが質問して埋めます');
  }
  const s = readJson(join(ROOT, '.claude', 'settings.json'), {});
  const ok = JSON.stringify(s.hooks ?? {}).includes('usage collect');
  step('利用量の記録フック', ok ? 'ok' : 'warn', ok ? '.claude/settings.json に登録済み' : '.claude/settings.json にフックがありません');
}

export async function main(argv, opt) {
  const t0 = Date.now();
  let failed = null;
  try {
    preflight();
    ensureConfig();
    await installEngine(opt);
    await installVoice(opt);
    if (!opt['skip-engine-app']) await installEngineApp(opt);
  } catch (e) {
    failed = e;
    step('中断', 'fail', e.message);
  }
  const lines = [`# セットアップ結果`, ``, `- 実行: ${jstIso()}（${((Date.now() - t0) / 1000).toFixed(0)}秒）`, `- 環境: ${PLATFORM} / Node ${process.versions.node}`, ``,
    `| 手順 | 結果 | メモ |`, `| --- | --- | --- |`, ...report.map((r) => `| ${r.name} | ${r.status} | ${r.note.replace(/\|/g, '/')} |`)];
  writeFileSync(join(ROOT, 'setup-report.md'), lines.join('\n') + '\n');
  console.log(`\nsetup-report.md に結果を書きました。`);
  if (failed) process.exitCode = 1;
  else console.log('次は node tools/mv.mjs doctor --full で通しの確認をしてください。');
}
