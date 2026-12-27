// BASE mirrors src/api.js's convention: a relative "/api" path that works with Vite's
// dev proxy (see vite.config.js) and with same-origin production deployments alike.
// VITE_API_URL remains available as an explicit override (e.g. splitting frontend/backend
// across different domains), but must no longer default to a hardcoded localhost:4000 —
// that broke every V8 feature (developer portal, admin dashboard, watch, AR/VR) as soon
// as the app was deployed anywhere other than a developer's own machine.
const BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

const auth = () => {
  const t = localStorage.getItem("pc_access_token");
  return t ? { Authorization: `Bearer ${t}` } : {};
};

// Same silent-refresh-then-retry behavior as src/api.js, so V8 screens don't 401 out
// from under the user every 15 minutes while the rest of the app stays logged in.
let refreshPromise = null;
async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise;
  const refreshToken = localStorage.getItem("pc_refresh_token");
  if (!refreshToken) throw new Error("No refresh token");

  refreshPromise = fetch(`${BASE}/auth/refresh`, {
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

async function req(path, opt = {}, isRetry = false) {
  const r = await fetch(BASE + path, {
    ...opt,
    headers: { "Content-Type": "application/json", ...auth(), ...(opt.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && d.code === "TOKEN_EXPIRED" && !isRetry) {
    await refreshAccessToken();
    return req(path, opt, true);
  }
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}

export const v8Api = {
  devMe: () => req('/developer/me'),
  devApps: () => req('/developer/apps'),
  devScopes: () => req('/developer/scopes'),
  createApp: p => req('/developer/apps', { method: 'POST', body: JSON.stringify(p) }),
  issueKey: id => req(`/developer/apps/${id}/keys`, { method: 'POST' }),
  rotateKey: id => req(`/developer/keys/${id}/rotate`, { method: 'POST' }),
  revokeKey: id => req(`/developer/keys/${id}/revoke`, { method: 'POST' }),
  adminMe: () => req('/admin/me'),
  analytics: () => req('/admin/analytics'),
  health: () => req('/admin/health'),
  audit: () => req('/admin/audit'),
  logs: () => req('/admin/logs'),
  users: () => req('/admin/users'),
  watchFeed: () => req('/watch/feed'),
  arvrSessions: () => req('/arvr/sessions'),
  createArvr: p => req('/arvr/sessions', { method: 'POST', body: JSON.stringify(p) }),
};
