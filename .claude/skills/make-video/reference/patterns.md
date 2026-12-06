# 型（pattern）一覧

各型の書き方の完全な例は catalog.yaml（表現パターン集のカタログ動画の原本）にある。新しい台本を書くときは、使う型の例を catalog.yaml から探して、同じ項目名で書く。

選び方の基準（表現パターン集 v0.2）:
- 優先して使う5つ: build（段階ビルド図）、doc（資料フォーカス）、compare（対応比較）、question（問いと答え）、map（全体地図）。
- 動きは「説明対象が変わるときだけ、出現・強調・移動の1つを0.2〜0.5秒」。アクセント（pen, camera など）は1本で0〜2か所。
- 正確さが要るもの（構成図・表・コード・数字）はコードで描く型を使い、画像生成は表紙・章扉・場面設定・たとえにだけ使う（img* の型）。画像に文字を入れない。
- 左に色線のあるカード、意味のない丸いラベル、点滅のような装飾は使わない。キーメッセージは中央に置く。
- shotfocus / shotclick（実画面キャプチャ）は画像の位置情報（boxes）が要るので、今の道具では手作業になる。必要なときは人に相談する。

| 型 | 何に使うか（カタログの説明） | 項目 | show に書く要素 |
| --- | --- | --- | --- |
| key | 学習動画の表現パターン集です。 基本の二十二パターン、ここぞという場面のアクセント、画像生成を使う型を、順に見ていきます。 | `message` `sub` | message, sub |
| question | 一つめは、問いと答えです。回の冒頭で関心をつくります。 問いを中央に出し、少し間を置いてから、答えを同じ位置で示します。 | `question` `answer` | question, answer |
| map | 回や章の見通しを、横一列の地図で示します。 今いる章だけに色を付けます。章の頭でこの地図に戻ると、途中から見る人も迷いません。 | `title` `steps` `current` | steps, current |
| build | 仕組みを、ナレーションに合わせて一つずつ組み立てます。 文が進むたびに、要素が一つ増えます。 最後に、注目したいところを線で囲みます。 | `title` `nodes` `mark` `mark_label`（任意。囲みの下の言葉。未指定なら囲みだけ） | n1, n2, n3, n4, mark |
| flow | やり取りの順番は、登場者を縦に並べて、矢印を上から順に引きます。 データの流れそのものを見せたいときだけ、粒が経路を移動します。 戻りの矢印で、結果が返る様子を示します。 | `title` `actors` `messages` | actors, m1, m2, m3, m4 |
| layer | システムの層や組織の階層は、横長の層を下から積み上げます。 いま話している層だけを、明るくします。 | `title` `layers` `focus` | layers, focus |
| compare | 二つの状態は、項目の順番と尺度をそろえて、左右に並べます。 差がある行だけを強調します。 | `title` `left` `right` `rows` `focus` | rows, focus |
| matrix | 優先順位や分類は、二本の軸と四つの区画で整理します。 注目する点だけ色を付けます。軸の意味と、例示か実測かは必ず書きます。 | `title` `xLabel` `yLabel` `points` `focusLabel` `notice` | axes, points, focus |
| bars | 推移や比較は、棒グラフで示します。注目する値だけ色と数字を付けます。 数字のカウントアップはせず、棒が伸びる程度の動きにとどめます。 | `title` `notice` `unit` `items` `focus` | bars |
| tree | 数字は、左から右へ分解していきます。 話している枝だけに色を付け、深さは三段までにします。 | `title` `root` `children` | root, level1, level2 |
| doc | エクセルや帳票は、見慣れた見た目のまま映します。 見てほしい行の周りを少し暗くして、一か所に目を集めます。 | `title` `notice` `cols` `rows` `focus` | table, spot |
| ui | 社内ツールの操作は、画面とカーソルで再現します。 押す場所に枠を出して、操作の順番を追えるようにします。 | `title` `app` `menu` `fields` `button` | cursor, frame |
| code | 設定やコードは、説明している行だけを強調します。 変更した行だけを入れ替えると、どこを変えたかが追えます。 | `title` `lines` `focus` `change` | focus, change |
| shotfocus | 実際の画面をキャプチャし、注目させたいところを重ねて示します。 個人名など映したくないところは、ぼかして伏せます。 操作の順番は、番号で示します。 見てほしい行だけを残し、周りを少 | `title` `image` `mask` `steps` `focus` | image, mask, steps, focus |
| shotclick | カーソルを動かし、押す場所を一度だけ示します。 小さいボタンは、少し寄って見せます。 囲みの位置は画面から自動で取るので、撮り直してもずれません。 | `title` `image` `mask` `target` `label` `zoom` | image, move, zoom, label |
| talk | 現場の会話は、人のシルエットと吹き出しで見せます。 話している人の吹き出しだけを出し、最後に判断のポイントを中央に置きます。 | `title` `bubbles` `point` | b1, b2, point |
| decision | 業務の判断基準は、分岐を上から順に開きます。 例外の枝は、点線で別に扱います。 | `title` `question` `yes` `no` `exception` | q, yes, no, exception |
| worked | やり方を例題で見せてから、同じ形の類題を出します。 類題の答えは、一時停止のあとに示します。 | `title` `steps` `tries` | steps, tries |
| timeline | 一日の流れや段階は、横の線に時刻と出来事を並べます。 注目する出来事へ、印が移動します。 | `title` `events` `focus` | line, move |
| recap | 回の最後は、振り返りです。 三つまでの項目を、行動に結びつく書き方で並べます。 | `heading` `items` | head, items |
| term | 新しい用語は、中央に大きく出します。 定義は一文で、四十字程度までにします。 | `word` `reading` `definition` | word, def |
| next | 動画の終わりに、補足教材で何ができるかを一行で案内します。 | `material` | link |
| pen | ここからはアクセントです。まず、線を描く動き。 下線や矢印を、話すタイミングで引きます。 | `title` `message` `from` `to` | msg, under, arc |
| camera | カメラワークは、全体図から一部へ寄って、細かいところを見せます。 見終わったら引いて、全体のどこだったかを確かめます。 | `title` `parts` `focus` `details` | zoom, back |
| imgcover | ここからは、画像生成を使う型です。まず、表紙と章扉。 文字のない情景を生成し、題名はコードで重ねます。画像には文字を入れません。 | `image` `heading` `sub` | band, title, sub |
| imgstyle | シリーズの画像は、同じ配色と画風の指定で生成して、見た目をそろえます。 承認した画像は台帳に記録して、使い回します。 | `title` `images` `rule` | images, rule |
| imgstage | 場面設定は、背景だけを生成します。 人物は図形のシルエットにして、吹き出しはコードで重ねます。 | `image` `bubbles` | b1, b2 |
| imgmeta | 抽象的な仕組みは、身近な物のイラストにたとえます。 横に正確な図を並べて、たとえとの対応を示します。 | `title` `image` `steps` | image, steps |
| imgnote | 情景の中の注目点は、囲みと引き出し線をコードで重ねます。 画像を差し替えたら、囲みの位置も確かめ直します。 | `title` `image` `callouts` | image, c1, c2 |
| imgquiz | 同じ画像を、問いと解説の両方に使います。 少し考える時間を取ってから、 答えの場所を囲みます。生成する枚数を抑えられます。 | `image` `question` `answer` | image, question, wait, answer |
| imgba | 前と後は、同じ原画を部分編集して二枚つくります。 比べたい場所以外は変わらないので、違いが一目でわかります。 | `title` `images` `left` `right` `diff` `note` | before, after, diff, note |
| imgzoom | 静止画には、ゆっくり寄る程度の動きだけを付けます。 寄りすぎて、主題が切れないように気をつけます。 | `image` `focus` | zoom |
