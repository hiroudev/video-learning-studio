// 画像生成（必要なときだけ）。自動（codex-cli）でも手渡し（manual: M365 Copilot など）でも同じ形で扱う。
//   images request <video> <画像ID> --scene <シーンID> --subject "<題材>" [--aspect 16:9]
//       プロンプト = 見た目（テーマ）の画風 + 題材 + 固定の注意。台本や資料の文は入れない。
//       codex-cli なら生成して inbox に置く。manual なら images/requests/<画像ID>.txt を書き、人が生成して inbox/<画像ID>/ に置く。
//   images ingest <video>                     … inbox の候補を確かめて台帳に登録（PNG、寸法、ハッシュ）
//   images approve <video> <画像ID> <候補ファイル名>  … 人が選んだ候補を採用（描画に使えるのは採用済みだけ）
//   images list <video>
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, join} from 'node:path';
import {ID_RE, ROOT, jstIso, providers, readJson, sha256, writeJson} from './lib/common.mjs';
import {codexExec} from './lib/codex.mjs';
import {assertAllowed} from './lib/policy.mjs';
import {loadMeta, loadScenes, paths} from './lib/video.mjs';
import {recordCodex, recordImages} from './usage.mjs';

const RULE = '文字・数字・ロゴ・人物の顔を含めない。写真ではなくイラスト。';

function pngSize(b) {
  if (b.readUInt32BE(0) !== 0x89504e47) return null;
  return {w: b.readUInt32BE(16), h: b.readUInt32BE(20)};
}

export async function main([sub, id, imageId, cand], opt) {
  const p = paths(id);
  const book = readJson(p.imagesJson, {});
  const save = () => writeJson(p.imagesJson, book);
  if (sub === 'list') { console.log(JSON.stringify(book, null, 2)); return; }

  if (sub === 'request') {
    if (!ID_RE.test(imageId ?? '')) throw new Error('画像 ID は英小文字・数字・ハイフン');
    if (!opt.subject) throw new Error('--subject（題材。台本の文ではなく「無人の会議室」のような一般的な題材）が必要です');
    const sc = loadScenes(id);
    const theme = readJson(join(ROOT, 'themes', `${sc.theme ?? 'standard'}.json`));
    const aspect = opt.aspect ?? '16:9';
    const prompt = `${theme.imageStyle}。${RULE}横長${aspect}。内容: ${opt.subject}`;
    const ver = (book[imageId]?.prompt_version ?? 0) + (book[imageId]?.prompt === prompt ? 0 : 1);
    book[imageId] = {...(book[imageId] ?? {}), scene: opt.scene ?? null, aspect, subject: opt.subject, prompt, prompt_version: ver, requested_at: jstIso(), candidates: book[imageId]?.candidates ?? [], approved: false, file: null};
    mkdirSync(join(p.images, 'requests'), {recursive: true});
    mkdirSync(join(p.images, 'inbox', imageId), {recursive: true});
    writeFileSync(join(p.images, 'requests', `${imageId}.txt`), `${prompt}\n`);
    const cfg = providers().image ?? {kind: 'none'};
    const series = loadMeta(id).series?.id ?? loadMeta(id).project.id;
    if (cfg.kind === 'manual') {
      console.log(`プロンプトを images/requests/${imageId}.txt に書きました。\n${cfg.tool ?? '画像生成ツール'}で生成し、PNG を videos/${id}/images/inbox/${imageId}/ に置いてから images ingest を実行してください。\n---\n${prompt}`);
    } else if (cfg.kind === 'codex-cli') {
      assertAllowed(series, 'image');
      const t0 = Date.now();
      const r = codexExec(`次の画像を1枚生成してください。${prompt}`, cfg);
      recordImages('codex-cli', 1, `image-${imageId}`);
      if (r.usage) recordCodex(r.usage, `image-${imageId}`, r.model ?? cfg.model ?? 'codex');
      const gen = join(homedir(), '.codex', 'generated_images');
      const found = existsSync(gen) ? readdirSync(gen, {recursive: true}).map((f) => join(gen, f)).filter((f) => f.endsWith('.png') && statSync(f).mtimeMs >= t0) : [];
      if (!r.ok || !found.length) throw new Error('Codex で画像を生成できませんでした。manual に切り替えるか、もう一度試してください');
      const dst = join(p.images, 'inbox', imageId, `codex-${Date.now()}.png`);
      copyFileSync(found.sort().at(-1), dst);
      console.log(`候補を ${dst} に置きました。images ingest で登録してください`);
    } else throw new Error('画像生成が設定されていません（providers.yaml の image.kind）');
    save();
    return;
  }

  if (sub === 'ingest') {
    const inbox = join(p.images, 'inbox');
    let n = 0;
    for (const iid of existsSync(inbox) ? readdirSync(inbox) : []) {
      if (!book[iid]) { console.log(`! inbox/${iid} に対応する依頼がありません（先に request）`); continue; }
      for (const f of readdirSync(join(inbox, iid))) {
        const fp = join(inbox, iid, f), b = readFileSync(fp), size = pngSize(b);
        if (!size) { console.log(`! ${iid}/${f} は PNG ではありません。PNG で保存し直してください`); continue; }
        const h = sha256(b);
        if (book[iid].candidates.some((c) => c.sha256 === h)) continue;
        const ratio = size.w / size.h;
        const want = book[iid].aspect === '16:9' ? 16 / 9 : null;
        const warn = want && Math.abs(ratio - want) > 0.05 ? `縦横比が ${book[iid].aspect} ではありません（${size.w}x${size.h}）` : null;
        book[iid].candidates.push({file: f, sha256: h, w: size.w, h: size.h, source: f.startsWith('codex-') ? 'codex' : (providers().image?.tool ?? 'manual'), prompt_version: book[iid].prompt_version, added_at: jstIso(), warn});
        if (!f.startsWith('codex-')) recordImages('manual', 1, `ingest-${iid}`);
        n++;
        console.log(`+ ${iid}/${f}（${size.w}x${size.h}）${warn ? ` ! ${warn}` : ''}`);
      }
    }
    save();
    console.log(`${n} 件を登録しました。採用する候補を人に選んでもらい、images approve を実行してください`);
    return;
  }

  if (sub === 'approve') {
    const e = book[imageId];
    const c = e?.candidates.find((x) => x.file === cand);
    if (!c) throw new Error('その候補はありません（images list で確認）');
    const src = join(p.images, 'inbox', imageId, cand);
    const b = readFileSync(src);
    if (sha256(b) !== c.sha256) throw new Error('候補ファイルが登録後に変わっています。ingest し直してください');
    mkdirSync(join(p.images, 'approved'), {recursive: true});
    const dst = join(p.images, 'approved', `${imageId}.png`);
    writeFileSync(dst, b);
    Object.assign(e, {approved: true, file: `images/approved/${imageId}.png`, sha256: c.sha256, source: c.source, source_label: c.source === 'codex' ? 'Codex' : c.source, approved_at: jstIso(), approved_candidate: basename(cand)});
    save();
    console.log(`採用: ${imageId} ← ${cand}。scenes.yaml の image / images にこの ID を書いて、audio からやり直してください`);
    return;
  }
  throw new Error('images request|ingest|approve|list');
}
