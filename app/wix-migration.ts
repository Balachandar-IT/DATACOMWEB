import type { Metadata } from "next";
import migrationData from "./wix-migration-data.json";
import { absoluteUrl } from "./seo-utils";

export type WixProductSection = {
  html: string;
  title: string;
};

export type WixProductContent = {
  brand: string;
  schemaDescription: string;
  sections: WixProductSection[];
  shortDescriptionHtml: string;
};

export type WixPostContent = {
  articleHtml: string;
  author: string;
  dateModified: string;
  datePublished: string;
  heroImage: string;
  title: string;
};

type WixSeoEntry = {
  description: string;
  h1: string[];
  title: string;
};

type WixCategoryContent = {
  productSlugs: string[];
  title: string;
};

type WixBlogCategoryContent = {
  postSlugs: string[];
  title: string;
};

export type WixMainPageBlock =
  | { type: "h1" | "h2" | "h3" | "h4" | "p" | "li"; text: string }
  | { type: "link"; text: string; href: string }
  | {
      type: "image";
      src: string;
      alt: string;
      href: string;
      width: string;
      height: string;
    };

export type WixMainPageSection = {
  blocks: WixMainPageBlock[];
  id: string;
  imageCount: number;
  wordCount: number;
};

export type WixMainPageContent = {
  sections: WixMainPageSection[];
  sourceImageCount: number;
  sourceWordCount: number;
};

const data = migrationData as {
  blogCategories: Record<string, WixBlogCategoryContent>;
  categories: Record<string, WixCategoryContent>;
  mainPages: Record<string, WixMainPageContent>;
  posts: Record<string, WixPostContent>;
  products: Record<string, WixProductContent>;
  seo: Record<string, WixSeoEntry>;
};

export const wixBlogCategories = data.blogCategories;
export const wixCategoryContent = data.categories;
export const wixMainPages = data.mainPages;
export const wixPostContent = data.posts;
export const wixProductContent = data.products;
export const wixSeo = data.seo;

export function wixPostDisplayImage(post?: WixPostContent) {
  if (!post) return "";
  if (post.heroImage) return post.heroImage;
  return post.articleHtml.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1] || "";
}

export function wixMetadata(path: string, type: "article" | "website" = "website"): Metadata {
  const seo = wixSeo[path];
  const title = seo?.title || "Datacom Enterprise Pte Ltd";
  const description = seo?.description || "Datacom Enterprise products and IT solutions in Singapore.";
  const url = absoluteUrl(path);

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      type,
      url,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}
