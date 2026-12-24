/* GET /api/stats?days=7|30|90|365  ->  the numbers for the private stats page (/stats).
 * Requires the header  Authorization: Bearer <ADMIN_TOKEN>, like the inbox.
 */

import { guard, json } from "../../lib/admin.js";
import { setupEvents } from "../../lib/events.js";

const dayStr = ms => new Date(ms).toISOString().slice(0, 10);

export async function onRequestGet({ request, env }) {
  const denied = await guard(request, env);
  if (denied) return denied;
  await setupEvents(env.DB);

  const asked = Number(new URL(request.url).searchParams.get("days"));
  const days = [7, 30, 90, 365].includes(asked) ? asked : 30;
  const now = Date.now();
  const from = dayStr(now - (days - 1) * 86400_000), to = dayStr(now);
  const prevFrom = dayStr(now - (2 * days - 1) * 86400_000), prevTo = dayStr(now - days * 86400_000);
  const DB = env.DB, P = "day >= ?1 AND day <= ?2";

  // Counts of one detail of one event, e.g. which format people export to.
  const by = (name, key, distinct = false, limit = 12) => DB.prepare(
    `SELECT json_extract(props, ?3) AS k, ${distinct ? "COUNT(DISTINCT visitor)" : "COUNT(*)"} AS n
     FROM events WHERE ${P} AND name = ?4 GROUP BY k ORDER BY n DESC LIMIT ${limit}`).bind(from, to, "$." + key, name);
  // Counts of the items in a list detail, e.g. which adhkar were switched off.
  const each = (name, key, limit = 40) => DB.prepare(
    `SELECT j.value AS k, COUNT(*) AS n FROM events, json_each(events.props, ?3) AS j
     WHERE ${P} AND events.name = ?4 GROUP BY k ORDER BY n DESC LIMIT ${limit}`).bind(from, to, "$." + key, name);
  // Visitors by a column: country, lang or device.
  const col = (c, limit = 12) => DB.prepare(
    `SELECT ${c} AS k, COUNT(DISTINCT visitor) AS n FROM events WHERE ${P} GROUP BY k ORDER BY n DESC LIMIT ${limit}`).bind(from, to);
  const totals = (a, b) => DB.prepare(`SELECT
      COUNT(DISTINCT visitor) AS visitors,
      COUNT(DISTINCT CASE WHEN name = 'view' AND page = 'landing' THEN visitor END) AS landing,
      COUNT(DISTINCT CASE WHEN page = 'maker' THEN visitor END) AS maker,
      COUNT(DISTINCT CASE WHEN name = 'design' THEN visitor END) AS started,
      COUNT(DISTINCT CASE WHEN name = 'edit' THEN visitor END) AS edited,
      COUNT(DISTINCT CASE WHEN name = 'export' THEN visitor END) AS saved,
      COUNT(DISTINCT CASE WHEN name = 'ready' THEN visitor END) AS readyVisitors,
      COUNT(DISTINCT CASE WHEN name = 'view' AND json_extract(props, '$.ret') = 1 THEN visitor END) AS ret,
      COUNT(DISTINCT CASE WHEN name = 'view' AND json_extract(props, '$.app') = 1 THEN visitor END) AS app,
      SUM(name = 'export') AS exports, SUM(name = 'export_fail') AS fails, SUM(name = 'ready') AS readys,
      SUM(name = 'error') AS errors
    FROM events WHERE day >= ?1 AND day <= ?2`).bind(a, b);

  const queries = {
    totals: totals(from, to),
    prev: totals(prevFrom, prevTo),
    daily: DB.prepare(`SELECT day, COUNT(DISTINCT visitor) AS v, COUNT(DISTINCT CASE WHEN name = 'export' THEN visitor END) AS s
      FROM events WHERE ${P} GROUP BY day ORDER BY day`).bind(from, to),
    designPicked: by("design", "d"),
    designSaved: by("export", "d"),
    format: by("export", "f"),
    size: by("export", "size"),
    cols: by("export", "cols"),
    textSize: by("export", "ts"),
    mode: by("export", "mode"),
    pages: by("export", "pages"),
    count: by("export", "n", false, 30),
    features: each("export", "feat"),
    off: each("export", "off"),
    top: each("export", "top"),
    edits: by("edit", "k", true, 30),
    ready: by("ready", "file"),
    readyLang: by("ready", "l"),
    links: by("link", "k"),
    cards: by("cards", "k"),
    langChange: by("lang", "to"),
    contact: by("contact", "t"),
    ref: DB.prepare(`SELECT json_extract(props, '$.ref') AS k, COUNT(DISTINCT visitor) AS n FROM events
      WHERE ${P} AND name = 'view' AND k IS NOT NULL AND k != '' GROUP BY k ORDER BY n DESC LIMIT 15`).bind(from, to),
    referred: DB.prepare(`SELECT COUNT(DISTINCT visitor) AS n FROM events
      WHERE ${P} AND name = 'view' AND json_extract(props, '$.ref') IS NOT NULL`).bind(from, to),
    src: by("view", "src", true),
    deviceSaved: DB.prepare(`SELECT device AS k, COUNT(DISTINCT visitor) AS n FROM events WHERE ${P} AND name = 'export'
      GROUP BY k ORDER BY n DESC`).bind(from, to),
    country: col("country"),
    lang: col("lang"),
    device: col("device"),
    fails: DB.prepare(`SELECT json_extract(props, '$.f') || ' · ' || device AS k, COUNT(*) AS n
      FROM events WHERE ${P} AND name = 'export_fail' GROUP BY k ORDER BY n DESC LIMIT 10`).bind(from, to),
    failMsgs: by("export_fail", "err", false, 8),
    errors: by("error", "msg", false, 10),
    secs: DB.prepare(`SELECT json_extract(props, '$.secs') AS s FROM events WHERE ${P} AND name = 'export'
      AND json_extract(props, '$.secs') IS NOT NULL ORDER BY at DESC LIMIT 3000`).bind(from, to)
  };
  const names = Object.keys(queries);
  const results = await DB.batch(names.map(k => queries[k]));
  const out = { ok: true, days, from, to };
  names.forEach((k, i) => { out[k] = results[i].results; });
  out.totals = out.totals[0]; out.prev = out.prev[0];
  // Visitors with no other site before them came straight in (typed the address, a bookmark, an app).
  const direct = out.totals.visitors - out.referred[0].n;
  if (direct > 0) out.ref = [...out.ref, { k: null, n: direct }].sort((a, b) => b.n - a.n);
  delete out.referred;
  const secs = out.secs.map(r => r.s).filter(s => s >= 0 && s < 7200).sort((a, b) => a - b);
  out.medianSecs = secs.length ? secs[Math.floor(secs.length / 2)] : null;
  delete out.secs;

  // Contact messages and share links live in their own tables, which may not exist yet.
  const since = now - days * 86400_000;
  try {
    out.messages = (await DB.prepare("SELECT type AS k, COUNT(*) AS n FROM messages WHERE created_at >= ? GROUP BY type ORDER BY n DESC").bind(since).all()).results;
  } catch { out.messages = []; }
  try {
    const [made, top] = await DB.batch([
      DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(opens), 0) AS opens FROM shares WHERE created_at >= ?").bind(since),
      DB.prepare("SELECT id, opens, json_extract(card, '$.theme') AS d, created_at FROM shares WHERE opens > 0 ORDER BY opens DESC LIMIT 8")
    ]);
    out.shares = { made: made.results[0].n, opens: made.results[0].opens, top: top.results };
  } catch { out.shares = null; }
  return json(out);
}
