/**
 * remark: @[](url) 構文で OGP リンクカードを埋め込み
 * ビルド時に OGP メタデータを取得してリッチカードを生成。
 * ローカル記事リンク (/article/xxx) はファイルシステムから直接読み取り。
 */
import fs from "fs";
import path from "path";
import { visit } from "unist-util-visit";
import matter from "gray-matter";
import { decode as decodeHtmlEntities } from "he";
import { load as cheerioLoad } from "cheerio";

// 取得結果はリポジトリに保存し、CI でも使う。外部サイトの取得はビルドのたびに失敗しうるので、一度取れたカードはデプロイしても変わらないようにする。
// 新しい URL はローカルのビルドで取得して追記される。取り直すときは `pnpm ogp:refresh` を使う。`OGP_CACHE=0` ならキャッシュを読み書きしない。
export const CACHE_PATH = path.resolve(
  process.cwd(),
  "src/data/link-card-cache.json",
);
const CACHE_ENABLED = process.env.OGP_CACHE !== "0";
const CACHE_WRITABLE = CACHE_ENABLED && !process.env.CI;
const FAILURE_RETRY_MS = 24 * 60 * 60 * 1000;

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HEAD_BYTES = 512 * 1024;
const MAX_META_REFRESH_HOPS = 3;
const USER_AGENT =
  "Mozilla/5.0 (compatible; static-blog-link-card/1.0; +https://blog.montblank.fun)";
// Cloudflare などが bot に返す確認ページ。成功として保存すると、カードのタイトルがこの文言になる
const BOT_CHALLENGE_TITLE =
  /^(Just a moment\.\.\.|Client Challenge|Attention Required!.*|Access denied)$/i;

/** @type {Map<string, {title: string, description: string, image: string | null, siteName: string, fetchedAt: string} | {failedAt: string, reason: string}>} */
const fileCache = new Map();
let fileCacheDirty = false;

if (CACHE_ENABLED) {
  try {
    for (const [url, entry] of Object.entries(
      JSON.parse(fs.readFileSync(CACHE_PATH, "utf8")),
    )) {
      fileCache.set(url, entry);
    }
  } catch {
    // キャッシュ未作成 or 破損時は空から始める
  }
}

/** Writes the cache with sorted keys so that diffs stay small. */
export function persistCache() {
  if (!CACHE_WRITABLE || !fileCacheDirty) return;
  const sorted = Object.fromEntries(
    [...fileCache.entries()].sort(([a], [b]) => a.localeCompare(b)),
  );
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  // U+2028 / U+2029 are valid in JSON but editors flag them as unusual line terminators; the escaped form parses to the same string.
  const json = JSON.stringify(sorted, null, 2)
    .replaceAll(" ", "\\u2028")
    .replaceAll(" ", "\\u2029");
  fs.writeFileSync(CACHE_PATH, `${json}\n`);
  fileCacheDirty = false;
}

function resolveSiteOrigin() {
  const fromEnv =
    (typeof process !== "undefined" && process.env.SITE) ||
    (typeof import.meta !== "undefined" && import.meta.env?.SITE);
  if (fromEnv) return fromEnv;

  try {
    const configPath = path.resolve(process.cwd(), "astro.config.mjs");
    const configText = fs.readFileSync(configPath, "utf8");
    const match = configText.match(/\bsite\s*:\s*["']([^"']+)["']/);
    if (match) return match[1];
  } catch {
    // ignore
  }

  return "";
}

const SITE_ORIGIN = resolveSiteOrigin();

// ローカル記事メタデータのキャッシュ
const localArticleCache = new Map();

/** consts.ts から SITE_TITLE を取得 */
function resolveSiteTitle() {
  try {
    const constsPath = path.resolve(process.cwd(), "src/consts.ts");
    const text = fs.readFileSync(constsPath, "utf8");
    const m = text.match(/SITE_TITLE\s*=\s*["']([^"']+)["']/);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

const SITE_TITLE_VALUE = resolveSiteTitle();

/**
 * ローカルの /article/{slug} パスから記事メタデータを直接取得。
 * HTTP 不要で GitHub Actions 上でも確実に動作。
 */
function resolveLocalArticle(localPath) {
  // 見出しへのリンク (/article/{slug}/#見出し) やクエリ付きでも同じ記事のカードにする
  const articlePath = new URL(localPath, "https://local.invalid").pathname;
  if (localArticleCache.has(articlePath))
    return localArticleCache.get(articlePath);

  // /article/{slug} or /article/{slug}/ からスラッグを抽出
  const slugMatch = articlePath.match(/^\/(article|blog)\/([^/]+)\/?$/);
  if (!slugMatch) {
    localArticleCache.set(articlePath, null);
    return null;
  }

  const slug = slugMatch[2];
  const contentDir = path.resolve(process.cwd(), "src/content/blog");

  let filePath = null;
  for (const ext of [".mdx", ".md"]) {
    const candidate = path.join(contentDir, `${slug}${ext}`);
    if (fs.existsSync(candidate)) {
      filePath = candidate;
      break;
    }
  }

  if (!filePath) {
    localArticleCache.set(articlePath, null);
    return null;
  }

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const { data } = matter(raw);

    const result = {
      title: data.title || slug,
      description: data.description || "",
      image: `/og/${slug}.png`,
      siteName: SITE_TITLE_VALUE || "Blog",
    };

    localArticleCache.set(articlePath, result);
    return result;
  } catch {
    localArticleCache.set(articlePath, null);
    return null;
  }
}

/** HTML から <meta> の content 値を抽出 (cheerio で DOM パース) */
function getMeta($, ...properties) {
  for (const prop of properties) {
    const value =
      $(`meta[property="${prop}"]`).attr("content") ??
      $(`meta[name="${prop}"]`).attr("content");
    if (value != null) return value.trim();
  }
  return null;
}

/**
 * Reads the response up to </head> (at most MAX_HEAD_BYTES) and decodes it with the page's charset.
 * Pages such as Amazon put </head> past 60 KB, so a small fixed limit loses the meta tags.
 */
async function readHead(res) {
  const chunks = [];
  let total = 0;
  let tail = "";
  const reader = res.body?.getReader();
  if (reader) {
    try {
      while (total < MAX_HEAD_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.length;
        const text = tail + Buffer.from(value).toString("latin1");
        if (/<\/head>/i.test(text)) break;
        tail = text.slice(-6);
      }
    } finally {
      reader.cancel().catch(() => {});
    }
  }
  const bytes = Buffer.concat(chunks);
  const charset =
    res.headers.get("content-type")?.match(/charset=["']?([\w-]+)/i)?.[1] ??
    bytes
      .subarray(0, 4096)
      .toString("latin1")
      .match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

async function fetchWithRetry(url, init) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if ((res.status === 429 || res.status >= 500) && attempt === 0) continue;
      return res;
    } catch (error) {
      if (attempt > 0) throw error;
    }
  }
}

/** npm's package pages answer bots with a Cloudflare challenge, so read the registry instead. */
async function fetchNpmPackage(url) {
  const name = new URL(url).pathname.match(
    /^\/package\/((?:@[^/]+\/)?[^/]+)/,
  )?.[1];
  if (!name) throw new Error("npm のパッケージ名を URL から読めません");
  const res = await fetchWithRetry(
    `https://registry.npmjs.org/${name.replace("/", "%2f")}/latest`,
    {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const pkg = await res.json();
  return {
    title: pkg.name ?? name,
    description: pkg.description ?? "",
    image: null,
    siteName: "npm",
  };
}

async function fetchHead(url) {
  const res = await fetchWithRetry(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "ja,en;q=0.8",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { $: cheerioLoad(await readHead(res)), pageUrl: res.url || url };
}

/** Returns the target of `<meta http-equiv="refresh" content="0;url=...">`, or null. */
function metaRefreshTarget($, pageUrl) {
  const content = $('meta[http-equiv="refresh" i]').attr("content");
  const rawTarget = content?.match(/url\s*=\s*['"]?([^'"]+)/i)?.[1]?.trim();
  if (!rawTarget) return null;
  try {
    const target = new URL(rawTarget, pageUrl).href;
    return target === pageUrl ? null : target;
  } catch {
    return null;
  }
}

async function fetchPageOgp(url) {
  let { $, pageUrl } = await fetchHead(url);
  // Pages like this site's /blog/{slug} redirect with a meta refresh instead of HTTP,
  // so their own title is "リダイレクト中..." and the card needs the destination's
  for (let hop = 0; hop < MAX_META_REFRESH_HOPS; hop++) {
    const target = metaRefreshTarget($, pageUrl);
    if (!target) break;
    ({ $, pageUrl } = await fetchHead(target));
  }

  const title =
    getMeta($, "og:title", "twitter:title") ??
    ($("title").first().text().trim() || url);
  if (BOT_CHALLENGE_TITLE.test(title))
    throw new Error("ボット判定のページが返りました");
  const description =
    getMeta($, "og:description", "twitter:description", "description") ?? "";
  const rawImage = getMeta(
    $,
    "og:image",
    "og:image:secure_url",
    "twitter:image",
  );
  let image = null;
  if (rawImage) {
    try {
      image = new URL(rawImage, pageUrl).href;
    } catch {
      image = null;
    }
  }
  const siteName = getMeta($, "og:site_name") ?? hostnameOf(pageUrl);

  return {
    title: decodeHtmlEntities(title),
    description: decodeHtmlEntities(description),
    image,
    siteName: decodeHtmlEntities(siteName),
  };
}

/**
 * Fetches OGP metadata for a remote URL without touching the cache.
 * Throws when the page cannot be fetched, so callers can report the reason.
 *
 * @example
 * const ogp = await fetchOgpLive("https://example.com"); // { title, description, image, siteName }
 */
export async function fetchOgpLive(url) {
  return hostnameOf(url) === "www.npmjs.com"
    ? fetchNpmPackage(url)
    : fetchPageOgp(url);
}

/**
 * Records a fetch result in the cache. A failure keeps an earlier successful entry,
 * so a temporary outage does not erase a card that used to work.
 */
export function recordResult(url, ogp, reason) {
  if (ogp) {
    fileCache.set(url, { ...ogp, fetchedAt: new Date().toISOString() });
  } else if (!fileCache.get(url)?.title) {
    fileCache.set(url, { failedAt: new Date().toISOString(), reason });
  } else {
    return;
  }
  fileCacheDirty = true;
}

export function cachedUrls() {
  return [...fileCache.keys()];
}

export function hasCachedOgp(url) {
  return Boolean(fileCache.get(url)?.title);
}

// 同じビルドの中で同じ URL を2回取得しないように、取得中の Promise を共有する
const inFlight = new Map();

const warnedFailures = new Set();

async function fetchOgp(url) {
  const cached = fileCache.get(url);
  if (cached?.title) return cached;
  // 失敗した URL は、CI では取り直さず、ローカルでは1日経つまで取り直さない
  if (
    cached?.failedAt &&
    (process.env.CI ||
      Date.now() - Date.parse(cached.failedAt) < FAILURE_RETRY_MS)
  ) {
    if (!warnedFailures.has(url)) {
      warnedFailures.add(url);
      console.warn(
        `[link-card] 前回 OGP を取得できなかった URL です: ${url} (${cached.reason})`,
      );
    }
    return null;
  }
  if (inFlight.has(url)) return inFlight.get(url);

  const promise = fetchOgpLive(url).then(
    (ogp) => {
      if (CACHE_ENABLED) recordResult(url, ogp, null);
      return ogp;
    },
    (error) => {
      const reason =
        error?.name === "TimeoutError"
          ? "timeout"
          : String(error?.message ?? error);
      console.warn(
        `[link-card] OGP を取得できませんでした: ${url} (${reason})`,
      );
      if (CACHE_ENABLED) recordResult(url, null, reason);
      return null;
    },
  );
  inFlight.set(url, promise);
  return promise;
}

/**
 * mdxJsxFlowElement ノードを構築。
 * @astrojs/mdx が remark プラグインから受け付ける唯一の HTML 注入方法。
 */
function jsxAttr(name, value) {
  return { type: "mdxJsxAttribute", name, value: String(value) };
}

function jsxElem(name, attrPairs, children) {
  return {
    type: "mdxJsxFlowElement",
    name,
    attributes: (attrPairs ?? []).map(([n, v]) => jsxAttr(n, v)),
    children: children ?? [],
  };
}

function buildCard(ogp, url, customLabel) {
  const title = customLabel || ogp?.title || url;
  const description = ogp?.description?.trim() || "";
  const image = ogp?.image || null;
  const siteName =
    ogp?.siteName ||
    (() => {
      try {
        return new URL(url).hostname;
      } catch {
        return url;
      }
    })();

  const t = (val) => ({ type: "text", value: val });

  const textChildren = [
    jsxElem("p", [["class", "link-card-title"]], [t(title)]),
    ...(description
      ? [jsxElem("p", [["class", "link-card-description"]], [t(description)])]
      : []),
    jsxElem("p", [["class", "link-card-sitename"]], [t(siteName)]),
  ];

  const imgElem = image
    ? jsxElem("img", [
        ["class", "link-card-image"],
        ["src", image],
        ["alt", ""],
        ["loading", "lazy"],
        ["decoding", "async"],
      ])
    : jsxElem("div", [["class", "link-card-image link-card-image--none"]]);

  return jsxElem(
    "a",
    [
      ["class", "link-card"],
      ["href", url],
      ["target", "_blank"],
      ["rel", "noopener noreferrer"],
    ],
    [
      jsxElem(
        "div",
        [["class", "link-card-body"]],
        [jsxElem("div", [["class", "link-card-text"]], textChildren), imgElem],
      ),
    ],
  );
}

/** break ノードで行に分割 */
function splitByBreaks(children) {
  const lines = [];
  let current = [];
  for (const child of children) {
    if (child.type === "break") {
      lines.push(current);
      current = [];
    } else {
      current.push(child);
    }
  }
  lines.push(current);
  return lines;
}

/** @[...](url) パターンにマッチするか */
function isCardLine(line) {
  const m = line.filter((c) => !(c.type === "text" && c.value === ""));
  return (
    m.length === 2 &&
    m[0].type === "text" &&
    m[0].value === "@" &&
    m[1].type === "link" && // remote URLs or local site paths
    (m[1].url.startsWith("http") || m[1].url.startsWith("/"))
  );
}

function getCardInfo(line) {
  const m = line.filter((c) => !(c.type === "text" && c.value === ""));
  const link = m[1];
  const label =
    link.children
      .filter((c) => c.type === "text")
      .map((c) => c.value)
      .join("") || null;
  return { url: link.url, label };
}

function resolveUrlForOgp(url) {
  if (url.startsWith("/")) {
    const origin = SITE_ORIGIN.endsWith("/")
      ? SITE_ORIGIN.slice(0, -1)
      : SITE_ORIGIN;
    return `${origin}${url}`;
  }
  return url;
}

export default function remarkLinkCard() {
  return async (tree) => {
    const tasks = [];

    visit(tree, "paragraph", (node, index, parent) => {
      if (!parent || index == null) return;

      const lines = splitByBreaks(node.children);

      if (!lines.some(isCardLine)) return;

      // Build segments: {type:"card", url, label} | {type:"text", nodes[]}
      const segments = lines.map((line) => {
        if (isCardLine(line)) {
          return { type: "card", ...getCardInfo(line) };
        }
        const hasContent = line.some(
          (c) => !(c.type === "text" && c.value.trim() === ""),
        );
        return { type: "text", nodes: line, hasContent };
      });

      tasks.push({ node, parent, segments });
    });

    await Promise.all(
      tasks.map(async ({ node, parent, segments }) => {
        const replacements = [];
        let textBuffer = []; // accumulate consecutive text-lines

        const flushText = () => {
          if (textBuffer.length === 0) return;
          const paraChildren = [];
          for (let i = 0; i < textBuffer.length; i++) {
            if (i > 0) paraChildren.push({ type: "break" });
            paraChildren.push(...textBuffer[i]);
          }
          replacements.push({ type: "paragraph", children: paraChildren });
          textBuffer = [];
        };

        for (const seg of segments) {
          if (seg.type === "card") {
            flushText();
            const isRemote = seg.url.startsWith("http");
            const isLocal = seg.url.startsWith("/");

            let ogp;
            if (isLocal) {
              // ローカル記事はファイルシステムから直接取得 (HTTP 不要)
              ogp = resolveLocalArticle(seg.url);
              if (!ogp && SITE_ORIGIN) {
                // ファイルが見つからない場合は HTTP フォールバック
                ogp = await fetchOgp(resolveUrlForOgp(seg.url));
              }
            } else {
              ogp = await fetchOgp(seg.url);
            }

            replacements.push(buildCard(ogp, seg.url, seg.label));
          } else if (seg.hasContent) {
            textBuffer.push(seg.nodes);
          }
        }
        flushText();

        const i = parent.children.indexOf(node);
        if (i !== -1) parent.children.splice(i, 1, ...replacements);
      }),
    );

    persistCache();
  };
}
