import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { embeddedVideoAssets } from "./wix-video-overrides.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inventoryPath = path.join(projectRoot, "reports", "wix-video-inventory.json");
const outputRoot = path.join(projectRoot, "public", "assets", "wix-videos");
const manifestPath = path.join(outputRoot, "manifest.json");
const preferredQuality = "720p";

const inventory = JSON.parse(await readFile(inventoryPath, "utf8"));

function selectQuality(video) {
  const qualities = Array.isArray(video.qualities) ? video.qualities : [];
  return (
    qualities.find((quality) => quality.quality === preferredQuality) ||
    qualities.find((quality) => quality.quality === "1080p") ||
    qualities.at(-1)
  );
}

async function existingFileSize(filePath) {
  try {
    await access(filePath);
    return (await stat(filePath)).size;
  } catch {
    return 0;
  }
}

await mkdir(outputRoot, { recursive: true });
const assets = [];

const videos = [...inventory.uniqueVideos];
for (const override of embeddedVideoAssets) {
  if (!videos.some((video) => video.videoId === override.videoId)) videos.push(override);
}

for (const video of videos) {
  const quality = selectQuality(video);
  if (!quality?.url) throw new Error(`No downloadable quality for ${video.videoId}`);
  const filePath = path.join(outputRoot, `${video.videoId}.mp4`);
  const publicPath = `/assets/wix-videos/${video.videoId}.mp4`;
  const sourceUrl = new URL(quality.url, "https://video.wixstatic.com/").href;
  let bytes = await existingFileSize(filePath);
  let downloaded = false;

  if (!bytes) {
    const response = await fetch(sourceUrl, { redirect: "follow" });
    if (!response.ok) throw new Error(`${video.videoId} returned ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    await writeFile(filePath, body);
    bytes = body.length;
    downloaded = true;
  }

  assets.push({
    videoId: video.videoId,
    quality: quality.quality,
    bytes,
    publicPath,
    sourceUrl,
    pages: video.pages,
  });
  process.stdout.write(`${video.videoId}: ${downloaded ? "downloaded" : "cached"} ${bytes} bytes\n`);
}

await writeFile(
  manifestPath,
  `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      preferredQuality,
      assetCount: assets.length,
      totalBytes: assets.reduce((total, asset) => total + asset.bytes, 0),
      assets,
    },
    null,
    2,
  )}\n`,
);

process.stdout.write(
  `${JSON.stringify({ assetCount: assets.length, totalBytes: assets.reduce((total, asset) => total + asset.bytes, 0) })}\n`,
);
