import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceOrigin = "https://www.dcom.com.sg";
const reportPath = path.join(projectRoot, "reports", "wix-video-inventory.json");
const migrationData = JSON.parse(
  await readFile(path.join(projectRoot, "app", "wix-migration-data.json"), "utf8"),
);

const userAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

function decodeAttribute(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function extractVideos(html) {
  const videos = [];
  for (const match of html.matchAll(/data-video-info="([^"]+)"/gi)) {
    try {
      const info = JSON.parse(decodeAttribute(match[1]));
      if (!info.videoId) continue;
      videos.push({
        videoId: info.videoId,
        width: info.videoWidth || null,
        height: info.videoHeight || null,
        autoPlay: Boolean(info.autoPlay),
        playbackRate: info.playbackRate || 1,
        qualities: Array.isArray(info.qualities) ? info.qualities : [],
      });
    } catch {
      // Ignore malformed third-party widgets; only Wix media JSON is relevant.
    }
  }
  return videos;
}

async function scanPage(pagePath) {
  try {
    const response = await fetch(`${sourceOrigin}${pagePath}`, {
      headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
    });
    if (!response.ok) return { path: pagePath, status: response.status, videos: [] };
    return { path: pagePath, status: response.status, videos: extractVideos(await response.text()) };
  } catch (error) {
    return { path: pagePath, status: 0, error: error instanceof Error ? error.message : String(error), videos: [] };
  }
}

async function mapWithConcurrency(values, limit, mapper) {
  const results = new Array(values.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex++;
      results[index] = await mapper(values[index]);
      if ((index + 1) % 25 === 0) process.stdout.write(`Scanned ${index + 1}/${values.length}\n`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker));
  return results;
}

const pagePaths = Object.keys(migrationData.seo).sort();
const pages = await mapWithConcurrency(pagePaths, 8, scanPage);
const uniqueVideos = new Map();

for (const page of pages) {
  const uniqueOnPage = new Set();
  for (const video of page.videos) {
    const current = uniqueVideos.get(video.videoId) || { ...video, pages: [] };
    if (!uniqueOnPage.has(video.videoId)) current.pages.push(page.path);
    uniqueOnPage.add(video.videoId);
    uniqueVideos.set(video.videoId, current);
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  sourceOrigin,
  totalUrls: pagePaths.length,
  successfulUrls: pages.filter((page) => page.status === 200).length,
  urlsWithVideo: pages.filter((page) => page.videos.length > 0).length,
  uniqueVideoCount: uniqueVideos.size,
  uniqueVideos: [...uniqueVideos.values()].sort((a, b) => a.videoId.localeCompare(b.videoId)),
  pageResults: pages,
};

await mkdir(path.dirname(reportPath), { recursive: true });
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(
  `${JSON.stringify({
    totalUrls: report.totalUrls,
    successfulUrls: report.successfulUrls,
    urlsWithVideo: report.urlsWithVideo,
    uniqueVideoCount: report.uniqueVideoCount,
    reportPath,
  })}\n`,
);
