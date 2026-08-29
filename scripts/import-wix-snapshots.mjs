import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { embeddedVideoOverrides } from "./wix-video-overrides.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = path.join(projectRoot, "public", "wix-snapshots");
const fontOutputRoot = path.join(projectRoot, "public", "assets", "wix-fonts");
const imageOutputRoot = path.join(projectRoot, "public", "assets", "wix-main-pages");
const localCarouselArrow = "/assets/site-owned/animations/carousel-arrow-sprite.png";
const sourceOrigin = "https://www.dcom.com.sg";
const fontDownloadCache = new Map();
const imageDownloadCache = new Map();
const migrationData = JSON.parse(
  await readFile(path.join(projectRoot, "app", "wix-migration-data.json"), "utf8"),
);

const desktopUserAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const mobileUserAgent =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";

function blockSignature(block) {
  if (block.type === "image") return `image:${block.src}:${block.alt || ""}`;
  if (block.type === "link") return `link:${block.href}:${block.text}`;
  return `${block.type}:${block.text}`;
}

function signatureCounts(section) {
  const result = new Map();
  for (const block of section.blocks) {
    const signature = blockSignature(block);
    result.set(signature, (result.get(signature) || 0) + 1);
  }
  return result;
}

function isMultisetSubset(smaller, larger) {
  const small = signatureCounts(smaller);
  const large = signatureCounts(larger);
  for (const [signature, count] of small) {
    if ((large.get(signature) || 0) < count) return false;
  }
  return true;
}

function canonicalSections(sections) {
  return sections.filter(
    (section, index) =>
      !sections.some(
        (candidate, candidateIndex) =>
          candidateIndex !== index &&
          ((candidate.blocks.length > section.blocks.length && isMultisetSubset(section, candidate)) ||
            (candidateIndex < index &&
              candidate.blocks.length === section.blocks.length &&
              isMultisetSubset(section, candidate))),
      ),
  );
}

function extractMain(html) {
  const start = html.indexOf('<main id="PAGES_CONTAINER"');
  if (start < 0) throw new Error("Wix PAGES_CONTAINER main element was not found");
  const end = html.indexOf("</main>", start);
  if (end < 0) throw new Error("Wix PAGES_CONTAINER closing element was not found");
  return html
    .slice(start, end + 7)
    .replace(/^<main\b/, "<div")
    .replace(/<\/main>$/, "</div>")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
}

function extractCss(html) {
  return [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)]
    .map((match) => match[1])
    .join("\n")
    .replaceAll(":root", ":host");
}

function getAttribute(tag, name) {
  return tag.match(new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find(Boolean) || "";
}

function mediaKey(value) {
  return value.match(/static\.wixstatic\.com\/media\/([^/"?'\\s]+)/i)?.[1] || "";
}

function replaceImageSource(tag, localSrc) {
  let result = tag
    .replace(/\s(?:srcset|imagesrcset|sizes|imagesizes)=(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/\sloading=(?:"[^"]*"|'[^']*')/gi, " loading=\"lazy\"");
  if (/\ssrc=(?:"[^"]*"|'[^']*')/i.test(result)) {
    result = result.replace(/\ssrc=(?:"[^"]*"|'[^']*')/i, ` src="${localSrc}"`);
  } else {
    result = result.replace(/<img\b/i, `<img src="${localSrc}"`);
  }
  return result;
}

function normalizeImageAlt(value) {
  return decodeAttribute(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function createLocalImageResolver(localImages) {
  const entries = localImages.map((image, index) => ({ image, index, used: false }));
  const altQueues = new Map();
  for (const entry of entries) {
    const key = normalizeImageAlt(entry.image.alt);
    const queue = altQueues.get(key) || [];
    queue.push(entry);
    altQueues.set(key, queue);
  }

  function take(entry) {
    if (!entry || entry.used) return null;
    entry.used = true;
    return entry.image;
  }

  function takeByAlt(value) {
    const queue = altQueues.get(normalizeImageAlt(value)) || [];
    while (queue.length && queue[0].used) queue.shift();
    return take(queue.shift());
  }

  function takeBySrc(src) {
    return take(entries.find((entry) => !entry.used && entry.image.src === src));
  }

  function takeFallback() {
    return take(entries.find((entry) => !entry.used));
  }

  return { takeByAlt, takeBySrc, takeFallback };
}

function rewriteLinks(markup) {
  return markup
    .replace(/https?:\/\/(?:www\.)?dcom\.com\.sg(?=[/"'#?]|$)/gi, "")
    .replace(/<a\b(?![^>]*\bhref=)([^>]*data-testid="linkElement"[^>]*)>/gi, (tag, rest) => {
      if (/enquir/i.test(rest)) return `<a href="/contact-10"${rest}>`;
      return tag;
    });
}

function rewriteMediaUrls(markup, mediaMap) {
  let result = markup;
  for (const [key, localSrc] of mediaMap) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(
      new RegExp(`https?://static\\.wixstatic\\.com/media/${escaped}[^)'"\\s;]*`, "gi"),
      localSrc,
    );
  }
  return result.replace(
    /(\/assets\/wix-main-pages\/[a-f0-9]+\.(?:avif|webp|png|jpe?g|svg))\)\.(?:avif|webp|png|jpe?g)/gi,
    "$1",
  );
}

function imageExtension(contentType, url) {
  if (/image\/avif/i.test(contentType)) return "avif";
  if (/image\/webp/i.test(contentType)) return "webp";
  if (/image\/png/i.test(contentType)) return "png";
  if (/image\/svg\+xml/i.test(contentType)) return "svg";
  if (/image\/(?:jpeg|jpg)/i.test(contentType)) return "jpg";
  return url.match(/\.([a-z0-9]{2,5})(?:[/?#]|$)/i)?.[1]?.toLowerCase() || "img";
}

async function downloadSnapshotImage(url) {
  let pending = imageDownloadCache.get(url);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(url, { redirect: "follow" });
      if (!response.ok) throw new Error(`Snapshot image ${url} returned ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      const extension = imageExtension(response.headers.get("content-type") || "", url);
      const fileName = `${createHash("sha1").update(url).digest("hex").slice(0, 20)}.${extension}`;
      await writeFile(path.join(imageOutputRoot, fileName), body);
      return `/assets/wix-main-pages/${fileName}`;
    })();
    imageDownloadCache.set(url, pending);
  }
  return pending;
}

async function localizeUnmappedImages(markup, mediaMap) {
  const tags = [...markup.matchAll(/<img\b[^>]*>/gi)].map((match) => match[0]);
  const unresolved = new Map();
  for (const tag of tags) {
    const source = decodeAttribute(getAttribute(tag, "src"));
    if (!/^https?:\/\/static\.wixstatic\.com\/media\//i.test(source)) continue;
    if (!unresolved.has(source)) unresolved.set(source, await downloadSnapshotImage(source));
  }

  let result = markup;
  for (const [source, localSrc] of unresolved) {
    const originalKey = mediaKey(source);
    if (originalKey) mediaMap.set(originalKey, localSrc);
    result = result.replace(/<img\b[^>]*>/gi, (tag) => {
      const tagSource = decodeAttribute(getAttribute(tag, "src"));
      return tagSource === source ? replaceImageSource(tag, localSrc) : tag;
    });
  }
  return rewriteMediaUrls(result, mediaMap);
}

function decodeAttribute(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function rewriteVideoTag(tag, localSrc, autoPlay) {
  let result = tag
    .replace(/\s(?:src|autoplay|muted|loop|playsinline|preload|aria-hidden)=(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/\s(?:autoplay|muted|loop|playsinline)(?=\s|>)/gi, "");
  const attributes = [
    `src="${localSrc}"`,
    'preload="auto"',
    'muted=""',
    'loop=""',
    'playsinline=""',
    'aria-hidden="true"',
  ];
  if (autoPlay) attributes.push('autoplay=""');
  return result.replace(/<video\b/i, `<video ${attributes.join(" ")}`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rewriteEmbeddedVideoPlayers(markup, pagePath, videoIds) {
  let result = markup;
  for (const player of embeddedVideoOverrides[pagePath] || []) {
    const componentId = escapeRegExp(player.componentId);
    const emptyPlayer = new RegExp(
      `(<div id="${componentId}"(?=\\s|>)[^>]*>)(<div\\b[^>]*data-testid="playable"[^>]*>)\\s*</div>\\s*</div>`,
      "i",
    );
    const localSrc = `/media/wix-video/${player.videoId}`;
    result = result.replace(emptyPlayer, (_match, root, container) => {
      videoIds.add(player.videoId);
      const controls = player.controls ? ' controls=""' : "";
      return `${root}${container}<video data-migrated-video-player="true" src="${localSrc}" preload="auto" autoplay="" muted="" loop="" playsinline=""${controls} aria-label="${player.title}"></video></div></div>`;
    });
  }
  return result;
}

function rewriteLegacyWixWidgets(markup, pagePath) {
  let result = markup;

  if (pagePath === "/apple-products" && result.includes('id="comp-lkuqzca2"')) {
    const appleSlides = [
      {
        src: "https://static.wixstatic.com/media/ab07e4_680a3b0f423c46ef87c63241e9f3c3fa~mv2.png",
        alt: "New Apple iPad with A16 chip and AppleCare options",
      },
      {
        src: "https://static.wixstatic.com/media/ab07e4_ba8a8b77eca344ce89a9bc661dd0b45b~mv2.png",
        alt: "New Apple MacBook Air with Apple M4 chip",
      },
      {
        src: "https://static.wixstatic.com/media/ab07e4_17692c41287a455dbaa8d26287e99edb~mv2.png",
        alt: "New Apple iPad available from an authorised reseller",
      },
      {
        src: "https://static.wixstatic.com/media/ab07e4_2ac0c03c822848d59772f912d5c8d7ae~mv2.png",
        alt: "Apple MacBook Air product banner",
      },
      {
        src: "https://static.wixstatic.com/media/ab07e4_8b0e39c1cd0243b19f88083482e352e7~mv2.png",
        alt: "Apple iPad mini product banner",
      },
      {
        src: "https://static.wixstatic.com/media/ab07e4_7749ee55d2bb4b6e9b642e1107b67fb9~mv2.png",
        alt: "Apple Mac with advanced chips and AppleCare options",
      },
    ];
    const slidesMarkup = appleSlides.map((slide, index) =>
      `<figure data-apple-carousel-slide="${index + 1}" data-carousel-slide="${index + 1}" aria-hidden="${index === 0 ? "false" : "true"}"><img src="${slide.src}" alt="${slide.alt}" loading="eager" decoding="async"/></figure>`,
    ).join("");
    const carousel = `<style data-migrated-apple-carousel-style="true">
#comp-lkuqzca2{overflow:visible!important}
#comp-lkuqzca2>:not(style):not([data-migrated-apple-carousel]){display:none!important}
#comp-lkuqzca2>[data-migrated-apple-carousel]{background:#fff;display:block!important;height:100%!important;inset:0!important;isolation:isolate;overflow:visible!important;position:absolute!important;width:100%!important}
#comp-lkuqzca2 [data-apple-carousel-viewport]{background:#fff;height:100%;overflow:hidden;position:relative;width:100%}
#comp-lkuqzca2 [data-apple-carousel-track]{display:flex;height:100%;transform:translate3d(0,0,0);transition:transform .55s cubic-bezier(.22,.61,.36,1);width:100%}
#comp-lkuqzca2 [data-apple-carousel-slide]{align-items:center;background:#fff;display:flex;flex:0 0 100%;height:100%;justify-content:center;margin:0;min-width:100%;overflow:hidden;padding:0}
#comp-lkuqzca2 [data-apple-carousel-slide] img{display:block!important;height:100%!important;max-height:100%!important;max-width:100%!important;object-fit:contain!important;object-position:center!important;opacity:1!important;width:100%!important}
#comp-lkuqzca2 [data-apple-carousel-button]{align-items:center;background:rgba(255,255,255,.86);border:1px solid rgba(3,45,85,.16);border-radius:50%;color:#032d55;cursor:pointer;display:flex;height:42px;justify-content:center;padding:0;position:absolute;top:50%;transform:translateY(-50%);transition:background-color .2s ease,transform .2s ease;width:42px;z-index:5}
#comp-lkuqzca2 [data-apple-carousel-button]:hover,#comp-lkuqzca2 [data-apple-carousel-button]:focus-visible{background:#fff;outline:2px solid #0d82ff;outline-offset:3px;transform:translateY(-50%) scale(1.05)}
#comp-lkuqzca2 [data-apple-carousel-button="previous"]{left:calc((100% - 100vw)/2 + 8px)}
#comp-lkuqzca2 [data-apple-carousel-button="next"]{right:calc((100% - 100vw)/2 + 8px)}
#comp-lkuqzca2 [data-apple-carousel-button] span{font-family:Arial,sans-serif;font-size:30px;font-weight:300;line-height:1;margin-top:-3px}
#comp-lkuqzca2 [data-apple-carousel-counter]{background:rgba(255,255,255,.82);border-radius:999px;bottom:10px;color:#032d55;font:500 13px/1.2 Arial,sans-serif;padding:5px 9px;position:absolute;right:10px;z-index:5}
@media(max-width:700px){#comp-lkuqzca2 [data-apple-carousel-button]{height:36px;width:36px}#comp-lkuqzca2 [data-apple-carousel-button="previous"]{left:6px}#comp-lkuqzca2 [data-apple-carousel-button="next"]{right:6px}#comp-lkuqzca2 [data-apple-carousel-button] span{font-size:26px}#comp-lkuqzca2 [data-apple-carousel-counter]{bottom:7px;right:7px}}
@media(prefers-reduced-motion:reduce){#comp-lkuqzca2 [data-apple-carousel-track]{transition:none}}
</style><div data-migrated-apple-carousel="true" data-migrated-carousel="true" data-carousel-interval="2000" role="region" aria-label="Apple product promotions" aria-roledescription="carousel" tabindex="0"><div data-apple-carousel-viewport><div data-apple-carousel-track data-carousel-track>${slidesMarkup}</div></div><button data-apple-carousel-button="previous" data-carousel-button="previous" type="button" aria-label="Show previous Apple promotion"><span aria-hidden="true">&#8249;</span></button><button data-apple-carousel-button="next" data-carousel-button="next" type="button" aria-label="Show next Apple promotion"><span aria-hidden="true">&#8250;</span></button><output data-apple-carousel-counter data-carousel-counter aria-live="polite">1 / 6</output></div>`;
    result = result.replace(
      /(<div id="comp-lkuqzca2"(?=\s|>)[^>]*>)/i,
      `$1${carousel}`,
    );
  }

  if (pagePath !== "/home") return result;

  const homePromoSlides = [
    ["https://static.wixstatic.com/media/ab07e4_680a3b0f423c46ef87c63241e9f3c3fa~mv2.png/v1/fill/w_768,h_315,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_680a3b0f423c46ef87c63241e9f3c3fa~mv2.png", "New Apple iPad with A16 chip and AppleCare options"],
    ["https://static.wixstatic.com/media/ab07e4_ba8a8b77eca344ce89a9bc661dd0b45b~mv2.png/v1/fill/w_768,h_315,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_ba8a8b77eca344ce89a9bc661dd0b45b~mv2.png", "New Apple MacBook Air with Apple M4 chip"],
    ["https://static.wixstatic.com/media/ab07e4_17692c41287a455dbaa8d26287e99edb~mv2.png/v1/fill/w_768,h_315,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_17692c41287a455dbaa8d26287e99edb~mv2.png", "New Apple iPad available from an authorised reseller"],
    ["https://static.wixstatic.com/media/ab07e4_fd9c63b79eb04f95b91a99c938a2eb08~mv2.jpg/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_fd9c63b79eb04f95b91a99c938a2eb08~mv2.jpg", "Datacom current promotion"],
    ["https://static.wixstatic.com/media/ab07e4_85fe848957fb4e40b35d6be9e97a8080~mv2.jpg/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_85fe848957fb4e40b35d6be9e97a8080~mv2.jpg", "Datacom business technology promotion"],
    ["https://static.wixstatic.com/media/ab07e4_6eecbf83c895469e9578d197fa9a40bd~mv2.jpg/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_6eecbf83c895469e9578d197fa9a40bd~mv2.jpg", "Datacom hardware promotion"],
    ["https://static.wixstatic.com/media/ab07e4_4620e2d50e01493aaa28ba658d0ab4e3~mv2.png/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_4620e2d50e01493aaa28ba658d0ab4e3~mv2.png", "Datacom product promotion"],
    ["https://static.wixstatic.com/media/ab07e4_faec0a3a567d4e8896b664083abc025c~mv2.png/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_faec0a3a567d4e8896b664083abc025c~mv2.png", "Datacom exclusive sale"],
    ["https://static.wixstatic.com/media/ab07e4_22b1cc235b1f4525a3dddaf25af86967~mv2.png/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_22b1cc235b1f4525a3dddaf25af86967~mv2.png", "Datacom enterprise product offer"],
    ["https://static.wixstatic.com/media/ab07e4_66ea0e8a4d164bc8a6fd682505f43250~mv2.png/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_66ea0e8a4d164bc8a6fd682505f43250~mv2.png", "Datacom limited-time technology offer"],
    ["https://static.wixstatic.com/media/ab07e4_4e9625e8df044e608eae7fd7ce0fb3a4~mv2.png/v1/fill/w_873,h_358,al_c,q_80,usm_0.66_1.00_0.01/ab07e4_4e9625e8df044e608eae7fd7ce0fb3a4~mv2.png", "Datacom latest product promotion"],
  ];
  const homePromoMarkup = homePromoSlides.map(([src, alt], index) =>
    `<figure data-carousel-slide="${index + 1}" aria-hidden="${index === 0 ? "false" : "true"}"><img src="${src}" alt="${alt}" loading="${index === 0 ? "eager" : "lazy"}" decoding="async"/></figure>`,
  ).join("");
  const homeCarousel = `<div id="comp-lgwzv4p4" class="comp-lgwzv4p4" data-migrated-slicebox="true"><style data-migrated-home-carousel-style="true">
#comp-lgwzv4p4{background:#fff;isolation:isolate;overflow:visible!important;position:relative}
#comp-lgwzv4p4 [data-migrated-carousel]{height:100%;inset:0;overflow:visible;position:absolute;width:100%}
#comp-lgwzv4p4 [data-home-carousel-viewport]{background:#fff;height:calc(100% - 130px);left:50%;max-height:358px;max-width:873px;overflow:hidden;position:absolute;top:50%;transform:translate(-50%,-50%);width:calc(100% - 100px)}
#comp-lgwzv4p4 [data-home-carousel-viewport]::after{background:radial-gradient(ellipse at center,rgba(0,0,0,.3),rgba(0,0,0,0) 68%);bottom:-28px;content:"";height:34px;left:5%;pointer-events:none;position:absolute;width:90%;z-index:3}
#comp-lgwzv4p4 [data-carousel-track]{display:flex;height:100%;transform:translate3d(0,0,0);transition:transform .8s cubic-bezier(.645,.045,.355,1);width:100%}
#comp-lgwzv4p4 [data-carousel-slide]{align-items:center;background:#fff;display:flex;flex:0 0 100%;height:100%;justify-content:center;margin:0;min-width:100%;overflow:hidden;padding:0}
#comp-lgwzv4p4 [data-carousel-slide] img{display:block!important;height:100%!important;max-height:100%!important;max-width:100%!important;object-fit:fill!important;opacity:1!important;width:100%!important}
#comp-lgwzv4p4 [data-carousel-button]{align-items:center;background:rgba(86,105,116,.78);border:0;color:#fff;cursor:pointer;display:flex;height:42px;justify-content:center;opacity:0;padding:0;position:absolute;top:50%;transform:translateY(-50%);transition:background-color .2s ease,opacity .2s ease;width:42px;z-index:8}
#comp-lgwzv4p4:hover [data-carousel-button],#comp-lgwzv4p4:focus-within [data-carousel-button]{opacity:1}
#comp-lgwzv4p4 [data-carousel-button]:hover,#comp-lgwzv4p4 [data-carousel-button]:focus-visible{background:#0083ff;outline:2px solid #fff;outline-offset:-3px}
#comp-lgwzv4p4 [data-carousel-button="previous"]{left:28px}
#comp-lgwzv4p4 [data-carousel-button="next"]{right:28px}
#comp-lgwzv4p4 [data-carousel-button] span{font:300 28px/1 Arial,sans-serif;margin-top:-2px}
@media(max-width:700px){#comp-lgwzv4p4 [data-home-carousel-viewport]{height:calc(100% - 36px);width:calc(100% - 20px)}#comp-lgwzv4p4 [data-carousel-button]{height:36px;opacity:1;width:36px}#comp-lgwzv4p4 [data-carousel-button="previous"]{left:2px}#comp-lgwzv4p4 [data-carousel-button="next"]{right:2px}}
@media(prefers-reduced-motion:reduce){#comp-lgwzv4p4 [data-carousel-track]{transition:none}}
</style><div data-migrated-carousel="true" data-carousel-interval="2000" role="region" aria-label="Datacom promotions" aria-roledescription="carousel" tabindex="0"><div data-home-carousel-viewport><div data-carousel-track>${homePromoMarkup}</div></div><button data-carousel-button="previous" type="button" aria-label="Show previous promotion"><span aria-hidden="true">&#8249;</span></button><button data-carousel-button="next" type="button" aria-label="Show next promotion"><span aria-hidden="true">&#8250;</span></button></div></div>`;
  result = result.replace(
    /<wix-iframe\b(?=[^>]*\bid="comp-lgwzv4p4")[^>]*>[\s\S]*?<\/wix-iframe>/i,
    homeCarousel,
  );

  const partnerLabels = [
    "Supermicro",
    "Apple",
    "Gigabyte",
    "APC",
    "Micron",
    "AMD",
    "Lenovo",
    "Dell",
    "Cisco",
    "NVIDIA",
    "Intel",
  ];
  const fallbackPartnerSources = [
    "/assets/wix-main-pages/5654d049c5309ffbd192.webp",
    "/assets/wix-main-pages/2efe661d2a1890f7333b.webp",
    "/assets/wix-main-pages/df3ae9fffc8ab14292d9.webp",
    "/assets/wix-main-pages/eb1b42eeaaaa20fccac2.webp",
    "/assets/wix-main-pages/464ca560586e17a93bcc.webp",
    "/assets/wix-main-pages/b340de47ed2e5b99548e.webp",
    "/assets/wix-main-pages/a88e92516fedbe05cc74.webp",
    "/assets/wix-main-pages/23527aaad02a229ebe24.webp",
    "/assets/wix-main-pages/17d0173cf4f3d6e0531a.webp",
    "/assets/wix-main-pages/1184547eb56d5d70a68e.webp",
    "/assets/wix-main-pages/687a5038c14a75207ebc.webp",
  ];
  const partnerSources = new Map();
  for (const match of result.matchAll(/<img\b[^>]*\bdata-idx="(\d+)"[^>]*>/gi)) {
    const index = Number.parseInt(match[1], 10);
    if (index < 0 || index >= partnerLabels.length || partnerSources.has(index)) continue;
    const source = getAttribute(match[0], "src");
    if (source) partnerSources.set(index, source);
  }
  if (partnerSources.size !== partnerLabels.length) {
    partnerSources.clear();
    fallbackPartnerSources.forEach((source, index) => partnerSources.set(index, source));
  }

  if (result.includes('id="comp-kirchu3i"')) {
    const logoImages = partnerLabels.map((label, index) =>
      `<img src="${partnerSources.get(index)}" alt="${label}" loading="lazy"/>`,
    );
    const repeatedLogos = [
      ...logoImages,
      ...logoImages.map((image) => image.replace("<img ", '<img aria-hidden="true" ')),
    ].join("");
    const replacement = `<style>
#comp-kirchu3i>.comp-kirchu3i{display:none!important}
#comp-kirchu3i>[data-migrated-partner-gallery]{display:block!important;width:100%;height:137px;overflow:hidden;background:#fff}
#comp-kirchu3i [data-partner-logo-track]{display:flex;align-items:center;gap:46px;width:max-content;height:100%;padding:12px 23px;animation:datacomPartnerMarquee 34s linear infinite}
#comp-kirchu3i [data-partner-logo-track] img{display:block!important;flex:0 0 auto;width:auto!important;height:82px!important;max-width:190px!important;object-fit:contain!important;opacity:1!important}
#comp-kirchu3i [data-migrated-partner-gallery]:hover [data-partner-logo-track]{animation-play-state:paused}
@keyframes datacomPartnerMarquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@media(max-width:700px){#comp-kirchu3i>[data-migrated-partner-gallery]{height:108px}#comp-kirchu3i [data-partner-logo-track]{gap:28px;padding:9px 14px;animation-duration:28s}#comp-kirchu3i [data-partner-logo-track] img{height:68px!important;max-width:148px!important}}
@media(prefers-reduced-motion:reduce){#comp-kirchu3i [data-partner-logo-track]{animation:none}}
</style><div data-migrated-partner-gallery="true" role="region" aria-label="Datacom technology partners"><div data-partner-logo-track>${repeatedLogos}</div></div>`;
    result = result.replace(
      /(<div id="comp-kirchu3i"(?=\s|>)[^>]*>)/i,
      `$1${replacement}`,
    );
  }

  return result;
}

function rewriteVideos(markup, pagePath) {
  const videoIds = new Set();
  let rewritten = markup.replace(/<wix-video\b[^>]*>[\s\S]*?<\/wix-video>/gi, (container) => {
    const openingTag = container.match(/^<wix-video\b[^>]*>/i)?.[0] || "";
    const rawInfo = getAttribute(openingTag, "data-video-info");
    if (!rawInfo) return container;
    try {
      const info = JSON.parse(decodeAttribute(rawInfo));
      if (!info.videoId) return container;
      videoIds.add(info.videoId);
      const localSrc = `/media/wix-video/${info.videoId}`;
      return container.replace(/<video\b[^>]*>/i, (tag) => rewriteVideoTag(tag, localSrc, Boolean(info.autoPlay)));
    } catch {
      return container;
    }
  });
  rewritten = rewriteEmbeddedVideoPlayers(rewritten, pagePath, videoIds);
  rewritten = rewriteLegacyWixWidgets(rewritten, pagePath);
  return { markup: rewritten, videoIds: [...videoIds] };
}

function rewriteDesktopMarkup(markup, localImages, pagePath) {
  const mediaMap = new Map();
  const resolver = createLocalImageResolver(localImages);
  let mappedCount = 0;
  const withoutSources = markup.replace(/<source\b[^>]*>/gi, "");
  const rewritten = withoutSources.replace(/<img\b[^>]*>/gi, (tag) => {
    // Wix runtime images which are not present in the canonical content
    // inventory must not consume the next real page image. Otherwise every
    // later image shifts and unrelated artwork is repeated.
    const local = resolver.takeByAlt(getAttribute(tag, "alt"));
    if (!local) return tag;
    mappedCount += 1;
    const originalKey = mediaKey(getAttribute(tag, "src")) || mediaKey(getAttribute(tag, "srcset"));
    if (originalKey) mediaMap.set(originalKey, local.src);
    return replaceImageSource(tag, local.src);
  });
  const videoResult = rewriteVideos(rewriteLinks(rewriteMediaUrls(rewritten, mediaMap)), pagePath);
  return {
    markup: videoResult.markup,
    mediaMap,
    mappedCount,
    videoIds: videoResult.videoIds,
  };
}

function rewriteMobileMarkup(markup, localImages, mediaMap, pagePath) {
  const resolver = createLocalImageResolver(localImages);
  let mappedCount = 0;
  const withoutSources = markup.replace(/<source\b[^>]*>/gi, "");
  const rewritten = withoutSources.replace(/<img\b[^>]*>/gi, (tag) => {
    const originalKey = mediaKey(getAttribute(tag, "src")) || mediaKey(getAttribute(tag, "srcset"));
    const preferredSrc = originalKey ? mediaMap.get(originalKey) : "";
    const local =
      (preferredSrc ? resolver.takeBySrc(preferredSrc) : null) ||
      resolver.takeByAlt(getAttribute(tag, "alt"));
    if (!local) return tag;
    mappedCount += 1;
    return replaceImageSource(tag, local.src);
  });
  const videoResult = rewriteVideos(rewriteLinks(rewriteMediaUrls(rewritten, mediaMap)), pagePath);
  return { markup: videoResult.markup, mappedCount, videoIds: videoResult.videoIds };
}

async function localizeWixCustomFonts(css) {
  const urls = [
    ...new Set(
      [...css.matchAll(/https:\/\/static\.wixstatic\.com\/ufonts\/[^)'"\s]+\/woff2\/file\.woff2/gi)].map(
        (match) => match[0],
      ),
    ),
  ];
  let result = css;
  for (const url of urls) {
    let download = fontDownloadCache.get(url);
    if (!download) {
      download = (async () => {
        const fileName = `${createHash("sha1").update(url).digest("hex").slice(0, 20)}.woff2`;
        const filePath = path.join(fontOutputRoot, fileName);
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Font ${url} returned ${response.status}`);
        await writeFile(filePath, Buffer.from(await response.arrayBuffer()));
        return `/assets/wix-fonts/${fileName}`;
      })();
      fontDownloadCache.set(url, download);
    }
    result = result.replaceAll(url, await download);
  }
  return result.replace(
    /src:\s*([^;]*(?:\/assets\/wix-fonts\/|static\.wixstatic\.com\/ufonts\/)[^;]*);/gi,
    (declaration, sources) => {
      const localWoff2 = sources.match(/\/assets\/wix-fonts\/[a-f0-9]+\.woff2/i)?.[0];
      return localWoff2
        ? `src: url("${localWoff2}") format("woff2");`
        : declaration;
    },
  );
}

async function rewriteCss(css, mediaMap) {
  let result = css
    .replaceAll(
      "https://static.parastorage.com/services/editor-elements-library/dist/thunderbolt/media/tiny_arrows.d77e491d.png",
      localCarouselArrow,
    )
    .replace(/\/\*# sourceMappingURL=https?:\/\/[^*]+\*\//gi, "");
  for (const [key, localSrc] of mediaMap) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(
      new RegExp(`https?://static\\.wixstatic\\.com/media/${escaped}[^)'"\\s]*`, "gi"),
      localSrc,
    );
  }
  // Wix SSR leaves scroll-reveal components in a paused "backwards" keyframe.
  // The Wix runtime normally marks them as entered while scrolling, but the
  // migrated snapshot intentionally does not execute Wix's application JS.
  // Remove only that motion state so all real page content remains visible.
  const snapshotFallback = `
:host{display:block;width:100%;background:#fff;color:#000;contain:layout style;}
[id^="comp-"]:not([data-motion-enter="done"]){
  animation:none!important;
  opacity:1!important;
  visibility:visible!important;
}
wix-video video[src]{
  display:block!important;
  height:100%!important;
  inset:0!important;
  object-fit:cover!important;
  pointer-events:none!important;
  position:absolute!important;
  width:100%!important;
  z-index:0!important;
}
wix-video video[src]~.bgVideoposter{
  opacity:0!important;
  pointer-events:none!important;
  visibility:hidden!important;
}
[aria-label="content changes on hover"]{
  z-index:2!important;
}
.wixui-video-player [data-testid="playable"]{
  height:100%!important;
  width:100%!important;
}
.wixui-video-player video[data-migrated-video-player="true"]{
  background:#000!important;
  display:block!important;
  height:100%!important;
  object-fit:cover!important;
  width:100%!important;
}
@media (prefers-reduced-motion:reduce){
  wix-video video[src]{display:none!important;}
  wix-video video[src]~.bgVideoposter{opacity:1!important;visibility:visible!important;}
}
`;
  return localizeWixCustomFonts(`${snapshotFallback}\n${result}`);
}

async function fetchPage(pagePath, userAgent) {
  const response = await fetch(`${sourceOrigin}${pagePath}`, {
    headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`${pagePath} returned ${response.status}`);
  return response.text();
}

async function importPage(pagePath) {
  const page = migrationData.mainPages[pagePath];
  if (!page) throw new Error(`${pagePath} is not present in mainPages migration data`);
  const sections = canonicalSections(page.sections);
  const localImages = sections.flatMap((section) => section.blocks.filter((block) => block.type === "image"));
  const [desktopHtml, mobileHtml] = await Promise.all([
    fetchPage(pagePath, desktopUserAgent),
    fetchPage(pagePath, mobileUserAgent),
  ]);
  const desktop = rewriteDesktopMarkup(extractMain(desktopHtml), localImages, pagePath);
  desktop.markup = await localizeUnmappedImages(desktop.markup, desktop.mediaMap);
  const mobile = rewriteMobileMarkup(extractMain(mobileHtml), localImages, desktop.mediaMap, pagePath);
  mobile.markup = await localizeUnmappedImages(mobile.markup, desktop.mediaMap);
  const slug = pagePath.replace(/^\//, "") || "home";
  const [desktopCss, mobileCss] = await Promise.all([
    rewriteCss(extractCss(desktopHtml), desktop.mediaMap),
    rewriteCss(extractCss(mobileHtml), desktop.mediaMap),
  ]);
  await Promise.all([
    writeFile(path.join(outputRoot, `${slug}.desktop.html`), desktop.markup),
    writeFile(path.join(outputRoot, `${slug}.desktop.css`), desktopCss),
    writeFile(path.join(outputRoot, `${slug}.mobile.html`), mobile.markup),
    writeFile(path.join(outputRoot, `${slug}.mobile.css`), mobileCss),
  ]);
  return {
    path: pagePath,
    canonicalImages: localImages.length,
    desktopMapped: desktop.mappedCount,
    mobileMapped: mobile.mappedCount,
    desktopVideos: desktop.videoIds,
    mobileVideos: mobile.videoIds,
  };
}

await mkdir(outputRoot, { recursive: true });
await mkdir(fontOutputRoot, { recursive: true });
await mkdir(imageOutputRoot, { recursive: true });
const requestedPaths = process.argv.slice(2);
const paths = requestedPaths.length ? requestedPaths : Object.keys(migrationData.mainPages);
const results = [];
for (const pagePath of paths) {
  const result = await importPage(pagePath);
  results.push(result);
  process.stdout.write(
    `${result.path}: local ${result.canonicalImages}, desktop ${result.desktopMapped}, mobile ${result.mobileMapped}, videos ${result.desktopVideos.length}/${result.mobileVideos.length}\n`,
  );
}
let existingPages = [];
try {
  existingPages = JSON.parse(await readFile(path.join(outputRoot, "manifest.json"), "utf8")).pages || [];
} catch {
  existingPages = [];
}
const mergedPages = new Map(existingPages.map((page) => [page.path, page]));
for (const page of results) mergedPages.set(page.path, page);
await writeFile(
  path.join(outputRoot, "manifest.json"),
  `${JSON.stringify(
    { generatedAt: new Date().toISOString(), pages: [...mergedPages.values()].sort((a, b) => a.path.localeCompare(b.path)) },
    null,
    2,
  )}\n`,
);
