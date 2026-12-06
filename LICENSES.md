# 使っている部品とライセンス

動画を作る道具（音声合成・描画・変換・フォント）は、**すべて無償で、商用利用（社内研修動画を含む）ができるもの**だけで組んでいます。有償の部品や、利用者数・本数で課金される部品は使っていません。

ただし、台本づくりとレビューに使う **AI サービスは有償**です（Claude Code、Codex / Azure OpenAI、M365 Copilot）。これらは各社との契約と利用規約に従い、費用の目安は `usage report` で動画ごとに確認できます。

確認日: 2026-12-07。版を上げるときは、この表のライセンスも確かめ直してください。

## 無償・商用利用可（道具）

| 部品 | 用途 | 版 | ライセンス | 商用利用 | 注意 |
| --- | --- | --- | --- | --- | --- |
| [Node.js](https://nodejs.org/) | 道具の実行 | 22.21 以上 | MIT | 可 | |
| [Revideo](https://github.com/midrender/revideo) | 動画の描画 | 0.11.0 | MIT | 可 | 有償ライセンスが要る Remotion は使っていない |
| [Puppeteer](https://github.com/puppeteer/puppeteer) | 描画用ブラウザの操作 | 25 | Apache-2.0 | 可 | |
| Chrome for Testing（Puppeteer が取得） | 描画用ブラウザ | Puppeteer に従う | Google Chrome の利用規約（無償、OSS ではない） | 可 | 社内の Chrome を `chrome:` で指定してもよい |
| [FFmpeg](https://ffmpeg.org/legal.html)（@ffmpeg-installer / @ffprobe-installer） | 変換・点検 | npm が OS 別に取得 | LGPL / GPL（ビルドによる） | 可 | 社内で使う分には義務なし。ffmpeg 本体を社外へ再配布するときは条件あり |
| [AivisSpeech Engine](https://github.com/Aivis-Project/AivisSpeech-Engine) | 日本語の音声合成 | 1.3.1 | LGPL-3.0 | 可 | 改変せず、ローカルの HTTP API として使う |
| 話者モデル「阿井田 茂」（AivisHub、制作: 古山キリヲ） | ナレーションの声 | tools.lock.json の sha256 | ACML 1.0 | 可（個人・法人・営利） | クレジットは任意。本人・公式と誤解させる使い方、誹謗中傷・虚偽情報などへの利用は禁止。配布するときはライセンス文を添付 |
| Noto Sans JP / BIZ UDPGothic / JetBrains Mono | 画面の文字 | engine/public/fonts | SIL OFL 1.1 | 可 | ライセンス文は同じフォルダの OFL-*.txt |
| [yaml](https://github.com/eemeli/yaml) / [7zip-bin](https://github.com/develar/7zip-bin) | 設定の読み込み / エンジンの展開 | package-lock | ISC / MIT（7-Zip 本体は LGPL） | 可 | |
| TypeScript / Vite | 描画アプリの構築 | package-lock | Apache-2.0 / MIT | 可 | |
| samples/catalog/images の画像 | カタログ動画のイラスト・画面例 | — | イラストは Codex の画像生成で作成（OpenAI の規約上、生成物の権利は利用者）。shot_list.png は架空の画面（samples/catalog/expense.html）を撮ったもの | 可 | 内容はすべて架空 |
| engine/public/sil の人物シルエット | talk 型の人物 | — | Codex の画像生成で作成（OpenAI の規約上、生成物の権利は利用者） | 可 | 形だけを使い、色は見た目の設定で塗る |

生成した音声・動画そのものは、上の条件（特に話者モデルの禁止事項）を守る限り、社内研修として自由に使えます。

## 有償（AI サービス）

| サービス | 用途 | 費用 |
| --- | --- | --- |
| Claude Code | 骨子・台本・道具の操作 | 契約による（サブスクリプションまたは API 従量課金） |
| Codex CLI（ChatGPT のサブスク、または Azure OpenAI） | レビュー、画像生成（任意） | 契約による（Azure OpenAI は従量課金） |
| M365 Copilot | 画像生成（任意・手渡し） | M365 のライセンスに含まれる範囲 |

AI サービスは差し替え・省略ができます（`config/providers.yaml` の `review.kind: none`、`image.kind: none`）。省略しても動画は作れます。

## このリポジトリ

このリポジトリのコード・スキル・見本は [MIT License](LICENSE) です。同梱のフォント（engine/public/fonts）は SIL OFL 1.1 で、それぞれのライセンス文（OFL-*.txt）に従います。音声エンジン・話者モデル・ffmpeg・Chrome はリポジトリに含めず、setup が各配布元から取得します（それぞれのライセンスに従います）。
