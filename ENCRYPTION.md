# Encryption Architecture — Chatnova

## The honest headline

**Personal and Group chats in this app are NOT end-to-end encrypted.** Messages are sent
over HTTPS/WSS (transport encryption only — protects against network eavesdroppers, not
against the server itself) and stored as plaintext in the database. Anyone with server/DB
access (you, an attacker who compromises the server, a subpoena, etc.) can read them.
**The app must never claim otherwise for Personal/Group chats.**

**Secret Chats ARE end-to-end encrypted**, using real, standard cryptography (Web Crypto
API — ECDH P-256 for key agreement, AES-256-GCM for message encryption). The server
relays ciphertext and public keys only; it cannot decrypt Secret Chat messages even if
fully compromised. Implementation: `backend/routes/chats.js` (server-side passthrough),
`frontend/src/crypto.js` (client-side crypto), `backend/services/security/secretChatKeyService.js`
(public key relay).

This split is intentional and matches how most consumer chat apps actually work — e.g.
WhatsApp's *default* chats are E2EE, but many apps' *group/business* features historically
weren't, or downgrade to non-E2EE for search/backup features. Being explicit about which
mode you're in is the responsible choice, not a shortcut.

---

## Why the "Secret Chat" split, not whole-app E2EE?

Real E2EE is fundamentally incompatible with several features this app also has, unless
you deliberately give them up for that conversation:

| Feature | Needs plaintext on server? | Secret Chat behavior |
|---|---|---|
| AI Chat Summary / Smart Search / Memory (V3) | Yes — server must read the text | Disabled for Secret Chats (`routes/chats.js` skips AI analysis when `chat.isSecret`) |
| Spam/Scam detection (V3) | Yes | Disabled for Secret Chats, same reason |
| Server-side search across chats | Yes | Secret Chat messages never match text search (server has no plaintext to search) |
| Cloud Backup (V2) | Yes, to export readable history | Secret Chats are excluded from backups (see `backupService.js` TODO) |
| Multi-device sync of message history | Needs either shared keys across devices or per-device re-encryption | Not implemented — a Secret Chat's key lives on the device that started it; see "Known limitations" below |

This is the same tradeoff every real E2EE messenger makes. Trying to have full E2EE
*and* server-side AI features on the *same* conversation is not an engineering gap — it's
a contradiction (a server can't act on content it cryptographically cannot read).

---

## Secret Chat cryptographic design

```
User A opens Secret Chat            User B opens Secret Chat
        |                                    |
  generate ECDH keypair                generate ECDH keypair
  (P-256, non-extractable                (P-256, non-extractable
   private key, stays in                  private key, stays in
   browser's IndexedDB)                   browser's IndexedDB)
        |                                    |
  POST public key to server  ------->  server stores it
  (services/security/               (secretChatKeyService.js —
   secretChatKeyService.js)           relay only, no private keys)
        |                                    |
  GET B's public key         <-------  GET A's public key
        |                                    |
  deriveBits(ECDH, myPrivateKey, theirPublicKey) -> shared secret
  HKDF(shared secret) -> AES-256-GCM key
        |
  AES-GCM.encrypt(message, random IV) -> { iv, ciphertext }
        |
  POST { cipher: { iv, ciphertext } } to server
  (server stores/relays this opaque blob — routes/chats.js)
        |
  Recipient: same ECDH derivation -> same AES key -> decrypt locally
```

- **Key agreement:** ECDH over the P-256 curve (`crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, ...)`), a NIST-standard curve, not a custom construction.
- **Symmetric cipher:** AES-256-GCM (authenticated encryption — detects tampering, not just confidentiality).
- **Key derivation:** HKDF-SHA256 over the ECDH shared secret before use as an AES key (never use a raw DH output directly as a key).
- **Private keys:** generated with `extractable: false` where the browser supports it, so even the tab's own JS can't export them — only use them via `crypto.subtle` operations.
- All of the above are **browser-native Web Crypto API calls** — no custom/hand-rolled cryptographic algorithm exists anywhere in this codebase, per the hard requirement to never invent crypto.

### Known limitations (be aware of these before relying on this for anything sensitive)

1. **No safety-number / key-verification UI yet.** Signal/WhatsApp let two users compare
   a fingerprint out-of-band to confirm they're really talking to each other and not a
   server performing a key-substitution MITM attack. This app relays public keys but does
   **not yet** have that comparison UI. **TODO(you):** add a "Verify encryption" screen
   showing a hash of both public keys for the two users to compare via a different channel
   (a phone call, in person, etc.) before trusting a Secret Chat completely.
2. **Single-device only.** A Secret Chat's keypair lives in one browser's storage. Opening
   the same Secret Chat on a second device currently generates a *different* keypair with
   no way to decrypt history from the first device. **TODO(you):** implement a proper
   multi-device key-sync design (e.g., X3DH + Signal Protocol's session/device management,
   or a simpler "export/import key" flow with a user-chosen passphrase) if multi-device
   Secret Chats matter for your use case.
3. **No forward secrecy (yet).** Real Signal Protocol rotates keys per-message (the
   "double ratchet") so a single compromised key doesn't expose the whole conversation
   history. This design uses one static ECDH-derived key per chat. **TODO(you):** if you
   need this property, don't hand-roll the ratchet — use the audited
   [`libsignal-protocol`](https://github.com/signalapp/libsignal) bindings.
4. **Metadata is not hidden.** Who's talking to whom, when, and how often is visible to
   the server even for Secret Chats (only message *content* is encrypted). This is true
   of virtually all E2EE messengers, not a gap specific to this app — worth knowing.

### What would it take for FULL E2EE (including Personal/Group chats)?

If that's ever a goal:
1. Every chat (not just "Secret" ones) uses the ECDH+AES-GCM flow above.
2. Give up server-side AI Summary/Search/Spam-detection for message content, OR
   run those features **client-side** (e.g., a local/on-device model) instead of server-side —
   a materially different (and harder) architecture.
3. Implement proper multi-device key sync (see limitation #2) — non-optional for a
   real product, since users expect chat history on every device.
4. Get an independent security audit before calling it production-ready — DIY E2EE that
   hasn't been audited is a common source of real-world vulnerabilities, even when built
   from correct primitives (composition mistakes are where most E2EE bugs live).

---

## What's real vs. what's a placeholder — summary

| Component | Status |
|---|---|
| Transport encryption (HTTPS/WSS) | Real, once deployed behind TLS — TODO(you): configure a TLS cert (Let's Encrypt, your host's managed cert, etc.); localhost dev is plaintext HTTP by design |
| Secret Chat message encryption | Real (Web Crypto ECDH + AES-GCM), implemented |
| Secret Chat key exchange (server relay) | Real, implemented — but see MITM limitation above |
| Personal/Group chat encryption | **None — plaintext at rest and in the DB, by design of this split** |
| Forward secrecy | Not implemented (see limitation #3) |
| Key verification / safety numbers | Not implemented (see limitation #1) |
