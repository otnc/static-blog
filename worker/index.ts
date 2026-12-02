// 静的アセット (Astro のビルド結果) の前に立ち、予約投稿を公開時刻まで隠し、
// 限定公開 (hidden) の記事を検索エンジンに載せないようにする Worker。
// 公開時刻の判定はこの Worker のリクエスト時刻で行うので、閲覧者の端末の時計には左右されない。
// どのパスでこの Worker が動くかは wrangler.jsonc の assets.run_worker_first で決めている。

type ScheduledPost = {
  slug: string;
  /** 公開日時 (ミリ秒)。src/content.config.ts で日本時間として解釈済み */
  pubDate: number;
  tags: string[];
  hidden: boolean;
};

/** src/pages/scheduled-posts.json.ts がビルド時に書き出す内容 */
type Schedule = {
  /** トップページの一覧に載る記事 (hidden 以外) の数 */
  listedCount: number;
  /** トップページのタグごとの記事数 (hidden 以外) */
  tagCounts: Record<string, number>;
  /** ビルドした時点で pubDate が未来だった記事 */
  scheduled: ScheduledPost[];
  /** 限定公開 (hidden) の記事の slug */
  unlisted: string[];
};

const SCHEDULE_PATH = "/scheduled-posts.json";
const FEED_PATHS = new Set(["/rss.xml", "/rss", "/feed"]);

// どれも1つの記事に属するページ: 記事本体、.md/.mdx の生ファイル、旧 URL の転送、OG 画像
const ARTICLE_PATH_PATTERNS = [
  /^\/article\/([^/]+?)(?:\.mdx?)?\/?$/,
  /^\/(?:b|blog)\/([^/]+)\/?$/,
  /^\/og\/([^/]+)\.png$/,
];

const articleSlugOf = (pathname: string) => {
  for (const pattern of ARTICLE_PATH_PATTERNS) {
    const match = pathname.match(pattern);
    if (!match) continue;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      // 不正なパーセントエンコードはどの記事の slug とも一致しない
      return null;
    }
  }
  return null;
};

const loadSchedule = async (request: Request, env: Env) => {
  const response = await env.ASSETS.fetch(new URL(SCHEDULE_PATH, request.url));
  return (await response.json()) as Schedule;
};

// not_found_handling: "404-page" により、存在しないパスは 404.html がステータス 404 で返る
const notFound = (request: Request, env: Env) =>
  env.ASSETS.fetch(new URL("/__scheduled-post-not-found__", request.url));

// 書き換えた結果をブラウザが元のアセットの ETag で再利用しないよう、条件付きリクエストにしない
const fetchForRewrite = (request: Request, env: Env) => {
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  return env.ASSETS.fetch(new Request(request, { headers }));
};

// 記事の HTML には robots の meta があるが、.md/.mdx の生ファイルや OG 画像にはないのでヘッダーで伝える
const withNoindex = (response: Response) => {
  const tagged = new Response(response.body, response);
  tagged.headers.set("X-Robots-Tag", "noindex");
  return tagged;
};

const withoutValidators = (response: Response) => {
  const rewritten = new Response(response.body, response);
  rewritten.headers.delete("ETag");
  rewritten.headers.delete("Last-Modified");
  rewritten.headers.delete("Content-Length");
  return rewritten;
};

// CSS の属性セレクタの文字列として埋め込めるようにする
const cssString = (value: string) =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const hideFromIndex = (
  response: Response,
  schedule: Schedule,
  unpublished: ScheduledPost[],
) => {
  const listedUnpublished = unpublished.filter((post) => !post.hidden);
  const hiddenSlugs = new Set(listedUnpublished.map((post) => post.slug));
  const tagCounts = new Map(Object.entries(schedule.tagCounts));
  for (const post of listedUnpublished) {
    for (const tag of post.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) - 1);
    }
  }
  const listedCount = schedule.listedCount - listedUnpublished.length;
  const visibleTagCount = [...tagCounts.values()].filter((n) => n > 0).length;
  const affectedTags = new Set(listedUnpublished.flatMap((post) => post.tags));

  const rewriter = new HTMLRewriter()
    .on("#article-list > li[data-slug]", {
      element(item) {
        if (hiddenSlugs.has(item.getAttribute("data-slug") ?? "")) {
          item.remove();
        }
      },
    })
    .on("#result-count", {
      element(element) {
        element.setInnerContent(`${listedCount}件の記事`);
      },
    })
    .on("#tag-filter-badge", {
      element(element) {
        element.setInnerContent(`${visibleTagCount}個`);
      },
    })
    .on('.tag-chip[data-tag="all"] .tag-chip-count', {
      element(element) {
        element.setInnerContent(String(listedCount));
      },
    });
  for (const tag of affectedTags) {
    const count = tagCounts.get(tag) ?? 0;
    const chip = `.tag-chip[data-tag=${cssString(tag)}]`;
    if (count > 0) {
      rewriter.on(`${chip} .tag-chip-count`, {
        element(element) {
          element.setInnerContent(String(count));
        },
      });
    } else {
      rewriter.on(chip, {
        element(element) {
          element.remove();
        },
      });
    }
  }
  return withoutValidators(rewriter.transform(response));
};

// 前後の記事へのリンクが予約投稿を指していたら、空の枠に置き換える (左右の配置は保つ)
const hideFromArticleNav = (response: Response, hiddenSlugs: Set<string>) =>
  withoutValidators(
    new HTMLRewriter()
      .on(".article-nav a[href]", {
        element(link) {
          const slug = articleSlugOf(link.getAttribute("href") ?? "");
          if (slug !== null && hiddenSlugs.has(slug)) {
            link.replace("<div></div>", { html: true });
          }
        },
      })
      .transform(response),
  );

/**
 * RSS の <item> やサイトマップの <url> のうち、指定した記事の URL を含む要素を取り除く。
 * どちらもビルドで作る小さなファイルなので、全体を読み込んでから書き換える。
 */
const removeXmlEntries = async (
  response: Response,
  tagName: "item" | "url",
  hiddenSlugs: Set<string>,
) => {
  const xml = await response.text();
  const entryPattern = new RegExp(`<${tagName}>[\\s\\S]*?</${tagName}>`, "g");
  const urlPattern = /<(?:link|loc)>([^<]+)<\/(?:link|loc)>/g;
  const pointsToHidden = (entry: string) =>
    [...entry.matchAll(urlPattern)].some(([, url]) => {
      const slug = articleSlugOf(new URL(url).pathname);
      return slug !== null && hiddenSlugs.has(slug);
    });
  const filtered = xml.replace(entryPattern, (entry) =>
    pointsToHidden(entry) ? "" : entry,
  );
  return withoutValidators(new Response(filtered, response));
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === SCHEDULE_PATH) return notFound(request, env);

    const schedule = await loadSchedule(request, env);
    const now = Date.now();
    const unpublished = schedule.scheduled.filter((post) => post.pubDate > now);
    const hiddenSlugs = new Set(unpublished.map((post) => post.slug));
    const unlistedSlugs = new Set(schedule.unlisted);
    const slug = articleSlugOf(pathname);
    if (slug !== null && hiddenSlugs.has(slug)) return notFound(request, env);
    if (slug !== null && unlistedSlugs.has(slug)) {
      return withNoindex(await env.ASSETS.fetch(request));
    }

    if (pathname.startsWith("/sitemap-")) {
      const excluded = new Set([...hiddenSlugs, ...unlistedSlugs]);
      if (excluded.size === 0) return env.ASSETS.fetch(request);
      const response = await fetchForRewrite(request, env);
      return response.ok
        ? removeXmlEntries(response, "url", excluded)
        : response;
    }

    if (unpublished.length === 0) return env.ASSETS.fetch(request);

    const response = await fetchForRewrite(request, env);
    // 転送 (末尾スラッシュの付け足しなど) や 404 はそのまま返す
    if (!response.ok) return response;

    if (pathname === "/" || pathname === "/index.html") {
      return hideFromIndex(response, schedule, unpublished);
    }
    if (pathname.startsWith("/article/")) {
      return hideFromArticleNav(response, hiddenSlugs);
    }
    if (FEED_PATHS.has(pathname)) {
      return removeXmlEntries(response, "item", hiddenSlugs);
    }
    return response;
  },
} satisfies ExportedHandler<Env>;
