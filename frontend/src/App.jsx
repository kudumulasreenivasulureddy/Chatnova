import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Search, Send, Sparkles, ChevronLeft, Lock, Bot, Moon, Sun, Users, Plus,
  Paperclip, Smile, Mic, Check, CheckCheck, Image as ImageIcon, FileText,
  Video as VideoIcon, X, Edit2, Trash2, Heart, Square, LogOut, Bell, BellOff,
  MicOff, VideoOff, PhoneOff, MonitorUp, Phone, Smartphone, Cloud, Clock,
  Laptop, ShieldCheck, EyeOff, Sliders, UserX, AlertTriangle, ShieldAlert, KeyRound, History,
  Layers, Megaphone, Briefcase, CalendarDays, BadgeCheck, ShoppingBag, BarChart2, Eye,
  MessageSquare, Store, Star, ThumbsUp, ChevronRight, Building2,
  Wallet, QrCode, ScanLine, ArrowUpRight, ArrowDownLeft, RotateCcw, Receipt,
  CheckCircle2, XCircle, Loader2, Filter, IndianRupee, Users2, RefreshCw,
  ListTodo, StickyNote, ShieldQuestion, Activity, Gauge, FileSearch, Plane,
  PartyPopper, Tag, BookOpen, Trash, ToggleLeft, ToggleRight, Info,
  MapPin, Forward, Pin, Link2, Sticker, BarChart3, Wifi, WifiOff, Copy, Download, CornerUpLeft, ArrowDown,
} from "lucide-react";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { api, getServerOrigin, setServerOrigin, resolveMediaUrl, safeRandomUUID } from "./api.js";
import { connectSocket, connectQrSocket, getSocket, disconnectSocket, subscribeConnectionState, forceReconnectSocket } from "./socket.js";
import { subscribeCollection, setLastSeq } from "./realtimeDb.js";
import { enqueue, flushQueue, getQueue } from "./v8/offlineQueue.js";
import { CallManager } from "./webrtc.js";
import { FILTERS, BACKGROUNDS, FACE_FILTERS } from "./videoEffects.js";
import { getOrCreateKeypair, encryptForChat, decryptFromChat, isSecretChatSupported } from "./crypto.js";
import {
  OTP_PROVIDER,
  getActiveAuthMode,
  isFirebaseConfigured,
  sendPhoneOtp,
  verifyPhoneOtp,
  signInWithGoogle,
  signInWithEmail,
} from "./services/authService.js";
import {
  buildInviteLink,
  buildInviteMessage,
  getSmsInviteUrl,
  getWhatsAppInviteUrl,
  copyInviteText,
  shareInvite,
  openInstagramInvite,
  sendAutomatedInvite,
} from "./services/inviteService.js";

/* ---------------- Theme ---------------- */
const themes = {
  light: {
    bg: "#F0F2F5", card: "#FFFFFF", border: "#E4E8EC", text: "#111B21",
    textMuted: "#54656F", textFaint: "#8696A0", bubbleMe: "#D9FDD3", bubbleThem: "#FFFFFF",
    navBg: "#FFFFFF", appBg: "#EFEAE2",
  },
  dark: {
    bg: "#0B141A", card: "#111B21", border: "#222E35", text: "#E9EDEF",
    textMuted: "#8696A0", textFaint: "#667781", bubbleMe: "#005C4B", bubbleThem: "#202C33",
    navBg: "#111B21", appBg: "#080F13",
  },
};
const green = "#00A884";
const brandGradient = "linear-gradient(135deg, #00A884 0%, #008069 100%)";
const violet = "#6C5CE7";
const EMOJIS = ["😂", "❤️", "🔥", "👍", "🎉", "😍", "😮", "🙏", "🥳", "😴", "💯", "🤝", "😅", "🤔", "👏", "😢"];
const STICKERS = ["🎉", "😂", "❤️", "👍", "🔥", "🥳", "😍", "🙌", "😎", "🤝", "🎂", "☕", "🌸", "🐶", "🐱", "⚽"];
const EMOJI_CATEGORIES = {
  Smileys: ["😀", "😃", "😄", "😁", "😅", "😂", "🤣", "😊", "😇", "🙂", "😉", "😍", "🥰", "😘", "😋", "😎", "🤩", "🥳", "🤔", "😮", "😢", "😭", "😡", "😴"],
  Gestures: ["👍", "👎", "👏", "🙌", "🤝", "🙏", "✌️", "🤞", "👌", "👋", "💪", "🫡", "🫶", "☝️", "✋", "🤙"],
  Hearts: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💖", "💗", "💯", "🔥", "⭐", "✨", "💫", "⚡"],
  Fun: ["🎉", "🎊", "🎂", "🎁", "☕", "🍕", "🚀", "🎯", "🏆", "🎵", "📸", "💡", "🌸", "🐶", "🐱", "⚽"],
};
const STICKER_CATEGORIES = {
  Reactions: ["😂", "😍", "👍", "🔥", "😮", "🙏", "😎", "😭", "🤔", "💯", "👏", "🙌"],
  Love: ["❤️", "💖", "🥰", "😘", "🫶", "💐", "🌹", "💕", "😍", "✨", "🤗", "💌"],
  Party: ["🎉", "🥳", "🎊", "🎂", "🎁", "🍾", "🥂", "🎶", "💃", "🕺", "⭐", "🏆"],
  Vibes: ["☕", "🍕", "🚀", "🌸", "🐶", "🐱", "⚽", "🎮", "🏖️", "🌙", "🌈", "😎"],
};
function getRecentEmojis() {
  try {
    const raw = JSON.parse(localStorage.getItem("cn_recent_emojis") || "[]");
    return Array.isArray(raw) ? raw.slice(0, 16) : [];
  } catch { return []; }
}
function saveRecentEmoji(e) {
  try {
    const next = [e, ...getRecentEmojis().filter((x) => x !== e)].slice(0, 16);
    localStorage.setItem("cn_recent_emojis", JSON.stringify(next));
    return next;
  } catch { return [e]; }
}

// Row of status circles: "My status" first (tap to view mine, or to add if none yet),
// then everyone else with an active (non-expired) status. A gradient ring means unviewed;
// a plain gray ring means already viewed — same convention as WhatsApp.
function StatusRow({ T, me, onOpenStatus }) {
  const [mine, setMine] = useState([]);
  const [others, setOthers] = useState([]);

  const refresh = useCallback(() => {
    api.myStatuses().then(setMine).catch(() => {});
    api.listStatuses().then(setOthers).catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30000);
    const socket = getSocket();
    const onStatus = () => refresh();
    socket?.on("status:new", onStatus);
    socket?.on("status:delete", onStatus);
    return () => {
      clearInterval(t);
      socket?.off("status:new", onStatus);
      socket?.off("status:delete", onStatus);
    };
  }, [refresh]);

  const ringStyle = (unviewed) => ({
    width: 54, height: 54, borderRadius: "50%", padding: 2,
    background: unviewed ? brandGradient : T.border,
    display: "flex", alignItems: "center", justifyContent: "center",
  });

  return (
    <div style={{ display: "flex", gap: 14, padding: "10px 16px 4px", overflowX: "auto" }}>
      <button onClick={() => onOpenStatus(mine.length ? { type: "mine" } : { type: "compose" })} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, flexShrink: 0 }}>
        <div style={{ position: "relative" }}>
          <div style={ringStyle(mine.length > 0)}>
            <div style={{ width: "100%", height: "100%", borderRadius: "50%", overflow: "hidden", background: T.card }}>
              <Avatar name={me?.name || "Me"} size={50} color={me?.avatarColor} avatarUrl={me?.avatarUrl} />
            </div>
          </div>
          <div style={{ position: "absolute", bottom: -2, right: -2, width: 18, height: 18, borderRadius: "50%", background: green, border: `2px solid ${T.card}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Plus size={11} color="#fff" />
          </div>
        </div>
        <span style={{ fontSize: 9.5, color: T.textMuted }}>My status</span>
      </button>

      {others.map((u) => (
        <button key={u.userId} onClick={() => onOpenStatus({ type: "user", userId: u.userId })} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <div style={ringStyle(!u.allViewed)}>
            <div style={{ width: "100%", height: "100%", borderRadius: "50%", overflow: "hidden", background: T.card }}>
              <Avatar name={u.name} size={50} color={u.avatarColor} avatarUrl={u.avatarUrl} />
            </div>
          </div>
          <span style={{ fontSize: 9.5, color: T.textMuted, maxWidth: 54, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{u.name}</span>
        </button>
      ))}
    </div>
  );
}


function initials(name = "") {
  return name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}
function timeStr(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function formatListTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
function formatDateDivider(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined });
}
const PENDING_CONNECT_KEY = "pc_pending_connect";

function readPendingConnect() {
  try {
    const raw = localStorage.getItem(PENDING_CONNECT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function captureInviteParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const connect = (params.get("connect") || "").replace(/\D/g, "").slice(-10);
    if (connect.length === 10) {
      const from = (params.get("from") || "A friend").slice(0, 60);
      localStorage.setItem(PENDING_CONNECT_KEY, JSON.stringify({ phone: connect, from }));
      // Keep URL clean after saving
      params.delete("connect");
      params.delete("from");
      const nextQs = params.toString();
      const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", nextUrl);
    }
  } catch {}
}

function InviteOptionsCard({ T, invite, onNotify, onDone }) {
  const [sendingSms, setSendingSms] = useState(false);
  const [smsSent, setSmsSent] = useState(Boolean(invite.smsSent));
  const [smsError, setSmsError] = useState(invite.smsError || "");

  const link = invite.inviteUrl || buildInviteLink({
    inviterPhone: invite.inviterPhone,
    inviterName: invite.inviterName,
    baseUrl: invite.appPublicUrl,
  });
  const message = buildInviteMessage({ inviterName: invite.inviterName, link });
  const smsHref = getSmsInviteUrl(invite.phone, message);
  const waHref = getWhatsAppInviteUrl(invite.phone, message);

  const sendDirectSms = async () => {
    setSendingSms(true);
    setSmsError("");
    try {
      const res = await sendAutomatedInvite(invite.phone, invite.savedName, invite.appPublicUrl || window.location.origin);
      if (res.smsSent) {
        setSmsSent(true);
        onNotify?.({ title: "SMS Sent!", body: `Invite sent to +91 ${invite.phone} via ${res.smsProvider}.`, tone: "success" });
      } else {
        setSmsError(res.smsError || "SMS provider not configured on server yet.");
      }
    } catch (e) {
      setSmsError(e.message || "Failed to send SMS");
    } finally {
      setSendingSms(false);
    }
  };

  const handleCopy = async (txt, label = "Invite copied") => {
    try {
      await copyInviteText(txt);
      onNotify?.({ title: label, body: "Ready to paste and send!", tone: "success" });
    } catch {
      onNotify?.({ title: "Copy failed", body: "Please copy the link manually.", tone: "error" });
    }
  };

  const handleInstagram = async () => {
    try {
      await openInstagramInvite(message);
      onNotify?.({ title: "Invite copied for Instagram", body: "Ready to paste in DM!", tone: "success" });
    } catch {
      onNotify?.({ title: "Copy failed", body: "Please copy the link manually.", tone: "error" });
    }
  };

  const handleNativeShare = async () => {
    try {
      const res = await shareInvite({ title: "Join me on Chatnova", message, link });
      if (res.method === "clipboard") {
        onNotify?.({ title: "Invite copied", body: "Share link copied for desktop!", tone: "success" });
      }
    } catch {
      onNotify?.({ title: "Share failed", body: "Please copy the link manually.", tone: "error" });
    }
  };

  return (
    <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: 14, padding: 12, marginBottom: 10 }}>
      <p style={{ margin: "0 0 3px", fontSize: 12.5, fontWeight: 700, color: T.text }}>
        {invite.savedName} (+91 {invite.phone}) isn't on Chatnova yet
      </p>
      <p style={{ margin: "0 0 10px", fontSize: 11.5, color: T.textMuted, lineHeight: 1.45 }}>
        Saved to your Contacts! Send them this invite link — when they open it and sign in, you'll connect automatically in chat:
      </p>

      {invite.smsConfigured ? (
        <button
          onClick={sendDirectSms}
          disabled={sendingSms || smsSent}
          style={{ width: "100%", marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: smsSent ? "#15803D" : brandGradient, color: "#fff", borderRadius: 10, padding: "10px 10px", fontSize: 12.5, fontWeight: 700 }}
        >
          <Send size={14} /> {smsSent ? `Real SMS sent to +91 ${invite.phone}` : sendingSms ? "Sending SMS…" : `Send Real SMS via ${invite.smsProvider}`}
        </button>
      ) : (
        <p style={{ margin: "0 0 8px", fontSize: 11, color: T.textMuted, lineHeight: 1.4 }}>
          Choose how you'd like to send your invite:
        </p>
      )}
      {smsError && <p style={{ margin: "0 0 8px", fontSize: 11, color: "#EF4444" }}>{smsError}</p>}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 8 }}>
        <a href={smsHref} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: "#0284C7", color: "#fff", borderRadius: 10, padding: "9px 8px", fontSize: 12, fontWeight: 700, textDecoration: "none" }}>
          <MessageSquare size={14} /> SMS / Messages
        </a>
        <a href={waHref} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: "#16A34A", color: "#fff", borderRadius: 10, padding: "9px 8px", fontSize: 12, fontWeight: 700, textDecoration: "none" }}>
          <Send size={14} /> WhatsApp
        </a>
        <button onClick={handleInstagram} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: "linear-gradient(135deg,#F58529,#DD2A7B,#8134AF)", color: "#fff", borderRadius: 10, padding: "9px 8px", fontSize: 12, fontWeight: 700 }}>
          <Copy size={14} /> Instagram DM
        </button>
        <button onClick={handleNativeShare} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: T.card, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: "9px 8px", fontSize: 12, fontWeight: 700 }}>
          <Forward size={14} /> Share
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <input readOnly value={link} style={{ flex: 1, minWidth: 0, fontSize: 11, background: T.card, border: `1px solid ${T.border}`, borderRadius: 8, padding: "6px 8px", color: T.textMuted }} />
        <button onClick={() => handleCopy(link, "Link copied")} style={{ background: brandGradient, color: "#fff", borderRadius: 8, padding: "6px 10px", fontSize: 11.5, fontWeight: 700 }}>
          Copy
        </button>
      </div>
      {onDone && (
        <button onClick={onDone} style={{ marginTop: 8, fontSize: 11.5, fontWeight: 600, color: T.textMuted }}>
          ← Invite another number
        </button>
      )}
    </div>
  );
}

function NewChatModal({ T, open, onClose, presence, onSelectChat, onCreateGroup, onNotify }) {
  const [users, setUsers] = useState([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [friendPhone, setFriendPhone] = useState("");
  const [friendName, setFriendName] = useState("");
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectErr, setConnectErr] = useState("");
  const [inviteData, setInviteData] = useState(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setQ("");
    setFriendPhone("");
    setFriendName("");
    setConnectErr("");
    setInviteData(null);
    api.listUsers()
      .then((list) => setUsers(Array.isArray(list) ? list : []))
      .catch((e) => onNotify?.({ title: "Could not load users", body: e.message, tone: "error" }))
      .finally(() => setLoading(false));
  }, [open, onNotify]);

  const handleConnectByPhone = async () => {
    setConnectErr("");
    const clean = friendPhone.replace(/\D/g, "").slice(-10);
    if (clean.length !== 10) {
      setConnectErr("Enter a valid 10-digit phone number");
      return;
    }
    setConnectBusy(true);
    try {
      const res = await api.connectByPhone(clean, friendName.trim(), { inviteOrigin: window.location.origin });
      if (res.status === "connected" && res.chat) {
        onNotify?.({ title: "Connected!", body: `Opened chat with ${res.user?.name || "your friend"}.`, tone: "success" });
        onClose();
        onSelectChat(res.chat);
      } else if (res.status === "invite_required") {
        setInviteData(res);
      }
    } catch (e) {
      setConnectErr(e.message || "Could not connect to that number");
    } finally {
      setConnectBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const lower = q.trim().toLowerCase();
  const filtered = users
    .filter((u) => !lower || (u.name || "").toLowerCase().includes(lower) || (u.username || "").toLowerCase().includes(lower))
    .sort((a, b) => Number(presence.has(b.id)) - Number(presence.has(a.id)) || (a.name || "").localeCompare(b.name || ""));

  const start = async (userId) => {
    setBusyId(userId);
    try {
      const chat = await api.startPersonalChat(userId);
      onClose();
      onSelectChat(chat);
    } catch (e) {
      onNotify?.({ title: "Could not start chat", body: e.message, tone: "error" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.48)", zIndex: 95, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 400, maxHeight: "82vh", display: "flex", flexDirection: "column", background: T.card, borderRadius: 20, border: `1px solid ${T.border}`, padding: 16, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.text }}>New Chat / Invite Friend</h3>
          <button className="cn-icon-btn" onClick={onClose}><X size={18} color={T.textMuted} /></button>
        </div>

        {inviteData ? (
          <InviteOptionsCard T={T} invite={inviteData} onNotify={onNotify} onDone={() => { setInviteData(null); setFriendPhone(""); setFriendName(""); }} />
        ) : (
          <div style={{ background: T.bg, borderRadius: 14, padding: 11, marginBottom: 10, border: `1px solid ${T.border}` }}>
            <p style={{ margin: "0 0 7px", fontSize: 11.5, fontWeight: 700, color: T.text }}>Add or invite friend by phone number</p>
            <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 5, flex: 1, background: T.card, border: `1px solid ${T.border}`, borderRadius: 10, padding: "7px 9px" }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: T.textMuted }}>+91</span>
                <input
                  value={friendPhone}
                  onChange={(e) => setFriendPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  onKeyDown={(e) => e.key === "Enter" && handleConnectByPhone()}
                  placeholder="Friend's number"
                  style={{ border: "none", outline: "none", background: "transparent", flex: 1, minWidth: 0, fontSize: 13, color: T.text }}
                />
              </div>
              <button
                onClick={handleConnectByPhone}
                disabled={connectBusy || friendPhone.length < 10}
                style={{ background: friendPhone.length === 10 ? brandGradient : T.border, color: "#fff", borderRadius: 10, padding: "0 13px", fontSize: 12, fontWeight: 700, flexShrink: 0 }}
              >
                {connectBusy ? "…" : "Connect"}
              </button>
            </div>
            <input
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
              placeholder="Friend's name (optional)"
              style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 10, padding: "7px 10px", fontSize: 12.5, background: T.card, color: T.text }}
            />
            {connectErr && <p style={{ margin: "6px 0 0", fontSize: 11.5, color: "#EF4444" }}>{connectErr}</p>}
          </div>
        )}

        <button onClick={() => { onClose(); onCreateGroup(); }} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "10px 12px", borderRadius: 12, background: "rgba(0,168,132,0.1)", color: T.text, marginBottom: 10, textAlign: "left" }}>
          <div style={{ width: 38, height: 38, borderRadius: "50%", background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Users size={18} color="#fff" />
          </div>
          <div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: green }}>Create New Group</p>
            <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>Chat or call with up to 8 people</p>
          </div>
        </button>

        <div className="cn-input-focus" style={{ display: "flex", alignItems: "center", gap: 8, background: T.bg, border: `1px solid transparent`, borderRadius: 12, padding: "8px 12px", marginBottom: 10 }}>
          <Search size={15} color={T.textMuted} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people…" style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 13.5, color: T.text }} />
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          {loading ? (
            <p style={{ textAlign: "center", color: T.textFaint, fontSize: 13, margin: "20px 0" }}>Loading users…</p>
          ) : filtered.length === 0 ? (
            <p style={{ textAlign: "center", color: T.textFaint, fontSize: 13, margin: "20px 0" }}>No users found.</p>
          ) : (
            filtered.map((u) => {
              const online = presence.has(u.id);
              return (
                <button
                  key={u.id}
                  disabled={busyId === u.id}
                  onClick={() => start(u.id)}
                  className="cn-chat-row"
                  style={{ margin: "2px 0", width: "100%", padding: "9px 10px" }}
                >
                  <Avatar name={u.name || "?"} size={40} online={online} color={u.avatarColor} avatarUrl={u.avatarUrl} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {u.name} {u.username && <span style={{ fontWeight: 500, fontSize: 11.5, color: T.textFaint }}>@{u.username}</span>}
                    </p>
                    <p style={{ margin: 0, fontSize: 11.5, color: online ? green : T.textMuted }}>
                      {online ? "online now" : (u.status || "Tap to start chatting")}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function WelcomePane({ T, me, onOpenNewChat, onOpenCreateGroup, onOpenContacts, onOpenAI, connState, onOpenLiveModal }) {
  return (
    <div className="cn-welcome" style={{ background: T.bg }}>
      <div style={{
        width: 76, height: 76, borderRadius: 24, background: brandGradient,
        display: "flex", alignItems: "center", justifyContent: "center",
        boxShadow: "0 16px 40px rgba(0,168,132,0.28)", marginBottom: 20,
      }}>
        <MessageSquare size={36} color="#fff" />
      </div>
      <h2 style={{ margin: "0 0 8px", fontSize: 26, fontWeight: 800, color: T.text, letterSpacing: -0.5 }}>
        Welcome back, {me?.name || "Friend"}
      </h2>
      <p style={{ margin: "0 0 24px", maxWidth: 420, fontSize: 14, lineHeight: 1.6, color: T.textMuted }}>
        Select a conversation from the left sidebar to start chatting in real time with delivery ticks, typing indicators, HD WebRTC calls, and end-to-end encrypted Secret Chats.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", marginBottom: 26 }}>
        <button onClick={onOpenNewChat} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: brandGradient, color: "#fff", borderRadius: 12, padding: "11px 18px", fontSize: 13.5, fontWeight: 700, boxShadow: "0 6px 18px rgba(0,168,132,0.25)" }}>
          <MessageSquare size={16} /> New Chat
        </button>
        <button onClick={onOpenCreateGroup} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: T.card, color: T.text, border: `1px solid ${T.border}`, borderRadius: 12, padding: "11px 18px", fontSize: 13.5, fontWeight: 600 }}>
          <Plus size={16} /> New Group
        </button>
        <button onClick={onOpenContacts} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: T.card, color: T.text, border: `1px solid ${T.border}`, borderRadius: 12, padding: "11px 18px", fontSize: 13.5, fontWeight: 600 }}>
          <Users size={16} /> Contacts
        </button>
        <button onClick={onOpenAI} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: T.card, color: T.text, border: `1px solid ${T.border}`, borderRadius: 12, padding: "11px 18px", fontSize: 13.5, fontWeight: 600 }}>
          <Sparkles size={16} color={violet} /> AI Assistant
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: T.textFaint }}>
        <Lock size={13} color={green} />
        <span>End-to-end encrypted · Real-time sync</span>
        <span>·</span>
        <button onClick={onOpenLiveModal} style={{ color: green, fontWeight: 700 }}>
          {connState?.status === "connected" ? `Connected${connState.latencyMs != null ? ` (${connState.latencyMs}ms)` : ""}` : "Connection"}
        </button>
      </div>
    </div>
  );
}
function formatLastSeen(ts) {
  if (!ts) return "offline";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "last seen just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `last seen ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `last seen ${diffHr}h ago`;
  return `last seen ${new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

function LiveStatusPill({ connState, myOnlineDevices, onClick, T }) {
  const isLive = connState.status === "connected";
  const isReconnecting = connState.status === "reconnecting" || connState.status === "connecting";
  const color = isLive ? "#16A34A" : isReconnecting ? "#D97706" : "#DC2626";
  const tip = isLive
    ? `Connected${connState.latencyMs != null ? ` (${connState.latencyMs}ms)` : ""}${myOnlineDevices > 1 ? ` · ${myOnlineDevices} devices` : ""}`
    : isReconnecting ? "Syncing…" : "Offline";
  return (
    <button
      onClick={onClick}
      title={tip}
      aria-label={tip}
      style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 18, height: 18, borderRadius: "50%", flexShrink: 0,
        background: `${color}1F`, border: `1px solid ${color}44`,
      }}
    >
      <span className={isLive ? "cn-live-dot" : ""} style={{ width: 7, height: 7, borderRadius: "50%", background: color, display: "inline-block" }} />
    </button>
  );
}

function LiveStatusModal({ T, open, onClose, connState, onlineCount, myOnlineDevices, dbEvents = [] }) {
  const [tab, setTab] = useState("server"); // 'server' | 'database'
  const [statusData, setStatusData] = useState(null);
  const [dbStats, setDbStats] = useState(null);
  const [qrUrl, setQrUrl] = useState("");
  const [copiedUrl, setCopiedUrl] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState("");
  const [queuedCount, setQueuedCount] = useState(() => getQueue().length);

  const shareUrl = statusData?.lanUrls?.[0] || window.location.origin;

  const refreshAll = useCallback(() => {
    api.getRealtimeStatus().then(setStatusData).catch(() => {});
    api.getDbStats().then(setDbStats).catch(() => {});
    setQueuedCount(getQueue().length);
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshAll();
    const t = setInterval(refreshAll, 5000);
    return () => clearInterval(t);
  }, [open, refreshAll]);

  useEffect(() => {
    if (!open || !shareUrl) return;
    QRCode.toDataURL(shareUrl, { width: 168, margin: 1 }).then(setQrUrl).catch(() => {});
  }, [open, shareUrl]);

  if (!open) return null;

  const copy = async (u) => {
    try { await navigator.clipboard.writeText(u); setCopiedUrl(u); setTimeout(() => setCopiedUrl(""), 1500); } catch {}
  };

  const runSnapshot = async () => {
    setBackupBusy(true);
    setBackupMsg("");
    try {
      const snap = await api.createDbBackup("ui");
      setBackupMsg(`Saved ${snap.filename} (${Math.round((snap.sizeBytes || 0) / 1024)} KB)`);
    } catch (e) {
      setBackupMsg(e.message || "Backup failed");
    } finally {
      setBackupBusy(false);
    }
  };

  const runCheckpoint = async () => {
    setBackupBusy(true);
    setBackupMsg("");
    try {
      const ck = await api.checkpointDbWal("PASSIVE");
      setBackupMsg(`WAL checkpointed (${ck.checkpointedFrames}/${ck.logFrames} frames)`);
      refreshAll();
    } catch (e) {
      setBackupMsg(e.message || "Checkpoint failed");
    } finally {
      setBackupBusy(false);
    }
  };

  const fmtBytes = (b = 0) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`);
  const isLive = connState.status === "connected";
  const accent = isLive ? "#16A34A" : connState.status === "offline" ? "#DC2626" : "#D97706";

  return (
    <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.48)", zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 410, maxHeight: "90vh", overflowY: "auto", background: T.card, borderRadius: 20, border: `1px solid ${T.border}`, padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.28)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {isLive ? <Wifi size={18} color={accent} /> : <WifiOff size={18} color={accent} />}
            <h3 style={{ margin: 0, fontSize: 15.5, color: T.text }}>Real-Time Server &amp; DB</h3>
          </div>
          <button onClick={onClose}><X size={18} color={T.textMuted} /></button>
        </div>

        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[
            { id: "server", label: "Server & Devices" },
            { id: "database", label: `Database (${dbStats?.engine || "…"})` },
          ].map((item) => (
            <button key={item.id} onClick={() => setTab(item.id)} style={{
              flex: 1, padding: "7px 10px", borderRadius: 10, fontSize: 12, fontWeight: 700,
              background: tab === item.id ? brandGradient : T.bg,
              color: tab === item.id ? "#fff" : T.textMuted,
            }}>
              {item.label}
            </button>
          ))}
        </div>

        {tab === "server" ? (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
              {[
                { label: "Status", value: connState.status.toUpperCase(), color: accent },
                { label: "Latency (RTT)", value: connState.latencyMs != null ? `${connState.latencyMs} ms` : "—", color: T.text },
                { label: "Online users", value: String(statusData?.onlineUsersCount ?? onlineCount), color: T.text },
                { label: "Your devices live", value: String(statusData?.myOnlineDevices ?? myOnlineDevices), color: T.text },
                { label: "Transport", value: connState.transport || "auto", color: T.text },
                { label: "Queued offline", value: String(queuedCount), color: queuedCount > 0 ? "#D97706" : T.text },
              ].map((stat) => (
                <div key={stat.label} style={{ background: T.bg, borderRadius: 12, padding: "9px 11px" }}>
                  <p style={{ margin: 0, fontSize: 10.5, color: T.textMuted }}>{stat.label}</p>
                  <p style={{ margin: "2px 0 0", fontSize: 13.5, fontWeight: 700, color: stat.color }}>{stat.value}</p>
                </div>
              ))}
            </div>

            <div style={{ background: T.bg, borderRadius: 14, padding: 12, textAlign: "center", marginBottom: 12 }}>
              <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 700, color: T.text }}>Connect another device live</p>
              {qrUrl && <img src={qrUrl} alt="Connect device QR" style={{ width: 152, height: 152, borderRadius: 10, background: "#fff", padding: 4 }} />}
              <p style={{ margin: "8px 0 6px", fontSize: 11, color: T.textMuted }}>Open on your phone (same Wi-Fi) or another browser tab:</p>
              {(statusData?.lanUrls?.length ? statusData.lanUrls : [window.location.origin]).slice(0, 3).map((u) => (
                <button key={u} onClick={() => copy(u)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", background: T.card, border: `1px solid ${T.border}`, borderRadius: 9, padding: "7px 10px", marginTop: 5, fontSize: 11.5, color: T.text }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u}</span>
                  {copiedUrl === u ? <Check size={13} color="#16A34A" /> : <Copy size={13} color={T.textMuted} />}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
              {[
                { label: "DB Engine", value: dbStats?.engine || "—", color: "#16A34A" },
                { label: "Journal Mode", value: String(dbStats?.journalMode || "—").toUpperCase(), color: T.text },
                { label: "CDC Sequence #", value: String(dbStats?.latestSeq ?? 0), color: violet },
                { label: "CDC Events", value: String(dbStats?.totalEvents ?? 0), color: T.text },
                { label: "DB Size", value: fmtBytes(dbStats?.fileSizeBytes), color: T.text },
                { label: "WAL Size", value: fmtBytes(dbStats?.walSizeBytes), color: T.text },
              ].map((stat) => (
                <div key={stat.label} style={{ background: T.bg, borderRadius: 12, padding: "9px 11px" }}>
                  <p style={{ margin: 0, fontSize: 10.5, color: T.textMuted }}>{stat.label}</p>
                  <p style={{ margin: "2px 0 0", fontSize: 13, fontWeight: 700, color: stat.color }}>{stat.value}</p>
                </div>
              ))}
            </div>

            <div style={{ background: T.bg, borderRadius: 12, padding: 10, marginBottom: 10 }}>
              <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>Indexed Collections</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                {["users", "chats", "messages", "statuses", "notifications", "tasks", "notes", "events", "calls"].map((col) => (
                  <div key={col} style={{ background: T.card, borderRadius: 8, padding: "5px 7px", fontSize: 11, display: "flex", justifyContent: "space-between", color: T.text }}>
                    <span style={{ color: T.textMuted }}>{col}</span>
                    <strong>{dbStats?.counts?.[col] ?? 0}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: T.bg, borderRadius: 12, padding: 10, marginBottom: 10 }}>
              <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>Live CDC Feed (last {dbEvents.length})</p>
              {dbEvents.length === 0 ? (
                <p style={{ margin: 0, fontSize: 11, color: T.textFaint }}>Waiting for live database writes…</p>
              ) : (
                <div style={{ maxHeight: 110, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                  {dbEvents.slice().reverse().map((ev, i) => (
                    <div key={`${ev.seq}-${i}`} style={{ fontSize: 10.5, fontFamily: "monospace", background: T.card, padding: "4px 7px", borderRadius: 6, color: T.text, display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <span>#{ev.seq} {ev.op.toUpperCase()} {ev.collection}</span>
                      <span style={{ color: T.textFaint }}>{new Date(ev.createdAt).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
              <button onClick={runSnapshot} disabled={backupBusy} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: T.bg, border: `1px solid ${T.border}`, color: T.text, borderRadius: 11, padding: 9, fontSize: 11.5, fontWeight: 700 }}>
                <Cloud size={13} /> {backupBusy ? "Working…" : "Snapshot"}
              </button>
              <button onClick={runCheckpoint} disabled={backupBusy} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: T.bg, border: `1px solid ${T.border}`, color: T.text, borderRadius: 11, padding: "9px 11px", fontSize: 11.5, fontWeight: 700 }}>
                <RefreshCw size={13} /> Flush WAL
              </button>
            </div>
            <div style={{ display: "flex", gap: 5, marginBottom: 8 }}>
              {["messages", "tasks", "notes", "contacts"].map((col) => (
                <button key={col} onClick={() => api.exportCollectionCsv(col).catch(() => {})} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 4, background: T.bg, border: `1px solid ${T.border}`, color: T.textMuted, borderRadius: 9, padding: "6px 4px", fontSize: 10.5, fontWeight: 600 }} title={`Export ${col} CSV`}>
                  <Download size={11} /> {col}
                </button>
              ))}
            </div>
            {backupMsg && <p style={{ margin: "0 0 10px", fontSize: 11, color: "#16A34A", textAlign: "center" }}>{backupMsg}</p>}
          </>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => { forceReconnectSocket(); refreshAll(); }} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: brandGradient, color: "#fff", borderRadius: 12, padding: 10, fontSize: 12.5, fontWeight: 700 }}>
            <RefreshCw size={14} /> Reconnect &amp; Sync
          </button>
          <button onClick={onClose} style={{ background: T.bg, color: T.text, borderRadius: 12, padding: "10px 14px", fontSize: 12.5, fontWeight: 600 }}>Close</button>
        </div>
      </div>
    </div>
  );
}

function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div style={{ position: "fixed", top: 14, left: "50%", transform: "translateX(-50%)", zIndex: 120, display: "flex", flexDirection: "column", gap: 8, width: "min(92vw, 380px)", pointerEvents: "none" }}>
      {toasts.map((t) => {
        const bg = t.tone === "error" ? "#DC2626" : t.tone === "warn" ? "#B45309" : t.tone === "success" ? "#15803D" : "#1E293B";
        return (
          <div key={t.id} className="cn-toast" onClick={() => { t.onClick?.(); onDismiss(t.id); }} style={{ pointerEvents: "auto", background: bg, color: "#fff", borderRadius: 12, padding: "10px 13px", boxShadow: "0 10px 28px rgba(0,0,0,.25)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, cursor: t.onClick ? "pointer" : "default" }}>
            <div style={{ minWidth: 0 }}>
              {t.title && <p style={{ margin: 0, fontSize: 12, fontWeight: 700 }}>{t.title}</p>}
              <p style={{ margin: t.title ? "2px 0 0" : 0, fontSize: 11.5, opacity: 0.94, overflow: "hidden", textOverflow: "ellipsis" }}>{t.body}</p>
            </div>
            <button onClick={(e) => { e.stopPropagation(); onDismiss(t.id); }} style={{ color: "#fff", opacity: 0.85, flexShrink: 0 }}><X size={14} /></button>
          </div>
        );
      })}
    </div>
  );
}
// Pure-JSX safe rich formatter: code blocks, blockquotes, lists, bold, italic,
// underline, strikethrough, inline code, links, and @mentions (zero innerHTML / XSS).
function renderInlineTokens(text = "", keyPrefix = "t") {
  const inlineRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|__[^_\n]+__|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s<>"']+|@[A-Za-z][A-Za-z0-9 ]{0,30}?(?=[.,!?\n]|$| @))/g;
  const parts = String(text).split(inlineRe);
  return parts.map((part, i) => {
    const k = `${keyPrefix}-${i}`;
    if (!part) return null;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={k} className="cn-inline-code">{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={k}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <strong key={k}>{part.slice(1, -1)}</strong>;
    }
    if (part.startsWith("__") && part.endsWith("__") && part.length > 4) {
      return <u key={k}>{part.slice(2, -2)}</u>;
    }
    if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
      return <em key={k}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("~") && part.endsWith("~") && part.length > 2) {
      return <s key={k}>{part.slice(1, -1)}</s>;
    }
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={k}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          style={{ color: "#0284C7", textDecoration: "underline", wordBreak: "break-all" }}
        >
          {part}
        </a>
      );
    }
    if (part.startsWith("@")) {
      return <span key={k} style={{ fontWeight: 700, color: violet }}>{part}</span>;
    }
    return <React.Fragment key={k}>{part}</React.Fragment>;
  });
}

function renderTextWithMentions(text = "") {
  const src = String(text || "");
  if (!src) return null;
  // Split fenced code blocks first so inner markdown isn't altered
  const segments = src.split(/(```[\s\S]*?```)/g);
  return segments.map((seg, sIdx) => {
    if (seg.startsWith("```") && seg.endsWith("```") && seg.length >= 6) {
      const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, "");
      return <pre key={`cb-${sIdx}`} className="cn-code-block">{inner}</pre>;
    }
    const lines = seg.split("\n");
    return (
      <React.Fragment key={`sg-${sIdx}`}>
        {lines.map((line, lIdx) => {
          const isQuote = /^>\s+/.test(line);
          const isBullet = /^[-*]\s+/.test(line);
          const isNum = /^\d+\.\s+/.test(line);
          let content;
          if (isQuote) {
            content = <div className="cn-quote-block">{renderInlineTokens(line.replace(/^>\s+/, ""), `q-${sIdx}-${lIdx}`)}</div>;
          } else if (isBullet) {
            content = <div style={{ paddingLeft: 10 }}>• {renderInlineTokens(line.replace(/^[-*]\s+/, ""), `b-${sIdx}-${lIdx}`)}</div>;
          } else if (isNum) {
            content = <div style={{ paddingLeft: 10 }}>{renderInlineTokens(line, `n-${sIdx}-${lIdx}`)}</div>;
          } else {
            content = renderInlineTokens(line, `l-${sIdx}-${lIdx}`);
          }
          return (
            <React.Fragment key={`ln-${sIdx}-${lIdx}`}>
              {content}
              {lIdx < lines.length - 1 && !isQuote && !isBullet && !isNum && <br />}
            </React.Fragment>
          );
        })}
      </React.Fragment>
    );
  });
}

// Compact voice note player with 1x / 1.5x / 2x playback speed control.
function VoicePlayer({ src }) {
  const audioRef = useRef(null);
  const [speed, setSpeed] = useState(1);
  const cycleSpeed = (e) => {
    e.stopPropagation();
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };
  return (
    <div className="cn-voice-row" onClick={(e) => e.stopPropagation()}>
      <audio ref={audioRef} src={src} controls preload="metadata" style={{ height: 34, flex: 1, minWidth: 140 }} />
      <button type="button" className="cn-speed-pill" onClick={cycleSpeed} title="Playback speed">
        {speed}×
      </button>
    </div>
  );
}

// Gentle Web Audio notification chime (zero external audio file; respects pc_sound toggle).
function playMessageChime() {
  if (localStorage.getItem("pc_sound") === "0") return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    setTimeout(() => ctx.close().catch(() => {}), 300);
  } catch {}
}

function Avatar({ name, size = 40, online, color = "#7C6FE0", avatarUrl }) {
  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      {avatarUrl ? (
        <img src={resolveMediaUrl(avatarUrl)} alt={name} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", display: "block" }} />
      ) : (
        <div style={{
          width: size, height: size, borderRadius: "50%", background: color, color: "#fff",
          display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: size * 0.38,
        }}>
          {initials(name)}
        </div>
      )}
      {online !== undefined && (
        <span style={{
          position: "absolute", bottom: 0, right: 0, width: size * 0.28, height: size * 0.28,
          borderRadius: "50%", background: online ? green : "#ccc", border: "2px solid #fff",
        }} />
      )}
    </div>
  );
}

/* ---------------- Login ---------------- */
function LoginScreen({ T, onLoggedIn }) {
  const [tab, setTab] = useState("email"); // "email" | "qr" | "phone"
  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [country, setCountry] = useState({ iso: "IN", name: "India", dial: "+91" });
  const [countryOpen, setCountryOpen] = useState(false);
  const activeAuthMode = getActiveAuthMode();
  const [otpMode, setOtpMode] = useState(activeAuthMode === "firebase" ? "sms" : "unconfigured");
  const [otpLength, setOtpLength] = useState(activeAuthMode === "firebase" ? 6 : 4);
  const [resendSec, setResendSec] = useState(0);
  // Real Email + Password (works immediately with scrypt hashing — no fake OTP)
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [emailPhone, setEmailPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [createAccount, setCreateAccount] = useState(false);
  // Real 6-digit Email OTP (Brevo / Resend / webhook) — enabled automatically once configured on server
  const [emailOtpConfigured, setEmailOtpConfigured] = useState(false);
  const [emailMode, setEmailMode] = useState("password"); // "otp" | "password"
  const [emailOtpStep, setEmailOtpStep] = useState("enter"); // "enter" | "verify"
  const [emailOtpCode, setEmailOtpCode] = useState("");
  // Real WhatsApp-style QR Device Linking state
  const [qrState, setQrState] = useState(null); // { sessionId, secret, code, dataUrl, expiresAt }
  const [qrExpired, setQrExpired] = useState(false);

  useEffect(() => {
    api.getEmailOtpStatus()
      .then((st) => {
        if (st?.configured) {
          setEmailOtpConfigured(true);
          setEmailMode("otp");
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (activeAuthMode === "firebase") {
      setOtpMode("sms");
      setOtpLength(6);
      return;
    }
    api.getSmsStatus()
      .then((st) => {
        setOtpMode(st.mode === "sms" ? "sms" : "unconfigured");
        setOtpLength(st.otpLength === 6 ? 6 : 4);
      })
      .catch(() => setOtpMode("unconfigured"));
  }, [activeAuthMode]);

  useEffect(() => {
    if (resendSec <= 0) return;
    const t = setTimeout(() => setResendSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendSec]);

  const finishLogin = useCallback((data) => {
    localStorage.setItem("pc_access_token", data.accessToken);
    localStorage.setItem("pc_refresh_token", data.refreshToken);
    onLoggedIn(data.user);
  }, [onLoggedIn]);

  const startQrSession = useCallback(async () => {
    setError("");
    setQrExpired(false);
    try {
      const info = await api.qrInit();
      const dataUrl = await QRCode.toDataURL(info.qrPayload, { width: 200, margin: 2, color: { dark: "#111B21", light: "#FFFFFF" } });
      setQrState({ ...info, dataUrl });
    } catch (e) {
      setError(e.message || "Could not start QR login");
    }
  }, []);

  useEffect(() => {
    if (tab !== "qr") return;
    startQrSession();
  }, [tab, startQrSession]);

  useEffect(() => {
    if (tab !== "qr" || !qrState) return;
    let done = false;
    const sock = connectQrSocket();
    const handleApproved = (payload) => {
      if (done || !payload?.accessToken) return;
      done = true;
      sock.disconnect();
      finishLogin(payload);
    };
    sock.on("connect", () => sock.emit("qr:watch", { sessionId: qrState.sessionId }));
    sock.on("qr:approved", handleApproved);

    const poll = setInterval(async () => {
      if (done) return;
      if (Date.now() > qrState.expiresAt) {
        setQrExpired(true);
        clearInterval(poll);
        return;
      }
      try {
        const st = await api.qrStatus(qrState.sessionId, qrState.secret);
        if (st.status === "approved" && st.accessToken) handleApproved(st);
      } catch {
        setQrExpired(true);
        clearInterval(poll);
      }
    }, 2500);

    return () => {
      done = true;
      clearInterval(poll);
      sock.disconnect();
    };
  }, [tab, qrState, finishLogin]);

  const COUNTRIES = [
    { iso: "IN", name: "India", dial: "+91" },
    { iso: "US", name: "United States", dial: "+1" },
    { iso: "GB", name: "United Kingdom", dial: "+44" },
    { iso: "AU", name: "Australia", dial: "+61" },
    { iso: "AE", name: "UAE", dial: "+971" },
    { iso: "SG", name: "Singapore", dial: "+65" },
  ];

  const sendOtp = async () => {
    if (otpMode !== "sms") {
      setError("Real SMS OTP isn't active on this server yet. Please use Email or QR Code login.");
      return;
    }
    setError(""); setBusy(true);
    try {
      const res = await sendPhoneOtp(phone, { recaptchaContainerId: "cn-recaptcha-container" });
      if (res.mode) setOtpMode(res.mode);
      if (res.otpLength === 6 || res.otpLength === 4) setOtpLength(res.otpLength);
      setStep("otp");
      setResendSec(30);
    }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const verify = async () => {
    setError(""); setBusy(true);
    try {
      const data = await verifyPhoneOtp(phone, code);
      finishLogin(data);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const handleGoogleLogin = async () => {
    setError(""); setBusy(true);
    try {
      const data = await signInWithGoogle();
      finishLogin(data);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const handleSendEmailOtp = async () => {
    setError(""); setBusy(true);
    try {
      await api.sendEmailOtp(email.trim());
      setEmailOtpStep("verify");
      setResendSec(30);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const handleVerifyEmailOtp = async () => {
    setError(""); setBusy(true);
    try {
      const data = await api.verifyEmailOtp({
        email: email.trim(),
        code: emailOtpCode.trim(),
        name: fullName.trim() || undefined,
        phone: emailPhone.trim() || undefined,
      });
      finishLogin(data);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const handleEmailLogin = async () => {
    setError(""); setBusy(true);
    try {
      const data = createAccount
        ? await api.emailRegister({ name: fullName.trim(), email: email.trim(), password, phone: emailPhone.trim() })
        : await api.emailLogin({ email: email.trim(), password });
      finishLogin(data);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="cn-login-bg">
      <div className="cn-login-card" style={{ background: T.card, border: `1px solid ${T.border}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div style={{ width: 46, height: 46, borderRadius: 15, background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 10px 24px rgba(0,168,132,0.32)" }}>
            <MessageSquare size={23} color="#fff" />
          </div>
          <div>
            <p style={{ margin: 0, fontSize: 20, fontWeight: 800, color: T.text, letterSpacing: -0.4 }}>Chatnova</p>
            <p style={{ margin: 0, fontSize: 11.5, fontWeight: 600, color: green }}>Real-Time Messaging · Calls · AI</p>
          </div>
        </div>

        <h1 style={{ fontSize: 21, fontWeight: 800, margin: "0 0 6px", color: T.text, letterSpacing: -0.4 }}>
          {tab === "qr" ? "Link with QR Code" : tab === "phone" ? (step === "otp" ? "Enter verification code" : "Sign in with Phone") : (createAccount ? "Create your account" : "Sign in to Chatnova")}
        </h1>
        {(() => {
          const inv = readPendingConnect();
          return inv ? (
            <div style={{ margin: "8px 0 10px", padding: "9px 12px", borderRadius: 12, background: "rgba(0,168,132,0.12)", border: "1px solid rgba(0,168,132,0.3)", fontSize: 12, color: T.text, lineHeight: 1.45 }}>
              <strong>{inv.from}</strong> (+91 {inv.phone}) invited you to chat on Chatnova! Sign in below to connect directly.
            </div>
          ) : null;
        })()}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 5, background: T.bg, padding: 4, borderRadius: 12, margin: "12px 0 14px", border: `1px solid ${T.border}` }}>
          {[
            { id: "email", label: "Email" },
            { id: "qr", label: "QR Code" },
            { id: "phone", label: "Phone OTP" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); setError(""); setStep("phone"); }}
              style={{
                padding: "8px 6px", borderRadius: 9, fontSize: 12.5, fontWeight: 700,
                background: tab === t.id ? T.card : "transparent",
                color: tab === t.id ? green : T.textMuted,
                boxShadow: tab === t.id ? "0 1px 4px rgba(0,0,0,0.12)" : "none",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div id="cn-recaptcha-container" />

        {tab === "email" && (
          <div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 10 }}>
              {[
                { id: "otp", label: "Email OTP" },
                { id: "password", label: "Password" },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => { setEmailMode(m.id); setEmailOtpStep("enter"); setError(""); }}
                  style={{
                    padding: "7px 8px", borderRadius: 9, fontSize: 12, fontWeight: 700,
                    border: `1px solid ${emailMode === m.id ? green : T.border}`,
                    background: emailMode === m.id ? "rgba(0,168,132,0.12)" : T.bg,
                    color: emailMode === m.id ? green : T.textMuted,
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {emailMode === "otp" && !emailOtpConfigured ? (
              <div style={{ padding: "12px 13px", borderRadius: 12, background: T.bg, border: `1px solid ${T.border}`, fontSize: 12.5, color: T.textMuted, lineHeight: 1.5 }}>
                <p style={{ margin: "0 0 6px", fontWeight: 700, color: T.text }}>Real-time Email OTP isn't active on the server yet</p>
                <p style={{ margin: "0 0 10px" }}>
                  To send real 6-digit OTP emails, set <code>EMAIL_PROVIDER</code> (<code>brevo</code> or <code>resend</code>), <code>EMAIL_API_KEY</code>, and <code>EMAIL_FROM</code> on the Render server.
                </p>
                <button
                  onClick={() => { setEmailMode("password"); setError(""); }}
                  style={{ width: "100%", borderRadius: 10, padding: "9px 12px", fontWeight: 700, fontSize: 13, background: brandGradient, color: "#fff" }}
                >
                  Use Email &amp; Password instead
                </button>
              </div>
            ) : emailOtpConfigured && emailMode === "otp" ? (
              emailOtpStep === "enter" ? (
                <>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && email && handleSendEmailOtp()}
                    placeholder="Email address"
                    style={{ width: "100%", border: `1.5px solid ${T.border}`, borderRadius: 12, padding: "11px 13px", fontSize: 14, background: T.bg, color: T.text }}
                  />
                  <button
                    onClick={handleSendEmailOtp}
                    disabled={busy || !email}
                    style={{
                      marginTop: 12, width: "100%", borderRadius: 13, padding: 13, fontWeight: 700, fontSize: 14.5,
                      background: email ? brandGradient : T.bg,
                      color: email ? "#fff" : T.textFaint,
                      border: email ? "none" : `1px solid ${T.border}`,
                      boxShadow: email ? "0 8px 20px rgba(0,168,132,0.25)" : "none",
                    }}
                  >
                    {busy ? "Sending code…" : "Send 6-Digit Email OTP"}
                  </button>
                </>
              ) : (
                <>
                  <p style={{ fontSize: 12.5, color: T.textMuted, margin: "0 0 8px" }}>
                    Enter the 6-digit code sent to <strong>{email}</strong>.
                  </p>
                  <input
                    value={emailOtpCode}
                    onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    onKeyDown={(e) => e.key === "Enter" && emailOtpCode.length === 6 && handleVerifyEmailOtp()}
                    placeholder="••••••"
                    style={{ width: "100%", textAlign: "center", fontSize: 24, fontWeight: 700, letterSpacing: 8, border: `1.5px solid ${T.border}`, borderRadius: 12, padding: 12, background: T.bg, color: T.text, marginBottom: 8 }}
                  />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <button onClick={() => { setEmailOtpStep("enter"); setEmailOtpCode(""); setError(""); }} style={{ fontSize: 12, fontWeight: 600, color: T.textMuted }}>
                      Change email
                    </button>
                    <button disabled={resendSec > 0 || busy} onClick={handleSendEmailOtp} style={{ fontSize: 12, fontWeight: 700, color: resendSec > 0 ? T.textFaint : green }}>
                      {resendSec > 0 ? `Resend in ${resendSec}s` : "Resend OTP"}
                    </button>
                  </div>
                  <button
                    onClick={handleVerifyEmailOtp}
                    disabled={busy || emailOtpCode.length !== 6}
                    style={{
                      width: "100%", borderRadius: 13, padding: 13, fontWeight: 700, fontSize: 14.5,
                      background: emailOtpCode.length === 6 ? brandGradient : T.bg,
                      color: emailOtpCode.length === 6 ? "#fff" : T.textFaint,
                      border: emailOtpCode.length === 6 ? "none" : `1px solid ${T.border}`,
                    }}
                  >
                    {busy ? "Verifying…" : "Verify & Sign In"}
                  </button>
                </>
              )
            ) : (
              <>
                {createAccount && (
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full name"
                    style={{ width: "100%", border: `1.5px solid ${T.border}`, borderRadius: 12, padding: "11px 13px", fontSize: 14, background: T.bg, color: T.text, marginBottom: 9 }}
                  />
                )}
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  style={{ width: "100%", border: `1.5px solid ${T.border}`, borderRadius: 12, padding: "11px 13px", fontSize: 14, background: T.bg, color: T.text, marginBottom: 9 }}
                />
                {createAccount && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, border: `1.5px solid ${T.border}`, borderRadius: 12, padding: "10px 13px", background: T.bg, marginBottom: 9 }}>
                    <span style={{ fontWeight: 700, color: T.textMuted, fontSize: 13.5 }}>+91</span>
                    <input
                      value={emailPhone}
                      onChange={(e) => setEmailPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                      placeholder="Phone number (optional, lets friends find you)"
                      style={{ border: "none", outline: "none", flex: 1, fontSize: 13.5, background: "transparent", color: T.text }}
                    />
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", border: `1.5px solid ${T.border}`, borderRadius: 12, background: T.bg, paddingRight: 8 }}>
                  <input
                    type={showPass ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && email && password && (!createAccount || fullName) && handleEmailLogin()}
                    placeholder={createAccount ? "Create password (min 6 chars)" : "Password"}
                    style={{ border: "none", outline: "none", flex: 1, padding: "11px 13px", fontSize: 14, background: "transparent", color: T.text }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    title={showPass ? "Hide password" : "Show password"}
                    style={{ padding: 4, display: "flex", alignItems: "center", color: T.textMuted }}
                  >
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {(() => {
                  const canSubmit = Boolean(email && password && (!createAccount || fullName.trim()));
                  return (
                    <button
                      onClick={handleEmailLogin}
                      disabled={busy || !canSubmit}
                      style={{
                        marginTop: 14, width: "100%", borderRadius: 13, padding: 13, fontWeight: 700, fontSize: 14.5,
                        background: canSubmit ? brandGradient : T.bg,
                        color: canSubmit ? "#fff" : T.textFaint,
                        border: canSubmit ? "none" : `1px solid ${T.border}`,
                        boxShadow: canSubmit ? "0 8px 20px rgba(0,168,132,0.25)" : "none",
                        cursor: canSubmit ? "pointer" : "not-allowed",
                      }}
                    >
                      {busy ? "Please wait…" : createAccount ? "Create Account" : "Sign In"}
                    </button>
                  );
                })()}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 11, gap: 8 }}>
                  <button onClick={() => { setCreateAccount((v) => !v); setError(""); }} style={{ fontSize: 12.5, fontWeight: 600, color: green }}>
                    {createAccount ? "Already have an account? Sign in" : "Create an account"}
                  </button>
                  {!createAccount && (
                    <button
                      onClick={() => {
                        setError("");
                        if (emailOtpConfigured) {
                          setEmailMode("otp");
                          setEmailOtpStep("enter");
                        } else {
                          setError("To sign in without your password, use QR Code login from another signed-in device, or enable Email OTP (EMAIL_PROVIDER, EMAIL_API_KEY, EMAIL_FROM) on the server.");
                        }
                      }}
                      style={{ fontSize: 12, fontWeight: 600, color: T.textMuted }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {tab === "qr" && (
          <div style={{ textAlign: "center" }}>
            <p style={{ fontSize: 12.5, color: T.textMuted, margin: "0 0 12px", lineHeight: 1.45 }}>
              Open Chatnova on your logged-in phone → <strong>Profile → Linked devices → Link a device</strong> and scan this QR code or enter the pairing code below.
            </p>
            <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 212, height: 212, borderRadius: 18, background: "#fff", border: `1px solid ${T.border}`, padding: 6, margin: "0 auto" }}>
              {qrState?.dataUrl && !qrExpired ? (
                <img src={qrState.dataUrl} alt="Login QR Code" style={{ width: 200, height: 200, borderRadius: 12 }} />
              ) : (
                <button onClick={startQrSession} style={{ color: "#111B21", fontSize: 12.5, fontWeight: 700, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <RefreshCw size={22} color={green} />
                  <span>{qrExpired ? "Code expired — tap to refresh" : "Generating QR…"}</span>
                </button>
              )}
            </div>
            {qrState?.code && !qrExpired && (
              <div style={{ marginTop: 12, padding: "9px 14px", borderRadius: 12, background: T.bg, border: `1px solid ${T.border}`, display: "inline-flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: T.textMuted }}>Pairing code:</span>
                <span style={{ fontSize: 17, fontWeight: 800, letterSpacing: 3, color: T.text }}>
                  {qrState.code.slice(0, 3)}-{qrState.code.slice(3)}
                </span>
              </div>
            )}
            <div style={{ marginTop: 10 }}>
              <button onClick={startQrSession} style={{ fontSize: 12, fontWeight: 600, color: green }}>
                ↻ Refresh QR code
              </button>
            </div>
          </div>
        )}

        {tab === "phone" && (
          <>
            {otpMode !== "sms" ? (
              <div style={{ padding: "14px 13px", borderRadius: 13, background: T.bg, border: `1px solid ${T.border}`, textAlign: "left" }}>
                <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 700, color: T.text }}>Real SMS OTP isn't enabled yet</p>
                <p style={{ margin: "0 0 12px", fontSize: 12, color: T.textMuted, lineHeight: 1.5 }}>
                  No fake OTP codes are used here. Sign in right now with <strong>Email</strong> or scan a <strong>QR Code</strong> from another logged-in device.
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button onClick={() => setTab("email")} style={{ background: brandGradient, color: "#fff", borderRadius: 10, padding: "10px 8px", fontSize: 12.5, fontWeight: 700 }}>
                    Use Email Login
                  </button>
                  <button onClick={() => setTab("qr")} style={{ background: T.card, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: "10px 8px", fontSize: 12.5, fontWeight: 700 }}>
                    Use QR Code
                  </button>
                </div>
              </div>
            ) : step === "phone" ? (
              <>
                <p style={{ fontSize: 13, color: T.textMuted, marginTop: 0, lineHeight: 1.45 }}>
                  We'll send a {otpLength}-digit verification code to your phone number.
                </p>
                <div style={{ position: "relative", marginTop: 10 }}>
                  <button onClick={() => setCountryOpen((v) => !v)} style={{
                    display: "flex", alignItems: "center", gap: 10, width: "100%", border: `1px solid ${T.border}`,
                    borderRadius: 14, padding: "12px 14px", marginBottom: 10, background: T.bg,
                  }}>
                    <span style={{ fontSize: 10.5, fontWeight: 800, color: "#fff", background: brandGradient, borderRadius: 6, padding: "3px 6px" }}>{country.iso}</span>
                    <span style={{ flex: 1, textAlign: "left", fontSize: 13.5, fontWeight: 600, color: T.text }}>{country.name}</span>
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: T.textMuted }}>{country.dial}</span>
                    <ChevronRight size={14} color={T.textMuted} style={{ transform: countryOpen ? "rotate(90deg)" : "rotate(0deg)", transition: "transform .15s" }} />
                  </button>
                  {countryOpen && (
                    <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, boxShadow: "0 12px 32px rgba(0,0,0,.18)", overflow: "hidden" }}>
                      {COUNTRIES.map((c) => (
                        <button key={c.dial} onClick={() => { setCountry(c); setCountryOpen(false); }} style={{
                          display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "11px 14px",
                          background: country.dial === c.dial ? T.bg : "transparent",
                        }}>
                          <span style={{ fontSize: 10, fontWeight: 800, color: T.text, background: T.border, borderRadius: 5, padding: "2px 5px" }}>{c.iso}</span>
                          <span style={{ flex: 1, textAlign: "left", fontSize: 13, color: T.text }}>{c.name}</span>
                          <span style={{ fontSize: 12.5, color: T.textMuted }}>{c.dial}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="cn-input-focus" style={{ display: "flex", alignItems: "center", gap: 10, border: `1.5px solid ${T.border}`, borderRadius: 14, padding: "12px 14px", background: T.bg }}>
                  <span style={{ fontWeight: 700, color: T.textMuted, fontSize: 15 }}>{country.dial}</span>
                  <div style={{ width: 1, height: 18, background: T.border }} />
                  <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    onKeyDown={(e) => e.key === "Enter" && phone.length >= 10 && country.dial === "+91" && sendOtp()}
                    placeholder="98765 43210" style={{ border: "none", outline: "none", flex: 1, fontSize: 15.5, fontWeight: 600, background: "transparent", color: T.text }} />
                </div>
                {(() => {
                  const canSend = phone.length >= 10 && country.dial === "+91";
                  return (
                    <button onClick={sendOtp} disabled={!canSend || busy}
                      style={{
                        marginTop: 14, width: "100%", borderRadius: 13, padding: 13, fontWeight: 700, fontSize: 14.5,
                        background: canSend ? brandGradient : T.bg,
                        color: canSend ? "#fff" : T.textFaint,
                        border: canSend ? "none" : `1px solid ${T.border}`,
                        cursor: canSend ? "pointer" : "not-allowed",
                      }}>
                      {busy ? "Sending code…" : "Send OTP"}
                    </button>
                  );
                })()}
              </>
            ) : (
              <>
                <p style={{ fontSize: 13, color: T.textMuted, marginTop: 0 }}>
                  Enter the {otpLength}-digit verification code sent to {country.dial} {phone}.
                </p>
                <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, otpLength))} placeholder={"•".repeat(otpLength)}
                  onKeyDown={(e) => e.key === "Enter" && code.length >= otpLength && verify()}
                  style={{ marginTop: 12, width: "100%", textAlign: "center", fontSize: 26, fontWeight: 700, letterSpacing: otpLength === 6 ? 8 : 12, border: `1.5px solid ${T.border}`, borderRadius: 14, padding: 14, background: T.bg, color: T.text }} />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
                  <span style={{ fontSize: 11.5, color: T.textFaint }}>Code sent via SMS</span>
                  <button disabled={resendSec > 0 || busy} onClick={sendOtp} style={{ fontSize: 12, fontWeight: 700, color: resendSec > 0 ? T.textFaint : green }}>
                    {resendSec > 0 ? `Resend OTP in ${resendSec}s` : "Resend OTP"}
                  </button>
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                  <button onClick={() => { setStep("phone"); setCode(""); setError(""); setResendSec(0); }} style={{ background: T.bg, color: T.text, borderRadius: 13, padding: "13px 16px", fontWeight: 600, fontSize: 13.5 }}>Back</button>
                  <button onClick={verify} disabled={code.length < otpLength || busy}
                    style={{ flex: 1, background: brandGradient, color: "#fff", borderRadius: 13, padding: 13, fontWeight: 700, fontSize: 14.5 }}>
                    {busy ? "Verifying…" : "Verify & Sign In"}
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {isFirebaseConfigured() && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "14px 0 10px" }}>
              <div style={{ flex: 1, height: 1, background: T.border }} />
              <span style={{ fontSize: 10.5, fontWeight: 600, color: T.textFaint }}>OR</span>
              <div style={{ flex: 1, height: 1, background: T.border }} />
            </div>
            <button onClick={handleGoogleLogin} disabled={busy}
              style={{ width: "100%", border: `1px solid ${T.border}`, background: T.bg, color: T.text, borderRadius: 12, padding: "10px 12px", fontSize: 13, fontWeight: 700 }}>
              Continue with Google
            </button>
          </>
        )}

        {error && <p style={{ color: "#EF4444", fontSize: 12.5, marginTop: 10, fontWeight: 500 }}>{error}</p>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 16 }}>
          {["End-to-end encrypted", "Voice & Video", "Multi-device"].map((tag) => (
            <span key={tag} style={{ fontSize: 10.5, fontWeight: 600, color: T.textMuted, background: T.bg, borderRadius: 999, padding: "4px 9px" }}>{tag}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- App Lock (PIN + optional WebAuthn/passkey) ---------------- */
function AppLockScreen({ T, onUnlock }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasPasskey, setHasPasskey] = useState(false);

  useEffect(() => {
    api.webauthnCredentials().then((creds) => setHasPasskey(creds.length > 0)).catch(() => setHasPasskey(false));
  }, []);

  const submitPin = async () => {
    setError(""); setBusy(true);
    try {
      const result = await api.appLockVerify(pin);
      if (result.valid) onUnlock();
      else { setError("Incorrect PIN"); setPin(""); }
    } catch (e) {
      setError(e.message); setPin("");
    } finally { setBusy(false); }
  };

  // Real WebAuthn — navigator.credentials.get() triggers the OS's actual biometric
  // prompt (Face ID / Touch ID / Windows Hello / fingerprint), NOT a fake UI. Requires
  // @simplewebauthn/browser on the frontend — see ENCRYPTION.md / package.json TODO.
  const tryPasskey = async () => {
    setError(""); setBusy(true);
    try {
      const options = await api.webauthnAuthStart();
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const response = await startAuthentication(options);
      await api.webauthnAuthFinish(response);
      onUnlock();
    } catch (e) {
      setError("Biometric unlock unavailable — use your PIN. (" + e.message + ")");
    } finally { setBusy(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", background: T.card, padding: 28 }}>
      <div style={{ width: 60, height: 60, borderRadius: "50%", background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 18 }}>
        <Lock size={26} color="#fff" />
      </div>
      <p style={{ fontSize: 15, fontWeight: 700, color: T.text, marginBottom: 4 }}>Chatnova is locked</p>
      <p style={{ fontSize: 11.5, color: T.textMuted, marginBottom: 24 }}>Enter your PIN to continue</p>

      <input
        type="password" inputMode="numeric" value={pin} maxLength={8}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => e.key === "Enter" && submitPin()}
        autoFocus
        style={{ width: 160, textAlign: "center", fontSize: 24, letterSpacing: 10, border: `1.5px solid ${T.border}`, borderRadius: 14, padding: 14, background: T.bg, color: T.text }}
      />
      {error && <p style={{ color: "#E0708A", fontSize: 11.5, marginTop: 10 }}>{error}</p>}

      <button onClick={submitPin} disabled={pin.length < 4 || busy}
        style={{
          marginTop: 18, width: 200, borderRadius: 14, padding: 13, fontWeight: 700, fontSize: 13.5,
          background: pin.length < 4 ? T.bg : brandGradient,
          color: pin.length < 4 ? T.textFaint : "#fff",
          border: pin.length < 4 ? `1px solid ${T.border}` : "none",
        }}>
        {busy ? "Checking…" : "Unlock"}
      </button>

      {hasPasskey && (
        <button onClick={tryPasskey} disabled={busy} style={{ marginTop: 12, fontSize: 12.5, fontWeight: 700, color: violet }}>
          Use passkey / biometric instead
        </button>
      )}
    </div>
  );
}

/* ---------------- Contacts (save name + phone; only matched ones show as chattable) ---------------- */
function ContactsScreen({ T, presence, onBack, onOpenChat, onNotify }) {
  const [data, setData] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("cn_contacts_cache") || "null") || { onApp: [], notOnApp: [] }; }
    catch { return { onApp: [], notOnApp: [] }; }
  });
  const [directory, setDirectory] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("cn_dir_cache") || "null") || []; }
    catch { return []; }
  });
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(() => !sessionStorage.getItem("cn_dir_cache"));
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState(() => sessionStorage.getItem("cn_contact_draft_name") || "");
  const [phone, setPhone] = useState(() => sessionStorage.getItem("cn_contact_draft_phone") || "");
  useEffect(() => { sessionStorage.setItem("cn_contact_draft_name", name); }, [name]);
  useEffect(() => { sessionStorage.setItem("cn_contact_draft_phone", phone); }, [phone]);
  const [searchQ, setSearchQ] = useState("");
  const [error, setError] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyUserId, setBusyUserId] = useState(null);
  const [inviteData, setInviteData] = useState(null);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setLoadError("");
    const timer = setTimeout(() => {
      setLoading(false);
      setRefreshing(false);
      setLoadError("Taking longer than expected — tap Retry.");
    }, 12000);
    Promise.all([
      api.listContacts(),
      api.listUsers(),
    ]).then(([contacts, users]) => {
      const safeContacts = contacts || { onApp: [], notOnApp: [] };
      const safeUsers = Array.isArray(users) ? users : [];
      setData(safeContacts);
      setDirectory(safeUsers);
      try {
        sessionStorage.setItem("cn_contacts_cache", JSON.stringify(safeContacts));
        sessionStorage.setItem("cn_dir_cache", JSON.stringify(safeUsers));
      } catch {}
      setLoadError("");
    }).catch((e) => {
      setLoadError(e?.message || "Could not load contacts — tap Retry.");
    }).finally(() => {
      clearTimeout(timer);
      setLoading(false);
      setRefreshing(false);
    });
  }, []);

  useEffect(() => {
    refresh();
    const sock = getSocket();
    const onRefresh = () => refresh();
    sock?.on("user:updated", onRefresh);
    sock?.on("chat:new", onRefresh);
    return () => {
      sock?.off("user:updated", onRefresh);
      sock?.off("chat:new", onRefresh);
    };
  }, [refresh]);

  // Live partial matching (even 4+ digits or name/email/username) without refreshing/clearing inputs!
  useEffect(() => {
    const q = (searchQ.trim() || (phone.length >= 4 ? phone : "")).trim();
    if (q.length < 2) { setMatches([]); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      api.findUsers(q)
        .then((list) => { if (!cancelled) setMatches(Array.isArray(list) ? list : []); })
        .catch(() => { if (!cancelled) setMatches([]); });
    }, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [searchQ, phone]);

  const inviteContact = async (p, n) => {
    setError(""); setInfoMsg("");
    try {
      const res = await api.connectByPhone(p, n, { inviteOrigin: window.location.origin });
      if (res.status === "connected" && res.chat) {
        onOpenChat(res.chat);
      } else if (res.status === "invite_required") {
        setInviteData(res);
      }
    } catch (e) { setError(e.message); }
  };

  const startDirectWithUser = async (userId) => {
    setError(""); setBusyUserId(userId);
    try {
      const chat = await api.startPersonalChat(userId);
      onOpenChat(chat);
    } catch (e) {
      setError(e.message || "Could not start chat");
    } finally {
      setBusyUserId(null);
    }
  };

  const save = async () => {
    setError(""); setInfoMsg("");
    if (phone.length !== 10) {
      setError(`Enter all 10 digits (${phone.length}/10 entered). Or search by name/email below!`);
      return;
    }
    const cleanName = name.trim() || `Friend ${phone.slice(-4)}`;
    setBusy(true);
    try {
      const res = await api.connectByPhone(phone, cleanName, { inviteOrigin: window.location.origin });
      setName(""); setPhone("");
      sessionStorage.removeItem("cn_contact_draft_name");
      sessionStorage.removeItem("cn_contact_draft_phone");
      await refresh();
      if (res.status === "connected" && res.chat) {
        onNotify?.({ title: "Connected!", body: `Chat opened with ${res.user?.name || cleanName}.`, tone: "success" });
        onOpenChat(res.chat);
      } else if (res.status === "invite_required") {
        setInfoMsg(`Saved ${res.savedName} (+91 ${res.phone}) — send them the invite link below to connect!`);
        setInviteData(res);
      }
    }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const remove = async (contactId) => {
    try { await api.deleteContact(contactId); refresh(); }
    catch (e) { setError(e?.message || "Could not remove contact"); }
  };

  const startChat = async (contactId) => {
    try { const { chatId } = await api.startContactChat(contactId); const chat = await api.getChat(chatId); onOpenChat(chat); }
    catch (e) { setError(e.message); }
  };

  const activeFilter = searchQ.trim().length >= 2 ? searchQ.trim() : (phone.length >= 4 ? phone : "");
  const hasFilter = activeFilter.length > 0;
  const peopleToShow = hasFilter ? matches : directory;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Contacts & Add Number</p>
        <button className="cn-icon-btn" onClick={refresh} disabled={refreshing} title="Refresh contacts">
          <RefreshCw size={16} color={refreshing ? green : T.textMuted} className={refreshing ? "cn-live-dot" : ""} />
        </button>
      </div>

      <div style={{ padding: 14, borderBottom: `1px solid ${T.border}` }}>
        {inviteData && (
          <InviteOptionsCard T={T} invite={inviteData} onNotify={onNotify} onDone={() => setInviteData(null)} />
        )}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Friend's name (optional)"
          autoComplete="off"
          style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, fontSize: 14, background: T.bg, color: T.text, marginBottom: 8 }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 8, border: `1px solid ${phone.length === 10 ? green : T.border}`, borderRadius: 12, padding: "10px 12px", background: T.bg }}>
          <span style={{ fontWeight: 700, color: T.textMuted }}>+91</span>
          <input
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            value={phone}
            onChange={(e) => { setPhone(e.target.value.replace(/\D/g, "").slice(0, 10)); setError(""); }}
            placeholder="10-digit phone number"
            onKeyDown={(e) => e.key === "Enter" && save()}
            style={{ border: "none", outline: "none", flex: 1, fontSize: 14, background: "transparent", color: T.text }}
          />
          <span style={{ fontSize: 11, fontWeight: 700, color: phone.length === 10 ? green : T.textFaint }}>
            {phone.length}/10
          </span>
        </div>
        {error && <p style={{ color: "#EF4444", fontSize: 12, margin: "8px 0 0", fontWeight: 500 }}>{error}</p>}
        {infoMsg && <p style={{ color: green, fontSize: 12, margin: "8px 0 0", fontWeight: 600 }}>{infoMsg}</p>}
        <button
          onClick={save}
          disabled={busy || phone.length !== 10}
          style={{
            marginTop: 10, width: "100%", borderRadius: 12, padding: 11, fontWeight: 700, fontSize: 13,
            background: phone.length === 10 ? brandGradient : T.bg,
            color: phone.length === 10 ? "#fff" : T.textFaint,
            border: phone.length === 10 ? "none" : `1px solid ${T.border}`,
          }}
        >
          {busy ? "Checking…" : phone.length === 10 ? "Add & Connect / Invite" : `Enter 10 digits (${phone.length}/10)`}
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, border: `1px solid ${T.border}`, borderRadius: 10, padding: "7px 10px", background: T.bg }}>
          <Search size={14} color={T.textMuted} />
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            autoComplete="off"
            placeholder="Find friend by name, email, username, or 4+ digits…"
            style={{ border: "none", outline: "none", flex: 1, fontSize: 12.5, background: "transparent", color: T.text }}
          />
          {searchQ && <button onClick={() => setSearchQ("")}><X size={13} color={T.textMuted} /></button>}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto" }}>
        {loadError && (
          <div style={{ margin: "10px 14px", padding: "9px 12px", borderRadius: 10, background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 12, color: "#EF4444" }}>{loadError}</span>
            <button onClick={refresh} style={{ fontSize: 12, fontWeight: 700, color: green, flexShrink: 0 }}>Retry</button>
          </div>
        )}
        {loading ? (
          <p style={{ textAlign: "center", marginTop: 40, color: T.textFaint, fontSize: 13 }}>Loading…</p>
        ) : (
          <>
            {data.onApp.length > 0 && (
              <>
                <p style={{ margin: 0, padding: "10px 14px 4px", fontSize: 11, fontWeight: 700, color: T.textFaint, textTransform: "uppercase" }}>Saved Contacts on Chatnova</p>
                {data.onApp.map((c) => (
                  <div key={c.contactId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px" }}>
                    <button onClick={() => startChat(c.contactId)} style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, textAlign: "left" }}>
                      <Avatar name={c.name} size={38} online={presence?.has(c.userId)} color={c.avatarColor} avatarUrl={c.avatarUrl} />
                      <div>
                        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: T.text }}>{c.savedName}</p>
                        <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>{c.status || "Tap to chat"}</p>
                      </div>
                    </button>
                    <button onClick={() => remove(c.contactId)}><Trash2 size={15} color={T.textFaint} /></button>
                  </div>
                ))}
              </>
            )}

            {data.notOnApp.length > 0 && (
              <>
                <p style={{ margin: 0, padding: "14px 14px 4px", fontSize: 11, fontWeight: 700, color: T.textFaint, textTransform: "uppercase" }}>Invite to Chatnova</p>
                {data.notOnApp.map((c) => (
                  <div key={c.contactId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px" }}>
                    <Avatar name={c.savedName} size={38} />
                    <div style={{ flex: 1 }}>
                      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: T.text }}>{c.savedName}</p>
                      <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>+91 {c.phone}</p>
                    </div>
                    <button onClick={() => inviteContact(c.phone, c.savedName)} style={{ background: "rgba(0,168,132,0.14)", color: green, borderRadius: 9, padding: "5px 10px", fontSize: 11.5, fontWeight: 700 }}>
                      Invite
                    </button>
                    <button onClick={() => remove(c.contactId)}><Trash2 size={15} color={T.textFaint} /></button>
                  </div>
                ))}
              </>
            )}

            {peopleToShow.length > 0 ? (
              <>
                <p style={{ margin: 0, padding: "14px 14px 4px", fontSize: 11, fontWeight: 700, color: T.textFaint, textTransform: "uppercase" }}>
                  {hasFilter ? `Matching Friends (${peopleToShow.length})` : "People on Chatnova"}
                </p>
                {peopleToShow.map((u) => (
                  <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px" }}>
                    <Avatar name={u.name} size={38} online={presence?.has(u.id)} color={u.avatarColor} avatarUrl={u.avatarUrl} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: T.text }}>{u.name}</p>
                      <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>
                        {u.username ? `@${u.username}` : (u.phoneHint || u.status || "Online on Chatnova")}
                      </p>
                    </div>
                    <button
                      disabled={busyUserId === u.id}
                      onClick={() => startDirectWithUser(u.id)}
                      style={{ background: brandGradient, color: "#fff", borderRadius: 9, padding: "6px 12px", fontSize: 11.5, fontWeight: 700 }}
                    >
                      {busyUserId === u.id ? "…" : "Chat"}
                    </button>
                  </div>
                ))}
              </>
            ) : hasFilter ? (
              <div style={{ margin: "18px 14px", padding: "14px", borderRadius: 12, background: T.bg, border: `1px solid ${T.border}`, textAlign: "center" }}>
                <p style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 700, color: T.text }}>
                  No Chatnova user found matching "{activeFilter}"
                </p>
                <p style={{ margin: "0 0 10px", fontSize: 12, color: T.textMuted, lineHeight: 1.45 }}>
                  {phone.length >= 4 && phone.length < 10
                    ? `Enter ${10 - phone.length} more digit${10 - phone.length === 1 ? "" : "s"} (10 total) to save and invite +91 ${phone} via SMS or WhatsApp.`
                    : phone.length === 10
                      ? `Tap "Add & Connect / Invite" above to save +91 ${phone} and send an invite link.`
                      : "Try a different name, email, username, or enter a full 10-digit phone number above."}
                </p>
                <button onClick={() => { setSearchQ(""); setPhone(""); }} style={{ fontSize: 12, fontWeight: 700, color: green }}>
                  Show all users
                </button>
              </div>
            ) : (
              data.onApp.length === 0 && data.notOnApp.length === 0 && (
                <p style={{ textAlign: "center", marginTop: 32, color: T.textFaint, fontSize: 13 }}>
                  No other users registered yet — invite a friend above!
                </p>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Status/Stories: compose ---------------- */
const STATUS_COLORS = ["#6C5CE7", "#FF5E8A", "#D85A30", "#1D9E75", "#D4537E", "#BA7517"];

function StatusComposerScreen({ T, onBack, onPosted }) {
  const [text, setText] = useState("");
  const [bgColor, setBgColor] = useState(STATUS_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);

  const postText = async () => {
    if (!text.trim()) return;
    setBusy(true); setError("");
    try { await api.postStatus("text", { text: text.trim(), bgColor }); onPosted(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const postMedia = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try {
      const { fileUrl } = await api.uploadFile(file);
      const kind = file.type.startsWith("video") ? "video" : "photo";
      await api.postStatus(kind, { fileUrl });
      onPosted();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: bgColor }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px" }}>
        <button onClick={onBack}><ChevronLeft size={22} color="#fff" /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: "#fff" }}>New status</p>
      </div>

      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a status…" rows={4}
          style={{ width: "100%", background: "transparent", border: "none", outline: "none", color: "#fff", fontSize: 22, fontWeight: 600, textAlign: "center", resize: "none" }} />
      </div>

      {error && <p style={{ textAlign: "center", color: "#fff", fontSize: 12, marginBottom: 8 }}>{error}</p>}

      <div style={{ display: "flex", justifyContent: "center", gap: 10, padding: "10px 0" }}>
        {STATUS_COLORS.map((c) => (
          <button key={c} onClick={() => setBgColor(c)} style={{ width: 26, height: 26, borderRadius: "50%", background: c, border: bgColor === c ? "3px solid #fff" : "3px solid transparent" }} />
        ))}
      </div>

      <div style={{ display: "flex", gap: 10, padding: 16 }}>
        <button onClick={() => fileInputRef.current?.click()} disabled={busy} style={{ flex: 1, background: "rgba(255,255,255,.2)", color: "#fff", borderRadius: 12, padding: 13, fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <ImageIcon size={16} /> Photo/Video
        </button>
        <button onClick={postText} disabled={busy || !text.trim()} style={{ flex: 1, background: "#fff", color: bgColor, borderRadius: 12, padding: 13, fontWeight: 700, fontSize: 13 }}>
          {busy ? "Posting…" : "Post status"}
        </button>
      </div>
      <input ref={fileInputRef} type="file" accept="image/*,video/*" hidden onChange={postMedia} />
    </div>
  );
}

/* ---------------- Status/Stories: full-screen viewer ---------------- */
function StatusViewerScreen({ T, userId, isMine, onBack, onDeleted }) {
  const [items, setItems] = useState([]);
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [viewers, setViewers] = useState(null);
  const [meta, setMeta] = useState(null);

  useEffect(() => {
    const load = isMine ? api.myStatuses() : api.listStatuses().then((all) => {
      const list = Array.isArray(all) ? all : [];
      const u = list.find((x) => x.userId === userId);
      setMeta(u ? { name: u.name, avatarColor: u.avatarColor, avatarUrl: u.avatarUrl } : null);
      return Array.isArray(u?.statuses) ? u.statuses : [];
    });
    load.then((res) => setItems(Array.isArray(res) ? res : [])).catch(() => setItems([]));
  }, [userId, isMine]);

  const current = items[index];

  useEffect(() => {
    if (!current) return;
    if (!isMine) api.viewStatus(current.id).catch(() => {});
    setProgress(0);
    const start = Date.now();
    const DURATION = 5000;
    const t = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / DURATION) * 100);
      setProgress(pct);
      if (pct >= 100) {
        clearInterval(t);
        if (index < items.length - 1) setIndex((i) => i + 1);
        else onBack();
      }
    }, 100);
    return () => clearInterval(t);
  }, [current?.id]);

  const loadViewers = () => current && api.statusViewers(current.id).then(setViewers).catch(() => {});

  const remove = async () => {
    if (!current) return;
    try {
      await api.deleteStatus(current.id);
      if (onDeleted) onDeleted();
      if (items.length <= 1) onBack();
      else setItems((p) => p.filter((x) => x.id !== current.id));
    } catch {}
  };

  if (!current) {
    return (
      <div style={{ height: "100%", background: "#000", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p style={{ color: "rgba(255,255,255,.6)", fontSize: 13 }}>No status to show</p>
      </div>
    );
  }

  return (
    <div style={{ height: "100%", background: current.bgColor || "#000", position: "relative", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 4, padding: "10px 10px 0" }}>
        {items.map((it, i) => (
          <div key={it.id} style={{ flex: 1, height: 3, borderRadius: 2, background: "rgba(255,255,255,.35)", overflow: "hidden" }}>
            <div style={{ height: "100%", background: "#fff", width: `${i < index ? 100 : i === index ? progress : 0}%` }} />
          </div>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px" }}>
        <button onClick={onBack}><ChevronLeft size={20} color="#fff" /></button>
        <Avatar name={isMine ? "Me" : meta?.name} size={32} color={meta?.avatarColor} avatarUrl={meta?.avatarUrl} />
        <span style={{ color: "#fff", fontSize: 12.5, fontWeight: 600 }}>{isMine ? "My status" : meta?.name}</span>
        <span style={{ color: "rgba(255,255,255,.6)", fontSize: 11, marginLeft: "auto" }}>{timeStr(current.createdAt)}</span>
        {isMine && <button onClick={remove}><Trash2 size={16} color="rgba(255,255,255,.8)" /></button>}
      </div>

      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        {current.kind === "text" && <p style={{ color: "#fff", fontSize: 24, fontWeight: 600, textAlign: "center" }}>{current.text}</p>}
        {current.kind === "photo" && <img src={resolveMediaUrl(current.fileUrl)} alt="" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 10 }} />}
        {current.kind === "video" && <video src={resolveMediaUrl(current.fileUrl)} autoPlay controls style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 10 }} />}
      </div>

      {/* Tap zones: left third = previous, right two-thirds = next */}
      <div style={{ position: "absolute", inset: 0, display: "flex" }}>
        <div style={{ flex: 1 }} onClick={() => index > 0 && setIndex((i) => i - 1)} />
        <div style={{ flex: 2 }} onClick={() => (index < items.length - 1 ? setIndex((i) => i + 1) : onBack())} />
      </div>

      {isMine && (
        <button onClick={loadViewers} style={{ position: "relative", zIndex: 1, alignSelf: "center", marginBottom: 16, color: "#fff", fontSize: 12, background: "rgba(255,255,255,.15)", borderRadius: 999, padding: "6px 16px" }}>
          👁 {current.viewCount} viewed
        </button>
      )}

      {viewers && (
        <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.75)", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div style={{ background: "#fff", borderRadius: "16px 16px 0 0", maxHeight: "60%", overflowY: "auto", padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>Viewed by</p>
              <button onClick={() => setViewers(null)}><X size={16} /></button>
            </div>
            {viewers.length === 0 ? <p style={{ fontSize: 12, color: "#888" }}>No views yet</p> : viewers.map((v) => (
              <div key={v.userId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0" }}>
                <Avatar name={v.name} size={34} color={v.avatarColor} avatarUrl={v.avatarUrl} />
                <span style={{ fontSize: 13 }}>{v.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Home ---------------- */
function HomeScreen({ T, dark, setDark, unreadAlerts = 0, presence, connState, myOnlineDevices, activeChatId, onOpenLiveModal, onOpenNewChat, onOpenChat, onOpenAI, onOpenProfile, onOpenCreateGroup, onOpenVoice, me,
  onOpenCommunities, onOpenChannels, onOpenBusiness, onOpenEvents, onOpenNotifications, onOpenGlobalSearch, onOpenPayments,
  onOpenAssistant, onOpenTasks, onOpenNotes, onOpenContacts, onOpenStatus }) {
  const [chats, setChats] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(true);
  const [menuFor, setMenuFor] = useState(null);
  const [chatFilter, setChatFilter] = useState("all");
  const [draftTick, setDraftTick] = useState(0);
  useEffect(() => {
    const onDraft = () => setDraftTick((v) => v + 1);
    window.addEventListener("pc-drafts-changed", onDraft);
    return () => window.removeEventListener("pc-drafts-changed", onDraft);
  }, []);

  const [typingByChat, setTypingByChat] = useState({}); // chatId -> Set<userId>
  const activeChatIdRef = useRef(activeChatId);
  useEffect(() => { activeChatIdRef.current = activeChatId; }, [activeChatId]);

  const refresh = useCallback(() => { api.getChats().then(setChats).catch(() => {}).finally(() => setLoading(false)); }, []);
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const socket = connectSocket();
    if (!socket) return;

    const onNewMsg = (msg) => {
      setChats((prev) => {
        const idx = prev.findIndex((c) => c.id === msg.chatId);
        if (idx === -1) { refresh(); return prev; }
        const target = prev[idx];
        const isDuplicate = target.lastMessage?.id === msg.id;
        const updated = {
          ...target,
          lastMessage: msg,
          unread: (!isDuplicate && msg.from !== me?.id && msg.chatId !== activeChatIdRef.current) ? (target.unread || 0) + 1 : (msg.chatId === activeChatIdRef.current ? 0 : (target.unread || 0)),
        };
        const rest = prev.filter((_, i) => i !== idx);
        return [updated, ...rest];
      });
    };
    const onMsgUpdate = (msg) => {
      setChats((prev) => prev.map((c) => (c.id === msg.chatId && c.lastMessage?.id === msg.id ? { ...c, lastMessage: msg } : c)));
    };
    const onMsgDelete = ({ id, chatId }) => {
      setChats((prev) => {
        const hit = prev.find((c) => c.id === chatId && c.lastMessage?.id === id);
        if (hit) refresh();
        return prev;
      });
    };
    const onChatNew = () => refresh();
    const onChatUpdated = ({ chatId, wallpaper, pinnedMessageId }) => {
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, ...(wallpaper !== undefined ? { wallpaper } : {}), ...(pinnedMessageId !== undefined ? { pinnedMessageId } : {}) } : c)));
    };
    const onChatPin = ({ chatId, pinnedMessageId }) => {
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, pinnedMessageId } : c)));
    };
    const onTypingStart = ({ chatId, userId }) => {
      if (userId === me?.id) return;
      setTypingByChat((prev) => {
        const next = new Set(prev[chatId] || []);
        next.add(userId);
        return { ...prev, [chatId]: next };
      });
    };
    const onTypingStop = ({ chatId, userId }) => {
      setTypingByChat((prev) => {
        if (!prev[chatId]) return prev;
        const next = new Set(prev[chatId]);
        next.delete(userId);
        return { ...prev, [chatId]: next };
      });
    };
    const onUserUpdated = (u) => {
      setChats((prev) => prev.map((c) => (c.otherUser?.id === u.id ? { ...c, otherUser: { ...c.otherUser, ...u } } : c)));
    };
    const onReconnect = () => refresh();

    socket.on("message:new", onNewMsg);
    socket.on("message:update", onMsgUpdate);
    socket.on("message:delete", onMsgDelete);
    socket.on("chat:new", onChatNew);
    socket.on("chat:updated", onChatUpdated);
    socket.on("chat:pin", onChatPin);
    socket.on("typing:start", onTypingStart);
    socket.on("typing:stop", onTypingStop);
    socket.on("user:updated", onUserUpdated);
    socket.on("group:memberJoined", onChatNew);
    socket.on("connect", onReconnect);
    return () => {
      socket.off("message:new", onNewMsg);
      socket.off("message:update", onMsgUpdate);
      socket.off("message:delete", onMsgDelete);
      socket.off("chat:new", onChatNew);
      socket.off("chat:updated", onChatUpdated);
      socket.off("chat:pin", onChatPin);
      socket.off("typing:start", onTypingStart);
      socket.off("typing:stop", onTypingStop);
      socket.off("user:updated", onUserUpdated);
      socket.off("group:memberJoined", onChatNew);
      socket.off("connect", onReconnect);
    };
  }, [me?.id, refresh]);

  useEffect(() => {
    const totalUnread = chats.reduce((sum, c) => sum + (c.unread || 0), 0);
    document.title = totalUnread > 0
      ? `(${totalUnread > 99 ? "99+" : totalUnread}) Chatnova — Real-Time Messaging`
      : "Chatnova — Real-Time Messaging";
  }, [chats]);

  useEffect(() => {
    if (!activeChatId) return;
    setChats((prev) => prev.map((c) => (c.id === activeChatId && c.unread > 0 ? { ...c, unread: 0 } : c)));
  }, [activeChatId]);

  const hideChat = async (chatId) => {
    try { await api.hideChat(chatId); setMenuFor(null); refresh(); }
    catch {}
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults(null); return; }
    const t = setTimeout(() => api.search(q).then(setResults).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [query]);

  const list = results
    ? results.map((r) => ({ id: r.chatId, type: r.type, label: r.label, lastMessage: r.matchedMsg }))
    : chats
        .map((c) => ({ ...c, label: c.type === "group" ? c.name : c.otherUser?.name }))
        .filter((c) => chatFilter === "all" ? true : chatFilter === "unread" ? c.unread > 0 : c.type === "group")
        .sort((a, b) => (b.lastMessage?.time || b.createdAt || 0) - (a.lastMessage?.time || a.createdAt || 0));

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card, position: "relative" }}>
      <div style={{ padding: "14px 16px 12px", borderBottom: `1px solid ${T.border}` }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexShrink: 1 }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <MessageSquare size={17} color="#fff" />
            </div>
            <h1 style={{ fontSize: 18, fontWeight: 800, margin: 0, color: T.text, letterSpacing: -0.3, whiteSpace: "nowrap" }}>Chatnova</h1>
            {connState && <LiveStatusPill T={T} connState={connState} myOnlineDevices={myOnlineDevices} onClick={onOpenLiveModal} />}
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
            <button className="cn-icon-btn" title={dark ? "Light mode" : "Dark mode"} onClick={() => setDark?.((v) => !v)}>
              {dark ? <Sun size={17} color={T.textMuted} /> : <Moon size={17} color={T.textMuted} />}
            </button>
            <button
              title="Add number or start new chat"
              onClick={onOpenNewChat || onOpenCreateGroup}
              style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(0,168,132,0.14)", color: green, borderRadius: 999, padding: "5px 10px", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}
            >
              <Plus size={14} /> New
            </button>
            <button title="Profile & settings" onClick={onOpenProfile} style={{ marginLeft: 2, flexShrink: 0 }}><Avatar name={me?.name || "?"} size={32} color={me?.avatarColor} avatarUrl={me?.avatarUrl} /></button>
          </div>
        </div>
        <div className="cn-input-focus" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, background: T.bg, border: `1px solid transparent`, borderRadius: 12, padding: "8px 12px" }}>
          <Search size={15} color={T.textMuted} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats or messages…"
            style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 13.5, color: T.text }} />
          {query && <button onClick={() => setQuery("")}><X size={14} color={T.textMuted} /></button>}
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, padding: "10px 14px", borderBottom: `1px solid ${T.border}`, overflowX: "auto" }}>
        {[
          { icon: Bot, label: "AI", onClick: onOpenAI, color: "#6C5CE7" },
          { icon: Mic, label: "Voice", onClick: onOpenVoice, color: "#0D9488" },
          { icon: Users, label: "Contacts", onClick: onOpenContacts, color: "#E11D48" },
          { icon: Layers, label: "Communities", onClick: onOpenCommunities, color: "#7C3AED" },
          { icon: Megaphone, label: "Channels", onClick: onOpenChannels, color: "#EA580C" },
          { icon: Store, label: "Business", onClick: onOpenBusiness, color: "#059669" },
          { icon: CalendarDays, label: "Events", onClick: onOpenEvents, color: "#DB2777" },
          { icon: Wallet, label: "Pay", onClick: onOpenPayments, color: "#16A34A" },
          { icon: ListTodo, label: "Tasks", onClick: onOpenTasks, color: "#2563EB" },
          { icon: StickyNote, label: "Notes", onClick: onOpenNotes, color: "#D97706" },
          { icon: Bell, label: "Alerts", onClick: onOpenNotifications, color: "#CA8A04", badge: unreadAlerts },
          { icon: Search, label: "Explore", onClick: onOpenGlobalSearch, color: "#0284C7" },
        ].map((it) => (
          <button key={it.label} className="cn-chip" onClick={it.onClick} style={{ background: `${it.color}14`, color: T.text, borderColor: `${it.color}28`, position: "relative" }}>
            <it.icon size={14} color={it.color} />
            <span>{it.label}</span>
            {it.badge > 0 && (
              <span style={{ background: "#EF4444", color: "#fff", borderRadius: 999, fontSize: 9.5, fontWeight: 700, padding: "1px 5px", lineHeight: 1.2 }}>
                {it.badge > 99 ? "99+" : it.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {!results && <StatusRow T={T} me={me} onOpenStatus={onOpenStatus} />}

      {!results && (
        <div style={{ display: "flex", gap: 6, padding: "8px 16px 6px" }}>
          {[
            { id: "all", label: "All" },
            { id: "unread", label: "Unread" },
            { id: "groups", label: "Groups" },
          ].map((f) => (
            <button key={f.id} onClick={() => setChatFilter(f.id)} style={{
              padding: "5px 13px", borderRadius: 999, fontSize: 12, fontWeight: 600,
              background: chatFilter === f.id ? "rgba(0,168,132,0.16)" : T.bg,
              color: chatFilter === f.id ? green : T.textMuted,
            }}>
              {f.label}
            </button>
          ))}
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: "4px 0 12px" }}>
        {loading ? (
          <p style={{ textAlign: "center", marginTop: 40, color: T.textFaint, fontSize: 13 }}>Loading conversations…</p>
        ) : list.length === 0 ? (
          <div style={{ textAlign: "center", marginTop: 48, padding: "0 24px" }}>
            <MessageSquare size={32} color={T.textFaint} style={{ opacity: 0.45, marginBottom: 10 }} />
            <p style={{ margin: 0, color: T.textMuted, fontSize: 13.5, fontWeight: 600 }}>No chats found</p>
            <p style={{ margin: "4px 0 14px", color: T.textFaint, fontSize: 12 }}>Pick any user online to start chatting instantly.</p>
            <button onClick={onOpenNewChat || onOpenCreateGroup} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: brandGradient, color: "#fff", borderRadius: 11, padding: "9px 16px", fontSize: 12.5, fontWeight: 700 }}>
              <Plus size={14} /> Start Chat
            </button>
          </div>
        ) : (
          list.map((c) => {
            const online = c.type === "personal" && presence.has(c.otherUser?.id);
            const isActive = activeChatId === c.id;
            const isMineLast = c.lastMessage?.from === me?.id;
            const isTyping = typingByChat[c.id]?.size > 0;
            const draft = !isActive ? (localStorage.getItem(`pc_draft_${c.id}`) || "").trim() : "";
            const previewText = isTyping
              ? "typing…"
              : draft
                ? draft
                : c.lastMessage?.kind && c.lastMessage.kind !== "text"
                  ? `📎 ${c.lastMessage.kind}`
                  : (c.lastMessage?.text || "No messages yet");
            return (
              <div key={c.id} style={{ position: "relative" }}>
                <button className={`cn-chat-row${isActive ? " active" : ""}`} onClick={() => onOpenChat(c)}>
                  {c.type === "group" ? (
                    <div style={{ width: 48, height: 48, borderRadius: "50%", background: "rgba(108,92,231,0.14)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <Users size={20} color={violet} />
                    </div>
                  ) : (
                    <Avatar name={c.otherUser?.name || "?"} size={48} online={online} color={c.otherUser?.avatarColor} avatarUrl={c.otherUser?.avatarUrl} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <p style={{ margin: 0, fontWeight: 700, fontSize: 14.5, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 4 }}>
                        {c.label} {c.isSecret && <Lock size={11} color={violet} />}
                      </p>
                      <span style={{ fontSize: 11, color: c.unread > 0 ? green : T.textFaint, fontWeight: c.unread > 0 ? 700 : 400, flexShrink: 0 }}>
                        {formatListTime(c.lastMessage?.time || c.createdAt)}
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 3 }}>
                      <p style={{ margin: 0, fontSize: 12.8, color: isTyping ? green : draft ? "#EF4444" : T.textMuted, fontWeight: isTyping ? 600 : 400, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                        {!isTyping && !draft && isMineLast && (
                          c.lastMessage.status === "seen" ? <CheckCheck size={13} color="#53BDEB" style={{ flexShrink: 0 }} />
                          : c.lastMessage.status === "delivered" ? <CheckCheck size={13} color={T.textFaint} style={{ flexShrink: 0 }} />
                          : <Check size={13} color={T.textFaint} style={{ flexShrink: 0 }} />
                        )}
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                          {!isTyping && draft && <strong style={{ color: "#EF4444" }}>Draft: </strong>}
                          {!isTyping && !draft && c.type === "group" && c.lastMessageSenderName ? `${c.lastMessageSenderName}: ` : ""}
                          {previewText}
                        </span>
                      </p>
                      {c.unread > 0 && (
                        <span style={{ background: green, color: "#fff", borderRadius: 999, fontSize: 10.5, fontWeight: 700, padding: "2px 7px", minWidth: 20, textAlign: "center", flexShrink: 0 }}>{c.unread}</span>
                      )}
                    </div>
                  </div>
                </button>
                <button onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === c.id ? null : c.id); }}
                  style={{ position: "absolute", right: 12, bottom: 8, padding: 4, opacity: 0.55 }} title="More options">
                  <span style={{ fontSize: 14, color: T.textMuted }}>⋮</span>
                </button>
                {menuFor === c.id && (
                  <div style={{ position: "absolute", right: 14, top: 38, background: T.card, border: `1px solid ${T.border}`, borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,.18)", zIndex: 10 }}>
                    <button onClick={() => hideChat(c.id)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "9px 14px", fontSize: 12.5, color: T.text, whiteSpace: "nowrap" }}>
                      <EyeOff size={14} /> Hide chat
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <button
        onClick={onOpenNewChat || onOpenCreateGroup}
        title="Add friend number / New chat"
        style={{ position: "absolute", right: 16, bottom: 18, width: 52, height: 52, borderRadius: 16, background: brandGradient, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 8px 24px rgba(0,168,132,0.4)", zIndex: 15 }}
      >
        <Plus size={24} />
      </button>
    </div>
  );
}

/* ---------------- Profile ---------------- */
function ProfileScreen({ T, dark, setDark, me, setMe, onBack, onLogout, onOpenDevices, onOpenBackup, onOpenPrivacyDashboard, onOpenAppLock, onOpenHiddenChats, onOpenPrivacyControls, onOpenBlocked, installPrompt, onInstallApp, onNotify }) {
  const [name, setName] = useState(me?.name || "");
  const [status, setStatus] = useState(me?.status || "");
  const [username, setUsername] = useState(me?.username || "");
  const [usernameStatus, setUsernameStatus] = useState(null); // null | 'checking' | 'available' | 'taken' | 'invalid'
  const [saved, setSaved] = useState(false);
  const [notifOn, setNotifOn] = useState(Notification?.permission === "granted");
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem("pc_sound") !== "0");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const photoInputRef = useRef(null);

  useEffect(() => {
    const uname = username.trim().toLowerCase();
    if (!uname || uname === me?.username) { setUsernameStatus(null); return; }
    if (!/^[a-z0-9_]{3,20}$/.test(uname)) { setUsernameStatus("invalid"); return; }
    setUsernameStatus("checking");
    const t = setTimeout(() => {
      api.checkUsername(uname).then((r) => setUsernameStatus(r.available ? "available" : "taken")).catch(() => setUsernameStatus(null));
    }, 400);
    return () => clearTimeout(t);
  }, [username]);

  const save = async () => {
    try {
      const updated = await api.updateMe({ name, status, username: username.trim().toLowerCase() });
      setMe(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (e) { setPhotoError(e?.message || "Could not save profile"); }
  };

  const deleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE") return;
    setDeleteBusy(true);
    try { await api.deleteAccount(); onLogout(); }
    catch (e) { setPhotoError(e?.message || "Could not delete account"); }
    finally { setDeleteBusy(false); }
  };

  const pickPhoto = () => photoInputRef.current?.click();

  const onPhotoSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again later
    if (!file) return;
    setPhotoError(""); setPhotoBusy(true);
    try {
      const { fileUrl } = await api.uploadFile(file);
      const updated = await api.updateMe({ avatarUrl: fileUrl });
      setMe(updated);
    } catch (err) { setPhotoError(err.message); }
    finally { setPhotoBusy(false); }
  };

  const toggleNotif = async () => {
    if (!notifOn) {
      const perm = await Notification.requestPermission();
      setNotifOn(perm === "granted");
    } else {
      setNotifOn(false); // can't programmatically revoke; just stop sending them
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Profile</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
        {(me?.email || me?.phone) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginBottom: 14 }}>
            {me?.email && (
              <span style={{ fontSize: 11.5, fontWeight: 600, color: T.textMuted, background: T.bg, border: `1px solid ${T.border}`, borderRadius: 999, padding: "4px 10px" }}>
                {me.email}{me.emailVerified ? " ✓" : ""}
              </span>
            )}
            {me?.phone && (
              <span style={{ fontSize: 11.5, fontWeight: 600, color: T.textMuted, background: T.bg, border: `1px solid ${T.border}`, borderRadius: 999, padding: "4px 10px" }}>
                +91 {me.phone}
              </span>
            )}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, marginBottom: 20 }}>
          <div style={{ position: "relative" }}>
            <Avatar name={name || "?"} size={80} color={me?.avatarColor} avatarUrl={me?.avatarUrl} />
            <button onClick={pickPhoto} disabled={photoBusy} style={{
              position: "absolute", bottom: -2, right: -2, width: 28, height: 28, borderRadius: "50%",
              background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid #fff",
            }}>
              {photoBusy ? <Loader2 size={13} color="#fff" /> : <Edit2 size={13} color="#fff" />}
            </button>
          </div>
          <input ref={photoInputRef} type="file" accept="image/*" onChange={onPhotoSelected} style={{ display: "none" }} />
          {photoError && <p style={{ color: "#E0708A", fontSize: 11.5, margin: 0 }}>{photoError}</p>}
        </div>
        <label style={{ fontSize: 11, fontWeight: 700, color: T.textMuted }}>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)}
          style={{ width: "100%", marginTop: 4, marginBottom: 14, border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, fontSize: 14, background: T.bg, color: T.text }} />
        <label style={{ fontSize: 11, fontWeight: 700, color: T.textMuted }}>Username</label>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, marginBottom: 4, border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, background: T.bg }}>
          <span style={{ color: T.textMuted, fontSize: 14 }}>@</span>
          <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} placeholder="yourname"
            style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 14, color: T.text }} />
        </div>
        <p style={{ margin: "0 0 14px", fontSize: 11, color: usernameStatus === "available" ? green : usernameStatus === "taken" || usernameStatus === "invalid" ? "#E0708A" : T.textMuted }}>
          {usernameStatus === "checking" && "Checking…"}
          {usernameStatus === "available" && "Username available ✓"}
          {usernameStatus === "taken" && "That username is already taken"}
          {usernameStatus === "invalid" && "3-20 lowercase letters, numbers, or underscores"}
          {!usernameStatus && "Optional — lets people find you by @username"}
        </p>
        <label style={{ fontSize: 11, fontWeight: 700, color: T.textMuted }}>Status</label>
        <input value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Hey there! I'm using Chatnova"
          style={{ width: "100%", marginTop: 4, marginBottom: 18, border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, fontSize: 14, background: T.bg, color: T.text }} />
        <button onClick={save} disabled={usernameStatus === "taken" || usernameStatus === "invalid"}
          style={{
            width: "100%", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5,
            background: (usernameStatus === "taken" || usernameStatus === "invalid") ? T.bg : brandGradient,
            color: (usernameStatus === "taken" || usernameStatus === "invalid") ? T.textFaint : "#fff",
            border: (usernameStatus === "taken" || usernameStatus === "invalid") ? `1px solid ${T.border}` : "none",
          }}>
          {saved ? "Saved ✓" : "Save changes"}
        </button>

        <div style={{ padding: "12px 0", borderTop: `1px solid ${T.border}`, marginTop: 26 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {dark ? <Moon size={17} color={T.textMuted} /> : <Sun size={17} color={T.textMuted} />}
              <span style={{ fontSize: 13.5, color: T.text }}>Appearance</span>
            </div>
            <div style={{ display: "flex", gap: 4, background: T.bg, padding: 3, borderRadius: 999, border: `1px solid ${T.border}` }}>
              {[["light", "Light"], ["dark", "Dark"], ["system", "System"]].map(([mode, label]) => {
                const active = (localStorage.getItem("pc_theme_mode") || (dark ? "dark" : "light")) === mode;
                return (
                  <button
                    key={mode}
                    onClick={() => {
                      localStorage.setItem("pc_theme_mode", mode);
                      if (mode === "system") {
                        const sysDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
                        setDark(Boolean(sysDark));
                      } else {
                        setDark(mode === "dark");
                      }
                    }}
                    style={{
                      fontSize: 11, fontWeight: 700, padding: "4px 9px", borderRadius: 999,
                      background: active ? T.card : "transparent",
                      color: active ? green : T.textMuted,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 13.5, color: T.text }}>Text size</span>
            <div style={{ display: "flex", gap: 4, background: T.bg, padding: 3, borderRadius: 999, border: `1px solid ${T.border}` }}>
              {[["14.5px", "Small"], ["16px", "Default"], ["17.5px", "Large"]].map(([sz, label]) => {
                const active = (localStorage.getItem("pc_font_size") || "16px") === sz;
                return (
                  <button
                    key={sz}
                    onClick={() => {
                      localStorage.setItem("pc_font_size", sz);
                      document.documentElement.style.fontSize = sz;
                      setSaved(false);
                      onNotify?.({ title: "Text size updated", body: `Set to ${label}.`, tone: "success", durationMs: 1500 });
                    }}
                    style={{
                      fontSize: 11, fontWeight: 700, padding: "4px 9px", borderRadius: 999,
                      background: active ? T.card : "transparent",
                      color: active ? green : T.textMuted,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {notifOn ? <Bell size={17} color={T.textMuted} /> : <BellOff size={17} color={T.textMuted} />}
            <span style={{ fontSize: 13.5, color: T.text }}>Notifications</span>
          </div>
          <button onClick={toggleNotif} style={{ width: 40, height: 22, borderRadius: 999, background: notifOn ? green : "#ccc", position: "relative" }}>
            <span style={{ position: "absolute", top: 2, left: notifOn ? 20 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff" }} />
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Activity size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Message chime sound</span>
          </div>
          <button
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              localStorage.setItem("pc_sound", next ? "1" : "0");
              if (next) playMessageChime();
            }}
            style={{ width: 40, height: 22, borderRadius: 999, background: soundOn ? green : "#ccc", position: "relative" }}
          >
            <span style={{ position: "absolute", top: 2, left: soundOn ? 20 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left .15s" }} />
          </button>
        </div>
        <button onClick={onOpenDevices} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Laptop size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Linked devices</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>
        <button onClick={onOpenBackup} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Cloud size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Chat backup</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>

        <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginTop: 20, marginBottom: 6 }}>SHARE & INSTALL APP</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 6 }}>
          <button
            onClick={() => {
              if (installPrompt && onInstallApp) onInstallApp();
              else onNotify?.({ title: "Install on your phone", body: "Chrome: menu (⋮) → Install app. iPhone Safari: Share → Add to Home Screen.", tone: "info", durationMs: 6500 });
            }}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: brandGradient, color: "#fff", borderRadius: 11, padding: "10px 8px", fontSize: 12.5, fontWeight: 700 }}
          >
            <Download size={15} /> {installPrompt ? "Install App" : "How to Install"}
          </button>
          <button
            onClick={async () => {
              const appUrl = window.location.hostname.endsWith("github.io")
                ? "https://kudumulasreenivasulureddy.github.io/Chatnova/"
                : (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
                    ? "https://kudumulasreenivasulureddy.github.io/Chatnova/"
                    : window.location.origin);
              const msg = `Join me on Chatnova — real-time messages, voice & video calls: ${appUrl}`;
              try {
                const res = await shareInvite({ title: "Chatnova", message: msg, link: appUrl });
                if (res.method === "clipboard") onNotify?.({ title: "App link copied!", body: appUrl, tone: "success" });
              } catch {
                onNotify?.({ title: "Share link", body: appUrl, tone: "info" });
              }
            }}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: T.bg, border: `1px solid ${T.border}`, color: T.text, borderRadius: 11, padding: "10px 8px", fontSize: 12.5, fontWeight: 700 }}
          >
            <Forward size={15} /> Share App
          </button>
        </div>

        <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginTop: 20, marginBottom: 4 }}>PRIVACY & SECURITY</p>
        <button onClick={onOpenPrivacyDashboard} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <ShieldCheck size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Privacy Dashboard</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>
        <button onClick={onOpenAppLock} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Lock size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>App Lock</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>
        <button onClick={onOpenHiddenChats} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <EyeOff size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Hidden chats</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>
        <button onClick={onOpenPrivacyControls} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Sliders size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Privacy controls</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>
        <button onClick={onOpenBlocked} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "12px 0", borderTop: `1px solid ${T.border}`, borderBottom: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <UserX size={17} color={T.textMuted} />
            <span style={{ fontSize: 13.5, color: T.text }}>Blocked users</span>
          </div>
          <ChevronLeft size={15} color={T.textFaint} style={{ transform: "rotate(180deg)" }} />
        </button>

        <button onClick={onLogout} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 24, color: "#E0708A", fontWeight: 700, fontSize: 13.5 }}>
          <LogOut size={16} /> Log out
        </button>

        <button onClick={() => setDeleteOpen(true)} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, paddingTop: 16, borderTop: `1px solid ${T.border}`, color: T.textFaint, fontWeight: 700, fontSize: 12.5 }}>
          <Trash2 size={14} /> Delete my account
        </button>
      </div>

      {deleteOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 20 }}>
          <div style={{ background: T.card, borderRadius: 16, padding: 20, maxWidth: 320, width: "100%" }}>
            <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: 15, color: T.text }}>Delete your account?</p>
            <p style={{ margin: "0 0 14px", fontSize: 12.5, color: T.textMuted }}>
              This permanently deletes your profile and login. It can't be undone. Your existing messages stay visible to the people you chatted with, but your account itself is gone.
            </p>
            <p style={{ margin: "0 0 6px", fontSize: 11.5, color: T.textMuted }}>Type <strong>DELETE</strong> to confirm:</p>
            <input value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} placeholder="DELETE"
              style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 10, padding: 10, fontSize: 13, background: T.bg, color: T.text, marginBottom: 14 }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => { setDeleteOpen(false); setDeleteConfirmText(""); }} style={{ flex: 1, padding: 11, borderRadius: 10, border: `1px solid ${T.border}`, color: T.text, fontWeight: 600, fontSize: 13 }}>Cancel</button>
              <button onClick={deleteAccount} disabled={deleteConfirmText.trim().toUpperCase() !== "DELETE" || deleteBusy}
                style={{ flex: 1, padding: 11, borderRadius: 10, background: deleteConfirmText.trim().toUpperCase() === "DELETE" ? "#E0708A" : T.border, color: "#fff", fontWeight: 700, fontSize: 13 }}>
                {deleteBusy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Create Group ---------------- */
/* ---------------- Privacy Dashboard (V4) ---------------- */
function PrivacyDashboardScreen({ T, onBack }) {
  const [data, setData] = useState(null);
  useEffect(() => { api.getPrivacyDashboard().then(setData).catch(() => {}); }, []);

  const Row = ({ label, value, warn }) => (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: `1px solid ${T.border}` }}>
      <span style={{ fontSize: 12.5, color: T.textMuted }}>{label}</span>
      <span style={{ fontSize: 12.5, fontWeight: 700, color: warn ? "#E0708A" : T.text }}>{value}</span>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Privacy Dashboard</p>
      </div>
      {!data ? <p style={{ padding: 20, fontSize: 12.5, color: T.textFaint }}>Loading…</p> : (
        <div style={{ padding: 16, overflowY: "auto" }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 4 }}>ACCOUNT SECURITY</p>
          <Row label="App Lock" value={data.accountSecurity.appLockEnabled ? "On" : "Off"} warn={!data.accountSecurity.appLockEnabled} />
          <Row label="Biometric / Passkey" value={data.accountSecurity.biometricRegistered ? "Registered" : "Not set up"} />
          <Row label="Active devices" value={data.accountSecurity.activeDeviceCount} />

          <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, margin: "18px 0 4px" }}>RECENT LOGINS</p>
          {data.loginHistory.length === 0 ? <p style={{ fontSize: 11.5, color: T.textFaint }}>No login history yet.</p> :
            data.loginHistory.map((l) => (
              <div key={l.id} style={{ display: "flex", justifyContent: "space-between", padding: "7px 0", borderBottom: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 12, color: T.text }}>{l.deviceName}{l.isNewDevice && <span style={{ color: "#D9A441", fontWeight: 700 }}> · new</span>}</span>
                <span style={{ fontSize: 10.5, color: T.textFaint }}>{new Date(l.time).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
            ))}

          <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, margin: "18px 0 4px" }}>OVERVIEW</p>
          <Row label="Hidden chats" value={data.hiddenChatsCount} />
          <Row label="Secret chats" value={data.secretChatsCount} />
          <Row label="Chats with disappearing messages" value={data.disappearingDefaultsCount} />
          <Row label="Blocked users" value={data.blockedUsers.length} />
        </div>
      )}
    </div>
  );
}

/* ---------------- App Lock setup (V4) ---------------- */
function AppLockSetupScreen({ T, onBack }) {
  const [status, setStatus] = useState({ enabled: false, autoLockMinutes: 1 });
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [hasPasskey, setHasPasskey] = useState(false);

  const refresh = () => {
    api.appLockStatus().then(setStatus).catch(() => {});
    api.webauthnCredentials().then((c) => setHasPasskey(c.length > 0)).catch(() => {});
  };
  useEffect(refresh, []);

  const enable = async () => {
    setError("");
    if (pin.length < 4) return setError("PIN must be at least 4 digits");
    if (pin !== confirmPin) return setError("PINs don't match");
    try { await api.appLockSet(pin); setPin(""); setConfirmPin(""); setMsg("App Lock enabled"); refresh(); }
    catch (e) { setError(e.message); }
  };
  const disable = async () => {
    setError("");
    try { await api.appLockDisable(currentPin); setCurrentPin(""); setMsg("App Lock disabled"); refresh(); }
    catch { setError("Incorrect PIN"); }
  };
  const changeAutoLock = async (minutes) => {
    try { await api.appLockAutoLock(minutes); refresh(); }
    catch (e) { setError(e?.message || "Could not update auto-lock"); }
  };
  const registerPasskey = async () => {
    setError("");
    try {
      const options = await api.webauthnRegisterStart();
      const { startRegistration } = await import("@simplewebauthn/browser");
      const response = await startRegistration(options);
      await api.webauthnRegisterFinish(response, navigator.platform || "This device");
      setMsg("Passkey registered"); refresh();
    } catch (e) {
      setError("Passkey setup failed — your device/browser may not support it, or the library isn't installed yet (npm install @simplewebauthn/browser). (" + e.message + ")");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>App Lock</p>
      </div>
      <div style={{ padding: 18 }}>
        <p style={{ fontSize: 12, color: T.textMuted, marginBottom: 16 }}>
          {status.enabled ? "App Lock is ON — a PIN is required after inactivity or when Chatnova goes to background." : "Protect your chats with a PIN, required every time the app is backgrounded or left idle."}
        </p>

        {!status.enabled ? (
          <>
            <input type="password" inputMode="numeric" placeholder="New PIN (4-8 digits)" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              style={{ width: "100%", marginBottom: 10, border: `1px solid ${T.border}`, borderRadius: 12, padding: 11, fontSize: 14, background: T.bg, color: T.text }} />
            <input type="password" inputMode="numeric" placeholder="Confirm PIN" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ""))}
              style={{ width: "100%", marginBottom: 14, border: `1px solid ${T.border}`, borderRadius: 12, padding: 11, fontSize: 14, background: T.bg, color: T.text }} />
            <button onClick={enable} style={{ width: "100%", background: brandGradient, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5 }}>Enable App Lock</button>
          </>
        ) : (
          <>
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>AUTO-LOCK AFTER</p>
            <div style={{ display: "flex", gap: 6, marginBottom: 18, flexWrap: "wrap" }}>
              {[{ l: "Immediately", m: 0 }, { l: "1 min", m: 1 }, { l: "5 min", m: 5 }, { l: "30 min", m: 30 }].map((o) => (
                <button key={o.m} onClick={() => changeAutoLock(o.m)}
                  style={{ fontSize: 11, fontWeight: 700, padding: "6px 11px", borderRadius: 999, background: status.autoLockMinutes === o.m ? green : T.bg, color: status.autoLockMinutes === o.m ? "#fff" : T.text }}>
                  {o.l}
                </button>
              ))}
            </div>

            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>BIOMETRIC / PASSKEY</p>
            {hasPasskey ? (
              <p style={{ fontSize: 12, color: green, marginBottom: 14 }}>✓ Passkey registered — you can unlock with Face/Touch ID or Windows Hello.</p>
            ) : (
              <button onClick={registerPasskey} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, color: violet, fontWeight: 700, fontSize: 12.5 }}>
                <KeyRound size={15} /> Set up passkey / biometric unlock
              </button>
            )}

            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>DISABLE APP LOCK</p>
            <input type="password" inputMode="numeric" placeholder="Enter current PIN" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))}
              style={{ width: "100%", marginBottom: 10, border: `1px solid ${T.border}`, borderRadius: 12, padding: 11, fontSize: 14, background: T.bg, color: T.text }} />
            <button onClick={disable} style={{ width: "100%", background: "#E0708A", color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5 }}>Disable App Lock</button>
          </>
        )}
        {error && <p style={{ color: "#E0708A", fontSize: 11.5, marginTop: 10 }}>{error}</p>}
        {msg && <p style={{ color: green, fontSize: 11.5, marginTop: 10 }}>{msg}</p>}
      </div>
    </div>
  );
}

/* ---------------- Hidden Chats (V4 — re-auth gated) ---------------- */
function HiddenChatsScreen({ T, onBack, onOpenChat }) {
  const [authed, setAuthed] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [chats, setChats] = useState([]);
  const [lockEnabled, setLockEnabled] = useState(true);

  useEffect(() => {
    api.appLockStatus().then((s) => { setLockEnabled(s.enabled); if (!s.enabled) { setAuthed(true); load(); } }).catch(() => {});
  }, []);

  const load = () => api.listHiddenChats().then(setChats).catch(() => {});

  const verify = async () => {
    setError("");
    try {
      const r = await api.appLockVerify(pin);
      if (r.valid) { setAuthed(true); load(); } else { setError("Incorrect PIN"); setPin(""); }
    } catch (e) { setError(e?.message || "Verification failed"); }
  };
  const unhide = async (chatId) => {
    try { await api.unhideChat(chatId); load(); }
    catch (e) { setError(e?.message || "Could not unhide chat"); }
  };

  if (!authed) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", background: T.card, padding: 24 }}>
        <button onClick={onBack} style={{ position: "absolute", top: 16, left: 16 }}><ChevronLeft size={20} color={T.text} /></button>
        <EyeOff size={30} color={violet} style={{ marginBottom: 10 }} />
        <p style={{ fontSize: 13.5, fontWeight: 700, color: T.text, marginBottom: 4 }}>Enter your PIN to view hidden chats</p>
        <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && verify()}
          style={{ marginTop: 14, width: 140, textAlign: "center", fontSize: 20, letterSpacing: 8, border: `1.5px solid ${T.border}`, borderRadius: 12, padding: 12, background: T.bg, color: T.text }} />
        {error && <p style={{ color: "#E0708A", fontSize: 11.5, marginTop: 8 }}>{error}</p>}
        <button onClick={verify} style={{ marginTop: 16, width: 160, background: brandGradient, color: "#fff", borderRadius: 12, padding: 11, fontWeight: 700, fontSize: 13 }}>Unlock</button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Hidden chats</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
        {chats.length === 0 ? <p style={{ padding: 16, fontSize: 12.5, color: T.textFaint }}>No hidden chats. Long-press any chat on the Home screen to hide it.</p> :
          chats.map((c) => (
            <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 8px" }}>
              <Avatar name={c.type === "group" ? c.name : c.otherUser?.name} size={40} color={c.otherUser?.avatarColor} avatarUrl={c.otherUser?.avatarUrl} />
              <button onClick={() => onOpenChat(c)} style={{ flex: 1, textAlign: "left" }}>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: T.text }}>{c.type === "group" ? c.name : c.otherUser?.name}</p>
              </button>
              <button onClick={() => unhide(c.id)} style={{ fontSize: 11, fontWeight: 700, color: green }}>Unhide</button>
            </div>
          ))}
      </div>
    </div>
  );
}

/* ---------------- Privacy Controls (V4) ---------------- */
function PrivacyControlsScreen({ T, onBack }) {
  const [settings, setSettings] = useState(null);
  useEffect(() => { api.getPrivacySettings().then(setSettings).catch(() => {}); }, []);

  const update = async (field, value) => {
    const prev = settings;
    setSettings((s) => ({ ...s, [field]: value }));
    try { await api.updatePrivacySettings({ [field]: value }); }
    catch { setSettings(prev); }
  };

  const FIELDS = [
    { key: "lastSeen", label: "Last seen" },
    { key: "onlineStatus", label: "Online status" },
    { key: "profilePhoto", label: "Profile photo" },
    { key: "about", label: "About" },
    { key: "readReceipts", label: "Read receipts" },
    { key: "typingIndicator", label: "Typing indicator" },
    { key: "whoCanAddToGroups", label: "Who can add me to groups" },
    { key: "whoCanCall", label: "Who can call me" },
    { key: "whoCanMessage", label: "Who can message me" },
  ];
  const OPTIONS = ["everyone", "contacts", "nobody"];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Privacy controls</p>
      </div>
      {!settings ? <p style={{ padding: 20, fontSize: 12.5, color: T.textFaint }}>Loading…</p> : (
        <div style={{ padding: 14, overflowY: "auto" }}>
          {FIELDS.map((f) => (
            <div key={f.key} style={{ padding: "11px 0", borderBottom: `1px solid ${T.border}` }}>
              <p style={{ fontSize: 12.5, fontWeight: 600, color: T.text, marginBottom: 6 }}>{f.label}</p>
              <div style={{ display: "flex", gap: 6 }}>
                {OPTIONS.map((o) => (
                  <button key={o} onClick={() => update(f.key, o)}
                    style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 10px", borderRadius: 999, textTransform: "capitalize", background: settings[f.key] === o ? green : T.bg, color: settings[f.key] === o ? "#fff" : T.textMuted }}>
                    {o}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Blocked Users (V4) ---------------- */
function BlockedUsersScreen({ T, onBack }) {
  const [blocked, setBlocked] = useState([]);
  const refresh = () => api.listBlocked().then(setBlocked).catch(() => {});
  useEffect(refresh, []);
  const unblock = async (userId) => {
    try { await api.unblockUser(userId); refresh(); }
    catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Blocked users</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
        {blocked.length === 0 ? <p style={{ padding: 16, fontSize: 12.5, color: T.textFaint }}>No blocked users.</p> :
          blocked.map((u) => (
            <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 8px" }}>
              <Avatar name={u.name} size={40} color={u.avatarColor} avatarUrl={u.avatarUrl} />
              <p style={{ flex: 1, margin: 0, fontSize: 13, fontWeight: 700, color: T.text }}>{u.name}</p>
              <button onClick={() => unblock(u.id)} style={{ fontSize: 11, fontWeight: 700, color: green }}>Unblock</button>
            </div>
          ))}
      </div>
    </div>
  );
}

function CreateGroupScreen({ T, onBack, onCreated }) {
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState([]);
  const [name, setName] = useState("");
  const [isSecret, setIsSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);

  useEffect(() => { api.listUsers().then(setUsers).catch(() => {}); }, []);

  const toggle = (id) => {
    if (isSecret) { setSelected([id]); return; } // Secret Chat: pairwise ECDH only supports 2 people today (see ENCRYPTION.md)
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const create = async () => {
    if (!name.trim() || selected.length === 0) return;
    setBusy(true); setJoinError("");
    try {
      const group = await api.createGroup(name.trim(), selected, isSecret);
      onCreated(group);
    } catch (e) { setJoinError(e?.message || "Could not create group"); }
    finally { setBusy(false); }
  };

  const joinViaCode = async () => {
    if (!joinCode.trim()) return;
    setJoinBusy(true); setJoinError("");
    try {
      const chat = await api.joinByInvite(joinCode.trim());
      onCreated(chat);
    } catch (e) { setJoinError(e.message); }
    finally { setJoinBusy(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>New group</p>
      </div>

      <button onClick={() => setJoinOpen((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", borderBottom: `1px solid ${T.border}` }}>
        <Link2 size={16} color={violet} />
        <span style={{ fontSize: 12.5, fontWeight: 600, color: T.text }}>Have an invite code? Join a group</span>
        <ChevronRight size={14} color={T.textMuted} style={{ marginLeft: "auto", transform: joinOpen ? "rotate(90deg)" : "none" }} />
      </button>
      {joinOpen && (
        <div style={{ padding: "10px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", gap: 8 }}>
          <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Enter invite code"
            style={{ flex: 1, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, fontSize: 13, background: T.bg, color: T.text }} />
          <button onClick={joinViaCode} disabled={joinBusy || !joinCode.trim()}
            style={{
              borderRadius: 10, padding: "9px 14px", fontWeight: 700, fontSize: 12.5,
              background: !joinCode.trim() ? T.bg : brandGradient,
              color: !joinCode.trim() ? T.textFaint : "#fff",
              border: !joinCode.trim() ? `1px solid ${T.border}` : "none",
            }}>
            Join
          </button>
        </div>
      )}
      {joinError && <p style={{ margin: "0 14px 8px", fontSize: 11.5, color: "#E0708A" }}>{joinError}</p>}

      <div style={{ padding: 14 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Group name"
          style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, fontSize: 14, background: T.bg, color: T.text }} />
        <button onClick={() => { setIsSecret((v) => !v); if (!isSecret) setSelected((s) => s.slice(0, 1)); }} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, width: "100%", padding: "10px 12px", borderRadius: 12, background: isSecret ? "rgba(124,111,224,.1)" : T.bg, border: `1px solid ${isSecret ? violet : T.border}` }}>
          <Lock size={15} color={isSecret ? violet : T.textMuted} />
          <div style={{ flex: 1, textAlign: "left" }}>
            <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.text }}>Secret Chat</p>
            <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>End-to-end encrypted, one-to-one private chat</p>
          </div>
          <span style={{ width: 36, height: 20, borderRadius: 999, background: isSecret ? violet : "#ccc", position: "relative", flexShrink: 0 }}>
            <span style={{ position: "absolute", top: 2, left: isSecret ? 18 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff" }} />
          </span>
        </button>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "0 14px" }}>
        {users.map((u) => (
          <button key={u.id} onClick={() => toggle(u.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 0" }}>
            <Avatar name={u.name} size={38} color={u.avatarColor} />
            <span style={{ flex: 1, textAlign: "left", fontSize: 13.5, color: T.text }}>{u.name}</span>
            <span style={{
              width: 20, height: 20, borderRadius: "50%", border: `2px solid ${selected.includes(u.id) ? green : T.border}`,
              background: selected.includes(u.id) ? green : "transparent", display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              {selected.includes(u.id) && <Check size={12} color="#fff" />}
            </span>
          </button>
        ))}
      </div>
      <div style={{ padding: 14 }}>
        <button onClick={create} disabled={!name.trim() || selected.length === 0 || busy}
          style={{
            width: "100%", borderRadius: 12, padding: 12, fontWeight: 700,
            background: !name.trim() || selected.length === 0 ? T.bg : brandGradient,
            color: !name.trim() || selected.length === 0 ? T.textFaint : "#fff",
            border: !name.trim() || selected.length === 0 ? `1px solid ${T.border}` : "none",
          }}>
          {busy ? "Creating…" : "Create group"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- Message bubble ---------------- */
function MessageBubble({ T, m, mine, meId, senderName, onOpenImage, onReply, onCopy, onEdit, onDelete, onReact, onStar, onPin, onForward, onStopLive, onPollUpdated, onRetryQueued }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const isStarred = m.starredBy?.includes(meId);

  const myReaction = m.reactions?.[meId];
  const reactionList = Object.values(m.reactions || {});

  const renderContent = () => {
    const mediaUrl = resolveMediaUrl(m.fileUrl);
    if (m.kind === "image") return (
      <img
        src={mediaUrl}
        alt={m.text || "Shared image"}
        onClick={(e) => {
          if (onOpenImage) { e.stopPropagation(); onOpenImage({ url: mediaUrl, name: m.text || "image" }); }
        }}
        style={{ maxWidth: 260, maxHeight: 280, objectFit: "cover", borderRadius: 10, display: "block", cursor: "zoom-in" }}
      />
    );
    if (m.kind === "video") return <video src={mediaUrl} controls style={{ maxWidth: 260, maxHeight: 280, borderRadius: 10, display: "block" }} />;
    if (m.kind === "sticker") return <span style={{ fontSize: 46, lineHeight: 1, display: "block" }}>{m.text}</span>;
    if (m.kind === "poll" && m.poll) return <PollCard T={T} chatId={m.chatId} msgId={m.id} poll={m.poll} meId={meId} canClose={mine && !m.poll.closed} onUpdated={onPollUpdated} />;
    if (m.kind === "voice") return <VoicePlayer src={mediaUrl} />;
    if ((m.kind === "location" || m.kind === "live_location") && m.location) {
      const { lat, lng } = m.location;
      const isLive = m.kind === "live_location";
      const stillLive = isLive && m.liveUntil && m.liveUntil > Date.now();
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer" style={{ display: "flex", flexDirection: "column", gap: 4, color: "inherit", textDecoration: "none" }}>
            <div style={{ width: 196, height: 96, borderRadius: 10, background: T.bg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4 }}>
              <MapPin size={26} color="#E0708A" />
              <span style={{ fontSize: 10, color: T.textMuted }}>{Number(lat).toFixed(4)}, {Number(lng).toFixed(4)}</span>
            </div>
            <span style={{ fontSize: 11.5, textDecoration: "underline" }}>
              {isLive ? (stillLive ? "Live location · updating" : "Live location ended") : "Shared location · open map"}
            </span>
          </a>
          {mine && stillLive && (
            <button onClick={(e) => { e.stopPropagation(); onStopLive(m.id); }} style={{ alignSelf: "flex-start", fontSize: 10.5, fontWeight: 700, color: "#E0708A" }}>Stop sharing</button>
          )}
        </div>
      );
    }
    if (m.kind === "document") {
      return (
        <a href={mediaUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 8, color: "inherit", textDecoration: "none" }}>
          <FileText size={20} /> <span style={{ fontSize: 12.5, textDecoration: "underline" }}>{m.text || "Document"}</span>
        </a>
      );
    }
    return editing ? (
      <input value={draft} autoFocus onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { onEdit(m.id, draft); setEditing(false); }
          if (e.key === "Escape") { setDraft(m.text); setEditing(false); }
        }}
        style={{ border: "none", outline: "none", borderBottom: "1px solid rgba(0,0,0,.25)", background: "transparent", fontSize: 14.2, color: T.text, width: "100%" }} />
    ) : <p style={{ margin: 0, fontSize: 14.2, lineHeight: 1.45, wordBreak: "break-word" }}>{renderTextWithMentions(m.text, T)} {m.edited && <span style={{ fontSize: 10, opacity: .6 }}>(edited)</span>}</p>;
  };

  return (
    <div className="cn-msg-row" style={{ justifyContent: mine ? "flex-end" : "flex-start" }}>
      <div className="cn-msg-bubble-wrap">
        {m.isSuspicious && !mine && (
          <div style={{ display: "flex", alignItems: "flex-start", gap: 6, borderRadius: 10, padding: "6px 9px", marginBottom: 4, background: "rgba(224,112,138,.12)", border: "1px solid rgba(224,112,138,.35)" }}>
            <span style={{ fontSize: 13 }}>⚠️</span>
            <span style={{ fontSize: 10.5, fontWeight: 600, color: "#E0708A" }}>
              AI flagged this as suspicious ({m.spamScore}% risk){m.spamReasons?.[0] ? ` — ${m.spamReasons[0]}` : ""}. Don't click links or share OTP/PIN.
            </span>
          </div>
        )}
        {m.forwardedFrom && (
          <p style={{ margin: "0 0 3px", fontSize: 10.5, fontStyle: "italic", color: T.textMuted, display: "flex", alignItems: "center", gap: 3 }}>
            <Forward size={10} /> Forwarded
          </p>
        )}
        <div
          onClick={() => setMenuOpen((v) => !v)}
          style={{
            padding: "8px 12px 6px", borderRadius: 14, background: mine ? T.bubbleMe : T.bubbleThem, color: T.text,
            borderTopRightRadius: mine ? 4 : 14, borderTopLeftRadius: mine ? 14 : 4,
            boxShadow: "0 1px 2px rgba(11,20,26,.12)", cursor: "pointer", position: "relative",
          }}
        >
          {!mine && senderName && (
            <p style={{ margin: "0 0 2px", fontSize: 11.5, fontWeight: 700, color: green }}>{senderName}</p>
          )}
          {m.replyTo && (
            <div className="cn-reply-quote">
              <p style={{ margin: 0, fontWeight: 700, fontSize: 10.5, color: green }}>{m.replyTo.senderName || "Message"}</p>
              <p style={{ margin: "1px 0 0", color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {m.replyTo.kind !== "text" ? `📎 ${m.replyTo.kind}` : m.replyTo.text}
              </p>
            </div>
          )}
          {renderContent()}
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 3, marginTop: 3 }}>
            <span style={{ fontSize: 10, color: T.textMuted }}>{timeStr(m.time)}</span>
            {mine && (
              m.queued ? (
                <button
                  onClick={(e) => { e.stopPropagation(); onRetryQueued?.(); }}
                  title="Queued offline — tap to retry"
                  style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 10, fontWeight: 700, color: "#D97706" }}
                >
                  <Clock size={11} /> Retry
                </button>
              ) : m.pending
                ? <Clock size={11} color={T.textFaint} />
                : m.status === "seen" ? <CheckCheck size={12} color="#53BDEB" />
                : m.status === "delivered" ? <CheckCheck size={12} color={T.textFaint} />
                : <Check size={12} color={T.textFaint} />
            )}
          </div>
          {reactionList.length > 0 && (() => {
            const counts = {};
            reactionList.forEach((em) => { counts[em] = (counts[em] || 0) + 1; });
            return (
              <span style={{ position: "absolute", bottom: -11, right: 8, background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, fontSize: 11, padding: "1px 6px", display: "inline-flex", gap: 4, alignItems: "center", boxShadow: "0 2px 6px rgba(0,0,0,0.08)" }}>
                {Object.entries(counts).map(([em, n]) => (
                  <span key={em}>{em}{n > 1 ? ` ${n}` : ""}</span>
                ))}
              </span>
            );
          })()}
        </div>
        {menuOpen && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: mine ? "flex-end" : "flex-start", gap: 5, marginTop: 6 }}>
            <div style={{ display: "inline-flex", gap: 2, background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: "3px 6px", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}>
              {["👍", "❤️", "😂", "😮", "😢", "🙏"].map((em) => (
                <button
                  key={em}
                  title={`React ${em}`}
                  onClick={() => { onReact(m.id, em); setMenuOpen(false); }}
                  style={{ fontSize: 14, padding: "2px 4px", borderRadius: "50%", background: myReaction === em ? "rgba(0,168,132,0.16)" : "transparent" }}
                >
                  {em}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start", gap: 6, flexWrap: "wrap" }}>
            {onReply && <button title="Reply" onClick={() => { onReply(m); setMenuOpen(false); }} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><CornerUpLeft size={12} color={green} /></button>}
            {onCopy && m.kind === "text" && m.text && <button title="Copy text" onClick={() => { onCopy(m.text); setMenuOpen(false); }} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><Copy size={12} color={T.textMuted} /></button>}
            <button onClick={() => onStar(m.id, !isStarred)} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><Star size={12} color={isStarred ? "#F5C518" : T.textMuted} fill={isStarred ? "#F5C518" : "none"} /></button>
            <button onClick={() => onForward(m.id)} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><Forward size={12} color={T.textMuted} /></button>
            <button onClick={() => onPin(m.id)} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><Pin size={12} color={T.textMuted} /></button>
            {mine && m.kind === "text" && <button onClick={() => { setEditing(true); setMenuOpen(false); }} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><Edit2 size={12} color={T.textMuted} /></button>}
            {mine && <button onClick={() => onDelete(m.id)} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: 6 }}><Trash2 size={12} color="#E0708A" /></button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Security Menu (Disappearing Messages, Block, Report) ---------------- */
function SecurityMenu({ T, chat, onClose, isBlocked, setIsBlocked }) {
  const [preset, setPreset] = useState(
    chat.disappearing?.enabled
      ? (chat.disappearing.durationMs === 24 * 60 * 60 * 1000 ? "24h" : chat.disappearing.durationMs === 7 * 24 * 60 * 60 * 1000 ? "7d" : "30d")
      : "off"
  );
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (chat.type !== "personal" || !chat.otherUser) return;
    api.listBlocked().then((list) => setIsBlocked(list.some((u) => u.id === chat.otherUser.id))).catch(() => {});
  }, [chat.id]);

  const applyDisappearing = async (p) => {
    setPreset(p);
    try {
      await api.setDisappearing(chat.id, p);
      setMsg(p === "off" ? "Disappearing messages turned off" : `Messages now disappear after ${p}`);
    } catch (e) { setMsg(e?.message || "Could not update disappearing messages"); }
    setTimeout(() => setMsg(""), 2000);
  };

  const toggleBlock = async () => {
    if (!chat.otherUser) return;
    try {
      if (isBlocked) await api.unblockUser(chat.otherUser.id);
      else await api.blockUser(chat.otherUser.id);
      setIsBlocked((v) => !v);
    } catch (e) {
      setMsg(e?.message || "Could not update block status");
      setTimeout(() => setMsg(""), 2000);
    }
  };

  const submitReport = async () => {
    const targetType = chat.type === "group" ? "group" : "user";
    const targetId = chat.type === "group" ? chat.id : chat.otherUser?.id;
    try {
      await api.reportContent(targetType, targetId, reportReason || "Not specified");
      setReportOpen(false); setReportReason("");
      setMsg("Reported — our team will review this.");
    } catch (e) { setMsg(e?.message || "Could not submit report"); }
    setTimeout(() => setMsg(""), 2500);
  };

  return (
    <div style={{ padding: 12, borderBottom: `1px solid ${T.border}`, background: T.bg }}>
      <p style={{ fontSize: 10.5, fontWeight: 700, color: T.textMuted, marginBottom: 6 }}>DISAPPEARING MESSAGES</p>
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {["off", "24h", "7d", "30d"].map((p) => (
          <button key={p} onClick={() => applyDisappearing(p)}
            style={{ fontSize: 11, fontWeight: 700, padding: "6px 11px", borderRadius: 999, background: preset === p ? violet : T.card, color: preset === p ? "#fff" : T.text }}>
            {p === "off" ? "Off" : p}
          </button>
        ))}
      </div>

      {chat.type === "personal" && (
        <button onClick={toggleBlock} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "9px 0", borderTop: `1px solid ${T.border}` }}>
          <UserX size={15} color={isBlocked ? green : "#E0708A"} />
          <span style={{ fontSize: 12.5, fontWeight: 600, color: isBlocked ? green : "#E0708A" }}>{isBlocked ? "Unblock" : "Block"} {chat.otherUser?.name}</span>
        </button>
      )}

      <button onClick={() => setReportOpen((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "9px 0", borderTop: `1px solid ${T.border}` }}>
        <AlertTriangle size={15} color="#E0708A" />
        <span style={{ fontSize: 12.5, fontWeight: 600, color: "#E0708A" }}>Report {chat.type === "group" ? "this group" : chat.otherUser?.name}</span>
      </button>
      {reportOpen && (
        <div style={{ marginTop: 8 }}>
          <input value={reportReason} onChange={(e) => setReportReason(e.target.value)} placeholder="Reason (optional)"
            style={{ width: "100%", fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.card, color: T.text, marginBottom: 6 }} />
          <button onClick={submitReport} style={{ fontSize: 11, fontWeight: 700, padding: "6px 14px", borderRadius: 8, background: "#E0708A", color: "#fff" }}>Submit report</button>
        </div>
      )}
      {msg && <p style={{ fontSize: 11, color: green, marginTop: 8 }}>{msg}</p>}
    </div>
  );
}

/* ---------------- Chat ---------------- */
function ChatScreen({ T, chat, me, presence, lastSeen, connState, onOpenLiveModal, onBack, onStartCall, onNotify }) {
  const msgCacheKey = `cn_msgs_${chat.id}`;
  const [messages, setMessages] = useState(() => {
    if (chat.isSecret) return [];
    try {
      const cached = JSON.parse(sessionStorage.getItem(msgCacheKey) || "[]");
      return Array.isArray(cached) ? cached : [];
    } catch { return []; }
  });
  const [loadingMessages, setLoadingMessages] = useState(() => {
    if (chat.isSecret) return true;
    try {
      const cached = JSON.parse(sessionStorage.getItem(msgCacheKey) || "[]");
      return !(Array.isArray(cached) && cached.length > 0);
    } catch { return true; }
  });
  const [text, setText] = useState(() => localStorage.getItem(`pc_draft_${chat.id}`) || "");
  const [detail, setDetail] = useState(null);
  const [typingUsers, setTypingUsers] = useState(new Set());
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduledList, setScheduledList] = useState([]);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [securityMenuOpen, setSecurityMenuOpen] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [theirPublicKey, setTheirPublicKey] = useState(null);
  const theirPublicKeyRef = useRef(null);
  const lastSyncRef = useRef(0);
  const [keysReady, setKeysReady] = useState(!chat.isSecret);
  const [pinnedMessageId, setPinnedMessageId] = useState(chat.pinnedMessageId || null);
  const [forwardingId, setForwardingId] = useState(null);
  const [wallpaper, setWallpaperState] = useState(chat.wallpaper || null);
  const [wallpaperPickerOpen, setWallpaperPickerOpen] = useState(false);
  const [invitePanelOpen, setInvitePanelOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [emojiCategory, setEmojiCategory] = useState("Recent");
  const [emojiSearch, setEmojiSearch] = useState("");
  const [recentEmojis, setRecentEmojis] = useState(() => getRecentEmojis());
  const [stickerCategory, setStickerCategory] = useState("Reactions");
  const [stickerSearch, setStickerSearch] = useState("");
  const [lightboxImage, setLightboxImage] = useState(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mediaDrawerOpen, setMediaDrawerOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState(() => new Set());
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const discardRecordingRef = useRef(false);
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimeout = useRef(null);
  const mediaRecorder = useRef(null);
  const audioChunks = useRef([]);
  const recordTimerRef = useRef(null);

  useEffect(() => { theirPublicKeyRef.current = theirPublicKey; }, [theirPublicKey]);

  const refreshScheduled = () => api.getScheduled(chat.id).then(setScheduledList).catch(() => {});

  // Secret Chats: publish my public key, fetch the other person's, and decrypt every
  // message through that shared key before it ever touches component state — so the
  // rest of ChatScreen/MessageBubble never has to know encryption is happening.
  const decryptMsg = async (m) => {
    const key = theirPublicKeyRef.current;
    if (!chat.isSecret || !m.cipher || !key) return m;
    const dec = await decryptFromChat(chat.id, m.cipher, key);
    return { ...m, text: dec };
  };

  useEffect(() => {
    let cancelled = false;

    async function setupAndLoad() {
      if (chat.isSecret) {
        if (!isSecretChatSupported()) {
          setKeysReady(false);
          return;
        }
        const { publicKeyJwk } = await getOrCreateKeypair(chat.id);
        await api.publishSecretKey(chat.id, publicKeyJwk);
        const otherId = chat.members?.find((m) => m !== me.id) || chat.otherUser?.id;
        const keys = await api.getSecretKeys(chat.id);
        const theirs = keys.find((k) => k.userId === otherId);
        if (cancelled) return;
        theirPublicKeyRef.current = theirs?.publicKeyJwk || null;
        setTheirPublicKey(theirs?.publicKeyJwk || null);
        setKeysReady(true);
      }

      const raw = await api.getMessages(chat.id);
      if (cancelled) return;
      const decoded = chat.isSecret
        ? await (async () => {
            const key = theirPublicKeyRef.current || (await api.getSecretKeys(chat.id)).find((k) => k.userId !== me.id)?.publicKeyJwk;
            return Promise.all(raw.map((m) => (m.cipher && key ? decryptFromChat(chat.id, m.cipher, key).then((dec) => ({ ...m, text: dec })) : m)));
          })()
        : raw;
      if (!cancelled) {
        // Merge with any messages that arrived via WebSocket while getMessages() was in flight (zero flicker/loss).
        setMessages((prev) => {
          const base = prev.filter((m) => m.chatId === chat.id);
          const merged = decoded.reduce((acc, m) => mergeMessage(acc, m), base);
          return merged.sort((a, b) => (a.time || 0) - (b.time || 0));
        });
        setLoadingMessages(false);
      }
      lastSyncRef.current = Date.now();
    }
    setupAndLoad().catch(() => { if (!cancelled) setLoadingMessages(false); });

    api.getChat(chat.id).then(setDetail).catch(() => {});
    refreshScheduled();
    api.markSeen(chat.id).catch(() => {});

    const socket = connectSocket();
    socket?.emit("chat:join", chat.id);

    const mergeMessage = (prev, final) => {
      if (prev.some((m) => m.id === final.id)) {
        return prev.map((m) => (m.id === final.id ? { ...m, ...final } : m));
      }
      if (final.clientTempId && prev.some((m) => m.id === final.clientTempId || m.clientTempId === final.clientTempId)) {
        return prev.map((m) => ((m.id === final.clientTempId || m.clientTempId === final.clientTempId) ? final : m));
      }
      return [...prev, final];
    };

    const onNew = async (msg) => {
      if (msg.chatId !== chat.id) return;
      lastSyncRef.current = Math.max(lastSyncRef.current, msg.time || Date.now());
      const final = await decryptMsg(msg);
      setMessages((p) => mergeMessage(p, final));
      if (msg.wasScheduled && msg.from === me.id) {
        refreshScheduled();
      }
      if (msg.from !== me.id) {
        socket?.emit("message:delivered", { chatId: chat.id, messageId: msg.id });
        api.markSeen(chat.id).catch(() => {});
      }
    };
    const onUpdate = async (msg) => {
      if (msg.chatId !== chat.id) return;
      lastSyncRef.current = Math.max(lastSyncRef.current, msg.updatedAt || msg.time || Date.now());
      const final = await decryptMsg(msg);
      setMessages((p) => p.map((m) => (m.id === final.id ? final : m)));
    };
    const onDel = ({ id, chatId }) => { if (chatId === chat.id) setMessages((p) => p.filter((m) => m.id !== id)); };
    const onTypingStart = ({ userId, chatId }) => { if (chatId === chat.id && userId !== me.id) setTypingUsers((s) => new Set(s).add(userId)); };
    const onTypingStop = ({ userId, chatId }) => { if (chatId === chat.id) setTypingUsers((s) => { const n = new Set(s); n.delete(userId); return n; }); };
    const onPin = ({ chatId, pinnedMessageId: pid }) => { if (chatId === chat.id) setPinnedMessageId(pid); };
    const onChatUpdated = ({ chatId, wallpaper: wp, name: nextName, description: nextDesc, removed }) => {
      if (chatId !== chat.id) return;
      if (wp !== undefined) setWallpaperState(wp);
      if (nextName !== undefined || nextDesc !== undefined) {
        setDetail((prev) => (prev ? { ...prev, ...(nextName !== undefined ? { name: nextName } : {}), ...(nextDesc !== undefined ? { description: nextDesc } : {}) } : prev));
      }
      if (removed) {
        onNotify?.({ title: "Removed from group", body: "You are no longer a member of this group.", tone: "warn" });
        onBack?.();
      }
    };
    const onMemberJoined = ({ chatId }) => { if (chatId === chat.id) api.getChat(chat.id).then(setDetail).catch(() => {}); };
    const onReconnect = () => {
      socket?.emit("chat:join", chat.id);
      socket?.emit("sync:missed", { since: Math.max(0, lastSyncRef.current - 2000), chatId: chat.id }, async (res) => {
        if (!res?.ok || !res.messages?.length) return;
        const decoded = await Promise.all(res.messages.map((m) => decryptMsg(m)));
        setMessages((prev) => decoded.reduce((acc, m) => mergeMessage(acc, m), prev));
        lastSyncRef.current = res.serverTime || Date.now();
        api.markSeen(chat.id).catch(() => {});
      });
    };

    socket?.on("message:new", onNew);
    socket?.on("message:update", onUpdate);
    socket?.on("message:delete", onDel);
    socket?.on("typing:start", onTypingStart);
    socket?.on("typing:stop", onTypingStop);
    socket?.on("chat:pin", onPin);
    socket?.on("chat:updated", onChatUpdated);
    socket?.on("group:memberJoined", onMemberJoined);
    socket?.on("connect", onReconnect);

    return () => {
      cancelled = true;
      socket?.emit("typing:stop", chat.id);
      socket?.emit("chat:leave", chat.id);
      socket?.off("message:new", onNew);
      socket?.off("message:update", onUpdate);
      socket?.off("message:delete", onDel);
      socket?.off("typing:start", onTypingStart);
      socket?.off("typing:stop", onTypingStop);
      socket?.off("chat:pin", onPin);
      socket?.off("chat:updated", onChatUpdated);
      socket?.off("group:memberJoined", onMemberJoined);
      socket?.off("connect", onReconnect);
    };
  }, [chat.id]);

  useEffect(() => {
    if (chat.isSecret || loadingMessages) return;
    try {
      const persisted = messages.filter((m) => !m.pending && m.chatId === chat.id).slice(-60);
      sessionStorage.setItem(msgCacheKey, JSON.stringify(persisted));
    } catch {}
  }, [messages, chat.id, chat.isSecret, loadingMessages, msgCacheKey]);

  const toggleComposerPanel = useCallback((panel) => {
    setEmojiOpen((v) => (panel === "emoji" ? !v : false));
    setStickerOpen((v) => (panel === "sticker" ? !v : false));
    setPollOpen((v) => (panel === "poll" ? !v : false));
    setLocationPickerOpen((v) => (panel === "location" ? !v : false));
    setScheduleOpen((v) => {
      const next = panel === "schedule" ? !v : false;
      if (next) {
        const d = new Date(Date.now() + 5 * 60 * 1000);
        const pad = (n) => String(n).padStart(2, "0");
        setScheduleAt((cur) => cur || `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
      }
      return next;
    });
    setAttachMenuOpen((v) => (panel === "attach" ? !v : false));
  }, []);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages.length]);

  useEffect(() => {
    setText(localStorage.getItem(`pc_draft_${chat.id}`) || "");
    setReplyTo(null);
    setChatSearchOpen(false);
    setChatSearchQuery("");
  }, [chat.id]);

  useEffect(() => {
    const key = `pc_draft_${chat.id}`;
    if (text) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event("pc-drafts-changed"));
  }, [chat.id, text]);

  const handleTyping = (val) => {
    setText(val);
    const socket = getSocket();
    socket?.emit("typing:start", chat.id);
    clearTimeout(typingTimeout.current);
    typingTimeout.current = setTimeout(() => socket?.emit("typing:stop", chat.id), 1200);
  };

  const send = async (payload) => {
    let outgoing = payload;
    let localEcho = payload; // what we show ourselves immediately, before the server round-trip
    const clientTempId = `tmp_${safeRandomUUID()}`;

    if (chat.isSecret && payload.text) {
      if (!theirPublicKeyRef.current) {
        onNotify?.({ title: "Encryption pending", body: "Still exchanging keys for this Secret Chat. Try again in a moment.", tone: "warn" });
        return;
      }
      let cipher;
      try {
        cipher = await encryptForChat(chat.id, payload.text, theirPublicKeyRef.current);
      } catch (e) {
        onNotify?.({ title: "Encryption failed", body: e?.message || "Could not encrypt message.", tone: "error" });
        return;
      }
      outgoing = { ...payload, text: "", cipher };
      localEcho = payload;
    }

    const optimistic = {
      id: clientTempId,
      clientTempId,
      chatId: chat.id,
      from: me.id,
      text: localEcho.text || "",
      kind: payload.kind || "text",
      fileUrl: payload.fileUrl || null,
      time: Date.now(),
      status: "sending",
      pending: true,
      seenBy: [],
      reactions: {},
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      if (!navigator.onLine) throw new Error("OFFLINE");
      const msg = await api.sendMessage(chat.id, { ...outgoing, clientTempId });
      const display = chat.isSecret ? { ...msg, text: localEcho.text } : msg;
      setMessages((prev) => {
        const hasReal = prev.some((m) => m.id === display.id);
        if (hasReal) return prev.filter((m) => m.id !== clientTempId).map((m) => (m.id === display.id ? display : m));
        return prev.map((m) => (m.id === clientTempId ? display : m));
      });
    } catch (e) {
      if (!chat.isSecret) {
        enqueue({ chatId: chat.id, payload: { ...outgoing, clientTempId } });
        setMessages((prev) => prev.map((m) => (m.id === clientTempId ? { ...m, pending: false, queued: true } : m)));
        onNotify?.({ title: "Queued offline", body: "Message will send automatically when reconnected.", tone: "warn" });
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== clientTempId));
        onNotify?.({ title: "Send failed", body: e.message || "Could not send message", tone: "error" });
      }
    }
  };

  const sendText = () => {
    if (!text.trim()) return;
    if (chat.isSecret && !keysReady) {
      onNotify?.({
        title: "Secret Chat",
        body: isSecretChatSupported() ? "Setting up encryption…" : "This browser doesn't support Secret Chats (needs Web Crypto + IndexedDB).",
        tone: "warn",
      });
      return;
    }
    const t = text.trim(); setText("");
    const replySnapshot = replyTo ? {
      id: replyTo.id,
      from: replyTo.from,
      senderName: replyTo.from === me.id ? me.name : (detail?.members?.find((u) => u.id === replyTo.from)?.name || chat.otherUser?.name || "User"),
      kind: replyTo.kind || "text",
      text: replyTo.text || "",
    } : null;
    setReplyTo(null);
    getSocket()?.emit("typing:stop", chat.id);
    send({ text: t, kind: "text", ...(replySnapshot ? { replyTo: replySnapshot } : {}) });
  };

  const scheduleText = async () => {
    if (!text.trim() || !scheduleAt) {
      onNotify?.({ title: "Schedule", body: "Type a message and pick a future date & time.", tone: "warn" });
      return;
    }
    const sendAt = new Date(scheduleAt).getTime();
    if (!Number.isFinite(sendAt) || sendAt <= Date.now()) {
      onNotify?.({ title: "Invalid time", body: "Pick a date & time in the future.", tone: "warn" });
      return;
    }
    try {
      await api.scheduleMessage(chat.id, { text: text.trim(), sendAt });
      setText(""); setScheduleAt(""); setScheduleOpen(false);
      refreshScheduled();
      onNotify?.({ title: "Scheduled", body: `Will send at ${new Date(sendAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}.`, tone: "success", durationMs: 2500 });
    } catch (e) {
      onNotify?.({ title: "Schedule failed", body: e.message || "Could not schedule message", tone: "error" });
    }
  };
  const cancelScheduled = async (id) => {
    try { await api.cancelScheduled(id); refreshScheduled(); }
    catch (e) { onNotify?.({ title: "Cancel failed", body: e.message || "Could not cancel", tone: "error" }); }
  };

  const uploadAndSendFile = async (file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify?.({ title: "File too large", body: "Maximum file size is 10 MB.", tone: "error" });
      return;
    }
    setUploadingFile(true);
    setUploadProgress(0);
    try {
      const { fileUrl, kind, originalName } = await api.uploadFile(file, {
        onProgress: (pct) => setUploadProgress(pct),
      });
      await send({ text: originalName, kind, fileUrl });
    } catch (err) {
      onNotify?.({ title: "Upload failed", body: err.message || "File could not be uploaded", tone: "error" });
    } finally {
      setUploadingFile(false);
      setUploadProgress(0);
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    await uploadAndSendFile(file);
  };

  const copyMessageText = async (val) => {
    try {
      await navigator.clipboard.writeText(val);
      onNotify?.({ title: "Copied", body: "Message copied to clipboard.", tone: "success", durationMs: 2000 });
    } catch {
      onNotify?.({ title: "Copy failed", body: "Clipboard access denied.", tone: "error" });
    }
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        setReplyTo(null);
        setChatSearchOpen(false);
        setChatSearchQuery("");
        setEmojiOpen(false);
        setStickerOpen(false);
        setPollOpen(false);
        setLocationPickerOpen(false);
        setScheduleOpen(false);
        setLightboxImage(null);
        setMediaDrawerOpen(false);
        setSelectMode(false);
        setSelectedMsgIds(new Set());
        setMoreMenuOpen(false);
        setAttachMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visibleMessages = chatSearchQuery.trim()
    ? messages.filter((m) => (m.text || "").toLowerCase().includes(chatSearchQuery.trim().toLowerCase()))
    : messages;

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onNotify?.({ title: "Voice unavailable", body: "Microphone recording isn't supported on this browser/connection.", tone: "error" });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunks.current = [];
      mr.ondataavailable = (e) => { if (e.data?.size) audioChunks.current.push(e.data); };
      mr.onstop = async () => {
        clearInterval(recordTimerRef.current);
        setRecordSeconds(0);
        stream.getTracks().forEach((t) => t.stop());
        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          audioChunks.current = [];
          return;
        }
        try {
          const blob = new Blob(audioChunks.current, { type: "audio/webm" });
          if (!blob.size) return;
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: "audio/webm" });
          setUploadingFile(true);
          setUploadProgress(0);
          const { fileUrl, kind } = await api.uploadFile(file, { onProgress: (pct) => setUploadProgress(pct) });
          await send({ text: "Voice message", kind, fileUrl });
        } catch (err) {
          onNotify?.({ title: "Voice send failed", body: err.message || "Could not upload voice note.", tone: "error" });
        } finally {
          setUploadingFile(false);
          setUploadProgress(0);
        }
      };
      mediaRecorder.current = mr;
      mr.start();
      setRecordSeconds(0);
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
      setRecording(true);
    } catch (e) {
      onNotify?.({ title: "Microphone blocked", body: e.message || "Allow microphone permission to record voice messages.", tone: "error" });
    }
  };
  const stopRecording = () => {
    discardRecordingRef.current = false;
    clearInterval(recordTimerRef.current);
    mediaRecorder.current?.stop();
    setRecording(false);
  };
  const cancelRecording = () => {
    discardRecordingRef.current = true;
    clearInterval(recordTimerRef.current);
    mediaRecorder.current?.stop();
    setRecording(false);
    setRecordSeconds(0);
  };
  useEffect(() => () => clearInterval(recordTimerRef.current), []);

  const editMsg = async (id, newText) => {
    try {
      const updated = await api.editMessage(chat.id, id, newText);
      setMessages((p) => p.map((m) => (m.id === id ? updated : m)));
    } catch (e) { onNotify?.({ title: "Edit failed", body: e.message, tone: "error" }); }
  };
  const deleteMsg = async (id) => {
    try {
      await api.deleteMessage(chat.id, id);
      setMessages((p) => p.filter((m) => m.id !== id));
    } catch (e) { onNotify?.({ title: "Delete failed", body: e.message, tone: "error" }); }
  };
  const reactMsg = async (id, emoji) => {
    try {
      const updated = await api.reactToMessage(chat.id, id, emoji);
      setMessages((p) => p.map((m) => (m.id === id ? updated : m)));
    } catch (e) { onNotify?.({ title: "Reaction failed", body: e.message, tone: "error" }); }
  };
  const starMsg = async (id, star) => {
    try {
      const updated = await api.starMessage(chat.id, id, star);
      setMessages((p) => p.map((m) => (m.id === id ? updated : m)));
    } catch (e) { onNotify?.({ title: "Star failed", body: e.message, tone: "error" }); }
  };
  const pinMsg = async (id) => {
    try {
      await api.pinMessage(chat.id, id);
      setPinnedMessageId(id);
    } catch (e) { onNotify?.({ title: "Pin failed", body: e.message, tone: "error" }); }
  };
  const unpinMsg = async () => {
    try {
      await api.unpinMessage(chat.id);
      setPinnedMessageId(null);
    } catch (e) { onNotify?.({ title: "Unpin failed", body: e.message, tone: "error" }); }
  };
  const doForward = async (toChatIds) => {
    if (forwardingId) {
      try {
        await api.forwardMessage(chat.id, forwardingId, toChatIds);
        onNotify?.({ title: "Forwarded", body: `Sent to ${toChatIds.length} chat${toChatIds.length > 1 ? "s" : ""}.`, tone: "success", durationMs: 2000 });
      } catch (e) {
        onNotify?.({ title: "Forward failed", body: e.message || "Could not forward message.", tone: "error" });
      }
    }
    setForwardingId(null);
  };
  const getPositionWithFallback = (onSuccess) => {
    if (!navigator.geolocation) {
      onNotify?.({ title: "Location unavailable", body: "This browser doesn't support location sharing.", tone: "error" });
      return;
    }
    onNotify?.({ title: "Getting location…", body: "Please wait while we locate your device.", tone: "info", durationMs: 2500 });
    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err?.code === 1) {
          onNotify?.({ title: "Location permission denied", body: "Allow location access in your browser settings.", tone: "error" });
          return;
        }
        // Fallback for indoor/mobile GPS where high-accuracy times out
        navigator.geolocation.getCurrentPosition(
          onSuccess,
          (err2) => {
            onNotify?.({ title: "Location failed", body: err2?.message || "Could not determine your location.", tone: "error" });
          },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  };
  const shareLocation = () => {
    getPositionWithFallback(async (pos) => {
      try {
        const msg = await api.sendLocation(chat.id, pos.coords.latitude, pos.coords.longitude);
        setMessages((p) => (p.some((m) => m.id === msg.id) ? p : [...p, msg]));
      } catch (e) {
        onNotify?.({ title: "Location failed", body: e.message || "Could not send location.", tone: "error" });
      }
    });
  };
  const liveWatchRef = useRef(null);
  const shareLiveLocation = (durationMs) => {
    getPositionWithFallback(async (pos) => {
      try {
        const msg = await api.shareLiveLocation(chat.id, pos.coords.latitude, pos.coords.longitude, durationMs);
        setMessages((p) => (p.some((m) => m.id === msg.id) ? p : [...p, msg]));
        setLocationPickerOpen(false);
        const watchId = navigator.geolocation.watchPosition(async (p2) => {
          try { await api.updateLiveLocation(chat.id, msg.id, p2.coords.latitude, p2.coords.longitude); } catch {}
        }, () => {}, { enableHighAccuracy: false, maximumAge: 10000 });
        const intervalId = setInterval(() => {
          if (Date.now() > msg.liveUntil) { navigator.geolocation.clearWatch(watchId); clearInterval(intervalId); }
        }, 10000);
        liveWatchRef.current = { watchId, intervalId, msgId: msg.id };
      } catch (e) {
        onNotify?.({ title: "Live location failed", body: e.message || "Could not start live location.", tone: "error" });
      }
    });
  };
  const stopLive = async (msgId) => {
    if (liveWatchRef.current?.msgId === msgId) {
      navigator.geolocation.clearWatch(liveWatchRef.current.watchId);
      clearInterval(liveWatchRef.current.intervalId);
      liveWatchRef.current = null;
    }
    try {
      await api.stopLiveLocation(chat.id, msgId);
      setMessages((p) => p.map((m) => (m.id === msgId ? { ...m, liveUntil: Date.now() - 1 } : m)));
    } catch (e) {
      onNotify?.({ title: "Stop live failed", body: e.message || "Could not stop location sharing.", tone: "error" });
    }
  };
  useEffect(() => () => {
    if (liveWatchRef.current) { navigator.geolocation.clearWatch(liveWatchRef.current.watchId); clearInterval(liveWatchRef.current.intervalId); }
  }, []);
  const changeWallpaper = async (color) => {
    try {
      await api.setWallpaper(chat.id, color);
      setWallpaperState(color);
    } catch (e) {
      onNotify?.({ title: "Wallpaper failed", body: e.message || "Could not update wallpaper.", tone: "error" });
    }
  };

  const title = chat.type === "group" ? (detail?.name || chat.name) : chat.otherUser?.name;
  const online = chat.type === "personal" && presence.has(chat.otherUser?.id);
  const groupOnlineCount = chat.type === "group" && detail?.members
    ? detail.members.filter((m) => m.id === me.id || presence.has(m.id)).length
    : 0;
  const subtitle = typingUsers.size > 0
    ? (chat.type === "group" ? `${typingUsers.size} typing…` : "typing…")
    : chat.type === "group"
      ? `${detail?.members?.length || chat.memberCount || 0} members${groupOnlineCount > 0 ? ` · ${groupOnlineCount} online` : ""}`
      : (online ? "online" : formatLastSeen(lastSeen?.[chat.otherUser?.id]));

  return (
    <div
      className="cn-chat-screen"
      style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card, position: "relative" }}
      onDragOver={(e) => { e.preventDefault(); if (!isDraggingFile) setIsDraggingFile(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget)) setIsDraggingFile(false); }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) uploadAndSendFile(file);
      }}
    >
      {isDraggingFile && (
        <div className="cn-drop-overlay">
          <Paperclip size={34} color={green} />
          <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.text }}>Drop file to send</p>
          <p style={{ margin: 0, fontSize: 12, color: T.textMuted }}>Images, video, audio, PDF, Word, Excel, or text (max 10 MB)</p>
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", borderBottom: `1px solid ${T.border}`, background: T.card, zIndex: 3 }}>
        <button className="cn-icon-btn" onClick={onBack} title="Back"><ChevronLeft size={20} color={T.text} /></button>
        {chat.type === "group" ? (
          <div style={{ width: 38, height: 38, borderRadius: "50%", background: "rgba(108,92,231,.14)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Users size={18} color={violet} />
          </div>
        ) : <Avatar name={title || "?"} size={38} online={online} color={chat.otherUser?.avatarColor} avatarUrl={chat.otherUser?.avatarUrl} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 15, color: T.text, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {title}
            {chat.isSecret && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10, fontWeight: 700, color: keysReady ? violet : T.textFaint, background: keysReady ? "rgba(108,92,231,.12)" : T.bg, borderRadius: 999, padding: "2px 7px" }}>
                <Lock size={9} /> {keysReady ? "E2EE" : "Setting up…"}
              </span>
            )}
          </p>
          <p style={{ margin: 0, fontSize: 11.5, color: typingUsers.size > 0 || online ? green : T.textMuted, fontWeight: typingUsers.size > 0 ? 600 : 400, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{subtitle}</p>
        </div>
        {connState && connState.status !== "connected" && (
          <button onClick={onOpenLiveModal} title="Connection status" style={{ fontSize: 10.5, fontWeight: 700, color: "#D97706", background: "rgba(217,119,6,.14)", borderRadius: 999, padding: "4px 9px" }}>
            {connState.status === "offline" ? "Offline" : "Syncing"}
          </button>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 2, position: "relative" }}>
          <button className="cn-icon-btn" title="Search in chat" onClick={() => { setChatSearchOpen((v) => !v); setChatSearchQuery(""); setMoreMenuOpen(false); }}><Search size={17} color={chatSearchOpen ? green : T.textMuted} /></button>
          <button className="cn-icon-btn" title="Voice call" onClick={() => onStartCall(chat, "voice")}><Phone size={18} color={T.textMuted} /></button>
          <button className="cn-icon-btn" title="Video call" onClick={() => onStartCall(chat, "video")}><VideoIcon size={18} color={T.textMuted} /></button>
          <button className="cn-icon-btn" title="More options" onClick={() => setMoreMenuOpen((v) => !v)} style={{ fontSize: 18, fontWeight: 700, color: moreMenuOpen ? green : T.textMuted }}>⋮</button>
        </div>
      </div>

      {moreMenuOpen && (
        <>
          <div onClick={() => setMoreMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 28 }} />
          <div className="cn-popover-menu" style={{ background: T.card, border: `1px solid ${T.border}`, color: T.text }}>
            <button className="cn-popover-item" onClick={() => { setAiPanelOpen((v) => !v); setMoreMenuOpen(false); }}>
              <Sparkles size={16} color={violet} /> AI Tools &amp; Summary
            </button>
            <button className="cn-popover-item" onClick={() => { setSecurityMenuOpen((v) => !v); setMoreMenuOpen(false); }}>
              <ShieldCheck size={16} color={green} /> Security &amp; Disappearing
            </button>
            <button className="cn-popover-item" onClick={() => { setWallpaperPickerOpen((v) => !v); setMoreMenuOpen(false); }}>
              <ImageIcon size={16} color="#0284C7" /> Chat Wallpaper
            </button>
            {chat.type === "group" && (
              <button className="cn-popover-item" onClick={() => { setInvitePanelOpen((v) => !v); setMoreMenuOpen(false); }}>
                <Link2 size={16} color="#D97706" /> Group Invite Link
              </button>
            )}
            <button className="cn-popover-item" onClick={() => { setMediaDrawerOpen(true); setMoreMenuOpen(false); }}>
              <FileText size={16} color={green} /> Shared Media &amp; Links
            </button>
            <button className="cn-popover-item" onClick={() => { setSelectMode((v) => !v); setSelectedMsgIds(new Set()); setMoreMenuOpen(false); }}>
              <CheckCircle2 size={16} color={violet} /> {selectMode ? "Exit Select Mode" : "Select Messages"}
            </button>
            <button className="cn-popover-item" onClick={() => {
              setMoreMenuOpen(false);
              api.exportChatCsv(chat.id).catch((e) => onNotify?.({ title: "Export failed", body: e.message, tone: "error" }));
            }}>
              <Download size={16} color={T.textMuted} /> Export Chat (CSV)
            </button>
          </div>
        </>
      )}

      {chatSearchOpen && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: T.card, borderBottom: `1px solid ${T.border}` }}>
          <Search size={15} color={T.textMuted} />
          <input
            autoFocus
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            placeholder="Search messages in this chat…"
            style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 13, color: T.text }}
          />
          {chatSearchQuery && (
            <span style={{ fontSize: 11, color: T.textMuted, fontWeight: 600 }}>
              {visibleMessages.length} found
            </span>
          )}
          <button className="cn-icon-btn" onClick={() => { setChatSearchOpen(false); setChatSearchQuery(""); }}><X size={15} color={T.textMuted} /></button>
        </div>
      )}

      {invitePanelOpen && chat.type === "group" && (
        <GroupInvitePanel
          T={T}
          chat={chat}
          detail={detail}
          me={me}
          onNotify={onNotify}
          onUpdated={() => api.getChat(chat.id).then(setDetail).catch(() => {})}
          onClose={() => setInvitePanelOpen(false)}
        />
      )}

      {wallpaperPickerOpen && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 16px", borderBottom: `1px solid ${T.border}`, overflowX: "auto" }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, flexShrink: 0 }}>Wallpaper:</span>
          {[null, "#FDE3ED", "#D9E8F5", "#F5E3D9", "#E3D9F5", "#111B21"].map((c) => (
            <button key={c || "default"} onClick={() => changeWallpaper(c)} style={{
              flexShrink: 0, width: 28, height: 28, borderRadius: "50%", background: c || T.bg,
              border: wallpaper === c ? `2px solid ${violet}` : `1px solid ${T.border}`,
            }} />
          ))}
        </div>
      )}

      {securityMenuOpen && (
        <SecurityMenu T={T} chat={chat} onClose={() => setSecurityMenuOpen(false)} isBlocked={isBlocked} setIsBlocked={setIsBlocked} />
      )}
      {aiPanelOpen && <AIToolsPanel T={T} chat={chat} onClose={() => setAiPanelOpen(false)} onUseText={(t) => setText(t)} />}

      {pinnedMessageId && (() => {
        const pinned = messages.find((m) => m.id === pinnedMessageId);
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: T.card, borderBottom: `1px solid ${T.border}` }}>
            <Pin size={14} color={violet} />
            <p style={{ flex: 1, margin: 0, fontSize: 12, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {pinned ? (pinned.kind === "text" ? pinned.text : `[${pinned.kind}]`) : "Pinned message"}
            </p>
            <button onClick={unpinMsg}><X size={14} color={T.textMuted} /></button>
          </div>
        );
      })()}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 220);
        }}
        className={!wallpaper ? (T.bg === "#0B141A" ? "cn-chat-canvas-dark" : "cn-chat-canvas-light") : ""}
        style={{ flex: 1, overflowY: "auto", padding: "18px clamp(12px, 4vw, 48px)", ...(wallpaper ? { background: wallpaper } : {}) }}
      >
        {visibleMessages.length === 0 ? (
          <div style={{ display: "flex", justifyContent: "center", marginTop: 40 }}>
            <span className="cn-date-pill" style={{ background: T.card, color: T.textMuted }}>
              {chatSearchQuery.trim()
                ? `No messages match "${chatSearchQuery.trim()}"`
                : loadingMessages
                  ? "Loading messages…"
                  : (chat.isSecret ? "Messages are end-to-end encrypted 🔒" : "No messages yet — say hello!")}
            </span>
          </div>
        ) : (
          visibleMessages.map((m, i) => {
            const prev = visibleMessages[i - 1];
            const showDate = !prev || new Date(prev.time).toDateString() !== new Date(m.time).toDateString();
            const senderName = chat.type === "group" && m.from !== me.id
              ? (detail?.members?.find((u) => u.id === m.from)?.name || null)
              : null;
            return (
              <React.Fragment key={m.id}>
                {showDate && (
                  <div style={{ display: "flex", justifyContent: "center", margin: "12px 0 14px" }}>
                    <span className="cn-date-pill" style={{ background: T.card, color: T.textMuted }}>
                      {formatDateDivider(m.time)}
                    </span>
                  </div>
                )}
                <div
                  onClick={selectMode ? (e) => {
                    e.stopPropagation();
                    setSelectedMsgIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(m.id)) next.delete(m.id);
                      else next.add(m.id);
                      return next;
                    });
                  } : undefined}
                  style={selectMode ? {
                    display: "flex", alignItems: "center", gap: 8, padding: "2px 4px", borderRadius: 12, cursor: "pointer",
                    background: selectedMsgIds.has(m.id) ? "rgba(0,168,132,0.14)" : "transparent",
                  } : undefined}
                >
                  {selectMode && (
                    <input
                      type="checkbox"
                      readOnly
                      checked={selectedMsgIds.has(m.id)}
                      style={{ width: 16, height: 16, accentColor: green, flexShrink: 0 }}
                    />
                  )}
                  <div style={selectMode ? { flex: 1, minWidth: 0, pointerEvents: "none" } : undefined}>
                <MessageBubble T={T} m={m} mine={m.from === me.id} meId={me.id} senderName={senderName} onOpenImage={setLightboxImage} onReply={setReplyTo} onCopy={copyMessageText} onEdit={editMsg} onDelete={deleteMsg} onReact={reactMsg} onStar={starMsg} onPin={pinMsg} onForward={setForwardingId} onStopLive={stopLive} onPollUpdated={(updated) => setMessages((p) => p.map((x) => (x.id === updated.id ? updated : x)))} onRetryQueued={() => {
                  flushQueue((item) => api.sendMessage(item.chatId, item.payload))
                    .then(({ sent }) => { if (sent > 0) onNotify?.({ title: "Sent", body: `Delivered ${sent} queued message${sent > 1 ? "s" : ""}.`, tone: "success", durationMs: 2000 }); })
                    .catch(() => {});
                }} />
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
        {typingUsers.size > 0 && (
          <div className="cn-msg-row" style={{ justifyContent: "flex-start" }}>
            <div style={{ background: T.bubbleThem, color: T.textMuted, padding: "10px 14px", borderRadius: 14, borderTopLeftRadius: 4, boxShadow: "0 1px 2px rgba(11,20,26,.12)" }}>
              <span className="cn-typing-dots"><span /><span /><span /></span>
            </div>
          </div>
        )}
      </div>

      {showScrollBtn && (
        <button
          className="cn-scroll-btn"
          title="Scroll to latest"
          onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
          style={{ background: T.card, border: `1px solid ${T.border}`, color: T.text }}
        >
          <ArrowDown size={18} />
        </button>
      )}

      {replyTo && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", background: T.card, borderTop: `1px solid ${T.border}` }}>
          <div style={{ width: 3, alignSelf: "stretch", borderRadius: 3, background: green }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: green }}>
              Replying to {replyTo.from === me.id ? "yourself" : (detail?.members?.find((u) => u.id === replyTo.from)?.name || chat.otherUser?.name || "message")}
            </p>
            <p style={{ margin: "1px 0 0", fontSize: 12, color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {replyTo.kind !== "text" ? `📎 ${replyTo.kind}` : replyTo.text}
            </p>
          </div>
          <button className="cn-icon-btn" onClick={() => setReplyTo(null)}><X size={15} color={T.textMuted} /></button>
        </div>
      )}

      {scheduledList.length > 0 && (
        <div style={{ padding: "6px 12px", borderTop: `1px solid ${T.border}` }}>
          {scheduledList.map((s) => (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
              <Clock size={12} color={T.textMuted} />
              <span style={{ flex: 1, fontSize: 11.5, color: T.textMuted }}>
                "{s.text}" — {new Date(s.sendAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
              </span>
              <button onClick={() => cancelScheduled(s.id)}><X size={12} color="#E0708A" /></button>
            </div>
          ))}
        </div>
      )}

      {(emojiOpen || stickerOpen || pollOpen || locationPickerOpen || scheduleOpen) && (
        <div onClick={() => toggleComposerPanel(null)} style={{ position: "fixed", inset: 0, zIndex: 28 }} />
      )}

      {emojiOpen && (() => {
        const tabs = ["Recent", ...Object.keys(EMOJI_CATEGORIES)];
        const baseList = emojiCategory === "Recent"
          ? (recentEmojis.length ? recentEmojis : EMOJIS)
          : (EMOJI_CATEGORIES[emojiCategory] || EMOJIS);
        const shown = emojiSearch.trim()
          ? Object.values(EMOJI_CATEGORIES).flat().filter((e) => e.includes(emojiSearch.trim()))
          : baseList;
        return (
          <div className="cn-composer-popover" style={{ padding: "10px 12px 12px", background: T.card, border: `1px solid ${T.border}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>Emojis</span>
              <button className="cn-icon-btn" style={{ width: 26, height: 26 }} onClick={() => toggleComposerPanel(null)}><X size={14} color={T.textMuted} /></button>
            </div>
            <input
              value={emojiSearch}
              onChange={(e) => setEmojiSearch(e.target.value)}
              placeholder="Search or paste emoji…"
              style={{ width: "100%", marginBottom: 6, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 9, padding: "6px 9px", background: T.bg, color: T.text }}
            />
            <div style={{ display: "flex", gap: 4, marginBottom: 8, overflowX: "auto" }}>
              {tabs.map((cat) => (
                <button
                  key={cat}
                  onClick={() => { setEmojiCategory(cat); setEmojiSearch(""); }}
                  style={{
                    fontSize: 11, fontWeight: 700, padding: "4px 9px", borderRadius: 999, whiteSpace: "nowrap",
                    background: emojiCategory === cat ? "rgba(0,168,132,0.16)" : T.bg,
                    color: emojiCategory === cat ? green : T.textMuted,
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 6, maxHeight: 165, overflowY: "auto" }}>
              {(shown.length ? shown : EMOJIS).map((e) => (
                <button
                  key={`${emojiCategory}-${e}`}
                  onClick={() => {
                    setText((t) => t + e);
                    setRecentEmojis(saveRecentEmoji(e));
                  }}
                  style={{ fontSize: 20, padding: 3, borderRadius: 8 }}
                >
                  {e}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 8, paddingTop: 7, borderTop: `1px solid ${T.border}` }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: T.textFaint, marginRight: 2 }}>Format:</span>
              {[["B", "**", "**"], ["I", "_", "_"], ["S", "~", "~"], ["</>", "`", "`"]].map(([lbl, pre, suf]) => (
                <button
                  key={lbl}
                  onClick={() => setText((t) => (t ? `${t} ${pre}text${suf}` : `${pre}text${suf}`))}
                  style={{ fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 7, background: T.bg, color: T.textMuted, border: `1px solid ${T.border}` }}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {stickerOpen && (() => {
        const tabs = Object.keys(STICKER_CATEGORIES);
        const shown = stickerSearch.trim()
          ? Object.values(STICKER_CATEGORIES).flat().filter((s) => s.includes(stickerSearch.trim()))
          : (STICKER_CATEGORIES[stickerCategory] || STICKERS);
        return (
          <div className="cn-composer-popover" style={{ padding: "10px 12px 12px", background: T.card, border: `1px solid ${T.border}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.text }}>Stickers</span>
              <button className="cn-icon-btn" style={{ width: 26, height: 26 }} onClick={() => toggleComposerPanel(null)}><X size={14} color={T.textMuted} /></button>
            </div>
            <input
              value={stickerSearch}
              onChange={(e) => setStickerSearch(e.target.value)}
              placeholder="Filter stickers…"
              style={{ width: "100%", marginBottom: 6, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 9, padding: "6px 9px", background: T.bg, color: T.text }}
            />
            <div style={{ display: "flex", gap: 4, marginBottom: 8, overflowX: "auto" }}>
              {tabs.map((cat) => (
                <button
                  key={cat}
                  onClick={() => { setStickerCategory(cat); setStickerSearch(""); }}
                  style={{
                    fontSize: 11, fontWeight: 700, padding: "4px 9px", borderRadius: 999, whiteSpace: "nowrap",
                    background: stickerCategory === cat ? "rgba(0,168,132,0.16)" : T.bg,
                    color: stickerCategory === cat ? green : T.textMuted,
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6, maxHeight: 165, overflowY: "auto" }}>
              {shown.map((s) => (
                <button
                  key={`${stickerCategory}-${s}`}
                  onClick={async () => {
                    if (chat.isSecret) {
                      onNotify?.({ title: "Secret Chat", body: "Stickers aren't supported in Secret Chats yet.", tone: "warn" });
                      return;
                    }
                    try {
                      const msg = await api.sendSticker(chat.id, s);
                      setMessages((p) => (p.some((m) => m.id === msg.id) ? p : [...p, msg]));
                      setStickerOpen(false);
                    } catch (e) {
                      onNotify?.({ title: "Sticker failed", body: e.message || "Could not send sticker.", tone: "error" });
                    }
                  }}
                  style={{ fontSize: 28, padding: 4, borderRadius: 10, background: T.bg }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {pollOpen && (
        <div className="cn-composer-popover" style={{ background: T.card, border: `1px solid ${T.border}` }}>
          <PollComposer T={T} onCancel={() => setPollOpen(false)} onSend={async (question, options) => {
            try {
              const msg = await api.sendPoll(chat.id, question, options);
              setMessages((p) => (p.some((m) => m.id === msg.id) ? p : [...p, msg]));
              setPollOpen(false);
            } catch (e) {
              onNotify?.({ title: "Poll failed", body: e?.message || "Could not send poll", tone: "error" });
            }
          }} />
        </div>
      )}

      {locationPickerOpen && (
        <div className="cn-composer-popover" style={{ padding: 14, background: T.card, border: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text }}>Share Location</span>
            <button className="cn-icon-btn" style={{ width: 26, height: 26 }} onClick={() => setLocationPickerOpen(false)}><X size={14} color={T.textMuted} /></button>
          </div>
          <button onClick={() => { shareLocation(); setLocationPickerOpen(false); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 6px", borderRadius: 10, background: T.bg }}>
            <MapPin size={18} color="#E0708A" />
            <span style={{ fontSize: 13, fontWeight: 600, color: T.text }}>Share current location</span>
          </button>
          <p style={{ margin: "10px 0 6px 2px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>Share live location for…</p>
          <div style={{ display: "flex", gap: 8 }}>
            {[["15 min", 15 * 60000], ["1 hour", 60 * 60000], ["8 hours", 8 * 60 * 60000]].map(([label, ms]) => (
              <button key={label} onClick={() => shareLiveLocation(ms)} style={{ flex: 1, background: T.bg, border: `1px solid ${T.border}`, borderRadius: 10, padding: 10, fontSize: 12, fontWeight: 600, color: T.text }}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {scheduleOpen && (
        <div className="cn-composer-popover" style={{ padding: 14, background: T.card, border: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text }}>Schedule Message</span>
            <button className="cn-icon-btn" style={{ width: 26, height: 26 }} onClick={() => setScheduleOpen(false)}><X size={14} color={T.textMuted} /></button>
          </div>
          <p style={{ margin: "0 0 8px", fontSize: 11.5, color: T.textMuted }}>
            {text.trim() ? `Message: "${text.trim().slice(0, 60)}${text.trim().length > 60 ? "…" : ""}"` : "Type your message in the box below, then pick a send time."}
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)}
              style={{ flex: 1, minWidth: 0, border: `1px solid ${T.border}`, borderRadius: 10, padding: 8, fontSize: 12.5, background: T.bg, color: T.text }} />
            <button onClick={scheduleText} disabled={!text.trim() || !scheduleAt}
              style={{
                borderRadius: 10, padding: "8px 14px", fontSize: 12.5, fontWeight: 700, flexShrink: 0,
                background: (!text.trim() || !scheduleAt) ? T.bg : brandGradient,
                color: (!text.trim() || !scheduleAt) ? T.textFaint : "#fff",
                border: (!text.trim() || !scheduleAt) ? `1px solid ${T.border}` : "none",
              }}>
              Schedule
            </button>
          </div>
        </div>
      )}

      {attachMenuOpen && (
        <>
          <div onClick={() => setAttachMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 28 }} />
          <div className="cn-popover-menu" style={{ top: "auto", bottom: 68, left: 12, right: "auto", background: T.card, border: `1px solid ${T.border}`, color: T.text }}>
            <button className="cn-popover-item" disabled={uploadingFile} onClick={() => { setAttachMenuOpen(false); fileInputRef.current?.click(); }}>
              <Paperclip size={16} color={green} /> {uploadingFile ? "Uploading…" : "Attach File / Photo"}
            </button>
            <button className="cn-popover-item" onClick={() => toggleComposerPanel("sticker")}>
              <Sticker size={16} color="#D97706" /> Stickers
            </button>
            <button className="cn-popover-item" onClick={() => toggleComposerPanel("poll")}>
              <BarChart3 size={16} color={violet} /> Create Poll
            </button>
            <button className="cn-popover-item" onClick={() => toggleComposerPanel("location")}>
              <MapPin size={16} color="#EF4444" /> Share Location
            </button>
            <button className="cn-popover-item" onClick={() => toggleComposerPanel("schedule")}>
              <Clock size={16} color="#0284C7" /> Schedule Message
            </button>
          </div>
        </>
      )}

      {uploadingFile && (
        <div style={{ padding: "5px 14px", background: T.card, borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8 }}>
          <Loader2 size={13} color={green} className="cn-live-dot" />
          <div style={{ flex: 1, height: 5, borderRadius: 999, background: T.bg, overflow: "hidden" }}>
            <div style={{ width: `${uploadProgress}%`, height: "100%", background: green, transition: "width .15s" }} />
          </div>
          <span style={{ fontSize: 11, fontWeight: 700, color: T.textMuted }}>{uploadProgress}%</span>
        </div>
      )}
      {selectMode && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "10px 14px", background: T.card, borderTop: `1px solid ${T.border}` }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: T.text }}>{selectedMsgIds.size} selected</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              disabled={selectedMsgIds.size === 0}
              onClick={() => {
                const textOut = messages
                  .filter((m) => selectedMsgIds.has(m.id) && m.text)
                  .map((m) => m.text)
                  .join("\n");
                if (textOut) copyMessageText(textOut);
                setSelectMode(false);
                setSelectedMsgIds(new Set());
              }}
              style={{ fontSize: 12, fontWeight: 700, color: green, padding: "5px 10px", borderRadius: 8, background: T.bg }}
            >
              Copy
            </button>
            <button
              disabled={selectedMsgIds.size === 0}
              onClick={async () => {
                const mineIds = messages.filter((m) => selectedMsgIds.has(m.id) && m.from === me.id).map((m) => m.id);
                for (const id of mineIds) await deleteMsg(id);
                setSelectMode(false);
                setSelectedMsgIds(new Set());
              }}
              style={{ fontSize: 12, fontWeight: 700, color: "#EF4444", padding: "5px 10px", borderRadius: 8, background: T.bg }}
            >
              Delete mine
            </button>
            <button onClick={() => { setSelectMode(false); setSelectedMsgIds(new Set()); }} style={{ fontSize: 12, fontWeight: 600, color: T.textMuted }}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {recording && (
        <div style={{ padding: "8px 14px", background: "rgba(239,68,68,0.09)", borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="cn-wave-bars"><span /><span /><span /><span /><span /></span>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#EF4444" }}>
              {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, "0")}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button onClick={cancelRecording} style={{ fontSize: 11.5, fontWeight: 600, color: T.textMuted }}>Cancel</button>
            <button onClick={stopRecording} style={{ fontSize: 11.5, fontWeight: 700, color: "#fff", background: "#EF4444", padding: "5px 12px", borderRadius: 999 }}>Send</button>
          </div>
        </div>
      )}

      <div className="cn-composer" style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 12px", borderTop: `1px solid ${T.border}`, background: T.card, position: "relative" }}>
        <button className="cn-icon-btn" title="Emoji" onClick={() => toggleComposerPanel("emoji")}>
          <Smile size={20} color={emojiOpen ? green : T.textMuted} />
        </button>
        <button className="cn-icon-btn" title="Attach or more" onClick={() => toggleComposerPanel("attach")}>
          {uploadingFile
            ? <Loader2 size={19} color={green} className="cn-live-dot" />
            : <Plus size={21} color={attachMenuOpen ? green : T.textMuted} style={{ transform: attachMenuOpen ? "rotate(45deg)" : "none", transition: "transform .15s" }} />}
        </button>
        <input ref={fileInputRef} type="file" hidden onChange={handleFile} />
        <div className="cn-input-focus" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", background: T.bg, border: `1px solid transparent`, borderRadius: 22, padding: "10px 16px" }}>
          <input value={text} onFocus={() => { toggleComposerPanel(null); setTimeout(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }), 220); }} onChange={(e) => handleTyping(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendText()}
            placeholder="Type a message…" style={{ border: "none", outline: "none", background: "transparent", flex: 1, minWidth: 0, fontSize: 14.5, color: T.text }} />
        </div>
        {text ? (
          <button title="Send message" onClick={sendText} style={{ width: 42, height: 42, borderRadius: "50%", background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 12px rgba(0,168,132,0.28)", flexShrink: 0 }}>
            <Send size={17} color="#fff" />
          </button>
        ) : (
          <button title={recording ? "Stop recording" : "Voice message"} onClick={recording ? stopRecording : startRecording} style={{ width: 42, height: 42, borderRadius: "50%", background: recording ? "#EF4444" : brandGradient, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            {recording ? <Square size={14} color="#fff" /> : <Mic size={17} color="#fff" />}
          </button>
        )}
      </div>

      {forwardingId && <ForwardPicker T={T} onClose={() => setForwardingId(null)} onConfirm={doForward} />}
      {mediaDrawerOpen && (() => {
        const photos = messages.filter((m) => m.kind === "image" && m.fileUrl);
        const videos = messages.filter((m) => m.kind === "video" && m.fileUrl);
        const docs = messages.filter((m) => m.kind === "document" && m.fileUrl);
        const links = messages.flatMap((m) => (String(m.text || "").match(/https?:\/\/[^\s<>"']+/gi) || []).map((url) => ({ id: `${m.id}-${url}`, url, time: m.time })));
        return (
          <div onClick={() => setMediaDrawerOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 125, background: "rgba(0,0,0,0.5)", display: "flex", justifyContent: "flex-end" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "min(92vw, 360px)", height: "100%", background: T.card, display: "flex", flexDirection: "column", boxShadow: "-8px 0 30px rgba(0,0,0,0.22)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderBottom: `1px solid ${T.border}` }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 14.5, color: T.text }}>Shared Media &amp; Links</p>
                <button className="cn-icon-btn" onClick={() => setMediaDrawerOpen(false)}><X size={16} color={T.textMuted} /></button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
                <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>PHOTOS ({photos.length})</p>
                {photos.length === 0 ? <p style={{ fontSize: 12, color: T.textFaint, margin: "0 0 14px" }}>No shared photos yet.</p> : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 16 }}>
                    {photos.map((p) => {
                      const u = resolveMediaUrl(p.fileUrl);
                      return <img key={p.id} src={u} alt={p.text || "photo"} onClick={() => { setLightboxImage({ url: u, name: p.text || "image" }); setMediaDrawerOpen(false); }} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8, cursor: "pointer" }} />;
                    })}
                  </div>
                )}
                <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>VIDEOS ({videos.length})</p>
                {videos.length === 0 ? <p style={{ fontSize: 12, color: T.textFaint, margin: "0 0 14px" }}>No shared videos yet.</p> : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
                    {videos.map((v) => <a key={v.id} href={resolveMediaUrl(v.fileUrl)} target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: "#0284C7", textDecoration: "underline" }}>🎬 {v.text || "Video"}</a>)}
                  </div>
                )}
                <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>DOCUMENTS ({docs.length})</p>
                {docs.length === 0 ? <p style={{ fontSize: 12, color: T.textFaint, margin: "0 0 14px" }}>No shared documents yet.</p> : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
                    {docs.map((d) => <a key={d.id} href={resolveMediaUrl(d.fileUrl)} target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: T.text, textDecoration: "underline" }}>📄 {d.text || "Document"}</a>)}
                  </div>
                )}
                <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, color: T.textMuted }}>LINKS ({links.length})</p>
                {links.length === 0 ? <p style={{ fontSize: 12, color: T.textFaint, margin: 0 }}>No shared links yet.</p> : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {links.map((l) => <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#0284C7", wordBreak: "break-all", textDecoration: "underline" }}>{l.url}</a>)}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          style={{
            position: "fixed", inset: 0, zIndex: 140, background: "rgba(0,0,0,0.9)",
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 20,
          }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: 14, right: 16, display: "flex", gap: 8 }}>
            <a
              href={lightboxImage.url}
              download={lightboxImage.name || "chatnova-image"}
              style={{
                width: 38, height: 38, borderRadius: "50%", background: "rgba(255,255,255,0.16)",
                display: "flex", alignItems: "center", justifyContent: "center", color: "#fff",
              }}
              title="Download image"
            >
              <Download size={18} />
            </a>
            <button
              onClick={() => setLightboxImage(null)}
              style={{
                width: 38, height: 38, borderRadius: "50%", background: "rgba(255,255,255,0.16)",
                display: "flex", alignItems: "center", justifyContent: "center", color: "#fff",
              }}
              title="Close (Esc)"
            >
              <X size={20} />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.name || "Preview"}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "94vw", maxHeight: "86vh", objectFit: "contain", borderRadius: 12, boxShadow: "0 16px 48px rgba(0,0,0,0.5)" }}
          />
          {lightboxImage.name && (
            <p style={{ color: "rgba(255,255,255,0.75)", fontSize: 12.5, marginTop: 12 }}>{lightboxImage.name}</p>
          )}
        </div>
      )}
    </div>
  );
}

// Shows a group's invite code with copy + regenerate (regenerating invalidates the old link).
function GroupInvitePanel({ T, chat, detail, me, onNotify, onUpdated, onClose }) {
  const [code, setCode] = useState(chat.inviteCode || "");
  const [copied, setCopied] = useState(false);
  const [gName, setGName] = useState(detail?.name || chat.name || "");
  const [gDesc, setGDesc] = useState(detail?.description || chat.description || "");
  const [allUsers, setAllUsers] = useState([]);
  const [busy, setBusy] = useState(false);

  const members = detail?.members || [];
  const adminIds = detail?.adminIds || chat.adminIds || [];
  const isAdmin = adminIds.includes(me?.id);
  const memberIds = new Set(members.map((m) => m.id));
  const candidates = allUsers.filter((u) => !memberIds.has(u.id));

  useEffect(() => {
    setGName(detail?.name || chat.name || "");
    setGDesc(detail?.description || chat.description || "");
  }, [detail?.name, detail?.description, chat.name, chat.description]);

  useEffect(() => {
    if (!isAdmin) return;
    api.listUsers().then((list) => setAllUsers(Array.isArray(list) ? list : [])).catch(() => {});
  }, [isAdmin]);

  const inviteText = `Join "${detail?.name || chat.name}" on Chatnova! Open the app and use invite code: ${code}`;

  const copy = async () => {
    try { await navigator.clipboard.writeText(inviteText); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { onNotify?.({ title: "Copy failed", body: "Please copy the code manually.", tone: "error" }); }
  };

  const regenerate = async () => {
    try {
      const { inviteCode } = await api.regenerateInvite(chat.id);
      setCode(inviteCode);
      onNotify?.({ title: "New invite code", body: "Previous invite code invalidated.", tone: "success", durationMs: 2200 });
    } catch (e) { onNotify?.({ title: "Failed", body: e.message, tone: "error" }); }
  };

  const saveGroupInfo = async () => {
    setBusy(true);
    try {
      await api.updateGroup(chat.id, { name: gName.trim(), description: gDesc.trim() });
      onUpdated?.();
      onNotify?.({ title: "Group updated", body: "Saved group name & description.", tone: "success", durationMs: 2200 });
    } catch (e) { onNotify?.({ title: "Update failed", body: e.message, tone: "error" }); }
    finally { setBusy(false); }
  };

  const addMember = async (userId) => {
    try {
      await api.addGroupMember(chat.id, userId);
      onUpdated?.();
      onNotify?.({ title: "Member added", body: "Added to group.", tone: "success", durationMs: 2000 });
    } catch (e) { onNotify?.({ title: "Could not add", body: e.message, tone: "error" }); }
  };

  const removeMember = async (userId) => {
    try {
      await api.removeGroupMember(chat.id, userId);
      onUpdated?.();
    } catch (e) { onNotify?.({ title: "Could not remove", body: e.message, tone: "error" }); }
  };

  return (
    <div style={{ padding: "12px 16px", borderBottom: `1px solid ${T.border}`, background: T.card, maxHeight: 300, overflowY: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.text }}>Group info & invite</p>
        <button onClick={onClose}><X size={16} color={T.textMuted} /></button>
      </div>

      {isAdmin && (
        <div style={{ marginBottom: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          <input value={gName} onChange={(e) => setGName(e.target.value)} placeholder="Group name"
            style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 9, padding: "7px 10px", fontSize: 12.5, background: T.bg, color: T.text }} />
          <input value={gDesc} onChange={(e) => setGDesc(e.target.value)} placeholder="Group description (optional)"
            style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 9, padding: "7px 10px", fontSize: 12, background: T.bg, color: T.text }} />
          <button onClick={saveGroupInfo} disabled={busy || !gName.trim()} style={{ alignSelf: "flex-end", background: brandGradient, color: "#fff", borderRadius: 8, padding: "6px 12px", fontSize: 11.5, fontWeight: 700 }}>
            {busy ? "Saving…" : "Save group info"}
          </button>
        </div>
      )}

      <div style={{ background: T.bg, borderRadius: 10, padding: "8px 11px", fontSize: 12, color: T.text, marginBottom: 8, wordBreak: "break-all" }}>
        Invite code: <strong>{code}</strong>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button onClick={copy} style={{ flex: 1, background: brandGradient, color: "#fff", borderRadius: 10, padding: 8, fontWeight: 700, fontSize: 12 }}>
          {copied ? "Copied ✓" : "Copy invite"}
        </button>
        <button onClick={regenerate} title="Generate new invite code" style={{ padding: "8px 12px", borderRadius: 10, border: `1px solid ${T.border}`, color: T.textMuted }}>
          <RefreshCw size={14} />
        </button>
      </div>

      {members.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <p style={{ margin: "0 0 4px", fontSize: 10.5, fontWeight: 700, color: T.textFaint, textTransform: "uppercase" }}>Members ({members.length})</p>
          {members.map((m) => (
            <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
              <Avatar name={m.name} size={24} color={m.avatarColor} avatarUrl={m.avatarUrl} />
              <span style={{ flex: 1, fontSize: 12, color: T.text }}>
                {m.name}{adminIds.includes(m.id) ? " · Admin" : ""}
              </span>
              {isAdmin && m.id !== me?.id && (
                <button onClick={() => removeMember(m.id)} style={{ fontSize: 10.5, fontWeight: 700, color: "#EF4444" }}>Remove</button>
              )}
            </div>
          ))}
        </div>
      )}

      {isAdmin && candidates.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <p style={{ margin: "0 0 4px", fontSize: 10.5, fontWeight: 700, color: T.textFaint, textTransform: "uppercase" }}>Add members</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {candidates.slice(0, 8).map((u) => (
              <button key={u.id} onClick={() => addMember(u.id)} style={{ fontSize: 11, fontWeight: 600, background: T.bg, border: `1px solid ${T.border}`, color: T.text, borderRadius: 999, padding: "4px 9px" }}>
                + {u.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}


// Renders a poll message: tap an option to vote (single-choice; tapping your own vote
// again un-votes). Percentages are computed from total votes across all options.
function PollCard({ T, chatId, msgId, poll, meId, canClose, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const totalVotes = (poll.options || []).reduce((sum, o) => sum + (o.votes || []).length, 0);

  const vote = async (optionId) => {
    if (busy || poll.closed) return;
    setBusy(true);
    setErr("");
    try {
      const updated = await api.votePoll(chatId, msgId, optionId);
      if (updated?.id) onUpdated?.(updated);
    }
    catch (e) { setErr(e.message || "Vote failed"); }
    finally { setBusy(false); }
  };

  const close = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const updated = await api.closePoll(chatId, msgId);
      if (updated?.id) onUpdated?.(updated);
    }
    catch (e) { setErr(e.message || "Could not close poll"); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ minWidth: 210 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{poll.question}</p>
        {poll.closed && <span style={{ fontSize: 9.5, fontWeight: 700, color: "#EF4444", background: "rgba(239,68,68,0.12)", borderRadius: 999, padding: "2px 7px" }}>Closed</span>}
      </div>
      {(poll.options || []).map((o) => {
        const votes = o.votes || [];
        const pct = totalVotes ? Math.round((votes.length / totalVotes) * 100) : 0;
        const mine = votes.includes(meId);
        return (
          <button key={o.id} onClick={(e) => { e.stopPropagation(); vote(o.id); }} disabled={busy || poll.closed} style={{
            position: "relative", width: "100%", textAlign: "left", borderRadius: 10, padding: "8px 10px",
            marginBottom: 6, overflow: "hidden", border: `1px solid ${mine ? violet : T.border}`, background: T.bg, color: T.text,
            cursor: poll.closed ? "default" : "pointer",
          }}>
            <div style={{ position: "absolute", inset: 0, width: `${pct}%`, background: mine ? "rgba(124,111,224,.28)" : "rgba(0,168,132,.14)", transition: "width .2s" }} />
            <div style={{ position: "relative", display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
              <span>{mine ? "✓ " : ""}{o.text}</span>
              <span style={{ fontWeight: 700 }}>{pct}%</span>
            </div>
          </button>
        );
      })}
      {err && <p style={{ margin: "2px 0 4px", fontSize: 10.5, color: "#EF4444" }}>{err}</p>}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
        <p style={{ margin: 0, fontSize: 10.5, opacity: .65 }}>{totalVotes} vote{totalVotes !== 1 ? "s" : ""}</p>
        {canClose && !poll.closed && (
          <button onClick={(e) => { e.stopPropagation(); close(); }} disabled={busy} style={{ fontSize: 10.5, fontWeight: 700, color: "#EF4444" }}>
            Close poll
          </button>
        )}
      </div>
    </div>
  );
}

// Small inline panel for composing a poll: one question, 2-4 options.
function PollComposer({ T, onCancel, onSend }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);

  const updateOption = (i, v) => setOptions((o) => o.map((x, idx) => (idx === i ? v : x)));
  const addOption = () => options.length < 4 && setOptions((o) => [...o, ""]);
  const removeOption = (i) => setOptions((o) => o.filter((_, idx) => idx !== i));

  const canSend = question.trim() && options.filter((o) => o.trim()).length >= 2;

  const send = async () => {
    if (!canSend || busy) return;
    setBusy(true);
    try { await onSend(question.trim(), options.filter((o) => o.trim())); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ padding: 14, borderTop: `1px solid ${T.border}` }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.text }}>Create a poll</p>
        <button onClick={onCancel}><X size={16} color={T.textMuted} /></button>
      </div>
      <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question"
        style={{ width: "100%", border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, fontSize: 13, background: T.bg, color: T.text, marginBottom: 8 }} />
      {options.map((opt, i) => (
        <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <input value={opt} onChange={(e) => updateOption(i, e.target.value)} placeholder={`Option ${i + 1}`}
            style={{ flex: 1, border: `1px solid ${T.border}`, borderRadius: 10, padding: 8, fontSize: 12.5, background: T.bg, color: T.text }} />
          {options.length > 2 && <button onClick={() => removeOption(i)}><X size={14} color={T.textMuted} /></button>}
        </div>
      ))}
      {options.length < 4 && (
        <button onClick={addOption} style={{ fontSize: 12, color: violet, fontWeight: 600, marginBottom: 10 }}>+ Add option</button>
      )}
      <button onClick={send} disabled={!canSend || busy}
        style={{
          width: "100%", borderRadius: 10, padding: 10, fontWeight: 700, fontSize: 13,
          background: !canSend ? T.bg : brandGradient,
          color: !canSend ? T.textFaint : "#fff",
          border: !canSend ? `1px solid ${T.border}` : "none",
        }}>
        Send poll
      </button>
    </div>
  );
}


function ForwardPicker({ T, onClose, onConfirm }) {
  const [chats, setChats] = useState([]);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { api.getChats().then((c) => { setChats(Array.isArray(c) ? c : []); }).catch(() => setChats([])).finally(() => setLoading(false)); }, []);

  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "flex-end", zIndex: 40 }}>
      <div style={{ background: T.card, borderRadius: "18px 18px 0 0", width: "100%", maxHeight: "70%", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderBottom: `1px solid ${T.border}` }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Forward to…</p>
          <button onClick={onClose}><X size={18} color={T.textMuted} /></button>
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          {loading ? (
            <p style={{ textAlign: "center", marginTop: 20, color: T.textFaint, fontSize: 13 }}>Loading…</p>
          ) : chats.map((c) => {
            const label = c.type === "group" ? c.name : c.otherUser?.name;
            return (
              <button key={c.id} onClick={() => toggle(c.id)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 16px" }}>
                <Avatar name={label} size={38} color={c.otherUser?.avatarColor} avatarUrl={c.otherUser?.avatarUrl} />
                <span style={{ flex: 1, textAlign: "left", fontSize: 13, color: T.text }}>{label}</span>
                <div style={{ width: 20, height: 20, borderRadius: "50%", border: `2px solid ${T.border}`, background: selected.includes(c.id) ? brandGradient : "transparent" }} />
              </button>
            );
          })}
        </div>
        <div style={{ padding: 14 }}>
          <button onClick={() => onConfirm(selected)} disabled={selected.length === 0}
            style={{
              width: "100%", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5,
              background: selected.length === 0 ? T.bg : brandGradient,
              color: selected.length === 0 ? T.textFaint : "#fff",
              border: selected.length === 0 ? `1px solid ${T.border}` : "none",
            }}>
            Forward{selected.length > 0 ? ` (${selected.length})` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- AI Tools Panel (Summary, Replies, Translate, Reminders) ---------------- */
function AIToolsPanel({ T, chat, onClose, onUseText }) {
  const [tab, setTab] = useState("summary");
  const [loading, setLoading] = useState(false);

  const [summary, setSummary] = useState(null);
  const [summaryScope, setSummaryScope] = useState("all");

  const [replies, setReplies] = useState(null);
  const [tone, setTone] = useState("smart");

  const [targetLang, setTargetLang] = useState("Telugu");
  const [translation, setTranslation] = useState(null);

  const [reminderCandidates, setReminderCandidates] = useState(null);

  const runSummary = async (scope) => {
    setSummaryScope(scope); setLoading(true);
    try { setSummary(await api.aiSummarizeChat(chat.id, scope)); } finally { setLoading(false); }
  };
  const runReplies = async (t) => {
    setTone(t); setLoading(true);
    try { setReplies(await api.aiReply(chat.id, t)); } finally { setLoading(false); }
  };
  const runTranslate = async () => {
    setLoading(true);
    try { setTranslation(await api.aiTranslateChat(chat.id, targetLang)); } catch {} finally { setLoading(false); }
  };
  const runDetectReminders = async () => {
    setLoading(true);
    try { setReminderCandidates(await api.aiDetectReminders(chat.id)); } catch {} finally { setLoading(false); }
  };
  const confirmReminder = async (c) => {
    try {
      await api.aiCreateReminder({ chatId: c.chatId, messageId: c.messageId, type: c.type, title: c.title, date: c.suggestedDate });
      setReminderCandidates((prev) => prev.filter((x) => x.messageId !== c.messageId));
    } catch {}
  };

  const tabs = [
    { id: "summary", label: "Summarize" },
    { id: "replies", label: "Suggest reply" },
    { id: "translate", label: "Translate" },
    { id: "reminders", label: "Reminders" },
  ];

  return (
    <div style={{ borderBottom: `1px solid ${T.border}`, background: T.bg, maxHeight: 260, overflowY: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px 0" }}>
        <div style={{ display: "flex", gap: 6, overflowX: "auto" }}>
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              style={{ fontSize: 11, fontWeight: 700, padding: "5px 10px", borderRadius: 999, whiteSpace: "nowrap", background: tab === t.id ? violet : T.card, color: tab === t.id ? "#fff" : T.textMuted }}>
              {t.label}
            </button>
          ))}
        </div>
        <button onClick={onClose}><X size={15} color={T.textMuted} /></button>
      </div>

      <div style={{ padding: 12 }}>
        {tab === "summary" && (
          <>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <button onClick={() => runSummary("all")} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 9px", borderRadius: 8, background: summaryScope === "all" ? violet : T.card, color: summaryScope === "all" ? "#fff" : T.text }}>Whole chat</button>
              <button onClick={() => runSummary("unread")} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 9px", borderRadius: 8, background: summaryScope === "unread" ? violet : T.card, color: summaryScope === "unread" ? "#fff" : T.text }}>Unread only</button>
            </div>
            {loading ? <p style={{ fontSize: 11.5, color: T.textFaint }}>Summarizing…</p> :
              summary ? <p style={{ fontSize: 12, color: T.text, lineHeight: 1.5 }}>{summary.summary}</p> :
              <p style={{ fontSize: 11.5, color: T.textFaint }}>Pick an option to summarize this {chat.type === "group" ? "group" : ""} chat.</p>}
          </>
        )}

        {tab === "replies" && (
          <>
            <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
              {["smart", "formal", "friendly", "short", "long"].map((t) => (
                <button key={t} onClick={() => runReplies(t)} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 9px", borderRadius: 8, textTransform: "capitalize", background: tone === t ? violet : T.card, color: tone === t ? "#fff" : T.text }}>{t}</button>
              ))}
            </div>
            {loading ? <p style={{ fontSize: 11.5, color: T.textFaint }}>Thinking…</p> :
              replies ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, background: T.card, borderRadius: 10, padding: 9 }}>
                  <p style={{ flex: 1, fontSize: 12, color: T.text, margin: 0 }}>{replies.suggestion}</p>
                  <button onClick={() => { onUseText(replies.suggestion); onClose(); }} style={{ fontSize: 10.5, fontWeight: 700, color: green }}>Use</button>
                </div>
              ) : <p style={{ fontSize: 11.5, color: T.textFaint }}>Pick a tone for a context-aware reply suggestion.</p>}
          </>
        )}

        {tab === "translate" && (
          <>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <input value={targetLang} onChange={(e) => setTargetLang(e.target.value)} placeholder="Target language (e.g. Telugu)"
                style={{ flex: 1, fontSize: 11.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: "6px 9px", background: T.card, color: T.text }} />
              <button onClick={runTranslate} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 12px", borderRadius: 8, background: violet, color: "#fff" }}>Go</button>
            </div>
            {loading ? <p style={{ fontSize: 11.5, color: T.textFaint }}>Translating…</p> :
              translation ? (
                <div style={{ maxHeight: 140, overflowY: "auto" }}>
                  {translation.map((t) => (
                    <div key={t.id} style={{ marginBottom: 6, fontSize: 11.5 }}>
                      <p style={{ margin: 0, color: T.textFaint }}>{t.original}</p>
                      <p style={{ margin: 0, color: T.text, fontWeight: 600 }}>{t.translated}</p>
                    </div>
                  ))}
                </div>
              ) : <p style={{ fontSize: 11.5, color: T.textFaint }}>Translates the last 30 messages of this chat.</p>}
          </>
        )}

        {tab === "reminders" && (
          <>
            <button onClick={runDetectReminders} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 9px", borderRadius: 8, background: violet, color: "#fff", marginBottom: 8 }}>
              Scan for reminders
            </button>
            {loading ? <p style={{ fontSize: 11.5, color: T.textFaint }}>Scanning…</p> :
              reminderCandidates ? (
                reminderCandidates.length === 0 ? <p style={{ fontSize: 11.5, color: T.textFaint }}>Nothing reminder-worthy found in recent messages.</p> :
                reminderCandidates.map((c) => (
                  <div key={c.messageId} style={{ display: "flex", alignItems: "center", gap: 8, background: T.card, borderRadius: 10, padding: 9, marginBottom: 6 }}>
                    <div style={{ flex: 1 }}>
                      <p style={{ margin: 0, fontSize: 11.5, fontWeight: 700, color: T.text, textTransform: "capitalize" }}>{c.type}: {c.title}</p>
                      <p style={{ margin: 0, fontSize: 10, color: T.textFaint }}>{new Date(c.suggestedDate).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
                    </div>
                    <button onClick={() => confirmReminder(c)} style={{ fontSize: 10.5, fontWeight: 700, color: green }}>Confirm</button>
                  </div>
                ))
              ) : <p style={{ fontSize: 11.5, color: T.textFaint }}>Scans recent messages for meetings, birthdays, payments, interviews & deadlines.</p>}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Call screen (Voice/Video/Group + Screen Share) ---------------- */
function CallScreen({ T, call, me, participantsInfo, onEnd, onNotify }) {
  // call: { callId, chatId, callType, isGroup, groupName, existingParticipants: [userId] }
  const [callManager, setCallManager] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({}); // userId -> MediaStream
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(call.callType !== "video");
  const [sharingScreen, setSharingScreen] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [activeEffect, setActiveEffect] = useState("none");
  const [effectBusy, setEffectBusy] = useState(false);
  const [connHint, setConnHint] = useState("Connecting…");
  const localVideoRef = useRef(null);

  useEffect(() => {
    let manager = null;
    let cancelled = false;
    const socket = getSocket();
    if (!socket) {
      onNotify?.({ title: "Call unavailable", body: "Not connected to real-time server.", tone: "error" });
      onEnd();
      return;
    }

    // Buffer WebRTC signals that arrive while getIceServers() or getUserMedia() is still pending
    // so offers/ICE candidates are never silently dropped during call setup!
    const earlyOffers = [];
    const earlyAnswers = [];
    const earlyIce = [];

    const onOffer = (evt) => {
      if (evt.callId !== call.callId) return;
      if (manager) manager.handleOffer(evt.fromUserId, evt.sdp).catch(() => {});
      else earlyOffers.push(evt);
    };
    const onAnswer = (evt) => {
      if (evt.callId !== call.callId) return;
      if (manager) manager.handleAnswer(evt.fromUserId, evt.sdp).catch(() => {});
      else earlyAnswers.push(evt);
    };
    const onIce = (evt) => {
      if (evt.callId !== call.callId) return;
      if (manager) manager.handleIceCandidate(evt.fromUserId, evt.candidate).catch(() => {});
      else earlyIce.push(evt);
    };
    const onLeft = ({ callId: cid, userId }) => {
      if (cid !== call.callId) return;
      setRemoteStreams((p) => { const n = { ...p }; delete n[userId]; return n; });
      if (!call.isGroup) {
        onNotify?.({ title: "Call ended", body: "The other person left the call.", tone: "info" });
        onEnd();
      }
    };
    const onRejected = ({ callId: cid }) => {
      if (cid !== call.callId || call.isGroup) return;
      onNotify?.({ title: "Call declined", body: "The other person declined the call.", tone: "warn" });
      onEnd();
    };

    // Register listeners SYNCHRONOUSLY before any await!
    socket.on("webrtc:offer", onOffer);
    socket.on("webrtc:answer", onAnswer);
    socket.on("webrtc:ice-candidate", onIce);
    socket.on("call:participant-left", onLeft);
    socket.on("call:rejected", onRejected);

    (async () => {
      try {
        const { iceServers } = await api.getIceServers();
        if (cancelled) return;

        const m = new CallManager({
          socket, callId: call.callId, iceServers,
          onLocalStream: (stream) => { if (!cancelled) setLocalStream(stream); },
          onRemoteStream: (userId, stream) => {
            if (!cancelled) {
              setConnHint("");
              setRemoteStreams((p) => ({ ...p, [userId]: stream }));
            }
          },
          onParticipantLeft: (userId) => { if (!cancelled) setRemoteStreams((p) => { const n = { ...p }; delete n[userId]; return n; }); },
        });

        await m.startLocalMedia(call.callType);
        if (cancelled) { m.endCall(); return; }

        manager = m;
        setCallManager(m);
        setConnHint((call.existingParticipants || []).length > 0 ? "Connecting peer…" : "Ringing…");

        // Flush any buffered WebRTC signals that arrived before media was ready
        for (const o of earlyOffers) await m.handleOffer(o.fromUserId, o.sdp).catch(() => {});
        for (const a of earlyAnswers) await m.handleAnswer(a.fromUserId, a.sdp).catch(() => {});
        for (const c of earlyIce) await m.handleIceCandidate(c.fromUserId, c.candidate).catch(() => {});

        // Connect to everyone already in the call (mesh topology).
        (call.existingParticipants || []).forEach((uid) => m.connectTo(uid).catch(() => {}));
      } catch (e) {
        if (!cancelled) {
          onNotify?.({
            title: "Microphone / Camera error",
            body: e?.message || "Allow microphone/camera access in your browser to place calls.",
            tone: "error",
            durationMs: 6000,
          });
          socket.emit("call:end", { callId: call.callId });
          onEnd();
        }
      }
    })();

    return () => {
      cancelled = true;
      socket.off("webrtc:offer", onOffer);
      socket.off("webrtc:answer", onAnswer);
      socket.off("webrtc:ice-candidate", onIce);
      socket.off("call:participant-left", onLeft);
      socket.off("call:rejected", onRejected);
      manager?.endCall();
    };
  }, [call.callId]);

  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  const toggleMute = () => setMuted(callManager?.toggleMute() ?? false);
  const toggleCamera = () => setCameraOff(callManager?.toggleCamera() ?? false);
  const toggleScreenShare = async () => {
    if (!callManager) return;
    if (sharingScreen) { callManager.stopScreenShare(); setSharingScreen(false); }
    else { await callManager.startScreenShare(); setSharingScreen(true); }
  };
  const hangUp = () => { callManager?.endCall(); onEnd(); };

  const chooseEffect = async (effectId) => {
    if (!callManager || effectBusy) return;
    setEffectBusy(true);
    try {
      if (effectId === "none") await callManager.clearVideoEffect();
      else await callManager.applyVideoEffect(effectId);
      setActiveEffect(effectId);
    } catch (e) {
      console.warn("Failed to apply video effect", e);
    } finally {
      setEffectBusy(false);
    }
  };

  const remoteEntries = Object.entries(remoteStreams);
  const otherPersonName = Object.values(participantsInfo || {})[0]?.name;

  return (
    <div style={{ position: "fixed", inset: 0, background: "linear-gradient(180deg, #0B141A 0%, #111B21 100%)", display: "flex", flexDirection: "column", zIndex: 110 }}>
      <div style={{ textAlign: "center", padding: "20px 0 8px", color: "rgba(255,255,255,.75)", fontSize: 12.5, fontWeight: 600 }}>
        {call.callType === "video" ? "Video call" : "Voice call"} · {connHint || `${mm}:${ss}`}
        {sharingScreen && <span style={{ marginLeft: 8, color: "#7C6FE0" }}>· Sharing screen</span>}
      </div>

      <div style={{ flex: 1, display: "grid", gridTemplateColumns: remoteEntries.length > 1 ? "1fr 1fr" : "1fr", gap: 4, padding: 8, alignContent: "center" }}>
        {remoteEntries.length === 0 ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10 }}>
            <Avatar name={call.isGroup ? call.groupName : (otherPersonName || "?")} size={90} />
            <p style={{ color: "#fff", fontWeight: 700, fontSize: 16 }}>{call.isGroup ? call.groupName : otherPersonName}</p>
            <p style={{ color: "rgba(255,255,255,.55)", fontSize: 12 }}>Ringing…</p>
          </div>
        ) : (
          remoteEntries.map(([userId, stream]) => (
            <RemoteVideoTile key={userId} stream={stream} name={participantsInfo?.[userId]?.name || "Participant"} videoEnabled={call.callType === "video"} />
          ))
        )}
      </div>

      {call.callType === "video" && !cameraOff && (
        <video ref={localVideoRef} autoPlay muted playsInline
          style={{ position: "absolute", bottom: 110, right: 16, width: 90, height: 130, borderRadius: 14, objectFit: "cover", border: "2px solid rgba(255,255,255,.2)" }} />
      )}

      {effectsOpen && call.callType === "video" && (
        <VideoEffectsPanel activeEffect={activeEffect} busy={effectBusy} onChoose={chooseEffect} onClose={() => setEffectsOpen(false)} />
      )}

      <div style={{ display: "flex", justifyContent: "center", gap: 16, padding: "18px 0 30px" }}>
        <CallBtn onClick={toggleMute} active={muted} activeBg="#E0708A" icon={muted ? MicOff : Mic} />
        {call.callType === "video" && <CallBtn onClick={toggleCamera} active={cameraOff} activeBg="#E0708A" icon={cameraOff ? VideoOff : VideoIcon} />}
        {call.callType === "video" && !cameraOff && (
          <CallBtn onClick={() => setEffectsOpen((v) => !v)} active={effectsOpen || activeEffect !== "none"} activeBg="#7C6FE0" icon={Filter} />
        )}
        <CallBtn onClick={toggleScreenShare} active={sharingScreen} activeBg="#7C6FE0" icon={MonitorUp} />
        <button onClick={hangUp} style={{ width: 60, height: 60, borderRadius: "50%", background: "#E0708A", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <PhoneOff size={24} color="#fff" />
        </button>
      </div>
    </div>
  );
}

// Live camera filters / virtual backgrounds / face filters — see videoEffects.js.
// Grouped into three horizontally-scrollable rows so all three effect types are always
// reachable without a tab switch. Picking "None" (default) turns effects fully off.
function VideoEffectsPanel({ activeEffect, busy, onChoose, onClose }) {
  const Row = ({ label, items }) => (
    <div style={{ marginBottom: 14 }}>
      <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,.5)", textTransform: "uppercase" }}>{label}</p>
      <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
        {items.map((it) => (
          <button key={it.id} onClick={() => onChoose(it.id)} disabled={busy} style={{
            flexShrink: 0, padding: "8px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600,
            background: activeEffect === it.id ? "#7C6FE0" : "rgba(255,255,255,.12)", color: "#fff",
            opacity: busy ? 0.6 : 1,
          }}>
            {it.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 110, background: "rgba(17,27,33,.96)", borderRadius: "18px 18px 0 0", padding: "16px 16px 6px", zIndex: 25 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#fff" }}>Video effects</p>
        <button onClick={onClose}><X size={18} color="rgba(255,255,255,.7)" /></button>
      </div>
      <Row label="Filters" items={FILTERS} />
      <Row label="Background" items={BACKGROUNDS} />
      <Row label="Face filters" items={FACE_FILTERS} />
      {busy && <p style={{ textAlign: "center", fontSize: 11, color: "rgba(255,255,255,.5)", margin: "0 0 8px" }}>Loading effect…</p>}
    </div>
  );
}

function CallBtn({ onClick, active, activeBg, icon: Icon }) {
  return (
    <button onClick={onClick} style={{ width: 52, height: 52, borderRadius: "50%", background: active ? activeBg : "rgba(255,255,255,.14)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Icon size={20} color="#fff" />
    </button>
  );
}

function RemoteVideoTile({ stream, name, videoEnabled }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return (
    <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", background: "#1a2530", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 140 }}>
      {videoEnabled ? (
        <video ref={ref} autoPlay playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <>
          <audio ref={ref} autoPlay />
          <Avatar name={name} size={60} />
        </>
      )}
      <span style={{ position: "absolute", bottom: 6, left: 8, color: "#fff", fontSize: 11, fontWeight: 600, textShadow: "0 1px 3px rgba(0,0,0,.6)" }}>{name}</span>
    </div>
  );
}

/* ---------------- Post-call AI Summary ---------------- */
function PostCallSummaryModal({ T, summary, onClose }) {
  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", zIndex: 35 }} onClick={onClose}>
      <div style={{ width: "100%", background: T.card, borderRadius: "20px 20px 0 0", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <div style={{ borderRadius: 10, padding: 6, background: violet }}><Sparkles size={14} color="#fff" /></div>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>AI Call Summary</p>
        </div>
        <p style={{ fontSize: 13, color: T.text, lineHeight: 1.5, marginBottom: 14 }}>{summary.summary}</p>

        {summary.keyPoints?.length > 0 && (
          <>
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 6 }}>KEY POINTS</p>
            {summary.keyPoints.map((k, i) => <p key={i} style={{ fontSize: 12, color: T.text, margin: "0 0 4px" }}>• {k}</p>)}
          </>
        )}
        {summary.actionItems?.length > 0 && (
          <>
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, margin: "12px 0 6px" }}>ACTION ITEMS</p>
            {summary.actionItems.map((k, i) => <p key={i} style={{ fontSize: 12, color: T.text, margin: "0 0 4px" }}>✓ {k}</p>)}
          </>
        )}
        <button onClick={onClose} style={{ width: "100%", background: brandGradient, color: "#fff", fontWeight: 700, fontSize: 13, borderRadius: 12, padding: 12, marginTop: 16 }}>
          Done
        </button>
      </div>
    </div>
  );
}

/* ---------------- AI Voice Assistant ---------------- */
// Uses the browser's built-in Web Speech API for voice-to-text — free, no account
// needed, works in Chrome/Edge. Safari/Firefox support varies; TODO(you): for full
// cross-browser + higher accuracy, swap in a server-side STT API and send audio to
// POST /api/ai/voice/command as a transcript instead (the backend side is unchanged).
function VoiceAssistantModal({ T, onClose, onOpenChat, onStartCall }) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [result, setResult] = useState(null);
  const [supported, setSupported] = useState(true);
  const recognitionRef = useRef(null);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { setSupported(false); return; }

    const rec = new SpeechRecognition();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = "en-IN";

    rec.onresult = (e) => {
      const text = Array.from(e.results).map((r) => r[0].transcript).join("");
      setTranscript(text);
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;

    return () => rec.stop();
  }, []);

  const start = () => {
    setResult(null); setTranscript("");
    recognitionRef.current?.start();
    setListening(true);
  };

  const runCommand = async () => {
    if (!transcript.trim()) return;
    try {
      const r = await api.aiVoiceCommand(transcript.trim());
      setResult(r);
      if (r.intent === "open_chat" && r.success) setTimeout(() => { onOpenChat(r.chatId); onClose(); }, 800);
      if (r.intent === "start_call" && r.success) setTimeout(() => { onStartCall(r.chatId, r.callType); onClose(); }, 800);
    } catch (e) { setResult({ message: e?.message || "Voice command failed" }); }
  };

  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.7)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 40, padding: 24 }}>
      <button onClick={onClose} style={{ position: "absolute", top: 20, right: 20 }}><X size={20} color="#fff" /></button>

      {!supported ? (
        <p style={{ color: "#fff", fontSize: 13, textAlign: "center" }}>Voice input isn't supported in this browser — try Chrome or Edge.</p>
      ) : (
        <>
          <button
            onClick={start}
            style={{ width: 84, height: 84, borderRadius: "50%", background: listening ? "#E0708A" : violet, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: listening ? "0 0 0 12px rgba(224,112,138,.2)" : "none" }}
          >
            <Mic size={32} color="#fff" />
          </button>
          <p style={{ color: "rgba(255,255,255,.7)", fontSize: 12, marginTop: 16 }}>{listening ? "Listening…" : "Tap to speak a command"}</p>

          {transcript && (
            <div style={{ marginTop: 20, width: "100%", maxWidth: 300 }}>
              <p style={{ color: "#fff", fontSize: 14, textAlign: "center", fontStyle: "italic" }}>"{transcript}"</p>
              {!result && (
                <button onClick={runCommand} style={{ display: "block", margin: "12px auto 0", background: brandGradient, color: "#fff", fontWeight: 700, fontSize: 12.5, borderRadius: 10, padding: "8px 18px" }}>
                  Run command
                </button>
              )}
            </div>
          )}

          {result && (
            <div style={{ marginTop: 16, background: "rgba(255,255,255,.1)", borderRadius: 12, padding: 12, maxWidth: 300 }}>
              <p style={{ color: "#fff", fontSize: 12.5, margin: 0 }}>{result.message}</p>
              {result.intent === "create_reminder" && result.draft && (
                <button
                  onClick={async () => { try { await api.aiCreateReminder({ title: result.draft.title, date: result.draft.suggestedDate, type: "general" }); onClose(); } catch {} }}
                  style={{ marginTop: 8, background: brandGradient, color: "#fff", fontWeight: 700, fontSize: 11.5, borderRadius: 8, padding: "6px 12px" }}
                >
                  Confirm reminder
                </button>
              )}
              {result.intent === "search" && result.results?.length > 0 && (
                <p style={{ color: "rgba(255,255,255,.6)", fontSize: 10.5, marginTop: 6 }}>Open the AI Hub → Search tab to see full results.</p>
              )}
            </div>
          )}

          <p style={{ color: "rgba(255,255,255,.4)", fontSize: 10, marginTop: 20, textAlign: "center", maxWidth: 260 }}>
            Try: "open chat with Ananya", "search OTP messages", "remind me to call mom tomorrow", "call Karthik"
          </p>
        </>
      )}
    </div>
  );
}

function IncomingCallModal({ T, incoming, onAccept, onReject }) {
  if (!incoming) return null;
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(11,20,26,.88)", backdropFilter: "blur(8px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 120 }}>
      <Avatar name={incoming.isGroup ? incoming.groupName : incoming.fromName} size={90} />
      <p style={{ color: "#fff", fontWeight: 700, fontSize: 17, marginTop: 14 }}>{incoming.isGroup ? incoming.groupName : incoming.fromName}</p>
      <p style={{ color: "rgba(255,255,255,.6)", fontSize: 12.5, marginTop: 2 }}>
        Incoming {incoming.callType === "video" ? "video" : "voice"} call{incoming.isGroup ? " (group)" : ""}…
      </p>
      <div style={{ display: "flex", gap: 30, marginTop: 34 }}>
        <button onClick={onReject} style={{ width: 56, height: 56, borderRadius: "50%", background: "#E0708A", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <PhoneOff size={22} color="#fff" />
        </button>
        <button onClick={onAccept} style={{ width: 56, height: 56, borderRadius: "50%", background: brandGradient, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Phone size={22} color="#fff" />
        </button>
      </div>
    </div>
  );
}

/* ---------------- Device Manager (Multi-device Login) ---------------- */
function DeviceManagerScreen({ T, onBack }) {
  const [devices, setDevices] = useState([]);
  const [pairCode, setPairCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [linkMsg, setLinkMsg] = useState("");
  const [linkErr, setLinkErr] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const myDeviceId = localStorage.getItem("pc_device_id");

  const refresh = () => api.getDevices().then(setDevices).catch(() => {});
  useEffect(() => {
    refresh();
    const socket = getSocket();
    const onChange = () => refresh();
    socket?.on("devices:online-count", onChange);
    socket?.on("security:new-device-login", onChange);
    return () => {
      socket?.off("devices:online-count", onChange);
      socket?.off("security:new-device-login", onChange);
    };
  }, []);

  const stopScan = useCallback(() => {
    setScanning(false);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);
  useEffect(() => () => stopScan(), [stopScan]);

  const approveLink = useCallback(async (payload) => {
    setLinkErr("");
    setLinkMsg("");
    setLinkBusy(true);
    try {
      const res = await api.qrApprove(payload);
      setLinkMsg(`Linked "${res.linkedDevice || "device"}" successfully!`);
      setPairCode("");
      stopScan();
      refresh();
    } catch (e) {
      setLinkErr(e.message || "Could not link device");
    } finally {
      setLinkBusy(false);
    }
  }, [stopScan]);

  const startCameraScan = async () => {
    setLinkErr("");
    setLinkMsg("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setLinkErr("Camera unavailable on this connection — enter the 6-character pairing code below instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setScanning(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (e) {
      setLinkErr("Camera permission denied — enter the 6-character pairing code below instead.");
    }
  };

  useEffect(() => {
    if (!scanning) return;
    let cancelled = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const tick = () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (video && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(img.data, img.width, img.height);
        if (found?.data) {
          try {
            const parsed = JSON.parse(found.data);
            if (parsed.t === "chatnova-link" && parsed.sid && parsed.sec) {
              cancelled = true;
              approveLink({ sessionId: parsed.sid, secret: parsed.sec });
              return;
            }
          } catch {}
        }
      }
      requestAnimationFrame(tick);
    };
    const raf = requestAnimationFrame(tick);
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, [scanning, approveLink]);

  const revoke = async (id) => { try { await api.revokeDevice(id); refresh(); } catch {} };
  const logoutOthers = async () => { try { await api.logoutOtherDevices(myDeviceId); refresh(); } catch {} };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Linked devices</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: 14, padding: 12, marginBottom: 16 }}>
          <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 700, color: T.text }}>Link a new device</p>
          <p style={{ margin: "0 0 10px", fontSize: 11.5, color: T.textMuted, lineHeight: 1.4 }}>
            Scan the QR code on the other device's Chatnova login screen, or type its 6-character pairing code.
          </p>
          {scanning ? (
            <div style={{ marginBottom: 10 }}>
              <video ref={videoRef} playsInline muted style={{ width: "100%", borderRadius: 12, background: "#000", maxHeight: 220, objectFit: "cover" }} />
              <button onClick={stopScan} style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: "#EF4444" }}>Cancel camera</button>
            </div>
          ) : (
            <button onClick={startCameraScan} style={{ width: "100%", marginBottom: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: brandGradient, color: "#fff", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, fontWeight: 700 }}>
              <QrCode size={16} /> Scan QR Code
            </button>
          )}
          <div style={{ display: "flex", gap: 6 }}>
            <input
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              onKeyDown={(e) => e.key === "Enter" && pairCode.length === 6 && approveLink({ code: pairCode })}
              placeholder="Pairing code (e.g. K7M9P2)"
              style={{ flex: 1, border: `1px solid ${T.border}`, borderRadius: 10, padding: "8px 10px", fontSize: 13, fontWeight: 700, letterSpacing: 2, background: T.card, color: T.text }}
            />
            <button
              disabled={linkBusy || pairCode.length !== 6}
              onClick={() => approveLink({ code: pairCode })}
              style={{ background: pairCode.length === 6 ? brandGradient : T.border, color: "#fff", borderRadius: 10, padding: "0 14px", fontSize: 12.5, fontWeight: 700 }}
            >
              {linkBusy ? "…" : "Link"}
            </button>
          </div>
          {linkMsg && <p style={{ margin: "8px 0 0", fontSize: 12, fontWeight: 600, color: green }}>{linkMsg}</p>}
          {linkErr && <p style={{ margin: "8px 0 0", fontSize: 12, color: "#EF4444" }}>{linkErr}</p>}
        </div>

        <p style={{ fontSize: 11.5, color: T.textMuted, marginBottom: 10 }}>
          Your account can be logged in on multiple devices at once. Remove any device you don't recognize.
        </p>
        {devices.length > 1 && (
          <button onClick={logoutOthers} style={{ fontSize: 11.5, fontWeight: 700, color: "#E0708A", marginBottom: 14 }}>
            Log out all other devices
          </button>
        )}
        {devices.map((d) => (
          <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
            <Laptop size={18} color={T.textMuted} />
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: T.text }}>
                {d.deviceName} {d.deviceId === myDeviceId && <span style={{ color: green, fontWeight: 700 }}>(this device)</span>}
              </p>
              <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>
                Active {new Date(d.lastActiveAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
              </p>
            </div>
            {d.deviceId !== myDeviceId && (
              <button onClick={() => revoke(d.id)} style={{ fontSize: 11, fontWeight: 700, color: "#E0708A" }}>Log out</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Backup & Restore (Cloud Backup Architecture) ---------------- */
function BackupScreen({ T, onBack }) {
  const [backups, setBackups] = useState([]);
  const [provider, setProvider] = useState("local");
  const [busy, setBusy] = useState(false);
  const [restoreResult, setRestoreResult] = useState(null);

  const refresh = () => api.listBackups().then(setBackups).catch(() => {});
  useEffect(() => {
    refresh();
    api.backupStatus().then((s) => setProvider(s.provider)).catch(() => {});
  }, []);

  const create = async () => {
    setBusy(true);
    try { await api.createBackup(); await refresh(); }
    catch {}
    finally { setBusy(false); }
  };
  const restore = async (id) => {
    try { const data = await api.restoreBackup(id); setRestoreResult(data); }
    catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Chat backup</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 10, borderRadius: 12, background: T.bg, marginBottom: 14 }}>
          <Cloud size={16} color={provider === "s3" ? green : T.textMuted} />
          <span style={{ fontSize: 12, color: T.text }}>
            Storage: <b>{provider === "s3" ? "Cloud (S3)" : "Local disk"}</b>
            {provider === "local" && <span style={{ color: T.textFaint }}> — set S3 env vars in backend/.env to switch</span>}
          </span>
        </div>

        <button onClick={create} disabled={busy} style={{ width: "100%", background: brandGradient, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5, marginBottom: 16 }}>
          {busy ? "Backing up…" : "Back up now"}
        </button>

        <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>PAST BACKUPS</p>
        {backups.length === 0 ? (
          <p style={{ fontSize: 12, color: T.textFaint }}>No backups yet.</p>
        ) : backups.map((b) => (
          <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderBottom: `1px solid ${T.border}` }}>
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontSize: 12.5, color: T.text }}>{new Date(b.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
              <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>{(b.size / 1024).toFixed(1)} KB</p>
            </div>
            <button onClick={() => restore(b.id)} style={{ fontSize: 11, fontWeight: 700, color: green }}>Preview restore</button>
          </div>
        ))}

        {restoreResult && (
          <div style={{ marginTop: 16, padding: 12, borderRadius: 12, background: T.bg }}>
            <p style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 4 }}>Backup contents:</p>
            <p style={{ fontSize: 11.5, color: T.textMuted }}>{restoreResult.chats?.length || 0} chats, {restoreResult.messages?.length || 0} messages</p>
            <p style={{ fontSize: 10, color: T.textFaint, marginTop: 6 }}>
              This is a preview — wire this into a "confirm restore" action against the live DB when you're ready to actually overwrite current data.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- AI Assistant ---------------- */
function AIScreen({ T, onBack, onOpenChat }) {
  const [tab, setTab] = useState("chat");

  const tabs = [
    { id: "chat", label: "Chat" },
    { id: "digest", label: "Digest" },
    { id: "search", label: "Search" },
    { id: "memory", label: "Memory" },
    { id: "reminders", label: "Reminders" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <Sparkles size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>AI Hub</p>
      </div>
      <div style={{ display: "flex", gap: 6, padding: "8px 12px", overflowX: "auto", borderBottom: `1px solid ${T.border}` }}>
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{ fontSize: 11, fontWeight: 700, padding: "6px 11px", borderRadius: 999, whiteSpace: "nowrap", background: tab === t.id ? violet : T.bg, color: tab === t.id ? "#fff" : T.textMuted }}>
            {t.label}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflow: "hidden" }}>
        {tab === "chat" && <AIChatTab T={T} />}
        {tab === "digest" && <AIDigestTab T={T} />}
        {tab === "search" && <AISearchTab T={T} onOpenChat={onOpenChat} />}
        {tab === "memory" && <AIMemoryTab T={T} />}
        {tab === "reminders" && <AIRemindersTab T={T} />}
      </div>
    </div>
  );
}

function AIChatTab({ T }) {
  const [msgs, setMsgs] = useState([{ from: "ai", text: "Hi! Ask me anything, or use the tabs above for summaries, search, memory, and reminders." }]);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const scrollRef = useRef(null);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [msgs, thinking]);

  const ask = async () => {
    if (!text.trim()) return;
    const q = text.trim();
    setMsgs((m) => [...m, { from: "me", text: q }]);
    setText(""); setThinking(true);
    try { const { reply } = await api.askAI(q); setMsgs((m) => [...m, { from: "ai", text: reply }]); }
    catch (e) { setMsgs((m) => [...m, { from: "ai", text: "Error: " + e.message }]); }
    finally { setThinking(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {msgs.map((m, i) => (
          <div key={i} style={{ display: "flex", justifyContent: m.from === "me" ? "flex-end" : "flex-start", marginBottom: 10 }}>
            <div style={{ maxWidth: "80%", padding: "9px 13px", borderRadius: 14, background: m.from === "me" ? green : T.bg, color: m.from === "me" ? "#fff" : T.text }}>
              <p style={{ margin: 0, fontSize: 13 }}>{m.text}</p>
            </div>
          </div>
        ))}
        {thinking && <p style={{ fontSize: 12, color: T.textFaint }}>AI is thinking…</p>}
      </div>
      <div style={{ display: "flex", gap: 8, padding: 10, borderTop: `1px solid ${T.border}` }}>
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()}
          placeholder="Ask your AI assistant…" style={{ flex: 1, border: `1px solid ${T.border}`, borderRadius: 20, padding: "9px 14px", outline: "none", fontSize: 13.5, background: T.bg, color: T.text }} />
        <button onClick={ask} style={{ width: 38, height: 38, borderRadius: "50%", background: violet, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Send size={16} color="#fff" />
        </button>
      </div>
    </div>
  );
}

function AIDigestTab({ T }) {
  const [period, setPeriod] = useState("daily");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = async (p) => {
    setPeriod(p); setLoading(true);
    try { setData(p === "daily" ? await api.aiDailySummary() : await api.aiWeeklySummary()); }
    finally { setLoading(false); }
  };
  useEffect(() => { load("daily"); }, []);

  return (
    <div style={{ padding: 14, height: "100%", overflowY: "auto" }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button onClick={() => load("daily")} style={{ fontSize: 11.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, background: period === "daily" ? violet : T.bg, color: period === "daily" ? "#fff" : T.text }}>Daily</button>
        <button onClick={() => load("weekly")} style={{ fontSize: 11.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, background: period === "weekly" ? violet : T.bg, color: period === "weekly" ? "#fff" : T.text }}>Weekly</button>
      </div>
      {loading ? <p style={{ fontSize: 12.5, color: T.textFaint }}>Loading…</p> : data && (
        <>
          <p style={{ fontSize: 13, color: T.text, lineHeight: 1.6, marginBottom: 14 }}>{data.summary}</p>
          {data.chats?.map((c) => (
            <div key={c.chatId} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <span style={{ fontSize: 12.5, color: T.text }}>{c.label}</span>
              <span style={{ fontSize: 11.5, color: T.textMuted }}>{c.messageCount} messages</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function AISearchTab({ T, onOpenChat }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    if (!query.trim()) return;
    setLoading(true);
    try { setResult(await api.aiSearch(query.trim())); } finally { setLoading(false); }
  };

  return (
    <div style={{ padding: 14, height: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && run()}
          placeholder="Show Ravi's PDF, Find OTP messages…"
          style={{ flex: 1, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
        <button onClick={run} style={{ fontSize: 11.5, fontWeight: 700, padding: "0 14px", borderRadius: 10, background: violet, color: "#fff" }}>Search</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto" }}>
        {loading ? <p style={{ fontSize: 12.5, color: T.textFaint }}>Searching…</p> :
          result && (
            result.results.length === 0 ? <p style={{ fontSize: 12.5, color: T.textFaint }}>No results.</p> :
            result.results.map((m) => (
              <button key={m.id} onClick={() => onOpenChat?.(m.chatId)} style={{ width: "100%", textAlign: "left", padding: "9px 0", borderBottom: `1px solid ${T.border}` }}>
                <p style={{ margin: 0, fontSize: 11.5, fontWeight: 700, color: T.text }}>{m.chatLabel} <span style={{ fontWeight: 400, color: T.textFaint }}>· {m.senderName}</span></p>
                <p style={{ margin: 0, fontSize: 12, color: T.textMuted }}>{m.kind === "text" ? m.text : `[${m.kind}]`}</p>
              </button>
            ))
          )}
      </div>
    </div>
  );
}

function AIMemoryTab({ T }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(null);
  const [loading, setLoading] = useState(false);

  const ask = async () => {
    if (!question.trim()) return;
    setLoading(true);
    try { setAnswer(await api.aiMemory(question.trim())); } finally { setLoading(false); }
  };

  return (
    <div style={{ padding: 14, height: "100%", display: "flex", flexDirection: "column" }}>
      <p style={{ fontSize: 11.5, color: T.textFaint, marginBottom: 10 }}>Ask about anything from your chat history — "When is my interview?", "What did Ravi send yesterday?"</p>
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()}
          placeholder="Ask a question…" style={{ flex: 1, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
        <button onClick={ask} style={{ fontSize: 11.5, fontWeight: 700, padding: "0 14px", borderRadius: 10, background: violet, color: "#fff" }}>Ask</button>
      </div>
      {loading ? <p style={{ fontSize: 12.5, color: T.textFaint }}>Thinking…</p> :
        answer && (
          <div style={{ background: T.bg, borderRadius: 12, padding: 12 }}>
            <p style={{ fontSize: 13, color: T.text, lineHeight: 1.5, margin: 0 }}>{answer.answer}</p>
            {answer.sources?.length > 0 && <p style={{ fontSize: 10, color: T.textFaint, marginTop: 8 }}>Based on {answer.sources.length} message(s) from {[...new Set(answer.sources.map((s) => s.chatLabel))].join(", ")}</p>}
          </div>
        )}
    </div>
  );
}

function AIRemindersTab({ T }) {
  const [reminders, setReminders] = useState([]);
  const refresh = () => api.aiListReminders().then(setReminders).catch(() => {});
  useEffect(() => { refresh(); }, []);
  const dismiss = async (id) => { try { await api.aiDismissReminder(id); refresh(); } catch {} };

  return (
    <div style={{ padding: 14, height: "100%", overflowY: "auto" }}>
      {reminders.length === 0 ? (
        <p style={{ fontSize: 12.5, color: T.textFaint }}>No reminders yet — open a chat, tap the ✨ icon, and scan for reminders.</p>
      ) : reminders.map((r) => (
        <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
          <Clock size={16} color={violet} />
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: T.text, textTransform: "capitalize" }}>{r.type}: {r.title}</p>
            <p style={{ margin: 0, fontSize: 11, color: T.textFaint }}>{new Date(r.date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
          </div>
          <button onClick={() => dismiss(r.id)}><X size={14} color="#E0708A" /></button>
        </div>
      ))}
    </div>
  );
}

/* ================================================================
   V5 — COMMUNITIES
================================================================ */
function CommunitiesScreen({ T, onBack, onOpenCommunity }) {
  const [tab, setTab] = useState("mine");
  const [mine, setMine] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  const refresh = () => api.listCommunities().then(setMine).catch(() => {});
  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    if (tab !== "discover" || !query.trim()) { setResults(null); return; }
    const t = setTimeout(() => api.searchCommunitiesApi(query.trim()).then((r) => setResults(r?.results || [])).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [query, tab]);

  const create = async () => {
    if (!name.trim()) return;
    try {
      const c = await api.createCommunity({ name: name.trim(), isPublic: true });
      setName(""); setCreating(false); refresh();
      onOpenCommunity(c.id);
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <Layers size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Communities</p>
        <button onClick={() => setCreating((v) => !v)}><Plus size={19} color={T.textMuted} /></button>
      </div>

      {creating && (
        <div style={{ display: "flex", gap: 8, padding: 12, borderBottom: `1px solid ${T.border}` }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Community name"
            style={{ flex: 1, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
          <button onClick={create} style={{ fontSize: 12, fontWeight: 700, padding: "0 14px", borderRadius: 10, background: violet, color: "#fff" }}>Create</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}` }}>
        {[{ id: "mine", label: "My communities" }, { id: "discover", label: "Discover" }].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{ fontSize: 11.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, background: tab === t.id ? violet : T.bg, color: tab === t.id ? "#fff" : T.text }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "discover" && (
        <div style={{ padding: "8px 12px" }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search communities"
            style={{ width: "100%", fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto" }}>
        {(tab === "mine" ? mine : results || []).map((c) => (
          <button key={c.id} onClick={() => onOpenCommunity(c.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: `1px solid ${T.border}`, textAlign: "left" }}>
            <div style={{ width: 44, height: 44, borderRadius: 14, background: "rgba(124,111,224,.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Layers size={18} color={violet} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: T.text }}>{c.name}</p>
              <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>{c.memberCount || c.members?.length || 0} members</p>
            </div>
          </button>
        ))}
        {tab === "mine" && mine.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>You haven't joined any communities yet.</p>}
      </div>
    </div>
  );
}

function CommunityDetailScreen({ T, communityId, me, onBack, onOpenGroup }) {
  const [c, setC] = useState(null);
  const [tab, setTab] = useState("about");
  const refresh = () => api.getCommunity(communityId).then(setC).catch(() => {});
  useEffect(() => { refresh(); }, [communityId]);
  if (!c) return <div style={{ padding: 20 }}><p style={{ fontSize: 12.5, color: T.textFaint }}>Loading…</p></div>;

  const isAdmin = c.myRole === "owner" || c.myRole === "admin";
  const isMember = !!c.myRole;

  const join = async () => { try { await api.joinCommunity(communityId); refresh(); } catch {} };
  const leave = async () => { try { await api.leaveCommunity(communityId); onBack(); } catch {} };
  const approve = async (uid) => { try { await api.approveJoinRequest(communityId, uid); refresh(); } catch {} };
  const toggleAdmin = async (uid, makeAdmin) => { try { await api.setCommunityAdmin(communityId, uid, makeAdmin); refresh(); } catch {} };
  const remove = async (uid) => { try { await api.removeCommunityMember(communityId, uid); refresh(); } catch {} };
  const ban = async (uid) => { try { await api.banCommunityMember(communityId, uid); refresh(); } catch {} };
  const mute = async () => { try { await api.muteCommunity(communityId); refresh(); } catch {} };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>{c.name}</p>
        {isMember && <button onClick={mute}><Bell size={17} color={c.mutedBy?.includes(me.id) ? T.textFaint : T.textMuted} /></button>}
      </div>

      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}` }}>
        {["about", "members", ...(isAdmin ? ["requests"] : [])].map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ fontSize: 11, fontWeight: 700, padding: "6px 11px", borderRadius: 999, textTransform: "capitalize", background: tab === t ? violet : T.bg, color: tab === t ? "#fff" : T.text }}>{t}</button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {tab === "about" && (
          <>
            <p style={{ fontSize: 12.5, color: T.text, marginBottom: 14 }}>{c.description || "No description yet."}</p>
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 6 }}>GROUPS</p>
            {(c.groups || []).map((g) => (
              <button key={g.id} onClick={() => onOpenGroup(g.id)} style={{ width: "100%", display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 12.5, color: T.text }}>{g.name}</span>
                <span style={{ fontSize: 11, color: T.textFaint }}>{g.memberCount}</span>
              </button>
            ))}
            {!isMember && <button onClick={join} style={{ width: "100%", marginTop: 16, background: brandGradient, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5 }}>{c.isPublic ? "Join community" : "Request to join"}</button>}
            {isMember && c.myRole !== "owner" && <button onClick={leave} style={{ width: "100%", marginTop: 16, color: "#E0708A", fontWeight: 700, fontSize: 13 }}>Leave community</button>}
          </>
        )}
        {tab === "members" && (c.members || []).map((m) => (
          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
            <Avatar name={m.name} size={36} color={m.avatarColor} />
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontSize: 13, color: T.text }}>{m.name}</p>
              <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint, textTransform: "capitalize" }}>{m.role}</p>
            </div>
            {isAdmin && m.role === "member" && c.myRole === "owner" && <button onClick={() => toggleAdmin(m.id, true)} style={{ fontSize: 10.5, fontWeight: 700, color: violet }}>Make admin</button>}
            {isAdmin && m.role !== "owner" && (
              <>
                <button onClick={() => remove(m.id)} style={{ fontSize: 10.5, fontWeight: 700, color: T.textMuted, marginLeft: 8 }}>Remove</button>
                <button onClick={() => ban(m.id)} style={{ fontSize: 10.5, fontWeight: 700, color: "#E0708A", marginLeft: 8 }}>Ban</button>
              </>
            )}
          </div>
        ))}
        {tab === "requests" && (
          (c.joinRequests || []).length === 0 ? <p style={{ fontSize: 12.5, color: T.textFaint }}>No pending requests.</p> :
          c.joinRequests.map((uid) => (
            <div key={uid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
              <p style={{ flex: 1, fontSize: 12.5, color: T.text }}>User {uid.slice(-4)}</p>
              <button onClick={() => approve(uid)} style={{ fontSize: 11, fontWeight: 700, color: green }}>Approve</button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ================================================================
   V5 — CHANNELS
================================================================ */
function ChannelsScreen({ T, onBack, onOpenChannel }) {
  const [tab, setTab] = useState("mine");
  const [mine, setMine] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  const refresh = () => api.listChannels().then(setMine).catch(() => {});
  useEffect(() => { refresh(); }, []);
  useEffect(() => {
    if (tab !== "discover" || !query.trim()) { setResults(null); return; }
    const t = setTimeout(() => api.searchChannelsApi(query.trim()).then((r) => setResults(r?.results || [])).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [query, tab]);

  const create = async () => {
    if (!name.trim()) return;
    try {
      const c = await api.createChannel({ name: name.trim(), isPublic: true });
      setName(""); setCreating(false); refresh();
      onOpenChannel(c.id);
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <Megaphone size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Channels</p>
        <button onClick={() => setCreating((v) => !v)}><Plus size={19} color={T.textMuted} /></button>
      </div>
      {creating && (
        <div style={{ display: "flex", gap: 8, padding: 12, borderBottom: `1px solid ${T.border}` }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Channel name"
            style={{ flex: 1, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
          <button onClick={create} style={{ fontSize: 12, fontWeight: 700, padding: "0 14px", borderRadius: 10, background: violet, color: "#fff" }}>Create</button>
        </div>
      )}
      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}` }}>
        {[{ id: "mine", label: "Following" }, { id: "discover", label: "Discover" }].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{ fontSize: 11.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, background: tab === t.id ? violet : T.bg, color: tab === t.id ? "#fff" : T.text }}>{t.label}</button>
        ))}
      </div>
      {tab === "discover" && (
        <div style={{ padding: "8px 12px" }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search channels"
            style={{ width: "100%", fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
        </div>
      )}
      <div style={{ flex: 1, overflowY: "auto" }}>
        {(tab === "mine" ? mine : results || []).map((c) => (
          <button key={c.id} onClick={() => onOpenChannel(c.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: `1px solid ${T.border}`, textAlign: "left" }}>
            <div style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(37,211,102,.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Megaphone size={18} color={green} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: T.text, display: "flex", alignItems: "center", gap: 4 }}>{c.name}</p>
              <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>{c.subscriberCount ?? c.subscribers?.length ?? 0} followers</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function ChannelDetailScreen({ T, channelId, me, onBack }) {
  const [c, setC] = useState(null);
  const [posts, setPosts] = useState([]);
  const [text, setText] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [analytics, setAnalytics] = useState(null);
  const [showAnalytics, setShowAnalytics] = useState(false);

  const refresh = async () => {
    try {
      const detail = await api.getChannel(channelId);
      setC(detail);
      setPosts(await api.listChannelPosts(channelId));
    } catch {}
  };
  useEffect(() => { refresh(); }, [channelId]);

  if (!c) return <div style={{ padding: 20 }}><p style={{ fontSize: 12.5, color: T.textFaint }}>Loading…</p></div>;
  const isAdmin = c.myRole === "owner" || c.myRole === "admin";
  const isFollowing = !!c.myRole;

  const toggleFollow = async () => {
    try { isFollowing ? await api.unfollowChannel(channelId) : await api.followChannel(channelId); refresh(); }
    catch {}
  };
  const post = async () => {
    if (!text.trim()) return;
    try {
      await api.createChannelPost(channelId, { kind: "text", text: text.trim() });
      setText(""); setComposerOpen(false); refresh();
    } catch {}
  };
  const react = async (postId) => { try { await api.reactToPost(postId, "❤️"); refresh(); } catch {} };
  const loadAnalytics = async () => { try { setAnalytics(await api.channelAnalytics(channelId)); setShowAnalytics(true); } catch {} };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>{c.name}</p>
        {isAdmin && <button onClick={loadAnalytics}><BarChart2 size={17} color={T.textMuted} /></button>}
        <button onClick={toggleFollow} style={{ fontSize: 11, fontWeight: 700, padding: "5px 11px", borderRadius: 999, background: isFollowing ? T.bg : green, color: isFollowing ? T.text : "#fff", marginLeft: 8 }}>
          {isFollowing ? "Following" : "Follow"}
        </button>
      </div>

      {showAnalytics && analytics && (
        <div style={{ padding: 12, borderBottom: `1px solid ${T.border}`, display: "flex", gap: 14 }}>
          <div><p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: T.text }}>{analytics.followerCount}</p><p style={{ margin: 0, fontSize: 10, color: T.textFaint }}>Followers</p></div>
          <div><p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: T.text }}>{analytics.totalViews}</p><p style={{ margin: 0, fontSize: 10, color: T.textFaint }}>Post views</p></div>
          <div><p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: T.text }}>{analytics.totalReactions}</p><p style={{ margin: 0, fontSize: 10, color: T.textFaint }}>Reactions</p></div>
        </div>
      )}

      {isAdmin && (
        <div style={{ padding: 10, borderBottom: `1px solid ${T.border}` }}>
          {composerOpen ? (
            <>
              <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a post…" rows={3}
                style={{ width: "100%", fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text, resize: "none" }} />
              <button onClick={post} style={{ marginTop: 6, fontSize: 11.5, fontWeight: 700, padding: "6px 14px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Post</button>
            </>
          ) : (
            <button onClick={() => setComposerOpen(true)} style={{ fontSize: 12, fontWeight: 700, color: violet }}>+ New post</button>
          )}
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {posts.map((p) => (
          <div key={p.id} onLoad={() => api.viewPost(p.id)} style={{ background: T.bg, borderRadius: 14, padding: 12, marginBottom: 10 }}>
            <p style={{ fontSize: 13, color: T.text, margin: 0, marginBottom: 8 }}>{p.text}</p>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button onClick={() => react(p.id)} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11.5, color: T.textMuted }}>
                <Heart size={13} color="#E0708A" /> {Object.keys(p.reactions || {}).length}
              </button>
              <span style={{ fontSize: 11, color: T.textFaint, display: "flex", alignItems: "center", gap: 3 }}><Eye size={12} /> {p.viewedBy?.length || 0}</span>
              <span style={{ fontSize: 11, color: T.textFaint, display: "flex", alignItems: "center", gap: 3 }}><MessageSquare size={12} /> {p.commentCount || 0}</span>
            </div>
          </div>
        ))}
        {posts.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No posts yet.</p>}
      </div>
    </div>
  );
}

/* ================================================================
   V5 — BUSINESS
================================================================ */
function BusinessHubScreen({ T, onBack, onOpenDashboard, onOpenProfile }) {
  const [mine, setMine] = useState(undefined);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");

  useEffect(() => { api.getMyBusiness().then(setMine).catch(() => {}); }, []);
  useEffect(() => {
    if (!query.trim()) { setResults(null); return; }
    const t = setTimeout(() => api.searchBusinessesApi(query.trim()).then((r) => setResults(r?.results || [])).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [query]);

  const create = async () => {
    if (!name.trim()) return;
    try {
      const b = await api.createBusiness({ name: name.trim(), category });
      setMine(b); setCreating(false);
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <Store size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Business</p>
      </div>

      <div style={{ padding: 14 }}>
        {mine === undefined ? (
          <p style={{ fontSize: 12.5, color: T.textFaint }}>Loading…</p>
        ) : mine ? (
          <button onClick={() => onOpenDashboard(mine.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, background: T.bg }}>
            <Building2 size={22} color={violet} />
            <div style={{ flex: 1, textAlign: "left" }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: T.text }}>{mine.name}</p>
              <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>Open your business dashboard</p>
            </div>
            <ChevronRight size={16} color={T.textFaint} />
          </button>
        ) : creating ? (
          <>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Business name"
              style={{ width: "100%", marginBottom: 8, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category (e.g. Restaurant)"
              style={{ width: "100%", marginBottom: 10, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
            <button onClick={create} style={{ width: "100%", background: brandGradient, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5 }}>Create business account</button>
          </>
        ) : (
          <button onClick={() => setCreating(true)} style={{ width: "100%", background: violet, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5 }}>
            Convert to business account
          </button>
        )}
      </div>

      <div style={{ padding: "0 14px" }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search businesses"
          style={{ width: "100%", fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
      </div>
      <div style={{ flex: 1, overflowY: "auto" }}>
        {(results || []).map((b) => (
          <button key={b.id} onClick={() => onOpenProfile(b.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", textAlign: "left" }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: "rgba(217,164,65,.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Store size={17} color="#D9A441" />
            </div>
            <div>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: T.text, display: "flex", alignItems: "center", gap: 4 }}>
                {b.name} {b.verified && <BadgeCheck size={12} color={green} />}
              </p>
              <p style={{ margin: 0, fontSize: 11, color: T.textMuted }}>{b.category}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function BusinessProfileScreen({ T, businessId, onBack, onOpenChat }) {
  const [b, setB] = useState(null);
  const [products, setProducts] = useState([]);
  useEffect(() => {
    api.getBusiness(businessId).then(setB).catch(() => {});
    api.listProducts(businessId).then((r) => setProducts(r.results || r)).catch(() => {});
  }, [businessId]);
  if (!b) return null;

  const contact = async () => {
    try {
      const { chatId } = await api.startBusinessChat(businessId);
      onOpenChat(chatId);
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>{b.name}</p>
        {b.verification?.status === "approved" && <BadgeCheck size={14} color={green} />}
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        <p style={{ fontSize: 11, fontWeight: 700, color: violet, marginBottom: 4 }}>{b.category}</p>
        <p style={{ fontSize: 12.5, color: T.text, marginBottom: 12 }}>{b.description}</p>
        {b.address && <p style={{ fontSize: 11.5, color: T.textMuted, marginBottom: 4 }}>📍 {b.address}</p>}
        {b.phone && <p style={{ fontSize: 11.5, color: T.textMuted, marginBottom: 4 }}>📞 {b.phone}</p>}
        {b.website && <p style={{ fontSize: 11.5, color: T.textMuted, marginBottom: 12 }}>🌐 {b.website}</p>}

        <button onClick={contact} style={{ width: "100%", background: brandGradient, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13, marginBottom: 16 }}>
          Contact business
        </button>

        <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>CATALOG</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {products.map((p) => (
            <div key={p.id} style={{ background: T.bg, borderRadius: 12, padding: 10 }}>
              <div style={{ height: 60, borderRadius: 8, background: "rgba(217,164,65,.12)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 6 }}>
                <ShoppingBag size={18} color="#D9A441" />
              </div>
              <p style={{ margin: 0, fontSize: 11.5, fontWeight: 600, color: T.text }}>{p.name}</p>
              <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: green }}>₹{p.price}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function BusinessDashboardScreen({ T, businessId, onBack }) {
  const [tab, setTab] = useState("profile");
  const [b, setB] = useState(null);
  const [products, setProducts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [newProduct, setNewProduct] = useState({ name: "", price: "", category: "" });

  const refresh = async () => {
    try {
      const biz = await api.getBusiness(businessId); setB(biz);
      setProducts((await api.listProducts(businessId))?.results || []);
      setConversations(await api.listConversations(businessId));
    } catch {}
  };
  useEffect(() => { refresh(); }, [businessId]);
  if (!b) return null;

  const addProduct = async () => {
    if (!newProduct.name || !newProduct.price) return;
    try {
      await api.addProduct(businessId, { ...newProduct, price: Number(newProduct.price) });
      setNewProduct({ name: "", price: "", category: "" });
      refresh();
    } catch {}
  };
  const requestVerify = async () => { try { await api.requestVerification(businessId); refresh(); } catch {} };
  const setStatus = async (convId, status) => { try { await api.setConversationStatus(businessId, convId, status); refresh(); } catch {} };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>{b.name} — Dashboard</p>
      </div>
      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}`, overflowX: "auto" }}>
        {["profile", "catalog", "customers", "payments"].map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ fontSize: 11, fontWeight: 700, padding: "6px 11px", borderRadius: 999, textTransform: "capitalize", background: tab === t ? violet : T.bg, color: tab === t ? "#fff" : T.text, whiteSpace: "nowrap" }}>{t}</button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {tab === "profile" && (
          <>
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 6 }}>VERIFICATION</p>
            <p style={{ fontSize: 12.5, color: T.text, marginBottom: 8, textTransform: "capitalize" }}>Status: {b.verification?.status || "none"}</p>
            {(b.verification?.status || "none") === "none" && <button onClick={requestVerify} style={{ fontSize: 11.5, fontWeight: 700, color: violet, marginBottom: 16 }}>Request verification</button>}
          </>
        )}
        {tab === "catalog" && (
          <>
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              <input value={newProduct.name} onChange={(e) => setNewProduct((p) => ({ ...p, name: e.target.value }))} placeholder="Product name"
                style={{ flex: 1, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
              <input value={newProduct.price} onChange={(e) => setNewProduct((p) => ({ ...p, price: e.target.value }))} placeholder="₹" type="number"
                style={{ width: 70, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
              <button onClick={addProduct} style={{ fontSize: 11, fontWeight: 700, padding: "0 12px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Add</button>
            </div>
            {products.map((p) => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0, fontSize: 13, color: T.text }}>{p.name}</p>
                  <p style={{ margin: 0, fontSize: 11, color: green, fontWeight: 700 }}>₹{p.price}</p>
                </div>
                <button onClick={async () => { try { await api.deleteProduct(p.id); refresh(); } catch {} }}><Trash2 size={14} color="#E0708A" /></button>
              </div>
            ))}
          </>
        )}
        {tab === "customers" && (
          conversations.length === 0 ? <p style={{ fontSize: 12.5, color: T.textFaint }}>No customer conversations yet.</p> :
          conversations.map((conv) => (
            <div key={conv.id} style={{ padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.text }}>{conv.customerName || `Customer ${conv.customerUserId?.slice(-4)}`}</p>
                <span style={{ fontSize: 10, fontWeight: 700, textTransform: "capitalize", color: conv.status === "open" ? green : conv.status === "pending" ? "#D9A441" : T.textFaint }}>{conv.status}</span>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {["open", "pending", "resolved"].map((s) => (
                  <button key={s} onClick={() => setStatus(conv.id, s)} style={{ fontSize: 10, fontWeight: 700, padding: "4px 9px", borderRadius: 999, background: conv.status === s ? violet : T.bg, color: conv.status === s ? "#fff" : T.text, textTransform: "capitalize" }}>{s}</button>
                ))}
              </div>
            </div>
          ))
        )}
        {tab === "payments" && <BusinessPaymentsPanel T={T} businessId={businessId} />}
      </div>
    </div>
  );
}

/* ================================================================
   V5 — EVENTS
================================================================ */
function EventsScreen({ T, onBack }) {
  const [events, setEvents] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: "", date: "", startTime: "", location: "", isOnline: false });

  const refresh = () => api.listEvents().then(setEvents).catch(() => {});
  useEffect(() => {
    refresh();
    return subscribeCollection(["events"], () => refresh());
  }, []);

  const create = async () => {
    if (!form.title.trim() || !form.date) return;
    try {
      await api.createEvent(form);
      setForm({ title: "", date: "", startTime: "", location: "", isOnline: false });
      setCreating(false); refresh();
    } catch {}
  };
  const rsvp = async (id, response) => { try { await api.rsvpEvent(id, response); refresh(); } catch {} };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <CalendarDays size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Events</p>
        <button onClick={() => setCreating((v) => !v)}><Plus size={19} color={T.textMuted} /></button>
      </div>

      {creating && (
        <div style={{ padding: 12, borderBottom: `1px solid ${T.border}` }}>
          <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Event title"
            style={{ width: "100%", marginBottom: 6, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              style={{ flex: 1, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
            <input type="time" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
              style={{ flex: 1, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
          </div>
          <input value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} placeholder="Location (or leave blank if online)"
            style={{ width: "100%", marginBottom: 8, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
          <button onClick={create} style={{ fontSize: 12, fontWeight: 700, padding: "8px 16px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Create event</button>
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {events.map((e) => (
          <div key={e.id} style={{ background: T.bg, borderRadius: 14, padding: 12, marginBottom: 10 }}>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: T.text }}>{e.title}</p>
            <p style={{ margin: "2px 0 8px", fontSize: 11.5, color: T.textMuted }}>{e.date} {e.startTime && `· ${e.startTime}`} {e.location && `· ${e.location}`}</p>
            <div style={{ display: "flex", gap: 6 }}>
              {["accept", "maybe", "decline"].map((r) => (
                <button key={r} onClick={() => rsvp(e.id, r)} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 11px", borderRadius: 999, textTransform: "capitalize", background: e.myResponse === r ? green : T.card, color: e.myResponse === r ? "#fff" : T.text }}>{r}</button>
              ))}
            </div>
          </div>
        ))}
        {events.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No events yet.</p>}
      </div>
    </div>
  );
}

/* ================================================================
   V5 — NOTIFICATIONS
================================================================ */
function NotificationsScreen({ T, onBack }) {
  const [list, setList] = useState([]);
  const refresh = () => api.listNotifications().then(setList).catch(() => {});
  useEffect(() => {
    refresh();
    const socket = getSocket();
    const onNotif = (n) => setList((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
    socket?.on("notification:new", onNotif);
    const unsubDb = subscribeCollection(["notifications"], () => refresh());
    return () => { socket?.off("notification:new", onNotif); unsubDb(); };
  }, []);
  const markAll = async () => { try { await api.markAllNotificationsRead(); refresh(); } catch {} };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Notifications</p>
        <button onClick={markAll} style={{ fontSize: 11, fontWeight: 700, color: violet }}>Mark all read</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto" }}>
        {list.map((n) => (
          <button key={n.id} onClick={() => api.markNotificationRead(n.id).then(refresh).catch(() => {})} style={{ width: "100%", display: "flex", gap: 10, padding: "12px 16px", borderBottom: `1px solid ${T.border}`, background: n.read ? "transparent" : (T.bg), textAlign: "left" }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: n.read ? "transparent" : green, marginTop: 5, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.text }}>{n.title}</p>
              <p style={{ margin: 0, fontSize: 11.5, color: T.textMuted }}>{n.body}</p>
              <p style={{ margin: "2px 0 0", fontSize: 10, color: T.textFaint }}>{new Date(n.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
            </div>
          </button>
        ))}
        {list.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No notifications yet.</p>}
      </div>
    </div>
  );
}

/* ================================================================
   V5 — GLOBAL SEARCH
================================================================ */
function GlobalSearchScreen({ T, onBack, onOpenCommunity, onOpenChannel, onOpenBusiness }) {
  const [q, setQ] = useState("");
  const [r, setR] = useState(null);
  useEffect(() => {
    if (!q.trim()) { setR(null); return; }
    const t = setTimeout(() => api.globalSearch(q.trim()).then(setR).catch(() => setR(null)), 250);
    return () => clearTimeout(t);
  }, [q]);

  const Section = ({ title, items, onClick, render }) => items?.length > 0 && (
    <>
      <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, margin: "14px 0 6px" }}>{title.toUpperCase()}</p>
      {items.map((item) => (
        <button key={item.id} onClick={() => onClick(item.id)} style={{ width: "100%", textAlign: "left", padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
          {render(item)}
        </button>
      ))}
    </>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search everything…"
          style={{ flex: 1, fontSize: 13.5, border: "none", outline: "none", background: "transparent", color: T.text }} />
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "0 16px" }}>
        {r && (
          <>
            <Section title="Communities" items={r.communities?.results} onClick={onOpenCommunity} render={(c) => <span style={{ fontSize: 12.5, color: T.text }}>{c.name}</span>} />
            <Section title="Channels" items={r.channels?.results} onClick={onOpenChannel} render={(c) => <span style={{ fontSize: 12.5, color: T.text }}>{c.name}</span>} />
            <Section title="Businesses" items={r.businesses?.results} onClick={onOpenBusiness} render={(b) => <span style={{ fontSize: 12.5, color: T.text }}>{b.name}</span>} />
            <Section title="Users" items={r.users} onClick={() => {}} render={(u) => <span style={{ fontSize: 12.5, color: T.text }}>{u.name}</span>} />
            {!r.communities?.results?.length && !r.channels?.results?.length && !r.businesses?.results?.length && !r.users?.length && q.trim() && (
              <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No results.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ================================================================
   V6 — PAYMENTS
================================================================ */
const gold = "#D9A441";

function TestModeBadge({ T, info }) {
  if (!info?.testMode) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 12px", background: "rgba(217,164,65,.12)", borderBottom: `1px solid ${T.border}` }}>
      <AlertTriangle size={12} color={gold} />
      <span style={{ fontSize: 10.5, fontWeight: 700, color: gold }}>
        TEST MODE — no real money moves. Provider: {info.provider}
      </span>
    </div>
  );
}

function StatusPill({ status }) {
  const map = {
    pending: ["#8696A0", "rgba(134,150,160,.15)"], processing: [violet, "rgba(124,111,224,.15)"],
    successful: [green, "rgba(37,211,102,.15)"], failed: ["#E0708A", "rgba(224,112,138,.15)"],
    cancelled: ["#8696A0", "rgba(134,150,160,.15)"], refunded: [gold, "rgba(217,164,65,.15)"],
    paid: [green, "rgba(37,211,102,.15)"], expired: ["#8696A0", "rgba(134,150,160,.15)"],
    rejected: ["#E0708A", "rgba(224,112,138,.15)"],
  };
  const [color, bg] = map[status] || map.pending;
  return <span style={{ fontSize: 9.5, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: bg, color, textTransform: "capitalize" }}>{status}</span>;
}

function PaymentsHomeScreen({ T, onBack, onNav }) {
  const [info, setInfo] = useState(null);
  const [recent, setRecent] = useState([]);
  useEffect(() => {
    api.paymentProviderInfo().then(setInfo).catch(() => {});
    api.listTransactions({ limit: 8 }).then((r) => setRecent(r.results || [])).catch(() => {});
  }, []);

  const actions = [
    { icon: ArrowUpRight, label: "Send", screen: "sendMoney" },
    { icon: ArrowDownLeft, label: "Receive", screen: "receiveMoney" },
    { icon: ScanLine, label: "Scan QR", screen: "scanQR" },
    { icon: Users2, label: "Split bill", screen: "splitBills" },
    { icon: Receipt, label: "Requests", screen: "paymentRequests" },
    { icon: History, label: "History", screen: "transactionHistory" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <Wallet size={16} color={gold} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Payments</p>
      </div>
      <TestModeBadge T={T} info={info} />

      <div style={{ padding: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
          {actions.map((a) => (
            <button key={a.label} onClick={() => onNav(a.screen)} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "14px 4px", borderRadius: 14, background: T.bg }}>
              <a.icon size={20} color={gold} />
              <span style={{ fontSize: 10.5, fontWeight: 600, color: T.text }}>{a.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "0 16px" }}>
        <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>RECENT ACTIVITY</p>
        {recent.map((t) => (
          <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
            <div style={{ width: 34, height: 34, borderRadius: "50%", background: t.type === "send" ? "rgba(224,112,138,.12)" : "rgba(37,211,102,.12)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {t.type === "send" ? <ArrowUpRight size={15} color="#E0708A" /> : <ArrowDownLeft size={15} color={green} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 12.5, color: T.text }}>{t.note || t.type}</p>
              <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>{new Date(t.createdAt).toLocaleDateString()}</p>
            </div>
            <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>₹{t.amount}</span>
            <StatusPill status={t.status} />
          </div>
        ))}
        {recent.length === 0 && <p style={{ textAlign: "center", marginTop: 20, fontSize: 12, color: T.textFaint }}>No transactions yet.</p>}
      </div>
    </div>
  );
}

/* ---------------- Send Money (select -> amount -> review -> processing -> result) ---------------- */
function SendMoneyScreen({ T, onBack, prefill }) {
  const [step, setStep] = useState(prefill?.userId ? "amount" : "recipient");
  const [users, setUsers] = useState([]);
  const [recipient, setRecipient] = useState(prefill?.userId ? { id: prefill.userId, name: prefill.name } : null);
  const [amount, setAmount] = useState(prefill?.amount ? String(prefill.amount) : "");
  const [note, setNote] = useState(prefill?.note || "");
  const [simulateOutcome, setSimulateOutcome] = useState("success");
  const [txn, setTxn] = useState(null);
  const [error, setError] = useState("");
  const idemRef = useRef(safeRandomUUID());

  useEffect(() => { if (step === "recipient") api.listUsers().then(setUsers).catch(() => {}); }, [step]);

  const send = async () => {
    setStep("processing"); setError("");
    try {
      const { transaction } = prefill?.requestId
        ? await api.payPaymentRequest(prefill.requestId, { idempotencyKey: idemRef.current, simulateOutcome })
        : await api.sendMoney({ receiverId: recipient.id, amount: Number(amount), note, idempotencyKey: idemRef.current, simulateOutcome });
      setTxn(transaction);
      poll(transaction.id);
    } catch (e) { setError(e.message); setStep("failed"); }
  };

  const poll = (transactionId) => {
    const interval = setInterval(async () => {
      const t = await api.getPaymentStatus(transactionId).catch(() => null);
      if (!t) return;
      if (t.status === "successful") { clearInterval(interval); setTxn(t); setStep("success"); }
      else if (["failed", "cancelled"].includes(t.status)) { clearInterval(interval); setTxn(t); setStep("failed"); }
    }, 1000);
    setTimeout(() => clearInterval(interval), 30000); // safety timeout
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Send money</p>
      </div>

      {step === "recipient" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          {users.map((u) => (
            <button key={u.id} onClick={() => { setRecipient(u); setStep("amount"); }} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", textAlign: "left" }}>
              <Avatar name={u.name} size={38} color={u.avatarColor} />
              <span style={{ fontSize: 13, color: T.text }}>{u.name}</span>
            </button>
          ))}
        </div>
      )}

      {step === "amount" && recipient && (
        <div style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 20 }}>
            <Avatar name={recipient.name} size={34} />
            <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>To {recipient.name}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 4, marginBottom: 20 }}>
            <span style={{ fontSize: 28, fontWeight: 700, color: T.text }}>₹</span>
            <input autoFocus type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0"
              style={{ fontSize: 34, fontWeight: 700, border: "none", outline: "none", background: "transparent", color: T.text, width: 160 }} />
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)"
            style={{ width: "100%", fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, marginBottom: 16, background: T.bg, color: T.text }} />
          <button onClick={() => setStep("review")} disabled={!amount || Number(amount) <= 0}
            style={{ width: "100%", background: Number(amount) > 0 ? green : T.border, color: "#fff", borderRadius: 12, padding: 13, fontWeight: 700, fontSize: 14 }}>
            Review
          </button>
        </div>
      )}

      {step === "review" && (
        <div style={{ padding: 20 }}>
          <div style={{ background: T.bg, borderRadius: 16, padding: 18, marginBottom: 16, textAlign: "center" }}>
            <p style={{ fontSize: 11, color: T.textMuted, margin: 0 }}>Sending to</p>
            <p style={{ fontSize: 16, fontWeight: 700, color: T.text, margin: "4px 0 12px" }}>{recipient.name}</p>
            <p style={{ fontSize: 30, fontWeight: 700, color: T.text, margin: 0 }}>₹{amount}</p>
            {note && <p style={{ fontSize: 12, color: T.textMuted, marginTop: 6 }}>"{note}"</p>}
          </div>

          <p style={{ fontSize: 10.5, fontWeight: 700, color: T.textFaint, marginBottom: 6 }}>TEST MODE — SIMULATE OUTCOME</p>
          <div style={{ display: "flex", gap: 6, marginBottom: 20, flexWrap: "wrap" }}>
            {["success", "failure", "cancelled", "pending"].map((o) => (
              <button key={o} onClick={() => setSimulateOutcome(o)} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 10px", borderRadius: 999, textTransform: "capitalize", background: simulateOutcome === o ? violet : T.bg, color: simulateOutcome === o ? "#fff" : T.text }}>{o}</button>
            ))}
          </div>

          <button onClick={send} style={{ width: "100%", background: brandGradient, color: "#fff", borderRadius: 12, padding: 13, fontWeight: 700, fontSize: 14 }}>
            Confirm & Pay
          </button>
        </div>
      )}

      {step === "processing" && (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14 }}>
          <Loader2 size={40} color={violet} className="spin" style={{ animation: "spin 1s linear infinite" }} />
          <p style={{ fontSize: 13, color: T.textMuted }}>Processing payment…</p>
          <style>{"@keyframes spin { to { transform: rotate(360deg); } }"}</style>
        </div>
      )}

      {step === "success" && (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 20 }}>
          <CheckCircle2 size={56} color={green} />
          <p style={{ fontSize: 18, fontWeight: 700, color: T.text }}>Payment successful</p>
          <p style={{ fontSize: 24, fontWeight: 700, color: T.text }}>₹{txn?.amount}</p>
          <p style={{ fontSize: 12, color: T.textFaint }}>to {recipient?.name}</p>
          <button onClick={onBack} style={{ marginTop: 16, background: brandGradient, color: "#fff", borderRadius: 12, padding: "10px 24px", fontWeight: 700, fontSize: 13 }}>Done</button>
        </div>
      )}

      {step === "failed" && (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 20 }}>
          <XCircle size={56} color="#E0708A" />
          <p style={{ fontSize: 18, fontWeight: 700, color: T.text }}>Payment {txn?.status || "failed"}</p>
          {error && <p style={{ fontSize: 12, color: T.textFaint }}>{error}</p>}
          <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <button onClick={() => setStep("review")} style={{ background: violet, color: "#fff", borderRadius: 12, padding: "10px 20px", fontWeight: 700, fontSize: 13 }}>Try again</button>
            <button onClick={onBack} style={{ background: T.bg, color: T.text, borderRadius: 12, padding: "10px 20px", fontWeight: 700, fontSize: 13 }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Receive Money / My QR ---------------- */
function ReceiveMoneyScreen({ T, onBack }) {
  const [qr, setQr] = useState(null);
  const [canvasDataUrl, setCanvasDataUrl] = useState(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const loadPersonal = async () => {
    try {
      const r = await api.getMyQR();
      setQr(r);
      setCanvasDataUrl(await QRCode.toDataURL(r.payload, { width: 220, margin: 1 }));
    } catch {}
  };
  useEffect(() => { loadPersonal(); }, []);

  const generateWithAmount = async () => {
    try {
      const r = await api.getRequestQR(amount || null, note);
      setQr(r);
      setCanvasDataUrl(await QRCode.toDataURL(r.payload, { width: 220, margin: 1 }));
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Receive money</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 20, display: "flex", flexDirection: "column", alignItems: "center" }}>
        {canvasDataUrl && (
          <div style={{ background: "#fff", padding: 16, borderRadius: 20, marginBottom: 14 }}>
            <img src={canvasDataUrl} alt="Payment QR" width={220} height={220} />
          </div>
        )}
        <p style={{ fontSize: 14, fontWeight: 700, color: T.text }}>{qr?.displayName}</p>
        <p style={{ fontSize: 11, color: T.textFaint, marginBottom: 20 }}>Scan to pay {amount ? `₹${amount}` : "any amount"}</p>

        <div style={{ width: "100%", maxWidth: 280 }}>
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Set a fixed amount (optional)"
            style={{ width: "100%", fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, marginBottom: 8, background: T.bg, color: T.text }} />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)"
            style={{ width: "100%", fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, marginBottom: 10, background: T.bg, color: T.text }} />
          <button onClick={generateWithAmount} style={{ width: "100%", background: gold, color: "#fff", borderRadius: 10, padding: 10, fontWeight: 700, fontSize: 12.5 }}>
            Update QR
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Scan QR ---------------- */
function ScanQRScreen({ T, onBack, onResolved }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [scanning, setScanning] = useState(true);

  useEffect(() => {
    let stream;
    let raf;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const tick = () => {
          if (!scanning || !videoRef.current || videoRef.current.readyState !== videoRef.current.HAVE_ENOUGH_DATA) {
            raf = requestAnimationFrame(tick); return;
          }
          const canvas = canvasRef.current;
          canvas.width = videoRef.current.videoWidth; canvas.height = videoRef.current.videoHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code) { setScanning(false); handleDecoded(code.data); }
          else raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setError("Camera access unavailable — use manual entry below.");
      }
    })();
    return () => { stream?.getTracks().forEach((t) => t.stop()); cancelAnimationFrame(raf); };
  }, []);

  const handleDecoded = async (payload) => {
    try {
      const resolved = await api.decodeQR(payload);
      onResolved(resolved);
    } catch (e) {
      setError(e.message);
      setTimeout(() => setScanning(true), 1500);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "#000" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px" }}>
        <button onClick={onBack}><ChevronLeft size={20} color="#fff" /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: "#fff" }}>Scan QR</p>
      </div>
      <div style={{ flex: 1, position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        <canvas ref={canvasRef} style={{ display: "none" }} />
        <div style={{ position: "absolute", width: 220, height: 220, border: "3px solid #fff", borderRadius: 16 }} />
      </div>
      {error && <p style={{ color: "#E0708A", fontSize: 12, textAlign: "center", padding: 10 }}>{error}</p>}
      <div style={{ padding: 14, display: "flex", gap: 8 }}>
        <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or paste QR payload manually"
          style={{ flex: 1, fontSize: 12, border: "1px solid #333", borderRadius: 10, padding: 9, background: "#111", color: "#fff" }} />
        <button onClick={() => handleDecoded(manual)} style={{ fontSize: 11.5, fontWeight: 700, padding: "0 14px", borderRadius: 10, background: brandGradient, color: "#fff" }}>Go</button>
      </div>
    </div>
  );
}

/* ---------------- Transaction History / Detail ---------------- */
function TransactionHistoryScreen({ T, onBack, onOpenDetail }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");

  const refresh = () => api.listTransactions({ status, q }).then((r) => setItems(r.results || [])).catch(() => {});
  useEffect(() => { refresh(); }, [status]);
  useEffect(() => { const t = setTimeout(refresh, 300); return () => clearTimeout(t); }, [q]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Transaction history</p>
      </div>
      <div style={{ padding: "10px 14px" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by note or reference"
          style={{ width: "100%", fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text, marginBottom: 8 }} />
        <div style={{ display: "flex", gap: 6, overflowX: "auto" }}>
          {["", "pending", "processing", "successful", "failed", "refunded"].map((s) => (
            <button key={s} onClick={() => setStatus(s)} style={{ fontSize: 10.5, fontWeight: 700, padding: "5px 10px", borderRadius: 999, whiteSpace: "nowrap", textTransform: "capitalize", background: status === s ? violet : T.bg, color: status === s ? "#fff" : T.text }}>{s || "All"}</button>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "0 14px" }}>
        {items.map((t) => (
          <button key={t.id} onClick={() => onOpenDetail(t.id)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${T.border}`, textAlign: "left" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: T.text }}>{t.note || t.type}</p>
              <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>{new Date(t.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
            </div>
            <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>₹{t.amount}</span>
            <StatusPill status={t.status} />
          </button>
        ))}
        {items.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No transactions found.</p>}
      </div>
    </div>
  );
}

function TransactionDetailScreen({ T, transactionId, me, onBack }) {
  const [t, setT] = useState(null);
  const [refunding, setRefunding] = useState(false);
  const refresh = () => api.getTransactionDetail(transactionId).then(setT).catch(() => {});
  useEffect(() => { refresh(); }, [transactionId]);
  if (!t) return null;

  const canRefund = t.status === "successful" && t.receiverId === me.id;
  const doRefund = async () => {
    setRefunding(true);
    try { await api.requestRefund(transactionId, { reason: "Requested by receiver" }); refresh(); }
    catch {}
    finally { setRefunding(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Transaction details</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <p style={{ fontSize: 30, fontWeight: 700, color: T.text, margin: 0 }}>₹{t.amount}</p>
          <div style={{ marginTop: 8 }}><StatusPill status={t.status} /></div>
        </div>
        {[
          ["Transaction ID", t.id], ["From", t.senderName], ["To", t.receiverName],
          ["Currency", t.currency], ["Method", t.provider], ["Note", t.note || "—"],
          ["Reference", t.referenceId || "—"], ["Created", new Date(t.createdAt).toLocaleString()],
          ["Updated", new Date(t.updatedAt).toLocaleString()],
        ].map(([label, value]) => (
          <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
            <span style={{ fontSize: 12, color: T.textMuted }}>{label}</span>
            <span style={{ fontSize: 12, color: T.text, fontWeight: 600, maxWidth: "60%", textAlign: "right", wordBreak: "break-all" }}>{value}</span>
          </div>
        ))}
        {canRefund && (
          <button onClick={doRefund} disabled={refunding} style={{ width: "100%", marginTop: 20, background: "#E0708A", color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13 }}>
            {refunding ? "Processing…" : "Refund this payment"}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- Payment Requests ---------------- */
function PaymentRequestsScreen({ T, onBack, onPayRequest }) {
  const [tab, setTab] = useState("received");
  const [items, setItems] = useState([]);
  const [creating, setCreating] = useState(false);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ payerId: "", amount: "", note: "" });

  const refresh = () => api.listPaymentRequests(tab).then(setItems).catch(() => {});
  useEffect(() => { refresh(); }, [tab]);
  useEffect(() => { if (creating) api.listUsers().then(setUsers).catch(() => {}); }, [creating]);

  const create = async () => {
    if (!form.payerId || !form.amount) return;
    try {
      await api.createPaymentRequest({ payerId: form.payerId, amount: Number(form.amount), note: form.note });
      setForm({ payerId: "", amount: "", note: "" }); setCreating(false); refresh();
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Payment requests</p>
        <button onClick={() => setCreating((v) => !v)}><Plus size={19} color={T.textMuted} /></button>
      </div>

      {creating && (
        <div style={{ padding: 12, borderBottom: `1px solid ${T.border}` }}>
          <select value={form.payerId} onChange={(e) => setForm((f) => ({ ...f, payerId: e.target.value }))}
            style={{ width: "100%", marginBottom: 6, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }}>
            <option value="">Request from…</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <input type="number" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} placeholder="₹ Amount"
              style={{ flex: 1, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
            <input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Note"
              style={{ flex: 1, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
          </div>
          <button onClick={create} style={{ fontSize: 11.5, fontWeight: 700, padding: "7px 16px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Send request</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}` }}>
        {["received", "sent"].map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ fontSize: 11.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, textTransform: "capitalize", background: tab === t ? violet : T.bg, color: tab === t ? "#fff" : T.text }}>{t}</button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "0 14px" }}>
        {items.map((r) => (
          <div key={r.id} style={{ padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: T.text }}>₹{r.amount} {r.note && `— ${r.note}`}</p>
              <StatusPill status={r.status} />
            </div>
            {r.status === "pending" && tab === "received" && (
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => onPayRequest(r)} style={{ fontSize: 11, fontWeight: 700, padding: "5px 12px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Pay</button>
                <button onClick={async () => { try { await api.rejectPaymentRequest(r.id); refresh(); } catch {} }} style={{ fontSize: 11, fontWeight: 700, padding: "5px 12px", borderRadius: 8, background: T.bg, color: "#E0708A" }}>Reject</button>
              </div>
            )}
            {r.status === "pending" && tab === "sent" && (
              <button onClick={async () => { try { await api.cancelPaymentRequest(r.id); refresh(); } catch {} }} style={{ fontSize: 11, fontWeight: 700, color: "#E0708A" }}>Cancel</button>
            )}
          </div>
        ))}
        {items.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No {tab} requests.</p>}
      </div>
    </div>
  );
}

/* ---------------- Split Bill ---------------- */
function SplitBillScreen({ T, onBack }) {
  const [bills, setBills] = useState([]);
  const [creating, setCreating] = useState(false);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ title: "", totalAmount: "", participantUserIds: [] });

  const refresh = () => api.listSplitBills().then(setBills).catch(() => {});
  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (creating) api.listUsers().then(setUsers).catch(() => {}); }, [creating]);

  const toggleParticipant = (id) => setForm((f) => ({
    ...f, participantUserIds: f.participantUserIds.includes(id) ? f.participantUserIds.filter((x) => x !== id) : [...f.participantUserIds, id],
  }));

  const create = async () => {
    if (!form.title.trim() || !form.totalAmount || form.participantUserIds.length === 0) return;
    try {
      await api.createSplitBill({ title: form.title, totalAmount: Number(form.totalAmount), participantUserIds: form.participantUserIds, splitType: "equal" });
      setForm({ title: "", totalAmount: "", participantUserIds: [] }); setCreating(false); refresh();
    } catch {}
  };

  const payShare = async (billId) => {
    try {
      await api.paySplitBillShare(billId, { idempotencyKey: safeRandomUUID(), simulateOutcome: "success" });
      setTimeout(refresh, 2000);
    } catch {}
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>Split bill</p>
        <button onClick={() => setCreating((v) => !v)}><Plus size={19} color={T.textMuted} /></button>
      </div>

      {creating && (
        <div style={{ padding: 12, borderBottom: `1px solid ${T.border}` }}>
          <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Bill title (e.g. Dinner)"
            style={{ width: "100%", marginBottom: 6, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
          <input type="number" value={form.totalAmount} onChange={(e) => setForm((f) => ({ ...f, totalAmount: e.target.value }))} placeholder="Total amount ₹"
            style={{ width: "100%", marginBottom: 8, fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
          <p style={{ fontSize: 10.5, fontWeight: 700, color: T.textMuted, marginBottom: 6 }}>SPLIT WITH</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {users.map((u) => (
              <button key={u.id} onClick={() => toggleParticipant(u.id)} style={{ fontSize: 11, fontWeight: 700, padding: "5px 10px", borderRadius: 999, background: form.participantUserIds.includes(u.id) ? violet : T.bg, color: form.participantUserIds.includes(u.id) ? "#fff" : T.text }}>{u.name}</button>
            ))}
          </div>
          {form.totalAmount > 0 && form.participantUserIds.length > 0 && (
            <p style={{ fontSize: 11, color: T.textMuted, marginBottom: 8 }}>≈ ₹{(form.totalAmount / (form.participantUserIds.length + 1)).toFixed(2)} each ({form.participantUserIds.length + 1} people incl. you)</p>
          )}
          <button onClick={create} style={{ fontSize: 11.5, fontWeight: 700, padding: "7px 16px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Create bill</button>
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {bills.map((b) => (
          <div key={b.id} style={{ background: T.bg, borderRadius: 14, padding: 12, marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5, color: T.text }}>{b.title}</p>
              <span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>₹{b.totalAmount}</span>
            </div>
            {b.participants.map((p) => (
              <div key={p.userId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 0" }}>
                <span style={{ fontSize: 11.5, color: T.textMuted }}>{p.name}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11.5, color: T.text }}>₹{p.amount}</span>
                  {p.paid ? <CheckCircle2 size={13} color={green} /> : <button onClick={() => payShare(b.id)} style={{ fontSize: 10, fontWeight: 700, color: gold }}>Pay</button>}
                </div>
              </div>
            ))}
            {b.settled && <p style={{ fontSize: 10.5, color: green, fontWeight: 700, marginTop: 6 }}>✓ Fully settled</p>}
          </div>
        ))}
        {bills.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No split bills yet.</p>}
      </div>
    </div>
  );
}

/* ---------------- Business Payments (used inside Business Dashboard) ---------------- */
function BusinessPaymentsPanel({ T, businessId }) {
  const [transactions, setTransactions] = useState([]);
  const [requesting, setRequesting] = useState(false);
  const [customerUserId, setCustomerUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [users, setUsers] = useState([]);

  const refresh = () => api.listBusinessTransactions(businessId).then(setTransactions).catch(() => {});
  useEffect(() => { refresh(); api.listUsers().then(setUsers).catch(() => {}); }, [businessId]);

  const requestPayment = async () => {
    if (!customerUserId || !amount) return;
    try {
      await api.requestBusinessPayment(businessId, { customerUserId, amount: Number(amount), note: "Order payment" });
      setAmount(""); setRequesting(false); refresh();
    } catch {}
  };

  return (
    <div>
      <button onClick={() => setRequesting((v) => !v)} style={{ fontSize: 11.5, fontWeight: 700, color: violet, marginBottom: 10 }}>+ Request customer payment</button>
      {requesting && (
        <div style={{ marginBottom: 12 }}>
          <select value={customerUserId} onChange={(e) => setCustomerUserId(e.target.value)}
            style={{ width: "100%", marginBottom: 6, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }}>
            <option value="">Select customer…</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <div style={{ display: "flex", gap: 6 }}>
            <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹ Amount"
              style={{ flex: 1, fontSize: 12, border: `1px solid ${T.border}`, borderRadius: 8, padding: 8, background: T.bg, color: T.text }} />
            <button onClick={requestPayment} style={{ fontSize: 11, fontWeight: 700, padding: "0 14px", borderRadius: 8, background: brandGradient, color: "#fff" }}>Send</button>
          </div>
        </div>
      )}
      {transactions.map((t) => (
        <div key={t.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
          <span style={{ fontSize: 12, color: T.text }}>₹{t.amount} {t.orderId && `· #${t.orderId}`}</span>
          <StatusPill status={t.status} />
        </div>
      ))}
      {transactions.length === 0 && <p style={{ fontSize: 11.5, color: T.textFaint }}>No customer payments yet.</p>}
    </div>
  );
}

/* ================================================================
   V7 — AI PERSONAL ASSISTANT
================================================================ */

/* ---------------- Global AI Action Confirmation Modal ---------------- */
// The UI half of the "AI never executes without approval" rule (spec section 16).
// This is a MODAL, not a toast — it must be explicitly dismissed via Confirm or
// Cancel, never auto-closes, so it can't be missed or bypassed.
function AIConfirmationModal({ T, action, onConfirm, onCancel }) {
  const [busy, setBusy] = useState(false);
  if (!action) return null;

  const doConfirm = async () => { setBusy(true); await onConfirm(action.id); setBusy(false); };

  return (
    <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", zIndex: 50 }}>
      <div style={{ width: "100%", background: T.card, borderRadius: "20px 20px 0 0", padding: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <div style={{ borderRadius: 10, padding: 6, background: violet }}><Sparkles size={14} color="#fff" /></div>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>AI wants to:</p>
        </div>
        <div style={{ background: T.bg, borderRadius: 14, padding: 14, marginBottom: 18 }}>
          <p style={{ margin: 0, fontSize: 13.5, color: T.text, lineHeight: 1.5 }}>{action.summary}</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={() => onCancel(action.id)} disabled={busy} style={{ flex: 1, background: T.bg, color: T.text, borderRadius: 12, padding: 13, fontWeight: 700, fontSize: 13.5 }}>Cancel</button>
          <button onClick={doConfirm} disabled={busy} style={{ flex: 1, background: brandGradient, color: "#fff", borderRadius: 12, padding: 13, fontWeight: 700, fontSize: 13.5 }}>{busy ? "Working…" : "Confirm"}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- AI Assistant (dedicated screen) ---------------- */
function AIAssistantScreen({ T, onBack, onOpenSettings, onActionProposed }) {
  const [convo, setConvo] = useState(null);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const scrollRef = useRef(null);
  const recognitionRef = useRef(null);

  const refresh = () => api.aiGetConversation().then(setConvo).catch(() => {});
  useEffect(() => { refresh(); }, []);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [convo, thinking]);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    const rec = new SpeechRecognition();
    rec.continuous = false; rec.interimResults = false; rec.lang = "en-IN";
    rec.onresult = (e) => { setText(e.results[0][0].transcript); setListening(false); };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
  }, []);

  const startVoice = () => { recognitionRef.current?.start(); setListening(true); };

  const send = async () => {
    if (!text.trim()) return;
    const q = text.trim(); setText(""); setThinking(true);
    setConvo((c) => ({ ...c, messages: [...c.messages, { role: "user", text: q, createdAt: Date.now() }] }));
    try {
      const result = await api.aiSendMessage(q);
      await refresh();
      if (result.needsConfirmation && result.pendingAction) onActionProposed(result.pendingAction);
    } catch (e) {
      setConvo((c) => ({ ...c, messages: [...c.messages, { role: "assistant", text: "Error: " + e.message, createdAt: Date.now() }] }));
    } finally { setThinking(false); }
  };

  const clearHistory = async () => { await api.aiClearConversation(); refresh(); };

  const suggestions = [
    "Remind me tomorrow at 9 AM to call Ravi",
    "Create a task to finish my report",
    "Summarize today's activity",
    "Find messages about the project",
    "Draft a professional reply",
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <Sparkles size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>AI Assistant</p>
        <button onClick={clearHistory} title="Clear history"><Trash size={16} color={T.textMuted} /></button>
        <button onClick={onOpenSettings}><Sliders size={16} color={T.textMuted} /></button>
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {(!convo || convo.messages.length === 0) && (
          <div style={{ marginBottom: 14 }}>
            <p style={{ fontSize: 11.5, color: T.textFaint, marginBottom: 10 }}>Try asking:</p>
            {suggestions.map((s) => (
              <button key={s} onClick={() => setText(s)} style={{ display: "block", width: "100%", textAlign: "left", fontSize: 12, padding: "8px 12px", borderRadius: 10, background: T.bg, color: T.text, marginBottom: 6 }}>{s}</button>
            ))}
          </div>
        )}
        {convo?.messages.map((m, i) => (
          <div key={i} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start", marginBottom: 10 }}>
            <div style={{ maxWidth: "82%", padding: "9px 13px", borderRadius: 14, background: m.role === "user" ? green : T.bg, color: m.role === "user" ? "#fff" : T.text }}>
              <p style={{ margin: 0, fontSize: 13 }}>{m.text}</p>
            </div>
          </div>
        ))}
        {thinking && <p style={{ fontSize: 12, color: T.textFaint }}>AI is thinking…</p>}
      </div>

      <div style={{ display: "flex", gap: 8, padding: 10, borderTop: `1px solid ${T.border}` }}>
        <button onClick={startVoice} style={{ width: 38, height: 38, borderRadius: "50%", background: listening ? "#E0708A" : T.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Mic size={16} color={listening ? "#fff" : T.textMuted} />
        </button>
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Ask, or say a command…" style={{ flex: 1, border: `1px solid ${T.border}`, borderRadius: 20, padding: "9px 14px", outline: "none", fontSize: 13.5, background: T.bg, color: T.text }} />
        <button onClick={send} style={{ width: 38, height: 38, borderRadius: "50%", background: violet, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Send size={16} color="#fff" />
        </button>
      </div>
    </div>
  );
}

/* ---------------- AI Settings (Preferences / Memory / Usage / Audit) ---------------- */
function AISettingsScreen({ T, onBack }) {
  const [tab, setTab] = useState("preferences");
  const [prefs, setPrefs] = useState(null);
  const [memory, setMemory] = useState([]);
  const [usage, setUsage] = useState(null);
  const [audit, setAudit] = useState([]);
  const [providerInfo, setProviderInfo] = useState(null);

  const refresh = () => {
    api.aiGetPreferences().then(setPrefs).catch(() => {});
    api.aiProviderStatus().then(setProviderInfo).catch(() => {});
    if (tab === "memory") api.aiListMemory().then(setMemory).catch(() => {});
    if (tab === "usage") api.aiGetUsage().then(setUsage).catch(() => {});
    if (tab === "audit") api.aiListAudit().then((r) => setAudit(r.results || [])).catch(() => {});
  };
  useEffect(() => { refresh(); }, [tab]);

  const toggle = async (key) => {
    try {
      const updated = await api.aiUpdatePreferences({ [key]: !prefs[key] });
      setPrefs(updated);
    } catch {}
  };
  const toggleContext = async (key) => {
    try {
      const updated = await api.aiUpdatePreferences({ contextAccess: { [key]: !prefs.contextAccess[key] } });
      setPrefs(updated);
    } catch {}
  };

  const Toggle = ({ on, onClick }) => (
    <button onClick={onClick} style={{ width: 40, height: 22, borderRadius: 999, background: on ? green : "#ccc", position: "relative", flexShrink: 0 }}>
      <span style={{ position: "absolute", top: 2, left: on ? 20 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff" }} />
    </button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text, flex: 1 }}>AI Settings</p>
      </div>

      {providerInfo && (
        <div style={{ padding: "8px 14px", fontSize: 10.5, color: providerInfo.configured ? green : T.textFaint, borderBottom: `1px solid ${T.border}` }}>
          {providerInfo.configured ? `AI provider: ${providerInfo.provider}` : "Running in rule-based mode — add an AI API key in backend/.env for smarter responses"}
        </div>
      )}

      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}`, overflowX: "auto" }}>
        {["preferences", "memory", "usage", "audit"].map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ fontSize: 11, fontWeight: 700, padding: "6px 12px", borderRadius: 999, textTransform: "capitalize", whiteSpace: "nowrap", background: tab === t ? violet : T.bg, color: tab === t ? "#fff" : T.text }}>{t}</button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 16 }}>
        {tab === "preferences" && prefs && (
          <>
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginBottom: 8 }}>GENERAL</p>
            {[
              ["memoryEnabled", "AI memory (opt-in)"],
              ["dailySummaryEnabled", "Daily summary"],
              ["notificationsEnabled", "AI notifications"],
            ].map(([key, label]) => (
              <div key={key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 13, color: T.text }}>{label}</span>
                <Toggle on={prefs[key]} onClick={() => toggle(key)} />
              </div>
            ))}
            <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, margin: "16px 0 8px" }}>WHAT AI CAN ACCESS</p>
            {[
              ["files", "Files"], ["calendar", "Calendar"], ["tasks", "Tasks"], ["notes", "Notes"],
            ].map(([key, label]) => (
              <div key={key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 13, color: T.text }}>{label}</span>
                <Toggle on={prefs.contextAccess[key]} onClick={() => toggleContext(key)} />
              </div>
            ))}
            <p style={{ fontSize: 10.5, color: T.textFaint, marginTop: 10 }}>Chat access is granted per-conversation when you use an AI tool inside that chat — nothing is accessible by default.</p>
          </>
        )}

        {tab === "memory" && (
          <>
            <button onClick={async () => { try { await api.aiClearAllMemory(); refresh(); } catch {} }} style={{ fontSize: 11.5, fontWeight: 700, color: "#E0708A", marginBottom: 10 }}>Clear all memory</button>
            {memory.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
                <p style={{ fontSize: 12, color: T.text, margin: 0, flex: 1 }}>{m.content}</p>
                <button onClick={async () => { try { await api.aiDeleteMemory(m.id); refresh(); } catch {} }}><X size={13} color="#E0708A" /></button>
              </div>
            ))}
            {memory.length === 0 && <p style={{ fontSize: 12, color: T.textFaint }}>No saved memories.</p>}
          </>
        )}

        {tab === "usage" && usage && (
          <div style={{ textAlign: "center", padding: 20 }}>
            <Gauge size={32} color={violet} style={{ margin: "0 auto 10px" }} />
            <p style={{ fontSize: 24, fontWeight: 700, color: T.text, margin: 0 }}>{usage.requestCount} / {usage.limit}</p>
            <p style={{ fontSize: 11.5, color: T.textFaint }}>AI requests today · {usage.remaining} remaining</p>
          </div>
        )}

        {tab === "audit" && (
          <>
            <button onClick={async () => { try { await api.aiClearAudit(); refresh(); } catch {} }} style={{ fontSize: 11.5, fontWeight: 700, color: "#E0708A", marginBottom: 10 }}>Clear activity history</button>
            {audit.map((e) => (
              <div key={e.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
                <p style={{ margin: 0, fontSize: 12, color: T.text }}>{e.action}</p>
                <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>{e.result} · {e.confirmed ? "confirmed" : "not confirmed"} · {new Date(e.createdAt).toLocaleString()}</p>
              </div>
            ))}
            {audit.length === 0 && <p style={{ fontSize: 12, color: T.textFaint }}>No AI activity yet.</p>}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Tasks ---------------- */
function TasksScreen({ T, onBack }) {
  const [tasks, setTasks] = useState([]);
  const refresh = () => api.aiListTasks().then(setTasks).catch(() => {});
  useEffect(() => {
    refresh();
    return subscribeCollection(["tasks"], () => refresh());
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <ListTodo size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Tasks</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {tasks.map((t) => (
          <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${T.border}` }}>
            <button onClick={async () => { try { await api.aiToggleTask(t.id); refresh(); } catch {} }} style={{ width: 20, height: 20, borderRadius: "50%", border: `2px solid ${t.done ? green : T.border}`, background: t.done ? green : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              {t.done && <Check size={12} color="#fff" />}
            </button>
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontSize: 13, color: t.done ? T.textFaint : T.text, textDecoration: t.done ? "line-through" : "none" }}>{t.title}</p>
              {t.due && <p style={{ margin: 0, fontSize: 10.5, color: T.textFaint }}>Due: {t.due}</p>}
            </div>
            <button onClick={async () => { try { await api.aiDeleteTask(t.id); refresh(); } catch {} }}><Trash2 size={13} color="#E0708A" /></button>
          </div>
        ))}
        {tasks.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No tasks yet — create one via the AI Assistant, or "Create task" on a message.</p>}
      </div>
    </div>
  );
}

/* ---------------- Notes ---------------- */
function NotesScreen({ T, onBack }) {
  const [notes, setNotes] = useState([]);
  const [q, setQ] = useState("");
  const refresh = () => api.aiListNotes(q).then(setNotes).catch(() => {});
  useEffect(() => { const t = setTimeout(refresh, 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => subscribeCollection(["notes"], () => refresh()), [q]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <StickyNote size={16} color={violet} />
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Notes</p>
      </div>
      <div style={{ padding: "8px 14px" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes"
          style={{ width: "100%", fontSize: 12.5, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {notes.map((n) => (
          <div key={n.id} style={{ background: T.bg, borderRadius: 12, padding: 12, marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 13, color: T.text }}>{n.title}</p>
              <button onClick={async () => { try { await api.aiDeleteNote(n.id); refresh(); } catch {} }}><Trash2 size={13} color="#E0708A" /></button>
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: T.textMuted }}>{(n.content || "").slice(0, 150)}{(n.content || "").length > 150 ? "…" : ""}</p>
            {n.tags?.length > 0 && (
              <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
                {n.tags.map((t) => <span key={t} style={{ fontSize: 9.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: T.card, color: T.textMuted }}>{t}</span>)}
              </div>
            )}
          </div>
        ))}
        {notes.length === 0 && <p style={{ textAlign: "center", marginTop: 30, fontSize: 12.5, color: T.textFaint }}>No notes yet — save messages from a chat as a note.</p>}
      </div>
    </div>
  );
}

/* ---------------- AI Daily Summary ---------------- */
function AIDailySummaryScreen({ T, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api.aiDailySummary2().then(setData).catch((e) => setError(e.message)); }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>Daily summary</p>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 16 }}>
        {error && <p style={{ fontSize: 12.5, color: T.textFaint }}>{error} (enable it in AI Settings)</p>}
        {data && (
          <>
            <div style={{ background: T.bg, borderRadius: 12, padding: 12, marginBottom: 10 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: violet, marginBottom: 4 }}>MESSAGES</p>
              <p style={{ fontSize: 12.5, color: T.text, margin: 0 }}>{data.messages?.summary}</p>
            </div>
            <div style={{ background: T.bg, borderRadius: 12, padding: 12, marginBottom: 10 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: violet, marginBottom: 4 }}>TASKS</p>
              <p style={{ fontSize: 12.5, color: T.text, margin: 0 }}>{data.tasks?.pending} pending, {data.tasks?.completedToday} completed today</p>
            </div>
            <div style={{ background: T.bg, borderRadius: 12, padding: 12, marginBottom: 10 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: violet, marginBottom: 4 }}>UPCOMING EVENTS</p>
              {data.events?.upcoming?.length > 0 ? data.events.upcoming.map((e, i) => <p key={i} style={{ fontSize: 12, color: T.text, margin: "2px 0" }}>{e.title} — {e.date}</p>) : <p style={{ fontSize: 12, color: T.textFaint, margin: 0 }}>None</p>}
            </div>
            <div style={{ background: T.bg, borderRadius: 12, padding: 12 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: violet, marginBottom: 4 }}>RECENT PAYMENTS</p>
              {data.payments?.recent?.length > 0 ? data.payments.recent.map((p, i) => <p key={i} style={{ fontSize: 12, color: T.text, margin: "2px 0" }}>₹{p.amount} {p.type}</p>) : <p style={{ fontSize: 12, color: T.textFaint, margin: 0 }}>None</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- AI Planner (Travel + Event) ---------------- */
function AIPlannerScreen({ T, onBack }) {
  const [mode, setMode] = useState("travel");
  const [form, setForm] = useState({ destination: "", days: "3", title: "", guestCount: "" });
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);

  const generate = async () => {
    setLoading(true);
    try {
      const result = mode === "travel" ? await api.aiPlanTrip(form) : await api.aiPlanEvent(form);
      setPlan(result);
    } finally { setLoading(false); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: T.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onBack}><ChevronLeft size={20} color={T.text} /></button>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 14, color: T.text }}>AI Planner</p>
      </div>
      <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: `1px solid ${T.border}` }}>
        {["travel", "event"].map((m) => (
          <button key={m} onClick={() => { setMode(m); setPlan(null); }} style={{ fontSize: 11.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, textTransform: "capitalize", background: mode === m ? violet : T.bg, color: mode === m ? "#fff" : T.text }}>{m}</button>
        ))}
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {mode === "travel" ? (
          <>
            <input value={form.destination} onChange={(e) => setForm((f) => ({ ...f, destination: e.target.value }))} placeholder="Destination"
              style={{ width: "100%", marginBottom: 6, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
            <input type="number" value={form.days} onChange={(e) => setForm((f) => ({ ...f, days: e.target.value }))} placeholder="Number of days"
              style={{ width: "100%", marginBottom: 10, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
          </>
        ) : (
          <>
            <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Event title"
              style={{ width: "100%", marginBottom: 6, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
            <input type="number" value={form.guestCount} onChange={(e) => setForm((f) => ({ ...f, guestCount: e.target.value }))} placeholder="Guest count"
              style={{ width: "100%", marginBottom: 10, fontSize: 13, border: `1px solid ${T.border}`, borderRadius: 10, padding: 9, background: T.bg, color: T.text }} />
          </>
        )}
        <button onClick={generate} disabled={loading} style={{ width: "100%", background: violet, color: "#fff", borderRadius: 12, padding: 12, fontWeight: 700, fontSize: 13.5, marginBottom: 16 }}>
          {loading ? "Generating…" : "Generate plan"}
        </button>

        {plan && (
          <>
            {!plan.aiGenerated && (
              <p style={{ fontSize: 10.5, color: gold, marginBottom: 10 }}>⚠ Generic template — add an AI key for a personalized plan.</p>
            )}
            {mode === "travel" ? (
              <>
                {plan.itinerary?.map((d) => (
                  <div key={d.day} style={{ marginBottom: 10 }}>
                    <p style={{ fontSize: 12.5, fontWeight: 700, color: T.text, margin: 0 }}>Day {d.day}</p>
                    {d.activities?.map((a, i) => <p key={i} style={{ fontSize: 12, color: T.textMuted, margin: "2px 0" }}>• {a}</p>)}
                  </div>
                ))}
                <p style={{ fontSize: 12, color: T.text, marginTop: 10 }}><b>Budget:</b> {plan.budgetEstimate}</p>
                <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginTop: 10 }}>PACKING CHECKLIST</p>
                {plan.packingChecklist?.map((p, i) => <p key={i} style={{ fontSize: 12, color: T.textMuted, margin: "2px 0" }}>☐ {p}</p>)}
              </>
            ) : (
              <>
                {plan.schedule?.map((s, i) => <p key={i} style={{ fontSize: 12, color: T.text, margin: "2px 0" }}><b>{s.time}:</b> {s.item}</p>)}
                <p style={{ fontSize: 11, fontWeight: 700, color: T.textMuted, marginTop: 10 }}>TASKS</p>
                {plan.taskList?.map((t, i) => <p key={i} style={{ fontSize: 12, color: T.textMuted, margin: "2px 0" }}>☐ {t}</p>)}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Root Frame (MUST live outside App so re-renders never remount screens) ---------------- */
function AppFrame({ T, children }) {
  return (
    <div style={{ width: "100%", height: "100dvh", background: T.card, overflow: "hidden", position: "relative", "--cn-border": T.border }}>
      {children}
    </div>
  );
}

/* ---------------- Root ---------------- */
export default function App() {
  const [me, setMe] = useState(() => { captureInviteParam(); return null; });
  const [dark, setDark] = useState(() => {
    const mode = localStorage.getItem("pc_theme_mode");
    if (mode === "system") return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
    if (mode === "dark") return true;
    if (mode === "light") return false;
    return localStorage.getItem("pc_dark") === "1";
  });
  useEffect(() => {
    const savedSize = localStorage.getItem("pc_font_size");
    if (savedSize) document.documentElement.style.fontSize = savedSize;
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e) => {
      if (localStorage.getItem("pc_theme_mode") === "system") setDark(e.matches);
    };
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  const [screen, setScreen] = useState("home");
  const [activeChat, setActiveChat] = useState(null);
  const [presence, setPresence] = useState(new Set());
  const [lastSeen, setLastSeen] = useState({});
  const [connState, setConnState] = useState({ status: navigator.onLine ? "connecting" : "offline", latencyMs: null });
  const [myOnlineDevices, setMyOnlineDevices] = useState(1);
  const [liveModalOpen, setLiveModalOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [dbEvents, setDbEvents] = useState([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [wakingServer, setWakingServer] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {}
    setInstallPrompt(null);
  }, [installPrompt]);
  const activeChatRef = useRef(null);
  const screenRef = useRef("home");

  useEffect(() => { activeChatRef.current = activeChat; }, [activeChat]);
  useEffect(() => { screenRef.current = screen; }, [screen]);

  const pushToast = useCallback(({ title, body, tone = "info", onClick, durationMs = 4000 }) => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, body, tone, onClick }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), durationMs);
  }, []);
  const dismissToast = useCallback((id) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  useEffect(() => subscribeConnectionState(setConnState), []);
  const [incomingCall, setIncomingCall] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [postCallSummary, setPostCallSummary] = useState(null);
  const [activeCommunityId, setActiveCommunityId] = useState(null);
  const [statusView, setStatusView] = useState(null); // { type: 'mine' | 'user', userId? }
  const [activeChannelId, setActiveChannelId] = useState(null);
  const [activeBusinessId, setActiveBusinessId] = useState(null);
  const [activeTransactionId, setActiveTransactionId] = useState(null);
  const [sendMoneyPrefill, setSendMoneyPrefill] = useState(null);
  const [pendingAiAction, setPendingAiAction] = useState(null);
  const [appLock, setAppLock] = useState({ enabled: false, autoLockMinutes: 1 });
  const [locked, setLocked] = useState(false);
  const inactivityTimer = useRef(null);
  const T = dark ? themes.dark : themes.light;

  useEffect(() => { localStorage.setItem("pc_dark", dark ? "1" : "0"); }, [dark]);

  useEffect(() => {
    let done = false;
    const slowTimer = setTimeout(() => { if (!done) setWakingServer(true); }, 3500);
    fetch(`${getServerOrigin()}/api/ping`)
      .catch(() => {})
      .finally(() => { done = true; clearTimeout(slowTimer); setWakingServer(false); });
    return () => { done = true; clearTimeout(slowTimer); };
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("pc_access_token");
    if (token) api.getMe().then(setMe).catch(() => api.logoutLocal());
  }, []);

  // Auto-connect if the user arrived via a friend's ?connect=<phone>&from=<name> invite link!
  useEffect(() => {
    if (!me) return;
    const pending = readPendingConnect();
    if (!pending?.phone) return;
    localStorage.removeItem(PENDING_CONNECT_KEY);
    if (pending.phone === me.phone) return;
    api.connectByPhone(pending.phone, pending.from)
      .then((res) => {
        if (res.status === "connected" && res.chat) {
          setActiveChat(res.chat);
          setScreen("chat");
          pushToast({ title: "Connected!", body: `Now chatting with ${res.user?.name || pending.from}.`, tone: "success" });
        } else if (res.status === "invite_required") {
          pushToast({ title: "Saved contact", body: `${pending.from} (+91 ${pending.phone}) isn't registered yet.`, tone: "info" });
        }
      })
      .catch(() => {});
  }, [me, pushToast]);

  useEffect(() => {
    if (!me) return;
    api.listNotifications(true).then((list) => setUnreadAlerts(Array.isArray(list) ? list.length : 0)).catch(() => {});
  }, [me]);

  // V4 App Lock: fetch status once logged in; if enabled, require unlock immediately
  // (covers "lock immediately when app goes to background" for the case where the
  // background-tab happened before this session even loaded, e.g. app was killed).
  useEffect(() => {
    if (!me) return;
    api.appLockStatus().then((status) => {
      setAppLock(status);
      if (status.enabled) setLocked(true);
    }).catch(() => {});
  }, [me]);

  // V4: lock immediately when the tab/app goes to background.
  useEffect(() => {
    if (!appLock.enabled) return;
    const onVisibility = () => { if (document.hidden) setLocked(true); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [appLock.enabled]);

  // V4: auto-lock after N minutes of inactivity (mouse/touch/key activity resets the timer).
  useEffect(() => {
    if (!appLock.enabled || !appLock.autoLockMinutes || locked) return;
    const resetTimer = () => {
      clearTimeout(inactivityTimer.current);
      inactivityTimer.current = setTimeout(() => setLocked(true), appLock.autoLockMinutes * 60 * 1000);
    };
    const events = ["mousedown", "touchstart", "keydown"];
    events.forEach((ev) => window.addEventListener(ev, resetTimer));
    resetTimer();
    return () => { events.forEach((ev) => window.removeEventListener(ev, resetTimer)); clearTimeout(inactivityTimer.current); };
  }, [appLock.enabled, appLock.autoLockMinutes, locked]);

  useEffect(() => {
    if (!me) return;
    api.aiListPendingActions().then((actions) => { if (actions.length > 0) setPendingAiAction(actions[0]); }).catch(() => {});
  }, [me]);

  useEffect(() => {
    if (!me) return;
    const socket = connectSocket();

    // Hydrate presence snapshot immediately in case socket snapshot event races
    api.getPresence().then(({ online, lastSeen: ls }) => {
      if (Array.isArray(online)) setPresence(new Set(online));
      if (ls) setLastSeen((prev) => ({ ...prev, ...ls }));
    }).catch(() => {});

    const onSnapshot = ({ online, lastSeen: ls }) => {
      if (Array.isArray(online)) setPresence(new Set(online));
      if (ls) setLastSeen((prev) => ({ ...prev, ...ls }));
    };
    const onPresence = ({ userId, online, lastSeen: ts }) => {
      setPresence((prev) => { const n = new Set(prev); online ? n.add(userId) : n.delete(userId); return n; });
      if (ts) setLastSeen((prev) => ({ ...prev, [userId]: ts }));
    };
    const onOnlineDevices = ({ count }) => {
      if (typeof count === "number") setMyOnlineDevices(count);
    };
    const onNewMsgGlobal = (msg) => {
      if (msg.from === me.id) return;
      const inThisChat = screenRef.current === "chat" && activeChatRef.current?.id === msg.chatId;
      if (!inThisChat) {
        playMessageChime();
        socket?.emit("message:delivered", { chatId: msg.chatId, messageId: msg.id });
        if (document.hidden && Notification?.permission === "granted") {
          new Notification("New message", { body: msg.text || `Sent a ${msg.kind}` });
        } else {
          pushToast({
            title: "New message",
            body: msg.kind === "text" ? (msg.text || "Encrypted message") : `Sent a ${msg.kind}`,
            onClick: () => openChatById(msg.chatId),
          });
        }
      }
    };
    const onCallIncoming = (payload) => setIncomingCall(payload);
    const onCallError = ({ message }) => pushToast({ title: "Call", body: message, tone: "error" });
    const onNewDeviceLogin = ({ deviceName, time }) => {
      const msg = `${deviceName} just signed in (${new Date(time).toLocaleTimeString()}). Check Profile > Linked devices if this wasn't you.`;
      if (Notification?.permission === "granted") {
        new Notification("New login to your account", { body: msg });
      }
      pushToast({ title: "New device login", body: msg, tone: "warn", durationMs: 7000 });
    };
    const onSessionRevoked = ({ reason }) => {
      pushToast({ title: "Session ended", body: reason || "Signed out from another device.", tone: "error", durationMs: 7000 });
      api.logoutLocal();
      disconnectSocket();
      setMe(null);
      setScreen("home");
    };
    const onServerRestarting = ({ message }) => {
      pushToast({ title: "Server restarting", body: message || "Reconnecting automatically…", tone: "warn" });
    };
    const onUserUpdated = (u) => {
      if (u?.id === me.id) setMe((prev) => ({ ...prev, ...u }));
    };
    const onDbChangeEvt = (evt) => {
      if (evt?.seq) setLastSeq(evt.seq);
      setDbEvents((prev) => [...prev.slice(-19), evt]);
    };
    const onNotifNew = (n) => {
      setUnreadAlerts((c) => c + 1);
      pushToast({ title: n?.title || "Notification", body: n?.body || "", onClick: () => setScreen("notifications") });
    };
    const ALL_SUBS = ["messages", "chats", "statuses", "notifications", "users", "tasks", "notes", "events", "contacts"];
    const onReconnectFlush = () => {
      socket?.emit("db:subscribe", { collections: ALL_SUBS });
      if (getQueue().length > 0) {
        flushQueue((item) => api.sendMessage(item.chatId, item.payload)).then(({ sent }) => {
          if (sent > 0) pushToast({ title: "Back online", body: `Sent ${sent} queued message${sent > 1 ? "s" : ""}.`, tone: "success" });
        }).catch(() => {});
      }
    };

    socket?.emit("db:subscribe", { collections: ALL_SUBS });
    socket?.on("db:change", onDbChangeEvt);
    socket?.on("notification:new", onNotifNew);
    socket?.on("presence:snapshot", onSnapshot);
    socket?.on("presence:update", onPresence);
    socket?.on("devices:online-count", onOnlineDevices);
    socket?.on("message:new", onNewMsgGlobal);
    socket?.on("call:incoming", onCallIncoming);
    socket?.on("call:error", onCallError);
    socket?.on("security:new-device-login", onNewDeviceLogin);
    socket?.on("security:session-revoked", onSessionRevoked);
    socket?.on("server:restarting", onServerRestarting);
    socket?.on("user:updated", onUserUpdated);
    socket?.on("connect", onReconnectFlush);
    return () => {
      socket?.off("db:change", onDbChangeEvt);
      socket?.off("notification:new", onNotifNew);
      socket?.off("presence:snapshot", onSnapshot);
      socket?.off("presence:update", onPresence);
      socket?.off("devices:online-count", onOnlineDevices);
      socket?.off("message:new", onNewMsgGlobal);
      socket?.off("call:incoming", onCallIncoming);
      socket?.off("call:error", onCallError);
      socket?.off("security:new-device-login", onNewDeviceLogin);
      socket?.off("security:session-revoked", onSessionRevoked);
      socket?.off("server:restarting", onServerRestarting);
      socket?.off("user:updated", onUserUpdated);
      socket?.off("connect", onReconnectFlush);
    };
  }, [me?.id, pushToast]);

  const startCall = async (chat, callType) => {
    const socket = getSocket();
    if (!socket) return;

    const participantsInfo = {};
    if (chat.type === "group") {
      const detail = await api.getChat(chat.id).catch(() => null);
      (detail?.members || []).forEach((u) => { participantsInfo[u.id] = u; });
    } else if (chat.otherUser) {
      participantsInfo[chat.otherUser.id] = chat.otherUser;
    }

    const cleanup = () => {
      socket.off("call:ringing", onRinging);
      socket.off("call:error", cleanup);
    };
    const onRinging = ({ callId }) => {
      setActiveCall({
        callId, chatId: chat.id, callType,
        isGroup: chat.type === "group", groupName: chat.name,
        existingParticipants: [], participantsInfo,
      });
      cleanup();
    };
    socket.on("call:ringing", onRinging);
    socket.on("call:error", cleanup);
    socket.emit("call:invite", { chatId: chat.id, callType });
  };

  // Thin wrappers so the Voice Assistant (which only has a chatId from the AI's
  // intent parsing, not a full chat object) can reuse the same navigation/call logic.
  const confirmAiAction = async (actionId) => {
    try { await api.aiConfirmAction(actionId); } catch (e) { pushToast({ title: "Action failed", body: e.message || "Could not confirm action", tone: "error" }); }
    setPendingAiAction(null);
  };
  const cancelAiAction = async (actionId) => {
    await api.aiCancelAction(actionId).catch(() => {});
    setPendingAiAction(null);
  };

  const openChatById = async (chatId) => {
    const chat = await api.getChat(chatId).catch(() => null);
    if (chat) { setActiveChat(chat); setScreen("chat"); }
  };
  const startCallById = async (chatId, callType) => {
    const chat = await api.getChat(chatId).catch(() => null);
    if (chat) startCall(chat, callType);
  };

  // Backend auto-generates a baseline summary right when the call ends (see server.js's
  // call:end handler), but it's async, so we poll briefly for it to land.
  const endActiveCall = async () => {
    const callId = activeCall?.callId;
    setActiveCall(null);
    if (!callId) return;

    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((r) => setTimeout(r, 800));
      const summary = await api.aiGetCallSummary(callId).catch(() => null);
      if (summary) { setPostCallSummary(summary); return; }
    }
  };

  const acceptCall = async () => {
    if (!incomingCall) return;
    const socket = getSocket();
    const { chatId, callId, callType, isGroup, groupName, fromUserId, fromName } = incomingCall;

    const detail = await api.getChat(chatId).catch(() => null);
    const participantsInfo = {};
    if (detail?.members) detail.members.forEach((u) => { participantsInfo[u.id] = u; });
    else participantsInfo[fromUserId] = { name: fromName };

    const onJoined = ({ callId: cid, callType: ct, participants }) => {
      if (cid !== callId) return;
      setActiveCall({ callId: cid, chatId, callType: ct, isGroup, groupName, existingParticipants: participants, participantsInfo });
      socket.off("call:joined", onJoined);
    };
    socket.on("call:joined", onJoined);
    socket.emit("call:accept", { callId });
    setIncomingCall(null);
  };

  const rejectCall = () => {
    if (!incomingCall) return;
    getSocket()?.emit("call:reject", { callId: incomingCall.callId });
    setIncomingCall(null);
  };

  const logout = () => {
    api.logout();
    api.logoutLocal();
    disconnectSocket();
    setMe(null);
    setScreen("home");
  };

  if (!me) return (
    <>
      {wakingServer && (
        <div style={{ position: "fixed", top: 14, left: "50%", transform: "translateX(-50%)", zIndex: 130, background: "#0F172A", color: "#fff", borderRadius: 999, padding: "8px 16px", fontSize: 12, fontWeight: 600, boxShadow: "0 8px 24px rgba(0,0,0,.35)", display: "flex", alignItems: "center", gap: 8 }}>
          <Loader2 size={14} className="cn-live-dot" /> Connecting to Chatnova…
        </div>
      )}
      <LoginScreen T={T} onLoggedIn={setMe} />
    </>
  );
  if (locked) return <AppFrame T={T}><AppLockScreen T={T} onUnlock={() => setLocked(false)} /></AppFrame>;

  const isHome = screen === "home";

  return (
    <AppFrame T={T}>
      {connState.status === "offline" && (
        <div className="cn-offline-banner">
          <WifiOff size={14} />
          <span>You're offline — messages will queue locally and send automatically when reconnected.</span>
        </div>
      )}
      <div className="cn-shell" style={connState.status === "offline" ? { height: "calc(100dvh - 30px)" } : undefined}>
        <aside className={`cn-sidebar${isHome ? "" : " cn-hide-mobile"}`}>
          <HomeScreen
            T={T} dark={dark} setDark={setDark} unreadAlerts={unreadAlerts} presence={presence} me={me}
            activeChatId={screen === "chat" ? activeChat?.id : null}
            connState={connState} myOnlineDevices={myOnlineDevices}
            onOpenLiveModal={() => setLiveModalOpen(true)}
            onOpenNewChat={() => setNewChatOpen(true)}
            onOpenChat={(c) => { setActiveChat(c); setScreen("chat"); }}
            onOpenAI={() => setScreen("ai")}
            onOpenProfile={() => setScreen("profile")}
            onOpenCreateGroup={() => setScreen("creategroup")}
            onOpenVoice={() => setVoiceOpen(true)}
            onOpenCommunities={() => setScreen("communities")}
            onOpenChannels={() => setScreen("channels")}
            onOpenBusiness={() => setScreen("business")}
            onOpenContacts={() => setScreen("contacts")}
            onOpenStatus={(payload) => {
              if (payload.type === "compose") { setScreen("statusCompose"); return; }
              setStatusView(payload);
              setScreen("statusView");
            }}
            onOpenEvents={() => setScreen("events")}
            onOpenNotifications={() => { setUnreadAlerts(0); setScreen("notifications"); }}
            onOpenGlobalSearch={() => setScreen("globalsearch")}
            onOpenPayments={() => setScreen("payments")}
            onOpenAssistant={() => setScreen("aiAssistant")}
            onOpenTasks={() => setScreen("tasks")}
            onOpenNotes={() => setScreen("notes")}
          />
        </aside>

        <main className={`cn-main${isHome ? " cn-hide-mobile" : ""}`}>
          {isHome && (
            <WelcomePane
              T={T} me={me} connState={connState}
              onOpenLiveModal={() => setLiveModalOpen(true)}
              onOpenNewChat={() => setNewChatOpen(true)}
              onOpenCreateGroup={() => setScreen("creategroup")}
              onOpenContacts={() => setScreen("contacts")}
              onOpenAI={() => setScreen("ai")}
            />
          )}
      {screen === "chat" && activeChat && (
        <ChatScreen key={activeChat.id} T={T} chat={activeChat} me={me} presence={presence} lastSeen={lastSeen} connState={connState} onOpenLiveModal={() => setLiveModalOpen(true)} onNotify={pushToast} onBack={() => setScreen("home")} onStartCall={startCall} />
      )}
      {screen === "ai" && (
        <AIScreen
          T={T} onBack={() => setScreen("home")}
          onOpenChat={async (chatId) => {
            const chat = await api.getChat(chatId).catch(() => null);
            if (chat) { setActiveChat(chat); setScreen("chat"); }
          }}
        />
      )}
      {screen === "profile" && (
        <ProfileScreen
          T={T} dark={dark} setDark={setDark} me={me} setMe={setMe} onBack={() => setScreen("home")} onLogout={logout}
          onOpenDevices={() => setScreen("devices")} onOpenBackup={() => setScreen("backup")}
          onOpenPrivacyDashboard={() => setScreen("privacyDashboard")}
          onOpenAppLock={() => setScreen("appLockSetup")}
          onOpenHiddenChats={() => setScreen("hiddenChats")}
          onOpenPrivacyControls={() => setScreen("privacyControls")}
          onOpenBlocked={() => setScreen("blocked")}
          installPrompt={installPrompt}
          onInstallApp={handleInstallApp}
          onNotify={pushToast}
        />
      )}
      {screen === "creategroup" && (
        <CreateGroupScreen T={T} onBack={() => setScreen("home")} onCreated={(g) => { setActiveChat(g); setScreen("chat"); }} />
      )}
      {screen === "devices" && <DeviceManagerScreen T={T} onBack={() => setScreen("profile")} />}
      {screen === "backup" && <BackupScreen T={T} onBack={() => setScreen("profile")} />}
      {screen === "privacyDashboard" && <PrivacyDashboardScreen T={T} onBack={() => setScreen("profile")} />}
      {screen === "appLockSetup" && <AppLockSetupScreen T={T} onBack={() => setScreen("profile")} />}
      {screen === "hiddenChats" && (
        <HiddenChatsScreen T={T} onBack={() => setScreen("profile")} onOpenChat={(c) => { setActiveChat(c); setScreen("chat"); }} />
      )}
      {screen === "privacyControls" && <PrivacyControlsScreen T={T} onBack={() => setScreen("profile")} />}
      {screen === "blocked" && <BlockedUsersScreen T={T} onBack={() => setScreen("profile")} />}

      {screen === "communities" && (
        <CommunitiesScreen T={T} onBack={() => setScreen("home")} onOpenCommunity={(id) => { setActiveCommunityId(id); setScreen("communityDetail"); }} />
      )}
      {screen === "contacts" && (
        <ContactsScreen T={T} presence={presence} onNotify={pushToast} onBack={() => setScreen("home")} onOpenChat={(c) => { setActiveChat(c); setScreen("chat"); }} />
      )}
      {screen === "statusCompose" && (
        <StatusComposerScreen T={T} onBack={() => setScreen("home")} onPosted={() => setScreen("home")} />
      )}
      {screen === "statusView" && statusView && (
        <StatusViewerScreen
          T={T}
          isMine={statusView.type === "mine"}
          userId={statusView.userId}
          onBack={() => setScreen("home")}
          onDeleted={() => {}}
        />
      )}
      {screen === "communityDetail" && activeCommunityId && (
        <CommunityDetailScreen
          T={T} communityId={activeCommunityId} me={me} onBack={() => setScreen("communities")}
          onOpenGroup={openChatById}
        />
      )}
      {screen === "channels" && (
        <ChannelsScreen T={T} onBack={() => setScreen("home")} onOpenChannel={(id) => { setActiveChannelId(id); setScreen("channelDetail"); }} />
      )}
      {screen === "channelDetail" && activeChannelId && (
        <ChannelDetailScreen T={T} channelId={activeChannelId} me={me} onBack={() => setScreen("channels")} />
      )}
      {screen === "business" && (
        <BusinessHubScreen
          T={T} onBack={() => setScreen("home")}
          onOpenDashboard={(id) => { setActiveBusinessId(id); setScreen("businessDashboard"); }}
          onOpenProfile={(id) => { setActiveBusinessId(id); setScreen("businessProfile"); }}
        />
      )}
      {screen === "businessProfile" && activeBusinessId && (
        <BusinessProfileScreen T={T} businessId={activeBusinessId} onBack={() => setScreen("business")} onOpenChat={openChatById} />
      )}
      {screen === "businessDashboard" && activeBusinessId && (
        <BusinessDashboardScreen T={T} businessId={activeBusinessId} onBack={() => setScreen("business")} />
      )}
      {screen === "events" && <EventsScreen T={T} onBack={() => setScreen("home")} />}
      {screen === "notifications" && <NotificationsScreen T={T} onBack={() => setScreen("home")} />}
      {screen === "globalsearch" && (
        <GlobalSearchScreen
          T={T} onBack={() => setScreen("home")}
          onOpenCommunity={(id) => { setActiveCommunityId(id); setScreen("communityDetail"); }}
          onOpenChannel={(id) => { setActiveChannelId(id); setScreen("channelDetail"); }}
          onOpenBusiness={(id) => { setActiveBusinessId(id); setScreen("businessProfile"); }}
        />
      )}

      {screen === "payments" && (
        <PaymentsHomeScreen T={T} onBack={() => setScreen("home")} onNav={(s) => setScreen(s)} />
      )}
      {screen === "sendMoney" && (
        <SendMoneyScreen T={T} onBack={() => { setSendMoneyPrefill(null); setScreen("payments"); }} prefill={sendMoneyPrefill} />
      )}
      {screen === "receiveMoney" && <ReceiveMoneyScreen T={T} onBack={() => setScreen("payments")} />}
      {screen === "scanQR" && (
        <ScanQRScreen
          T={T} onBack={() => setScreen("payments")}
          onResolved={(resolved) => {
            setSendMoneyPrefill({ userId: resolved.userId, name: resolved.name, amount: resolved.suggestedAmount, note: resolved.suggestedNote });
            setScreen("sendMoney");
          }}
        />
      )}
      {screen === "transactionHistory" && (
        <TransactionHistoryScreen T={T} onBack={() => setScreen("payments")} onOpenDetail={(id) => { setActiveTransactionId(id); setScreen("transactionDetail"); }} />
      )}
      {screen === "transactionDetail" && activeTransactionId && (
        <TransactionDetailScreen T={T} transactionId={activeTransactionId} me={me} onBack={() => setScreen("transactionHistory")} />
      )}
      {screen === "paymentRequests" && (
        <PaymentRequestsScreen
          T={T} onBack={() => setScreen("payments")}
          onPayRequest={(req) => {
            setSendMoneyPrefill({ userId: req.requesterId, name: req.requesterName || "Recipient", amount: req.amount, note: req.note, requestId: req.id });
            setScreen("sendMoney");
          }}
        />
      )}
      {screen === "splitBills" && <SplitBillScreen T={T} onBack={() => setScreen("payments")} />}

      {screen === "aiAssistant" && (
        <AIAssistantScreen
          T={T} onBack={() => setScreen("home")}
          onOpenSettings={() => setScreen("aiSettings")}
          onActionProposed={(action) => setPendingAiAction(action)}
        />
      )}
      {screen === "aiSettings" && <AISettingsScreen T={T} onBack={() => setScreen("aiAssistant")} />}
      {screen === "tasks" && <TasksScreen T={T} onBack={() => setScreen("home")} />}
      {screen === "notes" && <NotesScreen T={T} onBack={() => setScreen("home")} />}
      {screen === "aiDailySummary" && <AIDailySummaryScreen T={T} onBack={() => setScreen("home")} />}
      {screen === "aiPlanner" && <AIPlannerScreen T={T} onBack={() => setScreen("home")} />}
        </main>
      </div>

      <AIConfirmationModal T={T} action={pendingAiAction} onConfirm={confirmAiAction} onCancel={cancelAiAction} />

      <IncomingCallModal T={T} incoming={incomingCall} onAccept={acceptCall} onReject={rejectCall} />
      {voiceOpen && (
        <VoiceAssistantModal
          T={T} onClose={() => setVoiceOpen(false)}
          onOpenChat={openChatById}
          onStartCall={startCallById}
        />
      )}
      {activeCall && (
        <CallScreen
          T={T} call={activeCall} me={me}
          participantsInfo={activeCall.participantsInfo}
          onNotify={pushToast}
          onEnd={() => endActiveCall()}
        />
      )}
      {postCallSummary && (
        <PostCallSummaryModal T={T} summary={postCallSummary} onClose={() => setPostCallSummary(null)} />
      )}
      <NewChatModal
        T={T}
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        presence={presence}
        onSelectChat={(c) => { setActiveChat(c); setScreen("chat"); }}
        onCreateGroup={() => setScreen("creategroup")}
        onNotify={pushToast}
      />
      <LiveStatusModal
        T={T}
        open={liveModalOpen}
        onClose={() => setLiveModalOpen(false)}
        connState={connState}
        onlineCount={presence.size}
        myOnlineDevices={myOnlineDevices}
        dbEvents={dbEvents}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </AppFrame>
  );
}

