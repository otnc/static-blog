import type { Context } from "hono";
import type { AppEnv } from "./posts";

export const passThrough = (c: Context<AppEnv>) =>
  c.env.ASSETS.fetch(c.req.raw);

// not_found_handling: "404-page" により、存在しないパスは 404.html がステータス 404 で返る
export const notFound = (c: Context<AppEnv>) =>
  c.env.ASSETS.fetch(new URL("/__not-found__", c.req.url));

// 書き換えた結果をブラウザが元のアセットの ETag で再利用しないよう、条件付きリクエストにしない
export const fetchForRewrite = (c: Context<AppEnv>) => {
  const headers = new Headers(c.req.raw.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  return c.env.ASSETS.fetch(new Request(c.req.raw, { headers }));
};

export const withoutValidators = (response: Response) => {
  const rewritten = new Response(response.body, response);
  rewritten.headers.delete("ETag");
  rewritten.headers.delete("Last-Modified");
  rewritten.headers.delete("Content-Length");
  return rewritten;
};

// 記事の HTML には robots の meta があるが、.md/.mdx の生ファイルや OG 画像にはないのでヘッダーで伝える
export const withNoindex = (response: Response) => {
  const tagged = new Response(response.body, response);
  tagged.headers.set("X-Robots-Tag", "noindex");
  return tagged;
};

// 静的アセットは .md を text/markdown、.mdx を text/mdx で返す。
// text/mdx だと表示せずにダウンロードするブラウザもあるので、どちらも UTF-8 のプレーンテキストとして返す
export const asUtf8PlainText = (response: Response) => {
  const text = new Response(response.body, response);
  text.headers.set("Content-Type", "text/plain; charset=utf-8");
  return text;
};
