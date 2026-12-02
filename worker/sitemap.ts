import type { Context } from "hono";
import { articleSlugOf } from "./article-path";
import { fetchForRewrite, passThrough, withoutValidators } from "./assets";
import { type AppEnv, isPublished, loadPosts } from "./posts";

/** ビルドしたサイトマップから、予約投稿と限定公開の記事の <url> を取り除く */
export const serveSitemap = async (c: Context<AppEnv>) => {
  const { posts } = await loadPosts(c);
  const now = Date.now();
  const excluded = new Set(
    posts
      .filter((post) => post.hidden || !isPublished(post, now))
      .map((post) => post.slug),
  );
  if (excluded.size === 0) return passThrough(c);

  const response = await fetchForRewrite(c);
  if (!response.ok) return response;
  // ビルドで作る小さなファイルなので、全体を読み込んでから書き換える
  const xml = await response.text();
  const filtered = xml.replace(/<url>[\s\S]*?<\/url>/g, (entry) => {
    const loc = entry.match(/<loc>([^<]+)<\/loc>/)?.[1];
    const slug =
      loc === undefined ? null : articleSlugOf(new URL(loc).pathname);
    return slug !== null && excluded.has(slug) ? "" : entry;
  });
  return withoutValidators(new Response(filtered, response));
};
