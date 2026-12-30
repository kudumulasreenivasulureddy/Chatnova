import { io } from "socket.io-client";
import { getDeviceId, getDeviceName, getServerOrigin, refreshAccessToken } from "./api.js";

let socket = null;
let pingTimer = null;
let refreshingAuth = false;

const listeners = new Set();
let connState = {
  status: navigator.onLine ? "connecting" : "offline", // 'connecting' | 'connected' | 'reconnecting' | 'offline'
  latencyMs: null,
  lastConnectedAt: null,
  lastDisconnectReason: null,
  transport: null,
};

function updateConnState(patch) {
  connState = { ...connState, ...patch };
  listeners.forEach((fn) => {
    try { fn(connState); } catch {}
  });
}

export function getConnectionState() {
  return connState;
}

export function subscribeConnectionState(fn) {
  listeners.add(fn);
  fn(connState);
  return () => listeners.delete(fn);
}

function startLatencyProbe() {
  stopLatencyProbe();
  const probe = () => {
    if (!socket?.connected) return;
    const start = performance.now();
    socket.timeout(5000).emit("realtime:ping", { clientTs: Date.now() }, (err) => {
      if (!err) {
        updateConnState({ latencyMs: Math.round(performance.now() - start) });
      }
    });
  };
  probe();
  pingTimer = setInterval(probe, 15000);
}

function stopLatencyProbe() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

const onBrowserOnline = () => {
  if (socket && !socket.connected) {
    updateConnState({ status: "reconnecting" });
    socket.connect();
  }
};
const onBrowserOffline = () => {
  updateConnState({ status: "offline", latencyMs: null });
};

let browserEventsAttached = false;
function attachBrowserEvents() {
  if (browserEventsAttached) return;
  browserEventsAttached = true;
  window.addEventListener("online", onBrowserOnline);
  window.addEventListener("offline", onBrowserOffline);
}

export function connectSocket() {
  const token = localStorage.getItem("pc_access_token");
  if (!token) return null;
  attachBrowserEvents();

  if (socket) {
    if (!socket.connected && navigator.onLine) socket.connect();
    return socket;
  }

  updateConnState({ status: navigator.onLine ? "connecting" : "offline" });

  const socketUrl = getServerOrigin() || "/";
  socket = io(socketUrl, {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 8000,
    timeout: 15000,
    auth: (cb) => {
      cb({
        token: localStorage.getItem("pc_access_token"),
        deviceId: getDeviceId(),
        deviceName: getDeviceName(),
      });
    },
  });

  const onTransportUpgrade = (t) => {
    updateConnState({ transport: t.name });
  };
  let boundEngine = null;

  socket.on("connect", () => {
    const engine = socket.io?.engine;
    const transport = engine?.transport?.name || "websocket";
    updateConnState({
      status: "connected",
      lastConnectedAt: Date.now(),
      lastDisconnectReason: null,
      transport,
    });
    startLatencyProbe();
    if (engine && engine !== boundEngine) {
      boundEngine?.off?.("upgrade", onTransportUpgrade);
      engine.on?.("upgrade", onTransportUpgrade);
      boundEngine = engine;
    }
  });

  socket.on("disconnect", (reason) => {
    stopLatencyProbe();
    updateConnState({
      status: navigator.onLine ? "reconnecting" : "offline",
      latencyMs: null,
      lastDisconnectReason: reason,
    });
  });

  socket.io.on("reconnect_attempt", () => {
    if (navigator.onLine) updateConnState({ status: "reconnecting" });
  });

  socket.on("connect_error", async (err) => {
    const msg = err?.message || "";
    if ((msg === "TOKEN_EXPIRED" || msg.includes("expired")) && !refreshingAuth) {
      refreshingAuth = true;
      try {
        await refreshAccessToken();
        if (socket) socket.connect();
      } catch {
        updateConnState({ status: "offline", lastDisconnectReason: "auth_failed" });
      } finally {
        refreshingAuth = false;
      }
      return;
    }
    updateConnState({
      status: navigator.onLine ? "reconnecting" : "offline",
      latencyMs: null,
      lastDisconnectReason: msg || "connect_error",
    });
  });

  return socket;
}

export function forceReconnectSocket() {
  if (!socket) return connectSocket();
  updateConnState({ status: "reconnecting" });
  if (socket.connected) socket.disconnect();
  socket.connect();
  return socket;
}

export function getSocket() {
  return socket;
}

export function disconnectSocket() {
  stopLatencyProbe();
  socket?.disconnect();
  socket = null;
  updateConnState({ status: "offline", latencyMs: null, transport: null });
}

/**
 * Unauthenticated Socket.IO connection strictly for WhatsApp-style QR device linking.
 */
export function connectQrSocket() {
  const origin = getServerOrigin() || window.location.origin;
  return io(`${origin}/qr`, {
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 5,
  });
}
