/* POST /api/track  { lang, events: [{ n: "export", p: { f: "pdf", ... } }, ...] }
 * Records what visitors do, for the private stats page (/stats). No cookies, no IP addresses:
 * a visitor is a hash of salt + day + IP + browser, so the same person can't be followed from one day to the next.
 * Browsers that send Do Not Track or Global Privacy Control are not counted.
 */

import { setupEvents, KEEP_DAYS } from "../../lib/events.js";

const LANGS = ["en", "ar", "ur", "id", "ms", "tr", "fr", "bn"];
const PAGES = ["landing", "maker", "other"];
// Which details each event may carry. Anything else is dropped.
const PROPS = {
  view: ["ref", "ret", "app", "src"],
  design: ["d"],
  edit: ["k"],
  export: ["f", "size", "d", "cols", "ts", "mode", "pages", "n", "off", "top", "feat", "secs"],
  export_fail: ["f", "err"],
  ready: ["file", "l"],
  link: ["k"],
  cards: ["k"],
  lang: ["to"],
  contact: ["t"],
  error: ["msg"]
};
const MAX_EVENTS = 30, PER_MINUTE = 200;
const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|python|curl|wget/i;

const ok = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

// A small per-server counter is enough to stop one visitor flooding the table.
const recent = new Map();
function tooMany(visitor, n) {
  const minute = Math.floor(Date.now() / 60_000);
  if (recent.size > 5000) recent.clear();
  const r = recent.get(visitor);
  if (!r || r.minute !== minute) { recent.set(visitor, { minute, n }); return false; }
  r.n += n;
  return r.n > PER_MINUTE;
}

function sameSite(request) {
  const host = new URL(request.url).host;
  const from = request.headers.get("Origin") || request.headers.get("Referer");
  if (!from) return false;
  try { return new URL(from).host === host; } catch { return false; }
}

const deviceOf = ua => /iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua) ? "tablet"
  : /Mobi|iPhone|iPod|Android|Opera Mini|IEMobile/i.test(ua) ? "phone" : "computer";

function cleanValue(v, max) {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") return v.slice(0, max);
  if (Array.isArray(v)) return v.slice(0, 40).filter(x => typeof x === "string" || typeof x === "number").map(x => String(x).slice(0, 24));
  return undefined;
}

function cleanProps(name, p) {
  if (!p || typeof p !== "object") return null;
  const out = {};
  for (const k of PROPS[name]) {
    if (!(k in p)) continue;
    const v = cleanValue(p[k], k === "msg" || k === "err" ? 120 : 60);
    if (v !== undefined && v !== "") out[k] = v;
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

export async function onRequestPost({ request, env }) {
  if (!env.DB || !sameSite(request)) return ok();
  if (request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1") return ok();
  const ua = request.headers.get("User-Agent") || "";
  if (!ua || BOTS.test(ua)) return ok();

  let body;
  try { body = JSON.parse((await request.text()).slice(0, 20000)); } catch { return ok(); }
  const list = Array.isArray(body && body.events) ? body.events.slice(0, MAX_EVENTS) : [];
  if (!list.length) return ok();

  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.IP_SALT || "aladhkaar"}|${day}|${ip}|${ua}`));
  const visitor = [...new Uint8Array(digest)].slice(0, 8).map(b => b.toString(16).padStart(2, "0")).join("");
  if (tooMany(visitor, list.length)) return ok();

  const lang = LANGS.includes(body.lang) ? body.lang : null;
  const page = PAGES.includes(body.page) ? body.page : "other";
  const country = (request.cf && request.cf.country) || null;
  const device = deviceOf(ua);

  await setupEvents(env.DB);
  const insert = env.DB.prepare("INSERT INTO events (day, at, name, page, lang, country, device, visitor, props) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const rows = list.filter(e => e && Object.prototype.hasOwnProperty.call(PROPS, e.n))
    .map(e => insert.bind(day, now, e.n, page, lang, country, device, visitor, cleanProps(e.n, e.p)));
  if (!rows.length) return ok();
  if (Math.random() < 0.01) {
    const cutoff = new Date(now - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
    rows.push(env.DB.prepare("DELETE FROM events WHERE day < ?").bind(cutoff));
  }
  await env.DB.batch(rows);
  return ok();
}
