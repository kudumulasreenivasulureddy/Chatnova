/**
 * Optional PostgreSQL + LISTEN/NOTIFY adapter configuration.
 *
 * Out of the box, Chatnova runs on Node's built-in ACID SQLite WAL engine
 * (backend/db/databaseEngine.js) with zero external setup required.
 *
 * To connect an external PostgreSQL database server (Neon, Supabase, Render Postgres,
 * AWS RDS, or the local docker-compose postgres service):
 *   1. npm install pg   (inside backend/)
 *   2. Set DATABASE_URL=postgres://user:pass@host:5432/chatnova
 *   3. Use initPostgresBridge() for cross-instance real-time LISTEN/NOTIFY fan-out.
 */

export function isPostgresConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

export async function initPostgresBridge(onNotify) {
  if (!isPostgresConfigured()) return { enabled: false, reason: "DATABASE_URL not set" };
  try {
    const pg = await import("pg");
    const Client = pg.default?.Client || pg.Client;
    const Pool = pg.default?.Pool || pg.Pool;

    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.DATABASE_POOL_MAX || 10),
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS chatnova_rt_events (
        seq BIGSERIAL PRIMARY KEY,
        collection TEXT NOT NULL,
        record_id TEXT NOT NULL,
        op TEXT NOT NULL,
        payload JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const listener = new Client({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
    });
    await listener.connect();
    await listener.query("LISTEN chatnova_db_changes");
    listener.on("notification", (msg) => {
      try {
        const parsed = msg.payload ? JSON.parse(msg.payload) : null;
        if (parsed && typeof onNotify === "function") onNotify(parsed);
      } catch {}
    });

    return {
      enabled: true,
      pool,
      listener,
      async publishChange(evt) {
        await pool.query(
          "INSERT INTO chatnova_rt_events (collection, record_id, op, payload) VALUES ($1, $2, $3, $4)",
          [evt.collection, evt.recordId, evt.op, JSON.stringify(evt)]
        );
        await pool.query("SELECT pg_notify('chatnova_db_changes', $1)", [JSON.stringify({
          seq: evt.seq,
          collection: evt.collection,
          recordId: evt.recordId,
          op: evt.op,
          chatId: evt.chatId || null,
          ownerId: evt.ownerId || null,
          createdAt: evt.createdAt || Date.now(),
        })]);
      },
      async close() {
        await listener.end().catch(() => {});
        await pool.end().catch(() => {});
      },
    };
  } catch (e) {
    console.warn("[database] DATABASE_URL is set, but 'pg' could not connect:", e.message);
    return { enabled: false, reason: e.message };
  }
}
