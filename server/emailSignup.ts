/**
 * "Get new tours by email" (src/components/EmailSignup.web.tsx).
 *
 * POST /api/email-signup  { email, language }
 *
 * Saves an email address someone chose to give, for news about new tours. Anyone can
 * add one, but nothing here reads them back: they're only shown on
 * functions/admin/feedback.ts, behind a password.
 */
import { error, json, type Env } from "./social";

const MAX_BODY_CHARS = 500;
/** More sign-ups than this in a minute isn't real visitors. */
const MAX_PER_MINUTE = 60;
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

export async function recordEmailSignup(env: Env, req: Request): Promise<Response> {
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Too long");
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Handled below.
  }

  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL.test(email)) return error(400, "A valid email is needed");
  const language = typeof body?.language === "string" && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(body.language) ? body.language : "en";

  const now = Date.now();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_signups WHERE received_at > ?")
    .bind(now - 60_000)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_PER_MINUTE) return error(429, "Try again later");

  await env.DB.prepare("INSERT OR IGNORE INTO email_signups (email, language, received_at) VALUES (?, ?, ?)")
    .bind(email, language, now)
    .run();
  return json({ ok: true });
}
