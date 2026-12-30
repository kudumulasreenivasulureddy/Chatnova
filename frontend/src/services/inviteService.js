/**
 * Modular Invite Service for Chatnova.
 *
 * Uses native client-side SMS (sms:<number>?body=...) and WhatsApp
 * (https://wa.me/<number>?text=...) links with desktop Copy Link & Share
 * fallbacks — completely free with zero external API keys needed.
 *
 * Ready to upgrade to backend automated SMS invites via sendAutomatedInvite()
 * once an SMS gateway (Fast2SMS / MSG91 / Twilio) is configured on the server.
 */

import { api } from "../api.js";

export function normalizeInvitePhone(raw) {
  return String(raw || "").replace(/\D/g, "").slice(-10);
}

export function buildInviteLink({ inviterPhone = "", inviterName = "Friend", baseUrl = null } = {}) {
  const origin = baseUrl
    ? String(baseUrl).replace(/\/+$/, "")
    : window.location.origin;
  const pathname = window.location.pathname || "/";
  const basePath = baseUrl
    ? "/"
    : (pathname.endsWith("/") ? pathname : `${pathname}/`);
  const qs = new URLSearchParams({
    connect: normalizeInvitePhone(inviterPhone),
    from: String(inviterName || "Friend").slice(0, 60),
  }).toString();
  return `${origin}${basePath}?${qs}`;
}

export function buildInviteMessage({ inviterName = "me", link }) {
  return `Hey! Let's chat on Chatnova. Tap this link to open the app and connect directly with ${inviterName}: ${link}`;
}

export function getSmsInviteUrl(phone, message, countryDial = "+91") {
  const clean = normalizeInvitePhone(phone);
  return `sms:${countryDial}${clean}?body=${encodeURIComponent(message)}`;
}

export function getWhatsAppInviteUrl(phone, message, countryCode = "91") {
  const clean = normalizeInvitePhone(phone);
  return `https://wa.me/${countryCode}${clean}?text=${encodeURIComponent(message)}`;
}

export async function copyInviteText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  // Legacy fallback for older mobile/HTTP browsers
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  return ok;
}

export async function shareInvite({ title = "Join me on Chatnova", message, link }) {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text: message, url: link });
      return { shared: true, method: "native" };
    } catch (e) {
      if (e?.name === "AbortError") return { shared: false, method: "cancelled" };
    }
  }
  await copyInviteText(message || link);
  return { shared: true, method: "clipboard" };
}

export async function openInstagramInvite(message) {
  await copyInviteText(message);
  window.open("https://www.instagram.com/direct/inbox/", "_blank", "noopener,noreferrer");
  return { copied: true };
}

/**
 * Future upgrade hook: triggers backend automated SMS invite when
 * SMS_PROVIDER + SMS_API_KEY are configured on the server.
 */
export async function sendAutomatedInvite(phone, name, inviteOrigin) {
  return api.connectByPhone(normalizeInvitePhone(phone), name, {
    sendSms: true,
    inviteOrigin: inviteOrigin || window.location.origin,
  });
}
