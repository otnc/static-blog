import type { Context } from "hono";
import { serveFeed } from "hono-feed";
import { type AppEnv, isPublished, loadPosts } from "./posts";

/** 公開済みで限定公開でない記事の RSS。予約投稿は公開時刻を過ぎたリクエストから載る */
export const serveRss = async (c: Context<AppEnv>) => {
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

  return serveFeed(
    c,
    {
      options: {
        title: site.title,
        description: site.description,
        link: `${site.url}/`,
        // /rss や /feed から読まれても、正規の URL を自分自身として示す
        feedUrl: `${site.url}/rss.xml`,
        language: "ja",
        updated: new Date(lastChanged),
      },
      items,
    },
    {
      format: "rss",
      // 予約投稿が公開時刻ちょうどに載るよう、毎回 ETag で確認させる
      cacheControl: { public: true, maxAge: 0, mustRevalidate: true },
    },
  );
};
