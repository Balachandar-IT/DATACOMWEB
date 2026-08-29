export async function ensureLiveChatTables(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS visitor_messages (
      id BIGSERIAL PRIMARY KEY,
      session_id VARCHAR(120) NOT NULL,
      author VARCHAR(20) NOT NULL CHECK (author IN ('owner', 'visitor')),
      body TEXT NOT NULL,
      page_path VARCHAR(500),
      read_by_owner_at TIMESTAMPTZ,
      read_by_visitor_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query("CREATE INDEX IF NOT EXISTS visitor_messages_session_id_index ON visitor_messages (session_id)");
  await db.query("CREATE INDEX IF NOT EXISTS visitor_messages_created_at_index ON visitor_messages (created_at)");
  await db.query("CREATE INDEX IF NOT EXISTS visitor_messages_author_index ON visitor_messages (author)");
  await db.query(`
    CREATE TABLE IF NOT EXISTS live_chat_contacts (
      session_id VARCHAR(120) PRIMARY KEY,
      name VARCHAR(180) NOT NULL,
      email VARCHAR(255) NOT NULL,
      phone VARCHAR(80) NOT NULL,
      lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
      page_path VARCHAR(500),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query("CREATE INDEX IF NOT EXISTS live_chat_contacts_email_index ON live_chat_contacts (email)");
}

export function cleanSessionId(value) {
  return String(value || "").trim().slice(0, 120);
}

export function cleanChatBody(value) {
  return String(value || "").trim().slice(0, 2000);
}

export function cleanContactName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 180);
}

export function cleanContactEmail(value) {
  return String(value || "").trim().toLowerCase().slice(0, 255);
}

export function cleanContactPhone(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 80);
}

export function isValidContactEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidContactPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 18;
}

export function mapVisitorMessage(row) {
  return {
    id: Number(row.id),
    sessionId: row.session_id,
    author: row.author,
    body: row.body,
    pagePath: row.page_path,
    createdAt: row.created_at,
  };
}

export function mapLiveChatContact(row) {
  if (!row) return null;
  return {
    sessionId: row.session_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    pagePath: row.page_path,
    createdAt: row.created_at,
  };
}
