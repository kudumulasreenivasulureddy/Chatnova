// Client-side encryption for Secret Chats. Uses ONLY the browser's built-in Web Crypto
// API (crypto.subtle) — no custom/hand-rolled cryptographic algorithm. See ENCRYPTION.md
// at the project root for the full design, threat model, and known limitations
// (no key-verification UI yet, single-device only, no forward secrecy).
//
// Private keys are generated with extractable: false where supported, and are stored
// only in this browser's IndexedDB — they are never sent to the server. The server only
// ever sees: (1) public keys, and (2) ciphertext. See backend/services/security/secretChatKeyService.js.

const DB_NAME = "pc_secret_keys";
const STORE = "keypairs";

function openKeyDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openKeyDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openKeyDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Returns { publicKeyJwk } for this chat — generates a new keypair on first use for
// this browser and persists it in IndexedDB so it survives page reloads (but NOT
// across different browsers/devices — see ENCRYPTION.md limitation #2).
export async function getOrCreateKeypair(chatId) {
  let stored = await idbGet(chatId);
  if (stored) return stored;

  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    false, // not extractable — the private key can only be used via crypto.subtle, never exported
    ["deriveBits"]
  );
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);

  stored = { publicKeyJwk, privateKey: keyPair.privateKey };
  await idbSet(chatId, stored);
  return stored;
}

async function deriveAesKey(myPrivateKey, theirPublicKeyJwk) {
  const theirPublicKey = await crypto.subtle.importKey(
    "jwk", theirPublicKeyJwk, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: theirPublicKey }, myPrivateKey, 256
  );
  // HKDF over the raw ECDH output — never use a raw DH shared secret directly as a key.
  const hkdfKey = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode("private-chat-secret-chat-v1") },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

function toBase64(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))); }
function fromBase64(b64) { return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); }

// encryptForChat(chatId, text, theirPublicKeyJwk) -> { iv, ciphertext } (both base64 strings)
export async function encryptForChat(chatId, text, theirPublicKeyJwk) {
  const { privateKey } = await getOrCreateKeypair(chatId);
  const aesKey = await deriveAesKey(privateKey, theirPublicKeyJwk);

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, aesKey, new TextEncoder().encode(text)
  );
  return { iv: toBase64(iv), ciphertext: toBase64(ciphertext) };
}

// decryptFromChat(chatId, { iv, ciphertext }, theirPublicKeyJwk) -> plaintext string
export async function decryptFromChat(chatId, cipher, theirPublicKeyJwk) {
  const { privateKey } = await getOrCreateKeypair(chatId);
  const aesKey = await deriveAesKey(privateKey, theirPublicKeyJwk);

  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(cipher.iv) }, aesKey, fromBase64(cipher.ciphertext)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return "🔒 [Could not decrypt — key mismatch or corrupted message]";
  }
}

async function idbDelete(key) {
  const db = await openKeyDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// "Clear secret-chat data when the user deletes it" (spec requirement). Wipes the
// locally-stored keypair for this chat — even if server-side ciphertext somehow
// persisted, this device can no longer decrypt anything from that conversation.
export async function wipeSecretChatKeys(chatId) {
  await idbDelete(chatId);
}

// Safety-number-style fingerprint of a public key, for the key-verification UI flagged
// as a TODO in ENCRYPTION.md (out-of-band comparison defends against a malicious server
// substituting its own key during exchange). Deterministic and human-comparable.
export async function fingerprintPublicKey(jwk) {
  const data = new TextEncoder().encode(JSON.stringify(jwk));
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  const hex = [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 32).match(/.{1,4}/g).join(" ").toUpperCase();
}

export function isSecretChatSupported() {
  return typeof window !== "undefined" && !!window.crypto?.subtle && !!window.indexedDB;
}
