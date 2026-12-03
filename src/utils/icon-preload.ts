import { icons as materialSymbols } from "@iconify-json/material-symbols";

const PREFIX = materialSymbols.prefix;

// <iconify-icon> で使うアイコン名は "material-symbols:xxx" の形で書くこと。名前を組み立てると拾えない。
// 拾えなかったアイコンも Iconify の API から取得されるので表示はされる (埋め込みより一瞬遅れるだけ)
const sources = import.meta.glob<string>("/src/**/*.{astro,ts,mjs}", {
  query: "?raw",
  import: "default",
  eager: true,
});

// astro-icon の <Icon name="..."> や PageHeading の iconName="..." はビルド時に SVG になるので、埋め込む対象から外す
const ICON_NAME = new RegExp(
  `([nN]ame\\s*=\\s*["'])?${PREFIX}:([a-z0-9-]+)`,
  "g",
);

const usedIconNames = new Set(
  Object.values(sources).flatMap((source) =>
    [...source.matchAll(ICON_NAME)]
      .filter(([, astroIconName]) => astroIconName === undefined)
      .map(([, , name]) => name),
  ),
);

const pickIcons = () => {
  const icons: typeof materialSymbols.icons = {};
  const aliases: NonNullable<typeof materialSymbols.aliases> = {};
  for (const name of usedIconNames) {
    const alias = materialSymbols.aliases?.[name];
    const iconName = alias ? alias.parent : name;
    const icon = materialSymbols.icons[iconName];
    if (icon === undefined) continue;
    if (alias) aliases[name] = alias;
    icons[iconName] = icon;
  }
  return { icons, aliases };
};

/**
 * iconify-icon が読み込み時に取り込む `window.IconifyPreload` の中身。
 * <iconify-icon> で使う material-symbols のアイコンだけをビルド時に埋め込み、API の取得待ちで空のアイコンが描かれるのを防ぐ。
 */
export const iconifyPreload = {
  prefix: PREFIX,
  width: materialSymbols.width,
  height: materialSymbols.height,
  ...pickIcons(),
};
