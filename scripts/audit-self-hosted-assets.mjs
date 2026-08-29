import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const roots = [path.join(projectRoot, "app"), path.join(projectRoot, "public", "wix-snapshots")];
const textExtensions = new Set([".css", ".html", ".json", ".ts", ".tsx"]);
const findings = [];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(entryPath));
    else if (entry.isFile() && textExtensions.has(path.extname(entry.name).toLowerCase())) files.push(entryPath);
  }
  return files;
}

function lineNumber(content, offset) {
  return content.slice(0, offset).split("\n").length;
}

const checks = [
  ["remote media provider", /https?:\/\/(?:static\.wixstatic\.com|video\.wixstatic\.com|static\.parastorage\.com)\//gi],
  ["remote embedded frame", /<iframe\b[^>]*\bsrc=["']https?:\/\//gi],
  ["remote image or video source", /\b(?:src|poster)=["']https?:\/\//gi],
  ["remote CSS asset", /url\(\s*["']?https?:\/\//gi],
];

for (const root of roots) {
  for (const filePath of await walk(root)) {
    const content = await readFile(filePath, "utf8");
    for (const [label, pattern] of checks) {
      pattern.lastIndex = 0;
      for (const match of content.matchAll(pattern)) {
        findings.push({
          file: path.relative(projectRoot, filePath).replaceAll("\\", "/"),
          line: lineNumber(content, match.index || 0),
          issue: label,
          match: match[0],
        });
      }
    }
  }
}

const inventoryPath = path.join(projectRoot, "public", "assets", "asset-inventory.json");
const inventory = JSON.parse(await readFile(inventoryPath, "utf8"));
const inventoryBytes = (await stat(inventoryPath)).size;
const attributes = await readFile(path.join(projectRoot, ".gitattributes"), "utf8");
const videoLfsEnabled = /public\/assets\/\*\*\/\*\.mp4\s+filter=lfs/i.test(attributes);
if (!videoLfsEnabled) findings.push({ file: ".gitattributes", line: 1, issue: "Git LFS is not enabled for videos" });

const result = {
  selfHosted: findings.length === 0,
  runtimeExternalAssetReferences: findings.length,
  assetCount: inventory.summary.assetCount,
  totalBytes: inventory.summary.totalBytes,
  inventoryBytes,
  videoLfsEnabled,
  findings,
};

process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (findings.length) process.exitCode = 1;
