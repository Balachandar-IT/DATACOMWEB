"use client";

import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from "react";
import { getApiBase } from "./api-base";

type NumberRow = { label: string; count: number };
type AnalyticsMetrics = {
  sessions: number;
  visitors: number;
  pageViews: number;
  averageSessionSeconds: number;
  pagesPerSession: number;
  bounceRate: number;
};
type AnalyticsReport = {
  generatedAt: string;
  rangeDays: number;
  metrics: AnalyticsMetrics;
  previousMetrics: AnalyticsMetrics;
  timeSeries: Array<{ label: string; sessions: number; visitors: number; pageViews: number }>;
  trafficSources: Array<{ label: string; category: string; sessions: number; visitors: number }>;
  devices: NumberRow[];
  locations: NumberRow[];
  visitorTypes: NumberRow[];
  topPages: Array<{ label: string; views: number; sessions: number; visitors: number; averageSeconds: number }>;
  topClicks: Array<{ label: string; element_type: string; count: number }>;
  journeys: Array<{ pages: string[]; count: number }>;
  heatmap: Array<{ day: number; hour: number; count: number }>;
  blogPages: Array<{ label: string; views: number; sessions: number }>;
  webVitals: Array<{ metric: string; samples: number; average: number; p75: number }>;
  webVitalPages: Array<{ page: string; metric: string; samples: number; p75: number }>;
};

type AnalyticsTab = "highlights" | "realtime" | "traffic" | "behavior" | "performance";

const emptyMetrics: AnalyticsMetrics = { sessions: 0, visitors: 0, pageViews: 0, averageSessionSeconds: 0, pagesPerSession: 0, bounceRate: 0 };
const emptyReport: AnalyticsReport = {
  generatedAt: "", rangeDays: 30, metrics: emptyMetrics, previousMetrics: emptyMetrics, timeSeries: [], trafficSources: [], devices: [], locations: [], visitorTypes: [], topPages: [], topClicks: [], journeys: [], heatmap: [], blogPages: [], webVitals: [], webVitalPages: [],
};

function number(value: number) {
  return new Intl.NumberFormat("en-SG").format(Number(value || 0));
}

function duration(value: number) {
  const seconds = Math.max(0, Math.round(value || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes ? `${minutes}m ${rest}s` : `${rest}s`;
}

function trend(current: number, previous: number) {
  if (!previous) return current ? { label: "New data", direction: "up" } : { label: "No change", direction: "flat" };
  const change = ((current - previous) / previous) * 100;
  return { label: `${change >= 0 ? "+" : ""}${Math.round(change)}%`, direction: change > 0 ? "up" : change < 0 ? "down" : "flat" };
}

function MetricCard({ label, value, current, previous, detail }: { label: string; value: string; current?: number; previous?: number; detail: string }) {
  const change = current === undefined || previous === undefined ? null : trend(current, previous);
  return (
    <article className="analytics-metric-card">
      <span>{label}</span>
      <div><strong>{value}</strong>{change ? <em className={`trend-${change.direction}`}>{change.label}</em> : null}</div>
      <small>{detail}</small>
    </article>
  );
}

function BarList({ rows, valueKey = "count", empty }: { rows: Array<Record<string, string | number>>; valueKey?: string; empty: string }) {
  const total = rows.reduce((sum, row) => sum + Number(row[valueKey] || 0), 0);
  if (!rows.length) return <div className="analytics-empty">{empty}</div>;
  return (
    <div className="analytics-bar-list">
      {rows.map((row, index) => {
        const value = Number(row[valueKey] || 0);
        return (
          <div className="analytics-bar-row" key={`${row.label}-${index}`}>
            <div><span>{String(row.label)}</span><strong>{number(value)}</strong></div>
            <span><i style={{ width: `${total ? Math.max(2, (value / total) * 100) : 0}%` }} /></span>
          </div>
        );
      })}
    </div>
  );
}

function LineChart({ rows }: { rows: AnalyticsReport["timeSeries"] }) {
  const width = 760;
  const height = 220;
  const padding = 24;
  const max = Math.max(1, ...rows.map((row) => row.sessions));
  const points = rows.map((row, index) => {
    const x = padding + (index / Math.max(1, rows.length - 1)) * (width - padding * 2);
    const y = height - padding - (row.sessions / max) * (height - padding * 2);
    return `${x},${y}`;
  }).join(" ");
  if (!rows.length) return <div className="analytics-empty">No session trend is available for this period.</div>;
  return (
    <div className="analytics-line-chart">
      <svg role="img" aria-label={`Daily sessions for the last ${rows.length} days`} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} />
        <polyline points={points} />
        {rows.map((row, index) => {
          const [x, y] = points.split(" ")[index].split(",");
          return <circle key={row.label} cx={x} cy={y} r="3"><title>{`${row.label}: ${row.sessions} sessions`}</title></circle>;
        })}
      </svg>
      <div><span>{rows[0]?.label}</span><span>{rows.at(-1)?.label}</span></div>
    </div>
  );
}

function Donut({ rows, title }: { rows: NumberRow[]; title: string }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  let cursor = 0;
  const colors = ["#1473e6", "#20b8d8", "#635bff", "#14a36f", "#f5a623"];
  const stops = rows.map((row, index) => {
    const start = cursor;
    cursor += total ? (row.count / total) * 100 : 0;
    return `${colors[index % colors.length]} ${start}% ${cursor}%`;
  }).join(", ");
  const style = { "--analytics-donut": total ? `conic-gradient(${stops})` : "#e7edf5" } as CSSProperties;
  return (
    <div className="analytics-donut-layout">
      <div className="analytics-donut" style={style}><span><small>{title}</small><strong>{number(total)}</strong></span></div>
      <div className="analytics-legend">
        {rows.length ? rows.map((row, index) => <div key={row.label}><i style={{ background: colors[index % colors.length] }} /><span>{row.label}</span><strong>{total ? Math.round((row.count / total) * 100) : 0}% · {number(row.count)}</strong></div>) : <span className="analytics-empty">Collecting data</span>}
      </div>
    </div>
  );
}

function Heatmap({ rows }: { rows: AnalyticsReport["heatmap"] }) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const periods = ["12–6am", "6am–12pm", "12–6pm", "6pm–12am"];
  const cells = days.flatMap((day, dayIndex) => periods.map((period, periodIndex) => {
    const count = rows.filter((row) => row.day === dayIndex && Math.floor(row.hour / 6) === periodIndex).reduce((sum, row) => sum + row.count, 0);
    return { count, day, period };
  }));
  const max = Math.max(1, ...cells.map((cell) => cell.count));
  return (
    <div className="analytics-heatmap" aria-label="Sessions by day and time">
      <span />{periods.map((period) => <strong key={period}>{period}</strong>)}
      {days.map((day) => <div className="analytics-heatmap-row" key={day}><strong>{day}</strong>{cells.filter((cell) => cell.day === day).map((cell) => <span key={cell.period} style={{ "--heat": String(cell.count / max) } as CSSProperties} title={`${day} ${cell.period}: ${cell.count} sessions`}>{cell.count || ""}</span>)}</div>)}
    </div>
  );
}

function vitalRating(metric: string, value: number) {
  const limits: Record<string, [number, number]> = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], FCP: [1800, 3000], TTFB: [800, 1800] };
  const [good, poor] = limits[metric] || [Infinity, Infinity];
  return value <= good ? "good" : value <= poor ? "fair" : "poor";
}

function vitalValue(metric: string, value: number) {
  return metric === "CLS" ? value.toFixed(3) : value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${Math.round(value)}ms`;
}

export function DashboardAnalytics({ activeNow, visitorsToday, realtimePanel }: { activeNow: number; visitorsToday: number; realtimePanel: ReactNode }) {
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<AnalyticsTab>("highlights");
  const [report, setReport] = useState<AnalyticsReport>(emptyReport);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const response = await fetch(`${getApiBase()}/analytics/report?days=${days}`, { cache: "no-store", credentials: "include" });
        if (!response.ok) throw new Error(`Analytics report returned ${response.status}`);
        const payload = await response.json() as AnalyticsReport;
        if (mounted) { setReport(payload); setState("ready"); }
      } catch { if (mounted) setState("error"); }
    }
    load();
    const timer = window.setInterval(load, 30000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [days]);

  const aiTraffic = useMemo(() => report.trafficSources.filter((row) => row.category === "AI platforms"), [report.trafficSources]);
  const totalSalesSource = report.trafficSources.reduce((sum, row) => sum + row.sessions, 0);

  return (
    <section className="analytics-workspace">
      <header className="analytics-header">
        <div><span className="owner-kicker">Measured on your own server</span><h2>Analytics</h2><p>Real visitor, traffic, engagement and site-performance data from PostgreSQL.</p></div>
        <label><span>Date range</span><select value={days} onChange={(event) => { setState("loading"); setDays(Number(event.target.value)); }}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label>
      </header>
      <nav className="analytics-tabs" aria-label="Analytics reports">
        {(["highlights", "realtime", "traffic", "behavior", "performance"] as AnalyticsTab[]).map((item) => <button type="button" className={tab === item ? "active" : ""} key={item} onClick={() => setTab(item)}>{item === "highlights" ? "Highlights" : item === "realtime" ? "Real-time" : item.charAt(0).toUpperCase() + item.slice(1)}</button>)}
      </nav>

      {state === "loading" ? <div className="analytics-loading">Loading the real report…</div> : null}
      {state === "error" ? <div className="analytics-error">The analytics report could not be loaded. The live dashboard remains available while the server reconnects.</div> : null}

      {state === "ready" && tab === "highlights" ? <>
        <div className="analytics-metrics-grid">
          <MetricCard label="Site sessions" value={number(report.metrics.sessions)} current={report.metrics.sessions} previous={report.previousMetrics.sessions} detail={`Compared with the previous ${days} days`} />
          <MetricCard label="Unique visitors" value={number(report.metrics.visitors)} current={report.metrics.visitors} previous={report.previousMetrics.visitors} detail="Unique browser and device IDs" />
          <MetricCard label="Page views" value={number(report.metrics.pageViews)} current={report.metrics.pageViews} previous={report.previousMetrics.pageViews} detail="Tracked page-view events" />
          <MetricCard label="Live now" value={number(activeNow)} detail="Active within the last 5 minutes" />
        </div>
        <div className="analytics-grid two-wide">
          <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Traffic trend</span><h3>Sessions over time</h3></div><strong>{number(report.metrics.sessions)}</strong></div><LineChart rows={report.timeSeries} /></article>
          <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Acquisition</span><h3>Top traffic sources</h3></div><small>{number(totalSalesSource)} sessions</small></div><BarList rows={report.trafficSources.slice(0, 6)} valueKey="sessions" empty="No source data is available yet." /></article>
        </div>
        <div className="analytics-grid three">
          <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Engagement</span><h3>Visitor behavior</h3></div></div><dl className="analytics-stat-list"><div><dt>Pages per session</dt><dd>{report.metrics.pagesPerSession.toFixed(2)}</dd></div><div><dt>Average duration</dt><dd>{duration(report.metrics.averageSessionSeconds)}</dd></div><div><dt>Bounce rate</dt><dd>{report.metrics.bounceRate.toFixed(1)}%</dd></div></dl></article>
          <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Content</span><h3>Most visited pages</h3></div></div><BarList rows={report.topPages.slice(0, 5)} valueKey="views" empty="No page views are available yet." /></article>
          <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Generative discovery</span><h3>Sessions from AI platforms</h3></div></div><BarList rows={aiTraffic} valueKey="sessions" empty="No AI-platform referral has been measured in this period." /></article>
        </div>
        <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Blog</span><h3>Blog performance</h3></div><small>Only real /post/ page views</small></div>{report.blogPages.length ? <div className="analytics-table"><div className="analytics-table-head"><span>Post</span><span>Views</span><span>Sessions</span></div>{report.blogPages.map((row) => <div key={row.label}><span>{row.label}</span><strong>{number(row.views)}</strong><span>{number(row.sessions)}</span></div>)}</div> : <div className="analytics-empty">No blog post views were recorded in this period.</div>}</article>
      </> : null}

      {state === "ready" && tab === "realtime" ? <>
        <div className="analytics-metrics-grid"><MetricCard label="Active now" value={number(activeNow)} detail="Activity in the last 5 minutes" /><MetricCard label="Visitors today" value={number(visitorsToday)} detail="Unique browser and device IDs" /><MetricCard label="Sessions in range" value={number(report.metrics.sessions)} detail={`Last ${days} days`} /><MetricCard label="Page views in range" value={number(report.metrics.pageViews)} detail={`Last ${days} days`} /></div>
        {realtimePanel}
      </> : null}

      {state === "ready" && tab === "traffic" ? <>
        <div className="analytics-metrics-grid"><MetricCard label="Site sessions" value={number(report.metrics.sessions)} current={report.metrics.sessions} previous={report.previousMetrics.sessions} detail="30-minute inactivity session rule" /><MetricCard label="Unique visitors" value={number(report.metrics.visitors)} current={report.metrics.visitors} previous={report.previousMetrics.visitors} detail="Unique browser and device IDs" /><MetricCard label="New / returning" value={report.visitorTypes.length ? report.visitorTypes.map((row) => `${row.label} ${row.count}`).join(" · ") : "Collecting"} detail="Classified when a session starts" /><MetricCard label="Tracked countries" value={number(report.locations.filter((row) => row.label !== "Unknown").length)} detail="Cloudflare geolocation headers" /></div>
        <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Acquisition report</span><h3>Top traffic sources</h3></div><small>Source and category</small></div>{report.trafficSources.length ? <div className="analytics-table traffic-table"><div className="analytics-table-head"><span>Traffic source</span><span>Category</span><span>Sessions</span><span>Unique visitors</span></div>{report.trafficSources.map((row) => <div key={`${row.label}-${row.category}`}><strong>{row.label}</strong><span>{row.category}</span><span>{number(row.sessions)}</span><span>{number(row.visitors)}</span></div>)}</div> : <div className="analytics-empty">No source data is available yet.</div>}</article>
        <div className="analytics-grid two"><article className="analytics-panel"><div className="analytics-panel-head"><div><span>Audience</span><h3>New vs. returning visitors</h3></div></div><Donut rows={report.visitorTypes} title="Visitors" /></article><article className="analytics-panel"><div className="analytics-panel-head"><div><span>Technology</span><h3>Sessions by device</h3></div></div><Donut rows={report.devices} title="Sessions" /></article></div>
        <div className="analytics-grid two"><article className="analytics-panel"><div className="analytics-panel-head"><div><span>Geography</span><h3>Sessions by country</h3></div></div><BarList rows={report.locations} empty="Location data will appear when Cloudflare supplies it." /></article><article className="analytics-panel"><div className="analytics-panel-head"><div><span>Timing</span><h3>Sessions by day and time</h3></div></div><Heatmap rows={report.heatmap} /></article></div>
      </> : null}

      {state === "ready" && tab === "behavior" ? <>
        <div className="analytics-metrics-grid"><MetricCard label="Average session duration" value={duration(report.metrics.averageSessionSeconds)} detail="Observed activity and page-exit time" /><MetricCard label="Average pages per session" value={report.metrics.pagesPerSession.toFixed(2)} detail="Page views divided by sessions" /><MetricCard label="Bounce rate" value={`${report.metrics.bounceRate.toFixed(1)}%`} detail="Sessions with one or fewer page views" /><MetricCard label="Tracked element clicks" value={number(report.topClicks.reduce((sum, row) => sum + row.count, 0))} detail="Buttons and links clicked" /></div>
        <div className="analytics-grid two"><article className="analytics-panel"><div className="analytics-panel-head"><div><span>Interactions</span><h3>Top clicks</h3></div></div>{report.topClicks.length ? <div className="analytics-table compact"><div className="analytics-table-head"><span>Element</span><span>Type</span><span>Clicks</span></div>{report.topClicks.map((row) => <div key={`${row.label}-${row.element_type}`}><span>{row.label}</span><span>{row.element_type}</span><strong>{number(row.count)}</strong></div>)}</div> : <div className="analytics-empty">Click tracking has started; results appear after visitors interact with buttons and links.</div>}</article><article className="analytics-panel"><div className="analytics-panel-head"><div><span>Navigation</span><h3>Top visitor journeys</h3></div></div>{report.journeys.length ? <div className="analytics-journeys">{report.journeys.map((row, index) => <div key={`${row.pages.join("-")}-${index}`}><span>{row.pages.join(" → ")}</span><strong>{row.count}</strong></div>)}</div> : <div className="analytics-empty">Journey paths will appear after page-view sequences are collected.</div>}</article></div>
        <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Pages</span><h3>Top page engagement</h3></div></div>{report.topPages.length ? <div className="analytics-table page-table"><div className="analytics-table-head"><span>Page</span><span>Views</span><span>Sessions</span><span>Visitors</span><span>Avg. time</span></div>{report.topPages.map((row) => <div key={row.label}><strong>{row.label}</strong><span>{number(row.views)}</span><span>{number(row.sessions)}</span><span>{number(row.visitors)}</span><span>{duration(row.averageSeconds)}</span></div>)}</div> : <div className="analytics-empty">No page engagement data is available yet.</div>}</article>
      </> : null}

      {state === "ready" && tab === "performance" ? <>
        <div className="performance-intro"><div><span className="owner-kicker">Real visitor experience</span><h2>Core Web Vitals</h2><p>75th-percentile field measurements captured from actual browsers, separated from simulated lab scores.</p></div><span>{report.webVitals.reduce((sum, row) => sum + row.samples, 0)} samples</span></div>
        {report.webVitals.length ? <div className="web-vitals-grid">{report.webVitals.map((row) => <article key={row.metric}><span>{row.metric}</span><strong>{vitalValue(row.metric, row.p75)}</strong><em className={`vital-${vitalRating(row.metric, row.p75)}`}>{vitalRating(row.metric, row.p75)}</em><small>p75 · {row.samples} samples</small></article>)}</div> : <div className="analytics-empty performance-empty"><strong>Collecting real visitor performance data</strong><span>LCP, INP, CLS, FCP and TTFB will appear after visitors complete page views. No sample values are invented.</span></div>}
        <article className="analytics-panel"><div className="analytics-panel-head"><div><span>Page performance</span><h3>Core Web Vitals by page</h3></div><small>75th percentile</small></div>{report.webVitalPages.length ? <div className="analytics-table vital-table"><div className="analytics-table-head"><span>Page</span><span>Metric</span><span>p75</span><span>Samples</span><span>Rating</span></div>{report.webVitalPages.map((row) => <div key={`${row.page}-${row.metric}`}><strong>{row.page}</strong><span>{row.metric}</span><span>{vitalValue(row.metric, row.p75)}</span><span>{row.samples}</span><em className={`vital-${vitalRating(row.metric, row.p75)}`}>{vitalRating(row.metric, row.p75)}</em></div>)}</div> : <div className="analytics-empty">Per-page performance needs completed real visitor samples.</div>}</article>
        <p className="analytics-method-note">Good thresholds: LCP ≤ 2.5s, INP ≤ 200ms and CLS ≤ 0.1. The dashboard reports the 75th percentile when samples exist.</p>
      </> : null}
    </section>
  );
}
