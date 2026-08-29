import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetRoot = path.join(projectRoot, "public", "assets");
const outputPath = path.join(assetRoot, "asset-inventory.json");

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(entryPath));
    else if (entry.isFile() && entryPath !== outputPath) files.push(entryPath);
  }
  return files;
}

function assetKind(extension) {
  if ([".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif"].includes(extension)) return "image";
  if (extension === ".svg") return "vector";
  if ([".mp4", ".webm"].includes(extension)) return "video";
  if ([".woff", ".woff2", ".ttf", ".otf"].includes(extension)) return "font";
  if ([".json", ".md"].includes(extension)) return "catalog";
  return "other";
}

function assetCategory(relativePath, extension) {
  const normalized = relativePath.replaceAll("\\", "/").toLowerCase();
  if ([".mp4", ".webm"].includes(extension)) return "videos";
  if ([".woff", ".woff2", ".ttf", ".otf"].includes(extension)) return "fonts";
  if (normalized.includes("/blog/") || normalized.includes("/explore/")) return "blog";
  if (normalized.includes("server-rack-cabinet") || normalized.includes("tough-")) return "server-racks";
  if (normalized.includes("payment")) return "payments";
  if (normalized.includes("promotion")) return "promotions";
  if (normalized.includes("service")) return "services";
  if (normalized.includes("uploads")) return "uploads";
  if (normalized.includes("wix-main-pages")) return "page-banners-and-sections";
  if (normalized.includes("wix-migration")) return "migrated-content";
  if (normalized.includes("vendor")) return "product-catalog";
  if (/(?:^|\/)(?:[^/]*logo|[^/]*icon|favicon)/.test(normalized)) return "branding-and-icons";
  if (normalized.includes("animation")) return "animations";
  return "general-site-media";
}

function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

const files = (await walk(assetRoot)).sort((a, b) => a.localeCompare(b));
const assets = [];
for (const filePath of files) {
  const relativePath = path.relative(assetRoot, filePath).replaceAll("\\", "/");
  const extension = path.extname(filePath).toLowerCase();
  const details = await stat(filePath);
  assets.push({
    path: `/assets/${relativePath}`,
    category: assetCategory(relativePath, extension),
    kind: assetKind(extension),
    bytes: details.size,
    sha256: await sha256(filePath),
  });
}

const categories = {};
const kinds = {};
let totalBytes = 0;
for (const asset of assets) {
  totalBytes += asset.bytes;
  categories[asset.category] = (categories[asset.category] || 0) + 1;
  kinds[asset.kind] = (kinds[asset.kind] || 0) + 1;
}

const inventory = {
  generatedAt: new Date().toISOString(),
  root: "/public/assets",
  policy: "All website visual assets are served from this repository. SHA-256 hashes support backup verification.",
  summary: { assetCount: assets.length, totalBytes, categories, kinds },
  assets,
};

await mkdir(assetRoot, { recursive: true });
await writeFile(outputPath, `${JSON.stringify(inventory, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(inventory.summary)}\n`);
