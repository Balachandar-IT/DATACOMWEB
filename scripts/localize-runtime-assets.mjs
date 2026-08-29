import { createHash } from "node:crypto";
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshotRoot = path.join(projectRoot, "public", "wix-snapshots");
const fontRoot = path.join(projectRoot, "public", "assets", "wix-fonts");
const localArrowPublicPath = "/assets/site-owned/animations/carousel-arrow-sprite.png";
const localArrowFile = path.join(projectRoot, "public", localArrowPublicPath.slice(1));
const remoteArrowUrl =
  "https://static.parastorage.com/services/editor-elements-library/dist/thunderbolt/media/tiny_arrows.d77e491d.png";

await access(localArrowFile);

const cssFiles = (await readdir(snapshotRoot))
  .filter((fileName) => fileName.endsWith(".css"))
  .sort();
const htmlFiles = (await readdir(snapshotRoot))
  .filter((fileName) => fileName.endsWith(".html"))
  .sort();

let changedFiles = 0;
let changedHtmlFiles = 0;
let localizedFonts = 0;

for (const fileName of cssFiles) {
  const filePath = path.join(snapshotRoot, fileName);
  const original = await readFile(filePath, "utf8");
  let css = original
    .replaceAll(remoteArrowUrl, localArrowPublicPath)
    .replace(/\/\*# sourceMappingURL=https?:\/\/[\s\S]*?\*\//gi, "");

  const remoteWoff2Urls = [
    ...new Set(
      [...css.matchAll(/https:\/\/static\.wixstatic\.com\/ufonts\/[^)'"\s]+\/woff2\/file\.woff2/gi)]
        .map((match) => match[0]),
    ),
  ];

  for (const url of remoteWoff2Urls) {
    const fileName = `${createHash("sha1").update(url).digest("hex").slice(0, 20)}.woff2`;
    await access(path.join(fontRoot, fileName));
    css = css.replaceAll(url, `/assets/wix-fonts/${fileName}`);
    localizedFonts += 1;
  }

  css = css.replace(
    /src:\s*([^;]*(?:\/assets\/wix-fonts\/|static\.wixstatic\.com\/ufonts\/)[^;]*);/gi,
    (declaration, sources) => {
      const localWoff2 = sources.match(/\/assets\/wix-fonts\/[a-f0-9]+\.woff2/i)?.[0];
      return localWoff2
        ? `src: url("${localWoff2}") format("woff2");`
        : declaration;
    },
  );

  const remainingExternalCssAssets = [...css.matchAll(/url\(\s*["']?https?:\/\/[^)]+/gi)];
  if (remainingExternalCssAssets.length) {
    throw new Error(`${fileName} still has external CSS assets: ${remainingExternalCssAssets[0][0]}`);
  }

  if (css !== original) {
    await writeFile(filePath, css);
    changedFiles += 1;
  }
}

for (const fileName of htmlFiles) {
  const filePath = path.join(snapshotRoot, fileName);
  const original = await readFile(filePath, "utf8");
  const html = original.replace(
    /(\/assets\/wix-main-pages\/[a-f0-9]+\.(?:avif|webp|png|jpe?g|svg))\)\.(?:avif|webp|png|jpe?g)/gi,
    "$1",
  );

  if (html !== original) {
    await writeFile(filePath, html);
    changedHtmlFiles += 1;
  }
}

process.stdout.write(
  `${JSON.stringify({
    cssFiles: cssFiles.length,
    changedFiles,
    htmlFiles: htmlFiles.length,
    changedHtmlFiles,
    localizedFonts,
    externalCssAssets: 0,
  })}\n`,
);
