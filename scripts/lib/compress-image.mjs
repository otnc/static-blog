import sharp from "sharp";

// `pnpm file` のアップロードと編集の保存 (compressUpload / compressPng) と、`pnpm comp` で上限を超えた画像を縮める処理 (shrinkImageToFit) で使う画像圧縮。
// アップロードは新しいファイルなので静止画を PNG に変換する。`pnpm comp` は拡張子を変えると記事の ![](...) が切れるので、同じ拡張子で書き戻す。

export const JPEG_EXTS = [".jpg", ".jpeg", ".jpe", ".jfif"];

// sharp の format 名 → 拡張子 (アニメ画像の出力拡張子決定に使用)
export const SHARP_FORMAT_TO_EXT = {
  png: ".png",
  jpeg: ".jpg",
  webp: ".webp",
  gif: ".gif",
  avif: ".avif",
  tiff: ".tif",
  svg: ".svg",
  heif: ".heic",
};

// アップロードと編集の保存で使う設定。pngEffort は libimagequant の探索量で、高いほど小さく遅い
const UPLOAD = { pngQuality: 80, pngEffort: 10, maxDimension: 2048 };

async function readMeta(buffer) {
  try {
    return await sharp(buffer, { animated: true }).metadata();
  } catch {
    return null;
  }
}

function isAnimated(meta) {
  return (meta?.pages ?? 1) > 1;
}

function encodePngQuantized(buffer) {
  // libimagequant でパレット量子化。スクリーンショットや図はほぼ劣化なくサイズが減る
  return sharp(buffer)
    .resize({
      width: UPLOAD.maxDimension,
      height: UPLOAD.maxDimension,
      fit: "inside",
      withoutEnlargement: true,
    })
    .png({
      compressionLevel: 9,
      adaptiveFiltering: true,
      palette: true,
      quality: UPLOAD.pngQuality,
      effort: UPLOAD.pngEffort,
    })
    .toBuffer();
}

/**
 * アップロード時の圧縮。静止画はすべて PNG (パレット量子化) に変換する。
 * 新規ファイルなので拡張子が変わっても記事参照に影響しない。
 * アニメ (GIF / APNG / animated WebP) だけは再エンコードせず元形式を保持する。
 * SVG / HEIC は呼び出し側で処理。
 * @param {Buffer} buffer
 * @param {string} ext
 * @returns {Promise<{buffer: Buffer, ext: string}>}
 */
export async function compressUpload(buffer, ext) {
  const e = ext.toLowerCase();
  const meta = await readMeta(buffer);

  if (isAnimated(meta)) {
    const outExt = SHARP_FORMAT_TO_EXT[meta.format] || e || ".gif";
    return { buffer, ext: outExt };
  }

  try {
    return { buffer: await encodePngQuantized(buffer), ext: ".png" };
  } catch {
    // 変換に失敗した場合は元のまま保存
    return { buffer, ext: e };
  }
}

/**
 * 編集後 / PNG 変換後の生 PNG を圧縮して書き戻す用。
 * canvas などから得た非圧縮寄りの PNG をパレット量子化で軽量化する。
 * 量子化に失敗した場合は最大圧縮のロスレス PNG にフォールバックする。
 * @param {Buffer} buffer
 * @returns {Promise<Buffer>}
 */
export async function compressPng(buffer) {
  try {
    return await encodePngQuantized(buffer);
  } catch {
    return sharp(buffer)
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toBuffer();
  }
}

// 上限を超えた画像を、劣化の少ない設定から順に試す。scale は長辺に掛ける倍率。
// 品質を一通り下げても収まらないときだけ縮小する (縮小のほうが見た目の変化が大きいため)
const SHRINK_STEPS = {
  png: [
    { lossless: true, scale: 1 },
    ...[90, 80, 70, 60].map((quality) => ({ quality, scale: 1 })),
    ...[0.85, 0.7, 0.55, 0.4].map((scale) => ({ quality: 80, scale })),
  ],
  jpeg: [
    ...[92, 88, 84, 80, 75, 70].map((quality) => ({ quality, scale: 1 })),
    ...[0.85, 0.7, 0.55, 0.4].map((scale) => ({ quality: 80, scale })),
  ],
  webp: [
    ...[90, 85, 80, 75, 70].map((quality) => ({ quality, scale: 1 })),
    ...[0.85, 0.7, 0.55, 0.4].map((scale) => ({ quality: 80, scale })),
  ],
};

function formatOf(ext) {
  if (ext === ".png") return "png";
  if (JPEG_EXTS.includes(ext)) return "jpeg";
  if (ext === ".webp") return "webp";
  return null;
}

function encodeStep(buffer, meta, format, step) {
  const img = sharp(buffer);
  if (step.scale < 1) {
    img.resize({
      width: Math.round(meta.width * step.scale),
      height: Math.round(meta.height * step.scale),
      fit: "inside",
    });
  }
  if (format === "png") {
    return step.lossless
      ? img.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
      : img
          .png({
            compressionLevel: 9,
            adaptiveFiltering: true,
            palette: true,
            quality: step.quality,
            effort: 10,
          })
          .toBuffer();
  }
  if (format === "jpeg") {
    // 4:2:0 だと色がにじむので 4:4:4 で色情報を保持する
    return img
      .jpeg({
        quality: step.quality,
        mozjpeg: true,
        chromaSubsampling: "4:4:4",
      })
      .toBuffer();
  }
  return img.webp({ quality: step.quality, effort: 6 }).toBuffer();
}

/**
 * maxBytes を超える画像を、拡張子を変えずに maxBytes 以下まで縮める。
 * 劣化の少ない設定から順に試し、収まった最初の結果を返す。
 * 対象は PNG / JPEG / 静止 WebP。
 * @param {Buffer} buffer
 * @param {string} ext 拡張子 (例: ".png")
 * @param {number} maxBytes
 * @returns {Promise<{buffer: Buffer} | {error: string}>}
 */
export async function shrinkImageToFit(buffer, ext, maxBytes) {
  const format = formatOf(ext.toLowerCase());
  if (format === null) return { error: "圧縮できない画像の形式です" };
  const meta = await readMeta(buffer);
  if (meta === null) return { error: "画像として読み込めません" };
  if (isAnimated(meta)) {
    return { error: "アニメーション画像は自動で圧縮できません" };
  }

  for (const step of SHRINK_STEPS[format]) {
    const out = await encodeStep(buffer, meta, format, step);
    if (out.length <= maxBytes) return { buffer: out };
  }
  return { error: "長辺を 40% まで縮小しても上限に収まりません" };
}
