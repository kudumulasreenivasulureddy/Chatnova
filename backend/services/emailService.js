// Real Email OTP delivery service (zero extra dependencies — uses Node's built-in fetch).
//
// Supported lifetime-free providers (set env vars on Render / backend/.env):
//   - "brevo"   -> EMAIL_API_KEY, EMAIL_FROM  (300 real emails/day forever free, no card)
//   - "resend"  -> EMAIL_API_KEY, EMAIL_FROM  (100 real emails/day forever free, no card)
//   - "webhook" -> EMAIL_WEBHOOK_URL, optional EMAIL_API_KEY (custom relay / Google Apps Script)
//   - unset     -> unconfigured (never fakes OTP delivery!)

export function getEmailConfig() {
  const provider = String(process.env.EMAIL_PROVIDER || "").trim().toLowerCase();
  const apiKey = String(process.env.EMAIL_API_KEY || "").trim();
  const from = String(process.env.EMAIL_FROM || "").trim();
  const webhookUrl = String(process.env.EMAIL_WEBHOOK_URL || "").trim();

  if (provider === "brevo") {
    const ok = Boolean(apiKey && from);
    return { configured: ok, provider: ok ? "brevo" : "none" };
  }
  if (provider === "resend") {
    const ok = Boolean(apiKey && from);
    return { configured: ok, provider: ok ? "resend" : "none" };
  }
  if (provider === "webhook") {
    const ok = Boolean(webhookUrl);
    return { configured: ok, provider: ok ? "webhook" : "none" };
  }
  return { configured: false, provider: "none" };
}

function buildOtpHtml(otp) {
  return `
    <div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #e4e8ec;border-radius:16px;background:#ffffff;">
      <h2 style="margin:0 0 8px;color:#111b21;">Chatnova Verification Code</h2>
      <p style="margin:0 0 18px;color:#54656f;font-size:14px;line-height:1.5;">
        Enter this 6-digit code to sign in to your Chatnova account. It expires in <strong>10 minutes</strong>.
      </p>
      <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;color:#00a884;background:#f0f2f5;padding:14px 16px;border-radius:12px;">
        ${otp}
      </div>
      <p style="margin:18px 0 0;color:#8696a0;font-size:12px;">
        If you didn't request this code, you can safely ignore this email. Never share your code with anyone.
      </p>
    </div>
  `.trim();
}

async function sendViaBrevo(toEmail, subject, text, html) {
  const apiKey = String(process.env.EMAIL_API_KEY || "").trim();
  const fromEmail = String(process.env.EMAIL_FROM || "").trim();
  const fromName = String(process.env.EMAIL_FROM_NAME || "Chatnova").trim();
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": apiKey, "Content-Type": "application/json", accept: "application/json" },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      sender: { name: fromName, email: fromEmail },
      to: [{ email: toEmail }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Brevo error (${res.status})`);
  return { provider: "brevo", messageId: data.messageId || null };
}

async function sendViaResend(toEmail, subject, text, html) {
  const apiKey = String(process.env.EMAIL_API_KEY || "").trim();
  const fromEmail = String(process.env.EMAIL_FROM || "").trim();
  const fromName = String(process.env.EMAIL_FROM_NAME || "Chatnova").trim();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      from: fromEmail.includes("<") ? fromEmail : `${fromName} <${fromEmail}>`,
      to: [toEmail],
      subject,
      text,
      html,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Resend error (${res.status})`);
  return { provider: "resend", messageId: data.id || null };
}

async function sendViaWebhook(toEmail, subject, text, html, otp) {
  const url = String(process.env.EMAIL_WEBHOOK_URL || "").trim();
  const apiKey = String(process.env.EMAIL_API_KEY || "").trim();
  const headers = { "Content-Type": "application/json" };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    headers["x-api-key"] = apiKey;
  }
  const res = await fetch(url, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ to: toEmail, subject, text, html, otp: String(otp) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `Email webhook error (${res.status})`);
  return { provider: "webhook", messageId: data.id || data.messageId || null };
}

export async function sendEmailOtp(toEmail, otp) {
  const cfg = getEmailConfig();
  if (!cfg.configured) {
    return { sent: false, provider: "none" };
  }
  const subject = `${otp} is your Chatnova verification code`;
  const text = `Your Chatnova verification code is ${otp}. Valid for 10 minutes. Do not share this code.`;
  const html = buildOtpHtml(otp);

  let result;
  if (cfg.provider === "brevo") result = await sendViaBrevo(toEmail, subject, text, html);
  else if (cfg.provider === "resend") result = await sendViaResend(toEmail, subject, text, html);
  else if (cfg.provider === "webhook") result = await sendViaWebhook(toEmail, subject, text, html, otp);
  return { sent: true, ...result };
}
