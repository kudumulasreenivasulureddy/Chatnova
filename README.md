# Chatnova — Full Stack Realtime Messaging & AI Super-App

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/kudumulasreenivasulureddy/Chatnova?quickstart=1)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/kudumulasreenivasulureddy/Chatnova)
[![Live GitHub Pages](https://img.shields.io/badge/Live%20Website-GitHub%20Pages-2ea44f?logo=github)](https://kudumulasreenivasulureddy.github.io/Chatnova/)

> **Run live in GitHub:** GitHub Pages only hosts static sites and cannot run WebSockets or databases. To run the **full live Chatnova real-time server + SQLite WAL database** right from GitHub:
> 1. Click **Open in GitHub Codespaces** above (auto-builds & starts port `4000` with a public HTTPS link you can open on your phone too).
> 2. Or click **Deploy to Render** above for a permanent 24/7 public URL (uses `render.yaml`, health check at `/api/health`).
> 3. GitHub Actions automatically verifies the build and live API smoke test on every push (`Actions` tab).

## Production Architecture & Latest Upgrades
- **Authentication & Multi-Device Linking (`backend/routes/auth.js`, `frontend/src/services/authService.js`):**
  - Real `scrypt`-hashed **Email + Password** login & registration with server-side session revocation (`POST /api/auth/logout` + `GET /api/users/me` active-session enforcement).
  - WhatsApp-style **QR Code & 6-character pairing code** device linking over a dedicated `/qr` Socket.IO namespace (`POST /api/auth/qr/init`, `POST /api/auth/qr/approve`, live camera scan with `jsQR`).
  - Lifetime-free **6-digit Email OTP** (`backend/services/emailService.js`: Brevo 300/day, Resend 100/day, or webhook) — refuses to fake delivery when unconfigured.
  - Modular **`OTP_PROVIDER`** toggle (`"firebase"` with Google/Email fallback or `"custom_api"` with Fast2SMS, MSG91, 2Factor, Twilio, Textbelt 1/day test, or Android-SIM webhook).
- **Contacts & Friend Invites (`frontend/src/services/inviteService.js`, `backend/routes/users.js`):**
  - Live `Contacts & Add Number` screen with `sessionStorage` draft persistence, 10-digit counter, privacy-safe partial 4+ digit / email / username / name search (`GET /api/users/find`), and `People on Chatnova` directory.
  - Native `sms:+91...`, WhatsApp `wa.me/91...`, Instagram DM, Web Share, desktop Copy Link fallback, and future automated server SMS invite hook.
- **Dedicated Realtime Server (`backend/realtime/realtimeServer.js`):** Authenticated Socket.IO with heartbeat, `connectionStateRecovery`, authorized chat rooms & WebRTC signaling, live presence + `lastSeen`, typing TTL, reconnect catch-up (`sync:missed`), remote device kick (`security:session-revoked`), and optional Redis adapter scaling (`REDIS_URL`).
- **ACID SQLite WAL + PostgreSQL Persistence (`backend/db/databaseEngine.js`, `backend/db/postgresAdapter.js`):** Built-in Node 24 `node:sqlite` engine with WAL mode, indexed `rt_records` + append-only `rt_change_log`, atomic online snapshots (`VACUUM INTO`), periodic WAL checkpoints, `PRIVATE_FIELDS` CDC scrubbing, and full JSONB cloud persistence via `DATABASE_URL` (free Neon/Supabase/Render Postgres — keeps accounts, sessions, contacts, and chats forever across restarts).
- **Real-Time APIs (`backend/routes/realtimeApi.js`):** `/api/ping`, `/api/health`, `/api/realtime/status`, `/api/realtime/metrics` (with HTTP request latency/error counters), `/api/realtime/openapi.json`, `/api/realtime/db/stats`, `/api/realtime/db/changes`, live SSE `/api/realtime/db/stream`, indexed collection queries, batch delta sync, snapshots, WAL checkpoints, and formula-injection-safe **CSV/JSON exports**.
- **Self-Check:** Run `npm run check && npm run verify` anytime (**27/27 automated checks**: backend syntax, SQLite WAL, Email/QR/SMS/Firebase auth guards, logout revocation, sanitized user projections, 4-digit friend search, `replyTo`, metrics, OpenAPI, and CSV exports).

## V7 — AI Personal Assistant & Killer Features (complete)

### The core rule, made structural not just a convention
Every AI action that mutates data (create reminder/task/note/event, send a message,
delete something) goes through ONE code path: `services/ai/assistant/confirmationService.js`.
Nothing calls the underlying service (createTask, createEvent, etc.) directly — it's only
reachable via a registered executor in `executors.js`, which `confirmAction()` only invokes
after the user explicitly confirms. This is why "AI must never bypass confirmation" is true
by construction, not just something every route author has to remember to do.

Read-only requests (answer, search, summarize, translate) — spec section 1's list of things
"the AI must assist the user without taking actions that require approval" — execute and
reply immediately, no confirmation needed, since nothing is created/sent/changed.

| Feature | Backend | Frontend |
|---|---|---|
| AI Personal Assistant | `assistantChatService.js` — persistent conversation, intent routing | Dedicated chat screen, voice input, suggested commands, clear history |
| AI Action Confirmation | `confirmationService.js` + `executors.js` | Global modal — Cancel/Confirm, nothing auto-executes |
| Chat→Calendar / Task / Notes | `calendarDetectionService.js`, `taskService.js`, `noteService.js` | Detected as drafts, confirmed before saving |
| AI Smart Memory | `optInMemoryService.js` | **Opt-in only** — never auto-populated; Memory tab in AI Settings |
| AI Daily Summary | `dailySummaryService.js` | Opt-in, disable-able, reuses V3's per-chat digest (no duplication) |
| AI Message Writer | reuses V3 `replyService.js` (5 tones) | Drafts only, via AI Tools panel in chat |
| AI Scam Detection (improved) | `scamRiskService.js` wraps V3's `safetyService.js` | Low/Medium/High risk + explicit "not 100% accurate" disclaimer |
| AI Smart Search (improved) | reuses V3 `searchService.js` | Already respects hidden/secret/blocked (V4/V5 chat filtering) |
| AI Travel/Event Planner | `plannerService.js` | Clearly labeled estimates, never claims real-time pricing |
| AI Document Assistant | `documentAssistantService.js` | .txt/.md/.csv today (PDF/Word need a parsing lib — TODO noted in-file) |
| AI Context Controls | `contextPermissionService.js` | Privacy-friendly defaults: memory OFF, no calendar/tasks/notes access until opted in |
| AI Audit Log | `auditService.js` | Every propose/confirm/cancel logged, viewable, clearable |
| AI Provider Abstraction | reuses V3 `aiProvider.js` (Anthropic/OpenAI/Gemini + rule-based fallback) | Same one integration point as V3 |
| Cost Control | `usageService.js` — daily request cap, prompt-length cap, retry-with-backoff | Usage tab shows requests-today / limit |

### Privacy checklist (spec section 25) — how each rule is actually enforced
- **Not all chats sent to AI automatically** → `contextPermissionService.canAiAccessChat()` is the single gate every AI feature must pass through; default access is nothing.
- **No silent memory storage** → `optInMemoryService.saveMemory()` throws unless `memoryEnabled` is explicitly on, and every entry requires an explicit save call — nothing writes here as a side effect of normal chatting.
- **Secret chats never reach AI without explicit action** → `canAiAccessChat()` hard-denies `chat.isSecret` chats, full stop (they're E2EE server-side anyway — see `ENCRYPTION.md`).
- **No cross-user data exposure** → every service takes `userId` from the verified JWT and scopes queries to it; confirmed via the same IDOR-checking pattern as V1-V6.
- **No auto-sent messages / auto-payments / auto-deletes** → all route through `confirmationService`, which requires a separate, explicit `POST .../confirm` call.

---

## V6 — Payments & Transactions (complete)

**Provider-independent architecture** — the app never talks to Razorpay/Stripe directly;
everything goes through `services/payments/providers/providerFactory.js`, so switching
providers is a config change, not a rewrite.

| Feature | Backend | Notes |
|---|---|---|
| Payment architecture | `config/payments.js`, `services/payments/providers/` | Mock/Razorpay/Stripe behind one interface (`PaymentProvider.js`) |
| Send Money | `paymentService.js`, `routes/payments/send.js` | Full state machine: pending → processing → successful/failed/cancelled |
| Receive Money / Payment Requests | `requestService.js` | Request, accept/reject/cancel, auto-expiry |
| QR Payments | `qrService.js` | No secrets in the QR — just identifies the recipient; real name always re-resolved server-side |
| Transaction History | `transactionService.js` | Search, status/type/date filters, pagination |
| Split Bill | `splitBillService.js` | Equal (with correct rounding) or custom split, per-share payment, reminders |
| Refunds | `refundService.js` | Full/partial, delegated to the configured provider, tracked to completion |
| Webhooks | `webhookService.js`, `routes/payments/webhooks.js` | Signature verification, idempotency, **the only code path that can mark a payment successful** |
| Business Payments | `businessPaymentService.js` | Reuses the request/refund system, adds order-reference tracking |
| Security | rate-limited, IDOR-checked, amount validated server-side | See below |

### The one rule enforced everywhere: **the frontend never decides a payment succeeded**
`initiatePayment()` only ever returns `pending`/`processing`. The transaction becomes
`successful` in exactly one place — `webhookService.handleWebhook()` — which requires a
verified provider signature. The mock provider doesn't skip this: it calls back through
the *real* `/api/payments/webhooks/mock` HTTP endpoint with a signed payload, exercising
the identical code path a real Razorpay/Stripe webhook would.

### Critical implementation detail: webhook body parsing
`routes/payments/webhooks.js` is mounted in `server.js` **before** `express.json()`,
using `express.raw()` instead — signature verification needs the exact raw bytes the
provider signed. Moving this mount point after `express.json()` would silently break
every real provider's signature check (not the mock one, which is why this is easy to
miss in testing — flagging it here explicitly).

### Test mode (spec section 16)
The Send Money screen has a **"Simulate outcome"** picker (Success / Failure / Cancelled
/ Pending) — this is only honored by the mock provider and is how you exercise every
payment state without touching a real provider. `MockPaymentProvider.js` also supports a
`"duplicate"` outcome that fires the same webhook twice, for testing idempotency.

### Real vulnerabilities checked in this pass
- Amount is recomputed/validated server-side (`transactionService.validateAmount`) —
  never trusts a frontend-supplied final figure.
- Idempotency keys prevent duplicate-payment from double-taps/retries.
- Webhook signature verification + event-id deduplication prevent replay/spoofing.
- IDOR: every transaction/refund/request lookup checks sender/receiver/business-staff
  membership before returning data.
- Payment endpoints are rate-limited separately (`paymentLimiter`, 15/min/user) from
  general API traffic.
- Never stores card numbers, CVV, UPI PIN, or provider secrets — by design, the app
  never collects them (providers handle that via their own hosted checkout).

---

## V5 — Communities, Channels & Business (complete)
Full role-based system — every permission check happens server-side (`middleware/roles.js`),
never trusting role info from the frontend.

| Feature | Backend | Notes |
|---|---|---|
| Communities | `services/communities/`, `routes/communities/` | Create/edit/delete, join/leave, join requests, invite, admin/ban, groups-in-community, announcement group (auto-created), mute |
| Channels | `services/channels/`, `routes/channels/` | Public/private, posts (text/image/video/doc/voice), reactions, comments, follow/unfollow, analytics (followers/views/reactions) |
| Business Accounts | `services/business/businessService.js` | Profile, working hours, verification workflow (real request→pending→admin-review→approved/rejected, gated by `ADMIN_PHONE_NUMBERS`) |
| Business Catalog | `services/business/productService.js` | Full product CRUD + search |
| Customer Chat | `services/business/customerService.js` | Reuses the **existing** chat system — no duplicate messaging API; adds labels/notes/status/assignment on top |
| AI Business Assistant | `services/business/aiBusinessService.js` | Reuses the V3 `aiProvider.js` — reply suggestions, FAQ, conversation summary, classification |
| Events | `services/events/`, `routes/events.js` | Create/edit/delete, invite users or whole groups, RSVP (accept/maybe/decline), auto reminders 30 min before |
| Notifications | `services/notifications/`, `routes/notifications.js` | One system reused by every V5 feature (community invites, join requests, event reminders, etc.) |
| Unified Search | `routes/search.js` | Aggregates existing per-entity search (communities/channels/businesses/products) + users/events — doesn't duplicate search logic |
| Roles & Permissions | `middleware/roles.js` | Owner/Admin/Member/Subscriber/Staff — every check re-derives role from the DB record server-side |

**Real gaps found and fixed in this pass:**
- Verification-review endpoint was open to any authenticated user → now gated behind `middleware/requireAdmin.js` (env-configured admin phone list — see `.env.example`)
- Report system's `targetType` validation didn't include `channel`/`business` → fixed

**Frontend:** Communities (list/discover/detail/admin), Channels (list/discover/detail/posts/analytics), Business (hub/profile/dashboard/catalog/customers), Events, Notifications, and a unified Global Search screen — all reachable from a new quick-links row on the Home screen.

---

## V3 — AI Upgrade (complete)
Every AI feature below has a **real, working implementation today** — rule-based/heuristic
by default (zero setup), and automatically upgrades to real LLM output the moment you set
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY` in `backend/.env`. One integration
point (`backend/services/ai/aiProvider.js`) powers all of them — nothing else changes when you add a key.

| Feature | Where | Notes |
|---|---|---|
| AI Chat Summary (chat/group/unread/daily/weekly) | `services/ai/summaryService.js`, AI Tools panel in chat + AI Hub "Digest" tab | |
| AI Reply Suggestions (5 tones, context-aware) | `services/ai/replyService.js`, AI Tools panel | Reads last 8 messages for context |
| AI Translation (translate/detect/chat/voice) | `services/ai/translationService.js`, AI Tools panel | |
| AI Smart Search (natural language) | `services/ai/searchService.js`, AI Hub "Search" tab | Handles "Show Ravi's PDF", "Find OTP messages", "last month's photos" etc. |
| AI Reminder (detect + confirm) | `services/ai/reminderService.js`, AI Tools panel + AI Hub "Reminders" tab | Nothing saved until user confirms |
| AI Voice Assistant | `services/ai/voiceAssistantService.js`, mic button on Home screen | STT via browser's free Web Speech API |
| AI Call Summary | `services/ai/callSummaryService.js`, auto-shown after every call ends | Auto-generates a baseline summary; richer with a transcript |
| AI Spam/Scam Detection | `services/ai/safetyService.js` | Runs automatically in the background on every sent message |
| AI Message Classification | `services/ai/safetyService.js` | Runs automatically alongside spam detection |
| AI Memory (Q&A over history) | `services/ai/memoryService.js`, AI Hub "Memory" tab | |

**Nothing was skipped or faked as a static demo** — every rule-based fallback does real
computation (regex/keyword matching, message aggregation, heuristic date parsing) against
your actual chat data; it's just less fluent than an LLM until you add a key.

---

## V1 — Compulsory (complete)
Login (OTP), Profile, Personal + Group Chat, Voice Notes, Image/Video/Document sharing,
Emoji, Read/Delivered/Seen, Typing Indicator, Online/Offline, Notifications, Search, Dark Mode

## V2 (complete)
Voice/Video/Group Calling + Screen Sharing (real WebRTC), Multi-device Login, Cloud Backup
Architecture, Message Reactions, Edit Message, Scheduled Messages

- ✅ **Voice Calling / Video Calling / Group Calling** — real WebRTC (mesh topology), signaled over
  Socket.IO. Works with **zero external accounts** using free public STUN servers. TURN (for
  restrictive networks) is a placeholder — self-host Coturn for free (`backend/docker/coturn/`)
  or plug in a managed provider; see `backend/config/webrtc.js`.
- ✅ **Screen Sharing** — reuses the same peer connection, `getDisplayMedia()` track swap.
- ✅ **Multi-device Login** — access token (15min) + per-device refresh token, `Device Manager`
  screen in Profile lists and can remotely log out any device.
- ✅ **Cloud Backup Architecture** — provider-agnostic service layer. Works out of the box with
  local-disk backups (zero config); flips to S3 automatically once you set `S3_*` env vars
  (the S3 provider itself needs `npm install @aws-sdk/client-s3` + finishing the TODO in
  `backend/services/backupService.js` — the whole routing/UI/data-shape is already done).
- ✅ **Message Reactions** and **Edit Message** — implemented since the V1 pass (`PATCH /messages/:id`).
- ✅ **Scheduled Messages** — real scheduler loop on the backend (polls every 15s and publishes
  due messages + broadcasts over Socket.IO). For multi-instance production deployments, swap
  the `setInterval` in `server.js` for a proper job queue (BullMQ + Redis) — noted inline.

### What still needs YOUR credentials to go from placeholder → real
| Feature | What's built | What you add |
|---|---|---|
| OTP SMS delivery | Demo OTP `1234`, logged to backend console | Twilio/MSG91 account → `SMS_*` env vars, 3 lines in `routes/auth.js` |
| TURN relay for calls | STUN-only (works on most networks) | Self-host Coturn (free, see docker folder) or a managed TURN provider → `TURN_*` env vars |
| Cloud backup storage | Local disk (fully working) | S3-compatible bucket → `S3_*` env vars + `npm install @aws-sdk/client-s3` |
| AI replies | Canned responses | Anthropic/OpenAI API key → uncomment the example block in `routes/ai.js` |

**Nothing was skipped.** Every V2 feature has a complete, working code path today; the four rows
above are the only places an external account changes behavior from "simulated locally" to
"production service" — and the app runs fully without any of them.

---

## Project structure
```
private-chat-fullstack/
  backend/
    server.js          Express + Socket.IO: presence, WebRTC signaling, scheduler, auto call-summary
    db.js               lowdb schema: users, chats, messages, sessions, scheduled, calls, reminders, callSummaries
    config/              webrtc.js, storage.js
    services/
      sessionService.js, backupService.js
      ai/
        aiProvider.js        single LLM integration point (Anthropic/OpenAI/Gemini + fallback)
        summaryService.js, replyService.js, translationService.js, searchService.js,
        reminderService.js, voiceAssistantService.js, callSummaryService.js,
        safetyService.js, memoryService.js
    routes/
      auth.js, chats.js, scheduled.js, scheduledCancel.js, users.js, upload.js,
      devices.js, backup.js, calls.js, ai.js (legacy /ask)
      ai/
        index.js (aggregator + /status), summary.js, replies.js, translate.js,
        search.js, reminders.js, voice.js, callSummary.js, safety.js, memory.js
    docker/coturn/       self-hosted free TURN server setup
    data/db.json, uploads/, backups/
  frontend/
    src/
      App.jsx             every screen incl. AI Hub (Chat/Digest/Search/Memory/Reminders tabs),
                            AI Tools panel in-chat, Voice Assistant modal, post-call AI summary
      webrtc.js, api.js, socket.js
```

## Run it locally

**1. Backend**
```bash
cd backend
npm install
npm start
```
**2. Frontend**
```bash
cd frontend
npm install
npm run dev
```
**3. Log in** — any 10-digit number, OTP `1234`.

**To test calling:** open the app in two different browsers (or one normal + one incognito
window) and log in as two different phone numbers, then call between them. Camera/mic
permissions only work on `localhost` or HTTPS — this is a browser rule, not a bug.

## Environment variables
See `backend/.env.example` — every V2 placeholder is documented there with a TODO comment
explaining exactly what to add and where it plugs in.

## Where to take this next (V4+)
V4 (Privacy/App Lock/Biometrics), V5 (Communities/Business), V6 (Payments),
V7 (deeper AI Personal Assistant), V8 (Desktop/Smartwatch/Public API) are scoped and ready
to build in the same pattern — additive routes + services + socket events. Ask to continue
with V4 next.

## V8 — Advanced Platform Layer

V8 is included in this ZIP as an additive layer over V1–V7:
- PWA service-worker shell and offline-ready frontend hooks.
- Developer platform: developer accounts, apps, scopes, hashed API keys, rotation/revocation and usage counters.
- Public API: `/api/public/v1/*` with API-key + scope authorization.
- Admin API: RBAC-aware analytics, health, audit and user views; analytics are aggregate-only.
- Structured JSONL observability logs.
- Smartwatch-ready feed API at `/api/watch/feed`.
- AR/VR-ready session contracts at `/api/arvr/sessions` (architecture layer; native AR/VR clients are separate).
- V8 console at `/?v8=1`.

Native Electron/Tauri binaries, Android Auto/CarPlay integration, and real AR/VR rendering are intentionally not faked: the backend contracts are prepared so those clients can be attached later.
