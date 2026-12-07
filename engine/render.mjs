// 描画だけを行う（tools/mv.mjs render から呼ばれる）。src/manifest.json・src/theme.json は呼び出し側が置く。
// 使い方: node render.mjs <出力mp4> [開始秒 終了秒]
//
// 書き出し方式は明示する。Revideo 0.11 の既定（@revideo/core/wasm）はブラウザ内の WebCodecs で H.264 を作るため、
// Chrome と OS の組み合わせによっては映像が作られない（Windows で "Output file #0 does not contain any stream"）。
// 既定は ffmpeg 書き出し（各フレームを同梱の ffmpeg で符号化。OS に依らない）。MV_EXPORTER=wasm で従来の方式も選べる。
import {renderVideo} from '@revideo/renderer';
import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

process.env.DISABLE_TELEMETRY = 'true'; // Revideo のテレメトリを止める
const out = resolve(process.argv[2]);
const [a, b] = process.argv.slice(3).map(Number);
const m = JSON.parse(readFileSync(new URL('./src/manifest.json', import.meta.url), 'utf8'));
const kind = process.env.MV_EXPORTER || 'ffmpeg';
const exporter = kind === 'wasm' ? {name: '@revideo/core/wasm'} : {name: '@revideo/core/ffmpeg', options: {format: 'mp4'}};
if (!['ffmpeg', 'wasm'].includes(kind)) throw new Error(`MV_EXPORTER は ffmpeg か wasm です: ${kind}`);
const file = await renderVideo({
  projectFile: './src/project.tsx',
  settings: {
    logProgress: false,
    workers: Number(process.env.MV_WORKERS) || 1,
    outFile: 'render.mp4',
    puppeteer: {executablePath: process.env.CHROME_PATH || undefined},
    projectSettings: {
      exporter,
      fps: m.video.fps,
      size: {x: m.video.width, y: m.video.height},
      ...(Number.isFinite(a) ? {range: [a, b]} : {}),
    },
  },
});
mkdirSync(dirname(out), {recursive: true});
copyFileSync(file, out);
console.log(`rendered ${out}（${kind}）`);
