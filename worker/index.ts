// 静的アセット (Astro のビルド結果) の前に立つ Worker。
// 予約投稿を公開時刻まで隠し、限定公開 (hidden) の記事を検索エンジンに載せず、フィード (RSS / Atom / JSON Feed) をリクエストごとに作る。
// どのパスでこの Worker が動くかは wrangler.jsonc の assets.run_worker_first で決めている。
import { Hono } from "hono";
import { serveArticle } from "./article";
import { notFound, passThrough } from "./assets";
import { utf8Charset } from "./charset";
import { serveFeedAs, serveNegotiatedFeed } from "./feed";
import { serveIndex } from "./index-page";
import { type AppEnv, POSTS_PATH } from "./posts";
import { serveSitemap } from "./sitemap";

const app = new Hono<AppEnv>();

app.use(utf8Charset);
app.get(POSTS_PATH, notFound);
app.get("/", serveIndex);
app.get("/index.html", serveIndex);
app.get("/rss.xml", serveFeedAs("rss"));
app.get("/rss", serveFeedAs("rss"));
app.get("/atom.xml", serveFeedAs("atom"));
app.get("/feed.json", serveFeedAs("json"));
app.get("/feed", serveNegotiatedFeed);
app.get("/:file{sitemap-.+\\.xml}", serveSitemap);
app.get("/article/*", serveArticle);
app.get("/b/*", serveArticle);
app.get("/blog/*", serveArticle);
app.get("/og/*", serveArticle);
app.all("*", passThrough);

export default app;
