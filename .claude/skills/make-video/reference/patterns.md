# 型（pattern）一覧 — 使う場面と使わない場面

**型は、episode.md の「画面」を写す道具。** 先に画面を決めてから、この表で一番そのまま写せる型を探す。
型の空欄を埋めることを目的にしない。そのままでは合わない型に画面を合わせて削るくらいなら、`diagram` で組む。
各型の書き方の完全な例は catalog.yaml（表現パターン集のカタログ動画の原本）、diagram の例は samples/example/scenes.yaml。

共通の決まり:
- 動きは「説明対象が変わるときだけ、出現・強調・移動の1つを0.2〜0.5秒」。アクセント（pen, camera など）は1本で0〜2か所。
- 正確さが要るもの（構成図・表・コード・数字）はコードで描く型を使い、画像生成は表紙・章扉・場面設定・たとえにだけ使う（img* の型）。画像に文字を入れない。
- 左に色線のあるカード、意味のない丸いラベル、点滅のような装飾は使わない。キーメッセージは中央に置く。
- shotfocus / shotclick（実画面キャプチャ）は画像の位置情報（boxes）が要るので、今の道具では手作業になる。必要なときは人に相談する。

## よく迷う所

- **仕組み・因果を見せたい**: まず「各時点の状態（数字）」「合流・分岐」「同じ形での前後比較」が要るかを考える。要るなら diagram。要らない一本道なら build、登場者のやり取りの順番だけなら flow。
- **build の箱が一般論になる**（「入力 → 処理 → 出力」のように、どの話にも当てはまる）: 型が悪いのではなく、画面に具体例が入っていない。数字や状態を入れられる diagram にするか、話を具体例に戻す。
- **compare と diagram**: 項目ごとに言葉で比べるなら compare。動きや順番の違いを比べるなら、前と後を同じ座標の diagram で2シーンにする。
- **key を続けない**: 文字だけの画面が2シーン続いたら、どちらかは具体例を見せる画面にできないか考える。

## 一覧

| 型 | 使う場面 | 使わない場面（代わり） | 項目 | show に書く要素 |
| --- | --- | --- | --- | --- |
| diagram | 既存の型に無い図: 各時点の状態を並べる、2本が1つに合流する、同じ形で前と後を比べる、図の中に具体的な数字を置く | 既存の型でそのまま描ける図（その型を使う）。理由が言えないとき | `title` `elements`（書き方は SKILL.md「diagram の書き方」） | elements の `g` の名前 |
| key | 回の結論・章の結論を1文で残す | 説明の途中（画面が文字だけになる）。続けて使う | `message` `sub` | message, sub |
| question | 回や章の冒頭で、答えを知りたくなる問いを出す | 答えがすぐ分かる問い、問いの形にしただけの見出し | `question` `answer` | question, answer |
| map | 回や章の見通し、長い回で今どこかを示す | 3章未満の短い回 | `title` `steps` `current` | steps, current |
| build | 一本道の手順・組み立てを、文に合わせて1つずつ足す | 合流・分岐・各時点の状態がある（diagram）。箱が一般論になる | `title` `nodes` `mark` `mark_label`（任意） | n1, n2, n3, n4, mark |
| flow | 登場者どうしのやり取りの順番（誰が誰に何を送ったか） | 各時点の値の変化が肝（diagram で状態の列を持つ） | `title` `actors` `messages` | actors, m1, m2, m3, m4 |
| layer | システムの層・組織の階層のうち、今話す層を示す | 層の間のやり取りが肝（flow / diagram） | `title` `layers` `focus` | layers, focus |
| compare | 2つの状態・やり方を、同じ項目と尺度で比べる | 3つ以上を比べる（表: doc）。動きや順番の違い（diagram 2シーン） | `title` `left` `right` `rows` `focus` | rows, focus |
| matrix | 2つの軸で優先順位・分類を整理する | 軸の意味を説明できないとき | `title` `xLabel` `yLabel` `points` `focusLabel` `notice` | axes, points, focus |
| bars | 量の比較・推移で、注目する1つの値を示す | 数字が2つだけ（文で言う / diagram） | `title` `notice` `unit` `items` `focus` | bars |
| tree | 数字や要因を左から右へ分解する（3段まで） | 分解でなく順番の話 | `title` `root` `children` | root, level1, level2 |
| doc | 帳票・Excel・表を見慣れた見た目で映し、1か所に目を集める | 表で言いたいことが1行だけ（文で言う） | `title` `notice` `cols` `rows` `focus` | table, spot |
| ui | 社内ツールの操作の順番（押す場所） | 実画面がある（shotfocus / shotclick） | `title` `app` `menu` `fields` `button` | cursor, frame |
| code | 実物のコード・設定の、話している1行を示す。変えた行を入れ替える | 2か所以上の行の関係が肝（読み上げで補うか、シーンを分ける） | `title` `lines` `focus` `change` | focus, change |
| shotfocus | 実画面のキャプチャで、注目する所を示す（伏せ字つき） | 画面の準備ができていない | `title` `image` `mask` `steps` `focus` | image, mask, steps, focus |
| shotclick | 実画面で、押す場所を1つ示す | 同上 | `title` `image` `mask` `target` `label` `zoom` | image, move, zoom, label |
| talk | 現場の会話から問題に気づく場面 | 会話が説明の言い換えになるだけ | `title` `bubbles` `point` | b1, b2, point |
| decision | 判断の分岐（はい/いいえ、例外） | 分岐が1つだけ（文で言う） | `title` `question` `yes` `no` `exception` | q, yes, no, exception |
| worked | 例題で手順を見せ、類題を一時停止で考えさせる | 手順が1つで終わる | `title` `steps` `tries` | steps, tries |
| timeline | 一日の流れや段階を時刻に沿って並べる | 処理どうしの順番（flow / diagram） | `title` `events` `focus` | line, move |
| recap | 回の最後に、行動に結びつく形で3つまで振り返る | 用語を並べるだけ（行動の形に書き直す） | `heading` `items` | head, items |
| term | 新しい用語を、具体例を見せたあとに1文で定義する | 具体例より先に出す | `word` `reading` `definition` | word, def |
| next | 動画の終わりに補足教材を案内する | 補足教材が無い | `material` | link |
| pen | 下線や矢印を話すタイミングで引く（アクセント） | 1本で3か所以上 | `title` `message` `from` `to` | msg, under, arc |
| camera | 全体図から一部へ寄り、また引いて位置を確かめる（アクセント） | 寄らなくても読める図 | `title` `parts` `focus` `details` | zoom, back |
| imgcover | 表紙・章扉（文字のない情景＋コードの題名） | 中身の説明 | `image` `heading` `sub` | band, title, sub |
| imgstyle | シリーズの画像の画風をそろえる様子を示す | 通常の回 | `title` `images` `rule` | images, rule |
| imgstage | 場面設定（背景だけ生成し、人はシルエット、吹き出しはコード） | 正確さが要る図 | `image` `bubbles` | b1, b2 |
| imgmeta | 抽象的な仕組みを身近な物にたとえ、正確な図と並べる | たとえが仕組みと1対1で対応しない | `title` `image` `steps` | image, steps |
| imgnote | 情景の中の注目点を囲みと引き出し線で示す | 実画面（shotfocus） | `title` `image` `callouts` | image, c1, c2 |
| imgquiz | 同じ画像で問いと解説をする | 答えが画像の中に無い | `image` `question` `answer` | image, question, wait, answer |
| imgba | 前と後を同じ原画の部分編集で比べる | 言葉で比べられる（compare） | `title` `images` `left` `right` `diff` `note` | before, after, diff, note |
| imgzoom | 静止画にゆっくり寄るだけの動き | 主題が切れるほど寄る | `image` `focus` | zoom |
