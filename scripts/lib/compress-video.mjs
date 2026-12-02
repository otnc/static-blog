import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

// `pnpm comp` で、上限を超えた動画を ffmpeg で再エンコードして縮める。拡張子 (コンテナ) は変えない

export const VIDEO_EXTS = [".mp4", ".m4v", ".mov", ".webm"];

// 画質の高い設定から順に試す。crf は小さいほど高画質で大きい。maxHeight を超える動画は縦横比を保って縮小する
const STEPS = [
  { crf: 20, maxHeight: null },
  { crf: 23, maxHeight: null },
  { crf: 26, maxHeight: null },
  { crf: 29, maxHeight: null },
  { crf: 26, maxHeight: 1080 },
  { crf: 29, maxHeight: 720 },
];

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function codecArgs(ext, crf) {
  if (ext === ".webm") {
    // VP9 の crf は 0〜63 で、x264 と同じ数値だと画質が高すぎるので底上げする
    return [
      "-c:v",
      "libvpx-vp9",
      "-crf",
      String(crf + 10),
      "-b:v",
      "0",
      "-c:a",
      "libopus",
      "-b:a",
      "128k",
    ];
  }
  return [
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    // ダウンロードを待たずに再生を始められるよう、メタデータを先頭に置く
    "-movflags",
    "+faststart",
  ];
}

/**
 * maxBytes を超える動画を maxBytes 以下まで再エンコードする。画質の高い設定から順に試し、収まった最初の結果を返す。
 * @param {string} filePath
 * @param {number} maxBytes
 * @param {(message: string) => void} log 試している設定を表示する
 * @returns {{buffer: Buffer} | {error: string}}
 */
export function shrinkVideoToFit(filePath, maxBytes, log) {
  if (!hasFfmpeg()) {
    return {
      error: "ffmpeg が見つかりません。インストールしてから実行してください",
    };
  }
  const ext = path.extname(filePath).toLowerCase();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "comp-video-"));
  const outPath = path.join(workDir, `out${ext}`);
  try {
    for (const step of STEPS) {
      log(
        `CRF ${step.crf}${step.maxHeight ? `、高さ ${step.maxHeight}px まで縮小` : ""} で再エンコード中…`,
      );
      const scale = step.maxHeight
        ? ["-vf", `scale=-2:'min(${step.maxHeight},ih)'`]
        : [];
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-loglevel",
          "error",
          "-i",
          filePath,
          ...scale,
          ...codecArgs(ext, step.crf),
          outPath,
        ],
        { stdio: ["ignore", "ignore", "inherit"] },
      );
      if (fs.statSync(outPath).size <= maxBytes) {
        return { buffer: fs.readFileSync(outPath) };
      }
    }
    return { error: "CRF 29、高さ 720px まで落としても上限に収まりません" };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
