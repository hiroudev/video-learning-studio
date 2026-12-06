// engine/package-lock.json の点検。どの OS でも `npm ci` が通る形かを、npm を実行せずに確かめる。
//   node tools/check-lock.mjs [lockfile]
// 見ること:
//  - extraneous（どこからも必要とされていない）パッケージが無い
//    （OS 限定のパッケージが extraneous だと、optional 扱いにならず他 OS の npm ci が EBADPLATFORM で止まる）
//  - os / cpu の指定があるパッケージは、すべて optional
//  - 対応する各 OS（win32-x64 / darwin-arm64 / darwin-x64 / linux-x64）に必要な部品（esbuild・ffmpeg・ffprobe）がある
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const TARGETS = [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64']];

const fits = (v, os, cpu) => (!v.os || v.os.includes(os)) && (!v.cpu || v.cpu.includes(cpu));

export function lockProblems(lock) {
  const e = [];
  const pk = lock.packages ?? {};
  for (const [k, v] of Object.entries(pk)) {
    if (!k) continue;
    if (v.extraneous) e.push(`extraneous: ${k}`);
    if ((v.os || v.cpu) && !v.optional) e.push(`OS 限定なのに optional ではない: ${k}（${v.os ?? '*'}/${v.cpu ?? '*'}）`);
  }
  // esbuild 本体ごとに、各 OS 向けの部品が lockfile にあるか
  const families = [
    ['esbuild', (k) => /(^|\/)node_modules\/esbuild$/.test(k), '@esbuild/'],
    ['ffmpeg', (k) => k === 'node_modules/@ffmpeg-installer/ffmpeg', '@ffmpeg-installer/'],
    ['ffprobe', (k) => k === 'node_modules/@ffprobe-installer/ffprobe', '@ffprobe-installer/'],
  ];
  for (const [name, isMain, scope] of families) {
    for (const [mk, mv] of Object.entries(pk).filter(([k]) => isMain(k))) {
      const base = mk.slice(0, mk.lastIndexOf('node_modules/'));
      for (const [os, cpu] of TARGETS) {
        const found = Object.keys(mv.optionalDependencies ?? {}).some((dep) => {
          if (!dep.startsWith(scope)) return false;
          const v = pk[`${base}node_modules/${dep}`] ?? pk[`node_modules/${dep}`];
          return v && fits(v, os, cpu);
        });
        if (!found) e.push(`${name}（${mk}）に ${os}-${cpu} 向けの部品がありません`);
      }
    }
  }
  return e;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const f = process.argv[2] ?? join(fileURLToPath(new URL('..', import.meta.url)), 'engine', 'package-lock.json');
  const e = lockProblems(JSON.parse(readFileSync(f, 'utf8')));
  if (e.length) { console.error(`lockfile に問題があります（${f}）:\n- ${e.join('\n- ')}`); process.exit(1); }
  console.log(`lockfile OK（${TARGETS.map((t) => t.join('-')).join(' / ')}）`);
}
