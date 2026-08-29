import { WixMainPage } from "../wix-main-page";
import { wixMetadata } from "../wix-migration";

export const metadata = wixMetadata("/dell-products");

export default function DellProductsPage() {
  return <WixMainPage path="/dell-products" active="Business IT Products" />;
}
