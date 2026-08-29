import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

const root = process.cwd();
const catalogPath = path.join(root, "app", "shop-catalog.ts");
const reportPath = path.join(root, "reports", "wix-product-variant-import.json");
const origin = "https://www.dcom.com.sg";
const concurrency = Math.max(1, Number(process.env.WIX_IMPORT_CONCURRENCY || 4));

function extractCatalog(source) {
  const marker = "export const shopCatalogPages = ";
  const endMarker = "] satisfies ShopCatalogProduct[][];";
  const start = source.indexOf(marker);
  const end = source.indexOf(endMarker, start);

  if (start === -1 || end === -1) throw new Error("shopCatalogPages was not found");

  const expression = source.slice(start + marker.length, end + 1);
  return {
    end: end + endMarker.length,
    marker,
    pages: vm.runInNewContext(`(${expression})`),
    start,
  };
}

function findProduct(node, slug, seen = new Set()) {
  if (!node || typeof node !== "object" || seen.has(node)) return null;
  seen.add(node);
  if (node.urlPart === slug && Array.isArray(node.options) && Array.isArray(node.productItems)) return node;

  for (const value of Array.isArray(node) ? node : Object.values(node)) {
    const match = findProduct(value, slug, seen);
    if (match) return match;
  }

  return null;
}

function parseWarmupProduct(html, slug) {
  const openingTag = '<script type="application/json" id="wix-warmup-data">';
  const start = html.indexOf(openingTag);
  if (start === -1) throw new Error("wix-warmup-data was not found");
  const contentStart = start + openingTag.length;
  const end = html.indexOf("</script>", contentStart);
  if (end === -1) throw new Error("wix-warmup-data closing tag was not found");

  return findProduct(JSON.parse(html.slice(contentStart, end)), slug);
}

function formatSgd(amount) {
  return `SGD ${Number(amount || 0).toLocaleString("en-SG", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  })}`;
}

function selectionLabel(selection) {
  return String(selection?.description || selection?.key || selection?.value || "").trim();
}

function linkedMediaId(selection) {
  const linked = Array.isArray(selection?.linkedMediaItems) ? selection.linkedMediaItems[0] : null;
  if (typeof linked === "string") return linked;
  return linked?.id || linked?.mediaId || linked?._id || "";
}

function mapOfficialProduct(current, official) {
  const mediaIndexById = new Map(
    (official.media || []).flatMap((item, index) => {
      const ids = [item?.id, item?.url].filter(Boolean);
      return ids.map((id) => [id, index]);
    }),
  );
  const selectionById = new Map();

  const options = (official.options || []).map((option) => {
    const choices = (option.selections || []).map((selection) => {
      const value = selectionLabel(selection);
      const mediaIndex = mediaIndexById.get(linkedMediaId(selection));
      const choice = {
        selectionId: Number(selection.id),
        value,
      };

      if (option.optionType === "COLOR" && /^#[0-9a-f]{3,8}$/i.test(String(selection.value || ""))) {
        choice.color = String(selection.value);
      }
      if (Number.isInteger(mediaIndex) && current.galleryImages?.[mediaIndex]) {
        choice.image = current.galleryImages[mediaIndex];
      }

      selectionById.set(Number(selection.id), { name: String(option.title || option.key || "Option"), value });
      return choice;
    });

    return {
      name: String(option.title || option.key || "Option"),
      values: choices.map((choice) => choice.value),
      type: option.optionType === "COLOR" ? "color" : "choice",
      choices,
    };
  });

  const variants = options.length
    ? (official.productItems || [])
        .filter((item) => item?.isVisible !== false)
        .map((item) => {
          const selections = {};
          for (const selectionId of item.optionsSelections || []) {
            const selection = selectionById.get(Number(selectionId));
            if (selection) selections[selection.name] = selection.value;
          }
          const amount = Number(item.price ?? official.price ?? 0);
          return {
            id: String(item.id || ""),
            price: formatSgd(amount),
            priceCents: Math.round(amount * 100),
            selections,
            stock: item.inventory?.status === "out_of_stock" ? "out" : "in",
          };
        })
        .filter((variant) => Object.keys(variant.selections).length === options.length)
    : [];

  const price = Number(official.price ?? 0);
  const comparePrice = Number(official.comparePrice ?? 0);
  const ribbon = typeof official.ribbon === "string" ? official.ribbon : current.ribbon || "";

  return {
    ...current,
    price: formatSgd(price),
    comparePrice: comparePrice > 0 ? formatSgd(comparePrice) : "",
    stock: official.isInStock === false ? "out" : "in",
    ribbon,
    sale: Boolean(ribbon || (comparePrice > price && comparePrice > 0)),
    quantity: true,
    options,
    ...(variants.length ? { variants } : {}),
  };
}

async function fetchProduct(product, attempt = 1) {
  const url = new URL(product.productHref || `/product-page/${product.slug}`, origin);
  try {
    const response = await fetch(url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "Mozilla/5.0 (compatible; DatacomMigrationAudit/1.0)",
      },
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const official = parseWarmupProduct(await response.text(), product.slug);
    if (!official) throw new Error("product data was not present in Wix warmup JSON");
    return { product: mapOfficialProduct(product, official), status: "imported", url: url.href };
  } catch (error) {
    if (attempt < 3) return fetchProduct(product, attempt + 1);
    return { error: error instanceof Error ? error.message : String(error), product, status: "failed", url: url.href };
  }
}

async function main() {
  const source = await readFile(catalogPath, "utf8");
  const parsed = extractCatalog(source);
  const products = parsed.pages.flat();
  const results = new Array(products.length);
  let cursor = 0;
  let completed = 0;

  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= products.length) return;
      results[index] = await fetchProduct(products[index]);
      completed += 1;
      if (completed % 10 === 0 || completed === products.length) {
        console.log(`Imported ${completed}/${products.length} Wix products`);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  let resultIndex = 0;
  const nextPages = parsed.pages.map((page) => page.map(() => results[resultIndex++].product));
  const replacement = `${parsed.marker}${JSON.stringify(nextPages, null, 2)} satisfies ShopCatalogProduct[][];`;
  await writeFile(catalogPath, `${source.slice(0, parsed.start)}${replacement}${source.slice(parsed.end)}`);

  const report = {
    generatedAt: new Date().toISOString(),
    origin,
    total: results.length,
    imported: results.filter((result) => result.status === "imported").length,
    failed: results.filter((result) => result.status === "failed").map(({ error, product, url }) => ({
      error,
      slug: product.slug,
      url,
    })),
    productsWithOptions: results.filter((result) => result.product.options?.length).length,
    productsWithVariants: results.filter((result) => result.product.variants?.length).length,
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
