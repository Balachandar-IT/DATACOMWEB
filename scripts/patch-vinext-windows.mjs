import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") {
  process.exit(0);
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(
  projectRoot,
  "node_modules",
  "vinext",
  "dist",
  "server",
  "static-file-cache.js",
);

if (!fs.existsSync(cacheFile)) {
  throw new Error(`vinext static file cache was not found at ${cacheFile}`);
}

const original = "allFiles.set(relativePath, {";
const patched = 'allFiles.set(relativePath.replaceAll(path.sep, "/"), {';
const source = fs.readFileSync(cacheFile, "utf8");

if (source.includes(patched)) {
  console.log("vinext Windows static-path patch is already applied.");
  process.exit(0);
}

if (!source.includes(original)) {
  throw new Error(
    "vinext static-file-cache.js has changed; review the Windows path patch before installing.",
  );
}

fs.writeFileSync(cacheFile, source.replace(original, patched), "utf8");
console.log("Applied vinext Windows static-path patch.");
