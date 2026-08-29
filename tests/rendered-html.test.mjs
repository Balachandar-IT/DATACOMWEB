import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { customerReplyNotification } from "../api/_email.js";
import { isValidContactEmail, isValidContactPhone } from "../api/_live-chat.js";

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Datacom reference-style clone", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<meta name="robots" content="noindex, follow"\s*\/?>/i);
  assert.match(html, /Datacom Enterprise Pte Ltd/i);
  assert.match(html, /Empowering Businesses through Reliable IT/i);
  assert.match(html, /End-to-end IT services designed to[\s\S]*support your business growth/i);
  assert.match(html, /Products We Deliver/i);
  assert.match(html, /Featured Products/i);
  assert.match(html, /Get in touch/i);
  assert.match(html, /Subscribe to Email Updates/i);
  assert.match(html, /name="consent"/i);
  assert.match(html, /I agree to receive Datacom Enterprise product updates and marketing emails/i);
  assert.match(html, /Email Sending Practices/i);
  assert.match(html, /Manage Email Preferences \/ Unsubscribe/i);
  assert.doesNotMatch(html, /50\s*<[^>]+>K\+/i);
  assert.doesNotMatch(html, /6\s*<[^>]+>K\+/i);
  assert.match(html, /href="\/return-and-refund-policy"/i);
  assert.match(html, /href="\/terms-and-conditions"/i);
  assert.match(html, /href="\/privacy-policy"/i);
  assert.doesNotMatch(html, /Your site is taking shape/i);
  assert.doesNotMatch(html, /react-loading-skeleton/i);
});

test("server-renders the footer policy pages", async () => {
  const pages = [
    ["/return-and-refund-policy", /Return and Refund Policy/i],
    ["/terms-and-conditions", /Terms and Conditions/i],
    ["/privacy-policy", /Privacy Policy/i],
  ];

  for (const [pathname, title] of pages) {
    const response = await render(pathname);
    assert.equal(response.status, 200);

    const html = await response.text();
    assert.match(html, title);
    assert.match(html, /href="\/return-and-refund-policy"/i);
    assert.match(html, /href="\/terms-and-conditions"/i);
    assert.match(html, /href="\/privacy-policy"/i);
  }
});

test("privacy policy documents permission-first marketing email handling", async () => {
  const response = await render("/privacy-policy");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /only to recipients who have explicitly requested them/i);
  assert.match(html, /hard-bounced and complaint addresses are suppressed/i);
  assert.match(html, /do not use purchased, rented or scraped email lists/i);
});

test("server-renders product and cart shopping flow pages", async () => {
  const shop = await render("/shop");
  const shopHtml = await shop.text();
  assert.match(shopHtml, /href="\/product-page\/hp-elitebook-8-g1i-14-ai-pc"/i);
  assert.match(shopHtml, /Quick View/i);
  const rackFilter = shopHtml.match(/<span>Rack-U<\/span>[\s\S]*?<\/details>/i)?.[0] || "";
  assert.match(rackFilter, />21U</i);
  assert.match(rackFilter, />27U</i);
  assert.match(rackFilter, />42U</i);
  assert.match(rackFilter, />48U</i);

  const product = await render("/product-page/hp-elitebook-8-g1i-14-ai-pc");
  const productHtml = await product.text();
  assert.equal(product.status, 200);
  assert.match(productHtml, /HP EliteBook 8 G1i 14&quot; AI PC/i);
  assert.match(productHtml, /Add to Cart/i);
  assert.match(productHtml, /Datacom Enterprise Pte Ltd/i);

  const cart = await render("/cart-page");
  const cartHtml = await cart.text();
  assert.equal(cart.status, 200);
  assert.match(cartHtml, /My cart/i);
  assert.match(cartHtml, /Order summary/i);
  assert.match(cartHtml, /href="\/checkout\?checkoutId=ca727402-59ab-46c8-a7f1-8e7389be0db2/i);
  assert.match(cartHtml, /Datacom Enterprise Pte Ltd/i);

  const checkout = await render("/checkout?checkoutId=ca727402-59ab-46c8-a7f1-8e7389be0db2");
  const checkoutHtml = await checkout.text();
  assert.equal(checkout.status, 200);
  assert.match(checkoutHtml, /CHECKOUT/i);
  assert.match(checkoutHtml, /Customer details/i);
  assert.match(checkoutHtml, /Order summary/i);
});

test("Wix product variants and quantity update cart and checkout totals", async () => {
  const product = await render("/product-page/hp-elitebook-8-g1i-14-ai-pc");
  const productHtml = await product.text();
  assert.equal(product.status, 200);
  assert.match(productHtml, /Core Ultra 5/i);
  assert.match(productHtml, /Core Ultra 7/i);
  assert.match(productHtml, /512GB SSD/i);
  assert.match(productHtml, /1TB SSD/i);
  assert.match(productHtml, /SGD 3,709\.00/i);

  const configuredQuery =
    "slug=hp-elitebook-8-g1i-14-ai-pc&qty=2&option_Processor=Core+Ultra+7&option_Storage=1TB+SSD";
  const cart = await render(`/cart-page?${configuredQuery}`);
  const cartHtml = await cart.text();
  assert.equal(cart.status, 200);
  assert.match(cartHtml, /Processor[\s\S]*Core Ultra 7/i);
  assert.match(cartHtml, /Storage[\s\S]*1TB SSD/i);
  assert.match(cartHtml, /SGD 4,409\.00/i);
  assert.match(cartHtml, /SGD 8,818\.00/i);

  const checkout = await render(`/checkout?${configuredQuery}`);
  const checkoutHtml = await checkout.text();
  assert.equal(checkout.status, 200);
  assert.match(checkoutHtml, /Processor[\s\S]*Core Ultra 7/i);
  assert.match(checkoutHtml, /Storage[\s\S]*1TB SSD/i);
  assert.match(checkoutHtml, /SGD 8,818\.00/i);
});

test("server-renders product search results with related suggestions", async () => {
  const search = await render("/search?q=ds423%2B&type=products");
  const searchHtml = await search.text();

  assert.equal(search.status, 200);
  assert.match(searchHtml, /10 products/i);
  assert.match(searchHtml, /DS423\+Synology Plus Series/i);
  assert.match(searchHtml, /DS423\+ Seagate Iron Wolf/i);
  assert.match(searchHtml, /Synology RackStation/i);
  assert.match(searchHtml, /HPE DL360 Gen10 8SFF/i);
  assert.match(searchHtml, /Lenovo-ThinkPad E14 Gen 5/i);
  assert.match(searchHtml, /search-product-image-hover/i);
});

test("server-renders owner control dashboard", async () => {
  const dashboard = await render("/dashboard");
  if (dashboard.status === 307) {
    assert.match(
      dashboard.headers.get("location") ?? "",
      /^(?:https?:\/\/[^/]+)?\/owner-login\?returnTo=/i,
    );
  } else {
    const dashboardHtml = await dashboard.text();
    assert.equal(dashboard.status, 200);
    assert.match(dashboardHtml, /Owner Control/i);
    assert.match(dashboardHtml, /Datacom dashboard login/i);
    assert.match(dashboardHtml, /DASHBOARD_USERNAME/i);
    assert.doesNotMatch(dashboardHtml, /Datacom website control center/i);
    assert.doesNotMatch(dashboardHtml, /Catalog products/i);
  }
});

test("server-renders the migrated server rack page with original SEO and content", async () => {
  const response = await render("/server-rack-cabinet");
  assert.equal(response.status, 200);

  const html = await response.text();
  assert.match(html, /Server Rack Singapore - 42U Network Server Rack \|Datacom/i);
  assert.match(html, /Shop high-quality server racks in Singapore, including 42U and network server racks/i);
  assert.match(html, /rel="canonical" href="https:\/\/www\.datacom-sg\.com\/server-rack-cabinet"/i);
  assert.match(html, /<h1[^>]*>Smart Design\.Solid Build\.Edge Computing<\/h1>/i);
  assert.match(html, /TOUGH Mobile Charging Cart/i);
  assert.match(html, /Buying a Server Rack/i);
  assert.match(html, /assets\/server-rack-cabinet\/wix-server-rack\.png/i);
  assert.match(html, /application\/ld\+json/i);
});

test("migration sitemap contains all 244 unique legacy URLs", async () => {
  const response = await render("/sitemap.xml");
  assert.equal(response.status, 200);
  const xml = await response.text();
  const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

  assert.equal(locations.length, 244);
  assert.equal(new Set(locations).size, 244);
  assert.ok(locations.includes("https://www.datacom-sg.com/product-category"));
  assert.ok(locations.includes("https://www.datacom-sg.com/explore/categories/server-security"));
});

test("product pages render original Wix descriptions and information sections", async () => {
  const response = await render("/product-page/tough-cx-18u-600mm-x-800mm-d-equipment-rack");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /Tough CX 21U, 600mm x 800mm\(D\)--Equipment Rack \| Datacom/i);
  assert.match(html, /21U Equipment Rack Bundled with Standard Accessories/i);
  assert.match(html, /Steel Frame Structure with 19/i);
  assert.match(html, /Product Description/i);
});

test("blog pages render the full original article and real category routes", async () => {
  const post = await render("/post/6-benefits-of-using-a-server-rack");
  assert.equal(post.status, 200);
  const postHtml = await post.text();
  assert.match(postHtml, /For data centers to run properly/i);
  assert.match(postHtml, /1\. Better Performance/i);
  assert.match(postHtml, /6\. Better Organisation of Space/i);
  assert.equal(
    (postHtml.match(/<img[^>]+src="\/assets\/wix-migration\/1495b80cb3fe8bf3fa55\.jpg"/gi) || []).length,
    1,
    "the Wix article image must not be repeated as a second standalone hero",
  );

  const standaloneHeroPost = await render(
    "/post/the-importance-of-server-security-and-how-to-secure-your-server",
  );
  assert.equal(standaloneHeroPost.status, 200);
  assert.match(await standaloneHeroPost.text(), /\/assets\/wix-migration\/c8981bca30e8660cff3e\.jpg/i);

  const category = await render("/explore/categories/server-security");
  assert.equal(category.status, 200);
  const categoryHtml = await category.text();
  assert.match(categoryHtml, /Server Security/i);
  assert.match(categoryHtml, /importance-of-server-security-and-how-to-secure-your-server/i);

  const emptyCategory = await render("/explore/categories/new-products");
  assert.equal(emptyCategory.status, 200);
  const emptyCategoryHtml = await emptyCategory.text();
  assert.match(emptyCategoryHtml, /class="wix-blog-empty-state"/i);
  assert.match(emptyCategoryHtml, />Posts Coming Soon</i);
  assert.match(emptyCategoryHtml, /Explore other categories in this blog or check back later\./i);
});

test("all blog listings, categories, and article pages share the original Wix blog navigation", async () => {
  const migrationData = JSON.parse(
    await readFile(new URL("../app/wix-migration-data.json", import.meta.url), "utf8"),
  );
  const listingPaths = [
    "/explore",
    "/explore/page/2",
    ...Object.keys(migrationData.blogCategories).map((slug) => `/explore/categories/${slug}`),
  ];

  for (const pathname of listingPaths) {
    const response = await render(pathname);
    assert.equal(response.status, 200, `${pathname} must render`);
    const html = await response.text();
    assert.match(html, /Insights &amp; Updates/i, `${pathname} must show the Wix blog badge`);
    assert.match(
      html,
      /Stay informed with the latest IT trends, tips, and company updates\./i,
      `${pathname} must show the shared Wix blog heading`,
    );
    assert.match(html, /href="\/explore\/categories\/business-products-solution"/i);
    assert.match(html, /href="\/explore\/categories\/data-center-products-solutions"/i);
    assert.match(html, /aria-label="Search posts"/i);
  }

  for (const slug of Object.keys(migrationData.posts)) {
    const response = await render(`/post/${slug}`);
    assert.equal(response.status, 200, `${slug} must render`);
    const html = await response.text();
    assert.match(html, /class="wix-blog-post-context"/i, `${slug} must show the Wix blog intro`);
    assert.match(html, /class="wix-blog-label">Blog</i, `${slug} must show the BLOG label`);
    assert.match(html, /class="wix-blog-context-title">Explore</i, `${slug} must show the Explore title`);
    assert.match(html, /class="explore-filters blog-explore-filters blog-explore-filters-post"/i);
    assert.match(html, /href="\/explore\/categories\/new-products"/i);
    assert.match(
      html,
      /class="wix-blog-byline"[\s\S]*?<time[^>]*>[A-Z][a-z]{2} \d{1,2}<\/time>[\s\S]*?<h1/i,
      `${slug} must show the Wix date before the article title`,
    );
    assert.equal((html.match(/<h1\b/gi) || []).length, 1, `${slug} must keep one primary H1`);
  }
});

test("every blog banner and every original article image is present", async () => {
  const explorePages = [
    ["/explore", 12],
    ["/explore/page/2", 9],
  ];
  const exploreImages = [];

  for (const [pathname, expectedCount] of explorePages) {
    const response = await render(pathname);
    assert.equal(response.status, 200);
    const html = await response.text();
    const cards = [...html.matchAll(/<article class="explore-post-card"[\s\S]*?<img src="([^"]+)"/gi)];
    assert.equal(cards.length, expectedCount, `${pathname} must render every Wix blog banner`);
    exploreImages.push(...cards.map((match) => match[1]));
  }

  assert.equal(exploreImages.length, 21);
  assert.equal(new Set(exploreImages).size, 21, "blog listing banners must not repeat");
  for (const image of exploreImages) {
    assert.match(image, /^\/assets\/vendor\/explore\//i);
    await access(new URL(`../public${image}`, import.meta.url));
  }

  const migrationData = JSON.parse(
    await readFile(new URL("../app/wix-migration-data.json", import.meta.url), "utf8"),
  );
  assert.equal(Object.keys(migrationData.posts).length, 21);

  for (const [slug, post] of Object.entries(migrationData.posts)) {
    const response = await render(`/post/${slug}`);
    assert.equal(response.status, 200, `${slug} must render`);
    const html = await response.text();
    assert.match(html, /class="wix-blog-extras"/i, `${slug} must include the Wix-style blog extras`);
    assert.match(html, /aria-label="Show previous recent posts"/i, `${slug} must include the previous arrow`);
    assert.match(html, /aria-label="Show next recent posts"/i, `${slug} must include the next arrow`);
    assert.match(html, /placeholder="Write a comment\.\.\."/i, `${slug} must include comments`);
    assert.equal((html.match(/<h1\b/gi) || []).length, 1, `${slug} must have one primary H1`);
    assert.match(html, />\d+ min read</i, `${slug} must show a reading time`);
    assert.match(html, /"@type":"BlogPosting"/i, `${slug} must include BlogPosting schema`);
    assert.match(
      html,
      new RegExp(`<link rel="canonical" href="https://www\\.datacom-sg\\.com/post/${slug}"`, "i"),
      `${slug} must have a self-referencing staging canonical`,
    );
    assert.match(html, /<meta name="description" content="[^"]+"/i, `${slug} must have a meta description`);
    const articleImages = [...post.articleHtml.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)]
      .map((match) => match[1]);
    const expectedImages = [...new Set([post.heroImage, ...articleImages].filter(Boolean))];

    for (const image of expectedImages) {
      const escaped = image.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      assert.match(html, new RegExp(`<img[^>]+src="${escaped}"`, "i"), `${slug} skipped ${image}`);
      if (image.startsWith("/")) await access(new URL(`../public${image}`, import.meta.url));
    }
  }
});

test("every migrated Wix blog table is readable, semantic, and mobile-safe", async () => {
  const migrationData = JSON.parse(
    await readFile(new URL("../app/wix-migration-data.json", import.meta.url), "utf8"),
  );
  let postsWithTables = 0;
  let sourceTableCount = 0;

  for (const [slug, post] of Object.entries(migrationData.posts)) {
    const sourceTables = [...post.articleHtml.matchAll(/<table\b[\s\S]*?<\/table>/gi)];
    if (!sourceTables.length) continue;

    postsWithTables += 1;
    sourceTableCount += sourceTables.length;
    const response = await render(`/post/${slug}`);
    assert.equal(response.status, 200, `${slug} must render`);
    const html = await response.text();
    const tableRegions = [...html.matchAll(/class="wix-blog-table-wrap"/gi)];
    const renderedTables = [...html.matchAll(/<table\b/gi)];

    assert.equal(tableRegions.length, sourceTables.length, `${slug} must wrap every Wix table`);
    assert.equal(renderedTables.length, sourceTables.length, `${slug} must preserve every Wix table`);
    assert.match(html, /role="region"[^>]+aria-label="Article data table 1"[^>]+tabindex="0"/i);
    assert.match(html, /<th[^>]+scope="col"/i, `${slug} must expose its first row as headers`);
  }

  assert.equal(postsWithTables, 7);
  assert.equal(sourceTableCount, 10);

  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.wix-blog-table-wrap\s*\{[\s\S]*?overflow-x:\s*auto/i);
  assert.match(css, /\.wix-blog-body table\s*\{[\s\S]*?min-width:\s*620px/i);
});

test("blog posts expose readable publishing details and BlogPosting SEO schema", async () => {
  const response = await render("/post/nas-storage-explained-for-business-use");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.equal((html.match(/<h1\b/gi) || []).length, 1);
  assert.match(html, />8 min read</i);
  assert.match(html, /"@type":"BlogPosting"/i);
  assert.match(html, /"headline":"NAS Storage Explained for Business Use"/i);
  assert.match(html, /"mainEntityOfPage":\{"@type":"WebPage","@id":"https:\/\/www\.datacom-sg\.com\/post\/nas-storage-explained-for-business-use"\}/i);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.datacom-sg\.com\/post\/nas-storage-explained-for-business-use"/i);
  assert.match(html, /RAID Level/i);
  assert.match(html, /Full mirroring/i);
  assert.match(html, /Critical data/i);
  assert.ok((html.match(/<ul\b/gi) || []).length >= 30, "the original Wix lists must remain present");
  assert.ok((html.match(/<li\b/gi) || []).length >= 90, "the original Wix list items must remain present");

  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /font-family:\s*"Datacom Gilroy"[\s\S]*?b6f405e9830dfc780ab4\.woff2/i);
  assert.match(css, /\.wix-blog-post-context-heading\s*\{[\s\S]*?text-align:\s*center/i);
  assert.match(css, /\.wix-blog-post-context \.wix-blog-breadcrumb\s*\{[\s\S]*?justify-content:\s*center/i);
  assert.match(css, /\.wix-blog-body\s*\{[\s\S]*?font-size:\s*17px;[\s\S]*?line-height:\s*1\.4;/i);
  assert.match(css, /\.wix-blog-body h3\s*\{[\s\S]*?font-size:\s*20px/i);
  assert.match(css, /\.wix-blog-body h4\s*\{[\s\S]*?font-size:\s*18px/i);
  assert.match(css, /\.wix-blog-body ul\s*\{[\s\S]*?list-style:\s*disc outside/i);
  assert.match(css, /\.wix-blog-body ol\s*\{[\s\S]*?list-style:\s*decimal outside/i);
});

test("every blog post has Wix-style sharing, recent-post carousel, arrows, and comments", async () => {
  const response = await render("/post/ups-power-supply-selection-it-infrastructure");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /aria-label="Share on Facebook"/i);
  assert.match(html, /aria-label="Share on X"/i);
  assert.match(html, /aria-label="Share on LinkedIn"/i);
  assert.match(html, /aria-label="Copy post link"/i);
  assert.match(html, />Recent Posts</i);
  assert.match(html, /href="\/explore">See All</i);
  assert.match(html, /aria-label="Show previous recent posts"/i);
  assert.match(html, /aria-label="Show next recent posts"/i);
  assert.match(html, />Comments</i);
  assert.match(html, /placeholder="Write a comment\.\.\."/i);

  const recentCards = [...html.matchAll(/class="wix-blog-recent-card" href="\/post\/([^"]+)"/gi)];
  assert.equal(recentCards.length, 20);
  assert.equal(new Set(recentCards.map((match) => match[1])).size, 20);
  assert.equal(recentCards[0][1], "the-importance-of-effective-cable-management-in-modern-network-performance");
  assert.equal(recentCards[1][1], "how-to-choose-a-server-rack-supplier-in-singapore");
  assert.equal(recentCards[2][1], "network-server-rack-types-and-configurations-practical-guide-for-business-it");

  const explore = await render("/explore");
  const exploreHtml = await explore.text();
  assert.match(exploreHtml, /href="\/post\/ups-power-supply-selection-it-infrastructure"/i);
});

test("website visual assets are repository-owned and runtime self-hosted", async () => {
  const contactResponse = await render("/contact-10");
  const contactHtml = await contactResponse.text();
  assert.match(contactResponse.headers.get("cache-control") || "", /\bno-transform\b/i);
  assert.match(contactHtml, /class="contact-map contact-map-local"/i);
  assert.doesNotMatch(contactHtml, /<iframe\b/i);

  const runtimeSourceFiles = [
    "../app/post/[slug]/page.tsx",
    "../app/contact-10/page.tsx",
  ];
  for (const relativePath of runtimeSourceFiles) {
    const content = await readFile(new URL(relativePath, import.meta.url), "utf8");
    assert.doesNotMatch(content, /https?:\/\/(?:static\.wixstatic\.com|video\.wixstatic\.com|static\.parastorage\.com)\//i);
    assert.doesNotMatch(content, /<iframe\b[^>]*\bsrc=["']https?:\/\//i);
  }

  const snapshotsRoot = new URL("../public/wix-snapshots/", import.meta.url);
  const snapshotFiles = (await readdir(snapshotsRoot)).filter((fileName) => /\.(?:css|html)$/i.test(fileName));
  for (const fileName of snapshotFiles) {
    const content = await readFile(new URL(fileName, snapshotsRoot), "utf8");
    assert.doesNotMatch(content, /url\(\s*["']?https?:\/\//i, `${fileName} must not load remote CSS assets`);
    assert.doesNotMatch(content, /\b(?:src|poster)=["']https?:\/\//i, `${fileName} must not load remote media`);
    assert.doesNotMatch(
      content,
      /\/assets\/wix-main-pages\/[a-f0-9]+\.(?:avif|webp|png|jpe?g|svg)\)\.(?:avif|webp|png|jpe?g)/i,
      `${fileName} must not contain malformed local asset paths`,
    );
  }

  for (const asset of [
    "../public/assets/site-owned/blog/cable-management/before-cable-management.jpg",
    "../public/assets/site-owned/blog/cable-management/after-cable-management.jpg",
    "../public/assets/site-owned/blog/cable-management/datacom-cable-installation.jpeg",
    "../public/assets/site-owned/animations/carousel-arrow-sprite.png",
  ]) await access(new URL(asset, import.meta.url));

  const inventory = JSON.parse(
    await readFile(new URL("../public/assets/asset-inventory.json", import.meta.url), "utf8"),
  );
  assert.ok(inventory.summary.assetCount >= 950);
  assert.ok(inventory.summary.categories.blog > 0);
  assert.ok(inventory.summary.categories.fonts > 0);
  assert.ok(inventory.summary.categories.videos > 0);

  const attributes = await readFile(new URL("../.gitattributes", import.meta.url), "utf8");
  assert.match(attributes, /public\/assets\/\*\*\/\*\.mp4\s+filter=lfs/i);
});

test("store categories use the original Wix product membership", async () => {
  const response = await render("/category/server-rack");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Tough Server Rack \| Datacom/i);
  assert.match(html, /24(?:<!-- -->|\s)+products/i);
  assert.match(html, /cx-42u-800mm-x-1000mm-d-equipment-rack-bi-fold-perforateddoor/i);
});

test("brand landing pages render the original Wix sections and local media", async () => {
  const pages = [
    ["/hp-products", /All-in-One Desktops Everything in one place/i],
    ["/lenovo-products", /Find a laptop that(?:’|&rsquo;|&#x27;|')s perfect for you/i],
    ["/apple-products", /The best way to buy the products you love/i],
    ["/server-products", /Data Center Products &amp;(?:&nbsp;|\s)*Solution/i],
    ["/business-it-products-2", /Empower Your Business with Trusted IT Solutions/i],
  ];

  for (const [pathname, originalHeading] of pages) {
    const response = await render(pathname);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, originalHeading);
    assert.match(html, /\/assets\/wix-main-pages\/[a-f0-9]+\.webp/i);
    assert.doesNotMatch(html, /Datacom official URL/i);
  }
});

test("APC landing renders the original talking video from a local streamed asset", async () => {
  const response = await render("/apc-products");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /data-migrated-video-player="true"/i);
  assert.match(
    html,
    /src="\/media\/wix-video\/ab07e4_c4fa2e775ba843febe06f15cb02cddf0"/i,
  );
  assert.match(html, /aria-label="What is a UPS\?"/i);
  assert.match(html, /controls=""/i);
});

test("video-backed Wix sections keep their overlay content visible without hover", async () => {
  const response = await render("/dell-products");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /data-wix-snapshot-runtime="true"/i);
  assert.match(html, /wix-video video\[src\]\{z-index:0!important\}/i);
  assert.match(html, /\[aria-label="content changes on hover"\]\{z-index:2!important\}/i);
  assert.match(html, /Latitude Laptops/i);
});

test("about page keeps every original Wix image attached to the correct section", async () => {
  const response = await render("/about");
  assert.equal(response.status, 200);
  const html = await response.text();

  const expectedImages = [
    ["35c76244844f7e50ff22.webp", "Server"],
    ["1b42fc8ff8e4edbe1466.webp", "Image by Patrik Kernstock"],
    ["bac6fa99bce8df6e8852.webp", ""],
    ["539e9f4e1f3412ba61cb.webp", ""],
    ["1495b80cb3fe8bf3fa55.webp", ""],
    ["1d784c661c61673b8320.webp", ""],
  ];
  for (const [fileName, alt] of expectedImages) {
    assert.match(html, new RegExp(`src="/assets/wix-main-pages/${fileName}"[^>]+alt="${alt}"`, "i"));
  }
});

test("snapshot importer keeps Wix images attached to their matching content", async () => {
  const supportSnapshot = await readFile(
    new URL("../public/wix-snapshots/it-support-maintenance-services.desktop.html", import.meta.url),
    "utf8",
  );
  assert.match(supportSnapshot, /src="\/assets\/wix-main-pages\/ea62851a97c8f7b2d5ec\.webp"[^>]+alt="Finance"/i);
  assert.match(supportSnapshot, /src="\/assets\/wix-main-pages\/57388aabb0ee38b31bd9\.webp"[^>]+alt="Electricity Repair Work"/i);
  assert.match(supportSnapshot, /src="\/assets\/wix-main-pages\/762b1bb3053451dd7dfe\.webp"[^>]+alt="Desktop"/i);
  assert.match(supportSnapshot, /src="\/assets\/wix-main-pages\/fc6127404889ac524414\.webp"[^>]+alt="Using Tools"/i);

  const homeSnapshot = await readFile(
    new URL("../public/wix-snapshots/home.desktop.html", import.meta.url),
    "utf8",
  );
  assert.match(homeSnapshot, /src="\/assets\/wix-main-pages\/1c78deded4a5196c2342\.webp"[^>]+alt="Tough \(5\)\.png"/i);
  assert.match(homeSnapshot, /src="\/assets\/wix-main-pages\/cf0abc463557780310f4\.webp"[^>]+alt="Shared Office"/i);
  assert.match(homeSnapshot, /src="\/assets\/wix-main-pages\/3be9726cf1deb6e4e821\.webp"[^>]+alt="Person Analyzing Data"/i);
  assert.match(homeSnapshot, /\/media\/wix-video\/ab07e4_a4d23106193e4106a738fad44174142f/i);
  assert.match(homeSnapshot, /data-migrated-slicebox="true"/i);
  assert.match(homeSnapshot, /data-migrated-carousel="true"/i);
  assert.match(homeSnapshot, /data-carousel-interval="2000"/i);
  assert.match(homeSnapshot, /aria-label="Show previous promotion"/i);
  assert.match(homeSnapshot, /aria-label="Show next promotion"/i);
  const homePromoSlides = [...homeSnapshot.matchAll(/data-carousel-slide="\d+"[^>]*><img src="([^"]+)"/gi)]
    .map((match) => match[1]);
  assert.equal(homePromoSlides.length, 11, "Home promo carousel must preserve all eleven official Wix slides");
  assert.equal(new Set(homePromoSlides).size, 11, "Home promo carousel slides must not repeat");
  for (const image of homePromoSlides) {
    assert.match(image, /^\/assets\/wix-main-pages\/[a-f0-9]+\.(?:png|jpg)$/i);
    await access(new URL(`../public${image}`, import.meta.url));
  }
  assert.doesNotMatch(homeSnapshot, /<wix-iframe[^>]+id="comp-lgwzv4p4"/i);
  assert.match(homeSnapshot, /data-migrated-partner-gallery="true"/i);
  assert.match(homeSnapshot, /alt="Supermicro"/i);
  assert.match(homeSnapshot, /alt="Intel"/i);

  const appleSnapshot = await readFile(
    new URL("../public/wix-snapshots/apple-products.desktop.html", import.meta.url),
    "utf8",
  );
  assert.match(appleSnapshot, /data-migrated-apple-carousel="true"/i);
  assert.match(appleSnapshot, /data-migrated-carousel="true"/i);
  assert.match(appleSnapshot, /data-carousel-interval="2000"/i);
  assert.match(appleSnapshot, /aria-label="Show previous Apple promotion"/i);
  assert.match(appleSnapshot, /aria-label="Show next Apple promotion"/i);
  assert.equal(
    (appleSnapshot.match(/data-apple-carousel-slide="\d+"/gi) || []).length,
    6,
    "Apple carousel must preserve all six official Wix slides",
  );
  const appleSlides = [...appleSnapshot.matchAll(/data-apple-carousel-slide="\d+"[^>]*><img src="([^"]+)"/gi)]
    .map((match) => match[1]);
  assert.equal(new Set(appleSlides).size, 6, "Apple carousel slides must not repeat");
  for (const image of appleSlides) {
    assert.match(image, /^\/assets\/wix-main-pages\/[a-f0-9]+\.png$/i);
    await access(new URL(`../public${image}`, import.meta.url));
  }
});

test("Apple products page renders a local, interactive six-slide carousel", async () => {
  const response = await render("/apple-products");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /data-wix-snapshot-slug="apple-products"/i);
  assert.match(html, /data-migrated-apple-carousel="true"/i);
  assert.match(html, />1 \/ 6</i);
  assert.doesNotMatch(
    html,
    /data-apple-carousel-slide="\d+"[^>]*><img[^>]+src="https?:\/\/static\.wixstatic\.com/i,
  );
});

test("promotion hero stays below the fixed header and keeps its original heading", async () => {
  const response = await render("/promotion-1");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<h1>Current Deals &amp;<br\s*\/?>Promotions<\/h1>/i);
  assert.match(html, /class="promotion-page simple-route-page"/i);
  assert.match(html, /class="services-mobile-menu"/i);

  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.promotion-page\s*\{[^}]*padding-top:\s*var\(--dashboard-height\)/i);
  assert.match(css, /\.promotion-hero h1\s*\{[^}]*line-height:\s*1\s*;/i);
});

test("product category landing matches the original Wix hero and category artwork", async () => {
  const response = await render("/product-category-1");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /<h1[^>]*>Shop<\/h1>/i);
  assert.match(html, /Explore our comprehensive range of data center servers/i);
  assert.match(html, /product-category-hero/i);
  assert.match(html, /e744290c2fd622aa6219\.webp/i);
  assert.match(html, /62da2d1609d705d50641\.webp/i);
  assert.match(html, /c86443b5011458c6c1af\.webp/i);
  assert.match(html, /href="\/category\/laptop"/i);
  assert.match(html, /href="\/category\/pdu"/i);
});

test("business IT products landing matches the original Wix sections and uses live catalog products", async () => {
  const response = await render("/business-it-products-2");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /Business IT Products \| Datacom/i);
  assert.match(html, /Explore reliable business IT products in Singapore/i);
  assert.match(html, /rel="canonical" href="https:\/\/www\.datacom-sg\.com\/business-it-products-2"/i);
  assert.match(html, /business-products-hero/i);
  assert.match(html, /fc40468f09ef14454585\.webp/i);
  assert.match(html, /Essential IT Hardware for[\s\S]*Modern Businesses/i);
  assert.match(html, /About Business IT Products/i);
  assert.match(html, /business-it-about-official\.svg/i);
  assert.match(html, /<strong>Business IT products<\/strong>/i);
  assert.match(html, /<strong>daily operations, communication<\/strong>/i);
  assert.doesNotMatch(html, /Technology that keeps your business moving/i);
  assert.match(html, /Find What Your Business Needs/i);
  assert.match(html, /31c2199696f1210e9c40\.webp/i);
  assert.match(html, /4d0e8484231a02756959\.webp/i);
  assert.match(html, /Built for Everyday Business Operations/i);
  assert.match(html, /8113d3b2790aac2243c1\.webp/i);
  assert.match(html, /All Products/i);
  assert.match(html, /href="\/product-page\/hp-elitebook-8-g1i-14-ai-pc"/i);
  assert.match(html, /<h1[^>]*>Empower Your Business with Trusted IT Solutions<\/h1>/i);
  assert.match(html, /887b30a980f92c203e5f\.webp/i);
  assert.match(html, /"@type":"CollectionPage"/i);
});

test("data center landing keeps each original Wix image attached to the correct content", async () => {
  const response = await render("/business-it-products-2-1");
  assert.equal(response.status, 200);
  const html = await response.text();

  const expectedImages = [
    ["20ff5643881de93352a7.webp", "global-communication-equipment-futuristic-server-room-generated-by-ai"],
    ["5eb9b12dac1b5767a470.webp", "Network Switch Ports"],
    ["4d0e8484231a02756959.webp", "Screenshot 2026-01-21 at 13.34.48.png"],
    ["5e1cf607bc818240599a.webp", "low-light-data-center-running-advanced-ai-models-neural-network-processes"],
    ["9a992d9d445888f89890.webp", "Data Server Room"],
    ["a536198663d411c3b95c.webp", "Network Cable Connections"],
  ];
  for (const [fileName, alt] of expectedImages) {
    assert.match(html, new RegExp(`src="/assets/wix-main-pages/${fileName}"[^>]+alt="${alt}`, "i"));
  }
  assert.match(
    html,
    /class="wix-original-snapshot wix-original-snapshot-mobile device-mobile-optimized"/i,
  );

  const css = await readFile(
    new URL("../public/wix-snapshots/business-it-products-2-1.desktop.css", import.meta.url),
    "utf8",
  );
  assert.match(css, /\/assets\/wix-fonts\/[a-f0-9]+\.woff2/i);
  assert.doesNotMatch(css, /https:\/\/static\.wixstatic\.com\/ufonts\/[^)'"\s]+\/woff2\/file\.woff2/i);
});

test("customer reply email includes branded signature", () => {
  const message = customerReplyNotification({ customerName: "Customer", body: "We will update you shortly." });

  assert.match(message.text, /Datacom Enterprise Pte Ltd/i);
  assert.match(message.text, /WhatsApp: \+65 8939 3191/i);
  assert.match(message.html, /assets\/datacom-logo\.png/i);
  assert.match(message.html, /No\. 20 Lorong 21A Geylang/i);
  assert.match(message.html, /https:\/\/www\.datacom-sg\.com/i);
});

test("live chat contact details require a valid email and phone number", () => {
  assert.equal(isValidContactEmail("customer@example.com"), true);
  assert.equal(isValidContactEmail("customer-at-example"), false);
  assert.equal(isValidContactPhone("+65 8939 3191"), true);
  assert.equal(isValidContactPhone("123"), false);
});
