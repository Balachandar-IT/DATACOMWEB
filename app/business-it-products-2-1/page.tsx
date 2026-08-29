import { WixMainPage } from "../wix-main-page";
import { wixMetadata } from "../wix-migration";

export const metadata = wixMetadata("/business-it-products-2-1");

export default function DataCenterProductsPage() {
  return <WixMainPage path="/business-it-products-2-1" active="Data Center Products" />;
}
