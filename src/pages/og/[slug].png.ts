import type { APIRoute, GetStaticPaths } from "astro";
import { getCollection } from "astro:content";
import satori from "satori";
import sharp from "sharp";
import { SITE_TITLE } from "../../consts";
import { findCustomThumbnailPath } from "../../utils/thumbnail";
import { jst } from "../../utils/jst";
import { loadTwemojiSvg, twemojiIconsIn } from "../../utils/twemoji";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const TARGET_WIDTH = 1200;
const TARGET_HEIGHT = 630;

// 生成済み PNG の永続キャッシュ。
// キーは「出力に影響する全要素」のハッシュ (タイトル・公開日・サイト名・サムネイル内容・下記レンダリングコードのバージョン)。レンダリング処理 (satori レイアウト/フォント/sharp 設定) を変更したら CACHE_VERSION を上げてキャッシュを無効化すること。
const CACHE_VERSION = "5";
// Workers Builds がビルドのあいだで残すのは node_modules/.astro (Astro のキャッシュ) なので、その下に置く
const CACHE_DIR = path.resolve("node_modules/.astro/og-cache");

// public/thumbnail.png is this background with the logo baked in. Article OG images darken the background, so they start from the logo-free version and draw the logo on top at the same size and position.
const DEFAULT_BACKGROUND_PATH = path.resolve("src/assets/og-background.png");
const LOGO_PATH = path.resolve("public/logo.png");
const LOGO_WIDTH = 200;
const LOGO_MARGIN = 24;

// サムネイル元ファイルの内容ハッシュ (mtime ではなく内容ベース。CI のチェックアウトで mtime が変わってもキャッシュが効くようにするため)。
const thumbSourceHashCache = new Map<string, string>();
function fileHash(target: string): string {
  const cached = thumbSourceHashCache.get(target);
  if (cached) return cached;
  const h = crypto
    .createHash("sha256")
    .update(fs.readFileSync(target))
    .digest("hex");
  thumbSourceHashCache.set(target, h);
  return h;
}

function thumbnailSourceSignature(slug: string): string {
  const customPath = findCustomThumbnailPath(slug);
  if (customPath) return `custom:${fileHash(customPath)}`;
  return `default:${fileHash(DEFAULT_BACKGROUND_PATH)}:${fileHash(LOGO_PATH)}`;
}

function cacheKeyFor(title: string, date: string, slug: string): string {
  const sig = [
    CACHE_VERSION,
    title,
    date,
    SITE_TITLE,
    thumbnailSourceSignature(slug),
  ].join("\0");
  return crypto.createHash("sha256").update(sig).digest("hex");
}

let fontData: ArrayBuffer | null = null;
const thumbnailCache = new Map<string, string>();
let defaultThumbnailDataUri: string | null = null;
let logoImage: { src: string; height: number } | null = null;

async function loadFont(): Promise<ArrayBuffer> {
  if (fontData) return fontData;
  const fontPath = path.resolve("src/assets/NotoSansJP-Bold.woff2");
  fontData = fs.readFileSync(fontPath).buffer as ArrayBuffer;
  return fontData;
}

async function loadLogo(): Promise<{ src: string; height: number }> {
  if (logoImage) return logoImage;
  const { data, info } = await sharp(LOGO_PATH)
    .resize({ width: LOGO_WIDTH, kernel: "lanczos3" })
    .png()
    .toBuffer({ resolveWithObject: true });
  logoImage = {
    src: `data:image/png;base64,${data.toString("base64")}`,
    height: info.height,
  };
  return logoImage;
}

function loadDefaultThumbnail(): string {
  if (defaultThumbnailDataUri) return defaultThumbnailDataUri;
  const buf = fs.readFileSync(DEFAULT_BACKGROUND_PATH);
  defaultThumbnailDataUri = `data:image/png;base64,${buf.toString("base64")}`;
  return defaultThumbnailDataUri;
}

async function loadThumbnail(slug: string): Promise<string> {
  const cached = thumbnailCache.get(slug);
  if (cached) return cached;

  const customPath = findCustomThumbnailPath(slug);
  if (!customPath) {
    const uri = loadDefaultThumbnail();
    thumbnailCache.set(slug, uri);
    return uri;
  }

  const ext = path.extname(customPath).toLowerCase();
  let sharpInput: Buffer | string = customPath;
  if (ext === ".heic" || ext === ".heif") {
    const raw = fs.readFileSync(customPath);
    const heicConvert = (await import("heic-convert")).default;
    const converted = await heicConvert({ buffer: raw as any, format: "PNG" });
    sharpInput = Buffer.from(converted as any);
  }

  const meta = await sharp(sharpInput).metadata();
  if (meta.width !== TARGET_WIDTH || meta.height !== TARGET_HEIGHT) {
    const rel = path.relative(process.cwd(), customPath).replace(/\\/g, "/");
    throw new Error(
      `[og:${slug}] カスタムサムネイルのサイズが不正です: ${rel}\n` +
        `  実際: ${meta.width}×${meta.height} px / 期待: ${TARGET_WIDTH}×${TARGET_HEIGHT} px\n` +
        `  → \`pnpm thumbnail ${slug}\` で編集して保存し直してください。`,
    );
  }

  const png = await sharp(sharpInput).png().toBuffer();
  const uri = `data:image/png;base64,${png.toString("base64")}`;
  thumbnailCache.set(slug, uri);
  return uri;
}

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getCollection("blog");
  return posts.map((post) => ({
    params: { slug: post.id },
    props: {
      title: post.data.title,
      date: jst(post.data.pubDate).format("YYYY/MM/DD"),
      slug: post.id,
    },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { title, date, slug } = props as {
    title: string;
    date: string;
    slug: string;
  };

  // 永続キャッシュ判定 (タイトル・サムネイル内容が同じなら再生成不要)
  const cacheFile = path.join(
    CACHE_DIR,
    `${cacheKeyFor(title, date, slug)}.png`,
  );
  if (fs.existsSync(cacheFile)) {
    const cached = fs.readFileSync(cacheFile);
    return new Response(cached as any, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  const font = await loadFont();
  const bgImage = await loadThumbnail(slug);
  const logo = findCustomThumbnailPath(slug) ? null : await loadLogo();

  const svg = await satori(
    {
      type: "div",
      props: {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          fontFamily: '"Noto Sans JP"',
          position: "relative",
          overflow: "hidden",
        },
        children: [
          // Background image
          {
            type: "img",
            props: {
              src: bgImage,
              style: {
                position: "absolute",
                top: "0",
                left: "0",
                width: "100%",
                height: "100%",
                objectFit: "cover",
              },
            },
          },
          // Dark overlay for text readability
          {
            type: "div",
            props: {
              style: {
                position: "absolute",
                top: "0",
                left: "0",
                width: "100%",
                height: "100%",
                background: "rgba(0, 0, 0, 0.55)",
              },
            },
          },
          ...(logo
            ? [
                {
                  type: "img",
                  props: {
                    src: logo.src,
                    width: LOGO_WIDTH,
                    height: logo.height,
                    style: {
                      position: "absolute",
                      right: `${LOGO_MARGIN}px`,
                      bottom: `${LOGO_MARGIN}px`,
                    },
                  },
                },
              ]
            : []),
          // Article title. Satori paints positioned boxes above in-flow ones (as CSS does), so the text boxes are positioned too, or the absolute background would cover them.
          {
            type: "div",
            props: {
              style: {
                position: "relative",
                display: "flex",
                flexGrow: "1",
                alignItems: "center",
                justifyContent: "center",
                padding: "40px 60px",
                textAlign: "center",
              },
              children: {
                type: "div",
                props: {
                  style: {
                    fontSize: title.length > 30 ? "42px" : "52px",
                    fontWeight: "700",
                    color: "#ffffff",
                    lineHeight: "1.4",
                    textShadow: "0 2px 8px rgba(0,0,0,0.6)",
                  },
                  children: title,
                },
              },
            },
          },
          // Publication date and site name at bottom
          {
            type: "div",
            props: {
              style: {
                position: "relative",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "8px",
                paddingBottom: "40px",
              },
              children: [
                {
                  type: "div",
                  props: {
                    style: {
                      fontSize: "26px",
                      fontWeight: "700",
                      color: "#ffffff",
                      textShadow: "0 2px 6px rgba(0,0,0,0.5)",
                    },
                    children: date,
                  },
                },
                {
                  type: "div",
                  props: {
                    style: {
                      fontSize: "28px",
                      fontWeight: "700",
                      // sakura-300 in global.css; satori cannot read CSS custom properties.
                      color: "#f4a9c4",
                      textShadow: "0 2px 6px rgba(0,0,0,0.5)",
                    },
                    children: SITE_TITLE,
                  },
                },
              ],
            },
          },
        ],
      },
    },
    {
      width: 1200,
      height: 630,
      fonts: [
        {
          name: "Noto Sans JP",
          data: font,
          weight: 700,
          style: "normal",
        },
      ],
      // タイトルの絵文字はフォントにないので、記事のページと同じ Twemoji の画像で描く
      loadAdditionalAsset: async (code, segment) => {
        if (code !== "emoji") return [];
        const [icon] = twemojiIconsIn(segment);
        const svg = icon === undefined ? null : await loadTwemojiSvg(icon);
        return svg === null
          ? []
          : `data:image/svg+xml;base64,${svg.toString("base64")}`;
      },
    },
  );

  const png = await sharp(Buffer.from(svg)).png().toBuffer();

  // 次回ビルド以降のために永続キャッシュへ書き込む
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, png);

  return new Response(png as any, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
