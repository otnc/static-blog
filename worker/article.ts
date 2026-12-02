import type { Context } from "hono";
import { articleSlugOf } from "./article-path";
import {
  fetchForRewrite,
  notFound,
  passThrough,
  asUtf8PlainText,
  withNoindex,
  withoutValidators,
} from "./assets";
import { type AppEnv, isPublished, loadPosts } from "./posts";

// 前後の記事へのリンクが予約投稿を指していたら、空の枠に置き換える (左右の配置は保つ)
const hideFromArticleNav = (
  response: Response,
  unpublishedSlugs: Set<string>,
) =>
  withoutValidators(
    new HTMLRewriter()
      .on(".article-nav a[href]", {
        element(link) {
          const slug = articleSlugOf(link.getAttribute("href") ?? "");
          if (slug !== null && unpublishedSlugs.has(slug)) {
            link.replace("<div></div>", { html: true });
          }
        },
      })
      .transform(response),
  );

const RAW_SOURCE_PATH = /^\/article\/[^/]+\.mdx?$/;

/** 記事本体、.md/.mdx の生ファイル、旧 URL の転送、OG 画像 */
export const serveArticle = async (c: Context<AppEnv>) => {
  const response = await serveArticleAsset(c);
  const { pathname } = new URL(c.req.url);
  return response.ok && RAW_SOURCE_PATH.test(pathname)
    ? asUtf8PlainText(response)
    : response;
};

const serveArticleAsset = async (c: Context<AppEnv>) => {
  const { posts } = await loadPosts(c);
  const now = Date.now();
  const { pathname } = new URL(c.req.url);
  const slug = articleSlugOf(pathname);
  const post = posts.find((candidate) => candidate.slug === slug);
  if (post !== undefined && !isPublished(post, now)) return notFound(c);
  if (post?.hidden) return withNoindex(await passThrough(c));

  const unpublishedSlugs = new Set(
    posts.filter((p) => !isPublished(p, now)).map((p) => p.slug),
  );
  if (unpublishedSlugs.size === 0 || !pathname.startsWith("/article/")) {
    return passThrough(c);
  }
  const response = await fetchForRewrite(c);
  // 転送 (末尾スラッシュの付け足しなど)、404、.md の生ファイルはそのまま返す
  const isHtml = response.headers.get("Content-Type")?.startsWith("text/html");
  if (!response.ok || !isHtml) return response;
  return hideFromArticleNav(response, unpublishedSlugs);
};
