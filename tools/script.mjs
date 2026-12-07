// scenes.yaml を、人と Codex が読む台本（script.md）に書き出す。原本は scenes.yaml だけ。
// 使い方: node tools/mv.mjs script <video_id>
import {readFileSync, writeFileSync} from 'node:fs';
import YAML from 'yaml';
import {paths} from './lib/video.mjs';

const SKIP = new Set(['id', 'pattern', 'segments', 'chapter', 'chapter_id', 'imageInfo', 'startFrame', 'durationFrames', 'credit']);

function screenSummary(sc) {
  const rows = [];
  for (const [k, v] of Object.entries(sc)) {
    if (SKIP.has(k) || v === null || v === undefined) continue;
    rows.push(`  - ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  }
  return rows.join('\n');
}

export function renderScript(spec, manifest) {
  const fps = spec.video.fps;
  const timeOf = new Map();
  if (manifest) for (const sc of manifest.scenes) for (const sg of sc.segments) timeOf.set(sg.id, (sc.startFrame + sg.startFrame) / fps);
  const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const out = [`# ${spec.video.title}`, '', `video_id: ${spec.video.id} / 見た目: ${spec.theme ?? 'standard'}`, '',
    '> この台本は scenes.yaml から自動生成しています。直すときは scenes.yaml を直してください。', ''];
  for (const sc of spec.scenes) {
    if (sc.chapter) out.push(`# 章: ${sc.chapter}`, '');
    out.push(`## ${sc.id}（型: ${sc.pattern}）${sc.title ? ` ${sc.title}` : ''}`, '', '- 画面:', screenSummary(sc) || '  - （見出しのみ）', '- ナレーション:');
    for (const sg of sc.segments) {
      const t = timeOf.has(sg.id) ? `[${mmss(timeOf.get(sg.id))}] ` : '';
      const src = sg.sources?.length ? ` 〔出典 ${sg.sources.join(', ')}〕` : '';
      out.push(`  - ${t}${sg.id ?? '(ID未付与)'}: ${sg.text}${src}`);
      if (sg.sub) out.push(`    - 字幕: ${sg.sub}`);
      if (sg.narration) out.push(`    - 読み: ${sg.narration}`);
    }
    out.push('');
  }
  return out.join('\n');
}

export async function main([id]) {
  const p = paths(id);
  const spec = YAML.parse(readFileSync(p.scenes, 'utf8'));
  let manifest = null;
  try { manifest = JSON.parse(readFileSync(p.manifest, 'utf8')); } catch { /* 音声前 */ }
  writeFileSync(p.script, renderScript(spec, manifest));
  console.log(`wrote ${p.script}`);
}
