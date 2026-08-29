"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { getApiBase } from "./api-base";

export type RecentBlogPost = {
  image: string;
  slug: string;
  title: string;
};

type BlogPostExtrasProps = {
  postSlug: string;
  postTitle: string;
  recentPosts: RecentBlogPost[];
  url: string;
};

export function BlogPostExtras({ postSlug, postTitle, recentPosts, url }: BlogPostExtrasProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [commentState, setCommentState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(postTitle);

  function moveRecentPosts(direction: -1 | 1) {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollBy({ left: direction * Math.max(rail.clientWidth * 0.86, 280), behavior: "smooth" });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.location.hash = `post-${postSlug}`;
    }
  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = comment.trim();
    const visitorName = name.trim();
    const visitorEmail = email.trim();
    if (!body || !visitorName || !visitorEmail || !/^\S+@\S+\.\S+$/.test(visitorEmail)) {
      setCommentState("error");
      return;
    }

    setCommentState("sending");
    try {
      const response = await fetch(`${getApiBase()}/leads`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: visitorName,
          email: visitorEmail,
          source: "blog-comment",
          interest: `Comment on ${postTitle}`,
          message: body,
          metadata: { pagePath: `/post/${postSlug}` },
        }),
      });
      if (!response.ok) throw new Error("Comment submission failed");
      setComment("");
      setName("");
      setEmail("");
      setCommentOpen(false);
      setCommentState("sent");
    } catch {
      setCommentState("error");
    }
  }

  return (
    <section className="wix-blog-extras" id={`post-${postSlug}`}>
      <nav className="wix-blog-share" aria-label="Share this post">
        <a
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Share on Facebook"
        >
          f
        </a>
        <a
          className="share-x"
          href={`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Share on X"
        >
          X
        </a>
        <a
          className="share-linkedin"
          href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Share on LinkedIn"
        >
          in
        </a>
        <button type="button" onClick={copyLink} aria-label="Copy post link" title={copied ? "Copied" : "Copy link"}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9.5 14.5l5-5M7.4 16.6l-1 1a3 3 0 104.2 4.2l3.2-3.2a3 3 0 000-4.2M16.6 7.4l1-1a3 3 0 10-4.2-4.2l-3.2 3.2a3 3 0 000 4.2" />
          </svg>
          <span className="wix-blog-copy-status" aria-live="polite">{copied ? "Copied" : ""}</span>
        </button>
      </nav>

      <section className="wix-blog-recent" aria-labelledby={`recent-${postSlug}`}>
        <div className="wix-blog-recent-heading">
          <h2 id={`recent-${postSlug}`}>Recent Posts</h2>
          <a href="/explore">See All</a>
        </div>
        <div className="wix-blog-recent-carousel">
          <button
            className="wix-blog-carousel-arrow previous"
            type="button"
            onClick={() => moveRecentPosts(-1)}
            aria-label="Show previous recent posts"
          >
            &#8249;
          </button>
          <div className="wix-blog-recent-rail" ref={railRef}>
            {recentPosts.map((recent) => (
              <a className="wix-blog-recent-card" href={`/post/${recent.slug}`} key={recent.slug}>
                <img src={recent.image} alt="" />
                <h3>{recent.title}</h3>
              </a>
            ))}
          </div>
          <button
            className="wix-blog-carousel-arrow next"
            type="button"
            onClick={() => moveRecentPosts(1)}
            aria-label="Show next recent posts"
          >
            &#8250;
          </button>
        </div>
      </section>

      <section className="wix-blog-comments" aria-labelledby={`comments-${postSlug}`}>
        <h2 id={`comments-${postSlug}`}>Comments</h2>
        <form onSubmit={submitComment}>
          <textarea
            aria-label="Write a comment"
            placeholder="Write a comment..."
            value={comment}
            onFocus={() => setCommentOpen(true)}
            onChange={(event) => {
              setComment(event.target.value);
              if (commentState !== "idle") setCommentState("idle");
            }}
            required
          />
          {commentOpen ? (
            <div className="wix-blog-comment-details">
              <label>
                <span>Name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} required />
              </label>
              <label>
                <span>Email</span>
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
              </label>
              <button type="submit" disabled={commentState === "sending"}>
                {commentState === "sending" ? "Posting..." : "Post comment"}
              </button>
            </div>
          ) : null}
          {commentState === "sent" ? <p className="wix-blog-comment-success">Comment sent to the Datacom team for review.</p> : null}
          {commentState === "error" ? <p className="wix-blog-comment-error">Enter your comment, name, and a valid email address.</p> : null}
        </form>
      </section>
    </section>
  );
}
