/**
 * Modular Authentication Service for Chatnova.
 *
 * Switch OTP providers with ONE line (or via VITE_OTP_PROVIDER env var):
 *   - "firebase"   -> Firebase Phone Auth (free tier + test phone numbers) + Email/Google fallback
 *   - "custom_api" -> Backend SMS gateway (Fast2SMS / MSG91 / Twilio / 2Factor via backend/services/smsService.js)
 *
 * Frontend components call sendPhoneOtp(), verifyPhoneOtp(), signInWithGoogle(),
 * and signInWithEmail() — no UI changes are needed when switching providers later!
 */

import { api } from "../api.js";

export const OTP_PROVIDER = (import.meta.env?.VITE_OTP_PROVIDER || "firebase").trim().toLowerCase();

const FIREBASE_CONFIG = {
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env?.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env?.VITE_FIREBASE_APP_ID || "",
};

let firebaseApp = null;
let firebaseAuth = null;
let firebaseMod = null;
let pendingConfirmation = null;
let recaptchaVerifier = null;

export function isFirebaseConfigured() {
  return Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.authDomain && FIREBASE_CONFIG.projectId);
}

export function getActiveAuthMode() {
  if (OTP_PROVIDER === "firebase" && isFirebaseConfigured()) return "firebase";
  return "custom_api";
}

async function loadFirebaseAuth() {
  if (firebaseAuth && firebaseMod) return { auth: firebaseAuth, mod: firebaseMod };
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured yet. Add VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, and VITE_FIREBASE_PROJECT_ID in frontend/.env (or switch OTP_PROVIDER to 'custom_api').");
  }
  try {
    // Dynamic import keeps the default bundle small when Firebase isn't installed yet.
    const appPkg = "firebase/app";
    const authPkg = "firebase/auth";
    const [{ initializeApp, getApps }, mod] = await Promise.all([
      import(/* @vite-ignore */ appPkg),
      import(/* @vite-ignore */ authPkg),
    ]);
    firebaseApp = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    firebaseAuth = mod.getAuth(firebaseApp);
    firebaseMod = mod;
    return { auth: firebaseAuth, mod };
  } catch {
    throw new Error("Install the Firebase SDK first: npm install --prefix frontend firebase");
  }
}

function normalizePhone10(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

/* =================================================================
   CUSTOM SMS GATEWAY PLACEHOLDER / ADAPTER (Fast2SMS, MSG91, Twilio)
   Plug in your own endpoint or keep using Chatnova's backend route:
   POST /api/auth/send-otp & POST /api/auth/verify-otp
   (configured via SMS_PROVIDER & SMS_API_KEY in backend/.env).
================================================================= */
export async function sendOtpViaCustomApi(phone) {
  const cleanPhone = normalizePhone10(phone);
  // To bypass Chatnova's backend and call a custom gateway directly in the future,
  // replace the line below with fetch(CUSTOM_SMS_ENDPOINT, { ... }).
  const res = await api.sendOtp(cleanPhone);
  return {
    provider: "custom_api",
    smsProvider: res.provider || "demo",
    mode: res.mode || "demo",
    otpLength: res.otpLength || 4,
    message: res.message || "OTP sent",
  };
}

export async function verifyOtpViaCustomApi(phone, code, name) {
  const cleanPhone = normalizePhone10(phone);
  return api.verifyOtp(cleanPhone, String(code || "").trim(), name);
}

/* =================================================================
   FIREBASE PHONE AUTH (Free tier + test phone numbers)
================================================================= */
async function sendOtpViaFirebase(phone, recaptchaContainerId = "cn-recaptcha-container") {
  const { auth, mod } = await loadFirebaseAuth();
  const cleanPhone = normalizePhone10(phone);
  const e164 = `+91${cleanPhone}`;

  const container = document.getElementById(recaptchaContainerId);
  if (recaptchaVerifier && recaptchaVerifier._chatnovaContainer !== container) {
    try { recaptchaVerifier.clear?.(); } catch {}
    recaptchaVerifier = null;
  }
  if (!recaptchaVerifier) {
    recaptchaVerifier = new mod.RecaptchaVerifier(auth, recaptchaContainerId, { size: "invisible" });
    recaptchaVerifier._chatnovaContainer = container;
  }
  pendingConfirmation = await mod.signInWithPhoneNumber(auth, e164, recaptchaVerifier);
  return {
    provider: "firebase",
    smsProvider: "firebase",
    mode: "sms",
    otpLength: 6,
    message: `Verification code sent via Firebase to ${e164}`,
  };
}

async function verifyOtpViaFirebase(code) {
  if (!pendingConfirmation) {
    throw new Error("No pending Firebase OTP verification. Please request a new code.");
  }
  const cred = await pendingConfirmation.confirm(String(code || "").trim());
  pendingConfirmation = null;
  const idToken = await cred.user.getIdToken();
  return api.exchangeFirebaseToken(idToken, { method: "phone" });
}

/* =================================================================
   PUBLIC UNIFIED API (used by LoginScreen — zero UI changes on switch)
================================================================= */
export async function sendPhoneOtp(phone, { recaptchaContainerId } = {}) {
  if (getActiveAuthMode() === "firebase") {
    return sendOtpViaFirebase(phone, recaptchaContainerId);
  }
  return sendOtpViaCustomApi(phone);
}

export async function verifyPhoneOtp(phone, code, { name } = {}) {
  if (getActiveAuthMode() === "firebase" && pendingConfirmation) {
    return verifyOtpViaFirebase(code);
  }
  return verifyOtpViaCustomApi(phone, code, name);
}

export async function signInWithGoogle() {
  const { auth, mod } = await loadFirebaseAuth();
  const provider = new mod.GoogleAuthProvider();
  const cred = await mod.signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken();
  return api.exchangeFirebaseToken(idToken, { method: "google" });
}

export async function signInWithEmail(email, password, { createAccount = false } = {}) {
  const { auth, mod } = await loadFirebaseAuth();
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !password) throw new Error("Enter both email and password.");
  const cred = createAccount
    ? await mod.createUserWithEmailAndPassword(auth, cleanEmail, password)
    : await mod.signInWithEmailAndPassword(auth, cleanEmail, password);
  const idToken = await cred.user.getIdToken();
  return api.exchangeFirebaseToken(idToken, { method: "email" });
}
