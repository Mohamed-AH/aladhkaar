/* /api/messages: your inbox of contact form messages.
 *   GET   ?status=new|done|all   list the latest messages
 *   POST  { id, status }          mark a message done, new, or spam
 * Requires the header  Authorization: Bearer <ADMIN_TOKEN>  (ADMIN_TOKEN is a secret you choose).
 */

import { guard, json } from "../../lib/admin.js";

// Messages older than this are deleted (see the privacy note on the site).
const KEEP_MS = 365 * 86400_000;

export async function onRequestGet({ request, env }) {
  const denied = await guard(request, env);
  if (denied) return denied;
  await env.DB.prepare("DELETE FROM messages WHERE created_at < ?").bind(Date.now() - KEEP_MS).run();
  const status = new URL(request.url).searchParams.get("status") || "new";
  const q = status === "all"
    ? env.DB.prepare("SELECT id, created_at, type, name, email, message, lang, country, status FROM messages ORDER BY created_at DESC LIMIT 300")
    : env.DB.prepare("SELECT id, created_at, type, name, email, message, lang, country, status FROM messages WHERE status = ? ORDER BY created_at DESC LIMIT 300").bind(status);
  const { results } = await q.all();
  return json({ ok: true, messages: results });
}

export async function onRequestPost({ request, env }) {
  const denied = await guard(request, env);
  if (denied) return denied;
  let body;
  try { body = await request.json(); } catch { return json({ ok: false }, 400); }
  const status = ["new", "done", "spam"].includes(body.status) ? body.status : null;
  if (!status || !Number.isInteger(body.id)) return json({ ok: false }, 400);
  await env.DB.prepare("UPDATE messages SET status = ? WHERE id = ?").bind(status, body.id).run();
  return json({ ok: true });
}

