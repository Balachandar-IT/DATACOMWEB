import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationData = JSON.parse(
  await readFile(path.join(projectRoot, "app", "wix-migration-data.json"), "utf8"),
);
const baseUrl = (process.argv[2] || "http://127.0.0.1:3100").replace(/\/$/, "");
const canonicalOrigin = (process.env.AUDIT_CANONICAL_ORIGIN || "https://www.datacom-sg.com").replace(/\/$/, "");
const reportRoot = path.join(projectRoot, "reports");

const entityMap = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
  rsquo: "’",
};

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&([a-z]+);/gi, (entity, name) => entityMap[name.toLowerCase()] ?? entity);
}

function normalize(value) {
  return decodeEntities(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function getTagContent(html, tag) {
  return html.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] || "";
}

function getMetaContent(html, name) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  const tag = tags.find((candidate) =>
    new RegExp(`\\b(?:name|property)=["']${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i").test(
      candidate,
    ),
  );
  return tag?.match(/\bcontent=["']([^"']*)["']/i)?.[1] || "";
}

function getCanonical(html) {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  const tag = tags.find((candidate) => /\brel=["']canonical["']/i.test(candidate));
  return tag?.match(/\bhref=["']([^"']*)["']/i)?.[1] || "";
}

function getContentMarker(pagePath) {
  const mainPage = migrationData.mainPages[pagePath];
  if (mainPage) {
    const marker = mainPage.sections
      .flatMap((section) => section.blocks)
      .find((block) => block.text && block.text.trim().length >= 28)?.text;
    if (marker) return marker;
  }

  const productSlug = pagePath.match(/^\/product-page\/(.+)$/)?.[1];
  if (productSlug && migrationData.products[productSlug]) {
    const product = migrationData.products[productSlug];
    return product.schemaDescription || normalize(product.shortDescriptionHtml).slice(0, 120);
  }

  const postSlug = pagePath.match(/^\/post\/(.+)$/)?.[1];
  if (postSlug && migrationData.posts[postSlug]) return migrationData.posts[postSlug].title;

  const categorySlug = pagePath.match(/^\/category\/(.+)$/)?.[1];
  if (categorySlug && migrationData.categories[categorySlug]) return migrationData.categories[categorySlug].title;

  const blogCategorySlug = pagePath.match(/^\/explore\/categories\/(.+)$/)?.[1];
  if (blogCategorySlug && migrationData.blogCategories[blogCategorySlug]) {
    return migrationData.blogCategories[blogCategorySlug].title;
  }

  return migrationData.seo[pagePath]?.h1?.[0] || migrationData.seo[pagePath]?.title || "";
}

async function fetchText(url) {
  const response = await fetch(url, { redirect: "follow" });
  return { response, text: await response.text() };
}

const sitemapResponse = await fetchText(`${baseUrl}/sitemap.xml`);
if (!sitemapResponse.response.ok) throw new Error(`Sitemap returned ${sitemapResponse.response.status}`);
const sitemapPaths = new Set(
  [...sitemapResponse.text.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((match) => new URL(decodeEntities(match[1])).pathname),
);

const paths = Object.keys(migrationData.seo).sort();
const results = new Array(paths.length);
let nextIndex = 0;

async function worker() {
  while (nextIndex < paths.length) {
    const index = nextIndex++;
    const pagePath = paths[index];
    const seo = migrationData.seo[pagePath];
    try {
      const { response, text: html } = await fetchText(`${baseUrl}${pagePath}`);
      const normalizedHtml = normalize(html);
      const marker = getContentMarker(pagePath);
      const actualTitle = normalize(getTagContent(html, "title"));
      const actualDescription = normalize(getMetaContent(html, "description"));
      const titleMatch = seo.title ? actualTitle === normalize(seo.title) : Boolean(actualTitle);
      const metaMatch = seo.description
        ? actualDescription === normalize(seo.description)
        : Boolean(actualDescription);
      const h1Present = /<h1\b[^>]*>[\s\S]*?<\/h1>/i.test(html);
      const sourceH1Match = !seo.h1?.length || seo.h1.some((heading) => normalizedHtml.includes(normalize(heading)));
      const contentMatch = migrationData.mainPages[pagePath] && seo.h1?.length
        ? sourceH1Match
        : !marker || normalizedHtml.includes(normalize(marker).slice(0, 100));
      const canonicalMatch = getCanonical(html) === `${canonicalOrigin}${pagePath}`;
      const noindex = /\bnoindex\b/i.test(getMetaContent(html, "robots"));
      const sitemap = sitemapPaths.has(pagePath);
      const externalWixMedia = /static\.wixstatic\.com\/media/i.test(html);
      const checks = {
        status: response.status === 200,
        contentMatch,
        titleMatch,
        metaMatch,
        h1Present,
        sourceH1Match,
        canonicalMatch,
        noindex,
        sitemap,
        localMedia: !externalWixMedia,
      };
      const failedChecks = Object.entries(checks)
        .filter(([, passed]) => !passed)
        .map(([name]) => name);
      results[index] = {
        path: pagePath,
        httpStatus: response.status,
        ...checks,
        finalStatus: failedChecks.length ? "CHECK" : "PASS",
        notes: failedChecks.join(", "),
      };
    } catch (error) {
      results[index] = {
        path: pagePath,
        httpStatus: 0,
        finalStatus: "CHECK",
        notes: error instanceof Error ? error.message : String(error),
      };
    }
    if ((index + 1) % 25 === 0 || index + 1 === paths.length) {
      process.stdout.write(`Audited ${index + 1}/${paths.length}\n`);
    }
  }
}

await Promise.all(Array.from({ length: 10 }, () => worker()));
const passed = results.filter((result) => result.finalStatus === "PASS").length;
const summary = { total: results.length, passed, needsCheck: results.length - passed, baseUrl, canonicalOrigin };
await mkdir(reportRoot, { recursive: true });
await writeFile(
  path.join(reportRoot, "wix-migration-audit.json"),
  `${JSON.stringify({ generatedAt: new Date().toISOString(), summary, pages: results }, null, 2)}\n`,
);
const columns = [
  "path",
  "httpStatus",
  "contentMatch",
  "titleMatch",
  "metaMatch",
  "h1Present",
  "sourceH1Match",
  "canonicalMatch",
  "noindex",
  "sitemap",
  "localMedia",
  "finalStatus",
  "notes",
];
const csv = [
  columns.join(","),
  ...results.map((result) =>
    columns
      .map((column) => `"${String(result[column] ?? "").replaceAll('"', '""')}"`)
      .join(","),
  ),
].join("\n");
await writeFile(path.join(reportRoot, "wix-migration-audit.csv"), `${csv}\n`);
process.stdout.write(`${JSON.stringify(summary)}\n`);
if (summary.needsCheck) process.exitCode = 1;
