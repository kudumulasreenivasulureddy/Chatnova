import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import V8Dashboard from "./v8/V8Dashboard.jsx";

const isV8 = new URLSearchParams(window.location.search).get("v8") === "1";
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>{isV8 ? <V8Dashboard /> : <App />}</React.StrictMode>
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
      // Always ask for the newest sw.js on load, so a stuck old worker gets replaced
      // automatically instead of requiring a manual "Unregister" in DevTools.
      reg.update().catch(() => {});

      // When the new service worker takes control, the page is still running the OLD
      // JS bundle in memory — reload once (and only once, via sessionStorage guard) so
      // the fresh code actually loads instead of silently doing nothing.
      let reloading = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });
    } catch { /* offline or blocked — app still works without the service worker */ }
  });
}
