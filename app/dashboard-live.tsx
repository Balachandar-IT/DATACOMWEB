"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getApiBase } from "./api-base";
import { DashboardAnalytics } from "./dashboard-analytics";

type CountRow = { label: string; count: number };
type NotificationRow = { id: string; title: string; detail: string; createdAt: string; type: string };
type LeadRow = {
  id: number;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  interest: string | null;
  message: string;
  status: string;
  created_at: string;
  replies?: Array<{
    id: number;
    lead_id: number;
    body: string;
    sent_to_email: string | null;
    created_at: string;
  }>;
};
type OrderRow = {
  id: number;
  order_number: string;
  customer_name: string | null;
  customer_email: string | null;
  status: string;
  payment_status: string;
  total_cents: number;
  currency: string;
  created_at: string;
};
type EventRow = {
  id: string;
  title: string;
  detail: string;
  createdAt: string;
  metadata: Record<string, unknown>;
};
type ActiveVisitorRow = {
  session_id: string;
  event_name: string;
  page_path: string | null;
  device_type: string;
  country: string;
  region: string | null;
  city?: string | null;
  created_at: string;
  actions: number;
  latest_chat_author?: "owner" | "visitor" | null;
  latest_chat_body?: string | null;
  latest_chat_at?: string | null;
  unread_chat_count?: number;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
};
type LiveChatMessageRow = {
  id: number;
  session_id: string;
  author: "owner" | "visitor";
  body: string;
  page_path: string | null;
  created_at: string;
};
type LiveConversationRow = {
  session_id: string;
  name: string;
  email: string;
  phone: string;
  lead_id: number | null;
  page_path: string | null;
  created_at: string;
  last_activity: string;
  unread_count: number;
  messages: LiveChatMessageRow[];
};
type Summary = {
  activeNow: number;
  activeVisitors: ActiveVisitorRow[];
  visitorsToday: number;
  eventsToday: number;
  devices: CountRow[];
  locations: CountRow[];
  topPages: CountRow[];
  recentEvents: EventRow[];
  leads: LeadRow[];
  liveConversations: LiveConversationRow[];
  orders: OrderRow[];
  notifications: NotificationRow[];
};

const emptySummary: Summary = {
  activeNow: 0,
  activeVisitors: [],
  devices: [],
  eventsToday: 0,
  leads: [],
  liveConversations: [],
  locations: [],
  notifications: [],
  orders: [],
  recentEvents: [],
  topPages: [],
  visitorsToday: 0,
};

function useDashboardSummary() {
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let mounted = true;

    async function load() {
      try {
        const response = await fetch(`${getApiBase()}/analytics/summary`, { cache: "no-store" });
        if (!response.ok) throw new Error(`Dashboard API returned ${response.status}`);
        const payload = (await response.json()) as Summary;
        if (mounted) {
          setSummary(payload);
          setState("ready");
        }
      } catch {
        if (mounted) setState("error");
      }
    }

    load();
    const timer = window.setInterval(load, 5000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, []);

  return { state, summary };
}

function formatDate(value: string) {
  try {
    return new Intl.DateTimeFormat("en-SG", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function money(cents: number, currency = "SGD") {
  return new Intl.NumberFormat("en-SG", {
    currency,
    style: "currency",
  }).format((cents || 0) / 100);
}

function titleCaseEvent(value: string) {
  const label = String(value || "activity").replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function shortSession(value: string) {
  return value ? `...${value.slice(-8)}` : "Unknown";
}

function visitorLocation(visitor: ActiveVisitorRow) {
  const parts = [visitor.city, visitor.region, visitorCountry(visitor)].filter((part) => part && part !== "Unknown");
  return parts.length ? parts.join(" / ") : "Unknown";
}

function visitorCountry(visitor: ActiveVisitorRow) {
  const country = String(visitor.country || "").trim();
  if (!country || country === "Unknown") return "Unknown";
  if (/^[A-Z]{2}$/i.test(country)) {
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase()) || country.toUpperCase();
    } catch {
      return country.toUpperCase();
    }
  }
  return country;
}

function visitorLocationParts(visitor: ActiveVisitorRow) {
  const country = visitorCountry(visitor);
  const area = [visitor.city, visitor.region].filter((part) => part && part !== "Unknown").join(", ");
  if (!area && country !== "Unknown") {
    return {
      area: country,
      country: "Country",
    };
  }
  return {
    area: area || "Location unavailable",
    country,
  };
}

function timeAgo(value: string) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "";
  const diff = Math.max(0, Date.now() - time);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr`;
  return new Intl.DateTimeFormat("en-SG", { month: "short", day: "numeric" }).format(new Date(value));
}

function avatarLabel(value: string | null | undefined) {
  const cleaned = String(value || "Visitor").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function CountBar({ item, total }: { item: CountRow; total: number }) {
  const value = total ? Math.max(4, Math.round((item.count / total) * 100)) : 0;
  return (
    <div className="dashboard-bar">
      <div>
        <span>{item.label}</span>
        <strong>{item.count}</strong>
      </div>
      <span className="dashboard-bar-track">
        <span style={{ width: `${value}%` }} />
      </span>
    </div>
  );
}

function ActiveVisitorsPanel({
  visitors,
  onOpenConversation,
}: {
  visitors: ActiveVisitorRow[];
  onOpenConversation?: (sessionId: string) => void;
}) {
  return (
    <article className="owner-panel">
      <div className="owner-panel-heading">
        <div>
          <span className="owner-kicker">Active visitors</span>
          <h3>Who is on the site now</h3>
        </div>
        <span className="owner-chip">{visitors.length} live</span>
      </div>
      {visitors.length ? (
        <div className="owner-table active-visitor-table">
          <div className="owner-table-head">
            <span>Session</span><span>Device</span><span>Location</span><span>Current page</span><span>Chat</span><span>Action</span>
          </div>
          {visitors.map((visitor) => (
            <div className="owner-table-row" key={visitor.session_id}>
              <span className="visitor-contact-identity">
                <strong>{visitor.contact_name || shortSession(visitor.session_id)}</strong>
                {visitor.contact_email ? <small>{visitor.contact_email}</small> : null}
              </span>
              <span>{visitor.device_type || "Unknown"}</span>
              <span className="visitor-location-block">
                <strong>{visitorLocationParts(visitor).area}</strong>
                <small>{visitorLocationParts(visitor).country}</small>
              </span>
              <span>{visitor.page_path || "/"}</span>
              <span className="visitor-chat-preview">
                {visitor.latest_chat_body ? (
                  <>
                    <strong>{visitor.latest_chat_author === "owner" ? "You" : "Visitor"}</strong>
                    <small>{visitor.latest_chat_body}</small>
                  </>
                ) : (
                  <small>{titleCaseEvent(visitor.event_name)} ({visitor.actions})</small>
                )}
              </span>
              <span className="visitor-message-actions">
                {visitor.unread_chat_count ? <em>{visitor.unread_chat_count}</em> : null}
                <button type="button" onClick={() => onOpenConversation?.(visitor.session_id)}>Message</button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="owner-empty">No visitor was active in the last 5 minutes.</div>
      )}
    </article>
  );
}

function LoadingPanel({ label }: { label: string }) {
  return <article className="owner-panel owner-empty">{label} loading...</article>;
}

function ErrorPanel() {
  return (
    <article className="owner-panel owner-empty">
      Dashboard API is not connected. Check this server&apos;s environment variables and PostgreSQL connection.
    </article>
  );
}

export function DashboardTopNotifications({
  onOpenInbox,
  activeSection,
}: {
  onOpenInbox: () => void;
  activeSection: string;
}) {
  const { state, summary } = useDashboardSummary();
  const [openPanel, setOpenPanel] = useState<"messages" | "alerts" | null>(null);
  const [read, setRead] = useState(false);
  const [messageVisitorId, setMessageVisitorId] = useState<string | null>(null);
  const [topMessageText, setTopMessageText] = useState("");
  const [topSendState, setTopSendState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [topSendMessage, setTopSendMessage] = useState("");
  const notificationBarRef = useRef<HTMLDivElement>(null);

  const inboxConversations = useMemo(
    () => buildInboxConversations(summary.leads, summary.liveConversations, summary.activeVisitors),
    [summary.activeVisitors, summary.leads, summary.liveConversations],
  );
  const unreadMessages = read ? 0 : inboxConversations.filter((conversation) => conversation.needsReply).length;
  const alertCount = read ? 0 : summary.notifications.length;
  const liveVisitors = summary.activeVisitors.slice(0, 4);
  const messageVisitor = liveVisitors.find((visitor) => visitor.session_id === messageVisitorId) || null;
  const latestMessages = inboxConversations.slice(0, 6);
  const latestAlerts = summary.notifications.slice(0, 8);

  useEffect(() => {
    setOpenPanel(null);
  }, [activeSection]);

  useEffect(() => {
    if (!openPanel) return;

    function closeOnOutsideClick(event: PointerEvent) {
      if (!notificationBarRef.current?.contains(event.target as Node)) setOpenPanel(null);
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenPanel(null);
    }

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openPanel]);

  function goToInbox() {
    setOpenPanel(null);
    onOpenInbox();
  }

  function openTopComposer(visitor: ActiveVisitorRow) {
    setMessageVisitorId(visitor.session_id);
    setTopMessageText("");
    setTopSendState("idle");
    setTopSendMessage("");
  }

  async function sendTopVisitorMessage() {
    if (!messageVisitor || !topMessageText.trim()) return;
    setTopSendState("sending");
    setTopSendMessage("");
    try {
      const response = await fetch(`${getApiBase()}/admin/live-chat`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: messageVisitor.session_id,
          body: topMessageText,
          pagePath: messageVisitor.page_path || "/",
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Message was not sent");
      setTopMessageText("");
      setTopSendState("sent");
      setTopSendMessage("Sent. Visitor chat will open on their screen.");
    } catch (error) {
      setTopSendState("error");
      setTopSendMessage(error instanceof Error ? error.message : "Message was not sent");
    }
  }

  return (
    <div className="owner-notification-bar" ref={notificationBarRef}>
      <button
        type="button"
        className="owner-live-pill"
        onClick={goToInbox}
        aria-label="Open full customer inbox"
      >
        <span className="owner-avatar-stack" aria-hidden="true">
          <span />
        </span>
        <strong>{state === "ready" ? `+${summary.activeNow}` : "..."}</strong>
      </button>
      <button
        type="button"
        className="owner-icon-button"
        onClick={goToInbox}
        aria-label="Open full customer inbox"
      >
        <span className="owner-message-glyph" aria-hidden="true" />
        {unreadMessages > 0 ? <em>{unreadMessages}</em> : null}
      </button>
      <button
        type="button"
        className={openPanel === "alerts" ? "owner-icon-button active" : "owner-icon-button"}
        onClick={() => setOpenPanel(openPanel === "alerts" ? null : "alerts")}
        aria-label="Open notifications"
      >
        <span className="owner-bell-glyph" aria-hidden="true" />
        {alertCount > 0 ? <em>{alertCount}</em> : null}
      </button>

      {openPanel ? (
        <div className="owner-notification-popover" onClick={(event) => event.stopPropagation()}>
          <div className="owner-popover-head">
            <strong>{openPanel === "messages" ? "Inbox" : "Notifications"}</strong>
            <span>
              <button type="button" onClick={() => setRead(true)}>Mark All as Read</button>
              <button type="button" onClick={goToInbox}>Go to Inbox</button>
              <button
                type="button"
                className="owner-popover-close"
                onClick={() => setOpenPanel(null)}
                aria-label="Close notification panel"
                title="Close"
              >
                ×
              </button>
            </span>
          </div>

          {openPanel === "messages" ? (
            <>
              <div className="owner-popover-section-title">{summary.activeNow} visitors on your site</div>
              {liveVisitors.length ? (
                liveVisitors.map((visitor) => (
                  <div className="owner-live-visitor-item" key={visitor.session_id}>
                    <button type="button" className="owner-popover-row live-chat-row" onClick={() => openTopComposer(visitor)}>
                      <span className="owner-popover-avatar live">{avatarLabel(visitor.contact_name || visitor.session_id)}</span>
                      <span>
                        <strong>{visitor.contact_name || `Visitor ${shortSession(visitor.session_id)}`}</strong>
                        <small>
                          On Page: {visitor.page_path || "/"}
                          <br />
                          {visitor.contact_email ? <>{visitor.contact_email}<br /></> : null}
                          {visitor.contact_phone ? <>{visitor.contact_phone}<br /></> : null}
                          {visitorLocationParts(visitor).area}
                          <br />
                          Country: {visitorLocationParts(visitor).country}
                        </small>
                      </span>
                      <span className="popover-live-actions">
                        <em>{timeAgo(visitor.created_at)}</em>
                        <strong>Message</strong>
                      </span>
                    </button>
                    {messageVisitor?.session_id === visitor.session_id ? (
                      <div className="owner-popover-composer">
                        <strong>Message {messageVisitor.contact_name || `Visitor ${shortSession(messageVisitor.session_id)}`}</strong>
                        <small>
                          {[messageVisitor.contact_email, messageVisitor.contact_phone, messageVisitor.page_path || "/", visitorLocation(messageVisitor)]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        <textarea
                          value={topMessageText}
                          onChange={(event) => setTopMessageText(event.target.value)}
                          placeholder="Type message..."
                          disabled={topSendState === "sending"}
                        />
                        <div>
                          <button
                            type="button"
                            className="owner-primary small"
                            onClick={sendTopVisitorMessage}
                            disabled={!topMessageText.trim() || topSendState === "sending"}
                          >
                            {topSendState === "sending" ? "Sending..." : "Send"}
                          </button>
                          <button type="button" className="owner-secondary small" onClick={() => setMessageVisitorId(null)}>Close</button>
                        </div>
                        {topSendMessage ? <p className={topSendState === "error" ? "owner-error" : "owner-success"}>{topSendMessage}</p> : null}
                      </div>
                    ) : null}
                  </div>
                ))
              ) : (
                <div className="owner-popover-empty">No live visitors right now.</div>
              )}

              <div className="owner-popover-section-title">All Messages</div>
              {latestMessages.length ? (
                latestMessages.map((conversation) => (
                  <button type="button" className="owner-popover-row" key={conversation.key} onClick={goToInbox}>
                    <span className="owner-popover-avatar">{avatarLabel(conversation.name)}</span>
                    <span>
                      <strong>{conversation.name}</strong>
                      <small>{conversation.company || conversation.email || "Contact Form"}</small>
                    </span>
                    <em>{timeAgo(conversation.lastActivity)}</em>
                  </button>
                ))
              ) : (
                <div className="owner-popover-empty">No customer messages yet.</div>
              )}
            </>
          ) : (
            <>
              <div className="owner-popover-section-title">Latest updates</div>
              {latestAlerts.length ? (
                latestAlerts.map((item) => (
                  <button type="button" className="owner-popover-row" key={item.id} onClick={goToInbox}>
                    <span className="owner-popover-avatar alert">!</span>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.detail}</small>
                    </span>
                    <em>{timeAgo(item.createdAt)}</em>
                  </button>
                ))
              ) : (
                <div className="owner-popover-empty">No notifications yet.</div>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function DashboardLiveHome({ onOpenConversation }: { onOpenConversation?: (sessionId: string) => void }) {
  const { state, summary } = useDashboardSummary();
  if (state === "loading") return <LoadingPanel label="Live dashboard" />;
  if (state === "error") return <ErrorPanel />;

  return (
    <>
      <div className="dashboard-grid four">
        <article className="owner-metric green">
          <span>Active now</span>
          <strong>{summary.activeNow}</strong>
          <small>Sessions seen in last 5 minutes</small>
        </article>
        <article className="owner-metric blue">
          <span>Today's visitors</span>
          <strong>{summary.visitorsToday}</strong>
          <small>Unique browser sessions today</small>
        </article>
        <article className="owner-metric blue">
          <span>Shop activity</span>
          <strong>{summary.eventsToday}</strong>
          <small>Tracked actions in last 24 hours</small>
        </article>
        <article className="owner-metric green">
          <span>Inbox</span>
          <strong>{summary.leads.length}</strong>
          <small>Recent website enquiries</small>
        </article>
      </div>

      <ActiveVisitorsPanel visitors={summary.activeVisitors} onOpenConversation={onOpenConversation} />

      <div className="dashboard-grid two">
        <article className="owner-panel">
          <div className="owner-panel-heading">
            <div>
              <span className="owner-kicker">Notifications</span>
              <h3>Latest website updates</h3>
            </div>
            <span className="owner-chip">{summary.notifications.length} new</span>
          </div>
          {summary.notifications.length ? (
            <div className="owner-list">
              {summary.notifications.map((item) => (
                <div className="owner-list-row" key={item.id}>
                  <div>
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </div>
                  <small>{formatDate(item.createdAt)}</small>
                </div>
              ))}
            </div>
          ) : (
            <div className="owner-empty">No notifications yet. New form submissions and shop actions will appear here.</div>
          )}
        </article>

        <article className="owner-panel">
          <div className="owner-panel-heading">
            <div>
              <span className="owner-kicker">Recent activity</span>
              <h3>What visitors are doing</h3>
            </div>
          </div>
          {summary.recentEvents.length ? (
            <div className="owner-list">
              {summary.recentEvents.slice(0, 8).map((item) => (
                <div className="owner-list-row" key={item.id}>
                  <div>
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </div>
                  <small>{formatDate(item.createdAt)}</small>
                </div>
              ))}
            </div>
          ) : (
            <div className="owner-empty">No tracked visitor actions yet.</div>
          )}
        </article>
      </div>
    </>
  );
}

type InboxThreadMessage = {
  id: string;
  author: "customer" | "owner";
  body: string;
  createdAt: string;
  source: string;
};

type InboxConversation = {
  key: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  interest: string | null;
  source: string;
  leads: LeadRow[];
  liveChats: LiveConversationRow[];
  activeVisitors: ActiveVisitorRow[];
  replyLead: LeadRow | null;
  liveSessionId: string | null;
  sessionIds: string[];
  pagePath: string | null;
  messages: InboxThreadMessage[];
  lastActivity: string;
  firstActivity: string;
  needsReply: boolean;
};

function normalizedIdentity(value: string | null | undefined) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function leadIdentityKeys(lead: LeadRow) {
  const email = normalizedIdentity(lead.email);
  const phone = String(lead.phone || "").replace(/\D/g, "");
  const name = normalizedIdentity(lead.name);
  return [
    email ? `email:${email}` : "",
    phone.length >= 7 ? `phone:${phone}` : "",
    name ? `name:${name}` : "",
  ].filter(Boolean);
}

function contactIdentityKeys(contact: {
  session_id: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}) {
  const email = normalizedIdentity(contact.email);
  const phone = String(contact.phone || "").replace(/\D/g, "");
  const name = normalizedIdentity(contact.name);
  return [
    contact.session_id ? `session:${contact.session_id}` : "",
    email ? `email:${email}` : "",
    phone.length >= 7 ? `phone:${phone}` : "",
    name ? `name:${name}` : "",
  ].filter(Boolean);
}

type InboxRecord =
  | { kind: "lead"; lead: LeadRow }
  | { kind: "live"; chat: LiveConversationRow }
  | { kind: "active"; visitor: ActiveVisitorRow };

function inboxRecordIdentityKeys(record: InboxRecord) {
  if (record.kind === "lead") return leadIdentityKeys(record.lead);
  if (record.kind === "live") return contactIdentityKeys(record.chat);
  return contactIdentityKeys({
    session_id: record.visitor.session_id,
    name: record.visitor.contact_name,
    email: record.visitor.contact_email,
    phone: record.visitor.contact_phone,
  });
}

function buildInboxConversations(
  leads: LeadRow[],
  liveConversations: LiveConversationRow[] = [],
  activeVisitors: ActiveVisitorRow[] = [],
): InboxConversation[] {
  const records: InboxRecord[] = [
    ...leads.map((lead) => ({ kind: "lead" as const, lead })),
    ...liveConversations.map((chat) => ({ kind: "live" as const, chat })),
    ...activeVisitors.map((visitor) => ({ kind: "active" as const, visitor })),
  ];
  if (!records.length) return [];
  const parents = records.map((_, index) => index);
  const seenIdentity = new Map<string, number>();
  const find = (index: number): number => {
    if (parents[index] !== index) parents[index] = find(parents[index]);
    return parents[index];
  };
  const union = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parents[rightRoot] = leftRoot;
  };

  records.forEach((record, index) => {
    for (const identity of inboxRecordIdentityKeys(record)) {
      const existing = seenIdentity.get(identity);
      if (existing !== undefined) union(index, existing);
      seenIdentity.set(identity, index);
    }
  });

  const groups = new Map<number, InboxRecord[]>();
  records.forEach((record, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) || []), record]);
  });

  return Array.from(groups.values()).map((group) => {
    const groupedLeads = group.filter((record): record is Extract<InboxRecord, { kind: "lead" }> => record.kind === "lead").map((record) => record.lead);
    const groupedChats = group.filter((record): record is Extract<InboxRecord, { kind: "live" }> => record.kind === "live").map((record) => record.chat);
    const groupedActive = group.filter((record): record is Extract<InboxRecord, { kind: "active" }> => record.kind === "active").map((record) => record.visitor);
    const newestLeads = [...groupedLeads].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const newestChats = [...groupedChats].sort((a, b) => new Date(b.last_activity || b.created_at).getTime() - new Date(a.last_activity || a.created_at).getTime());
    const newestActive = [...groupedActive].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const newestValue = (...values: Array<string | null | undefined>) => values.find((value) => String(value || "").trim()) || null;
    const linkedLeadIds = new Set(groupedChats.map((chat) => Number(chat.lead_id)).filter(Boolean));
    const liveSessionIds = new Set(groupedChats.map((chat) => chat.session_id));
    const leadMessages: InboxThreadMessage[] = groupedLeads.flatMap((lead) => [
      ...((lead.source === "live-chat" && linkedLeadIds.has(lead.id)) ? [] : [{
        id: `lead-${lead.id}`,
        author: "customer" as const,
        body: lead.message,
        createdAt: lead.created_at,
        source: lead.source || "Website",
      }]),
      ...(lead.replies || []).map((reply) => ({
        id: `reply-${reply.id}`,
        author: "owner" as const,
        body: reply.body,
        createdAt: reply.created_at,
        source: "Email",
      })),
    ]);
    const liveMessages: InboxThreadMessage[] = groupedChats.flatMap((chat) => chat.messages.map((message) => ({
      id: `live-${chat.session_id}-${message.id}`,
      author: message.author === "owner" ? "owner" as const : "customer" as const,
      body: message.body,
      createdAt: message.created_at,
      source: "Live chat",
    })));
    const activeOnlyMessages: InboxThreadMessage[] = groupedActive
      .filter((visitor) => visitor.latest_chat_body && !liveSessionIds.has(visitor.session_id))
      .map((visitor) => ({
        id: `active-${visitor.session_id}-${visitor.latest_chat_at || visitor.created_at}`,
        author: visitor.latest_chat_author === "owner" ? "owner" as const : "customer" as const,
        body: visitor.latest_chat_body || "",
        createdAt: visitor.latest_chat_at || visitor.created_at,
        source: "Live chat",
      }));
    const messages = [...leadMessages, ...liveMessages, ...activeOnlyMessages]
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const replyLead = newestLeads.find((lead) => Boolean(lead.email)) || newestLeads[0] || null;
    const liveSessionId = newestChats[0]?.session_id || newestActive[0]?.session_id || null;
    const lastMessage = messages[messages.length - 1];
    const oldestMessage = messages[0];
    const fallbackActivity = newestChats[0]?.last_activity || newestActive[0]?.created_at || newestLeads[0]?.created_at || new Date().toISOString();
    const name = newestValue(newestChats[0]?.name, newestActive[0]?.contact_name, newestLeads[0]?.name) || (liveSessionId ? `Visitor ${shortSession(liveSessionId)}` : "Website visitor");
    const email = newestValue(newestChats[0]?.email, newestActive[0]?.contact_email, newestLeads.find((lead) => lead.email)?.email);
    const phone = newestValue(newestChats[0]?.phone, newestActive[0]?.contact_phone, newestLeads.find((lead) => lead.phone)?.phone);
    const identityKey = email ? `email-${normalizedIdentity(email)}` : phone ? `phone-${String(phone).replace(/\D/g, "")}` : liveSessionId ? `session-${liveSessionId}` : `lead-${Math.min(...groupedLeads.map((lead) => lead.id))}`;

    return {
      key: `conversation-${identityKey}`,
      name,
      company: newestValue(...newestLeads.map((lead) => lead.company)),
      email,
      phone,
      interest: newestValue(...newestLeads.map((lead) => lead.interest), groupedChats.length ? "Live website chat" : null),
      source: groupedChats.length || groupedActive.length ? "Live chat" : newestValue(...newestLeads.map((lead) => lead.source)) || "Website",
      leads: groupedLeads,
      liveChats: groupedChats,
      activeVisitors: groupedActive,
      replyLead,
      liveSessionId,
      sessionIds: Array.from(new Set([...groupedChats.map((chat) => chat.session_id), ...groupedActive.map((visitor) => visitor.session_id)])),
      pagePath: newestChats[0]?.page_path || newestActive[0]?.page_path || null,
      messages,
      lastActivity: lastMessage?.createdAt || fallbackActivity,
      firstActivity: oldestMessage?.createdAt || groupedChats.at(-1)?.created_at || groupedLeads[0]?.created_at || fallbackActivity,
      needsReply: Boolean(lastMessage && lastMessage.author !== "owner"),
    };
  }).sort((a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime());
}

function conversationDay(value: string) {
  try {
    return new Intl.DateTimeFormat("en-SG", { dateStyle: "medium" }).format(new Date(value));
  } catch {
    return value;
  }
}

export function DashboardLiveInbox({ initialSessionId }: { initialSessionId?: string | null }) {
  const { state, summary } = useDashboardSummary();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(Boolean(initialSessionId));
  const [searchQuery, setSearchQuery] = useState("");
  const [conversationFilter, setConversationFilter] = useState<"all" | "open" | "replied">("all");
  const [replyBody, setReplyBody] = useState("");
  const [replyState, setReplyState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [replyMessage, setReplyMessage] = useState("");
  const replyFieldRef = useRef<HTMLTextAreaElement>(null);
  const conversations = useMemo(
    () => buildInboxConversations(summary.leads, summary.liveConversations, summary.activeVisitors),
    [summary.activeVisitors, summary.leads, summary.liveConversations],
  );
  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return conversations.filter((conversation) => {
      const matchesFilter = conversationFilter === "all"
        || (conversationFilter === "open" && conversation.needsReply)
        || (conversationFilter === "replied" && !conversation.needsReply);
      const matchesQuery = !query || [
        conversation.name,
        conversation.company,
        conversation.email,
        conversation.phone,
        conversation.interest,
        ...conversation.messages.map((message) => message.body),
      ].some((value) => String(value || "").toLowerCase().includes(query));
      return matchesFilter && matchesQuery;
    });
  }, [conversationFilter, conversations, searchQuery]);
  const selectedConversation = useMemo(
    () => filteredConversations.find((conversation) => conversation.key === selectedKey) ?? filteredConversations[0],
    [filteredConversations, selectedKey],
  );

  useEffect(() => {
    if (!initialSessionId) return;
    const requestedConversation = conversations.find((conversation) => conversation.sessionIds.includes(initialSessionId));
    if (!requestedConversation) return;
    setConversationFilter("all");
    setSearchQuery("");
    setSelectedKey(requestedConversation.key);
    setMobileThreadOpen(true);
  }, [conversations, initialSessionId]);

  useEffect(() => {
    setReplyBody("");
    setReplyState("idle");
    setReplyMessage("");
  }, [selectedConversation?.key]);

  useEffect(() => {
    if (!selectedConversation?.liveSessionId) return;
    fetch(`${getApiBase()}/admin/live-chat`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: selectedConversation.liveSessionId }),
    }).catch(() => undefined);
  }, [selectedConversation?.key, selectedConversation?.liveSessionId]);

  async function sendReply() {
    if (!selectedConversation) return;
    setReplyState("sending");
    setReplyMessage("");
    try {
      const isLiveChat = Boolean(selectedConversation.liveSessionId);
      const response = await fetch(`${getApiBase()}${isLiveChat ? "/admin/live-chat" : "/admin/leads"}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(isLiveChat ? {
          sessionId: selectedConversation.liveSessionId,
          body: replyBody,
          pagePath: selectedConversation.pagePath || "/",
        } : {
          leadId: selectedConversation.replyLead?.id,
          body: replyBody,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Reply was not sent");
      setReplyBody("");
      setReplyState("sent");
      setReplyMessage(isLiveChat
        ? "Live chat reply sent and added to this conversation."
        : "Email reply sent and added to this conversation.");
    } catch (error) {
      setReplyState("error");
      setReplyMessage(error instanceof Error ? error.message : "Reply was not sent");
    }
  }

  if (state === "loading") return <LoadingPanel label="Inbox" />;
  if (state === "error") return <ErrorPanel />;

  return (
    <section className={mobileThreadOpen ? "inbox-workspace mobile-thread-open" : "inbox-workspace"} aria-label="Customer inbox">
      <header className="inbox-workspace-toolbar">
        <div>
          <span className="owner-kicker">Customer support</span>
          <h2>Inbox</h2>
          <p>One continuous conversation per customer, including every previous message.</p>
        </div>
        <button
          type="button"
          className="owner-primary inbox-new-message"
          disabled={!selectedConversation?.liveSessionId && !selectedConversation?.email}
          onClick={() => replyFieldRef.current?.focus()}
        >
          <span aria-hidden="true">＋</span> New message
        </button>
      </header>

      <div className="inbox-workspace-grid">
        <aside className="inbox-conversations" aria-label="Inbox conversations">
          <div className="inbox-conversations-head">
            <label className="inbox-conversation-select">
              <span>All conversations</span>
              <strong>{conversations.length}</strong>
            </label>
            <small className="inbox-merge-summary">
              {summary.leads.length} enquiries and {summary.liveConversations.length} live chats grouped by customer
            </small>
            <label className="inbox-search">
              <span aria-hidden="true">⌕</span>
              <span className="sr-only">Search conversations</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search name, email or message"
              />
            </label>
            <div className="inbox-filter-row" aria-label="Filter conversations">
              {(["all", "open", "replied"] as const).map((filter) => (
                <button
                  type="button"
                  className={conversationFilter === filter ? "active" : ""}
                  key={filter}
                  onClick={() => setConversationFilter(filter)}
                >
                  {filter === "all" ? "All" : filter === "open" ? "Needs reply" : "Replied"}
                </button>
              ))}
            </div>
          </div>

          <div className="inbox-conversation-scroll">
            {filteredConversations.length ? (
              filteredConversations.map((conversation) => {
                const latestMessage = conversation.messages[conversation.messages.length - 1];
                return (
                  <button
                    type="button"
                    className={conversation.key === selectedConversation?.key ? "inbox-conversation active" : "inbox-conversation"}
                    key={conversation.key}
                    onClick={() => {
                      setSelectedKey(conversation.key);
                      setMobileThreadOpen(true);
                    }}
                  >
                    <span className="inbox-avatar" aria-hidden="true">{avatarLabel(conversation.name)}</span>
                    <span className="inbox-conversation-copy">
                      <span className="inbox-conversation-line">
                        <strong>{conversation.name}</strong>
                        <time dateTime={conversation.lastActivity}>{timeAgo(conversation.lastActivity)}</time>
                      </span>
                      <small>{latestMessage?.body || "Website enquiry"}</small>
                      <em>
                        <span className={conversation.needsReply ? "inbox-state-dot" : "inbox-state-dot replied"} aria-hidden="true" />
                        {conversation.messages.length} messages · {conversation.liveSessionId ? "Live chat" : `${conversation.leads.length} ${conversation.leads.length === 1 ? "enquiry" : "enquiries"}`}
                      </em>
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="inbox-empty-search">
                <strong>No conversations found</strong>
                <span>Try a different search or filter.</span>
              </div>
            )}
          </div>
        </aside>

        <article className="inbox-thread-panel">
          {selectedConversation ? (
            <>
              <header className="inbox-thread-head">
                <button
                  type="button"
                  className="inbox-mobile-back"
                  onClick={() => setMobileThreadOpen(false)}
                  aria-label="Back to conversations"
                >
                  ←
                </button>
                <div className="inbox-thread-person">
                  <span className="inbox-avatar large" aria-hidden="true">{avatarLabel(selectedConversation.name)}</span>
                  <div>
                    <h3>{selectedConversation.name}</h3>
                    <span>{selectedConversation.company || selectedConversation.email || "Website visitor"}</span>
                  </div>
                </div>
                <div className="inbox-thread-actions">
                  {selectedConversation.email ? <a href={`mailto:${selectedConversation.email}`} title="Open in email app" aria-label="Open in email app">✉</a> : null}
                  <button type="button" title="Conversation history is saved" aria-label="Conversation history is saved">☆</button>
                  <span className={selectedConversation.needsReply ? "owner-status open" : "owner-status replied"}>
                    {selectedConversation.needsReply ? "Needs reply" : "Replied"}
                  </span>
                </div>
              </header>

              <div className="inbox-message-scroll">
                {selectedConversation.messages.map((message, index) => {
                  const previousMessage = selectedConversation.messages[index - 1];
                  const showDay = !previousMessage || conversationDay(previousMessage.createdAt) !== conversationDay(message.createdAt);
                  return (
                    <div className="inbox-thread-entry" key={message.id}>
                      {showDay ? <div className="inbox-day-divider"><span>{conversationDay(message.createdAt)}</span></div> : null}
                      <div className={message.author === "owner" ? "inbox-message-row owner" : "inbox-message-row customer"}>
                        {message.author === "customer" ? <span className="inbox-avatar small" aria-hidden="true">{avatarLabel(selectedConversation.name)}</span> : null}
                        <div>
                          <div className={message.author === "owner" ? "inbox-message-bubble owner" : "inbox-message-bubble customer"}>
                            <p>{message.body}</p>
                          </div>
                          <small>
                            {message.author === "owner" ? "Datacom team" : selectedConversation.name} · {formatDate(message.createdAt)} · {message.source}
                          </small>
                        </div>
                        {message.author === "owner" ? <span className="inbox-avatar small owner" aria-hidden="true">DC</span> : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="inbox-reply-box">
                <label>
                  <span className="sr-only">Reply message</span>
                  <textarea
                    ref={replyFieldRef}
                    value={replyBody}
                    onChange={(event) => setReplyBody(event.target.value)}
                    placeholder={selectedConversation.liveSessionId || selectedConversation.email ? "Type your message..." : "No reply channel is available."}
                    disabled={(!selectedConversation.liveSessionId && !selectedConversation.email) || replyState === "sending"}
                  />
                </label>
                <div className="inbox-reply-footer">
                  <span>
                    Message via <strong>{selectedConversation.liveSessionId ? "Live Chat" : selectedConversation.email || "unavailable"}</strong>
                  </span>
                  <button
                    type="button"
                    className="owner-primary"
                    onClick={sendReply}
                    disabled={(!selectedConversation.liveSessionId && !selectedConversation.email) || !replyBody.trim() || replyState === "sending"}
                  >
                    {replyState === "sending" ? "Sending..." : "Send"}
                  </button>
                </div>
                {replyMessage ? <div className={replyState === "sent" ? "owner-note" : "owner-error"} role="status">{replyMessage}</div> : null}
              </div>
            </>
          ) : (
            <div className="inbox-empty-thread">
              <span aria-hidden="true">✉</span>
              <strong>Select a conversation</strong>
              <p>Choose a customer to see their complete message history.</p>
            </div>
          )}
        </article>

        <aside className="inbox-contact-panel" aria-label="Customer details">
          {selectedConversation ? (
            <>
              <div className="inbox-contact-title">
                <h3>Contact details</h3>
                <span className={selectedConversation.needsReply ? "owner-status open" : "owner-status replied"}>
                  {selectedConversation.needsReply ? "Needs reply" : "Replied"}
                </span>
              </div>
              <div className="inbox-contact-profile">
                <span className="inbox-avatar xlarge" aria-hidden="true">{avatarLabel(selectedConversation.name)}</span>
                <strong>{selectedConversation.name}</strong>
                <span>{selectedConversation.company || "Website customer"}</span>
              </div>
              <dl className="inbox-contact-list">
                <div><dt>Email</dt><dd>{selectedConversation.email ? <a href={`mailto:${selectedConversation.email}`}>{selectedConversation.email}</a> : "Not provided"}</dd></div>
                <div><dt>Phone</dt><dd>{selectedConversation.phone || "Not provided"}</dd></div>
                <div><dt>Interested in</dt><dd>{selectedConversation.interest || "General enquiry"}</dd></div>
                <div><dt>Latest source</dt><dd>{selectedConversation.source}</dd></div>
                <div><dt>First contact</dt><dd>{formatDate(selectedConversation.firstActivity)}</dd></div>
                <div><dt>Last activity</dt><dd>{formatDate(selectedConversation.lastActivity)}</dd></div>
              </dl>
              <div className="inbox-contact-summary">
                <span>Conversation history</span>
                <strong>{selectedConversation.messages.length} messages</strong>
                <small>
                  {selectedConversation.leads.length} enquiries and {selectedConversation.liveChats.length} live chat sessions merged into one customer thread.
                </small>
              </div>
            </>
          ) : (
            <div className="inbox-empty-contact">Customer details will appear here.</div>
          )}
        </aside>
      </div>
    </section>
  );
}

export function DashboardLiveOrders() {
  const { state, summary } = useDashboardSummary();
  if (state === "loading") return <LoadingPanel label="Orders" />;
  if (state === "error") return <ErrorPanel />;

  const total = summary.orders.reduce((sum, order) => sum + Number(order.total_cents || 0), 0);

  return (
    <section className="dashboard-section">
      <div className="dashboard-grid four">
        <article className="owner-metric blue"><span>Sales</span><strong>{money(total)}</strong></article>
        <article className="owner-metric green"><span>Orders</span><strong>{summary.orders.length}</strong></article>
        <article className="owner-metric gray"><span>Average order value</span><strong>{summary.orders.length ? money(total / summary.orders.length) : "SGD 0.00"}</strong></article>
        <article className="owner-metric red"><span>Tracked carts</span><strong>{summary.recentEvents.filter((event) => /cart/i.test(event.title)).length}</strong></article>
      </div>
      <article className="owner-panel">
        <div className="owner-panel-heading">
          <div>
            <span className="owner-kicker">Sales</span>
            <h3>Orders</h3>
          </div>
        </div>
        {summary.orders.length ? (
          <div className="owner-table orders-table">
            <div className="owner-table-head">
              <span>Order</span><span>Date created</span><span>Customer</span><span>Payment</span><span>Status</span><span>Total</span>
            </div>
            {summary.orders.map((order) => (
              <div className="owner-table-row" key={order.id}>
                <span>{order.order_number}</span>
                <span>{formatDate(order.created_at)}</span>
                <span>{order.customer_name || order.customer_email || "-"}</span>
                <span><em className="owner-badge paid">{order.payment_status}</em></span>
                <span><em className="owner-badge fulfilled">{order.status}</em></span>
                <span>{money(order.total_cents, order.currency)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="owner-empty">No orders yet. Checkout/order capture is ready for the next payment-provider step.</div>
        )}
      </article>
    </section>
  );
}

export function DashboardLiveAnalytics({ onOpenConversation }: { onOpenConversation?: (sessionId: string) => void }) {
  const { state, summary } = useDashboardSummary();
  if (state === "loading") return <LoadingPanel label="Analytics" />;
  if (state === "error") return <ErrorPanel />;
  return <DashboardAnalytics activeNow={summary.activeNow} visitorsToday={summary.visitorsToday} realtimePanel={<ActiveVisitorsPanel visitors={summary.activeVisitors} onOpenConversation={onOpenConversation} />} />;
}
