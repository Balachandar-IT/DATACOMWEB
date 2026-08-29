import { createSign } from "node:crypto";

function readMetaContent(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const first = new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`, "i").exec(html);
  const second = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`, "i").exec(html);
  return (first?.[1] || second?.[1] || "").trim();
}

function readLink(html, rel) {
  const first = new RegExp(`<link[^>]+rel=["']${rel}["'][^>]+href=["']([^"']*)["'][^>]*>`, "i").exec(html);
  const second = new RegExp(`<link[^>]+href=["']([^"']*)["'][^>]+rel=["']${rel}["'][^>]*>`, "i").exec(html);
  return (first?.[1] || second?.[1] || "").trim();
}

function task(id, label, detail, status, group) {
  return { id, label, detail, status, group };
}

async function fetchText(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  const startedAt = performance.now();
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "DatacomOwnerDashboard/1.0" },
      redirect: "follow",
      signal: controller.signal,
    });
    return {
      body: await response.text(),
      elapsedMs: Math.round(performance.now() - startedAt),
      status: response.status,
      url: response.url,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function buildSeoAudit(db) {
  const configuredUrl = process.env.PUBLIC_SITE_URL || process.env.EMAIL_SITE_URL || process.env.CORS_ORIGIN;
  const siteUrl = String(configuredUrl || "http://127.0.0.1:3100").replace(/\/$/, "");
  const auditOrigin = String(
    process.env.SITE_AUDIT_ORIGIN_URL
      || `http://${process.env.FRONTEND_HOST || "127.0.0.1"}:${process.env.FRONTEND_PORT || "3100"}`,
  ).replace(/\/$/, "");
  const fetchSitePath = async (path) => {
    const publicResult = await fetchText(`${siteUrl}${path}`).catch((error) => ({ body: "", elapsedMs: 0, status: 0, url: `${siteUrl}${path}`, error: error instanceof Error ? error.message : "Request failed" }));
    if (publicResult.status || auditOrigin === siteUrl) return publicResult;
    const localResult = await fetchText(`${auditOrigin}${path}`).catch((error) => ({ body: "", elapsedMs: 0, status: 0, url: `${siteUrl}${path}`, error: error instanceof Error ? error.message : "Request failed" }));
    return { ...localResult, url: `${siteUrl}${path}` };
  };

  const [productAudit, homeResult, robotsResult, sitemapResult, llmsResult] = await Promise.all([
    db.query(
      `SELECT COUNT(*) FILTER (WHERE is_visible)::int AS visible,
              COUNT(*) FILTER (WHERE is_visible AND COALESCE(NULLIF(seo_title, ''), '') = '')::int AS missing_title,
              COUNT(*) FILTER (WHERE is_visible AND COALESCE(NULLIF(seo_description, ''), '') = '')::int AS missing_description,
              COUNT(*) FILTER (WHERE is_visible AND COALESCE(NULLIF(main_image_url, ''), '') = '')::int AS missing_image
       FROM products`,
    ),
    fetchSitePath("/"),
    fetchSitePath("/robots.txt"),
    fetchSitePath("/sitemap.xml"),
    fetchSitePath("/llms.txt"),
  ]);

  const html = homeResult.body || "";
  const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] || "").trim();
  const description = readMetaContent(html, "description");
  const canonical = readLink(html, "canonical");
  const language = (/<html[^>]+lang=["']([^"']+)["']/i.exec(html)?.[1] || "").trim();
  const h1Count = (html.match(/<h1\b/gi) || []).length;
  const images = html.match(/<img\b[^>]*>/gi) || [];
  const missingImageAlt = images.filter((image) => !/\balt=["'][^"']+["']/i.test(image)).length;
  const structuredDataCount = (html.match(/application\/ld\+json/gi) || []).length;
  const googleVerificationCount = (html.match(/google-site-verification/gi) || []).length;
  const sitemapUrls = (sitemapResult.body.match(/<loc>/gi) || []).length;
  const products = productAudit.rows[0] || {};
  const searchConsoleConfigured = Boolean(
    process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN
      || (process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_EMAIL && process.env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY),
  );

  const tasks = [
    task("site-live", "Website responds successfully", homeResult.status === 200 ? `HTTP 200 in ${homeResult.elapsedMs} ms` : `HTTP ${homeResult.status || "unavailable"}`, homeResult.status === 200 ? "complete" : "issue", "Technical SEO"),
    task("https", "HTTPS canonical website", siteUrl.startsWith("https://") ? siteUrl : "PUBLIC_SITE_URL is not HTTPS", siteUrl.startsWith("https://") ? "complete" : "issue", "Technical SEO"),
    task("title", "Homepage title", title ? `${title.length} characters: ${title}` : "No title was found", title.length >= 10 && title.length <= 60 ? "complete" : "recommendation", "On-page SEO"),
    task("description", "Homepage meta description", description ? `${description.length} characters` : "No meta description was found", description.length >= 50 && description.length <= 160 ? "complete" : "recommendation", "On-page SEO"),
    task("canonical", "Canonical URL", canonical || "No canonical link was found", canonical ? "complete" : "issue", "Technical SEO"),
    task("language", "Page language", language || "No html lang attribute was found", language ? "complete" : "issue", "Accessibility"),
    task("heading", "Single primary heading", `${h1Count} H1 heading${h1Count === 1 ? "" : "s"} detected`, h1Count === 1 ? "complete" : "recommendation", "On-page SEO"),
    task("image-alt", "Image text alternatives", missingImageAlt === 0 ? `${images.length} rendered images include alt text` : `${missingImageAlt} of ${images.length} rendered images need alt text`, missingImageAlt === 0 ? "complete" : "issue", "Accessibility"),
    task("structured-data", "Structured data", structuredDataCount ? `${structuredDataCount} JSON-LD block${structuredDataCount === 1 ? "" : "s"} detected` : "No JSON-LD structured data was found", structuredDataCount ? "complete" : "recommendation", "Structured data"),
    task("robots", "robots.txt available", robotsResult.status === 200 ? "robots.txt is reachable" : `HTTP ${robotsResult.status || "unavailable"}`, robotsResult.status === 200 ? "complete" : "issue", "Crawling"),
    task("sitemap", "XML sitemap available", sitemapResult.status === 200 ? `${sitemapUrls} URLs listed` : `HTTP ${sitemapResult.status || "unavailable"}`, sitemapResult.status === 200 && sitemapUrls > 0 ? "complete" : "issue", "Crawling"),
    task("google-verification", "Google site verification", googleVerificationCount ? `${googleVerificationCount} verification tag${googleVerificationCount === 1 ? "" : "s"} detected` : "No Google verification tag was detected", googleVerificationCount ? "complete" : "recommendation", "Search Console"),
    task("search-console", "Google Search Console reporting", searchConsoleConfigured ? "API credentials are configured" : "Connect read-only Search Console credentials to show clicks, impressions and queries", searchConsoleConfigured ? "complete" : "recommendation", "Search Console"),
    task("product-seo-title", "Visible product SEO titles", Number(products.missing_title || 0) === 0 ? `${Number(products.visible || 0)} visible products covered` : `${Number(products.missing_title || 0)} visible products are missing an SEO title`, Number(products.missing_title || 0) === 0 ? "complete" : "issue", "Catalog SEO"),
    task("product-seo-description", "Visible product SEO descriptions", Number(products.missing_description || 0) === 0 ? `${Number(products.visible || 0)} visible products covered` : `${Number(products.missing_description || 0)} visible products are missing an SEO description`, Number(products.missing_description || 0) === 0 ? "complete" : "issue", "Catalog SEO"),
    task("product-images", "Visible product images", Number(products.missing_image || 0) === 0 ? `${Number(products.visible || 0)} visible products covered` : `${Number(products.missing_image || 0)} visible products are missing a primary image`, Number(products.missing_image || 0) === 0 ? "complete" : "issue", "Catalog SEO"),
    task("llms", "AI crawler information file", llmsResult.status === 200 ? "llms.txt is reachable" : "Optional: publish llms.txt for AI systems", llmsResult.status === 200 ? "complete" : "recommendation", "GEO"),
  ];

  const completed = tasks.filter((item) => item.status === "complete").length;
  return {
    checkedAt: new Date().toISOString(),
    site: {
      canonical,
      description,
      elapsedMs: Number(homeResult.elapsedMs || 0),
      language,
      status: Number(homeResult.status || 0),
      title,
      url: siteUrl,
    },
    resources: {
      llms: { status: Number(llmsResult.status || 0), url: llmsResult.url },
      robots: { status: Number(robotsResult.status || 0), url: robotsResult.url },
      sitemap: { status: Number(sitemapResult.status || 0), url: sitemapResult.url, urls: sitemapUrls },
    },
    products: {
      visible: Number(products.visible || 0),
      missingTitle: Number(products.missing_title || 0),
      missingDescription: Number(products.missing_description || 0),
      missingImage: Number(products.missing_image || 0),
    },
    score: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
    tasks,
  };
}

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function googleAccessToken() {
  if (process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN) return process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN;
  const email = process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_EMAIL;
  const privateKey = String(process.env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  if (!email || !privateKey) return null;

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
    iss: email,
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
  }));
  const unsigned = `${header}.${claims}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(privateKey, "base64url")}`;
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      assertion,
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    }),
  });
  const tokenPayload = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenPayload.access_token) throw new Error(tokenPayload.error_description || tokenPayload.error || "Google authorization failed");
  return tokenPayload.access_token;
}

function isoDate(daysAgo) {
  const date = new Date(Date.now() - daysAgo * 86400000);
  return date.toISOString().slice(0, 10);
}

export async function getSearchConsoleReport(requestedDays) {
  const days = [7, 30, 90].includes(Number(requestedDays)) ? Number(requestedDays) : 30;
  const siteUrl = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL || process.env.PUBLIC_SITE_URL;
  const configured = Boolean(
    siteUrl && (process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN
      || (process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_EMAIL && process.env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY)),
  );
  if (!configured) {
    return {
      configured: false,
      connected: false,
      missing: [
        ...(!siteUrl ? ["GOOGLE_SEARCH_CONSOLE_SITE_URL"] : []),
        ...(!process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN
          && !(process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_EMAIL && process.env.GOOGLE_SEARCH_CONSOLE_PRIVATE_KEY)
          ? ["Google read-only credentials"] : []),
      ],
      rangeDays: days,
      rows: { dates: [], pages: [], queries: [] },
      totals: null,
    };
  }

  try {
    const token = await googleAccessToken();
    const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
    const query = async (dimensions, rowLimit) => {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          startDate: isoDate(days + 2),
          endDate: isoDate(2),
          dimensions,
          rowLimit,
          type: "web",
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "Search Console request failed");
      return payload.rows || [];
    };
    const [dates, queries, pages] = await Promise.all([
      query(["date"], 1000),
      query(["query"], 25),
      query(["page"], 25),
    ]);
    const mapRows = (rows) => rows.map((row) => ({
      key: row.keys?.[0] || "Unknown",
      clicks: Number(row.clicks || 0),
      impressions: Number(row.impressions || 0),
      ctr: Number(row.ctr || 0),
      position: Number(row.position || 0),
    }));
    const mappedDates = mapRows(dates);
    return {
      configured: true,
      connected: true,
      rangeDays: days,
      rows: { dates: mappedDates, pages: mapRows(pages), queries: mapRows(queries) },
      siteUrl,
      totals: {
        clicks: mappedDates.reduce((sum, row) => sum + row.clicks, 0),
        impressions: mappedDates.reduce((sum, row) => sum + row.impressions, 0),
      },
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      error: error instanceof Error ? error.message : "Search Console request failed",
      rangeDays: days,
      rows: { dates: [], pages: [], queries: [] },
      totals: null,
    };
  }
}
