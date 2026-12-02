import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import twemoji from "@twemoji/api";

// npm の @twemoji/api には画像が入っていないので、同じバージョンの SVG を配布元の jsDelivr から取ってくる
const { version } = createRequire(import.meta.url)(
  "@twemoji/api/package.json",
) as { version: string };
const ASSET_BASE = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@${version}/assets/svg/`;
// Workers Builds がビルドのあいだで残すのは node_modules/.astro (Astro のキャッシュ) なので、その下に置く
const CACHE_DIR = path.resolve("node_modules/.astro/twemoji-cache", version);

/** テキストに含まれる絵文字の Twemoji のファイル名 (例: "1f600") を、現れた順に返す */
export const twemojiIconsIn = (text: string) => {
  const icons: string[] = [];
  // callback が false を返すと置き換えずに残るので、ファイル名を集めるだけに使える
  twemoji.parse(text, {
    callback: (icon) => {
      icons.push(icon);
      return false;
    },
  });
  return icons;
};

/**
 * 絵文字の SVG を返す。ビルドのたびに取りに行かないよう CACHE_DIR に保存する。
 * Twemoji にない絵文字 (配布元が 404 を返すもの) は null。
 */
export const loadTwemojiSvg = async (icon: string) => {
  const cached = path.join(CACHE_DIR, `${icon}.svg`);
  if (fs.existsSync(cached)) return fs.readFileSync(cached);

  const response = await fetch(`${ASSET_BASE}${icon}.svg`);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(
      `Twemoji の ${icon}.svg を取得できません (HTTP ${response.status})`,
    );
  }
  const svg = Buffer.from(await response.arrayBuffer());
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cached, svg);
  return svg;
};
