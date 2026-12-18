# フォークして自分のブログにする

このリポジトリをフォークまたはクローンして、自分のブログとして使うための手順です。

## 前提

- Node.js 24 以上
- pnpm 12.0.0 以上
- デプロイ先は Cloudflare Workers の静的アセット (`wrangler.jsonc` を同梱)

```bash
pnpm install
pnpm dev     # ローカル開発サーバー
pnpm build   # 静的ビルド (dist/)
pnpm preview # ビルド結果のプレビュー
```

## 1. `src/consts.ts` を書き換える

サイト名、URL、SNS のリンク、著作権表示はこのファイルにまとめてあります。ヘッダー、フッター、OGP、RSS、About ページ、サイドバー、meta タグはここの値を参照します。

```ts
export const SITE_TITLE = "あなたのブログ名";
export const SITE_DESCRIPTION = "ブログの説明文";
export const SITE_URL = "https://your-blog.example.com"; // 末尾スラッシュなし
export const TWITTER_HANDLE = "@your_handle";
export const GITHUB_URL = "https://github.com/you";
export const PORTFOLIO_URL = "https://your-portfolio.example.com";
export const AUTHOR_NAME = "あなたの名前";
export const AUTHOR_BIO = "自己紹介文";
export const COPYRIGHT_HOLDER = "your-name";
export const COPYRIGHT_SINCE = 2025;
export const REPOSITORY_URL = `${GITHUB_URL}/static-blog`;
```

| 定数 | 反映先 |
|---|---|
| `SITE_TITLE` | ヘッダー、OGP の `og:title` と `og:site_name`、RSS のフィード名、`<title>` |
| `SITE_DESCRIPTION` | OGP の `og:description`、RSS、`<meta name="description">` |
| `SITE_URL` | OGP の URL、canonical URL、`astro.config.mjs` の `site`、RSS |
| `TWITTER_HANDLE` | Twitter Card の `twitter:site` と `twitter:creator`、フッターとサイドバーのリンク |
| `GITHUB_URL` | フッター、サイドバー、About ページのリンク |
| `PORTFOLIO_URL` | フッター、サイドバー、About ページのリンク |
| `AUTHOR_NAME` | `<meta name="author">`、サイドバーの表示名、About ページ |
| `AUTHOR_BIO` | サイドバーと About ページの自己紹介 |
| `COPYRIGHT_HOLDER` / `COPYRIGHT_SINCE` | フッターの著作権表示 (`© 開始年-今年 名義`)。`LICENSE` と `LICENSE-CONTENT` の名義と年も合わせて書き換える |
| `REPOSITORY_URL` | フッターから MIT ライセンス (`LICENSE`) へのリンク |

`astro.config.mjs` の `site` は `SITE_URL` を参照しているので、個別に書き換える必要はありません。

## 2. ドメインを設定する

カスタムドメインは Cloudflare のダッシュボードで Worker に設定します (「7. デプロイする」を参照)。

`.env.example` を `.env` にコピーし、`SITE` を `SITE_URL` と同じ URL にします。`remark-link-card` プラグインが、ローカル記事へのリンクの OGP を取得するときに使います。

## 3. 画像を差し替える

| ファイル | 用途 | 推奨サイズ |
|---|---|---|
| `public/icon.png` | ファビコン、ヘッダーのロゴ、プロフィールのアイコン | 正方形 (512×512 程度) |
| `public/header.png` | ヘッダーの下のバナー (右下にロゴ入り) | 1200×240 |
| `public/logo.png` | 記事の OGP 画像の右下に重ねるロゴ (背景透過) | 横長 (自由) |
| `public/thumbnail.png` | 記事以外のページの OGP 画像 (ロゴ入り) | 1200×630 |
| `src/assets/og-background.png` | 記事の OGP 画像のデフォルト背景 (ロゴなし) | 1200×630 |

記事ごとに OGP 画像の背景を変える方法は [README.writer.md](./README.writer.md#ogp-画像の背景を変える) にあります。

## 4. About ページとサイドバーの本文を書き換える

About ページは `consts.ts` の定数を参照していますが、本文は `src/pages/about.astro` に直接書いてあります。次の部分を自分の内容に書き換えてください。

- 「このブログについて」の説明文
- ライセンス表記 (記事と画像は CC BY-NC-SA 4.0、コードは MIT)。ライセンスを変えるなら `LICENSE` (コード) と `LICENSE-CONTENT` (記事と画像) も書き換える
- リンクの一覧。定数を参照しているので、SNS を増減するときだけ編集する

`src/components/AboutSidebar.astro` のライセンス表記も同じように書き換えます。

## 5. テーマカラーを変える (任意)

色は `src/styles/global.css` の先頭にまとめてあります。色の値は色相ごとのトークン (`--paper-*`、`--night-*`、`--sakura-*` など) に書き、ライトとダークで切り替わる役割のトークン (`--accent`、`--text-primary` など) がそれを参照します。アクセントカラーを変えるなら `--sakura-*` の値を書き換えてください。

OGP 画像のサイト名の色は CSS を参照できないので、`src/pages/og/[slug].png.ts` に直接書いてあります。

コードブロックのハイライトのテーマは `astro.config.mjs` の `shikiConfig.themes` で変えられます (デフォルトはライトが `github-light`、ダークが `tokyo-night`)。

## 6. 記事を書く

`pnpm new` で記事を作ります。フロントマターの書き方、記法、画像の置き場所、ファイル管理 (`pnpm file`) と OGP 画像の編集 (`pnpm thumbnail`) の使い方は [README.writer.md](./README.writer.md) にあります。

## 7. デプロイする

Cloudflare の Workers Builds (GitHub 連携) で、`main` ブランチに push するたびにビルドして Cloudflare Workers に公開します。ほかのブランチに push すると、本番には出さずにプレビューを作り、PR にプレビューの URL をコメントします。OG 画像と Twemoji の SVG は `node_modules/.astro/` の下にキャッシュするので、Workers Builds のビルドキャッシュを有効にしておくと次のビルドが速くなります。`wrangler.jsonc` の設定で `dist/` を静的アセットとして配信し、存在しないパスには `404.html` を返します。

記事のページ、トップページ、RSS、サイトマップへのリクエストだけは、先に `worker/` の Worker (Hono) を通ります。Worker はビルド時に書き出した記事の一覧 (`/posts.json`。外からは 404) を読み、リクエストの時刻でまだ公開時刻になっていない記事を隠します。フィードはビルドでは作らず、Worker がリクエストごとに [hono-feed](https://github.com/otnc/hono-feed) で作ります。サイトに埋め込む既定の URL は `/feed` で、`?format=atom` か `Accept` ヘッダーで形式を選べて、指定がなければ RSS を返します。形式を URL で固定したいときは、RSS は `/rss.xml` (と `/rss`)、Atom は `/atom.xml`、JSON Feed は `/feed.json` です。そのため `pnpm dev` ではフィードを開けません。確かめるときは `pnpm run build` のあと `pnpm exec wrangler dev` を使います。限定公開 (`hidden: true`) の記事は、サイトマップから外し、記事のページ、`.md`/`.mdx` の生ファイル、OG 画像に `X-Robots-Tag: noindex` を付けます。対象のパスは `wrangler.jsonc` の `assets.run_worker_first` で決めています。`wrangler.jsonc` を変えたら `pnpm exec wrangler types worker/worker-configuration.d.ts` で型を作り直してください (`.env` があると Astro 用の変数まで型に入るので、`--env-file` に空のファイルを渡します)。

1. `wrangler.jsonc` の `name` を自分の Worker 名にする
2. Cloudflare のダッシュボードの Workers & Pages で、GitHub のリポジトリをつないで Worker を作る。ビルドコマンドは `pnpm run build`、デプロイコマンドは `npx wrangler deploy`。プライベートリポジトリでも、Cloudflare の GitHub App にアクセスを許可すれば使える
3. Worker の Settings → Build で、ほかのブランチのビルド (プレビュー) とビルドキャッシュを有効にする
4. カスタムドメインを使うなら、Worker の Settings → Domains & Routes で追加する (ドメインが同じ Cloudflare アカウントにある場合)。`wrangler.jsonc` は本番の `workers.dev` の URL を無効にしているので (`workers_dev: false`)、カスタムドメインを使わないなら `true` にする

静的アセットは1ファイル 25 MiB までです。超えたファイルは `pnpm comp` で上限内に圧縮できます (画像は sharp、動画は `ffmpeg`)。

## 8. サンプル記事を消す

フォークしたら、次の2つを消すと記事のない状態になります。

- `src/content/blog/` の `.mdx` ファイル
- `public/files/` のフォルダ
