import type { Metadata } from "next";
import Link from "next/link";
import { getLiveCatalog } from "../live-products";
import { absoluteUrl } from "../seo-utils";
import { SimplePageShell } from "../simple-page-shell";
import { wixMetadata } from "../wix-migration";

const businessPageDescription =
  "Explore reliable business IT products in Singapore, including laptops, workstations, monitors, printers, UPS systems and essential office peripherals.";
const migratedMetadata = wixMetadata("/business-it-products-2");

export const metadata: Metadata = {
  ...migratedMetadata,
  description: businessPageDescription,
  openGraph: {
    ...migratedMetadata.openGraph,
    description: businessPageDescription,
  },
  twitter: {
    ...migratedMetadata.twitter,
    description: businessPageDescription,
  },
};

const categoryCards = [
  {
    description: "Business-ready devices for everyday work.",
    image: "/assets/wix-main-pages/31c2199696f1210e9c40.webp",
    title: "Laptops & Desktops",
  },
  {
    description: "High-performance systems for demanding tasks.",
    image: "/assets/wix-main-pages/4d0e8484231a02756959.webp",
    title: "Workstations",
  },
  {
    description: "Clear, efficient screens for daily productivity.",
    image: "/assets/wix-main-pages/67c8e9ff2de8478f76fe.webp",
    title: "Monitors & Displays",
  },
  {
    description: "Reliable tools for document handling.",
    image: "/assets/wix-main-pages/01c3531e9bf1a40e1642.webp",
    title: "Printers & Scanners",
  },
  {
    description: "Power protection for critical equipment.",
    image: "/assets/wix-main-pages/d7a3aff9c37aeeaeecee.webp",
    title: "UPS & Power Solutions",
  },
  {
    description: "Essential add-ons for work setups.",
    image: "/assets/wix-main-pages/8cc6d65678922b47eaa7.webp",
    title: "Accessories & Peripherals",
  },
] as const;

const businessUses = [
  "Office and corporate environments",
  "SMEs and growing businesses",
  "Shared and co-working spaces",
  "Remote and hybrid work setups",
] as const;

export default async function BusinessItProductsPage() {
  const liveProducts = await getLiveCatalog();
  const featuredProducts = liveProducts.slice(0, 8);
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    description: businessPageDescription,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: featuredProducts.map((product, index) => ({
        "@type": "ListItem",
        name: product.title,
        position: index + 1,
        url: absoluteUrl(product.productHref),
      })),
    },
    name: "Business IT Products | Datacom",
    url: absoluteUrl("/business-it-products-2"),
  };

  return (
    <SimplePageShell active="Business IT Products">
      <main className="business-products-landing">
        <script
          dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
          type="application/ld+json"
        />
        <section className="business-products-hero" aria-labelledby="business-products-hero-title">
          <img
            alt="Modern office equipped with business IT hardware"
            className="business-products-hero-image"
            fetchPriority="high"
            src="/assets/wix-main-pages/fc40468f09ef14454585.webp"
          />
          <div className="business-products-hero-overlay" />
          <div className="business-products-hero-copy">
            <h2 id="business-products-hero-title">
              Essential IT Hardware for
              <br />
              Modern Businesses
            </h2>
            <p>
              From everyday office devices to business-grade equipment, we provide reliable IT
              products that keep teams productive and connected.
            </p>
          </div>
        </section>

        <section
          className="business-products-about"
          id="about-business-it-products"
          aria-label="About Business IT Products"
        >
          <div className="business-products-about-copy">
            <span className="business-products-pill">✦&nbsp; About Business IT Products</span>
            <p className="business-products-about-text">
              <span>
                <strong>Business IT products</strong> are essential tools that support{" "}
                <strong>daily operations, communication</strong>, and productivity in the
                workplace.
              </span>
              <span>
                From employee workstations to office peripherals and power solutions, our range of
                business-grade IT equipment is selected to deliver reliability, performance, and
                long-term value for modern business environments.
              </span>
            </p>
          </div>
          <div className="business-products-about-visual" aria-hidden="true">
            <img
              alt=""
              className="business-products-about-artwork"
              loading="lazy"
              src="/assets/wix-main-pages/business-it-about-official.svg"
            />
          </div>
        </section>

        <section className="business-products-categories" aria-labelledby="business-products-categories-title">
          <span className="business-products-pill">✦&nbsp; Product Categories</span>
          <h2 id="business-products-categories-title">Find What Your Business Needs</h2>
          <div className="business-products-category-grid">
            {categoryCards.map((category) => (
              <article className="business-products-category-card" key={category.title}>
                <img alt={category.title} loading="lazy" src={category.image} />
                <h3>{category.title}</h3>
                <p>{category.description}</p>
                <Link href="/shop">Shop Now</Link>
              </article>
            ))}
          </div>
        </section>

        <section className="business-products-operations" aria-labelledby="business-products-operations-title">
          <div className="business-products-operations-copy">
            <span className="business-products-pill">✦&nbsp; Business IT Solutions</span>
            <h2 id="business-products-operations-title">Built for Everyday Business Operations</h2>
            <p>
              Our Business IT products are selected to support reliable, efficient, and scalable
              workplace setups.
            </p>
            <strong>Key Uses:</strong>
            <ul>
              {businessUses.map((use) => (
                <li key={use}>
                  <span aria-hidden="true">✓</span>
                  {use}
                </li>
              ))}
            </ul>
            <p>
              Whether you are setting up a new office or upgrading existing equipment, we help you
              choose the right products for your business needs.
            </p>
          </div>
          <img
            alt="Business team using reliable workplace technology"
            className="business-products-operations-image"
            loading="lazy"
            src="/assets/wix-main-pages/8113d3b2790aac2243c1.webp"
          />
        </section>

        <section className="business-products-all" aria-labelledby="business-products-all-title">
          <span className="business-products-pill">✦&nbsp; Shop Business Technology</span>
          <h2 id="business-products-all-title">All Products</h2>
          <div className="business-products-grid">
            {featuredProducts.map((product) => (
              <Link className="business-products-card" href={product.productHref} key={product.slug}>
                <span className="business-products-card-image">
                  <img alt={product.title} loading="lazy" src={product.image} />
                </span>
                <strong>{product.title}</strong>
                <span className="business-products-price">{product.price}</span>
              </Link>
            ))}
          </div>
          <Link className="business-products-view-all" href="/shop">
            View All Products
          </Link>
        </section>

        <section className="business-products-cta" aria-labelledby="business-products-cta-title">
          <img
            alt="Datacom technology professionals supporting a business"
            className="business-products-cta-image"
            loading="lazy"
            src="/assets/wix-main-pages/887b30a980f92c203e5f.webp"
          />
          <div className="business-products-cta-overlay" />
          <div className="business-products-cta-copy">
            <h1 id="business-products-cta-title">Empower Your Business with Trusted IT Solutions</h1>
            <p>
              From installation to maintenance, our experts deliver reliable IT support tailored
              to your business needs.
            </p>
            <Link href="/contact-10">Learn More</Link>
          </div>
        </section>
      </main>
    </SimplePageShell>
  );
}
