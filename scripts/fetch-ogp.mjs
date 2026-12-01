// Fetches the OGP metadata of link cards into src/data/link-card-cache.json without building the site.
// Usage:
//   pnpm ogp                          fetch only links that have no OGP yet (new or previously failed)
//   pnpm ogp:refresh [part-of-url ...] refetch every link, or only the ones containing a given part
import fs from "node:fs";
import path from "node:path";
import {
  fetchOgpLive,
  recordResult,
  persistCache,
  cachedUrls,
  hasCachedOgp,
} from "../src/plugins/remark-link-card.mjs";

const CONCURRENCY = 4;
const blogDir = path.resolve("src/content/blog");
const args = process.argv.slice(2);
const missingOnly = args.includes("--missing");
const filters = args.filter((arg) => arg !== "--missing");

const urlsInArticles = fs
  .readdirSync(blogDir)
  .filter((file) => /\.mdx?$/.test(file))
  .flatMap((file) => [
    ...fs
      .readFileSync(path.join(blogDir, file), "utf8")
      .matchAll(/@\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g),
  ])
  .map((match) => match[1]);

const urls = [
  ...new Set(
    missingOnly ? urlsInArticles : [...urlsInArticles, ...cachedUrls()],
  ),
]
  .filter((url) => !missingOnly || !hasCachedOgp(url))
  .filter((url) => filters.length === 0 || filters.some((f) => url.includes(f)))
  .sort();

if (urls.length === 0) {
  console.log("取得が必要なリンクはありません。");
  process.exit(0);
}

let failed = 0;
const queue = [...urls];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        const ogp = await fetchOgpLive(url);
        recordResult(url, ogp, null);
        console.log(`${ogp.image ? "ok      " : "no image"} ${url}`);
      } catch (error) {
        failed++;
        const reason =
          error?.name === "TimeoutError"
            ? "timeout"
            : String(error?.message ?? error);
        recordResult(url, null, reason);
        console.log(`failed   ${url} (${reason})`);
      }
    }
  }),
);

persistCache();
console.log(
  `\n${urls.length} 件を取得し、${failed} 件が失敗しました。失敗したものは前に取れた内容があればそれを残しています。`,
);
