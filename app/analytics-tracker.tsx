"use client";

import { useEffect } from "react";
import { getApiBase } from "./api-base";

const visitorKey = "datacom-session-id";
const analyticsSessionKey = "datacom-analytics-session";
const firstSeenKey = "datacom-first-seen";
const sessionTimeoutMs = 30 * 60 * 1000;

type StoredSession = {
  id: string;
  lastActivity: number;
  landingPage: string;
  startedAt: number;
  trafficCategory: string;
  trafficMedium: string;
  trafficSource: string;
  campaign: string | null;
  visitorType: "New" | "Returning";
};

type PageMeasurement = {
  cls: number;
  fcp: number | null;
  flushed: boolean;
  inp: number;
  lcp: number;
  maxScroll: number;
  pagePath: string;
  startedAt: number;
  ttfb: number | null;
};

function safeUuid() {
  return window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : `visitor-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getVisitor() {
  let visitorId = window.localStorage.getItem(visitorKey);
  const firstSeen = Number(window.localStorage.getItem(firstSeenKey) || 0);
  const isNew = !visitorId;
  if (!visitorId) {
    visitorId = safeUuid();
    window.localStorage.setItem(visitorKey, visitorId);
  }
  if (!firstSeen) window.localStorage.setItem(firstSeenKey, String(Date.now()));
  return { id: visitorId, isNew };
}

function trafficDetails() {
  const params = new URLSearchParams(window.location.search);
  const utmSource = params.get("utm_source")?.trim();
  const utmMedium = params.get("utm_medium")?.trim().toLowerCase();
  const campaign = params.get("utm_campaign")?.trim() || null;
  let referrerHost = "";
  try {
    referrerHost = document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch {
    referrerHost = "";
  }

  if (utmMedium === "email") return { campaign, category: "Email", medium: "email", source: utmSource || "Email campaign" };
  if (["cpc", "ppc", "paid", "paidsearch", "paid_search"].includes(utmMedium || "")) {
    return { campaign, category: "Paid search", medium: utmMedium || "paid", source: utmSource || referrerHost || "Paid campaign" };
  }
  if (utmSource) return { campaign, category: utmMedium || "Campaign", medium: utmMedium || "campaign", source: utmSource };
  if (!referrerHost || referrerHost === window.location.hostname.toLowerCase().replace(/^www\./, "")) {
    return { campaign, category: "Direct", medium: "none", source: "Direct" };
  }

  const aiSources = [
    ["chatgpt.com", "ChatGPT"], ["chat.openai.com", "ChatGPT"], ["perplexity.ai", "Perplexity"],
    ["gemini.google.com", "Gemini"], ["claude.ai", "Claude"], ["copilot.microsoft.com", "Microsoft Copilot"],
  ];
  const ai = aiSources.find(([domain]) => referrerHost === domain || referrerHost.endsWith(`.${domain}`));
  if (ai) return { campaign, category: "AI platforms", medium: "referral", source: ai[1] };

  const searchSources = [["google.", "Google"], ["bing.com", "Bing"], ["duckduckgo.com", "DuckDuckGo"], ["yahoo.", "Yahoo"], ["baidu.com", "Baidu"]];
  const search = searchSources.find(([domain]) => referrerHost.includes(domain));
  if (search) return { campaign, category: "Organic search", medium: "organic", source: search[1] };

  const socialSources = [["facebook.com", "Facebook"], ["instagram.com", "Instagram"], ["linkedin.com", "LinkedIn"], ["twitter.com", "X"], ["x.com", "X"], ["t.co", "X"], ["youtube.com", "YouTube"], ["whatsapp.com", "WhatsApp"]];
  const social = socialSources.find(([domain]) => referrerHost === domain || referrerHost.endsWith(`.${domain}`));
  if (social) return { campaign, category: "Organic social", medium: "social", source: social[1] };
  return { campaign, category: "Referral", medium: "referral", source: referrerHost };
}

function readStoredSession() {
  try {
    return JSON.parse(window.localStorage.getItem(analyticsSessionKey) || "null") as StoredSession | null;
  } catch {
    return null;
  }
}

function getTrackingContext() {
  const visitor = getVisitor();
  const now = Date.now();
  let session = readStoredSession();
  if (!session || !session.id || now - Number(session.lastActivity || 0) >= sessionTimeoutMs) {
    const traffic = trafficDetails();
    session = {
      campaign: traffic.campaign,
      id: safeUuid(),
      landingPage: window.location.pathname + window.location.search,
      lastActivity: now,
      startedAt: now,
      trafficCategory: traffic.category,
      trafficMedium: traffic.medium,
      trafficSource: traffic.source,
      visitorType: visitor.isNew ? "New" : "Returning",
    };
  } else {
    session.lastActivity = now;
  }
  window.localStorage.setItem(analyticsSessionKey, JSON.stringify(session));
  return { session, visitorId: visitor.id };
}

function getDeviceType() {
  const agent = navigator.userAgent.toLowerCase();
  if (/tablet|ipad/.test(agent)) return "Tablet";
  if (/mobile|iphone|android/.test(agent)) return "Mobile";
  return "Desktop";
}

function sendEvent(eventName: string, metadata: Record<string, unknown> = {}, pagePath?: string) {
  const endpoint = `${getApiBase()}/analytics/events`;
  const { session, visitorId } = getTrackingContext();
  const payload = JSON.stringify({
    eventName,
    pagePath: pagePath || window.location.pathname + window.location.search,
    sessionId: session.id,
    deviceType: getDeviceType(),
    metadata: {
      campaign: session.campaign,
      landingPage: session.landingPage,
      trafficCategory: session.trafficCategory,
      trafficMedium: session.trafficMedium,
      trafficSource: session.trafficSource,
      visitorId,
      visitorType: session.visitorType,
      ...metadata,
    },
  });
  if (navigator.sendBeacon) {
    navigator.sendBeacon(endpoint, new Blob([payload], { type: "application/json" }));
    return;
  }
  fetch(endpoint, { body: payload, headers: { "content-type": "application/json" }, keepalive: true, method: "POST" }).catch(() => undefined);
}

function metricRating(metric: string, value: number) {
  const limits: Record<string, [number, number]> = { CLS: [0.1, 0.25], FCP: [1800, 3000], INP: [200, 500], LCP: [2500, 4000], TTFB: [800, 1800] };
  const [good, poor] = limits[metric] || [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  return value <= good ? "Good" : value <= poor ? "Needs improvement" : "Poor";
}

function freshMeasurement(pagePath: string): PageMeasurement {
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const firstPaint = performance.getEntriesByName("first-contentful-paint")[0];
  return { cls: 0, fcp: firstPaint?.startTime || null, flushed: false, inp: 0, lcp: 0, maxScroll: 0, pagePath, startedAt: performance.now(), ttfb: navigation ? Math.max(0, navigation.responseStart) : null };
}

function sendPageView(path: string) {
  sendEvent("page_view", { referrer: document.referrer || null, title: document.title }, path);
  if (path.startsWith("/product-page/")) sendEvent("product_view", { slug: path.split("?")[0].split("/").filter(Boolean).at(-1) }, path);
  else if (path.split("?")[0] === "/shop") sendEvent("shop_view", {}, path);
  else if (path.split("?")[0] === "/cart-page") sendEvent("cart_view", {}, path);
  else if (path.split("?")[0] === "/checkout") sendEvent("checkout_view", {}, path);
}

export function trackDatacomEvent(eventName: string, metadata: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  sendEvent(eventName, metadata);
}

export function AnalyticsTracker() {
  useEffect(() => {
    let currentPath = window.location.pathname + window.location.search;
    let measurement = freshMeasurement(currentPath);
    const reportedScrollDepths = new Set<number>();
    const observers: PerformanceObserver[] = [];

    function flushMeasurement() {
      if (measurement.flushed) return;
      measurement.flushed = true;
      const durationMs = Math.max(0, Math.round(performance.now() - measurement.startedAt));
      sendEvent("page_exit", { durationMs, maxScrollDepth: measurement.maxScroll }, measurement.pagePath);
      const metrics = [["LCP", measurement.lcp], ["INP", measurement.inp], ["CLS", measurement.cls], ["FCP", measurement.fcp], ["TTFB", measurement.ttfb]] as Array<[string, number | null]>;
      for (const [metric, value] of metrics) {
        if (value === null || (value === 0 && metric !== "CLS")) continue;
        const rounded = metric === "CLS" ? Number(value.toFixed(4)) : Math.round(value);
        sendEvent("web_vital", { metric, rating: metricRating(metric, rounded), value: rounded }, measurement.pagePath);
      }
    }

    function beginPath(nextPath: string) {
      flushMeasurement();
      currentPath = nextPath;
      measurement = freshMeasurement(currentPath);
      reportedScrollDepths.clear();
      sendPageView(currentPath);
    }

    sendPageView(currentPath);
    const heartbeat = window.setInterval(() => sendEvent("active_ping"), 60000);
    const routeWatcher = window.setInterval(() => {
      const nextPath = window.location.pathname + window.location.search;
      if (nextPath !== currentPath) beginPath(nextPath);
    }, 500);

    try {
      const observer = new PerformanceObserver((list) => { const last = list.getEntries().at(-1); if (last) measurement.lcp = last.startTime; });
      observer.observe({ type: "largest-contentful-paint", buffered: true }); observers.push(observer);
    } catch { /* unsupported */ }
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) if (!entry.hadRecentInput) measurement.cls += Number(entry.value || 0);
      });
      observer.observe({ type: "layout-shift", buffered: true }); observers.push(observer);
    } catch { /* unsupported */ }
    try {
      const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) measurement.inp = Math.max(measurement.inp, entry.duration || 0); });
      observer.observe({ type: "event", buffered: true, durationThreshold: 40 } as PerformanceObserverInit); observers.push(observer);
    } catch { /* unsupported */ }
    try {
      const observer = new PerformanceObserver((list) => { const fcp = list.getEntries().find((entry) => entry.name === "first-contentful-paint"); if (fcp) measurement.fcp = fcp.startTime; });
      observer.observe({ type: "paint", buffered: true }); observers.push(observer);
    } catch { /* unsupported */ }

    function onScroll() {
      const scrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const depth = Math.min(100, Math.round((window.scrollY / scrollable) * 100));
      measurement.maxScroll = Math.max(measurement.maxScroll, depth);
      for (const threshold of [25, 50, 75, 100]) {
        if (depth >= threshold && !reportedScrollDepths.has(threshold)) {
          reportedScrollDepths.add(threshold);
          sendEvent("scroll_depth", { depth: threshold }, measurement.pagePath);
        }
      }
    }

    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      const element = target?.closest("a,button") as HTMLAnchorElement | HTMLButtonElement | null;
      if (!element) return;
      const text = element.getAttribute("aria-label") || element.textContent?.trim().replace(/\s+/g, " ").slice(0, 100) || "Unlabelled element";
      const href = "href" in element ? element.href : "";
      const elementType = element.tagName === "A" ? "Link" : "Button";
      sendEvent("element_click", { elementType, href: href || null, label: text });
      if (element.classList.contains("shop-cart") || /add to cart/i.test(text)) sendEvent("add_to_cart", { href, label: text });
      else if (/checkout/i.test(text) || href.includes("/checkout")) sendEvent("checkout_click", { href, label: text });
      else if (href.includes("/product-page/")) sendEvent("product_click", { href, label: text });
      else if (href.includes("/shop")) sendEvent("shop_navigation", { href, label: text });
    }

    function onFocusIn(event: FocusEvent) {
      const target = event.target as HTMLInputElement | null;
      if (target?.placeholder?.toLowerCase().includes("search")) sendEvent("search_focus");
    }
    function onVisibilityChange() { if (document.visibilityState === "hidden") flushMeasurement(); }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", flushMeasurement);
    document.addEventListener("click", onClick);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      flushMeasurement();
      observers.forEach((observer) => observer.disconnect());
      window.clearInterval(heartbeat); window.clearInterval(routeWatcher);
      window.removeEventListener("scroll", onScroll); window.removeEventListener("pagehide", flushMeasurement);
      document.removeEventListener("click", onClick); document.removeEventListener("focusin", onFocusIn); document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
  return null;
}
