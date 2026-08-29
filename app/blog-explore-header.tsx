type BlogExploreNavigationProps = {
  activeSlug?: string;
  variant?: "listing" | "post";
};

const mainCategories = [
  { slug: "business-products-solution", title: "Business Products Solution" },
  { slug: "data-center-products-solutions", title: "Data Center Products Solutions" },
] as const;

const moreCategories = [
  { slug: "new-products", title: "New Products" },
  { slug: "server-security", title: "Server Security" },
  { slug: "datacom-service", title: "Datacom Service" },
] as const;

export function BlogExploreNavigation({
  activeSlug,
  variant = "listing",
}: BlogExploreNavigationProps) {
  const directCategories = variant === "post"
    ? [...mainCategories, moreCategories[0]]
    : mainCategories;
  const dropdownCategories = variant === "post" ? moreCategories.slice(1) : moreCategories;
  const dropdownIsActive = dropdownCategories.some((category) => category.slug === activeSlug);

  return (
    <div className={`explore-filters blog-explore-filters blog-explore-filters-${variant}`}>
      <nav className="explore-tabs" aria-label="Explore categories">
        <a className={!activeSlug ? "active" : ""} href="/explore">All Posts</a>
        {directCategories.map((category) => (
          <a
            className={activeSlug === category.slug ? "active" : ""}
            href={`/explore/categories/${category.slug}`}
            key={category.slug}
          >
            {category.title}
          </a>
        ))}
        <div className="explore-more">
          <button className={dropdownIsActive ? "active" : ""} type="button" aria-haspopup="true">
            More
          </button>
          <div>
            {dropdownCategories.map((category) => (
              <a
                className={activeSlug === category.slug ? "active" : ""}
                href={`/explore/categories/${category.slug}`}
                key={category.slug}
              >
                {category.title}
              </a>
            ))}
          </div>
        </div>
      </nav>

      <label className="explore-search">
        <span className="explore-search-icon" aria-hidden="true" />
        <span>Search</span>
        <input aria-label="Search posts" type="search" />
        <span className="explore-search-close" aria-hidden="true">&times;</span>
      </label>
    </div>
  );
}

export function BlogListingHeader({ activeSlug }: { activeSlug?: string }) {
  return (
    <>
      <section className="explore-hero blog-explore-listing-hero">
        <span className="pill-label">Insights &amp; Updates</span>
        <h1>Stay informed with the latest IT trends, tips, and company updates.</h1>
      </section>
      <BlogExploreNavigation activeSlug={activeSlug} />
    </>
  );
}

export function BlogPostExploreHeader() {
  return (
    <section className="wix-blog-post-context" aria-label="Blog navigation">
      <div className="wix-blog-post-context-heading">
        <nav className="wix-blog-breadcrumb" aria-label="Breadcrumb">
          <a href="/">Home</a><span>/</span><a href="/explore">Explore</a>
        </nav>
        <span className="wix-blog-label">Blog</span>
        <p className="wix-blog-context-title">Explore</p>
      </div>
      <BlogExploreNavigation variant="post" />
    </section>
  );
}
