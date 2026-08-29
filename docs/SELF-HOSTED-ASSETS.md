# Self-hosted website assets

DatacomWeb serves its visual experience from `public/assets`. Production pages do not depend on Wix, Parastorage, Google Maps embeds, remote font hosts, remote image CDNs, or remote video CDNs.

## What is stored locally

- Brand logos, icons, favicons, and payment artwork
- Home and product-page banners
- Product catalog images
- Blog listing, hero, and article images
- Services, data-center, rack, and promotion artwork
- Wix-migrated page snapshots and their local CSS
- Custom fonts in WOFF2 format
- Page background and embedded MP4 videos
- Carousel artwork and animation sprites

The machine-readable catalog is `public/assets/asset-inventory.json`. Every record has a category, media type, byte size, public path, and SHA-256 checksum.

## GitHub storage

All assets are inside the repository tree and are eligible to be committed. MP4 files use Git LFS through `.gitattributes`, including the large home-page video that exceeds GitHub's normal per-file limit. A machine cloning the repository must have Git LFS installed and run the normal LFS pull as part of deployment.

Outbound links such as LinkedIn, WhatsApp, or an optional “Open directions” action are navigation only. They do not load third-party visual assets into Datacom pages. WhatsApp, email, and payment services remain external integrations by definition; the website UI and media remain self-hosted.

## Maintenance

1. Put new media below `public/assets` in the closest category folder.
2. Reference it with a root-relative `/assets/...` URL.
3. Run `npm run assets:prepare`.
4. Build and test before deployment.
