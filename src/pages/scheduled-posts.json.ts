import type { APIRoute } from "astro";
import { getCollection } from "astro:content";

// Worker (worker/index.ts) が予約投稿を公開時刻まで隠し、限定公開の記事を検索エンジンから外すために読む一覧。
// Worker がこのパスへの外からのアクセスを 404 にするので、公開前の記事の情報は外に出ない。
// scheduled にはビルドした時点で pubDate が未来の記事だけを載せる。
export const GET: APIRoute = async () => {
  const buildTime = Date.now();
  const posts = await getCollection("blog");

  // トップページ (index.astro) の一覧とタグの件数は hidden の記事を除いて数えている
  const listed = posts.filter((post) => !post.data.hidden);
  const tagCounts: Record<string, number> = {};
  for (const post of listed) {
    for (const tag of post.data.tags)
      tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
  }

  const scheduled = posts
    .filter((post) => post.data.pubDate.getTime() > buildTime)
    .map((post) => ({
      slug: post.id,
      pubDate: post.data.pubDate.getTime(),
      tags: post.data.tags,
      hidden: post.data.hidden,
    }));

  const unlisted = posts
    .filter((post) => post.data.hidden)
    .map((post) => post.id);

  return new Response(
    JSON.stringify({
      listedCount: listed.length,
      tagCounts,
      scheduled,
      unlisted,
    }),
    { headers: { "Content-Type": "application/json; charset=utf-8" } },
  );
};
