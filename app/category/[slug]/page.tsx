import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { legacyCategories, legacyCategoryBySlug } from "../../legacy-content";
import { SimplePageShell } from "../../simple-page-shell";
import { shopCatalog, shopCatalogBySlug } from "../../shop-catalog";
import { wixCategoryContent, wixMetadata } from "../../wix-migration";

type CategoryPageProps = {
  params?: {
    slug?: string;
  };
};

export function generateStaticParams() {
  return legacyCategories.map((category) => ({ slug: category.slug }));
}

function getCategoryProducts(slug: string) {
  const category = legacyCategoryBySlug[slug];
  if (!category) return [];
  const migrated = wixCategoryContent[slug]?.productSlugs
    .map((productSlug) => shopCatalogBySlug[productSlug])
    .filter(Boolean);
  if (migrated?.length) return migrated;
  if (!category.keywords.length) return shopCatalog.slice(0, 24);

  const terms = category.keywords.map((keyword) => keyword.toLowerCase());
  return shopCatalog
    .filter((product) => {
      const haystack = `${product.title} ${product.slug}`.toLowerCase();
      return terms.some((term) => haystack.includes(term));
    })
    .slice(0, 24);
}

export function generateMetadata({ params }: CategoryPageProps): Metadata {
  const category = params?.slug ? legacyCategoryBySlug[params.slug] : undefined;
  if (!category) return {};

  return wixMetadata(`/category/${category.slug}`);
}

export default function LegacyCategoryPage({ params }: CategoryPageProps) {
  const category = params?.slug ? legacyCategoryBySlug[params.slug] : undefined;
  if (!category) notFound();

  const products = getCategoryProducts(category.slug);
  const migrated = wixCategoryContent[category.slug];
  const categoryTitle = migrated?.title || category.title;

  return (
    <SimplePageShell active="Shop">
      <section className="wix-category-heading">
        <nav aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><span>{categoryTitle}</span></nav>
        <h1>{categoryTitle}</h1>
      </section>

      <div className="wix-category-layout">
        <aside className="wix-category-sidebar">
          <h2>Browse by</h2>
          <a href="/shop">All Products</a>
          {legacyCategories.map((item) => (
            <a className={item.slug === category.slug ? "active" : ""} href={`/category/${item.slug}`} key={item.slug}>
              {wixCategoryContent[item.slug]?.title || item.title}
            </a>
          ))}
          <details open>
            <summary>Filter by</summary>
            <span>Product type</span>
            <span>Price</span>
          </details>
        </aside>

        <main className="wix-category-products">
          <div className="wix-category-toolbar"><span>{products.length} products</span><span>Sort by: Recommended</span></div>
          <section className="legacy-product-grid" aria-label={`${categoryTitle} products`}>
            {products.map((product) => (
              <a className="legacy-product-card" href={product.productHref} key={product.slug}>
                <img src={product.image} alt={product.title} />
                <strong>{product.title}</strong>
                <span>{product.price}</span>
                <small>Excluding Sales Tax</small>
              </a>
            ))}
          </section>
        </main>
      </div>
    </SimplePageShell>
  );
}
