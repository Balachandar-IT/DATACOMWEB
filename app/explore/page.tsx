import { ExploreContent } from "./explore-content";
import { wixMetadata } from "../wix-migration";

export const metadata = wixMetadata("/explore");

export default function ExplorePage() {
  return <ExploreContent page={1} />;
}
