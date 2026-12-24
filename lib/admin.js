/* Owner-only pages (inbox, stats): checks the admin token, with a lockout after repeated wrong tries.
 * Requests carry the header  Authorization: Bearer <ADMIN_TOKEN>  (ADMIN_TOKEN is a secret you choose).
 */

import { visitorHash, count, hit } from "./limit.js";

// After this many wrong tokens in 15 minutes, a visitor is locked out until the window passes.
const MAX_FAILS = 10, FAIL_WINDOW = 15 * 60_000;

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** Returns null when the request may go on, or the response to send back. */
export async function guard(request, env) {
  if (!env.ADMIN_TOKEN || !env.DB) return json({ ok: false, error: "auth" }, 401);
  const visitor = await visitorHash(request, env);
  if (await count(env.DB, "auth-fail", visitor, FAIL_WINDOW) >= MAX_FAILS) return json({ ok: false, error: "locked" }, 429);
  if (await authorized(request, env)) return null;
  await hit(env.DB, "auth-fail", visitor);
  return json({ ok: false, error: "auth" }, 401);
}

async function authorized(request, env) {
  const got = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  // Compare hashes so the check takes the same time whatever was typed.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([got, env.ADMIN_TOKEN].map(s => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
