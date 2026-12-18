import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { AUTHOR_NAME, SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "../consts";

// Worker (worker/) が予約投稿を公開時刻まで隠し、フィードを作るために読む記事の一覧。
// Worker がこのパスへの外からのアクセスを 404 にするので、公開前の記事の情報は外に出ない。
// 本番ビルドでは private: true の記事がコレクションに入らないので、ここにも載らない。
export const GET: APIRoute = async () => {
  const posts = await getCollection("blog");
  return Response.json({
    site: {
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      url: SITE_URL,
      author: AUTHOR_NAME,
    },
    posts: posts.map((post) => ({
      slug: post.id,
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate.getTime(),
      updatedDate: post.data.updatedDate?.getTime() ?? null,
      tags: post.data.tags,
      hidden: post.data.hidden,
    })),
  });
};
