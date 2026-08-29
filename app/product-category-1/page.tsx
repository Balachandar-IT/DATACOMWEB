import { SimplePageShell } from "../simple-page-shell";
import { wixMetadata } from "../wix-migration";

export const metadata = wixMetadata("/product-category-1");

const categories = [
  {
    alt: "Laptop",
    href: "/category/laptop",
    image: "/assets/wix-main-pages/e744290c2fd622aa6219.webp",
  },
  {
    alt: "LCD Stand",
    href: "/category/lcd-stand",
    image: "/assets/wix-main-pages/8ed4e49ee300b86d2b8e.webp",
  },
  {
    alt: "Data Center",
    href: "/category/datacenter-product",
    image: "/assets/wix-main-pages/62da2d1609d705d50641.webp",
  },
  {
    alt: "TOUGH PDU",
    href: "/category/pdu",
    image: "/assets/wix-main-pages/c86443b5011458c6c1af.webp",
  },
  {
    alt: "TOUGH Wall Mount Cabinet",
    href: "/category/wall-mount-cabinet",
    image: "/assets/wix-main-pages/0bf873639b84eaf0833e.webp",
  },
  {
    alt: "TOUGH Server Rack",
    href: "/category/server-rack",
    image: "/assets/wix-main-pages/2bce5a7b138c558add03.webp",
  },
  {
    alt: "TOUGH Cables and Adapters",
    href: "/category/tough-cables-and-adapters",
    image: "/assets/wix-main-pages/146a1962c036ac1b8271.webp",
  },
  {
    alt: "TOUGH Rack Accessories",
    href: "/category/rack-accessories",
    image: "/assets/wix-main-pages/ef79649d60663c0557ae.webp",
  },
] as const;

export default function ProductCategoryOnePage() {
  return (
    <SimplePageShell active="Shop">
      <main className="product-category-landing">
        <section className="product-category-hero" aria-labelledby="product-category-title">
          <div className="product-category-hero-copy">
            <h1 id="product-category-title">Shop</h1>
            <p>
              Explore our comprehensive range of data center servers, business laptops, and
              essential networking accessories engineered to keep your infrastructure connected
              and secure.
            </p>
          </div>
        </section>

        <nav className="product-category-card-grid" aria-label="Shop product categories">
          {categories.map((category, index) => (
            <a
              aria-label={`Shop ${category.alt}`}
              className="product-category-card"
              href={category.href}
              key={category.alt}
            >
              <img
                alt={category.alt}
                fetchPriority={index === 0 ? "high" : undefined}
                loading={index < 4 ? "eager" : "lazy"}
                src={category.image}
              />
            </a>
          ))}
        </nav>
      </main>
    </SimplePageShell>
  );
}
