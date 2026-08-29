import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { legacyPageBySlug } from "./legacy-content";
import { SimplePageShell } from "./simple-page-shell";
import { wixMainPages, wixSeo, type WixMainPageBlock } from "./wix-migration";
import { WixSnapshotWidgets } from "./wix-snapshot-widgets";

const wixSnapshotAssetVersion = "20260829-self-hosted-assets-v8";

const wixSnapshotRuntimeCss = `
wix-video video[src]{z-index:0!important}
[aria-label="content changes on hover"]{z-index:2!important}
`;

function readSnapshot(slug: string, viewport: "desktop" | "mobile") {
  const filePath = path.join(process.cwd(), "public", "wix-snapshots", `${slug}.${viewport}.html`);
  return existsSync(filePath) ? readFileSync(filePath, "utf8") : "";
}

function WixSnapshot({ slug, viewport, html }: { slug: string; viewport: "desktop" | "mobile"; html: string }) {
  const shadowMarkup = `<template shadowrootmode="open"><link rel="stylesheet" href="/wix-snapshots/${slug}.${viewport}.css?v=${wixSnapshotAssetVersion}"><style data-wix-snapshot-runtime="true">${wixSnapshotRuntimeCss}</style>${html}</template>`;
  const deviceClass = viewport === "mobile" ? " device-mobile-optimized" : "";
  return (
    <div
      className={`wix-original-snapshot wix-original-snapshot-${viewport}${deviceClass}`}
      data-wix-snapshot-slug={slug}
      dangerouslySetInnerHTML={{ __html: shadowMarkup }}
    />
  );
}

function WixBlock({ block }: { block: WixMainPageBlock }) {
  if (block.type === "image") {
    const image = <img src={block.src} alt={block.alt} loading="lazy" />;
    return block.href ? (
      <a className="wix-main-image" href={block.href}>
        {image}
      </a>
    ) : (
      <span className="wix-main-image">{image}</span>
    );
  }

  if (block.type === "link") {
    return (
      <a className="wix-main-link" href={block.href}>
        {block.text}
      </a>
    );
  }

  if (block.type === "h1") return <h1>{block.text}</h1>;
  if (block.type === "h2") return <h2>{block.text}</h2>;
  if (block.type === "h3") return <h3>{block.text}</h3>;
  if (block.type === "h4") return <h4>{block.text}</h4>;
  if (block.type === "li") return <p className="wix-main-list-item">{block.text}</p>;
  return <p>{block.text}</p>;
}

export function WixMainPage({ path, active }: { path: string; active?: string }) {
  const page = wixMainPages[path];
  if (!page) return null;
  const slug = path.replace(/^\//, "");
  const navigationLabel = active || legacyPageBySlug[slug]?.active || "Home";
  const hasOriginalH1 = page.sections.some((section) =>
    section.blocks.some((block) => block.type === "h1"),
  );
  const fallbackH1 = (wixSeo[path]?.title || slug.replace(/-/g, " ")).split("|")[0].trim();
  const desktopSnapshot = readSnapshot(slug, "desktop");
  const mobileSnapshot = readSnapshot(slug, "mobile");

  if (desktopSnapshot && mobileSnapshot) {
    return (
      <SimplePageShell active={navigationLabel}>
        <div className={`wix-snapshot-page wix-snapshot-page-${slug}`}>
          {!hasOriginalH1 ? <h1 className="wix-main-seo-h1">{fallbackH1}</h1> : null}
          <WixSnapshot slug={slug} viewport="desktop" html={desktopSnapshot} />
          <WixSnapshot slug={slug} viewport="mobile" html={mobileSnapshot} />
          <WixSnapshotWidgets slug={slug} />
        </div>
      </SimplePageShell>
    );
  }

  return (
    <SimplePageShell active={navigationLabel}>
      <div className={`wix-main-page wix-main-page-${slug}`}>
        {!hasOriginalH1 ? <h1 className="wix-main-seo-h1">{fallbackH1}</h1> : null}
        {page.sections.map((section, sectionIndex) => {
          const textBlocks = section.blocks.filter((block) => block.type !== "image");
          const imageBlocks = section.blocks.filter((block) => block.type === "image");
          const sectionClass = [
            "wix-main-section",
            sectionIndex === 0 ? "wix-main-section-first" : "",
            imageBlocks.length > 6 ? "wix-main-section-gallery" : "",
            imageBlocks.length > 0 && imageBlocks.length <= 6 ? "wix-main-section-split" : "",
            imageBlocks.length === 0 ? "wix-main-section-text" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <section className={sectionClass} id={section.id || undefined} key={`${section.id}-${sectionIndex}`}>
              {textBlocks.length ? (
                <div className="wix-main-copy">
                  {textBlocks.map((block, blockIndex) => (
                    <WixBlock block={block} key={`${block.type}-${blockIndex}`} />
                  ))}
                </div>
              ) : null}
              {imageBlocks.length ? (
                <div className="wix-main-media">
                  {imageBlocks.map((block, blockIndex) => (
                    <WixBlock block={block} key={`image-${blockIndex}`} />
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </SimplePageShell>
  );
}
