import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogListingHeader } from "../../../blog-explore-header";
import { legacyPostBySlug } from "../../../legacy-content";
import { SimplePageShell } from "../../../simple-page-shell";
import {
  wixBlogCategories,
  wixMetadata,
  wixPostContent,
  wixPostDisplayImage,
} from "../../../wix-migration";

type BlogCategoryPageProps = {
  params?: { slug?: string };
};

export function generateStaticParams() {
  return Object.keys(wixBlogCategories).map((slug) => ({ slug }));
}

export function generateMetadata({ params }: BlogCategoryPageProps): Metadata {
  const slug = params?.slug;
  if (!slug || !wixBlogCategories[slug]) return {};
  return wixMetadata(`/explore/categories/${slug}`);
}

export default function BlogCategoryPage({ params }: BlogCategoryPageProps) {
  const slug = params?.slug;
  const category = slug ? wixBlogCategories[slug] : undefined;
  if (!slug || !category) notFound();

  const posts = category.postSlugs
    .map((postSlug) => ({
      content: wixPostContent[postSlug],
      post: legacyPostBySlug[postSlug],
      slug: postSlug,
    }))
    .filter((item) => item.post);

  return (
    <SimplePageShell active="Explore">
      <BlogListingHeader activeSlug={slug} />

      {posts.length > 0 ? (
        <section className="explore-post-grid wix-blog-category-grid" aria-label={`${category.title} posts`}>
          {posts.map(({ content, post, slug: postSlug }) => (
            <a className="explore-post-card" href={`/post/${postSlug}`} key={postSlug}>
              {wixPostDisplayImage(content) ? <img src={wixPostDisplayImage(content)} alt="" /> : null}
              <div className="explore-post-shade" />
              <div className="explore-post-content">
                <span>{category.title}</span>
                <h2>{content?.title || post.title}</h2>
              </div>
            </a>
          ))}
        </section>
      ) : (
        <section className="wix-blog-empty-state" aria-labelledby="blog-empty-state-title">
          <h2 id="blog-empty-state-title">Posts Coming Soon</h2>
          <p>Explore other categories in this blog or check back later.</p>
        </section>
      )}
    </SimplePageShell>
  );
}
