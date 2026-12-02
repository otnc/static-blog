import type { MiddlewareHandler } from "hono";

// public/_headers と同じく、テキストの Content-Type に charset がなければ UTF-8 を明示する。
// _headers は Worker を通るパスには効かないので、こちらで付ける
const TEXT_TYPE =
  /^(?:text\/|application\/(?:[\w.+-]+\+)?(?:json|xml)\b|image\/svg\+xml)/i;

export const utf8Charset: MiddlewareHandler = async (c, next) => {
  await next();
  const type = c.res.headers.get("Content-Type");
  if (type === null || !TEXT_TYPE.test(type) || /charset=/i.test(type)) return;
  // ASSETS から受け取ったレスポンスのヘッダーは変更できないので作り直す
  const response = new Response(c.res.body, c.res);
  response.headers.set("Content-Type", `${type}; charset=utf-8`);
  c.res = response;
};
