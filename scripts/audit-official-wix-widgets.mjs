import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationData = (await import("../app/wix-migration-data.json", { with: { type: "json" } })).default;
const origin = process.argv[2] || "https://www.dcom.com.sg";
const routes = Object.keys(migrationData.seo);
const concurrency = 5;
const retryDelay = (attempt) => 500 * (attempt + 1);

const featurePatterns = {
  slideShowGallery: /data-testid=["']gallery-(?:next|prev)Button["']|data-testid=["']slide-show-gallery-items["']/i,
  wixSlideshow: /class=["'][^"']*\bwixui-slideshow\b[^"']*["']|data-testid=["']slidesWrapper["']/i,
  proGallery: /<pro-gallery\b|data-hook=["'][^"']*(?:pro-gallery|gallery-container)[^"']*["']/i,
  carouselRole: /aria-roledescription=["']carousel["']/i,
  wixIframe: /<wix-iframe\b/i,
  slideControls: /data-testid=["'][^"']*(?:next|previous|prev)[^"']*(?:slide|gallery)|data-hook=["'][^"']*(?:next|previous|prev)[^"']*(?:slide|gallery)/i,
  wixStoresGallery: /data-hook=["'](?:product-gallery|product-media-gallery|gallery-thumbnails)["']/i,
  blogRecentPosts: /data-hook=["'][^"']*recent-posts[^"']*["']|Recent Posts/i,
};

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function fetchWithRetry(url) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36",
        },
        redirect: "follow",
      });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return { html: await response.text(), finalUrl: response.url, status: response.status };
    } catch (error) {
      lastError = error;
      await sleep(retryDelay(attempt));
    }
  }
  throw lastError;
}

function nearbyComponentIds(html, pattern) {
  const ids = new Set();
  for (const match of html.matchAll(new RegExp(pattern.source, `${pattern.flags.includes("i") ? "i" : ""}g`))) {
    const start = Math.max(0, match.index - 10000);
    const prefix = html.slice(start, match.index);
    const componentMatches = [...prefix.matchAll(/\bid=["'](comp-[a-z0-9]+)["']/gi)];
    const component = componentMatches.at(-1)?.[1];
    if (component) ids.add(component);
  }
  return [...ids];
}

function inspect(pathname, fetched) {
  const features = {};
  for (const [name, pattern] of Object.entries(featurePatterns)) {
    if (!pattern.test(fetched.html)) continue;
    features[name] = {
      count: [...fetched.html.matchAll(new RegExp(pattern.source, `${pattern.flags.includes("i") ? "i" : ""}g`))].length,
      componentIds: nearbyComponentIds(fetched.html, pattern),
    };
  }
  return {
    pathname,
    status: fetched.status,
    finalUrl: fetched.finalUrl,
    features,
    likelyAutoCarousel:
      Boolean(
        features.slideShowGallery ||
          features.wixSlideshow ||
          features.carouselRole ||
          features.slideControls ||
          features.wixIframe,
      ),
  };
}

const results = new Array(routes.length);
let nextIndex = 0;
let completed = 0;

async function worker() {
  while (nextIndex < routes.length) {
    const index = nextIndex;
    nextIndex += 1;
    const pathname = routes[index];
    try {
      results[index] = inspect(pathname, await fetchWithRetry(`${origin}${pathname}`));
    } catch (error) {
      results[index] = { pathname, error: error instanceof Error ? error.message : String(error), features: {} };
    }
    completed += 1;
    if (completed % 25 === 0 || completed === routes.length) process.stdout.write(`Inspected ${completed}/${routes.length}\n`);
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const affected = results.filter((result) => result.likelyAutoCarousel);
const featureCounts = Object.fromEntries(
  Object.keys(featurePatterns).map((feature) => [
    feature,
    results.filter((result) => result.features?.[feature]).length,
  ]),
);
const report = {
  generatedAt: new Date().toISOString(),
  origin,
  total: results.length,
  affected: affected.length,
  featureCounts,
  affectedPages: affected,
  results,
};
const destination = path.join(projectRoot, "reports", "official-wix-widget-audit.json");
await writeFile(destination, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ total: report.total, affected: report.affected, featureCounts }, null, 2)}\n`);
