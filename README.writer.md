# 記事の書き方

記事は MDX (`.mdx`) で書きます。このファイルには、記事の作り方と、このブログで使える記法をまとめています。

## 記事を作る

```bash
pnpm new
```

記事 ID、タイトル、タグなどを順に入力すると、`src/content/blog/<id>.mdx` と `public/files/<id>/` ができます。

## フロントマター

```yaml
---
title: "記事タイトル"
description: "記事の説明 (OGP と RSS に使う)"
pubDate: "2026-04-11"   # JST として解釈する
updatedDate: null       # 更新日 (任意。null なら表示しない)
tags: ["タグ1", "タグ2"] # 五十音順に並べ替えて表示する
pinned: false           # true なら一覧の先頭に固定する
hidden: false           # true なら限定公開 (URL を知っていれば読める)
private: false          # true なら本番では公開しない (書かなければ false)
---
```

日付は次の形式で書けます。

- `"2026-04-11"`: JST の 0 時
- `"2026-04-11 14:30"`: JST の 14:30
- ISO 8601 の形式

`pubDate` を未来の日時にすると予約投稿になります。公開時刻までは本番のサイトで記事のページが 404 になり、一覧、タグの件数、RSS、サイトマップ、前後の記事へのリンクにも出ません。公開時刻を過ぎると、ビルドし直さなくても表示されます。開発サーバー (`pnpm dev`) ではいつでも表示されるので、書きながらプレビューできます。

`hidden: true` にした記事は限定公開になります。URL を知っていれば読めますが、トップページの一覧、サイト内検索、タグ、RSS、サイトマップ、前後の記事へのリンクには出ません。検索エンジンにも載らないよう、ページに `noindex` を付けています。

`private: true` にした記事は、本番のビルドから外れます。記事のページ、OGP 画像、RSS、サイトマップ、一覧のどれにも出ず、URL を開いても 404 になります。`hidden` と違い、URL を知っていても読めません。`private` を書かないか `false` にした記事は公開され、予約投稿なら公開時刻まで隠れます。開発サーバーでは `private: true` の記事も表示されます。

## Markdown の書き方

標準の Markdown と GFM (表、タスクリスト、取り消し線) が使えます。標準と違うのは次の点です。

- 改行がそのまま `<br>` になります (`remark-breaks`)。行末にスペースを2つ置く必要はありません
- `__テキスト__` は太字ではなく下線 (`<u>`) になります。太字には `**テキスト**` を使います
- `http://` と `https://` のリンクには `target="_blank" rel="noopener noreferrer"` が付きます
- h1〜h3 の見出しが目次に出ます
- コードブロックは Shiki でハイライトします (ライトは `github-light`、ダークは `tokyo-night`)

## 拡張記法

### リンクカード

URL をカードで表示します。OGP の情報はビルド時に取得します。

```md
@[](https://example.com)
@[カスタムタイトル](https://example.com)
@[](/article/記事ID)
```

`/article/記事ID` と書くと、このブログの記事をカードにできます。

取得した OGP は `src/data/link-card-cache.json` に保存し、デプロイのビルドはここから読みます。新しいリンクカードを書いたら、手元で `pnpm ogp` を実行して、このファイルも記事と一緒にコミットしてください。コミットしないと、デプロイのたびに取得し直すので、取得に失敗するとカードに画像が出ません。

```bash
pnpm ogp                       # まだ OGP が取れていないリンク (新しいものと前に失敗したもの) だけを取得する
pnpm ogp:refresh               # すべてのリンクを取り直す
pnpm ogp:refresh github.com    # URL にこの文字列を含むリンクだけを取り直す
```

`pnpm dev` と `pnpm build` も、取れていないリンクを取得してこのファイルに追記します。取得できなかったリンクは、ビルドのたびに `[link-card]` で始まる警告が出ます。

### アラート

GitHub と同じ書き方です。中では太字、斜体、リンク、コードも使えます。

```md
> [!NOTE]
> 補足情報です。

> [!TIP]
> 便利なヒントです。

> [!IMPORTANT]
> 重要な情報です。

> [!WARNING]
> 注意が必要な内容です。

> [!CAUTION]
> 危険な操作や、元に戻せない操作についての警告です。
```

### 絵文字

`:ショートコード:` が絵文字になります (`:sunny:`、`:+1:`、`:tada:` など)。使えるショートコードは [emoji cheat sheet](https://github.com/ikatyang/emoji-cheat-sheet/blob/master/README.md) にあります。

本番のサイトでは、絵文字を [Twemoji](https://github.com/jdecked/twemoji) の画像で表示します。ショートコードで書いた絵文字も、直接入力した絵文字も同じです。コードブロックとインラインコードの中は文字のまま残ります。OGP 画像のタイトルの絵文字も Twemoji で描きます。開発サーバー (`pnpm dev`) では OS の絵文字のまま表示されます。

### 数式 (KaTeX)

```md
インライン: $E = mc^2$

$$
\int_0^{\infty} e^{-x^2} dx = \frac{\sqrt{\pi}}{2}
$$
```

### Mermaid

ブラウザで Mermaid.js が図を描きます。

````md
```mermaid
graph TD
  A[開始] --> B{条件}
  B -->|Yes| C[処理A]
  B -->|No| D[処理B]
```
````

## メディアの埋め込み

画像の構文 (`![説明](URL)`) で書くと、URL の拡張子やドメインから種類を判定して、それぞれのプレイヤーで表示します。

| 種類 | 例 | 判定に使うもの |
|---|---|---|
| 動画 | `![説明](/files/記事ID/video.mp4)` | `.mp4`、`.webm`、`.mov`、`.avi` など |
| 音声 | `![説明](/files/記事ID/audio.mp3)` | `.mp3`、`.wav`、`.ogg`、`.m4a` など |
| PDF | `![説明](/files/記事ID/document.pdf)` | `.pdf` |
| YouTube | `![](https://youtu.be/VIDEO_ID)` | `youtube.com/watch`、`youtube.com/embed`、`youtu.be` |
| X (Twitter) | `![](https://x.com/user/status/1234567890)` | `x.com` と `twitter.com` の投稿 URL |

PDF は PDF.js のビューアで表示します。JS が動かないときは、PDF を開くリンクを出します。

判定がうまくいかないときは、タイトルに種類を書きます。

```md
![説明](https://example.com/file "video")
![説明](https://example.com/file "audio")
![説明](https://example.com/file "pdf")
![説明](https://example.com/file "youtube")
```

X の投稿は、コンポーネントや埋め込みコードでも載せられます。

```mdx
import TwitterEmbed from "../../components/i/TwitterEmbed.astro";

<TwitterEmbed url="https://twitter.com/user/status/1234567890" />

<div set:html={`<blockquote class="twitter-tweet">...</blockquote><script async src="https://platform.twitter.com/widgets.js"></script>`} />
```

`set:html` には、ほかの任意の HTML も入れられます。

## 画像やファイルの置き場所

記事で使うファイルは `public/files/<記事ID>/` に置き、`/files/<記事ID>/ファイル名` で参照します。`pnpm new` で記事を作ると、このディレクトリもできます。

```md
![スクリーンショット](/files/my-article/screenshot.png)
```

### ファイル管理画面 (`pnpm file`)

エクスプローラーでコピーする代わりに、ブラウザの管理画面でファイルを扱えます。

```bash
pnpm file           # article/<id> ブランチでは対象の記事を自動で選ぶ
pnpm file <記事ID>
```

`http://127.0.0.1:12631/` で開きます。左にファイルの一覧、右にプレビューと操作が並びます。

| 機能 | 使い方 |
|---|---|
| アップロード | 「アップロード」ボタンか、ドラッグ&ドロップ (複数可) |
| プレビュー | 画像、動画、音声、PDF をその場で表示 |
| 編集 (画像のみ) | トリミング、回転、反転、ズーム、1px ずつの移動。キーボードの `← ↑ ↓ →`、`Shift+矢印`、`+ -`、`0`、`Ctrl+S` も使える |
| PNG 変換 (画像のみ) | 「PNG 変換」ボタンで PNG 以外の画像を PNG にする。アニメーションは APNG にして保つ |
| リネーム | 上の入力欄を書き換えて Enter か「適用」 |
| 削除 | 「削除」ボタン (確認ダイアログあり) |
| Markdown コピー | `![名前](/files/<id>/file.png)` をコピー |
| URL コピー | 公開 URL をコピー |

保存するときの扱いはファイルの種類で変わります。

| 種類 | 拡張子 | 保存するときの処理 |
|---|---|---|
| 静止画 | `.jpg` `.jpeg` `.jpe` `.jfif` `.png` `.webp` `.avif` `.bmp` `.tif` `.tiff` | PNG に変換する (パレット量子化 q90)。新しいファイルとして保存するので、拡張子が変わっても既存の参照には影響しない |
| HEIC | `.heic` `.heif` | `heic-convert` で PNG に変換する (量子化あり) |
| SVG | `.svg` | ベクタのまま保存する |
| アニメーション | `.gif` `.apng` | 元の形式のまま保存する。静止した GIF は PNG に変換する |
| 動画 | `.mp4` `.m4v` `.webm` `.mov` `.avi` `.wmv` `.asf` `.mkv` `.flv` `.f4v` `.mts` `.m2ts` `.ts` `.ogv` `.3gp` `.vob` `.rm` `.rmvb` | そのまま保存する |
| 音声 | `.mp3` `.wav` `.ogg` `.oga` `.opus` `.m4a` `.m4b` `.aac` `.wma` `.aiff` `.aif` `.caf` `.flac` `.mid` `.midi` `.amr` | そのまま保存する |
| PDF | `.pdf` | そのまま保存する |

プレビューで再生できるかはブラウザによります (`.mov` を最後まで再生できるのは Safari だけ、など)。ブログに埋め込んだときも同じなので、`.mp4`、`.webm`、`.mp3`、`.ogg` を使ってください。

ファイル名に使えるのは、半角英数字、`-`、`_` と拡張子だけです (記事 ID と同じ制限)。アップロードするときは、それ以外の文字 (日本語、空白、記号など) を取り除いて保存します (`山の写真 (2024).jpg` は `2024.jpg` になる)。リネームでは、この制限に合わない名前は受け付けません。

### 大きすぎるファイルを圧縮する

Cloudflare Workers に置けるファイルは1つ 25 MiB までで、これを超えるファイルがあるとデプロイが失敗します。`comp` は 25 MiB を超えるファイルだけを圧縮し、それ以下のファイルには手を付けません。何度実行しても、上限に収まっているファイルの画質は落ちません。

```bash
pnpm comp           # article/<id> ブランチでは対象の記事を自動で選ぶ
pnpm comp <記事ID>
pnpm comp:all       # public/files/ のすべての記事
```

- 対象は画像 (PNG、JPEG、静止画の WebP) と動画 (`.mp4`、`.m4v`、`.mov`、`.webm`) です。拡張子は変わらないので、記事の参照はそのまま使えます
- 画質の高い設定から順に試し、25 MiB に収まった時点で止めます。PNG はまずロスレスで圧縮し、収まらなければ品質を少しずつ下げます。品質を下げても収まらないときだけ縮小します
- 動画は `ffmpeg` で再エンコードします (CRF 20 から順に試す)。`ffmpeg` をインストールしておいてください
- アニメーション画像や PDF など、自動で圧縮できないファイルが上限を超えていると、ファイル名を表示してエラーで終わります。手で圧縮するか分割してください
- `pnpm file` でアップロードした画像や編集した画像は、保存するときに別途 PNG に変換して圧縮されます

### ファイルの合計サイズを見る

```bash
pnpm size           # article/<id> ブランチでは対象の記事を自動で選ぶ
pnpm size <記事ID>
pnpm size:all       # 記事ごとの内訳 (サイズの大きい順) と総合計
```

## OGP 画像の背景を変える

OGP 画像 (SNS でシェアしたときのプレビュー) には、タイトルとサイト名が自動で入ります。背景は記事ごとに変えられます。

何もしなければ、`src/assets/og-background.png` を背景にして、右下に `public/logo.png` のロゴを重ねます。

### エディタで作る (`pnpm thumbnail`)

```bash
pnpm thumbnail           # article/<id> ブランチでは対象の記事を自動で選ぶ
pnpm thumbnail <記事ID>
```

`http://127.0.0.1:12630/` でエディタが開きます。

- 画像のアップロード (PNG、JPEG、WebP、AVIF、HEIC など。静止画は PNG に変換する)
- トリミング枠の移動とリサイズ (縦横比は 1200:630 で固定)
- 90° の回転、左右と上下の反転、ズーム
- 1px ずつの移動 (ボタンか矢印キー)

| キー | 動作 |
|---|---|
| `←` `↑` `↓` `→` | 1px 移動 |
| `Shift` + 矢印 | 10px 移動 |
| `+` / `-` | ズームイン / ズームアウト |
| `0` | リセット |
| `Ctrl+S` (Mac は `⌘+S`) | 保存 |

保存すると `public/files/<記事ID>/_thumbnail.png` (1200×630) に書き出し、次のビルドから使われます。

### 画像を直接置く

エディタを使わずに、1200×630 px ちょうどの画像を `public/files/<記事ID>/_thumbnail.png` (`.jpg`、`.jpeg`、`.webp` でもよい) に置いても使えます。サイズが違うとビルドが失敗します。
