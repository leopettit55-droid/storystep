/**
 * Mid-tour feedback ("Enjoying the tour so far?").
 *
 * POST /api/tour-feedback  { runId, tourId, stop, rating, at }
 *
 * Saves one anonymous rating per tour run: 1 to 5 stars, or null if skipped. Anyone taking a tour can send one,
 * but nothing here reads or changes answers: the results are only shown by
 * functions/admin/feedback.ts, behind a password. The tour's name and city
 * come from the server's own tour list, not from the phone.
 */
import { error, json, tourById, type Env } from "./social";

const MAX_BODY_CHARS = 1000;
/** More answers than this in a minute isn't real walkers; phones try again later. */
const MAX_PER_MINUTE = 120;
/** An answer given offline can arrive much later. */
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export async function recordTourFeedback(env: Env, req: Request): Promise<Response> {
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Too long");
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Handled below, with everything else that's missing.
  }

  const runId = body?.runId;
  if (typeof runId !== "string" || !/^[\w-]{16,40}$/.test(runId)) return error(400, "A tour run is needed");
  const tour = tourById(String(body?.tourId ?? ""));
  if (!tour) return error(400, "Unknown tour");
  const rating = body?.rating;
  const stars = typeof rating === "number" && Number.isInteger(rating) && rating >= 1 && rating <= 5;
  if (!stars && rating !== null) return error(400, "A rating from 1 to 5 is needed");
  const stop = Number(body?.stop);
  if (!Number.isInteger(stop) || stop < 1 || stop > tour.stops.length) return error(400, "Unknown stop");

  const now = Date.now();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM tour_ratings WHERE received_at > ?")
    .bind(now - 60_000)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_PER_MINUTE) return error(429, "Try again later");

  const sentAt = Number(body?.at);
  const at = Number.isFinite(sentAt) && sentAt > now - MAX_AGE_MS && sentAt <= now + 60_000 ? Math.round(sentAt) : now;

  // The first answer for a run stands: a repeat (or anyone trying to change it) is ignored.
  await env.DB.prepare(
    `INSERT OR IGNORE INTO tour_ratings (run_id, tour, tour_name, city, stop, rating, at, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(runId, tour.id, tour.name, tour.city, stop, rating, at, now)
    .run();
  return json({ ok: true });
}
