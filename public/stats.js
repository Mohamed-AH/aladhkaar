/* Private stats page: reads /api/stats with the admin token (the same one as the inbox). */
(() => {
  "use strict";
  const $ = s => document.querySelector(s);
  const D = window.Design || {};
  let token = sessionStorage.getItem("inboxToken") || "", days = 30, adhkar = null;

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => (n == null ? 0 : n).toLocaleString("en");
  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
  const regions = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch (_) { return null; } })();
  const languages = (() => { try { return new Intl.DisplayNames(["en"], { type: "language" }); } catch (_) { return null; } })();

  // Plain names for the ids the site uses.
  const designName = id => {
    if (id === "continue") return "Continued a saved card";
    if (id === "shared") return "Opened a shared card";
    const d = [...(D.DESIGNS || []), ...(D.THEMES || [])].find(x => x.id === id);
    return d && d.name ? d.name.en : id || "(unknown)";
  };
  const NAMES = {
    pdf: "PDF", png: "Images (PNG)", print: "Print", share: "Share image",
    a4: "A4", a5: "A5", a3: "A3", phone: "Phone", square: "Square", story: "Story",
    both: "Morning and evening", morning: "Morning", evening: "Evening",
    auto: "Auto", fit: "Fit to pages", m: "Medium", l: "Large", xl: "Huge",
    pattern: "Pattern", border: "Border", figure: "Silhouette", colors: "Custom colours", title: "Own title",
    reorder: "Reordered adhkar", removed: "Removed some adhkar", footer: "Footer", translation: "Translation",
    counts: "Repeat counts", numbers: "Numbering", sources: "Sources", credit: "Site credit", multicolor: "Multicolour",
    fullQuran: "Full Ayat al-Kursi", colRule: "Column line",
    theme: "Colour theme", accent: "Accent colour", bg: "Background colour", font: "Arabic font", titleFont: "Title font",
    place: "Pattern placement", strength: "Pattern strength", pose: "Silhouette pose", figStyle: "Silhouette style", skin: "Skin tone",
    figSize: "Silhouette size", figSide: "Silhouette side", figY: "Silhouette height", pageSize: "Page size", textSize: "Text size",
    fitPages: "Number of pages", cols: "Columns", borderColor: "Border colour", borderWeight: "Border weight", borderGap: "Border gap",
    order: "Drag to reorder", off: "Switch adhkar on/off", mode: "Morning / evening",
    page1: "Ready card, page 1 (image)", page2: "Ready card, page 2 (image)",
    copy: "Copied share link", whatsapp: "WhatsApp", telegram: "Telegram", x: "X", facebook: "Facebook", email: "Email",
    save: "Saved to My cards", link: "Copied card link", file: "Downloaded card file", import: "Opened a card file",
    dhikr: "Dhikr suggestion", idea: "Idea", problem: "Problem", other: "Other"
  };
  const name = k => k == null || k === "" ? "(none)" : NAMES[k] || String(k);
  const country = k => !k ? "Unknown" : k === "T1" ? "Tor" : (regions && regions.of(k)) || k;
  const language = k => !k ? "Unknown" : (languages && languages.of(k)) || k;
  const ref = k => !k ? "Direct or app" : k;
  const dhikr = id => {
    const a = adhkar && adhkar.find(x => String(x.id) === String(id));
    if (!a) return { text: "#" + id };
    const words = a.ar.replace(/[\u064B-\u0652\u0670]/g, "").split(/\s+/).slice(0, 5).join(" ");
    return { text: `#${id} ${words}…`, ar: true };
  };

  /* ---------- Pieces ---------- */
  function bars(rows, { label = name, total, empty = "No data yet.", ar } = {}) {
    if (!rows || !rows.length) return `<p class="empty">${empty}</p>`;
    const max = Math.max(...rows.map(r => r.n), 1);
    return `<div class="bars">${rows.map(r => {
      const l = label(r.k);
      const text = typeof l === "object" ? l.text : l;
      const lang = (typeof l === "object" && l.ar) || ar ? ' lang="ar"' : "";
      const share = total ? `<small>${pct(r.n, total)}%</small>` : "";
      return `<div class="row" title="${esc(text)}: ${fmt(r.n)}${total ? ` (${pct(r.n, total)}%)` : ""}"><span class="k"${lang}>${esc(text)}</span>` +
        `<span class="track"><span class="fill" style="width:${(100 * r.n / max).toFixed(1)}%"></span></span><span class="n">${fmt(r.n)}${share}</span></div>`;
    }).join("")}</div>`;
  }
  const panel = (title, sub, body, wide) => `<section class="panel${wide ? " wide" : ""}"><h2>${esc(title)}</h2>${sub ? `<p class="sub">${esc(sub)}</p>` : ""}${body}</section>`;

  function kpi(label, value, prev, suffix = "") {
    let delta = "";
    if (prev != null) {
      if (!prev && !value) delta = "";
      else if (!prev) delta = `<span class="delta up">new</span>`;
      else {
        const d = Math.round(100 * (value - prev) / prev);
        delta = `<span class="delta ${d > 0 ? "up" : d < 0 ? "down" : ""}">${d > 0 ? "▲" : d < 0 ? "▼" : ""} ${Math.abs(d)}% vs previous</span>`;
      }
    }
    return `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${fmt(value)}${suffix}</div>${delta}</div>`;
  }

  // Visitors and savers per day: two lines on one count axis, with a crosshair tooltip.
  function lineChart(daily, from, to) {
    const map = new Map(daily.map(r => [r.day, r]));
    const pts = [];
    for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 86400_000) {
      const day = new Date(t).toISOString().slice(0, 10), r = map.get(day) || {};
      pts.push({ day, v: r.v || 0, s: r.s || 0 });
    }
    const W = 1000, H = 240, L = 40, R = 12, T = 10, B = 26;
    const max = Math.max(4, ...pts.map(p => p.v));
    const step = niceStep(max / 4), top = Math.ceil(max / step) * step;
    const x = i => L + (pts.length < 2 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1));
    const y = v => T + (H - T - B) * (1 - v / top);
    const path = key => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
    let grid = "";
    for (let v = 0; v <= top; v += step) grid += `<line class="${v ? "gridline" : "base"}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    const every = Math.max(1, Math.ceil(pts.length / 8));
    const dfmt = d => new Date(d + "T00:00:00Z").toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
    let ticks = "";
    pts.forEach((p, i) => { if (i % every === 0) ticks += `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${dfmt(p.day)}</text>`; });
    const dots = pts.length <= 31 ? pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="3" fill="var(--s1)"/><circle cx="${x(i)}" cy="${y(p.s)}" r="3" fill="var(--s2)"/>`).join("") : "";
    const table = `<details><summary>Show as table</summary><table><thead><tr><th>Day</th><th class="r">Visitors</th><th class="r">Saved a card</th></tr></thead><tbody>${
      pts.slice().reverse().map(p => `<tr><td>${dfmt(p.day)}</td><td class="r">${fmt(p.v)}</td><td class="r">${fmt(p.s)}</td></tr>`).join("")}</tbody></table></details>`;
    const html = `<div class="legend"><span><i style="background:var(--s1)"></i>Visitors</span><span><i style="background:var(--s2)"></i>Saved a card</span></div>
      <div class="chart" id="daily"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visitors and saved cards per day">${grid}${ticks}
      <path d="${path("v")}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>
      <path d="${path("s")}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round"/>${dots}
      <line id="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--ink-3)" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/>
      <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="hit"/></svg><div class="tip" id="tip" hidden></div></div>${table}`;
    return { html, bind() {
      const svg = $("#daily svg"), tip = $("#tip"), cross = $("#cross");
      const move = e => {
        const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) * W / r.width;
        const i = Math.max(0, Math.min(pts.length - 1, Math.round(pts.length < 2 ? 0 : (sx - L) / ((W - L - R) / (pts.length - 1)))));
        const p = pts[i];
        cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
        tip.hidden = false;
        tip.innerHTML = `<b>${dfmt(p.day)}</b><br><i style="background:var(--s1)"></i>Visitors ${fmt(p.v)}<br><i style="background:var(--s2)"></i>Saved a card ${fmt(p.s)}`;
        tip.style.left = (x(i) * r.width / W) + "px"; tip.style.top = (y(p.v) * r.height / H - 8) + "px";
      };
      const out = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
      svg.addEventListener("pointermove", move); svg.addEventListener("pointerleave", out);
    } };
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
    const f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }

  function funnel(t) {
    const steps = [
      ["All visitors", t.visitors], ["Opened the card maker", t.maker], ["Started a card (picked a design)", t.started],
      ["Changed something", t.edited], ["Saved, printed or shared a card", t.saved]
    ];
    const max = Math.max(1, t.visitors);
    return `<div class="bars funnel">${steps.map(([k, n], i) => {
      const prev = i ? steps[i - 1][1] : null;
      const drop = prev ? `<small>${pct(n, prev)}% of previous</small>` : "";
      return `<div class="row" title="${esc(k)}: ${fmt(n)}"><span class="k">${esc(k)}</span><span class="track"><span class="fill" style="width:${(100 * n / max).toFixed(1)}%"></span></span><span class="n">${fmt(n)}${drop}</span></div>`;
    }).join("")}</div><p class="sub" style="margin-top:8px">Ready-made card downloads from the home page: ${fmt(t.readyVisitors)} visitors (${fmt(t.readys)} files).</p>`;
  }

  // Designs: how often each is picked, and how often it ends up saved.
  function designs(picked, saved) {
    const ids = [...new Set([...picked.map(r => r.k), ...saved.map(r => r.k)])];
    if (!ids.length) return `<p class="empty">No data yet.</p>`;
    const P = Object.fromEntries(picked.map(r => [r.k, r.n])), S = Object.fromEntries(saved.map(r => [r.k, r.n]));
    ids.sort((a, b) => (S[b] || 0) - (S[a] || 0) || (P[b] || 0) - (P[a] || 0));
    return `<table><thead><tr><th>Design</th><th class="r">Picked</th><th class="r">Saved</th><th class="r">Saved per pick</th></tr></thead><tbody>${
      ids.map(id => `<tr><td>${esc(designName(id))}</td><td class="r">${fmt(P[id] || 0)}</td><td class="r">${fmt(S[id] || 0)}</td><td class="r">${P[id] ? ((S[id] || 0) / P[id]).toFixed(1) : "—"}</td></tr>`).join("")}</tbody></table>
      <p class="sub" style="margin-top:6px">Saved counts include later edits of the colours. A design that is picked often but rarely saved may not look as good once filled.</p>`;
  }

  /* ---------- Suggestions worked out from the numbers ---------- */
  function insights(d) {
    const t = d.totals, out = [];
    if (t.visitors < 30) out.push(`Only ${fmt(t.visitors)} visitors in this period, so treat the numbers below as early signs, not conclusions.`);
    const steps = [["opening the card maker", t.visitors, t.maker], ["picking a design", t.maker, t.started], ["changing anything", t.started, t.edited], ["saving the card", t.edited, t.saved]];
    const worst = steps.filter(s => s[1] >= 10).map(s => ({ s, lost: 100 - pct(s[2], s[1]) })).sort((a, b) => b.lost - a.lost)[0];
    if (worst && worst.lost > 0) out.push(`The biggest drop is at <b>${worst.s[0]}</b>: ${worst.lost}% of people at the step before don't go on. That's the best place to improve first.`);
    if (t.maker) out.push(`${pct(t.saved, t.maker)}% of visitors who open the maker leave with a card (saved, printed or shared).`);
    const savedDev = Object.fromEntries((d.deviceSaved || []).map(r => [r.k, r.n])), dev = Object.fromEntries((d.device || []).map(r => [r.k, r.n]));
    if (dev.phone >= 20 && dev.computer >= 20) {
      const p = pct(savedDev.phone || 0, dev.phone), c = pct(savedDev.computer || 0, dev.computer);
      if (Math.abs(p - c) >= 5) out.push(`${p}% of phone visitors save a card, against ${c}% on computers. ${p < c ? "The phone editor may need work." : "Computers convert less: check the desktop layout."}`);
    }
    const exp = t.exports || 0;
    if (exp >= 10) {
      const top = d.designSaved[0];
      if (top) out.push(`<b>${esc(designName(top.k))}</b> is the most saved design (${pct(top.n, exp)}% of saves). More designs in that style are likely to be welcome.`);
      const social = d.size.filter(r => ["phone", "story", "square"].includes(r.k)).reduce((a, r) => a + r.n, 0);
      out.push(`${pct(social, exp)}% of saved cards are phone or social sizes and ${100 - pct(social, exp)}% are for print.`);
      const off = d.off[0];
      if (off && pct(off.n, exp) >= 25) out.push(`<span lang="ar">${esc(dhikr(off.k).text)}</span> is switched off in ${pct(off.n, exp)}% of saved cards. Consider placing it lower by default, or checking its text.`);
      const fig = d.features.find(r => r.k === "figure");
      if (fig) out.push(`${pct(fig.n, exp)}% of saved cards have a silhouette.`);
    }
    if (t.fails && pct(t.fails, t.fails + exp) >= 3) {
      const f = d.fails[0];
      out.push(`${pct(t.fails, t.fails + exp)}% of save attempts fail${f ? `, most often <b>${esc(f.k)}</b>` : ""}. Worth fixing soon.`);
    }
    if (t.errors) out.push(`${fmt(t.errors)} script errors were reported. See "Problems" below.`);
    const drafts = d.lang.filter(r => ["ur", "id", "ms", "tr", "fr", "bn"].includes(r.k));
    if (drafts[0] && pct(drafts[0].n, t.visitors) >= 5) out.push(`${pct(drafts[0].n, t.visitors)}% of visitors use the site in ${esc(language(drafts[0].k))}. That translation is still a first draft, so a native review would pay off.`);
    const src = d.ref.filter(r => r.k)[0];
    if (src) out.push(`The top source of visitors is <b>${esc(src.k)}</b> (${fmt(src.n)} visitors).`);
    if (d.medianSecs != null && exp >= 10) out.push(`Half of the saves happen within ${Math.max(1, Math.round(d.medianSecs / 60))} minute${Math.round(d.medianSecs / 60) > 1 ? "s" : ""} of opening the maker.`);
    if (t.visitors) out.push(`${pct(t.ret, t.visitors)}% of visitors had been here before, and ${pct(t.app, t.visitors)}% use the installed app.`);
    const probs = (d.messages || []).find(r => r.k === "problem");
    if (probs) out.push(`${fmt(probs.n)} ${probs.n === 1 ? "message reports" : "messages report"} a problem through the contact form. Check the <a href="inbox">inbox</a>.`);
    return out.length ? `<ul class="insights">${out.map(s => `<li>${s}</li>`).join("")}</ul>` : `<p class="empty">Not enough data yet.</p>`;
  }

  /* ---------- Page ---------- */
  function render(d) {
    const t = d.totals, p = d.prev, exp = t.exports || 0;
    const chart = lineChart(d.daily, d.from, d.to);
    const sh = d.shares;
    $("#app").innerHTML = `
      <div class="kpis">
        ${kpi("Visitors", t.visitors, p.visitors)}
        ${kpi("Started a card", t.started, p.started)}
        ${kpi("Saved a card", t.saved, p.saved)}
        ${kpi("Of maker visitors who save", pct(t.saved, t.maker), p.maker ? pct(p.saved, p.maker) : null, "%")}
        ${kpi("Ready-made downloads", t.readys, p.readys)}
      </div>
      <div class="grid">
        ${panel("What the numbers suggest", "Worked out from this period.", insights(d), true)}
        ${panel("Visitors per day", "A visitor is counted once a day.", chart.html, true)}
        ${panel("From visit to card", "Visitors who reached each step.", funnel(t), true)}
        ${panel("Designs", "Which designs are picked, and which end up saved.", designs(d.designPicked, d.designSaved))}
        ${panel("How cards are saved", `${fmt(exp)} saves in this period.`, bars(d.format, { total: exp }))}
        ${panel("Page sizes", "Of saved cards.", bars(d.size, { total: exp }))}
        ${panel("Features on saved cards", "Share of saved cards that use each.", bars(d.features, { total: exp }))}
        ${panel("Controls people change", "Visitors who changed each, at least once.", bars(d.edits, { total: t.edited }))}
        ${panel("Adhkar switched off", "Share of saved cards without each dhikr.", bars(d.off.slice(0, 15), { label: dhikr, total: exp }))}
        ${panel("Adhkar moved to the top", "When people reorder, the first three on their card.", bars(d.top.slice(0, 12), { label: dhikr }))}
        ${panel("Time of day", "Of saved cards.", bars(d.mode, { total: exp }))}
        ${panel("Columns and text size", "Of saved cards.", bars([...d.cols.map(r => ({ k: r.k === "auto" ? "Columns: auto" : `Columns: ${r.k}`, n: r.n })), ...d.textSize.map(r => ({ k: "Text: " + name(r.k), n: r.n }))], { label: k => k, total: exp }))}
        ${panel("Number of adhkar on a card", "", bars(d.count.slice().sort((a, b) => b.k - a.k).slice(0, 12), { label: k => `${k} adhkar` }))}
        ${panel("Ready-made downloads", "Files from the home page.", bars(d.ready) + bars(d.readyLang, { label: k => k === "ar" ? "Arabic only" : "Arabic + English" }))}
        ${panel("Sharing and My cards", sh ? `${fmt(sh.made)} share links made, opened ${fmt(sh.opens)} times.` : "", bars([...d.links, ...d.cards, ...d.src.filter(r => r.k === "link").map(r => ({ k: "Visitors who opened a shared card", n: r.n }))]))}
        ${panel("Where visitors come from", "", bars(d.ref, { label: ref, total: t.visitors }))}
        ${panel("Countries", "", bars(d.country, { label: country, total: t.visitors }))}
        ${panel("Languages", "Language of the site when they visited.", bars(d.lang, { label: language, total: t.visitors }))}
        ${panel("Devices", "", bars(d.device, { label: k => ({ phone: "Phone", tablet: "Tablet", computer: "Computer" }[k] || k), total: t.visitors }))}
        ${panel("Problems", `${fmt(t.fails)} failed saves, ${fmt(t.errors)} script errors.`,
          bars(d.fails, { label: k => k, empty: "No failed saves." }) + (d.failMsgs.length ? `<p class="sub" style="margin:10px 0 4px">Failure messages</p>` + bars(d.failMsgs, { label: k => k || "(none)" }) : "") +
          `<p class="sub" style="margin:10px 0 4px">Script errors</p>` + bars(d.errors, { label: k => k, empty: "None." }))}
        ${panel("Contact messages", "Read them in the inbox.", bars(d.messages, { empty: "No messages." }) + `<p class="sub" style="margin-top:8px"><a href="inbox">Open the inbox</a></p>`)}
        ${sh && sh.top.length ? panel("Most opened share links", "All time.", `<table><thead><tr><th>Link</th><th>Design</th><th class="r">Opens</th></tr></thead><tbody>${
          sh.top.map(r => `<tr><td><a href="/c/${esc(r.id)}" target="_blank" rel="noopener">/c/${esc(r.id)}</a></td><td>${esc(designName(r.d))}</td><td class="r">${fmt(r.opens)}</td></tr>`).join("")}</tbody></table>`) : ""}
      </div>
      <p class="foot">${esc(d.from)} to ${esc(d.to)} (UTC). No cookies or personal data: a visitor is a daily hash that can't be traced back, and visitors with Do Not Track are not counted. Events are kept for 13 months.</p>`;
    chart.bind();
  }

  function show(loggedIn) { $("#login").hidden = loggedIn; $("#app").hidden = !loggedIn; $("#periods").hidden = !loggedIn; $("#logout").hidden = !loggedIn; }
  function signOut(msg) { sessionStorage.removeItem("inboxToken"); token = ""; show(false); $("#app").innerHTML = ""; $("#note").textContent = msg || ""; }

  async function load() {
    $("#note").textContent = "Loading…";
    if (!adhkar) fetch("data/adhkar.json").then(r => r.json()).then(j => { adhkar = j.adhkar; }).catch(() => {});
    const res = await fetch("/api/stats?days=" + days, { headers: { Authorization: "Bearer " + token } }).catch(() => null);
    if (!res) { $("#note").textContent = "Couldn't reach the server."; return; }
    if (res.status === 429) return signOut("Too many wrong tokens. Try again in 15 minutes.");
    if (res.status === 401) return signOut("That token didn't work.");
    const d = await res.json().catch(() => null);
    if (!d || !d.ok) { $("#note").textContent = "Something went wrong loading the stats."; return; }
    sessionStorage.setItem("inboxToken", token); show(true); $("#note").textContent = "";
    if (!adhkar) { try { adhkar = (await (await fetch("data/adhkar.json")).json()).adhkar; } catch (_) {} }
    render(d);
  }

  $("#login").addEventListener("submit", e => { e.preventDefault(); token = $("#token").value.trim(); if (token) load(); });
  document.querySelectorAll("#periods .tab").forEach(b => b.addEventListener("click", () => {
    days = Number(b.dataset.days);
    document.querySelectorAll("#periods .tab").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    load();
  }));
  $("#logout").addEventListener("click", () => signOut());
  token ? load() : show(false);
})();
