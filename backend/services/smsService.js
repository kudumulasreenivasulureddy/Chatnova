// Real SMS delivery service (zero extra dependencies — uses Node's built-in fetch).
//
// Supported providers (set SMS_PROVIDER env var on Render / .env):
//   - "twilio"    -> TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
//   - "fast2sms"  -> SMS_API_KEY
//   - "msg91"     -> SMS_API_KEY, MSG91_TEMPLATE_ID, SMS_SENDER_ID (optional)
//   - "2factor"   -> SMS_API_KEY
//   - "textbelt"  -> Optional SMS_API_KEY (defaults to public "textbelt" key = 1 free test SMS/day)
//   - "webhook"   -> SMS_WEBHOOK_URL, optional SMS_API_KEY (plug in self-hosted Android SIM gateway / TextBee / custom API)
//   - unset/empty -> Demo mode (fixed OTP "1234", no external SMS sent)
//
// Also reads APP_PUBLIC_URL (e.g. https://your-chatnova.onrender.com or GitHub Pages URL)
// so invite SMS links always open your live website.

export function getOtpLength() {
  const n = Number(process.env.OTP_LENGTH || 4);
  return n === 6 ? 6 : 4;
}

export function isDemoOtpAllowed() {
  if (String(process.env.REQUIRE_REAL_SMS || "").toLowerCase() === "true") return false;
  return !getSmsConfig().configured;
}

export function getSmsConfig() {
  const provider = String(process.env.SMS_PROVIDER || "").trim().toLowerCase();

  if (provider === "twilio") {
    const ok = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
    return { configured: ok, provider: ok ? "twilio" : "demo" };
  }
  if (provider === "fast2sms") {
    const ok = Boolean(process.env.SMS_API_KEY);
    return { configured: ok, provider: ok ? "fast2sms" : "demo" };
  }
  if (provider === "msg91") {
    const ok = Boolean(process.env.SMS_API_KEY && process.env.MSG91_TEMPLATE_ID);
    return { configured: ok, provider: ok ? "msg91" : "demo" };
  }
  if (provider === "2factor") {
    const ok = Boolean(process.env.SMS_API_KEY);
    return { configured: ok, provider: ok ? "2factor" : "demo" };
  }
  if (provider === "textbelt") {
    // Public key "textbelt" gives 1 free test SMS/day globally without a credit card.
    return { configured: true, provider: "textbelt" };
  }
  if (provider === "webhook") {
    const ok = Boolean(process.env.SMS_WEBHOOK_URL);
    return { configured: ok, provider: ok ? "webhook" : "demo" };
  }
  return { configured: false, provider: "demo" };
}

export function getAppPublicUrl() {
  const u = String(process.env.APP_PUBLIC_URL || process.env.RP_ORIGIN || "").trim().replace(/\/+$/, "");
  if (!u || u.includes("localhost") || u.includes("127.0.0.1")) return null;
  return u;
}

async function sendViaTwilio(to10, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const to = to10.startsWith("+") ? to10 : `+91${to10}`;

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const params = new URLSearchParams({ To: to, From: from, Body: body });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Twilio error (${res.status})`);
  return { provider: "twilio", messageId: data.sid || null };
}

async function sendViaFast2Sms(to10, { body, otp = null }) {
  const apiKey = process.env.SMS_API_KEY;
  const payload = otp
    ? { route: "otp", variables_values: String(otp), numbers: to10 }
    : { route: "q", message: body, language: "english", flash: 0, numbers: to10 };

  const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
    method: "POST",
    headers: { authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.return === false) {
    throw new Error(Array.isArray(data.message) ? data.message.join(", ") : (data.message || `Fast2SMS error (${res.status})`));
  }
  return { provider: "fast2sms", messageId: data.request_id || null };
}

async function sendViaMsg91(to10, { otp = null, body }) {
  const authkey = process.env.SMS_API_KEY;
  if (otp) {
    const templateId = process.env.MSG91_TEMPLATE_ID;
    const res = await fetch("https://control.msg91.com/api/v5/otp", {
      method: "POST",
      headers: { authkey, "Content-Type": "application/json" },
      body: JSON.stringify({
        template_id: templateId,
        mobile: `91${to10}`,
        otp: String(otp),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.type === "error") throw new Error(data.message || `MSG91 OTP error (${res.status})`);
    return { provider: "msg91", messageId: data.request_id || null };
  }
  const sender = process.env.SMS_SENDER_ID || "CHATNV";
  const res = await fetch("https://control.msg91.com/api/v2/sendsms", {
    method: "POST",
    headers: { authkey, "Content-Type": "application/json" },
    body: JSON.stringify({ sender, route: "4", country: "91", sms: [{ message: body, to: [to10] }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.type === "error") throw new Error(data.message || `MSG91 SMS error (${res.status})`);
  return { provider: "msg91", messageId: data.message || null };
}

async function sendVia2Factor(to10, { otp = null, body }) {
  const apiKey = process.env.SMS_API_KEY;
  if (otp) {
    const res = await fetch(`https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/+91${to10}/${encodeURIComponent(otp)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.Status !== "Success") throw new Error(data.Details || `2Factor error (${res.status})`);
    return { provider: "2factor", messageId: data.Details || null };
  }
  throw new Error("2Factor provider supports OTP only; use Twilio, Fast2SMS, or MSG91 for direct invite SMS (or share via WhatsApp/SMS link).");
}

async function sendViaTextbelt(to10, body) {
  const phone = to10.startsWith("+") ? to10 : `+91${to10}`;
  const key = process.env.SMS_API_KEY || "textbelt";
  const res = await fetch("https://textbelt.com/text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, message: body, key }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Textbelt error (${res.status})`);
  }
  return { provider: "textbelt", messageId: data.textId || null, quotaRemaining: data.quotaRemaining };
}

async function sendViaWebhook(to10, { body, otp = null }) {
  const url = String(process.env.SMS_WEBHOOK_URL || "").trim();
  const apiKey = String(process.env.SMS_API_KEY || "").trim();
  const phone = to10.startsWith("+") ? to10 : `+91${to10}`;
  const headers = { "Content-Type": "application/json" };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    headers["x-api-key"] = apiKey;
  }
  const res = await fetch(url, {
    method: "POST",
    headers,
    // Compatible with generic custom gateways & Android-SIM webhooks (recipients/message + phone/body/otp)
    body: JSON.stringify({
      to: phone,
      phone,
      recipients: [phone],
      message: body,
      body,
      otp: otp ? String(otp) : undefined,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `SMS webhook error (${res.status})`);
  }
  return { provider: "webhook", messageId: data.id || data.messageId || null };
}

export async function sendOtpSms(phone10, otp) {
  const cfg = getSmsConfig();
  if (!cfg.configured) {
    return { sent: false, mode: "demo", provider: "demo" };
  }
  const body = `Your Chatnova login OTP is ${otp}. Valid for 5 minutes. Do not share this code.`;
  let result;
  if (cfg.provider === "twilio") result = await sendViaTwilio(phone10, body);
  else if (cfg.provider === "fast2sms") result = await sendViaFast2Sms(phone10, { body, otp });
  else if (cfg.provider === "msg91") result = await sendViaMsg91(phone10, { body, otp });
  else if (cfg.provider === "2factor") result = await sendVia2Factor(phone10, { body, otp });
  else if (cfg.provider === "textbelt") result = await sendViaTextbelt(phone10, body);
  else if (cfg.provider === "webhook") result = await sendViaWebhook(phone10, { body, otp });
  return { sent: true, mode: "sms", ...result };
}

export async function sendInviteSms(phone10, { inviterName, inviteUrl }) {
  const cfg = getSmsConfig();
  if (!cfg.configured) {
    return { sent: false, mode: "manual", provider: "demo", reason: "No SMS provider configured yet" };
  }
  const body = `${inviterName || "A friend"} invited you to chat on Chatnova! Open this link to connect directly: ${inviteUrl}`;
  let result;
  if (cfg.provider === "twilio") result = await sendViaTwilio(phone10, body);
  else if (cfg.provider === "fast2sms") result = await sendViaFast2Sms(phone10, { body });
  else if (cfg.provider === "msg91") result = await sendViaMsg91(phone10, { body });
  else if (cfg.provider === "2factor") result = await sendVia2Factor(phone10, { body });
  else if (cfg.provider === "textbelt") result = await sendViaTextbelt(phone10, body);
  else if (cfg.provider === "webhook") result = await sendViaWebhook(phone10, { body });
  return { sent: true, mode: "sms", ...result };
}
