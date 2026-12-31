import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import V8Dashboard from "./v8/V8Dashboard.jsx";

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || "Unexpected error" };
  }
  componentDidCatch(error) {
    console.error("[Chatnova ErrorBoundary]", error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: "100dvh", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center", padding: 24,
          background: "#0B141A", color: "#E9EDEF", textAlign: "center",
          fontFamily: "Inter, system-ui, sans-serif",
        }}>
          <div style={{
            width: 60, height: 60, borderRadius: 18,
            background: "linear-gradient(135deg, #00A884 0%, #008069 100%)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 28, marginBottom: 16,
          }}>⚡</div>
          <h1 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 800 }}>Something went wrong</h1>
          <p style={{ margin: "0 0 18px", fontSize: 13.5, color: "#8696A0", maxWidth: 420 }}>
            {this.state.message}
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              background: "linear-gradient(135deg, #00A884 0%, #008069 100%)",
              color: "#fff", border: "none", borderRadius: 12,
              padding: "11px 22px", fontWeight: 700, fontSize: 14, cursor: "pointer",
            }}
          >
            Reload Chatnova
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const isV8 = new URLSearchParams(window.location.search).get("v8") === "1";

// Lightweight global frontend error diagnostics (never logs tokens or message contents)
if (typeof window !== "undefined") {
  window.addEventListener("error", (e) => {
    console.error("[Chatnova RuntimeError]", e.message || e.error?.message || "Unknown error");
  });
  window.addEventListener("unhandledrejection", (e) => {
    console.warn("[Chatnova UnhandledRejection]", e.reason?.message || String(e.reason || "Unknown"));
  });
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary>
      {isV8 ? <V8Dashboard /> : <App />}
    </AppErrorBoundary>
  </React.StrictMode>
);

// Register passive sw.js (chatnova-shell-v5) so Chrome/Android offer PWA "Install app"
// with ZERO skipWaiting(), ZERO clients.claim(), and ZERO forced mid-session reloads.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    if ("caches" in window) {
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => /^chatnova-shell-v[1-4]$/.test(k)).map((k) => caches.delete(k))))
        .catch(() => {});
    }
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
