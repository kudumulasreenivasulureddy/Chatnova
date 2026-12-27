# Security Audit — Chatnova (V4)

Audit performed against the actual codebase as of V4. Findings are categorized as
**Fixed** (changed in this pass), **Mitigated by design** (not applicable or already
handled), or **Open / TODO(you)** (real gap, needs a decision or external resource).

---

## 1. XSS (Cross-Site Scripting)

**Status: Mitigated by design, with one real gap that was Fixed.**

- All message text, names, and user-generated strings are rendered via React JSX
  (`{variable}` interpolation), which auto-escapes HTML. No `dangerouslySetInnerHTML`
  exists anywhere in `frontend/src/App.jsx`. This means text-based XSS via chat messages
  is not possible through the normal render path.
- **Fixed:** `routes/upload.js` previously accepted any file type and `express.static`
  served uploaded files with their original content-type inferred from extension — an
  uploaded `.html` file containing `<script>` would execute as stored XSS the moment
  another user opened it (e.g. via a "document" link). Fixed with:
  - A strict MIME + extension allowlist in `upload.js` (images/video/audio/PDF/Office docs only).
  - `X-Content-Type-Options: nosniff` and forced `Content-Disposition: attachment` for
    non-media uploads in `server.js`'s static file serving, as defense in depth.

## 2. CSRF (Cross-Site Request Forgery)

**Status: Mitigated by design.**

The API uses `Authorization: Bearer <token>` for auth, not cookies. CSRF specifically
exploits the browser's automatic cookie-sending behavior across origins — since no
session cookie exists here, a malicious site cannot forge an authenticated request (it
has no way to obtain or attach the access token, which lives in the frontend's
`localStorage`, not accessible cross-origin). **TODO(you):** if you ever switch to
cookie-based auth (e.g. for SSR), CSRF tokens or `SameSite=Strict` cookies become
necessary — not needed for the current Bearer-token design.

## 3. SQL / NoSQL Injection

**Status: Mitigated by design.**

Storage is `lowdb` (an in-memory JS object persisted to JSON) — there is no query
language to inject into; all lookups are plain JS `.find()`/`.filter()` against typed
fields. **TODO(you):** if you migrate to Postgres/Mongo (recommended for production —
see README), use parameterized queries / an ORM (Prisma, Drizzle, Mongoose) throughout;
never string-concatenate user input into a query.

## 4. Authentication vulnerabilities

**Status: Two real gaps found and Fixed; design reviewed as sound otherwise.**

- **Fixed:** `POST /api/auth/send-otp` and `/verify-otp` had no rate limiting — a 4-digit
  OTP (10,000 possibilities) with unlimited guesses is trivially brute-forceable. Fixed
  with `otpSendLimiter` (5/10min per phone) and `otpVerifyLimiter` (8/10min per phone) in
  `services/security/rateLimiter.js`, applied in `routes/auth.js`.
- **Fixed:** no general rate limiting existed on ANY endpoint. Fixed with `generalApiLimiter`
  (120 req/min per IP) applied globally to `/api/*` in `server.js`.
- Access tokens are short-lived (15 min) with rotating refresh tokens (30 day expiry,
  rotates on every use — see `services/sessionService.js`) — sound design; a stolen
  refresh token being used invalidates the legitimate device's next refresh, giving a
  detectable signal.
- PINs (App Lock) are hashed with `crypto.scrypt` (a real, slow, salted KDF) and compared
  with `crypto.timingSafeEqual` — not naive `===` string comparison, which would leak
  timing information. See `services/security/pinService.js`.
- **TODO(you):** `JWT_SECRET` / `JWT_REFRESH_SECRET` currently fall back to hardcoded dev
  strings (`middleware/auth.js`, `services/sessionService.js`) if the env var is unset.
  This is fine for local dev but **must** be set to a long random value in production —
  consider adding a startup check that refuses to boot in `NODE_ENV=production` with the
  default secret still in place (not yet implemented — flagging as a TODO rather than
  guessing at your deployment's `NODE_ENV` conventions).

## 5. Authorization problems / IDOR (Insecure Direct Object Reference)

**Status: Reviewed — sound.**

Every route that operates on a chat, message, session, or backup checks ownership/
membership before acting:
- `routes/chats.js`: every handler checks `chat.members.includes(req.userId)` before
  returning/mutating anything; message edit/delete additionally check `msg.from === req.userId`.
- `routes/devices.js`: `revokeSession(req.userId, sessionId)` scopes the delete to the
  caller's own sessions — can't revoke someone else's device by guessing an ID.
- `routes/backup.js`, `routes/ai/*`: all scope data access to `req.userId` from the
  verified JWT, never from a client-supplied user ID in the request body/params.
- `routes/security/hiddenChats.js`, `blocking.js`, `privacy.js`: same pattern throughout.

## 6. Rate-limit problems

**Status: Fixed (see Authentication section above) — general + endpoint-specific limits now in place.**

## 7. Unsafe file uploads

**Status: Fixed (see XSS section above).** Additional notes:
- Uploaded filenames are never used as the on-disk filename (always a fresh UUID) —
  prevents path traversal via a crafted filename like `../../etc/passwd`.
- File size capped at 10MB per upload (`multer` `limits.fileSize`).
- **TODO(you):** for production, consider virus/malware scanning uploaded files (e.g. via
  ClamAV or a cloud provider's scanning API) before serving them to other users — not
  implemented here, no such account/service configured.

## 8. Malicious links

**Status: Mitigated by V3's AI Spam/Scam Detection**, which flags shortened URLs and
scam-pattern language automatically on every text message (`services/ai/safetyService.js`).
This is a heuristic detector, not a guarantee — **TODO(you):** consider integrating a
real URL-reputation API (Google Safe Browsing, VirusTotal) for stronger link-safety
checks; not wired up (needs an API key/account).

## 9. Sensitive information leakage

**Status: One real gap found and Fixed.**

- **Fixed:** `GET /api/presence` had **no authentication** — any unauthenticated request
  could retrieve the full list of currently-online user IDs. Now requires a valid access
  token (`server.js`).
- Error responses throughout the API return generic messages (`"Chat not found"`,
  `"Invalid or expired token"`) rather than leaking internal details (stack traces,
  DB structure). Confirmed no `console.error`-to-response leakage in any route file.
- Password/PIN hashes, refresh token hashes, and OTPs are never included in any API
  response (`sessionService.listSessions` explicitly strips `refreshTokenHash`;
  `pinService` never returns `pinHash`/`pinSalt`).

## 10. Insecure API endpoints

**Status: Reviewed.** Every route file calls `router.use(requireAuth)` except:
- `POST /api/auth/send-otp`, `/verify-otp`, `/refresh` — correctly public (this IS the
  login flow), now rate-limited (see above).
- `GET /api/health` — correctly public (used for uptime checks / load balancer health probes).
- `/uploads/*` static files — intentionally public-readable once uploaded (matches how
  chat apps generally work: anyone with the exact unguessable UUID URL can view a shared
  file; there's no directory listing, and UUIDs aren't enumerable).

---

## Fixes applied in this pass — summary

| # | Issue | File(s) | Fix |
|---|---|---|---|
| 1 | Arbitrary file upload -> stored XSS | `routes/upload.js`, `server.js` | MIME+extension allowlist, nosniff + attachment headers |
| 2 | No OTP rate limiting -> brute force | `routes/auth.js`, `services/security/rateLimiter.js` | Per-phone rate limits on send/verify |
| 3 | No general API rate limiting | `server.js` | Global 120 req/min per IP |
| 4 | Unauthenticated presence leak | `server.js` | `requireAuth` added to `/api/presence` |
| 5 | Blocked users could still call each other | `server.js` (call:invite socket handler) | Block check added before ringing |

## Still open — needs your input, not just code

- Set real `JWT_SECRET` / `JWT_REFRESH_SECRET` before any non-local deployment.
- Configure TLS (HTTPS/WSS) at deploy time — everything above assumes transport
  encryption is in place; plain HTTP in production would undo several of these protections.
- Consider malware scanning for uploads and a real link-reputation API (both need
  external accounts, intentionally not auto-configured).
- Add the safety-number verification UI for Secret Chats (see `ENCRYPTION.md`).
- Add a production-mode startup guard against default secrets (flagged, not implemented,
  since it depends on your deployment's environment conventions).
