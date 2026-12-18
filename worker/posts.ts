import type { Context } from "hono";

export type Post = {
  slug: string;
  title: string;
  description: string;
  /** 公開日時 (ミリ秒)。src/content.config.ts で日本時間として解釈済み */
  pubDate: number;
  updatedDate: number | null;
  tags: string[];
  /** 限定公開。URL を知っていれば読めるが、一覧、RSS、サイトマップ、検索エンジンには出さない */
  hidden: boolean;
};

/** src/pages/posts.json.ts がビルド時に書き出す内容 */
export type PostsData = {
  site: { title: string; description: string; url: string; author: string };
  posts: Post[];
};

export type AppEnv = { Bindings: Env };

export const POSTS_PATH = "/posts.json";

export const loadPosts = async (c: Context<AppEnv>) => {
  const response = await c.env.ASSETS.fetch(new URL(POSTS_PATH, c.req.url));
  return (await response.json()) as PostsData;
};

// 公開時刻の判定は Worker のリクエスト時刻で行うので、閲覧者の端末の時計には左右されない
export const isPublished = (post: Post, now: number) => post.pubDate <= now;
