import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { withPostgres } from "./postgres.mjs";
import { buildAnalyticsReport, normalizeAnalyticsRange } from "./analytics-report.mjs";
import { buildSeoAudit, getSearchConsoleReport } from "./seo-audit.mjs";
import {
  customerReplyNotification,
  getEmailNotificationStatus,
  leadNotification,
  saveOwnerNotificationRecipients,
  sendConfiguredEmail,
  sendOwnerNotification,
  testNotification,
} from "../api/_email.js";
import { requireAdmin } from "../api/_admin-auth.js";
import adminMediaHandler from "../api/admin/media.js";
import adminProductsHandler from "../api/admin/products.js";
import { listAdminProducts } from "../api/_product-admin.js";
import {
  cleanChatBody,
  cleanContactEmail,
  cleanContactName,
  cleanContactPhone,
  cleanSessionId,
  ensureLiveChatTables,
  isValidContactEmail,
  isValidContactPhone,
  mapLiveChatContact,
  mapVisitorMessage,
} from "../api/_live-chat.js";

const port = Number(process.env.BACKEND_PORT || 4000);
const host = process.env.BACKEND_HOST || "127.0.0.1";
const corsOrigin = process.env.CORS_ORIGIN || "*";

function apiPath(pathname) {
  if (pathname === "/api") return "/";
  return pathname.startsWith("/api/") ? pathname.slice(4) : pathname;
}

function json(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": corsOrigin,
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function centsFromPrice(value) {
  const amount = String(value || "0").replace(/[^\d.]/g, "");
  return Math.round(Number(amount || 0) * 100);
}

async function health(response) {
  const result = await withPostgres(async (db) => {
    const { rows } = await db.query("SELECT COUNT(*)::int AS count FROM products");
    return rows[0];
  });
  json(response, 200, { ok: true, database: "postgresql", products: result.count });
}

async function listProducts(response) {
  const products = await withPostgres((db) => listAdminProducts(db));
  json(response, 200, { products });
}

async function createProduct(request, response) {
  const payload = await readJson(request);
  const title = String(payload.title || "").trim();
  const slug = String(payload.slug || "").trim();
  if (!title || !slug) {
    json(response, 400, { error: "title and slug are required" });
    return;
  }

  const product = await withPostgres(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO products
        (slug, title, price_cents, currency, main_image_url, stock_status, seo_title, seo_description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, slug, title`,
      [
        slug,
        title,
        centsFromPrice(payload.price),
        payload.currency || "SGD",
        payload.image || null,
        payload.stock === "out" ? "out" : "in",
        payload.seoTitle || null,
        payload.seoDescription || null,
      ],
    );
    return rows[0];
  });
  json(response, 201, { product });
}

async function listLeads(response) {
  const leads = await withPostgres(async (db) => {
    const { rows } = await db.query(
      `SELECT id, name, company, email, phone, source, interest, message, status, created_at
       FROM leads
       ORDER BY created_at DESC
       LIMIT 100`,
    );
    return rows;
  });
  json(response, 200, { leads });
}

async function createLead(request, response) {
  const payload = await readJson(request);
  const name = String(payload.name || "").trim();
  const message = String(payload.message || "").trim();
  if (!name || !message) {
    json(response, 400, { error: "name and message are required" });
    return;
  }
  const metadata = payload.metadata && typeof payload.metadata === "object" ? payload.metadata : {};
  const details = [
    metadata.addons ? `Add-ons: ${metadata.addons}` : "",
    metadata.serviceCategory ? `Service Category: ${metadata.serviceCategory}` : "",
    metadata.pagePath ? `Page: ${metadata.pagePath}` : "",
  ].filter(Boolean);
  const storedMessage = details.length ? `${message}\n\n${details.join("\n")}` : message;

  const lead = await withPostgres(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO leads (name, company, email, phone, source, interest, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name`,
      [
        name,
        payload.company || null,
        payload.email || null,
        payload.phone || null,
        payload.source || "website",
        payload.interest || null,
        storedMessage,
      ],
    );
    return rows[0];
  });
  const notification = await sendOwnerNotification(
    leadNotification({
      name,
      company: payload.company,
      email: payload.email,
      phone: payload.phone,
      source: payload.source || "website",
      interest: payload.interest,
      message: storedMessage,
    }),
  );
  json(response, 201, { lead, notification });
}

async function listOrders(response) {
  const orders = await withPostgres(async (db) => {
    const { rows } = await db.query(
      `SELECT id, order_number, customer_name, customer_email, status, payment_status, total_cents, currency, created_at
       FROM orders
       ORDER BY created_at DESC
       LIMIT 100`,
    );
    return rows;
  });
  json(response, 200, { orders });
}

function mapEvent(event) {
  const label = String(event.event_name || "").replace(/_/g, " ");
  return {
    id: String(event.id),
    title: label.charAt(0).toUpperCase() + label.slice(1),
    detail: event.page_path || "Website",
    createdAt: event.created_at,
    metadata: event.metadata_json || {},
  };
}

async function attachReplies(db, leads) {
  const ids = leads.map((lead) => lead.id);
  if (!ids.length) return leads;

  const { rows } = await db.query(
    `SELECT id, lead_id, body, sent_to_email, created_at
     FROM lead_replies
     WHERE lead_id = ANY($1::bigint[])
     ORDER BY created_at ASC`,
    [ids],
  );

  return leads.map((lead) => ({
    ...lead,
    replies: rows.filter((reply) => reply.lead_id === lead.id),
  }));
}

async function analyticsSummary(response) {
  const summary = await withPostgres(async (db) => {
    await ensureLiveChatTables(db);
    const [active, today, totalEvents, deviceRows, locationRows, pageRows, activeVisitorRows, eventRows, leadRows, orderRows, liveConversationRows] =
      await Promise.all([
        db.query(
          `SELECT COUNT(DISTINCT COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id))::int AS count
           FROM analytics_events
           WHERE created_at >= NOW() - INTERVAL '5 minutes'`,
        ),
        db.query(
          `SELECT COUNT(DISTINCT COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id))::int AS count
           FROM analytics_events
           WHERE created_at >= date_trunc('day', NOW())`,
        ),
        db.query(
          `SELECT COUNT(*)::int AS count
           FROM analytics_events
           WHERE created_at >= date_trunc('day', NOW())`,
        ),
        db.query(
          `SELECT COALESCE(device_type, 'Unknown') AS label, COUNT(*)::int AS count
           FROM analytics_events
           WHERE created_at >= NOW() - INTERVAL '24 hours'
           GROUP BY COALESCE(device_type, 'Unknown')
           ORDER BY count DESC
           LIMIT 6`,
        ),
        db.query(
          `SELECT COALESCE(country, 'Unknown') AS label, COUNT(*)::int AS count
           FROM analytics_events
           WHERE created_at >= NOW() - INTERVAL '24 hours'
           GROUP BY COALESCE(country, 'Unknown')
           ORDER BY count DESC
           LIMIT 6`,
        ),
        db.query(
          `SELECT COALESCE(page_path, '/') AS label, COUNT(*)::int AS count
           FROM analytics_events
           WHERE created_at >= NOW() - INTERVAL '24 hours'
           GROUP BY COALESCE(page_path, '/')
           ORDER BY count DESC
           LIMIT 8`,
        ),
        db.query(
          `WITH active_events AS (
             SELECT COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id) AS visitor_id,
                    event_name, page_path, device_type, country, region,
                    metadata_json ->> 'city' AS city,
                    created_at
             FROM analytics_events
             WHERE created_at >= NOW() - INTERVAL '5 minutes'
           ),
           latest_active AS (
             SELECT DISTINCT ON (visitor_id) *
             FROM active_events
             WHERE visitor_id IS NOT NULL
             ORDER BY visitor_id, created_at DESC
           ),
           activity_counts AS (
             SELECT COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id) AS visitor_id,
                    COUNT(*)::int AS actions
             FROM analytics_events
             WHERE created_at >= NOW() - INTERVAL '24 hours'
             GROUP BY COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id)
           ),
           latest_messages AS (
             SELECT DISTINCT ON (session_id)
                    session_id, author, body, created_at
             FROM visitor_messages
             ORDER BY session_id, created_at DESC
           ),
           unread_messages AS (
             SELECT session_id, COUNT(*)::int AS unread_chat_count
             FROM visitor_messages
             WHERE author = 'visitor' AND read_by_owner_at IS NULL
             GROUP BY session_id
           )
           SELECT latest_active.visitor_id AS session_id,
                  latest_active.event_name,
                  latest_active.page_path,
                  COALESCE(latest_active.device_type, 'Unknown') AS device_type,
                  COALESCE(latest_active.country, 'Unknown') AS country,
                  latest_active.region,
                  latest_active.city,
                  latest_active.created_at,
                  COALESCE(activity_counts.actions, 1) AS actions,
                  latest_messages.author AS latest_chat_author,
                  latest_messages.body AS latest_chat_body,
                  latest_messages.created_at AS latest_chat_at,
                  COALESCE(unread_messages.unread_chat_count, 0) AS unread_chat_count,
                  live_chat_contacts.name AS contact_name,
                  live_chat_contacts.email AS contact_email,
                  live_chat_contacts.phone AS contact_phone
           FROM latest_active
           LEFT JOIN activity_counts ON activity_counts.visitor_id = latest_active.visitor_id
           LEFT JOIN latest_messages ON latest_messages.session_id = latest_active.visitor_id
           LEFT JOIN unread_messages ON unread_messages.session_id = latest_active.visitor_id
           LEFT JOIN live_chat_contacts ON live_chat_contacts.session_id = latest_active.visitor_id
           ORDER BY latest_active.created_at DESC
           LIMIT 20`,
        ),
        db.query(
          `SELECT id, event_name, page_path, metadata_json, created_at
           FROM analytics_events
           ORDER BY created_at DESC
           LIMIT 20`,
        ),
        db.query(
          `SELECT id, name, company, email, phone, source, interest, message, status, created_at
           FROM leads
           ORDER BY created_at DESC
           LIMIT 100`,
        ),
        db.query(
          `SELECT id, order_number, customer_name, customer_email, status,
                  payment_status, total_cents, currency, created_at
           FROM orders
           ORDER BY created_at DESC
           LIMIT 20`,
        ),
        db.query(
          `SELECT live_chat_contacts.session_id,
                  live_chat_contacts.name,
                  live_chat_contacts.email,
                  live_chat_contacts.phone,
                  live_chat_contacts.lead_id,
                  live_chat_contacts.page_path,
                  live_chat_contacts.created_at,
                  COALESCE(
                    JSON_AGG(
                      JSON_BUILD_OBJECT(
                        'id', visitor_messages.id,
                        'session_id', visitor_messages.session_id,
                        'author', visitor_messages.author,
                        'body', visitor_messages.body,
                        'page_path', visitor_messages.page_path,
                        'created_at', visitor_messages.created_at
                      ) ORDER BY visitor_messages.created_at ASC
                    ) FILTER (WHERE visitor_messages.id IS NOT NULL),
                    '[]'::json
                  ) AS messages,
                  COUNT(*) FILTER (
                    WHERE visitor_messages.author = 'visitor'
                      AND visitor_messages.read_by_owner_at IS NULL
                  )::int AS unread_count,
                  COALESCE(MAX(visitor_messages.created_at), live_chat_contacts.created_at) AS last_activity
           FROM live_chat_contacts
           LEFT JOIN visitor_messages ON visitor_messages.session_id = live_chat_contacts.session_id
           GROUP BY live_chat_contacts.session_id,
                    live_chat_contacts.name,
                    live_chat_contacts.email,
                    live_chat_contacts.phone,
                    live_chat_contacts.lead_id,
                    live_chat_contacts.page_path,
                    live_chat_contacts.created_at
           ORDER BY last_activity DESC
           LIMIT 100`,
        ),
      ]);

    const notifications = [
      ...leadRows.rows.map((lead) => ({
        id: `lead-${lead.id}`,
        title: "New website enquiry",
        detail: `${lead.name}${lead.company ? ` - ${lead.company}` : ""}`,
        createdAt: lead.created_at,
        type: "lead",
      })),
      ...eventRows.rows
        .filter((event) => ["add_to_cart", "checkout_click", "product_view", "search"].includes(event.event_name))
        .slice(0, 10)
        .map((event) => ({ ...mapEvent(event), type: "activity" })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 12);

    const leads = await attachReplies(db, leadRows.rows);

    return {
      activeNow: active.rows[0]?.count || 0,
      visitorsToday: today.rows[0]?.count || 0,
      eventsToday: totalEvents.rows[0]?.count || 0,
      devices: deviceRows.rows,
      locations: locationRows.rows,
      topPages: pageRows.rows,
      activeVisitors: activeVisitorRows.rows,
      recentEvents: eventRows.rows.map(mapEvent),
      leads,
      liveConversations: liveConversationRows.rows,
      orders: orderRows.rows,
      notifications,
    };
  });
  json(response, 200, summary);
}

async function analyticsReport(requestUrl, response) {
  const days = normalizeAnalyticsRange(requestUrl.searchParams.get("days"));
  const report = await withPostgres((db) => buildAnalyticsReport(db, days));
  json(response, 200, report);
}

async function seoAudit(response) {
  const audit = await withPostgres((db) => buildSeoAudit(db));
  json(response, 200, audit);
}

async function searchConsoleReport(requestUrl, response) {
  const days = normalizeAnalyticsRange(requestUrl.searchParams.get("days"));
  json(response, 200, await getSearchConsoleReport(days));
}

async function createAnalyticsEvent(request, response) {
  const payload = await readJson(request);
  const eventName = String(payload.eventName || "").trim();
  if (!eventName) {
    json(response, 400, { error: "eventName is required" });
    return;
  }

  const event = await withPostgres(async (db) => {
    const sessionId = payload.sessionId || randomUUID();
    const headerValue = (name) => {
      const value = request.headers[name];
      return String(Array.isArray(value) ? value[0] : value || "").trim() || null;
    };
    const cloudflareCountry = headerValue("cf-ipcountry");
    const country = cloudflareCountry && !["XX", "T1"].includes(cloudflareCountry.toUpperCase())
      ? cloudflareCountry.toUpperCase()
      : payload.country || null;
    const region = headerValue("cf-region") || headerValue("cf-region-code") || payload.region || null;
    const city = headerValue("cf-ipcity") || payload.city || null;
    const metadata = {
      ...(payload.metadata && typeof payload.metadata === "object" ? payload.metadata : {}),
      ...(city ? { city } : {}),
      ...(headerValue("cf-timezone") ? { timezone: headerValue("cf-timezone") } : {}),
    };
    const { rows } = await db.query(
      `INSERT INTO analytics_events
        (session_id, event_name, page_path, device_type, country, region, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        sessionId,
        eventName,
        payload.pagePath || null,
        payload.deviceType || null,
        country,
        region,
        Object.keys(metadata).length ? JSON.stringify(metadata) : null,
      ],
    );
    return { id: rows[0].id, sessionId };
  });
  json(response, 201, { event });
}

async function notificationStatus(response) {
  json(response, 200, await getEmailNotificationStatus());
}

async function sendTestNotification(response) {
  const status = await getEmailNotificationStatus();
  if (!status.connected) {
    json(response, 400, { ...status, error: "Email provider is not connected" });
    return;
  }

  const result = await sendOwnerNotification(testNotification());
  json(response, result.sent ? 200 : 502, { ...(await getEmailNotificationStatus()), test: result });
}

async function serveMedia(pathname, response) {
  const storedName = decodeURIComponent(pathname.slice("/media/".length));
  if (!/^[a-z0-9][a-z0-9-]*\.(?:gif|jpe?g|png|webp)$/.test(storedName)) {
    json(response, 404, { error: "Not found" });
    return;
  }

  const uploadDirectory = resolve(process.env.UPLOADS_DIR || "var/uploads");
  const filePath = resolve(uploadDirectory, storedName);
  try {
    const file = await stat(filePath);
    if (!file.isFile()) throw new Error("Not a file");
  } catch {
    json(response, 404, { error: "Not found" });
    return;
  }

  const contentTypes = {
    ".gif": "image/gif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  response.writeHead(200, {
    "cache-control": "public, max-age=31536000, immutable",
    "content-type": contentTypes[extname(storedName)] || "application/octet-stream",
    "x-content-type-options": "nosniff",
  });
  createReadStream(filePath).pipe(response);
}

async function saveNotificationRecipients(request, response) {
  const payload = await readJson(request);
  try {
    await saveOwnerNotificationRecipients(payload.recipients || payload.emailRecipients || "");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Invalid email address:")) {
      json(response, 400, { ...(await getEmailNotificationStatus()), error: error.message });
      return;
    }
    throw error;
  }
  json(response, 200, await getEmailNotificationStatus());
}

async function replyToLead(request, response) {
  const payload = await readJson(request);
  const leadId = Number(payload.leadId);
  const body = String(payload.body || "").trim();
  if (!Number.isInteger(leadId) || leadId <= 0) return json(response, 400, { error: "leadId is required" });
  if (!body) return json(response, 400, { error: "Reply message is required" });

  const result = await withPostgres(async (db) => {
    const { rows } = await db.query(
      `SELECT id, name, email
       FROM leads
       WHERE id = $1
       LIMIT 1`,
      [leadId],
    );
    const lead = rows[0];
    if (!lead) return { status: 404, body: { error: "Lead not found" } };
    if (!lead.email) return { status: 400, body: { error: "Customer email is missing" } };

    const message = customerReplyNotification({ customerName: lead.name, body });
    const email = await sendConfiguredEmail({
      to: lead.email,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    if (!email.sent) return { status: 502, body: { error: email.error || "Email reply was not sent", email } };

    const replyRows = await db.query(
      `INSERT INTO lead_replies (lead_id, body, sent_to_email)
       VALUES ($1, $2, $3)
       RETURNING id, lead_id, body, sent_to_email, created_at`,
      [lead.id, body, lead.email],
    );
    await db.query(
      `UPDATE leads
       SET status = 'replied', updated_at = NOW()
       WHERE id = $1`,
      [lead.id],
    );
    await db.query(
      `INSERT INTO admin_activity (actor, action, target_type, target_id)
       VALUES ($1, $2, $3, $4)`,
      [process.env.DASHBOARD_USERNAME || "owner", "reply_lead", "lead", String(lead.id)],
    );

    return { status: 200, body: { reply: replyRows.rows[0], email } };
  });

  json(response, result.status, result.body);
}

async function getVisitorMessages(request, response) {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  const sessionId = cleanSessionId(url.searchParams.get("sessionId"));
  if (!sessionId) return json(response, 400, { error: "sessionId is required" });

  const result = await withPostgres(async (db) => {
    await ensureLiveChatTables(db);
    const [messageRows, contactRows] = await Promise.all([
      db.query(
      `SELECT id, session_id, author, body, page_path, created_at
       FROM visitor_messages
       WHERE session_id = $1
       ORDER BY created_at ASC
       LIMIT 120`,
      [sessionId],
      ),
      db.query(
        `SELECT session_id, name, email, phone, page_path, created_at
         FROM live_chat_contacts
         WHERE session_id = $1`,
        [sessionId],
      ),
    ]);
    await db.query(
      `UPDATE visitor_messages
       SET read_by_visitor_at = COALESCE(read_by_visitor_at, NOW())
       WHERE session_id = $1 AND author = 'owner'`,
      [sessionId],
    );
    return {
      messages: messageRows.rows.map(mapVisitorMessage),
      profile: mapLiveChatContact(contactRows.rows[0]),
    };
  });

  json(response, 200, result);
}

async function createVisitorProfile(request, response) {
  const payload = await readJson(request);
  const sessionId = cleanSessionId(payload.sessionId);
  const name = cleanContactName(payload.name);
  const email = cleanContactEmail(payload.email);
  const phone = cleanContactPhone(payload.phone);
  const firstMessage = cleanChatBody(payload.message);
  const pagePath = String(payload.pagePath || "").slice(0, 500) || null;

  if (!sessionId) return json(response, 400, { error: "Session is required. Please refresh and try again." });
  if (!name) return json(response, 400, { error: "Name is required." });
  if (!email) return json(response, 400, { error: "Email is required." });
  if (!isValidContactEmail(email)) return json(response, 400, { error: "Enter a valid email address." });
  if (!phone) return json(response, 400, { error: "Phone number is required." });
  if (!isValidContactPhone(phone)) return json(response, 400, { error: "Enter a valid phone number." });
  if (!firstMessage) return json(response, 400, { error: "Message is required." });

  const storedLeadMessage = `${firstMessage}\n\nPage: ${pagePath || "/"}\nChat session: ${sessionId}`;
  const result = await withPostgres(async (db) => {
    await ensureLiveChatTables(db);
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const existingRows = await client.query(
        `SELECT session_id, name, email, phone, page_path, created_at
         FROM live_chat_contacts
         WHERE session_id = $1`,
        [sessionId],
      );
      if (existingRows.rows[0]) {
        await client.query("COMMIT");
        return { created: false, profile: mapLiveChatContact(existingRows.rows[0]), message: null };
      }

      const leadRows = await client.query(
        `INSERT INTO leads (name, email, phone, source, interest, message)
         VALUES ($1, $2, $3, 'live-chat', 'Live website chat', $4)
         RETURNING id`,
        [name, email, phone, storedLeadMessage],
      );
      const contactRows = await client.query(
        `INSERT INTO live_chat_contacts (session_id, name, email, phone, lead_id, page_path)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING session_id, name, email, phone, page_path, created_at`,
        [sessionId, name, email, phone, leadRows.rows[0].id, pagePath],
      );
      const messageRows = await client.query(
        `INSERT INTO visitor_messages (session_id, author, body, page_path, read_by_visitor_at)
         VALUES ($1, 'visitor', $2, $3, NOW())
         RETURNING id, session_id, author, body, page_path, created_at`,
        [sessionId, firstMessage, pagePath],
      );
      await client.query(
        `INSERT INTO analytics_events (session_id, event_name, page_path, metadata_json)
         VALUES ($1, 'live_chat_contact_submitted', $2, $3)`,
        [sessionId, pagePath, JSON.stringify({ source: "website_chat", profileSubmitted: true })],
      );
      await client.query("COMMIT");
      return {
        created: true,
        profile: mapLiveChatContact(contactRows.rows[0]),
        message: mapVisitorMessage(messageRows.rows[0]),
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  const notification = result.created
    ? await sendOwnerNotification(leadNotification({
      name,
      email,
      phone,
      source: "Live website chat",
      interest: "Live website chat",
      message: storedLeadMessage,
    }))
    : { sent: false, skipped: true, reason: "Contact was already registered" };

  json(response, result.created ? 201 : 200, { ...result, notification });
}

async function createVisitorMessage(request, response) {
  const payload = await readJson(request);
  const sessionId = cleanSessionId(payload.sessionId);
  const body = cleanChatBody(payload.body);
  const pagePath = String(payload.pagePath || "").slice(0, 500) || null;
  if (!sessionId) return json(response, 400, { error: "sessionId is required" });
  if (!body) return json(response, 400, { error: "Message is required" });

  const message = await withPostgres(async (db) => {
    await ensureLiveChatTables(db);
    const contactRows = await db.query(
      `SELECT session_id FROM live_chat_contacts WHERE session_id = $1`,
      [sessionId],
    );
    if (!contactRows.rows[0]) return null;
    const { rows } = await db.query(
      `INSERT INTO visitor_messages (session_id, author, body, page_path, read_by_visitor_at)
       VALUES ($1, 'visitor', $2, $3, NOW())
       RETURNING id, session_id, author, body, page_path, created_at`,
      [sessionId, body, pagePath],
    );
    await db.query(
      `INSERT INTO analytics_events (session_id, event_name, page_path, metadata_json)
       VALUES ($1, 'visitor_chat_message', $2, $3)`,
      [sessionId, pagePath, JSON.stringify({ source: "website_chat" })],
    );
    return mapVisitorMessage(rows[0]);
  });

  if (!message) return json(response, 403, { error: "Submit your contact details before starting the chat." });

  json(response, 201, { message });
}

async function createOwnerVisitorMessage(request, response) {
  const payload = await readJson(request);
  const sessionId = cleanSessionId(payload.sessionId);
  const body = cleanChatBody(payload.body);
  const pagePath = String(payload.pagePath || "").slice(0, 500) || null;
  if (!sessionId) return json(response, 400, { error: "sessionId is required" });
  if (!body) return json(response, 400, { error: "Message is required" });

  const message = await withPostgres(async (db) => {
    await ensureLiveChatTables(db);
    const { rows } = await db.query(
      `INSERT INTO visitor_messages (session_id, author, body, page_path, read_by_owner_at)
       VALUES ($1, 'owner', $2, $3, NOW())
       RETURNING id, session_id, author, body, page_path, created_at`,
      [sessionId, body, pagePath],
    );
    await db.query(
      `INSERT INTO admin_activity (actor, action, target_type, target_id, metadata_json)
       VALUES ($1, 'message_live_visitor', 'visitor_session', $2, $3)`,
      [process.env.DASHBOARD_USERNAME || "owner", sessionId, JSON.stringify({ pagePath })],
    );
    return mapVisitorMessage(rows[0]);
  });

  json(response, 201, { message });
}

async function markVisitorMessagesRead(request, response) {
  const payload = await readJson(request);
  const sessionId = cleanSessionId(payload.sessionId);
  if (!sessionId) return json(response, 400, { error: "sessionId is required" });

  const readCount = await withPostgres(async (db) => {
    await ensureLiveChatTables(db);
    const result = await db.query(
      `UPDATE visitor_messages
       SET read_by_owner_at = COALESCE(read_by_owner_at, NOW())
       WHERE session_id = $1 AND author = 'visitor' AND read_by_owner_at IS NULL`,
      [sessionId],
    );
    return result.rowCount || 0;
  });

  json(response, 200, { readCount });
}

const server = createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    json(response, 204, {});
    return;
  }

  try {
    const url = new URL(request.url || "/", `http://${request.headers.host}`);
    const pathname = apiPath(url.pathname);

    if (request.method === "GET" && pathname === "/health") return await health(response);
    if (request.method === "GET" && pathname.startsWith("/media/")) return await serveMedia(pathname, response);
    if (request.method === "GET" && pathname === "/products") return await listProducts(response);
    if (request.method === "POST" && pathname === "/products") {
      if (!requireAdmin(request, response)) return;
      return await createProduct(request, response);
    }
    if (request.method === "GET" && pathname === "/leads") {
      if (!requireAdmin(request, response)) return;
      return await listLeads(response);
    }
    if (request.method === "POST" && pathname === "/leads") return await createLead(request, response);
    if (request.method === "GET" && pathname === "/orders") {
      if (!requireAdmin(request, response)) return;
      return await listOrders(response);
    }
    if (pathname === "/admin/products") return await adminProductsHandler(request, response);
    if (pathname === "/admin/media") return await adminMediaHandler(request, response);
    if (request.method === "GET" && pathname === "/admin/notifications") {
      if (!requireAdmin(request, response)) return;
      return await notificationStatus(response);
    }
    if (request.method === "PUT" && pathname === "/admin/notifications") {
      if (!requireAdmin(request, response)) return;
      return await saveNotificationRecipients(request, response);
    }
    if (request.method === "POST" && pathname === "/admin/notifications") {
      if (!requireAdmin(request, response)) return;
      return await sendTestNotification(response);
    }
    if (request.method === "POST" && pathname === "/admin/leads") {
      if (!requireAdmin(request, response)) return;
      return await replyToLead(request, response);
    }
    if (request.method === "GET" && pathname === "/live-chat/messages") return await getVisitorMessages(request, response);
    if (request.method === "POST" && pathname === "/live-chat/profile") return await createVisitorProfile(request, response);
    if (request.method === "POST" && pathname === "/live-chat/messages") return await createVisitorMessage(request, response);
    if (request.method === "POST" && pathname === "/admin/live-chat") {
      if (!requireAdmin(request, response)) return;
      return await createOwnerVisitorMessage(request, response);
    }
    if (request.method === "PATCH" && pathname === "/admin/live-chat") {
      if (!requireAdmin(request, response)) return;
      return await markVisitorMessagesRead(request, response);
    }
    if (request.method === "GET" && pathname === "/analytics/summary") {
      if (!requireAdmin(request, response)) return;
      return await analyticsSummary(response);
    }
    if (request.method === "GET" && pathname === "/analytics/report") {
      if (!requireAdmin(request, response)) return;
      return await analyticsReport(url, response);
    }
    if (request.method === "GET" && pathname === "/admin/seo-audit") {
      if (!requireAdmin(request, response)) return;
      return await seoAudit(response);
    }
    if (request.method === "GET" && pathname === "/admin/search-console") {
      if (!requireAdmin(request, response)) return;
      return await searchConsoleReport(url, response);
    }
    if (request.method === "POST" && pathname === "/analytics/events") return await createAnalyticsEvent(request, response);

    json(response, 404, { error: "Not found" });
  } catch (error) {
    json(response, 500, { error: error instanceof Error ? error.message : "Unexpected error" });
  }
});

server.listen(port, host, () => {
  console.log(`Datacom PostgreSQL backend listening on http://${host}:${port}`);
});
