import { api } from "./api.js";
import { getSocket } from "./socket.js";

const CURSOR_KEY = "pc_rt_db_seq";

export function getLastSeq() {
  const n = Number(localStorage.getItem(CURSOR_KEY) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function setLastSeq(seq) {
  const n = Number(seq);
  if (Number.isFinite(n) && n > getLastSeq()) {
    localStorage.setItem(CURSOR_KEY, String(n));
  }
}

/**
 * Subscribe to live CDC changes for one or more collections via Socket.IO `db:change`.
 * Returns an unsubscribe function.
 */
export function subscribeCollection(collections, handler) {
  const list = Array.isArray(collections) ? collections : [collections];
  const colSet = new Set(list);
  const socket = getSocket();
  if (!socket) return () => {};

  const onChange = (evt) => {
    if (!evt) return;
    if (evt.seq) setLastSeq(evt.seq);
    if (colSet.has(evt.collection) || colSet.has("*")) {
      handler(evt);
    }
  };
  socket.on("db:change", onChange);
  return () => socket.off("db:change", onChange);
}

/**
 * Open a Server-Sent Events (SSE) stream to /api/realtime/db/stream as an alternative
 * or fallback real-time channel alongside Socket.IO.
 */
export function openDbEventStream(collections = [], onEvent, onStatus) {
  if (typeof EventSource === "undefined") return () => {};
  const url = api.getDbStreamUrl(collections);
  const es = new EventSource(url);

  es.addEventListener("connected", (e) => {
    try {
      const payload = JSON.parse(e.data);
      if (payload.latestSeq) setLastSeq(payload.latestSeq);
      onStatus?.({ connected: true, ...payload });
    } catch {}
  });
  es.addEventListener("db:change", (e) => {
    try {
      const evt = JSON.parse(e.data);
      if (evt.seq) setLastSeq(evt.seq);
      onEvent?.(evt);
    } catch {}
  });
  es.onerror = () => onStatus?.({ connected: false });

  return () => es.close();
}

/**
 * Catch up all missed changes since the stored local cursor across devices.
 */
export async function syncMissedChanges(collections = []) {
  const sinceSeq = getLastSeq();
  const res = await api.syncDbDelta({ sinceSeq, collections });
  if (res?.latestSeq) setLastSeq(res.latestSeq);
  return res;
}
