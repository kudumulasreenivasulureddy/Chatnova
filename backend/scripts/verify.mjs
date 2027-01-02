import { spawn } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, "..", "..");
const TEST_PORT = Number(process.env.VERIFY_PORT || 4088);
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const TEMP_DB = path.join(os.tmpdir(), `chatnova-verify-${Date.now()}.db`);

const srv = spawn(process.execPath, ["backend/server.js"], {
  cwd: APP_DIR,
  env: { ...process.env, PORT: String(TEST_PORT), HOST: "127.0.0.1", SQLITE_DB_PATH: TEMP_DB },
  stdio: ["ignore", "pipe", "pipe"],
});

function assert(cond, msg) {
  if (!cond) throw new Error(`VERIFY FAILED: ${msg}`);
  console.log(`PASS: ${msg}`);
}

async function waitForPing() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/ping`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Server did not start in time");
}

try {
  const ping = await waitForPing();
  assert(ping.ok, "GET /api/ping healthy");

  const health = await (await fetch(`${BASE}/api/health`)).json();
  assert(health.ok && health.database?.engine, `GET /api/health (${health.database?.engine})`);

  const smsStatus = await (await fetch(`${BASE}/api/auth/sms-status`)).json();
  assert(typeof smsStatus.configured === "boolean" && smsStatus.mode, `GET /api/auth/sms-status (${smsStatus.mode})`);

  const emailOtpStatus = await (await fetch(`${BASE}/api/auth/email-otp/status`)).json();
  assert(typeof emailOtpStatus.configured === "boolean", `GET /api/auth/email-otp/status (${emailOtpStatus.provider})`);

  const emailOtpUnconf = await fetch(`${BASE}/api/auth/email-otp/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "test@example.com" }),
  });
  assert(emailOtpUnconf.status === 503, "POST /api/auth/email-otp/send refuses fake OTP when unconfigured (503)");

  const fbEmpty = await fetch(`${BASE}/api/auth/firebase-exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert(fbEmpty.status === 400, "POST /api/auth/firebase-exchange rejects missing idToken (400)");

  const emailReg = await (await fetch(`${BASE}/api/auth/email/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Verify User", email: "verify@chatnova.test", password: "password123", phone: "9888877777", deviceId: "verify-email" }),
  })).json();
  assert(Boolean(emailReg.accessToken) && emailReg.user?.email === "verify@chatnova.test", "POST /api/auth/email/register created real scrypt account");

  const emailBad = await fetch(`${BASE}/api/auth/email/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "verify@chatnova.test", password: "wrongpassword" }),
  });
  assert(emailBad.status === 401, "POST /api/auth/email/login rejects wrong password (401)");

  const emailOk = await (await fetch(`${BASE}/api/auth/email/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "verify@chatnova.test", password: "password123", deviceId: "verify-email" }),
  })).json();
  assert(Boolean(emailOk.accessToken), "POST /api/auth/email/login succeeded with valid password");

  const emailReReg = await (await fetch(`${BASE}/api/auth/email/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Verify User", email: "verify@chatnova.test", password: "password123", deviceId: "verify-email" }),
  })).json();
  assert(Boolean(emailReReg.accessToken) && emailReReg.existing === true, "POST /api/auth/email/register signs straight in when email + password match");

  const qrInit = await (await fetch(`${BASE}/api/auth/qr/init`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceName: "Verify Laptop" }),
  })).json();
  assert(Boolean(qrInit.sessionId && qrInit.secret && qrInit.code?.length === 6), "POST /api/auth/qr/init created live pairing challenge");

  const qrApprove = await (await fetch(`${BASE}/api/auth/qr/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${emailOk.accessToken}` },
    body: JSON.stringify({ code: qrInit.code }),
  })).json();
  assert(qrApprove.ok === true, "POST /api/auth/qr/approve linked device by 6-char code");

  const qrStatus = await (await fetch(`${BASE}/api/auth/qr/status/${qrInit.sessionId}?secret=${qrInit.secret}`)).json();
  assert(qrStatus.status === "approved" && Boolean(qrStatus.accessToken), "GET /api/auth/qr/status returned linked session JWT");

  const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${emailOk.accessToken}` },
    body: JSON.stringify({ deviceId: "verify-email" }),
  });
  assert(logoutRes.ok, "POST /api/auth/logout revoked session");

  const afterLogoutMe = await fetch(`${BASE}/api/users/me`, {
    headers: { Authorization: `Bearer ${emailOk.accessToken}` },
  });
  assert(afterLogoutMe.status === 401, "GET /api/users/me rejects revoked session (401)");

  await fetch(`${BASE}/api/auth/send-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210" }),
  });
  const login = await (await fetch(`${BASE}/api/auth/verify-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210", code: "1234", deviceId: "verify-cli", deviceName: "Verify Script" }),
  })).json();
  assert(Boolean(login.accessToken), "OTP login issued JWT");

  const h = { "Content-Type": "application/json", Authorization: `Bearer ${login.accessToken}` };
  const stats = await (await fetch(`${BASE}/api/realtime/db/stats`, { headers: h })).json();
  assert(stats.ok && stats.counts?.users >= 4, "GET /api/realtime/db/stats live");

  const metrics = await (await fetch(`${BASE}/api/realtime/metrics`, { headers: h })).json();
  assert(metrics.ok && metrics.http?.totalApiRequests >= 3, "GET /api/realtime/metrics includes HTTP metrics");

  const openapi = await (await fetch(`${BASE}/api/realtime/openapi.json`, { headers: h })).json();
  assert(openapi.openapi === "3.0.3", "GET /api/realtime/openapi.json valid");

  const chats = await (await fetch(`${BASE}/api/chats`, { headers: h })).json();
  assert(Array.isArray(chats) && chats.length > 0, "GET /api/chats returned chats");
  const leaked = chats.some((c) => c.otherUser && ("passwordHash" in c.otherUser || "passwordSalt" in c.otherUser || "appLock" in c.otherUser));
  assert(!leaked, "GET /api/chats strips sensitive fields from otherUser");

  const direct = await (await fetch(`${BASE}/api/chats/personal`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ otherUserId: "u_meera" }),
  })).json();
  assert(direct.type === "personal" && direct.otherUser?.id === "u_meera", "POST /api/chats/personal started 1:1 chat");

  const inviteNeeded = await (await fetch(`${BASE}/api/chats/connect-by-phone`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ phone: "9123456789", name: "Ravi" }),
  })).json();
  assert(inviteNeeded.status === "invite_required" && inviteNeeded.phone === "9123456789", "connect-by-phone returns invite_required for unregistered friend");

  const connected = await (await fetch(`${BASE}/api/chats/connect-by-phone`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ phone: "+91 90000 00001", name: "Ananya" }),
  })).json();
  assert(connected.status === "connected" && Boolean(connected.chat?.id), "connect-by-phone directly connects registered friend");

  const foundUser = await (await fetch(`${BASE}/api/users/find?q=7777`, { headers: h })).json();
  assert(Array.isArray(foundUser) && foundUser.some((u) => u.name === "Verify User"), "GET /api/users/find matches partial 4-digit phone number");

  const cid = chats[0].id;
  const orig = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ text: "=1+1 verify", kind: "text" }),
  })).json();
  const reply = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ text: "verified reply", kind: "text", replyTo: { id: orig.id } }),
  })).json();
  assert(reply.replyTo?.id === orig.id, "replyTo quote persisted");

  const csv = await (await fetch(`${BASE}/api/chats/${cid}/export?format=csv`, { headers: { Authorization: `Bearer ${login.accessToken}` } })).text();
  assert(csv.includes(`"'=1+1 verify"`), "CSV export formula-injection safe");

  // Verify clientTempId idempotency (no duplicate messages on retry)
  const idem1 = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ text: "idempotent test", kind: "text", clientTempId: "idem-001" }),
  })).json();
  const idem2 = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ text: "idempotent test", kind: "text", clientTempId: "idem-001" }),
  })).json();
  assert(idem1.id === idem2.id, "POST /messages prevents duplicate records with same clientTempId");

  // Verify Poll create -> vote -> close -> reject vote on closed poll
  const pollMsg = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ kind: "poll", poll: { question: "Lunch?", options: ["Pizza", "Biryani"] } }),
  })).json();
  const voted = await (await fetch(`${BASE}/api/chats/${cid}/messages/${pollMsg.id}/vote`, {
    method: "POST", headers: h,
    body: JSON.stringify({ optionId: pollMsg.poll.options[1].id }),
  })).json();
  assert(voted.poll.options[1].votes.length === 1, "POST /vote recorded poll vote");
  const closed = await (await fetch(`${BASE}/api/chats/${cid}/messages/${pollMsg.id}/close-poll`, {
    method: "POST", headers: h,
  })).json();
  assert(closed.poll.closed === true, "POST /close-poll closed poll");
  const voteClosed = await fetch(`${BASE}/api/chats/${cid}/messages/${pollMsg.id}/vote`, {
    method: "POST", headers: h,
    body: JSON.stringify({ optionId: pollMsg.poll.options[0].id }),
  });
  assert(voteClosed.status === 409, "Voting on closed poll rejected (409)");

  // Verify Group management: create -> rename/description -> add member -> remove member
  const newGrp = await (await fetch(`${BASE}/api/chats/group`, {
    method: "POST", headers: h,
    body: JSON.stringify({ name: "Ops Group", memberIds: ["u_meera"], isSecret: false }),
  })).json();
  const renamed = await (await fetch(`${BASE}/api/chats/${newGrp.id}`, {
    method: "PATCH", headers: h,
    body: JSON.stringify({ name: "Ops Team", description: "Release coordination" }),
  })).json();
  assert(renamed.name === "Ops Team" && renamed.description === "Release coordination", "PATCH /chats/:id updates group name & description");
  const added = await (await fetch(`${BASE}/api/chats/${newGrp.id}/members`, {
    method: "POST", headers: h,
    body: JSON.stringify({ userId: "u_karthik" }),
  })).json();
  assert(added.ok === true && added.memberCount === 3, "POST /chats/:id/members added member");
  const removed = await (await fetch(`${BASE}/api/chats/${newGrp.id}/members/u_karthik`, {
    method: "DELETE", headers: h,
  })).json();
  assert(removed.ok === true && removed.memberCount === 2, "DELETE /chats/:id/members/:userId removed member");

  // Verify real file upload (valid .txt allowed, dangerous .html rejected)
  const fdOk = new FormData();
  fdOk.append("file", new Blob(["hello chatnova"], { type: "text/plain" }), "note.txt");
  const upOk = await fetch(`${BASE}/api/upload`, {
    method: "POST", headers: { Authorization: `Bearer ${login.accessToken}` }, body: fdOk,
  });
  const upOkData = await upOk.json();
  assert(upOk.status === 201 && upOkData.kind === "document" && upOkData.fileUrl.endsWith(".txt"), "POST /api/upload stores valid document");
  const fdBad = new FormData();
  fdBad.append("file", new Blob(["<script>alert(1)</script>"], { type: "text/html" }), "evil.html");
  const upBad = await fetch(`${BASE}/api/upload`, {
    method: "POST", headers: { Authorization: `Bearer ${login.accessToken}` }, body: fdBad,
  });
  assert(upBad.status === 400, "POST /api/upload blocks dangerous .html file (400)");
  const dlOk = await fetch(`${BASE}${upOkData.fileUrl}`);
  assert(dlOk.status === 200 && (await dlOk.text()) === "hello chatnova", "GET /uploads/:file serves uploaded document");

  // Verify extensionless image upload falls back to MIME extension
  const fdNoExt = new FormData();
  fdNoExt.append("file", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "photo");
  const upNoExt = await fetch(`${BASE}/api/upload`, {
    method: "POST", headers: { Authorization: `Bearer ${login.accessToken}` }, body: fdNoExt,
  });
  const upNoExtData = await upNoExt.json();
  assert(upNoExt.status === 201 && upNoExtData.fileUrl.endsWith(".png"), "POST /api/upload infers .png extension from MIME");

  // Verify Sticker message
  const stickerMsg = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ kind: "sticker", text: "🎉" }),
  })).json();
  assert(stickerMsg.kind === "sticker" && stickerMsg.text === "🎉", "POST /messages stores sticker");

  // Verify Location & Live Location (send -> update -> stop)
  const locMsg = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ kind: "location", location: { lat: 17.385, lng: 78.4867 } }),
  })).json();
  assert(locMsg.kind === "location" && locMsg.location.lat === 17.385, "POST /messages stores shared location");
  const liveMsg = await (await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ kind: "live_location", location: { lat: 17.385, lng: 78.4867 }, liveDurationMs: 15 * 60000 }),
  })).json();
  assert(liveMsg.kind === "live_location" && liveMsg.liveUntil > Date.now(), "POST /messages starts live location");
  const liveUpd = await (await fetch(`${BASE}/api/chats/${cid}/messages/${liveMsg.id}/live-location`, {
    method: "PATCH", headers: h,
    body: JSON.stringify({ lat: 17.4, lng: 78.5 }),
  })).json();
  assert(liveUpd.location.lat === 17.4 && liveUpd.location.lng === 78.5, "PATCH /live-location updates coordinates");
  const liveStop = await (await fetch(`${BASE}/api/chats/${cid}/messages/${liveMsg.id}/live-location/stop`, {
    method: "POST", headers: h,
  })).json();
  assert(liveStop.liveUntil <= Date.now(), "POST /live-location/stop ends sharing");

  // Verify Schedule message (create -> list -> cancel)
  const futureAt = Date.now() + 10 * 60 * 1000;
  const schedRes = await fetch(`${BASE}/api/chats/${cid}/schedule`, {
    method: "POST", headers: h,
    body: JSON.stringify({ text: "Scheduled ping", sendAt: futureAt }),
  });
  const sched = await schedRes.json();
  assert(schedRes.status === 201 && sched.text === "Scheduled ping", "POST /schedule creates scheduled message");
  const schedList = await (await fetch(`${BASE}/api/chats/${cid}/scheduled`, { headers: h })).json();
  assert(schedList.some((s) => s.id === sched.id), "GET /scheduled lists pending message");
  const schedDel = await fetch(`${BASE}/api/scheduled/${sched.id}`, { method: "DELETE", headers: h });
  assert(schedDel.status === 200, "DELETE /scheduled/:id cancels scheduled message");

  // Verify dangerous javascript: URLs are rejected across messages, statuses, and avatars
  const badMsgUrl = await fetch(`${BASE}/api/chats/${cid}/messages`, {
    method: "POST", headers: h,
    body: JSON.stringify({ kind: "document", text: "bad", fileUrl: "javascript:alert(1)" }),
  });
  assert(badMsgUrl.status === 400, "POST /messages blocks javascript: fileUrl (400)");
  const badStatusUrl = await fetch(`${BASE}/api/statuses`, {
    method: "POST", headers: h,
    body: JSON.stringify({ kind: "photo", fileUrl: "javascript:alert(1)" }),
  });
  assert(badStatusUrl.status === 400, "POST /statuses blocks javascript: fileUrl (400)");
  const badAvatarUrl = await fetch(`${BASE}/api/users/me`, {
    method: "PATCH", headers: h,
    body: JSON.stringify({ avatarUrl: "javascript:alert(1)" }),
  });
  assert(badAvatarUrl.status === 400, "PATCH /users/me blocks javascript: avatarUrl (400)");

  // Verify realtime DB user queries/exports never leak password hashes, emails, or phones
  const rtUsers = await (await fetch(`${BASE}/api/realtime/db/collections/users`, { headers: h })).json();
  assert(
    Array.isArray(rtUsers.items) && rtUsers.items.every((u) => !u.passwordHash && !u.passwordSalt && !u.email && !u.phone && !u.appLock && !u.twoFactor),
    "GET /realtime/db/collections/users strips passwordHash, email, phone, appLock, and twoFactor"
  );
  const rtExportUsers = await (await fetch(`${BASE}/api/realtime/db/export/users?format=json`, { headers: h })).json();
  assert(
    Array.isArray(rtExportUsers.items) && rtExportUsers.items.every((u) => !u.passwordHash && !u.passwordSalt && !u.email && !u.phone && !u.appLock && !u.twoFactor),
    "GET /realtime/db/export/users strips passwordHash, email, phone, appLock, and twoFactor"
  );

  // Verify X-Request-Id correlation header is present
  const reqIdRes = await fetch(`${BASE}/api/ping`);
  assert(Boolean(reqIdRes.headers.get("x-request-id")), "API responses include X-Request-Id correlation header");

  // Verify concurrent burst writes (10 simultaneous messages) lose zero messages
  const burstIds = Array.from({ length: 10 }, (_, i) => `burst-${Date.now()}-${i}`);
  const burstRes = await Promise.all(burstIds.map((tempId, i) =>
    fetch(`${BASE}/api/chats/${cid}/messages`, {
      method: "POST", headers: h,
      body: JSON.stringify({ text: `Concurrent msg ${i}`, kind: "text", clientTempId: tempId }),
    })
  ));
  assert(burstRes.every((r) => r.status === 201), "All 10 concurrent message sends succeeded (201)");

  // Verify FULL persistence across a real backend restart
  srv.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 700));
  const srv2 = spawn(process.execPath, ["backend/server.js"], {
    cwd: APP_DIR,
    env: { ...process.env, PORT: String(TEST_PORT), HOST: "127.0.0.1", SQLITE_DB_PATH: TEMP_DB },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    let up2 = false;
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`${BASE}/api/ping`); if (r.ok) { up2 = true; break; } } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    assert(up2, "Backend restarted cleanly on existing SQLite DB");
    const afterRestart = await (await fetch(`${BASE}/api/chats/${cid}/messages`, { headers: h })).json();
    const missing = burstIds.filter((id) => !afterRestart.some((m) => m.clientTempId === id));
    assert(missing.length === 0, `All 10 concurrent messages persisted across backend restart (missing=${missing.length})`);
    const sorted = afterRestart.every((m, idx) => idx === 0 || (m.time || 0) >= (afterRestart[idx - 1].time || 0));
    assert(sorted, "Restored message history is ordered chronologically");
  } finally {
    srv2.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
  }

  // Verify FULL real-time Email OTP flow end-to-end with a local webhook receiver (no fake OTPs!)
  let receivedOtp = null;
  let receivedTo = null;
  const hookSrv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body || "{}");
        receivedTo = parsed.to;
        receivedOtp = parsed.otp;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "hook-msg-1" }));
      } catch {
        res.writeHead(400); res.end();
      }
    });
  });
  await new Promise((resolve) => hookSrv.listen(0, "127.0.0.1", resolve));
  const hookPort = hookSrv.address().port;
  const emailPort = TEST_PORT + 1;
  const EMAIL_BASE = `http://127.0.0.1:${emailPort}`;
  const srv3 = spawn(process.execPath, ["backend/server.js"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      PORT: String(emailPort),
      HOST: "127.0.0.1",
      SQLITE_DB_PATH: TEMP_DB,
      EMAIL_PROVIDER: "webhook",
      EMAIL_WEBHOOK_URL: `http://127.0.0.1:${hookPort}/send`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    let up3 = false;
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`${EMAIL_BASE}/api/ping`); if (r.ok) { up3 = true; break; } } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    assert(up3, "Email-OTP-enabled backend booted cleanly");
    const est = await (await fetch(`${EMAIL_BASE}/api/auth/email-otp/status`)).json();
    assert(est.configured === true && est.provider === "webhook", "GET /email-otp/status reports configured webhook");

    const testEmail = "otptest@example.com";
    const sendRes = await fetch(`${EMAIL_BASE}/api/auth/email-otp/send`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail }),
    });
    assert(sendRes.status === 200 && receivedTo === testEmail && /^\d{6}$/.test(String(receivedOtp)), "POST /email-otp/send dispatched real 6-digit OTP to email webhook");

    const wrongRes = await fetch(`${EMAIL_BASE}/api/auth/email-otp/verify`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, code: receivedOtp === "000000" ? "111111" : "000000", deviceId: "dev-eotp" }),
    });
    assert(wrongRes.status === 400, "POST /email-otp/verify rejects wrong OTP (400)");

    const okRes = await fetch(`${EMAIL_BASE}/api/auth/email-otp/verify`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, code: receivedOtp, name: "OTP User", deviceId: "dev-eotp", deviceName: "Email OTP Test" }),
    });
    const okData = await okRes.json();
    assert(okRes.status === 200 && okData.accessToken && okData.user?.emailVerified === true && okData.user?.name === "OTP User", "POST /email-otp/verify verifies real OTP and issues JWT");

    const reuseRes = await fetch(`${EMAIL_BASE}/api/auth/email-otp/verify`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, code: receivedOtp, deviceId: "dev-eotp" }),
    });
    assert(reuseRes.status === 400, "POST /email-otp/verify enforces one-time OTP use (400 on reuse)");

    const meRes = await fetch(`${EMAIL_BASE}/api/users/me`, { headers: { Authorization: `Bearer ${okData.accessToken}` } });
    assert(meRes.status === 200, "Email OTP session JWT grants access to /api/users/me");
  } finally {
    srv3.kill("SIGTERM");
    hookSrv.close();
    await new Promise((r) => setTimeout(r, 300));
  }

  console.log("\nAll Chatnova verification checks passed.");
} finally {
  srv.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
  for (const s of ["", "-wal", "-shm"]) {
    if (fs.existsSync(TEMP_DB + s)) fs.unlinkSync(TEMP_DB + s);
  }
}
