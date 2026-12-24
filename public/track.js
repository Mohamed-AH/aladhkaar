/* Visitor analytics: counts visits and which features are used, for the private stats page.
 * No cookies and nothing personal. Browsers with Do Not Track or Global Privacy Control are not counted.
 * Use: Track("export", { f: "pdf" }). Events are sent in small batches.
 */
(() => {
  "use strict";
  const off = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1"
    || !/^https?:$/.test(location.protocol) || navigator.webdriver;
  const page = /^\/make(\.html)?$/.test(location.pathname) ? "maker" : /^\/(index\.html)?$/.test(location.pathname) ? "landing" : "other";
  let queue = [], timer = null;

  function send() {
    clearTimeout(timer); timer = null;
    if (!queue.length) return;
    const lang = document.documentElement.lang;
    const body = JSON.stringify({ page, lang, events: queue.splice(0, 30) });
    let sent = false;
    try { sent = navigator.sendBeacon && navigator.sendBeacon("/api/track", new Blob([body], { type: "text/plain" })); } catch (_) {}
    if (!sent) { try { fetch("/api/track", { method: "POST", body, keepalive: true, credentials: "omit" }).catch(() => {}); } catch (_) {} }
    if (queue.length) send();
  }
  function Track(n, p) {
    if (off) return;
    queue.push(p ? { n, p } : { n });
    if (!timer) timer = setTimeout(send, 4000);
  }
  Track.flush = send;
  window.Track = Track;
  if (off) return;

  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") send(); });
  addEventListener("pagehide", send);

  // Where the visit came from: the other site's name only, never the full address.
  let ref = "";
  try { const r = new URL(document.referrer); if (r.host !== location.host) ref = r.host.replace(/^www\./, "").slice(0, 60); } catch (_) {}
  const utm = new URLSearchParams(location.search).get("utm_source");
  if (utm) ref = utm.slice(0, 40);
  let ret = 0;
  try { ret = localStorage.getItem("aladhkaar:seen") ? 1 : 0; localStorage.setItem("aladhkaar:seen", "1"); } catch (_) {}
  const app = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone ? 1 : 0;
  const src = /^#card=/.test(location.hash) ? "link" : undefined;
  Track("view", { ref, ret, app, src });
  setTimeout(send, 300); // the visit itself is sent at once, in case the visitor moves on quickly

  // Script errors, a few per page, so silent breakages show up on the stats page.
  let errors = 0;
  addEventListener("error", e => {
    if (errors++ >= 3 || !e.message) return;
    Track("error", { msg: `${e.message} @${(e.filename || "").split("/").pop()}:${e.lineno || 0}` });
  });
})();
