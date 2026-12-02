import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import * as cheerio from "cheerio";
import type { AnyNode, Text } from "domhandler";
import twemoji from "@twemoji/api";
import { loadTwemojiSvg, twemojiIconsIn } from "../utils/twemoji";

const ASSET_DIR = "twemoji";

// ここに入った絵文字は文字のまま残す。<title> やスクリプトは画像にできず、コードはコピーしたときに絵文字のまま取れるようにする
const KEEP_AS_TEXT = "head, script, style, textarea, noscript, svg, pre, code";

const textNodesOutside = ($: cheerio.CheerioAPI) =>
  $("body *")
    .addBack()
    .contents()
    .toArray()
    .filter(
      (node: AnyNode): node is Text =>
        node.type === "text" &&
        twemoji.test(node.data) &&
        $(node).parent().closest(KEEP_AS_TEXT).length === 0,
    );

/**
 * ビルドした HTML の絵文字を Twemoji の画像に置き換える。
 * 使われている絵文字の SVG だけを dist/twemoji/ に置くので、閲覧者は外部の CDN にアクセスしない。
 * 開発サーバー (astro dev) では置き換えず、OS の絵文字のまま表示する。
 */
export const twemojiIntegration = (): AstroIntegration => ({
  name: "twemoji",
  hooks: {
    "astro:build:done": async ({ dir, logger }) => {
      const outDir = fileURLToPath(dir);
      const htmlFiles = fs
        .readdirSync(outDir, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".html"))
        .map((file) => path.join(outDir, file));

      const pages = htmlFiles.flatMap((file) => {
        const html = fs.readFileSync(file, "utf8");
        if (!twemoji.test(html)) return [];
        // 元の HTML の位置を記録させ、置き換えるテキストの範囲だけを書き換える。
        // cheerio で全体を書き出し直すと、crossorigin が crossorigin="" になるなど関係ない箇所まで変わる
        const $ = cheerio.load(html, { sourceCodeLocationInfo: true });
        const nodes = textNodesOutside($);
        return nodes.length === 0 ? [] : [{ file, html, nodes }];
      });

      const icons = new Set(
        pages.flatMap(({ nodes }) =>
          nodes.flatMap((node) => twemojiIconsIn(node.data)),
        ),
      );
      fs.mkdirSync(path.join(outDir, ASSET_DIR), { recursive: true });
      const available = new Set<string>();
      await Promise.all(
        [...icons].map(async (icon) => {
          const svg = await loadTwemojiSvg(icon);
          if (svg === null) {
            logger.warn(
              `Twemoji に ${icon} の画像がないので、文字のまま表示します`,
            );
            return;
          }
          fs.writeFileSync(path.join(outDir, ASSET_DIR, `${icon}.svg`), svg);
          available.add(icon);
        }),
      );

      for (const { file, html, nodes } of pages) {
        // 後ろから置き換えれば、手前のテキストの位置がずれない
        const replaced = nodes
          .toSorted(
            (a, b) =>
              b.sourceCodeLocation!.startOffset -
              a.sourceCodeLocation!.startOffset,
          )
          .reduce((result, node) => {
            const { startOffset, endOffset } = node.sourceCodeLocation!;
            // 元の HTML のテキストをそのまま使うと、&mdash; のような文字参照も書き換えずに済む
            const source = result.slice(startOffset, endOffset);
            const withImages = twemoji.parse(source, {
              callback: (icon) =>
                available.has(icon) ? `/${ASSET_DIR}/${icon}.svg` : false,
            });
            return (
              result.slice(0, startOffset) +
              withImages +
              result.slice(endOffset)
            );
          }, html);
        fs.writeFileSync(file, replaced);
      }
      logger.info(
        `${pages.length} ページの絵文字を Twemoji にしました (${available.size} 種類)`,
      );
    },
  },
});
