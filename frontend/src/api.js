const DEFAULT_REMOTE_ORIGIN = "https://chatnova-uvgn.onrender.com";

export function getServerOrigin() {
  try {
    const param = new URLSearchParams(window.location.search).get("server");
    if (param) {
      const cleanParam = param.trim().replace(/\/+$/, "");
      localStorage.setItem("pc_server_url", cleanParam);
      return cleanParam;
    }
  } catch {}
  const saved = (localStorage.getItem("pc_server_url") || "").trim().replace(/\/+$/, "");
  if (saved) return saved;
  const envBase = (import.meta.env?.VITE_API_BASE || "").trim().replace(/\/+$/, "");
  if (envBase) return envBase;
  // Auto-connect static GitHub Pages deployments to the live backend silently
  if (typeof window !== "undefined" && window.location.hostname.endsWith("github.io")) {
    return DEFAULT_REMOTE_ORIGIN;
  }
  return "";
}
export function setServerOrigin(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  if (clean) localStorage.setItem("pc_server_url", clean);
  else localStorage.removeItem("pc_server_url");
}
export function resolveMediaUrl(url) {
  if (!url) return "";
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const origin = getServerOrigin();
  if (!origin) return url;
  return `${origin}${url.startsWith("/") ? url : `/${url}`}`;
}
const getBase = () => `${getServerOrigin()}/api`;

export function safeRandomUUID() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function getDeviceId() {
  let id = localStorage.getItem("pc_device_id");
  if (!id) {
    id = safeRandomUUID();
    localStorage.setItem("pc_device_id", id);
  }
  return id;
}

export function getDeviceName() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "iPhone/iPad — Safari";
  if (/Android/.test(ua)) return "Android — Chrome";
  if (/Mac/.test(ua)) return "Mac — " + (navigator.userAgentData?.brands?.[0]?.brand || "Browser");
  if (/Windows/.test(ua)) return "Windows — " + (navigator.userAgentData?.brands?.[0]?.brand || "Browser");
  return "Unknown device";
}

function authHeaders() {
  const token = localStorage.getItem("pc_access_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

let refreshPromise = null;
export async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise; // de-dupe concurrent refreshes
  const refreshToken = localStorage.getItem("pc_refresh_token");
  if (!refreshToken) throw new Error("No refresh token");

  refreshPromise = fetch(`${getBase()}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  })
    .then(async (res) => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Refresh failed");
      localStorage.setItem("pc_access_token", data.accessToken);
      localStorage.setItem("pc_refresh_token", data.refreshToken);
      return data.accessToken;
    })
    .finally(() => { refreshPromise = null; });

  return refreshPromise;
}

async function request(path, opts = {}, isRetry = false) {
  const res = await fetch(`${getBase()}${path}`, {
    ...opts,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));

  // Access token expired mid-session -> silently refresh once, then retry the original call.
  // This is what lets a device stay "logged in" across the 15-minute access-token lifetime.
  if (res.status === 401 && data.code === "TOKEN_EXPIRED" && !isRetry) {
    await refreshAccessToken();
    return request(path, opts, true);
  }
  if (!res.ok) throw new Error(data.error || `Request failed: ${res.status}`);
  return data;
}

export const api = {
  getSmsStatus: () => request("/auth/sms-status"),
  getEmailOtpStatus: () => request("/auth/email-otp/status"),
  sendEmailOtp: (email) => request("/auth/email-otp/send", { method: "POST", body: JSON.stringify({ email }) }),
  verifyEmailOtp: ({ email, code, name, phone }) =>
    request("/auth/email-otp/verify", {
      method: "POST",
      body: JSON.stringify({ email, code, name, phone, deviceId: getDeviceId(), deviceName: getDeviceName() }),
    }),
  sendOtp: (phone) => request("/auth/send-otp", { method: "POST", body: JSON.stringify({ phone }) }),
  verifyOtp: (phone, code, name) =>
    request("/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone, code, name, deviceId: getDeviceId(), deviceName: getDeviceName() }),
    }),
  exchangeFirebaseToken: (idToken, extra = {}) =>
    request("/auth/firebase-exchange", {
      method: "POST",
      body: JSON.stringify({ idToken, deviceId: getDeviceId(), deviceName: getDeviceName(), ...extra }),
    }),
  emailRegister: ({ name, email, password, phone }) =>
    request("/auth/email/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password, phone, deviceId: getDeviceId(), deviceName: getDeviceName() }),
    }),
  emailLogin: ({ email, password }) =>
    request("/auth/email/login", {
      method: "POST",
      body: JSON.stringify({ email, password, deviceId: getDeviceId(), deviceName: getDeviceName() }),
    }),
  qrInit: () =>
    request("/auth/qr/init", {
      method: "POST",
      body: JSON.stringify({ deviceId: getDeviceId(), deviceName: getDeviceName() }),
    }),
  qrStatus: (sessionId, secret) =>
    request(`/auth/qr/status/${encodeURIComponent(sessionId)}?secret=${encodeURIComponent(secret)}`),
  qrApprove: (payload) =>
    request("/auth/qr/approve", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getChats: () => request("/chats"),
  getChat: (chatId) => request(`/chats/${chatId}`),
  startPersonalChat: (otherUserId) => request("/chats/personal", { method: "POST", body: JSON.stringify({ otherUserId }) }),
  connectByPhone: (phone, name, opts = {}) => request("/chats/connect-by-phone", { method: "POST", body: JSON.stringify({ phone, name, ...opts }) }),
  createGroup: (name, memberIds, isSecret) => request("/chats/group", { method: "POST", body: JSON.stringify({ name, memberIds, isSecret }) }),
  getMessages: (chatId) => request(`/chats/${chatId}/messages`),
  sendMessage: (chatId, payload) => request(`/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify(payload) }),
  editMessage: (chatId, msgId, text) => request(`/chats/${chatId}/messages/${msgId}`, { method: "PATCH", body: JSON.stringify({ text }) }),
  reactToMessage: (chatId, msgId, reaction) => request(`/chats/${chatId}/messages/${msgId}`, { method: "PATCH", body: JSON.stringify({ reaction }) }),
  starMessage: (chatId, msgId, star) => request(`/chats/${chatId}/messages/${msgId}`, { method: "PATCH", body: JSON.stringify({ star }) }),
  deleteMessage: (chatId, msgId) => request(`/chats/${chatId}/messages/${msgId}`, { method: "DELETE" }),
  forwardMessage: (chatId, msgId, toChatIds) => request(`/chats/${chatId}/messages/${msgId}/forward`, { method: "POST", body: JSON.stringify({ toChatIds }) }),
  listStarred: () => request("/chats/meta/starred"),
  pinMessage: (chatId, messageId) => request(`/chats/${chatId}/pin`, { method: "POST", body: JSON.stringify({ messageId }) }),
  unpinMessage: (chatId) => request(`/chats/${chatId}/pin`, { method: "DELETE" }),
  setWallpaper: (chatId, wallpaper) => request(`/chats/${chatId}/wallpaper`, { method: "PATCH", body: JSON.stringify({ wallpaper }) }),
  previewInvite: (code) => request(`/chats/group/${code}/preview`),
  joinByInvite: (code) => request(`/chats/group/${code}/join`, { method: "POST" }),
  regenerateInvite: (chatId) => request(`/chats/${chatId}/invite-code/regenerate`, { method: "POST" }),
  sendLocation: (chatId, lat, lng) => request(`/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify({ kind: "location", location: { lat, lng } }) }),
  shareLiveLocation: (chatId, lat, lng, liveDurationMs) => request(`/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify({ kind: "live_location", location: { lat, lng }, liveDurationMs }) }),
  updateLiveLocation: (chatId, msgId, lat, lng) => request(`/chats/${chatId}/messages/${msgId}/live-location`, { method: "PATCH", body: JSON.stringify({ lat, lng }) }),
  stopLiveLocation: (chatId, msgId) => request(`/chats/${chatId}/messages/${msgId}/live-location/stop`, { method: "POST" }),
  sendPoll: (chatId, question, options) => request(`/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify({ kind: "poll", poll: { question, options } }) }),
  votePoll: (chatId, msgId, optionId) => request(`/chats/${chatId}/messages/${msgId}/vote`, { method: "POST", body: JSON.stringify({ optionId }) }),
  closePoll: (chatId, msgId) => request(`/chats/${chatId}/messages/${msgId}/close-poll`, { method: "POST" }),
  updateGroup: (chatId, payload) => request(`/chats/${chatId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  addGroupMember: (chatId, userId) => request(`/chats/${chatId}/members`, { method: "POST", body: JSON.stringify({ userId }) }),
  removeGroupMember: (chatId, userId) => request(`/chats/${chatId}/members/${userId}`, { method: "DELETE" }),
  sendSticker: (chatId, sticker) => request(`/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify({ kind: "sticker", text: sticker }) }),
  markSeen: (chatId) => request(`/chats/${chatId}/seen`, { method: "POST" }),
  search: (q) => request(`/chats/meta/search?q=${encodeURIComponent(q)}`),

  scheduleMessage: (chatId, payload) => request(`/chats/${chatId}/schedule`, { method: "POST", body: JSON.stringify(payload) }),
  getScheduled: (chatId) => request(`/chats/${chatId}/scheduled`),
  cancelScheduled: (id) => request(`/scheduled/${id}`, { method: "DELETE" }),

  askAI: (question) => request("/ai/ask", { method: "POST", body: JSON.stringify({ question }) }),

  aiStatus: () => request("/ai/status"),
  aiSummarizeChat: (chatId, scope) => request(`/ai/summary/chat/${chatId}`, { method: "POST", body: JSON.stringify({ scope }) }),
  aiDailySummary: () => request("/ai/summary/daily"),
  aiWeeklySummary: () => request("/ai/summary/weekly"),

  aiReply: (chatId, tone) => request(`/ai/replies/${chatId}`, { method: "POST", body: JSON.stringify({ tone }) }),
  aiAllReplies: (chatId) => request(`/ai/replies/${chatId}/all`),

  aiTranslate: (text, targetLang) => request("/ai/translate", { method: "POST", body: JSON.stringify({ text, targetLang }) }),
  aiTranslateChat: (chatId, targetLang) => request(`/ai/translate/chat/${chatId}`, { method: "POST", body: JSON.stringify({ targetLang }) }),
  aiDetectLanguage: (text) => request("/ai/translate/detect", { method: "POST", body: JSON.stringify({ text }) }),

  aiSearch: (query) => request("/ai/search", { method: "POST", body: JSON.stringify({ query }) }),

  aiDetectReminders: (chatId) => request(`/ai/reminders/detect/${chatId}`),
  aiCreateReminder: (payload) => request("/ai/reminders", { method: "POST", body: JSON.stringify(payload) }),
  aiListReminders: () => request("/ai/reminders"),
  aiDismissReminder: (id) => request(`/ai/reminders/${id}`, { method: "DELETE" }),

  aiVoiceCommand: (transcript) => request("/ai/voice/command", { method: "POST", body: JSON.stringify({ transcript }) }),

  aiCallSummary: (callId, transcript) => request(`/ai/call-summary/${callId}`, { method: "POST", body: JSON.stringify({ transcript }) }),
  aiGetCallSummary: (callId) => request(`/ai/call-summary/${callId}`),

  aiAnalyzeSafety: (text) => request("/ai/safety/analyze", { method: "POST", body: JSON.stringify({ text }) }),
  aiClassify: (text) => request("/ai/safety/classify", { method: "POST", body: JSON.stringify({ text }) }),

  aiMemory: (question) => request("/ai/memory", { method: "POST", body: JSON.stringify({ question }) }),

  getMe: () => request("/users/me"),
  updateMe: (payload) => request("/users/me", { method: "PATCH", body: JSON.stringify(payload) }),
  deleteAccount: () => request("/users/me", { method: "DELETE" }),
  checkUsername: (username) => request(`/users/username-available/${encodeURIComponent(username)}`),
  listUsers: () => request("/users"),
  findUsers: (q) => request(`/users/find?q=${encodeURIComponent(q)}`),
  listContacts: () => request("/contacts"),
  postStatus: (kind, payload) => request("/statuses", { method: "POST", body: JSON.stringify({ kind, ...payload }) }),
  listStatuses: () => request("/statuses"),
  myStatuses: () => request("/statuses/mine"),
  viewStatus: (id) => request(`/statuses/${id}/view`, { method: "POST" }),
  statusViewers: (id) => request(`/statuses/${id}/viewers`),
  deleteStatus: (id) => request(`/statuses/${id}`, { method: "DELETE" }),
  addContact: (name, phone) => request("/contacts", { method: "POST", body: JSON.stringify({ name, phone }) }),
  deleteContact: (contactId) => request(`/contacts/${contactId}`, { method: "DELETE" }),
  startContactChat: (contactId) => request(`/contacts/${contactId}/start-chat`, { method: "POST" }),

  getDevices: () => request("/devices"),
  revokeDevice: (id) => request(`/devices/${id}`, { method: "DELETE" }),
  logoutOtherDevices: (deviceId) => request("/devices/logout-others", { method: "POST", body: JSON.stringify({ deviceId }) }),
  logoutAllDevices: () => request("/devices/logout-all", { method: "POST" }),

  // --- V4: App Lock ---
  appLockStatus: () => request("/security/app-lock/status"),
  appLockSet: (pin) => request("/security/app-lock/set", { method: "POST", body: JSON.stringify({ pin }) }),
  appLockVerify: (pin) => request("/security/app-lock/verify", { method: "POST", body: JSON.stringify({ pin }) }),
  appLockDisable: (pin) => request("/security/app-lock/disable", { method: "POST", body: JSON.stringify({ pin }) }),
  appLockAutoLock: (minutes) => request("/security/app-lock/auto-lock", { method: "PATCH", body: JSON.stringify({ minutes }) }),

  // --- V4: WebAuthn / Passkeys ---
  webauthnRegisterStart: () => request("/security/webauthn/register/start", { method: "POST" }),
  webauthnRegisterFinish: (response, deviceName) => request("/security/webauthn/register/finish", { method: "POST", body: JSON.stringify({ response, deviceName }) }),
  webauthnAuthStart: () => request("/security/webauthn/auth/start", { method: "POST" }),
  webauthnAuthFinish: (response) => request("/security/webauthn/auth/finish", { method: "POST", body: JSON.stringify({ response }) }),
  webauthnCredentials: () => request("/security/webauthn/credentials"),
  webauthnRemove: (id) => request(`/security/webauthn/credentials/${id}`, { method: "DELETE" }),

  // --- V4: Hidden Chats ---
  hideChat: (chatId) => request(`/security/hidden-chats/${chatId}/hide`, { method: "POST" }),
  unhideChat: (chatId) => request(`/security/hidden-chats/${chatId}/unhide`, { method: "POST" }),
  listHiddenChats: () => request("/security/hidden-chats"),

  // --- V4: Privacy ---
  getPrivacySettings: () => request("/security/privacy/settings"),
  updatePrivacySettings: (updates) => request("/security/privacy/settings", { method: "PATCH", body: JSON.stringify(updates) }),
  getPrivacyDashboard: () => request("/security/privacy/dashboard"),

  // --- V4: Blocking & Reporting ---
  blockUser: (userId) => request("/security/blocking/block", { method: "POST", body: JSON.stringify({ userId }) }),
  unblockUser: (userId) => request("/security/blocking/unblock", { method: "POST", body: JSON.stringify({ userId }) }),
  listBlocked: () => request("/security/blocking/list"),
  reportContent: (targetType, targetId, reason) => request("/security/reports", { method: "POST", body: JSON.stringify({ targetType, targetId, reason }) }),

  // --- V4: Disappearing Messages ---
  setDisappearing: (chatId, preset) => request(`/security/disappearing/${chatId}`, { method: "PATCH", body: JSON.stringify({ preset }) }),

  // --- V4: Secret Chat key exchange (see frontend/src/crypto.js for the actual crypto) ---
  publishSecretKey: (chatId, publicKeyJwk) => request(`/security/secret-keys/${chatId}`, { method: "POST", body: JSON.stringify({ publicKeyJwk }) }),
  getSecretKeys: (chatId) => request(`/security/secret-keys/${chatId}`),

  createBackup: () => request("/backup/create", { method: "POST" }),
  listBackups: () => request("/backup/list"),
  restoreBackup: (id) => request(`/backup/restore/${id}`, { method: "POST" }),
  backupStatus: () => request("/backup/status"),

  getCallHistory: () => request("/calls"),
  getIceServers: () => request("/calls/ice-servers"),
  getPresence: () => request("/presence"),
  getRealtimeStatus: () => request("/realtime/status"),
  getDbStats: () => request("/realtime/db/stats"),
  getDbChanges: (params = {}) => request(`/realtime/db/changes?${new URLSearchParams(params).toString()}`),
  queryDbCollection: (collection, params = {}) => request(`/realtime/db/collections/${encodeURIComponent(collection)}?${new URLSearchParams(params).toString()}`),
  syncDbDelta: (payload) => request("/realtime/db/sync", { method: "POST", body: JSON.stringify(payload || {}) }),
  createDbBackup: (label = "manual") => request("/realtime/db/backup", { method: "POST", body: JSON.stringify({ label }) }),
  listDbBackups: () => request("/realtime/db/backups"),
  checkpointDbWal: (mode = "PASSIVE") => request("/realtime/db/checkpoint", { method: "POST", body: JSON.stringify({ mode }) }),
  getRealtimeMetrics: () => request("/realtime/metrics"),
  async exportChatCsv(chatId) {
    const res = await fetch(`${getBase()}/chats/${chatId}/export?format=csv`, { headers: { ...authHeaders() } });
    if (!res.ok) throw new Error("Failed to export CSV");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chatnova-${chatId.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
  async exportCollectionCsv(collection) {
    const res = await fetch(`${getBase()}/realtime/db/export/${encodeURIComponent(collection)}?format=csv`, { headers: { ...authHeaders() } });
    if (!res.ok) throw new Error("Failed to export collection CSV");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chatnova-${collection}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
  getDbStreamUrl: (collections = []) => {
    const token = localStorage.getItem("pc_access_token") || "";
    const qs = new URLSearchParams({ token });
    if (collections.length) qs.set("collections", collections.join(","));
    return `${getBase()}/realtime/db/stream?${qs.toString()}`;
  },

  uploadFile(file, opts = {}, isRetry = false) {
    const onProgress = typeof opts === "function" ? opts : opts?.onProgress;
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const form = new FormData();
      form.append("file", file);
      xhr.open("POST", `${getBase()}/upload`);
      const token = localStorage.getItem("pc_access_token");
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      if (xhr.upload && typeof onProgress === "function") {
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
        };
      }
      xhr.onload = async () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
        if (xhr.status === 401 && data.code === "TOKEN_EXPIRED" && !isRetry) {
          try {
            await refreshAccessToken();
            resolve(await this.uploadFile(file, opts, true));
          } catch (err) { reject(err); }
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data.error || `Upload failed (${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error("Network error during file upload"));
      xhr.send(form);
    });
  },

  logout: () => request("/auth/logout", { method: "POST", body: JSON.stringify({ deviceId: getDeviceId() }) }).catch(() => {}),
  logoutLocal() {
    localStorage.removeItem("pc_access_token");
    localStorage.removeItem("pc_refresh_token");
  },

  // --- V5: Communities ---
  listCommunities: () => request("/communities"),
  searchCommunitiesApi: (q, page = 1) => request(`/communities/search?q=${encodeURIComponent(q)}&page=${page}`),
  createCommunity: (payload) => request("/communities", { method: "POST", body: JSON.stringify(payload) }),
  getCommunity: (id) => request(`/communities/${id}`),
  editCommunity: (id, payload) => request(`/communities/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteCommunity: (id) => request(`/communities/${id}`, { method: "DELETE" }),
  joinCommunity: (id) => request(`/communities/${id}/join`, { method: "POST" }),
  leaveCommunity: (id) => request(`/communities/${id}/leave`, { method: "POST" }),
  approveJoinRequest: (id, applicantId) => request(`/communities/${id}/join-requests/${applicantId}/approve`, { method: "POST" }),
  inviteToCommunity: (id, userIds) => request(`/communities/${id}/invite`, { method: "POST", body: JSON.stringify({ userIds }) }),
  setCommunityAdmin: (id, targetUserId, makeAdmin) => request(`/communities/${id}/admins/${targetUserId}`, { method: "POST", body: JSON.stringify({ makeAdmin }) }),
  removeCommunityMember: (id, targetUserId) => request(`/communities/${id}/members/${targetUserId}`, { method: "DELETE" }),
  banCommunityMember: (id, targetUserId) => request(`/communities/${id}/members/${targetUserId}/ban`, { method: "POST" }),
  addGroupToCommunity: (id, chatId) => request(`/communities/${id}/groups`, { method: "POST", body: JSON.stringify({ chatId }) }),
  muteCommunity: (id) => request(`/communities/${id}/mute`, { method: "POST" }),

  // --- V5: Channels ---
  listChannels: () => request("/channels"),
  searchChannelsApi: (q, page = 1) => request(`/channels/search?q=${encodeURIComponent(q)}&page=${page}`),
  createChannel: (payload) => request("/channels", { method: "POST", body: JSON.stringify(payload) }),
  getChannel: (id) => request(`/channels/${id}`),
  editChannel: (id, payload) => request(`/channels/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteChannel: (id) => request(`/channels/${id}`, { method: "DELETE" }),
  followChannel: (id) => request(`/channels/${id}/follow`, { method: "POST" }),
  unfollowChannel: (id) => request(`/channels/${id}/unfollow`, { method: "POST" }),
  muteChannel: (id) => request(`/channels/${id}/mute`, { method: "POST" }),
  removeSubscriber: (id, targetUserId) => request(`/channels/${id}/subscribers/${targetUserId}`, { method: "DELETE" }),
  listChannelPosts: (id, page = 1) => request(`/channels/${id}/posts?page=${page}`),
  createChannelPost: (id, payload) => request(`/channels/${id}/posts`, { method: "POST", body: JSON.stringify(payload) }),
  reactToPost: (postId, emoji) => request(`/channels/posts/${postId}/react`, { method: "POST", body: JSON.stringify({ emoji }) }),
  viewPost: (postId) => request(`/channels/posts/${postId}/view`, { method: "POST" }),
  listPostComments: (postId) => request(`/channels/posts/${postId}/comments`),
  commentOnPost: (postId, text) => request(`/channels/posts/${postId}/comments`, { method: "POST", body: JSON.stringify({ text }) }),
  channelAnalytics: (id) => request(`/channels/${id}/analytics`),

  // --- V5: Business ---
  searchBusinessesApi: (q, page = 1) => request(`/business/search?q=${encodeURIComponent(q)}&page=${page}`),
  getMyBusiness: () => request("/business/mine"),
  createBusiness: (payload) => request("/business", { method: "POST", body: JSON.stringify(payload) }),
  getBusiness: (id) => request(`/business/${id}`),
  editBusiness: (id, payload) => request(`/business/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteBusiness: (id) => request(`/business/${id}`, { method: "DELETE" }),
  addBusinessStaff: (id, userId) => request(`/business/${id}/staff`, { method: "POST", body: JSON.stringify({ userId }) }),
  removeBusinessStaff: (id, staffId) => request(`/business/${id}/staff/${staffId}`, { method: "DELETE" }),
  requestVerification: (id) => request(`/business/${id}/verification/request`, { method: "POST" }),
  reviewVerification: (id, decision, note) => request(`/business/${id}/verification/review`, { method: "POST", body: JSON.stringify({ decision, note }) }),

  listProducts: (businessId, page = 1) => request(`/business/${businessId}/products?page=${page}`),
  searchProductsApi: (q, page = 1) => request(`/business/products/search?q=${encodeURIComponent(q)}&page=${page}`),
  getProduct: (productId) => request(`/business/products/detail/${productId}`),
  addProduct: (businessId, payload) => request(`/business/${businessId}/products`, { method: "POST", body: JSON.stringify(payload) }),
  editProduct: (productId, payload) => request(`/business/products/${productId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteProduct: (productId) => request(`/business/products/${productId}`, { method: "DELETE" }),

  startBusinessChat: (businessId) => request(`/business/${businessId}/chat/start`, { method: "POST" }),
  listConversations: (businessId, status) => request(`/business/${businessId}/conversations${status ? `?status=${status}` : ""}`),
  searchCustomers: (businessId, q) => request(`/business/${businessId}/customers/search?q=${encodeURIComponent(q || "")}`),
  updateCustomer: (businessId, customerUserId, payload) => request(`/business/${businessId}/customers/${customerUserId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  setConversationStatus: (businessId, conversationId, status) => request(`/business/${businessId}/conversations/${conversationId}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  assignConversation: (businessId, conversationId, staffUserId) => request(`/business/${businessId}/conversations/${conversationId}/assign`, { method: "PATCH", body: JSON.stringify({ staffUserId }) }),

  aiBusinessSuggestReply: (businessId, customerMessage) => request(`/business/${businessId}/ai/suggest-reply`, { method: "POST", body: JSON.stringify({ customerMessage }) }),
  aiBusinessFAQ: (businessId, question) => request(`/business/${businessId}/ai/faq`, { method: "POST", body: JSON.stringify({ question }) }),
  aiBusinessSummarize: (businessId, messages) => request(`/business/${businessId}/ai/summarize-conversation`, { method: "POST", body: JSON.stringify({ messages }) }),

  // --- V5: Events ---
  listEvents: () => request("/events"),
  createEvent: (payload) => request("/events", { method: "POST", body: JSON.stringify(payload) }),
  getEvent: (id) => request(`/events/${id}`),
  editEvent: (id, payload) => request(`/events/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteEvent: (id) => request(`/events/${id}`, { method: "DELETE" }),
  rsvpEvent: (id, response) => request(`/events/${id}/rsvp`, { method: "POST", body: JSON.stringify({ response }) }),

  // --- V5: Notifications ---
  listNotifications: (unreadOnly) => request(`/notifications${unreadOnly ? "?unreadOnly=true" : ""}`),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () => request("/notifications/read-all", { method: "POST" }),

  // --- V5: Unified search ---
  globalSearch: (q, page = 1) => request(`/search?q=${encodeURIComponent(q)}&page=${page}`),

  // --- V6: Payments ---
  paymentProviderInfo: () => request("/payments/provider-info"),
  sendMoney: (payload) => request("/payments/send", { method: "POST", body: JSON.stringify(payload) }),
  getPaymentStatus: (transactionId) => request(`/payments/send/${transactionId}/status`),

  createPaymentRequest: (payload) => request("/payments/requests", { method: "POST", body: JSON.stringify(payload) }),
  listPaymentRequests: (direction) => request(`/payments/requests${direction ? `?direction=${direction}` : ""}`),
  cancelPaymentRequest: (id) => request(`/payments/requests/${id}/cancel`, { method: "POST" }),
  rejectPaymentRequest: (id) => request(`/payments/requests/${id}/reject`, { method: "POST" }),
  payPaymentRequest: (id, payload) => request(`/payments/requests/${id}/pay`, { method: "POST", body: JSON.stringify(payload) }),

  getMyQR: () => request("/payments/qr/personal"),
  getRequestQR: (amount, note) => request("/payments/qr/request", { method: "POST", body: JSON.stringify({ amount, note }) }),
  decodeQR: (payload) => request("/payments/qr/decode", { method: "POST", body: JSON.stringify({ payload }) }),

  listTransactions: (filters = {}) => request(`/payments/transactions?${new URLSearchParams(filters).toString()}`),
  getTransactionDetail: (id) => request(`/payments/transactions/${id}`),

  createSplitBill: (payload) => request("/payments/split-bills", { method: "POST", body: JSON.stringify(payload) }),
  listSplitBills: () => request("/payments/split-bills"),
  getSplitBillDetail: (id) => request(`/payments/split-bills/${id}`),
  paySplitBillShare: (id, payload) => request(`/payments/split-bills/${id}/pay`, { method: "POST", body: JSON.stringify(payload) }),
  remindSplitBillParticipant: (id, targetUserId) => request(`/payments/split-bills/${id}/remind/${targetUserId}`, { method: "POST" }),

  requestRefund: (transactionId, payload) => request(`/payments/refunds/${transactionId}`, { method: "POST", body: JSON.stringify(payload) }),
  listRefunds: (transactionId) => request(`/payments/refunds/${transactionId}`),

  requestBusinessPayment: (businessId, payload) => request(`/payments/business/${businessId}/request`, { method: "POST", body: JSON.stringify(payload) }),
  listBusinessTransactions: (businessId, status) => request(`/payments/business/${businessId}/transactions${status ? `?status=${status}` : ""}`),
  getOrderPaymentStatus: (businessId, orderId) => request(`/payments/business/${businessId}/orders/${orderId}/status`),
  refundBusinessCustomer: (businessId, transactionId, payload) => request(`/payments/business/${businessId}/refund/${transactionId}`, { method: "POST", body: JSON.stringify(payload) }),

  // --- V7: AI Personal Assistant ---
  aiGetConversation: () => request("/ai/assistant/conversation"),
  aiClearConversation: () => request("/ai/assistant/conversation", { method: "DELETE" }),
  aiSendMessage: (text, chatId) => request("/ai/assistant/message", { method: "POST", body: JSON.stringify({ text, chatId }) }),

  aiListPendingActions: () => request("/ai/assistant/actions"),
  aiConfirmAction: (id) => request(`/ai/assistant/actions/${id}/confirm`, { method: "POST" }),
  aiCancelAction: (id) => request(`/ai/assistant/actions/${id}/cancel`, { method: "POST" }),

  aiSaveMemory: (payload) => request("/ai/assistant/memory", { method: "POST", body: JSON.stringify(payload) }),
  aiListMemory: () => request("/ai/assistant/memory"),
  aiDeleteMemory: (id) => request(`/ai/assistant/memory/${id}`, { method: "DELETE" }),
  aiClearAllMemory: () => request("/ai/assistant/memory", { method: "DELETE" }),

  aiListTasks: (done) => request(`/ai/assistant/tasks${done !== undefined ? `?done=${done}` : ""}`),
  aiDetectTask: (messageId) => request("/ai/assistant/tasks/detect", { method: "POST", body: JSON.stringify({ messageId }) }),
  aiToggleTask: (id) => request(`/ai/assistant/tasks/${id}/toggle`, { method: "POST" }),
  aiDeleteTask: (id) => request(`/ai/assistant/tasks/${id}`, { method: "DELETE" }),

  aiListNotes: (q) => request(`/ai/assistant/notes${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  aiDraftNote: (payload) => request("/ai/assistant/notes/draft", { method: "POST", body: JSON.stringify(payload) }),
  aiCreateNote: (payload) => request("/ai/assistant/notes", { method: "POST", body: JSON.stringify(payload) }),
  aiEditNote: (id, payload) => request(`/ai/assistant/notes/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  aiDeleteNote: (id) => request(`/ai/assistant/notes/${id}`, { method: "DELETE" }),

  aiListAudit: (page = 1) => request(`/ai/assistant/audit?page=${page}`),
  aiClearAudit: () => request("/ai/assistant/audit", { method: "DELETE" }),

  aiGetUsage: () => request("/ai/assistant/usage"),

  aiGetPreferences: () => request("/ai/assistant/preferences"),
  aiUpdatePreferences: (payload) => request("/ai/assistant/preferences", { method: "PATCH", body: JSON.stringify(payload) }),
  aiProviderStatus: () => request("/ai/assistant/preferences/provider"),

  aiAnalyzeDocument: (fileUrl, operation) => request("/ai/assistant/documents/analyze", { method: "POST", body: JSON.stringify({ fileUrl, operation }) }),
  aiDraftNoteFromDoc: (fileUrl) => request("/ai/assistant/documents/draft-note", { method: "POST", body: JSON.stringify({ fileUrl }) }),
  aiDraftTasksFromDoc: (fileUrl) => request("/ai/assistant/documents/draft-tasks", { method: "POST", body: JSON.stringify({ fileUrl }) }),

  aiPlanTrip: (payload) => request("/ai/assistant/planner/trip", { method: "POST", body: JSON.stringify(payload) }),
  aiPlanEvent: (payload) => request("/ai/assistant/planner/event", { method: "POST", body: JSON.stringify(payload) }),
  aiSavePlannedEvent: (payload) => request("/ai/assistant/planner/event/save", { method: "POST", body: JSON.stringify(payload) }),

  aiDailySummary2: () => request("/ai/assistant/daily-summary"),

  aiDetectCalendarEvent: (messageId) => request("/ai/assistant/calendar/detect", { method: "POST", body: JSON.stringify({ messageId }) }),

  aiAssessRisk: (text, hasPaymentRequest, hasQrPayload) => request("/ai/assistant/risk", { method: "POST", body: JSON.stringify({ text, hasPaymentRequest, hasQrPayload }) }),
};
