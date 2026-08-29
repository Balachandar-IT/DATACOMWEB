import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogPostExploreHeader } from "../../blog-explore-header";
import { BlogPostExtras } from "../../blog-post-extras";
import { allExplorePosts } from "../../explore/explore-content";
import { legacyPostBySlug, legacyPosts } from "../../legacy-content";
import { absoluteUrl } from "../../seo-utils";
import { SimplePageShell } from "../../simple-page-shell";
import { wixMetadata, wixPostContent, wixSeo } from "../../wix-migration";

type BlogPostPageProps = {
  params?: {
    slug?: string;
  };
};

export function generateStaticParams() {
  return legacyPosts.map((post) => ({ slug: post.slug }));
}

export function generateMetadata({ params }: BlogPostPageProps): Metadata {
  const post = params?.slug ? legacyPostBySlug[params.slug] : undefined;
  if (!post) return {};

  const metadata = wixMetadata(`/post/${post.slug}`, "article");
  const original = wixPostContent[post.slug];
  const image = original?.heroImage ? absoluteUrl(original.heroImage) : undefined;

  return {
    ...metadata,
    openGraph: {
      ...metadata.openGraph,
      type: "article",
      images: image ? [{ url: image }] : undefined,
      publishedTime: original?.datePublished || undefined,
      modifiedTime: original?.dateModified || undefined,
    },
    twitter: {
      ...metadata.twitter,
      images: image ? [image] : undefined,
    },
  };
}

function articleReadingMinutes(html: string) {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|quot|#39|rsquo|ldquo|rdquo);/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return Math.max(1, Math.ceil((text ? text.split(" ").length : 0) / 260));
}

function enhanceBlogTables(html: string) {
  let tableIndex = 0;

  return html.replace(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi, (_table, attributes, body) => {
    tableIndex += 1;
    const accessibleBody = body.replace(
      /<tr\b([^>]*)>([\s\S]*?)<\/tr>/i,
      (_row: string, rowAttributes: string, cells: string) => {
        const headerCells = cells
          .replace(/<td\b([^>]*)>/gi, '<th$1 scope="col">')
          .replace(/<\/td>/gi, "</th>");

        return `<tr${rowAttributes}>${headerCells}</tr>`;
      },
    );

    return `<div class="wix-blog-table-wrap" role="region" aria-label="Article data table ${tableIndex}" tabindex="0"><table${attributes}>${accessibleBody}</table></div>`;
  });
}

const cableManagementGalleryImages = {
  Before: "/assets/site-owned/blog/cable-management/before-cable-management.jpg",
  After: "/assets/site-owned/blog/cable-management/after-cable-management.jpg",
  "Datacom B": "/assets/site-owned/blog/cable-management/datacom-cable-installation.jpeg",
  "Dcom-3": "/assets/vendor/ab07e4-b09f97a0511445cfa5bfdce6091f83a7-mv2-e8f0ac53a24a.avif",
} as const;

function enhanceBlogMedia(html: string, slug: string) {
  let enhancedHtml = html;

  if (slug === "the-importance-of-effective-cable-management-in-modern-network-performance") {
    for (const [caption, image] of Object.entries(cableManagementGalleryImages)) {
      enhancedHtml = enhancedHtml.replace(
        `<li><figure><figcaption>${caption}</figcaption></figure></li>`,
        `<li><figure><img src="${image}" alt="${caption}" loading="lazy"><figcaption>${caption}</figcaption></figure></li>`,
      );
    }
  }

  return enhancedHtml.replace(
    /<ul>(?=\s*<li>\s*<figure\b)/gi,
    '<ul class="wix-blog-media-gallery">',
  );
}

export default function LegacyBlogPostPage({ params }: BlogPostPageProps) {
  const post = params?.slug ? legacyPostBySlug[params.slug] : undefined;
  if (!post) notFound();
  const original = wixPostContent[post.slug];
  const path = `/post/${post.slug}`;
  const seo = wixSeo[path];
  const published = original?.datePublished ? new Date(original.datePublished) : null;
  const modified = original?.dateModified ? new Date(original.dateModified) : null;
  const articleHtml = original?.articleHtml
    ? enhanceBlogMedia(enhanceBlogTables(original.articleHtml), post.slug)
    : "";
  const readingMinutes = articleReadingMinutes(original?.articleHtml || post.description);
  const articleContainsHero = Boolean(
    original?.heroImage && original.articleHtml?.includes(original.heroImage),
  );
  const recentPosts = allExplorePosts
    .filter((item) => item.slug !== post.slug)
    .map(({ image, slug, title }) => ({ image, slug, title }));
  const blogSchema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: original?.title || post.title,
    description: seo?.description || post.description,
    image: original?.heroImage ? [absoluteUrl(original.heroImage)] : undefined,
    datePublished: original?.datePublished || undefined,
    dateModified: original?.dateModified || undefined,
    author: {
      "@type": "Organization",
      name: "Datacom Enterprise Pte Ltd",
    },
    publisher: {
      "@type": "Organization",
      name: "Datacom Enterprise Pte Ltd",
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl("/assets/datacom-logo.png"),
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": absoluteUrl(path),
    },
  };

  return (
    <SimplePageShell active="Explore">
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(blogSchema).replace(/</g, "\\u003c") }}
        />
        <BlogPostExploreHeader />
        <article className="legacy-article wix-blog-article">
          <header>
            <p className="wix-blog-byline">
              {published ? <time dateTime={original.datePublished}>{published.toLocaleDateString("en-US", { day: "numeric", month: "short" })}</time> : null}
              <span>{`${readingMinutes} min read`}</span>
              {modified && modified.getTime() !== published?.getTime() ? <span>Updated {modified.toLocaleDateString("en-US", { day: "numeric", month: "short" })}</span> : null}
            </p>
            <h1>{original?.title || post.title}</h1>
          </header>

          {original?.heroImage && !articleContainsHero ? (
            <img className="wix-blog-hero" src={original.heroImage} alt={`${original.title || post.title} article cover`} />
          ) : null}

          {articleHtml ? (
            <section className="wix-blog-body" dangerouslySetInnerHTML={{ __html: articleHtml }} />
          ) : <p>{post.description}</p>}
        </article>

        <BlogPostExtras
          postSlug={post.slug}
          postTitle={original?.title || post.title}
          recentPosts={recentPosts}
          url={absoluteUrl(`/post/${post.slug}`)}
        />
      </>
    </SimplePageShell>
  );
}
