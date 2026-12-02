#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { shrinkImageToFit } from "./lib/compress-image.mjs";
import { VIDEO_EXTS, shrinkVideoToFit } from "./lib/compress-video.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, "..");
const publicFilesDir = path.join(rootDir, "public", "files");

function getCurrentBranchArticleId() {
  try {
    const branch = execSync("git branch --show-current", {
      cwd: rootDir,
      encoding: "utf-8",
    }).trim();
    const m = branch.match(/^article\/(.+)$/);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

function resolveArticleId(args) {
  const explicit = args.find((a) => !a.startsWith("-"));
  if (explicit) return explicit;
  const branchId = getCurrentBranchArticleId();
  if (!branchId) {
    throw new Error(
      "記事IDが指定されておらず、現在のブランチも 'article/<id>' 形式ではありません。\n" +
        "  使い方: pnpm comp <id>  または  article/<id> ブランチに切り替えてください。\n" +
        "          すべての記事をまとめて確認するには pnpm comp:all を実行してください。",
    );
  }
  return branchId;
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else if (entry.isFile()) results.push(full);
  }
  return results;
}

// Workers の静的アセットは1ファイル 25 MiB まで (https://developers.cloudflare.com/workers/static-assets/#limits)
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

async function shrinkToFit(filePath, log) {
  const ext = path.extname(filePath).toLowerCase();
  if (VIDEO_EXTS.includes(ext)) {
    return shrinkVideoToFit(filePath, MAX_ASSET_BYTES, log);
  }
  return shrinkImageToFit(fs.readFileSync(filePath), ext, MAX_ASSET_BYTES);
}

async function main() {
  const args = process.argv.slice(2);
  const all = args.includes("--all") || args.includes("-a");

  let targetDir;
  if (all) {
    targetDir = publicFilesDir;
    console.log(`[対象]   すべての記事 (public/files/)`);
  } else {
    const id = resolveArticleId(args);
    targetDir = path.join(publicFilesDir, id);
    console.log(`[記事ID] ${id}`);
    console.log(
      `[対象]   ${path.relative(rootDir, targetDir).replace(/\\/g, "/")}/`,
    );
  }
  console.log(
    `[基準]   25 MiB (Workers の1ファイルの上限) を超えるファイルだけ圧縮します`,
  );

  if (!fs.existsSync(targetDir)) {
    console.error(`エラー: ディレクトリが見つかりません: ${targetDir}`);
    process.exit(1);
  }
  console.log("");

  const baseDir = all ? publicFilesDir : targetDir;
  const oversized = walkFiles(targetDir).filter(
    (filePath) => fs.statSync(filePath).size > MAX_ASSET_BYTES,
  );
  let compressedCount = 0;
  const failures = [];
  for (const filePath of oversized) {
    const relPath = path.relative(baseDir, filePath).replace(/\\/g, "/");
    const originalSize = fs.statSync(filePath).size;
    console.log(`  ${relPath}  ${formatSize(originalSize)}`);
    const result = await shrinkToFit(filePath, (message) =>
      console.log(`    ${message}`),
    );
    if ("error" in result) {
      console.log(`    ✗ ${result.error}`);
      failures.push(relPath);
      continue;
    }
    fs.writeFileSync(filePath, result.buffer);
    console.log(`    ✓ ${formatSize(result.buffer.length)} に圧縮しました`);
    compressedCount++;
  }

  console.log("");
  if (oversized.length === 0) {
    console.log("上限を超えるファイルはありません。何も変更していません");
    return;
  }
  console.log(`完了: ${compressedCount} 件圧縮, ${failures.length} 件失敗`);
  if (failures.length > 0) {
    console.error(
      "上限を超えたままのファイルがあります。このままではデプロイできないので、手で圧縮するか分割してください:",
    );
    for (const relPath of failures) console.error(`  ${relPath}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("エラー:", err?.message ?? err);
  process.exit(1);
});
