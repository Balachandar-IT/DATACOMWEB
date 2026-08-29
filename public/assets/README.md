# Datacom self-hosted asset library

This folder is the single source for website-owned images, banners, video, fonts, icons, and animation artwork.

- `site-owned/`: explicitly reclaimed assets, arranged by page/category.
- `wix-main-pages/`: page banners and section artwork copied from the legacy site.
- `wix-migration/`: migrated page, product, and article media.
- `wix-videos/`: locally streamed page videos.
- `wix-fonts/`: locally served fonts.
- `vendor/explore/`: blog listing artwork.
- `vendor/`: local product-catalog media.
- `server-rack-cabinet/`: rack and data-center page media.
- `payments/`, `uploads/`, and named page groups: purpose-specific local media.

`asset-inventory.json` lists every asset with its category, size, and SHA-256 checksum. Rebuild it with `npm run assets:inventory` after adding or replacing media. Run `npm run assets:audit` to reject remote runtime image, video, font, CSS, or embedded-frame dependencies.
