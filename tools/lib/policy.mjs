// 資料の扱い（機密区分）と、外部 AI への送信の可否。
// brief.yaml の confidentiality が confidential のときは、providers.yaml で contract: company と印を付けた送信先だけを使う。
// 画像生成には、区分にかかわらず台本や資料の文を送らない（プロンプトは画風と題材カテゴリだけ）。
import {join} from 'node:path';
import {courseDir, providers, readYaml} from './common.mjs';

export function brief(series) {
  return readYaml(join(courseDir(series), 'brief.yaml'), null);
}

/** role: claude / review / image。送れないときは理由を返す */
export function denyReason(series, role) {
  const b = brief(series);
  if (!b?.confidentiality) return 'brief.yaml に confidentiality（資料の扱い）がありません。質問0をやり直してください';
  const cfg = providers();
  if (cfg._missing) return 'config/providers.yaml がありません。setup を実行してください';
  const p = cfg[role] ?? {};
  if (role !== 'claude' && (p.kind ?? 'none') === 'none') return null;
  if (b.confidentiality === 'confidential' && p.contract !== 'company') {
    return `資料が社外秘のため、${role} には社内契約（contract: company）の送信先だけを使えます（今: ${p.contract ?? '未設定'}）`;
  }
  return null;
}

export function assertAllowed(series, role) {
  const r = denyReason(series, role);
  if (r) throw new Error(r);
}

export async function main([sub, series]) {
  if (sub !== 'check') throw new Error('policy check <series>');
  const res = Object.fromEntries(['claude', 'review', 'image'].map((r) => [r, denyReason(series, r) ?? 'OK']));
  console.log(JSON.stringify(res, null, 2));
  if (res.claude !== 'OK') process.exitCode = 2;
}
