/**
 * "Rate our app" (src/feedback/appRating.ts).
 *
 * POST /api/app-rating  { id, rating, at }
 *
 * Saves one anonymous rating per device: 1 to 5 stars, or null if skipped. Anyone can send
 * one, but nothing here reads or changes ratings: the results are only shown by
 * functions/admin/feedback.ts, behind a password.
 */
import { error, json, type Env } from "./social";

const MAX_BODY_CHARS = 500;
/** More ratings than this in a minute isn't real visitors; phones try again later. */
const MAX_PER_MINUTE = 120;
/** A rating given offline can arrive much later. */
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export async function recordAppRating(env: Env, req: Request): Promise<Response> {
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Too long");
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Handled below, with everything else that's missing.
  }

  const id = body?.id;
  if (typeof id !== "string" || !/^[\w-]{16,40}$/.test(id)) return error(400, "An id is needed");
  const rating = body?.rating;
  const stars = typeof rating === "number" && Number.isInteger(rating) && rating >= 1 && rating <= 5;
  if (!stars && rating !== null) return error(400, "A rating from 1 to 5 is needed");

  const now = Date.now();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM app_ratings WHERE received_at > ?")
    .bind(now - 60_000)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_PER_MINUTE) return error(429, "Try again later");

  const sentAt = Number(body?.at);
  const at = Number.isFinite(sentAt) && sentAt > now - MAX_AGE_MS && sentAt <= now + 60_000 ? Math.round(sentAt) : now;

  // The first rating from a device stands: a repeat (or anyone trying to change it) is ignored.
  await env.DB.prepare("INSERT OR IGNORE INTO app_ratings (id, rating, at, received_at) VALUES (?, ?, ?, ?)")
    .bind(id, rating, at, now)
    .run();
  return json({ ok: true });
}
