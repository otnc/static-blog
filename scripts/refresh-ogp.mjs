// Re-fetches the OGP metadata of link cards and rewrites src/data/link-card-cache.json.
// Usage: pnpm ogp:refresh [part-of-url ...]   (no argument refreshes every URL)
import fs from "node:fs";
import path from "node:path";
import {
  fetchOgpLive,
  recordResult,
  persistCache,
  cachedUrls,
} from "../src/plugins/remark-link-card.mjs";

const CONCURRENCY = 4;
const blogDir = path.resolve("src/content/blog");
const filters = process.argv.slice(2);

const urlsInArticles = fs
  .readdirSync(blogDir)
  .filter((file) => /\.mdx?$/.test(file))
  .flatMap((file) => [
    ...fs
      .readFileSync(path.join(blogDir, file), "utf8")
      .matchAll(/@\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g),
  ])
  .map((match) => match[1]);

const urls = [...new Set([...urlsInArticles, ...cachedUrls()])]
  .filter((url) => filters.length === 0 || filters.some((f) => url.includes(f)))
  .sort();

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
