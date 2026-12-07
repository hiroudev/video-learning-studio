# video-learning-studio

社内動画学習サービスに載せる解説動画を、学習資料から作るための制作環境です。Claude Code のスキル `/make-video`（`.claude/skills/make-video/`）と、音声・描画・点検・書き出しの道具（`tools/`）が入っています。

- 動画を作る道具は**すべて無償・商用利用可**です（Revideo、AivisSpeech Engine と話者モデル「阿井田 茂」、FFmpeg、OFL フォントなど）。AI サービス（Claude、Codex / Azure OpenAI、M365 Copilot）は有償で、各社の契約に従います。詳しくは [LICENSES.md](LICENSES.md)。
- 出力は、動画学習基盤（video-learning-platform）が取り込む公開用バンドル（`videos/<id>/out/publish/`）です。形式は `schemas/publish.schema.json` と `schemas/zh-CN.schema.json`（基盤と同じもの）で検証します。取り込みは人が行います。
- 1本ごとの利用量と費用の目安を記録します（`node tools/mv.mjs usage report`）。

## 使い始める（新しい PC で試す順番）

Windows の詳しい手順は [docs/windows-setup.md](docs/windows-setup.md) です。どの OS でも順番は同じです。

```bash
npm ci                              # 道具の部品
npm test                            # 道具のテスト（数秒。Codex の起動方法・lockfile・図の文字の収め方）
node tools/mv.mjs setup             # 音声エンジン・話者・描画アプリ・Chrome を入れる（初回 10〜20 分）
node tools/mv.mjs doctor --full     # 架空サンプルで 音声 → 試作 → 描画 → 点検 → 公開用バンドル まで通す（1 分ほど）
```

`問題ありません。` と出れば準備完了です。そのあと、このフォルダで Claude Code を開き、資料を渡して「この資料から研修動画を作って」と頼むか、`/make-video` と入力します。

### うまくいかないときに見るもの

| 場面 | 見るもの |
| --- | --- |
| setup が止まった | 画面の ✗ の行と `setup-report.md`（各手順の結果。個人のパスは伏せてある） |
| `npm ci` が EBADPLATFORM などで止まった | `npm run check-lock`（engine の lockfile がどの OS でも入る形か） |
| doctor が ✗ を出した | その行の説明。`--full` の各段の出力はそのまま画面に出る |
| 描画が止まった | 画面の `[シーンID] …が収まりません` などの行（図の文字が枠に収まらないときは、シーン ID と場所を出して止まる）。`node tools/mv.mjs lint <id>` で描画前に確かめられる |
| 動画の見た目を確かめたい | `videos/<id>/out/check.md`、`sheet.jpg`（完成状態）、`sheet-steps.jpg`（途中段階）、試作なら `trial-steps.jpg` |
| Codex が見つからない | `node tools/mv.mjs doctor --network`。場所を指定するなら環境変数 `CODEX_PATH` か `config/providers.yaml` の `codex_path` |

## 見本は3つ（目的が違います）

| 見本 | 何のため | 作り方 | できる物 | 時間の目安（setup 後、Mac mini M4 で確認） |
| --- | --- | --- | --- | --- |
| `samples/demo/` | **動作確認**。道具一式が動くかを確かめる（内容は最小限） | `node tools/mv.mjs doctor --full` が自動で使う | `videos/doctor-sample/out/`（約21秒の動画と公開用バンドル） | 約1分 |
| `samples/catalog/` | **表現パターンの見本**。型を選ぶときに見る（31パターン） | `node tools/mv.mjs catalog [--theme calm\|night]` | `videos/pattern-catalog/out/pattern-catalog.mp4`（約5分20秒） | 2〜3分 |
| `samples/example/` | **台本の書き方の見本**。型に当てはめず、話と画面から作った1本（架空。diagram を含む）。台本の下書きと各シーンの画面の理由は `.claude/skills/make-video/reference/example-episode.md` | `node tools/mv.mjs init example --sample example` → `audio` → `render` → `check`（いずれも `example`） | `videos/example/out/example.mp4`（約3分） | 2分ほど |
| `samples/layout/` | **図の文字の収まりの確認**。長い日本語・英数字・明示改行・箱の数の違い | `node tools/mv.mjs init layout-check --sample layout` → `audio` → `render` → `check`（いずれも `layout-check`） | `videos/layout-check/out/sheet-steps.jpg` ほか | 1分ほど |

動画ファイルはどれもリポジトリに入れていません（台本と架空の画像だけ）。

## フォルダ

| 場所 | 中身 |
| --- | --- |
| `.claude/skills/make-video/` | スキル本体（SKILL.md、質問の文面、型の一覧、ひな形） |
| `.claude/settings.json` | 利用量を記録するフック |
| `tools/` | 道具（`node tools/mv.mjs <コマンド>`、一覧は mv.mjs の先頭） |
| `engine/` | 描画アプリ（Revideo）。型（pattern）は `engine/src/scenes*.tsx` |
| `themes/` | 見た目（standard / calm / night） |
| `config/*.example.yaml` | PC ごとの設定と単価表の例（setup が `*.yaml` にコピー） |
| `tools.lock.json` | 道具の版・取得元・ハッシュ |
| `samples/` | 見本（demo / catalog / example / layout。上の表） |
| `tests/` | 道具のテスト（`npm test`） |
| `courses/` `videos/` `usage/` | 作業データ（リポジトリには入れない） |

## 道具のコマンド

```
setup / doctor [--network|--full]
policy check <series>
init <video_id> --series <id> [--episode N] | init <video_id> --sample [layout|example]
audio <video_id>          scenes.yaml → 音声・manifest.json・script.md
lint <video_id>           描画前の入力点検（図の文字のはみ出し・数の上限・字幕の行数。render でも自動）
render <video_id> [--trial <scene> [<scene>]] [--draft] [--workers N]
                          描画。既定で並列（CPU 数から最大4）。--draft は1秒10コマの下書き（out/draft-steps.jpg、公開には使えない）
check <video_id>          点検と一覧画像（out/sheet.jpg、途中段階は out/sheet-steps.jpg）
catalog [--theme <名前>]   表現パターン集を作り直す
review outline <series> | script <id> | final <id>
approve <video_id> script|final --by <名前>
publish <video_id>        公開用バンドル
images request|ingest|approve|list <video_id> …
usage mark|collect|report …
status <video_id>
```

## 描画について

- 書き出しは ffmpeg 方式（`@revideo/core/ffmpeg`）を明示しています。Revideo 0.11 の既定（ブラウザ内の WebCodecs で符号化する wasm 方式）は、Chrome と OS の組み合わせによって映像が作られないことがあるためです。描画のあと、映像・音声の両方があり尺が想定どおりかを毎回確かめ、外れたら止めます。比較のために `MV_EXPORTER=wasm` で従来の方式も選べます。
- 図の文字（build / map / flow）は、描画時に実際の書体で幅を測り、句の切れ目で改行し、必要なら最小 28px（flow のラベルは 24px）まで縮めます。それでも収まらなければ、シーン ID と場所を示して止まります（文字を黙って切りません）。compare / doc / code / tree などはまだ自動で収めないため、`lint` の目安と `sheet-steps.jpg` の目視で確かめます。

## ライセンス

[MIT License](LICENSE)。同梱フォントと、setup が取得する部品のライセンスは [LICENSES.md](LICENSES.md) を見てください。
