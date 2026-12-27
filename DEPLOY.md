# Deploying Chatnova (Realtime Server + Database + Frontend)

Chatnova runs as a single Node.js 24 service combining the Express REST API, Socket.IO real-time server, SQLite WAL database engine (with Change Data Capture + SSE streams), and the built React frontend.

## Option 1 — Local / LAN Multi-Device (Zero Config)

```bash
npm run build
npm start
```

- Opens on `http://localhost:4000`
- Prints your Wi-Fi / LAN URL (e.g. `http://192.168.x.x:4000`) so phones and other devices can connect live immediately.
- Click the **Live** pill next to **Chatnova** in the app to view RTT latency, online devices, live CDC database feed, and scan a QR code from another device.
- Existing `backend/data/db.json` is automatically migrated to `backend/data/chatnova.db` (SQLite WAL) on first boot.

## Option 2 — Render Blueprint (Single Service)

1. Push this repo to GitHub.
2. On **Render.com** -> **New** -> **Blueprint** -> select the repo (reads `render.yaml`).
3. Wait for build (`NODE_VERSION=24`); health check runs at `/api/health`.
4. Update `RP_ID` and `RP_ORIGIN` to match your final Render URL.

## Option 3 — Docker / Docker Compose (Chatnova + PostgreSQL 16 + Redis 7)

Single container (SQLite WAL):
```bash
docker build -t chatnova .
docker run -p 4000:4000 -v chatnova_data:/app/backend/data chatnova
```

Full multi-service stack (PostgreSQL + Redis):
```bash
docker compose up --build
```

> Note: To enable external PostgreSQL `LISTEN/NOTIFY` and horizontal Redis Socket.IO scaling, install `pg`, `@socket.io/redis-adapter`, and `redis` inside `backend/` and set `DATABASE_URL` / `REDIS_URL`.

## Real-Time Database & Sync APIs

All endpoints require `Authorization: Bearer <token>` (except `/api/health`).

- `GET /api/health` — Public health, uptime, DB engine (`sqlite-wal`), CDC seq, and socket stats
- `GET /api/presence` — Online users and `lastSeen` timestamps
- `GET /api/realtime/status` — Live server status, LAN URLs, online devices, and DB info
- `GET /api/realtime/metrics` — Runtime memory, Socket.IO, and DB throughput metrics
- `GET /api/realtime/openapi.json` — OpenAPI 3.0 spec for the real-time & DB APIs
- `GET /api/realtime/db/stats` — Indexed collection counts, WAL/DB sizes, CDC sequence
- `GET /api/realtime/db/changes?collection=&sinceSeq=&limit=` — Authorized CDC change feed
- `GET /api/realtime/db/stream?collections=...` — Live Server-Sent Events (SSE) push stream
- `GET /api/realtime/db/collections/:collection` — Fast SQLite-indexed paginated query
- `POST /api/realtime/db/sync` — Batch multi-collection delta sync across devices
- `POST /api/realtime/db/backup` — Online atomic SQLite snapshot (`VACUUM INTO`)
- `GET /api/realtime/db/backups` — List database snapshots
- `POST /api/realtime/db/checkpoint` — Flush SQLite WAL frames into main DB file

## Production Security Notes
- Set strong random `JWT_SECRET` and `JWT_REFRESH_SECRET` values in production.
- Configure `CORS_ORIGIN` to your production domain(s).
- Demo OTP is `1234` until an SMS provider (`SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID`) is connected.
- Runtime databases (`*.db`, `*-wal`, `*-shm`, `db.json`), `.env`, and uploaded files are excluded from Git by `.gitignore`.
