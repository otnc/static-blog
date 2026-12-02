// どれも1つの記事に属するページ: 記事本体、.md/.mdx の生ファイル、旧 URL の転送、OG 画像
const ARTICLE_PATH_PATTERNS = [
  /^\/article\/([^/]+?)(?:\.mdx?)?\/?$/,
  /^\/(?:b|blog)\/([^/]+)\/?$/,
  /^\/og\/([^/]+)\.png$/,
];

export const articleSlugOf = (pathname: string) => {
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
