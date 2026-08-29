import { SimplePageShell } from "../../simple-page-shell";
import { ProductDetailView } from "../../product-detail-view";
import { shopCatalogBySlug } from "../../shop-catalog";
import { productStructuredData } from "../../seo-utils";
import { wixMetadata, wixProductContent } from "../../wix-migration";

const product = shopCatalogBySlug["hp-elitebook-8-g1i-14-ai-pc"];
const originalContent = wixProductContent[product.slug];
const structuredData = productStructuredData(product.slug, originalContent?.schemaDescription, originalContent?.brand);

export const metadata = wixMetadata(product.productHref);

export default function HpEliteBookProductPage() {
  return (
    <SimplePageShell active="Shop">
      {structuredData ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      ) : null}
      <ProductDetailView
        cartHref={`/cart-page?slug=${product.slug}`}
        descriptionHtml={originalContent?.shortDescriptionHtml}
        hasLaptopOptions
        image={product.image}
        images={product.galleryImages}
        infoSections={originalContent?.sections}
        options={product.options}
        price={product.price}
        stock={product.stock}
        title={product.title}
        variants={product.variants}
      />
    </SimplePageShell>
  );
}
