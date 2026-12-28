import { spawn } from "child_process";
import fs from "fs";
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

  const fbEmpty = await fetch(`${BASE}/api/auth/firebase-exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert(fbEmpty.status === 400, "POST /api/auth/firebase-exchange rejects missing idToken (400)");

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

  console.log("\nAll Chatnova verification checks passed.");
} finally {
  srv.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
  for (const s of ["", "-wal", "-shm"]) {
    if (fs.existsSync(TEMP_DB + s)) fs.unlinkSync(TEMP_DB + s);
  }
}
