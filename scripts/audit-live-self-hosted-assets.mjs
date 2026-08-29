const baseUrl = new URL(process.argv[2] || "https://www.datacom-sg.com");
const allowedHost = baseUrl.host;

async function mapWithConcurrency(values, limit, mapper) {
  const results = new Array(values.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex++;
      results[index] = await mapper(values[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker));
  return results;
}

function decodeEntities(value) {
  return value.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#x27;", "'");
}

function externalUrl(value, pageUrl) {
  if (!/^https?:\/\//i.test(value)) return null;
  const resolved = new URL(decodeEntities(value), pageUrl);
  return resolved.host === allowedHost ? null : resolved.href;
}

const sitemapResponse = await fetch(new URL("/sitemap.xml", baseUrl));
if (!sitemapResponse.ok) throw new Error(`Sitemap returned ${sitemapResponse.status}`);
const sitemap = await sitemapResponse.text();
const pageUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/gi)]
  .map((match) => new URL(decodeEntities(match[1]), baseUrl).href);

const externalRuntimeAssets = [];
const internalAssets = new Set();
const stylesheets = new Set();
let pageFailures = 0;

await mapWithConcurrency(pageUrls, 10, async (pageUrl) => {
  const response = await fetch(pageUrl, { headers: { accept: "text/html" } });
  if (!response.ok) {
    pageFailures += 1;
    return;
  }
  const html = await response.text();
  for (const match of html.matchAll(/\b(?:src|poster)=["']([^"']+)["']/gi)) {
    const value = decodeEntities(match[1]);
    const external = externalUrl(value, pageUrl);
    if (external) externalRuntimeAssets.push({ page: pageUrl, url: external });
    else if (value.startsWith("/assets/")) internalAssets.add(new URL(value, baseUrl).href);
  }
  for (const match of html.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']([^"']+)["']/gi)) {
    stylesheets.add(new URL(decodeEntities(match[1]), pageUrl).href);
  }
  for (const match of html.matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/gi)) {
    const value = decodeEntities(match[1]);
    const external = externalUrl(value, pageUrl);
    if (external) externalRuntimeAssets.push({ page: pageUrl, url: external });
    else if (value.startsWith("/assets/")) internalAssets.add(new URL(value, baseUrl).href);
  }
});

await mapWithConcurrency([...stylesheets], 8, async (stylesheetUrl) => {
  const response = await fetch(stylesheetUrl);
  if (!response.ok) {
    pageFailures += 1;
    return;
  }
  const css = await response.text();
  for (const match of css.matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/gi)) {
    const value = decodeEntities(match[1]);
    const external = externalUrl(value, stylesheetUrl);
    if (external) externalRuntimeAssets.push({ page: stylesheetUrl, url: external });
    else {
      const resolved = new URL(value, stylesheetUrl);
      if (resolved.pathname.startsWith("/assets/")) internalAssets.add(resolved.href);
    }
  }
});

let missingInternalAssets = 0;
const missingInternalAssetUrls = [];
await mapWithConcurrency([...internalAssets], 16, async (assetUrl) => {
  const response = await fetch(assetUrl, { method: "HEAD" });
  if (!response.ok) {
    missingInternalAssets += 1;
    missingInternalAssetUrls.push({ status: response.status, url: assetUrl });
  }
});

const result = {
  baseUrl: baseUrl.origin,
  pagesAudited: pageUrls.length,
  stylesheetsAudited: stylesheets.size,
  localAssetsVerified: internalAssets.size,
  pageFailures,
  missingInternalAssets,
  missingInternalAssetUrls,
  externalRuntimeAssetReferences: externalRuntimeAssets.length,
  externalRuntimeAssets: externalRuntimeAssets.slice(0, 20),
  passed: pageFailures === 0 && missingInternalAssets === 0 && externalRuntimeAssets.length === 0,
};

process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (!result.passed) process.exitCode = 1;
