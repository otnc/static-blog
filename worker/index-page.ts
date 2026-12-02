import type { Context } from "hono";
import { fetchForRewrite, passThrough, withoutValidators } from "./assets";
import { type AppEnv, isPublished, loadPosts } from "./posts";

// CSS の属性セレクタの文字列として埋め込めるようにする
const cssString = (value: string) =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/** トップページから予約投稿を取り除き、件数とタグの数を公開済みの記事に合わせる */
export const serveIndex = async (c: Context<AppEnv>) => {
  const { posts } = await loadPosts(c);
  const now = Date.now();
  // トップページ (index.astro) の一覧とタグの件数は hidden の記事を除いて数えている
  const listed = posts.filter((post) => !post.hidden);
  const unpublished = listed.filter((post) => !isPublished(post, now));
  if (unpublished.length === 0) return passThrough(c);

  const response = await fetchForRewrite(c);
  if (!response.ok) return response;

  const published = listed.filter((post) => isPublished(post, now));
  const tagCounts = new Map<string, number>();
  for (const post of published) {
    for (const tag of post.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const unpublishedSlugs = new Set(unpublished.map((post) => post.slug));
  const affectedTags = new Set(unpublished.flatMap((post) => post.tags));

  const rewriter = new HTMLRewriter()
    .on("#article-list > li[data-slug]", {
      element(item) {
        if (unpublishedSlugs.has(item.getAttribute("data-slug") ?? "")) {
          item.remove();
        }
      },
    })
    .on("#result-count", {
      element(element) {
        element.setInnerContent(`${published.length}件の記事`);
      },
    })
    .on("#tag-filter-badge", {
      element(element) {
        element.setInnerContent(`${tagCounts.size}個`);
      },
    })
    .on('.tag-chip[data-tag="all"] .tag-chip-count', {
      element(element) {
        element.setInnerContent(String(published.length));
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
