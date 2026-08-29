import { WixMainPage } from "../wix-main-page";
import { wixMetadata } from "../wix-migration";

export const metadata = wixMetadata("/home");

export default function LegacyHomePage() {
  return <WixMainPage path="/home" active="Home" />;
}
