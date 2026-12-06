# Windows での導入

社用 Windows 11（x64）向けの手順です。管理者権限は不要な手順にしています（Node.js と Git の導入を除く）。

## 1. 前提の道具（初回だけ）

Node.js 22.21 以上（LTS 推奨）と Git が要ります。どちらかが無い場合は、次のいずれかで入れてください。

- 会社のソフトウェア配布（情シス）にあればそれを使う
- winget が使える場合（PowerShell）:

```powershell
winget install --id OpenJS.NodeJS.LTS -e --scope user
winget install --id Git.Git -e --scope user
```

- 管理者権限も winget も使えない場合: Node.js の公式サイトから「Windows Binary (.zip)」を取得して展開し、そのフォルダを PATH に足したコマンドプロンプトで作業する

レビューに Codex を使う場合は、Codex CLI を用意します。次のどちらでも動きます（PATH の前にある方を使い、同じ場所なら codex.exe を優先）。

- Codex デスクトップ版に付属する `codex.exe`（PATH に通っていればそのまま使えます）
- npm で入れる `codex.cmd`: `npm install -g @openai/codex`

PATH に無い場所の codex.exe を使うときは、環境変数 `CODEX_PATH` にフルパスを入れるか、`config\providers.yaml` に `codex_path: "C:\\…\\codex.exe"` と書きます（空白を含むパスでも構いません）。

## 2. リポジトリを取得して setup

作業フォルダは短い英数字のパスにしてください（例: `C:\work`）。OneDrive の下と、日本語を含むパスは避けます。

```powershell
cd C:\work
git clone https://github.com/hiroudev/video-learning-studio.git
cd video-learning-studio
npm ci
npm test
node tools\mv.mjs setup
```

setup が行うこと（何度実行しても同じ結果になります）:

1. 書き込み権限・空き容量（約2.5GB 使います）・プロキシの確認
2. AivisSpeech Engine 1.3.1（Windows-x64）を取得し、ハッシュを確かめて `%LOCALAPPDATA%\video-learning-studio` に展開
3. エンジンを起動し、初回データ（読みの辞書など）を取得。話者モデル「阿井田 茂」を入れて、1文合成できることを確かめる
4. 描画アプリの部品（Revideo、Chrome for Testing、ffmpeg）を入れて、Chrome が起動できることを確かめる
5. `config/providers.yaml` と `config/prices.yaml` を例から作る
6. 結果を `setup-report.md` に書く

### 社内ネットワークの場合

- プロキシ: 環境変数 `HTTPS_PROXY`（必要なら `HTTP_PROXY`）を設定してから setup を実行すると、プロキシを使う設定で起動し直します。ローカル通信（127.0.0.1）はプロキシを通しません。
- 社内のルート証明書が必要な場合: 証明書（PEM）の場所を環境変数 `NODE_EXTRA_CA_CERTS` に設定してから実行します。
- GitHub や AivisHub から取得できない場合は、別の経路で入手したファイルを指定できます。

```powershell
node tools\mv.mjs setup --engine-archive D:\files\AivisSpeech-Engine-Windows-x64-1.3.1.7z.001 --voice-file D:\files\47e53151-a378-46f3-abee-ce13aa07feb1.aivmx
```

- Chrome for Testing を取得できない場合は、社内の Chrome を使えます: `--chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"`
- AivisSpeech のアプリが同じポート（10101）で動いている場合は、閉じてから実行してください。

## 3. 設定（config\providers.yaml）

Claude Code でこのフォルダを開き「/make-video の setup を続けて」と頼むと、質問しながら埋めます。手で書く場合の例:

```yaml
claude:  {contract: company}
review:  {kind: codex-cli, profile: azure-review, contract: company}
image:   {kind: manual, tool: M365 Copilot, contract: company}
tts:     {url: http://127.0.0.1:10101, voice: aida-shigeru}
chrome:  bundled
ffmpeg:  auto
ffprobe: auto
```

Azure OpenAI をレビューに使う場合は、`%USERPROFILE%\.codex\config.toml` に次を追加し、API キーを環境変数 `AZURE_OPENAI_API_KEY` に入れます。

```toml
[model_providers.azure]
name = "Azure OpenAI"
base_url = "https://<リソース名>.openai.azure.com/openai/v1"
env_key = "AZURE_OPENAI_API_KEY"

[profiles.azure-review]
model_provider = "azure"
model = "<Azure 側のデプロイ名>"
model_reasoning_effort = "medium"
```

費用の目安に使う単価は `config\prices.yaml` です。社用の契約単価があれば書き換えてください（Codex / Azure の単価は未設定だと「算定不可」になります）。

## 4. 確認

```powershell
node tools\mv.mjs doctor --full
```

架空のサンプル（約21秒）を、音声 → 試作（範囲指定の書き出し）→ 描画 → 点検 → 公開用バンドルまで通し、書き出した3本（試作・本番・公開用）に映像と音声の両方があり、尺が想定どおりかも確かめます。`問題ありません。` と出れば準備完了です。普段は `node tools\mv.mjs doctor`（数秒）で足ります。

## うまくいかないとき

- `setup-report.md` に各手順の結果が残ります（個人のパスとユーザー名は伏せてあります）。
- `npm ci` が `EBADPLATFORM`（例: `@esbuild/aix-ppc64`）で止まる: `npm run check-lock` で engine の lockfile を点検してください。リポジトリの lockfile は修正済みです。手元で lockfile を書き換えていた場合は `git checkout engine/package-lock.json` で戻してから `npm ci` をやり直します。
- doctor で「Codex CLI が見つかりません」: `where codex` で場所を確かめ、PATH に無ければ `CODEX_PATH` を設定します。
- 描画で「Output file #0 does not contain any stream」: 書き出し方式は ffmpeg に固定済みです。それでも出る場合は、`MV_EXPORTER` を設定していないか確かめ、`node tools\mv.mjs doctor --full` の出力を残してください。
- 図の文字が枠に収まらないと、描画は `[シーンID] …` を示して止まります。`node tools\mv.mjs lint <id>` で描画前に確かめられます。
- エンジンが起動しない: Windows 10 は 22H2 以降が必要です。ウイルス対策ソフトが run.exe を止めていないかも確認してください。
- 版を上げるときは `tools.lock.json` を書き換え、setup と doctor --full をやり直します。
