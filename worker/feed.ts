import type { Context } from "hono";
import { type FeedFormat, serveFeed } from "hono-feed";
import { type AppEnv, isPublished, loadPosts } from "./posts";

/** 形式ごとの正規の URL。リーダーに登録される URL を、形式ごとに 1 つに決めておく */
const FEED_PATH = {
  rss: "/rss.xml",
  atom: "/atom.xml",
  json: "/feed.json",
} as const satisfies Record<FeedFormat, string>;

// 予約投稿が公開時刻ちょうどに載るよう、毎回 ETag で確認させる
const cacheControl = { public: true, maxAge: 0, mustRevalidate: true };

/** 公開済みで限定公開でない記事のフィードの中身。予約投稿は公開時刻を過ぎたリクエストから載る */
const loadFeed = async (c: Context<AppEnv>) => {
  const { site, posts } = await loadPosts(c);
  const now = Date.now();
  const items = posts
    .filter((post) => !post.hidden && isPublished(post, now))
    .sort((a, b) => b.pubDate - a.pubDate)
    .map((post) => ({
      title: post.title,
      // Astro で生成していたころと同じ URL にして guid を変えない (リーダーで既読の記事が新着に戻らない)
      link: new URL(`/article/${post.slug}/`, site.url).href,
      description: post.description || undefined,
      published: new Date(post.pubDate),
      updated:
        post.updatedDate === null ? undefined : new Date(post.updatedDate),
      categories: post.tags.map((term) => ({ term })),
    }));
  const lastChanged = Math.max(
    0,
    ...items.map((item) => (item.updated ?? item.published).getTime()),
  );

  return {
    site,
    options: {
      title: site.title,
      description: site.description,
      link: `${site.url}/`,
      author: { name: site.author },
      language: "ja",
      updated: new Date(lastChanged),
    },
    items,
  };
};

/** 形式を URL で決める (/rss.xml /atom.xml /feed.json)。feedUrl には形式ごとの正規の URL を入れる */
export const serveFeedAs =
  (format: FeedFormat) => async (c: Context<AppEnv>) => {
    const { site, options, items } = await loadFeed(c);
    return serveFeed(
      c,
      {
        options: { ...options, feedUrl: `${site.url}${FEED_PATH[format]}` },
        items,
      },
      { format, cacheControl },
    );
  };

/**
 * 形式を読み手が選ぶ (/feed)。`?format=atom` か Accept ヘッダーで選べて、指定がなければ RSS を返す。
 * 返す形式がリクエストごとに変わるので、feedUrl は入れずにリクエストの URL を自分自身として示す
 */
export const serveNegotiatedFeed = async (c: Context<AppEnv>) => {
  const { options, items } = await loadFeed(c);
  return serveFeed(
    c,
    { options, items },
    { detectFromQuery: true, cacheControl },
  );
};
