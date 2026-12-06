---
name: make-video
description: 学習資料から社内向けの解説動画（日本語ナレーション・字幕つき）を作り、社内動画学習サービスに取り込める公開用バンドルまで書き出す。資料を渡されて「動画にして」「研修動画を作って」「シリーズの骨子を作って」と頼まれたとき、/make-video、または setup / doctor（制作環境の準備・確認）を頼まれたときに使う。
---

# /make-video 学習動画をつくる

資料 → 骨子 → 台本 → 音声 → 描画 → 点検 → 公開用バンドル、の順に進める。道具は `node tools/mv.mjs <コマンド>`（作業フォルダ = このリポジトリの直下で実行）。

## このスキルの前提（利用者にも伝える）

- **動画を作る道具はすべて無償・商用利用可**: 描画 Revideo（MIT）、音声 AivisSpeech Engine（LGPL-3.0）と話者モデル「阿井田 茂」（ACML 1.0、商用可・クレジット任意）、FFmpeg、フォント（SIL OFL）など。有償ライセンスや本数課金の部品は使わない。詳細は `LICENSES.md`。
- **AI サービス（Claude、Codex / Azure OpenAI、M365 Copilot）は有償**で、各社の契約に従う。費用の目安は `usage report` で動画ごとに出す。
- 話者モデルの禁止事項（本人・公式と誤解させる、誹謗中傷、虚偽情報など）に当たる内容は作らない。

## 最初に必ず行うこと

1. 環境: `node tools/mv.mjs doctor` を実行。✗ があれば `setup` を案内する（下の「セットアップ」）。
2. 工程の区切りを記録する: 各工程に入るとき `node tools/mv.mjs usage mark start <series> <video|-> <stage>`、終えたら `… mark end …`。stage 名は下の表のとおり。シリーズ共通の工程（資料の読み込み・骨子）は video を `-` にする。これで費用が工程別に分かれる。

## 流れと止まる所

| # | stage | やること | 道具 | 止まる所 |
| --- | --- | --- | --- | --- |
| 0 | policy | 質問0（資料の扱い）→ brief.yaml → `policy check <series>` | policy | 利用者が答える。claude が OK でなければ資料を読まずに止まる |
| 1 | sources | 資料を読み、`courses/<series>/sources.md` に要点と出典番号 S1… | — | |
| 2 | questions-a | 質問A（骨子のため） | — | 利用者が答える |
| 3 | outline | `series.md` に構成案を2つ（本数の違う案）→ `review outline` | review | 利用者が案を選ぶ（質問Bと同じ画面） |
| 4 | questions-b | 質問B（見せ方） | — | |
| 5 | trial | シリーズの初回だけ、第1回の最初の1〜2シーンを作り `render --trial` → 作成者が `out/trial-steps.jpg` と音声を確かめる | init, audio, render | 利用者が見て聞く（見た目・声・読み） |
| 6 | images | 画像を使うシーンがあるときだけ。`scenes.yaml` の下書きから必要な画像を決め、`images request` → 人が採否 → `images approve` | images | 利用者が候補を選ぶ |
| 7 | script | `scenes.yaml` を仕上げる → `audio`（script.md もできる。未承認の画像を参照していると止まる）→ `review script` | audio, review | 利用者が script.md を確認 → `approve script` |
| 8 | render | `lint` → `render`（lint は自動でも走る） | lint, render | ✗ があれば直す |
| 9 | check | `check` → 作成者が sheet-steps.jpg と音声を確かめる → `review final`（シリーズの1本目） | check, review | 利用者が音声付きで通して見る → `approve final` |
| 10 | publish | `publish` | publish | 検証で外れたら止まる |
| 11 | report | `usage report <series>` | usage | |

- 承認のあとで画像を足す・差し替えるときは、audio → review script → approve script からやり直す（画像も台本の指紋に入るため）。
- 状態は `node tools/mv.mjs status <video>` で見る。台本（scenes.yaml・reading.csv）を直すと、音声・描画・点検・承認は自動で「古い」扱いになり、`publish` は通らない。やり直しは audio から。
- 承認は利用者の言葉をもらってから記録する（`approve <video> script|final --by <名前>`）。自分で承認しない。
- レビューで high の指摘があれば直して再レビューする。利用者が「このままでよい」と決めたときだけ `--accept-review`。レビュー役が無い設定・失敗時は利用者に伝え、了承を得て `--no-review`。

## 質問（AskUserQuestion）

文面と選択肢は `reference/questions.md`。共通の決まり:
- 1回に4問まで、各2〜4択。資料から推定できる項目は推定値を先頭に置き「（推奨）」を付ける。`brief.yaml` に前回の答えがあれば「前回と同じ」を先頭に置く。
- 本数は直接聞かない。骨子で本数の違う案を2つ示して選んでもらう。
- 答えはすぐ `courses/<series>/brief.yaml`（ひな形: `templates/brief.yaml`）に書く。

## 骨子（series.md）

`templates/series.md` の形。各回: 題・できるようになること・長さ・主な型・主な出典。1本の字数の目安は約330字/分（8分なら約2,600字）。全体が `max_total_minutes` を超える案は出さない。資料の範囲外（`scope: sources_only` のとき）の主張は入れない。

## 台本（scenes.yaml）

- `node tools/mv.mjs init <video_id> --series <series> --episode <N>` で `videos/<video_id>/` に scenes.yaml と meta.yaml のひな形ができる。video_id は `<series>-01` のような英小文字・数字・ハイフン。
- 書き方はひな形の先頭コメントと `reference/patterns.md`（型の一覧）、`reference/catalog.yaml`（全型の書き方の例）に従う。
- 1文は字幕で読める長さ（60字以内が目安）。数字・英字の読みは `narration` か `reading.csv`（表記,読み）。読み上げ点検は script.md の「読み」で行う。
- すべての主張に出典番号（`sources: [S1]`）。出典の無い断定はしない。
- 従来の教材ややり方を下げる言い方（「古い」「遅れている」）をしない。
- シーン ID・segment ID は作り直しても変えない。足すときは `s3b`、`s4-2b`。消した ID は使い回さない（学習者の指摘や中国語訳はこの ID で場所を指す）。
- 章は、章の始まりのシーンに `chapter: 章名` を書く。
- meta.yaml（publish.json の元）: タイトル、副題、対象者、概要（200字以内）、作成者名（authors。本人が表示に同意した名前）、注記、出典。

## 図を選ぶ前に整理すること

型から考えない。シーンごとに、まず次の4つを1〜2行ずつ書き出してから型を選ぶ（scenes.yaml のシーンの直前にコメントで残す）。

1. **伝えたい因果・判断**: 学習者に分かってほしいのは「何が起きて、なぜそうなるか」「どちらを選ぶか」のどれか。
2. **登場するもの**: 登場者（人・処理・スレッド）、共有する対象（データ・残高・設定）、処理の順番、各時点の状態。
3. **合う図**: 1 と 2 を一番そのまま写せる図はどれか。目安:
   - 一本道の手順・仕組みの組み立て → build
   - 登場者どうしのやり取り・時間の順番（誰が先に読んだか、どちらが上書きしたか） → flow
   - 2つの状態・やり方の対照 → compare
   - 一緒に解く例題 → worked
   - 全体の中の現在地 → map
   目安なので、合わなければ型を無理に使わない。既存の型で表せないときは、型を分けて2シーンにする・表（doc）にする・新しい型が必要だと利用者に伝える、のどれかにする。
4. **図だけで追えるか**: 字幕を消して図だけを見ても、何が起きたか・なぜその結果になるかが追えるか。追えなければ、順番（flow）や状態の並び（compare）が足りていない。

例: 2つの処理が同じ残高を読み、それぞれ書き込んで更新が消える話は、一本道の build ではなく flow（A の読み取り → B の読み取り → A の書き込み → B の書き込み を上から順に）にする。

図の文字は短く（箱の中は2行まで、1行は全角8字程度が目安）。長いときは言い換えるか、箱の数を減らす。build の囲み（mark）の下に言葉を出すときは `mark_label` に書く（書かなければ囲みだけ）。

## 初心者向けの言葉

- 専門用語は、初めて使う前に「身近な例 → 一文の定義」の順で出す。例: 「銀行の窓口が1つの口座を同時に2人で更新すると…（身近な例）。これを競合と呼びます。複数の処理が同じデータを同時に書き換えようとすることです（定義）」。
- 定義は1文。定義の中に別の新しい専門用語を入れない。必要なら term 型で1シーン使う。
- 一度定義した言葉は、言い換えずに同じ言葉で通す。

## 画像（必要なときだけ）

- 使ってよいのは表紙・章扉・場面設定・たとえ（img* の型）。図・表・コード・数字はコードで描く型を使う。
- `images request <video> <画像ID> --scene <シーン> --subject "<一般的な題材>"`。**題材に台本や資料の文、社名・製品名・数字を入れない**（「無人の会議室」程度）。画風は見た目の設定から自動で付き、文字は画像に入れない。
- manual（M365 Copilot など）のときは、書き出したプロンプトを利用者に渡し、生成した PNG を `videos/<id>/images/inbox/<画像ID>/` に置いてもらう → `images ingest` → 候補を見せて選んでもらう → `images approve`。採用していない画像は描画に使えない。

## 描画の前後の点検（利用者に見せる前に必ず）

- 描画の前: `node tools/mv.mjs lint <video>`（render の前にも自動で走る）。✗ は直すまで描画できない。! は文字幅の見積もりによる注意なので、描画後の画像で必ず確かめる。
- 描画の後: `check` が `out/sheet.jpg`（各シーンの完成状態）と `out/sheet-steps.jpg`（各文の終わりの途中段階）を作る。
- **試作・完成を利用者に見せる前に、作成者（このスキルを動かしている Claude）が自分で確かめる**:
  1. `out/sheet-steps.jpg` を開いて、途中段階を含めて、文字のはみ出し・矢印や枠との重なり・画面外・縮みすぎた文字がないかを見る（自動では接触・重なりを見ていない型が多い。check.md の「自動では見ていない」を参照）。
  2. `script.md` の読みと字幕を見て、音声を数か所聞く（読み間違い・不自然な間）。動画を再生できない環境なら、聞けていないことを利用者に伝える。
  3. 気づいた問題は直してから見せる。直せない・判断がつかないものは、場所（シーン ID・文 ID）を添えて利用者に伝える。
- 報告では「自動の点検が通った」を「見やすい」「問題ない」と言い換えない。自動で確かめた範囲と、人の目で確かめた範囲を分けて書く。

## 見た目の決まり

- 見た目は `theme`（standard / calm / night）で選ぶ。色や秒数を台本に直接書かない。
- 左に色線のあるカード、意味のない丸いラベル、点滅などの「AI っぽい」装飾は使わない。キーメッセージは中央。動きは説明対象が変わるときだけ。

## セットアップ（setup / doctor）

- Windows の手順は `docs/windows-setup.md`、共通は `README.md`。
- `npm ci` → `node tools/mv.mjs setup` → `node tools/mv.mjs doctor --full`。setup は何度実行してもよい。
- setup の最後に、`config/providers.yaml` を利用者に質問して埋める（`reference/questions.md` の「セットアップ時の質問」）。API キーはファイルに書かない。

## 資料の扱い

- 社外秘（`confidentiality: confidential`）の資料は、`contract: company` の送信先だけで扱う。`policy check` が OK にならないうちは資料を開かない。
- `courses/` `videos/` `usage/` はリポジトリに入れない（.gitignore 済み）。私用 PC のパスや実資料をコミットしない。

## 終わったら

`usage report <series>` の結果と、`videos/<id>/out/publish/` の場所を伝える。学習サービスへの取り込みは人が行う（このスキルはアップロードしない）。
