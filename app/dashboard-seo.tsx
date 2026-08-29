"use client";

import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { getApiBase } from "./api-base";

type SeoTask = { id: string; label: string; detail: string; status: "complete" | "issue" | "recommendation"; group: string };
type SeoAudit = {
  checkedAt: string;
  score: number;
  site: { canonical: string; description: string; elapsedMs: number; language: string; status: number; title: string; url: string };
  resources: { llms: { status: number; url: string }; robots: { status: number; url: string }; sitemap: { status: number; url: string; urls: number } };
  products: { visible: number; missingTitle: number; missingDescription: number; missingImage: number };
  tasks: SeoTask[];
};
type SearchRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
type SearchConsoleReport = {
  configured: boolean;
  connected: boolean;
  error?: string;
  missing?: string[];
  rangeDays: number;
  siteUrl?: string;
  totals: { clicks: number; impressions: number } | null;
  rows: { dates: SearchRow[]; pages: SearchRow[]; queries: SearchRow[] };
};
type AiTrafficRow = { label: string; category: string; sessions: number; visitors: number };
type SeoTab = "overview" | "search" | "site-health" | "geo";

function date(value: string) {
  if (!value) return "Not checked";
  return new Intl.DateTimeFormat("en-SG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function number(value: number) {
  return new Intl.NumberFormat("en-SG").format(Number(value || 0));
}

function TaskList({ tasks }: { tasks: SeoTask[] }) {
  if (!tasks.length) return <div className="seo-empty">No tasks in this category.</div>;
  return <div className="seo-task-list">{tasks.map((task) => <article key={task.id}><span className={`seo-task-icon ${task.status}`} aria-hidden="true">{task.status === "complete" ? "✓" : task.status === "issue" ? "!" : "i"}</span><div><strong>{task.label}</strong><span>{task.detail}</span><small>{task.group}</small></div><em className={task.status}>{task.status === "complete" ? "Complete" : task.status === "issue" ? "Needs action" : "Recommendation"}</em></article>)}</div>;
}

function SearchTable({ rows, label }: { rows: SearchRow[]; label: string }) {
  if (!rows.length) return <div className="seo-empty">No {label.toLowerCase()} data was returned for this period.</div>;
  return <div className="seo-search-table"><div><span>{label}</span><span>Clicks</span><span>Impressions</span><span>CTR</span><span>Position</span></div>{rows.map((row) => <div key={row.key}><strong>{row.key}</strong><span>{number(row.clicks)}</span><span>{number(row.impressions)}</span><span>{(row.ctr * 100).toFixed(1)}%</span><span>{row.position.toFixed(1)}</span></div>)}</div>;
}

export function DashboardSeo() {
  const [tab, setTab] = useState<SeoTab>("overview");
  const [days, setDays] = useState(30);
  const [filter, setFilter] = useState<"all" | SeoTask["status"]>("all");
  const [audit, setAudit] = useState<SeoAudit | null>(null);
  const [search, setSearch] = useState<SearchConsoleReport | null>(null);
  const [aiTraffic, setAiTraffic] = useState<AiTrafficRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const [auditResponse, searchResponse, analyticsResponse] = await Promise.all([
          fetch(`${getApiBase()}/admin/seo-audit`, { cache: "no-store", credentials: "include" }),
          fetch(`${getApiBase()}/admin/search-console?days=${days}`, { cache: "no-store", credentials: "include" }),
          fetch(`${getApiBase()}/analytics/report?days=${days}`, { cache: "no-store", credentials: "include" }),
        ]);
        if (!auditResponse.ok || !searchResponse.ok || !analyticsResponse.ok) throw new Error("SEO reporting API is unavailable");
        const [auditPayload, searchPayload, analyticsPayload] = await Promise.all([auditResponse.json(), searchResponse.json(), analyticsResponse.json()]);
        if (mounted) {
          setAudit(auditPayload as SeoAudit);
          setSearch(searchPayload as SearchConsoleReport);
          setAiTraffic(((analyticsPayload as { trafficSources?: AiTrafficRow[] }).trafficSources || []).filter((row) => row.category === "AI platforms"));
          setState("ready");
        }
      } catch { if (mounted) setState("error"); }
    }
    load();
    return () => { mounted = false; };
  }, [days]);

  const counts = useMemo(() => ({
    complete: audit?.tasks.filter((task) => task.status === "complete").length || 0,
    issue: audit?.tasks.filter((task) => task.status === "issue").length || 0,
    recommendation: audit?.tasks.filter((task) => task.status === "recommendation").length || 0,
  }), [audit]);
  const filteredTasks = audit?.tasks.filter((task) => filter === "all" || task.status === filter) || [];

  return (
    <section className="seo-workspace">
      <header className="seo-header"><div><span className="owner-kicker">Search visibility and site quality</span><h2>SEO & GEO</h2><p>Live technical checks, catalog coverage, Search Console reporting and AI referral visibility.</p></div><label><span>Reporting period</span><select value={days} onChange={(event) => { setState("loading"); setDays(Number(event.target.value)); }}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label></header>
      <nav className="analytics-tabs" aria-label="SEO reports">{(["overview", "search", "site-health", "geo"] as SeoTab[]).map((item) => <button type="button" className={tab === item ? "active" : ""} key={item} onClick={() => setTab(item)}>{item === "search" ? "Google Search" : item === "site-health" ? "Site health" : item === "geo" ? "AI / GEO" : "Overview"}</button>)}</nav>
      {state === "loading" ? <div className="analytics-loading">Checking the live website and reporting connections…</div> : null}
      {state === "error" ? <div className="analytics-error">SEO checks could not reach the website or database. Try again after the backend reconnects.</div> : null}

      {state === "ready" && audit && tab === "overview" ? <>
        <article className="seo-score-panel"><div className="seo-score-ring" style={{ "--seo-score": `${audit.score * 3.6}deg` } as CSSProperties}><span><strong>{audit.score}%</strong><small>setup coverage</small></span></div><div><span className="owner-kicker">SEO setup checklist</span><h3>{counts.issue ? `${counts.issue} issue${counts.issue === 1 ? "" : "s"} need attention` : "No critical setup issue detected"}</h3><p>The score is calculated only from checks that ran against the live site and PostgreSQL catalog.</p><small>Last checked {date(audit.checkedAt)}</small></div><div className="seo-counts"><button type="button" onClick={() => { setFilter("issue"); setTab("site-health"); }}><strong>{counts.issue}</strong><span>Issues</span></button><button type="button" onClick={() => { setFilter("recommendation"); setTab("site-health"); }}><strong>{counts.recommendation}</strong><span>Recommendations</span></button><button type="button" onClick={() => { setFilter("complete"); setTab("site-health"); }}><strong>{counts.complete}</strong><span>Completed</span></button></div></article>
        <div className="seo-grid two"><article className="seo-panel"><div className="seo-panel-head"><div><span>Website overview</span><h3>{audit.site.status === 200 ? "Site is live" : "Site needs attention"}</h3></div><em className={audit.site.status === 200 ? "complete" : "issue"}>HTTP {audit.site.status || "—"}</em></div><dl className="seo-detail-list"><div><dt>Website</dt><dd><a href={audit.site.url} target="_blank" rel="noreferrer">{audit.site.url}</a></dd></div><div><dt>Response</dt><dd>{audit.site.elapsedMs ? `${audit.site.elapsedMs} ms` : "Unavailable"}</dd></div><div><dt>Page title</dt><dd>{audit.site.title || "Missing"}</dd></div><div><dt>Canonical</dt><dd>{audit.site.canonical || "Missing"}</dd></div><div><dt>Language</dt><dd>{audit.site.language || "Missing"}</dd></div></dl></article><article className="seo-panel"><div className="seo-panel-head"><div><span>Google Search Console</span><h3>{search?.connected ? "Connected" : "Not connected"}</h3></div><em className={search?.connected ? "complete" : "recommendation"}>{search?.connected ? "Live data" : "Setup needed"}</em></div>{search?.connected && search.totals ? <div className="seo-search-totals"><div><span>Clicks</span><strong>{number(search.totals.clicks)}</strong></div><div><span>Impressions</span><strong>{number(search.totals.impressions)}</strong></div></div> : <div className="seo-connection-note"><strong>No Google values are being guessed</strong><p>Connect read-only Search Console credentials to show verified clicks, impressions, queries and pages.</p>{search?.error ? <small>{search.error}</small> : null}</div>}</article></div>
        <div className="seo-grid three"><article className="seo-panel"><div className="seo-panel-head"><div><span>Crawling</span><h3>Search engine files</h3></div></div><div className="seo-resource-list"><a href={audit.resources.robots.url} target="_blank" rel="noreferrer"><span>robots.txt</span><strong className={audit.resources.robots.status === 200 ? "ok" : "bad"}>{audit.resources.robots.status || "—"}</strong></a><a href={audit.resources.sitemap.url} target="_blank" rel="noreferrer"><span>sitemap.xml</span><strong className={audit.resources.sitemap.status === 200 ? "ok" : "bad"}>{audit.resources.sitemap.urls} URLs</strong></a><a href={audit.resources.llms.url} target="_blank" rel="noreferrer"><span>llms.txt</span><strong className={audit.resources.llms.status === 200 ? "ok" : "neutral"}>{audit.resources.llms.status === 200 ? "Available" : "Optional"}</strong></a></div></article><article className="seo-panel"><div className="seo-panel-head"><div><span>Catalog SEO</span><h3>{audit.products.visible} visible products</h3></div></div><dl className="seo-detail-list"><div><dt>Missing SEO titles</dt><dd>{audit.products.missingTitle}</dd></div><div><dt>Missing descriptions</dt><dd>{audit.products.missingDescription}</dd></div><div><dt>Missing images</dt><dd>{audit.products.missingImage}</dd></div></dl></article><article className="seo-panel"><div className="seo-panel-head"><div><span>AI discovery</span><h3>Measured referrals</h3></div></div>{aiTraffic.length ? <div className="seo-ai-list">{aiTraffic.map((row) => <div key={row.label}><span>{row.label}</span><strong>{row.sessions} sessions</strong></div>)}</div> : <div className="seo-empty">No AI-platform referral was measured in this period.</div>}</article></div>
        <article className="seo-panel"><div className="seo-panel-head"><div><span>Priority checklist</span><h3>Current issues and recommendations</h3></div><button type="button" onClick={() => setTab("site-health")}>View all checks</button></div><TaskList tasks={audit.tasks.filter((task) => task.status !== "complete").slice(0, 6)} /></article>
      </> : null}

      {state === "ready" && search && tab === "search" ? <>
        <div className="seo-search-hero"><div><span className="owner-kicker">Google Search Console</span><h2>Site performance on Google</h2><p>Google-verified clicks, impressions, CTR and average position only.</p></div><em className={search.connected ? "complete" : "recommendation"}>{search.connected ? "Connected" : "Not connected"}</em></div>
        {search.connected && search.totals ? <><div className="analytics-metrics-grid"><article className="analytics-metric-card"><span>Clicks</span><div><strong>{number(search.totals.clicks)}</strong></div><small>Visitors sent from Google Search</small></article><article className="analytics-metric-card"><span>Impressions</span><div><strong>{number(search.totals.impressions)}</strong></div><small>Times a Datacom result was shown</small></article><article className="analytics-metric-card"><span>Tracked queries</span><div><strong>{search.rows.queries.length}</strong></div><small>Top rows returned by Google</small></article><article className="analytics-metric-card"><span>Tracked pages</span><div><strong>{search.rows.pages.length}</strong></div><small>Top rows returned by Google</small></article></div><div className="seo-grid two"><article className="seo-panel"><div className="seo-panel-head"><div><span>Queries</span><h3>Google searches</h3></div></div><SearchTable rows={search.rows.queries} label="Query" /></article><article className="seo-panel"><div className="seo-panel-head"><div><span>Pages</span><h3>Landing pages from Google</h3></div></div><SearchTable rows={search.rows.pages} label="Page" /></article></div></> : <article className="seo-connect-panel"><span aria-hidden="true">G</span><div><h3>Connect Google Search Console read-only reporting</h3><p>The website already contains Google verification tags, but API authorization is separate. Add a Google service account to the Search Console property, then save its email, private key and property URL in the office server environment.</p>{search.error ? <strong>{search.error}</strong> : null}<small>Until that is connected, this dashboard intentionally shows no clicks, impressions or keyword values.</small></div></article>}
      </> : null}

      {state === "ready" && audit && tab === "site-health" ? <>
        <div className="seo-filter-bar"><div><strong>Site health checks</strong><span>{audit.tasks.length} checks · last run {date(audit.checkedAt)}</span></div><div>{(["all", "issue", "recommendation", "complete"] as const).map((item) => <button type="button" className={filter === item ? "active" : ""} key={item} onClick={() => setFilter(item)}>{item === "all" ? "All" : item === "issue" ? `Issues (${counts.issue})` : item === "recommendation" ? `Recommendations (${counts.recommendation})` : `Completed (${counts.complete})`}</button>)}</div></div><TaskList tasks={filteredTasks} />
      </> : null}

      {state === "ready" && audit && tab === "geo" ? <>
        <div className="seo-search-hero"><div><span className="owner-kicker">Generative Engine Optimization</span><h2>AI visibility from evidence</h2><p>Track AI-platform referrals and technical access without inventing “AI query” counts that no provider supplied.</p></div><em className="complete">Tracking active</em></div>
        <div className="seo-grid two"><article className="seo-panel"><div className="seo-panel-head"><div><span>AI platform referrals</span><h3>Measured sessions</h3></div></div>{aiTraffic.length ? <div className="seo-search-table"><div><span>Platform</span><span>Sessions</span><span>Visitors</span></div>{aiTraffic.map((row) => <div key={row.label}><strong>{row.label}</strong><span>{row.sessions}</span><span>{row.visitors}</span></div>)}</div> : <div className="seo-empty">No ChatGPT, Gemini, Perplexity, Claude or Copilot referral was measured in this period.</div>}</article><article className="seo-panel"><div className="seo-panel-head"><div><span>AI crawler readiness</span><h3>GEO technical signals</h3></div></div><TaskList tasks={audit.tasks.filter((task) => ["GEO", "Structured data", "Crawling"].includes(task.group))} /></article></div>
        <article className="seo-panel geo-principles"><div className="seo-panel-head"><div><span>Content readiness</span><h3>What this dashboard can verify</h3></div></div><div><span><strong>Structured data</strong>Machine-readable organization and product context.</span><span><strong>Crawl controls</strong>robots.txt and sitemap availability.</span><span><strong>Clear metadata</strong>Titles, descriptions, canonical URLs and page language.</span><span><strong>Real referrals</strong>Sessions whose referrer is a known AI platform.</span></div></article>
      </> : null}
    </section>
  );
}
