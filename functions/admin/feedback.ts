/**
 * The private feedback page: storystep.site/admin/feedback
 *
 * Built entirely on the server, so nothing about the results is in the website's
 * own code. It opens with the FEEDBACK_PASSWORD secret, set with:
 *   npx wrangler pages secret put FEEDBACK_PASSWORD --project-name storystep
 * Until that's set (12 characters or more) the page stays locked for everyone.
 * Changing the password signs out every browser.
 *
 *   GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD   the results (UK dates, both included)
 *   GET  ...&format=csv                   the same answers as a spreadsheet
 *   POST password=...  |  action=logout
 */
import { sameText, sha256Hex, type Env } from "../../server/social";

const PATH = "/admin/feedback";
const COOKIE = "storystep_feedback";
const SESSION_MS = 12 * 60 * 60 * 1000;
const MIN_PASSWORD = 12;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LATEST = 50;

const HEADERS = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow",
};

interface Answer {
  run_id: string;
  tour: string;
  tour_name: string;
  city: string;
  stop: number;
  answer: "up" | "down" | "skipped";
  at: number;
}

interface TourTotal {
  tour: string;
  tour_name: string;
  city: string;
  up: number;
  down: number;
  skipped: number;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const password = env.FEEDBACK_PASSWORD ?? "";
    if (password.length < MIN_PASSWORD) {
      return page("Feedback", `<h1>Not set up yet</h1><p>The password for this page hasn't been set, so it's locked.</p>`, 503);
    }
    if (request.method === "POST") return await handlePost(env, request, password);
    if (request.method !== "GET") return page("Feedback", "<h1>Not allowed</h1>", 405);
    if (!(await signedIn(request, password))) return loginPage();
    return await results(env, new URL(request.url));
  } catch (e) {
    console.error(e);
    return page("Feedback", "<h1>Something went wrong</h1><p>Try again in a minute.</p>", 500);
  }
};

// --- signing in -----------------------------------------------------------------

async function sign(text: string, password: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`storystep-feedback:${password}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signedIn(request: Request, password: string): Promise<boolean> {
  const cookies = request.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d{10,16})\\.([0-9a-f]{64})(?:;|$)`).exec(cookies);
  if (!match || Number(match[1]) < Date.now()) return false;
  return sameText(await sign(match[1], password), match[2]);
}

const cookie = (value: string, seconds: number) =>
  `${COOKIE}=${value}; Path=/admin; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;

const redirect = (setCookie: string) =>
  new Response(null, { status: 303, headers: { ...HEADERS, location: PATH, "set-cookie": setCookie } });

async function handlePost(env: Env, request: Request, password: string): Promise<Response> {
  // Only this page's own form.
  if (request.headers.get("origin") !== new URL(request.url).origin) return loginPage("Please sign in from this page.", 403);
  const form = new URLSearchParams((await request.text()).slice(0, 1000));
  if (form.get("action") === "logout") return redirect(cookie("", 0));

  const now = Date.now();
  // The address is scrambled with the password, so it can't be read back from the database.
  const who = await sign(`who:${request.headers.get("cf-connecting-ip") ?? "unknown"}`, password);
  await env.DB.prepare("DELETE FROM feedback_login_failures WHERE at < ?").bind(now - FAILURE_WINDOW_MS).run();
  const failures = await env.DB.prepare("SELECT COUNT(*) AS n FROM feedback_login_failures WHERE who = ?")
    .bind(who)
    .first<{ n: number }>();
  if ((failures?.n ?? 0) >= MAX_FAILURES) return loginPage("Too many tries. Wait 15 minutes, then try again.", 429);

  const given = form.get("password") ?? "";
  if (!sameText(await sha256Hex(given), await sha256Hex(password))) {
    await env.DB.prepare("INSERT INTO feedback_login_failures (who, at) VALUES (?, ?)").bind(who, now).run();
    return loginPage("That password isn't right.", 401);
  }
  const expires = String(now + SESSION_MS);
  return redirect(cookie(`${expires}.${await sign(expires, password)}`, SESSION_MS / 1000));
}

// --- dates ------------------------------------------------------------------------

const ukTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function ukParts(ms: number): { date: string; time: string } {
  const p = Object.fromEntries(ukTime.formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Midnight in the UK at the start of a date (plus `days`), or null if it isn't a date. */
function ukMidnight(date: string | null, days = 0): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days);
  if (!Number.isFinite(utc)) return null;
  // Summer time starts the UK's day an hour before midnight UTC.
  return ukParts(utc).time === "01:00" ? utc - 60 * 60 * 1000 : utc;
}

// --- results ------------------------------------------------------------------------

async function results(env: Env, url: URL): Promise<Response> {
  const from = ukMidnight(url.searchParams.get("from"));
  const until = ukMidnight(url.searchParams.get("to"), 1);
  const fromText = from === null ? "" : url.searchParams.get("from")!;
  const toText = until === null ? "" : url.searchParams.get("to")!;
  const range = [from ?? 0, until ?? Number.MAX_SAFE_INTEGER];

  if (url.searchParams.get("format") === "csv") {
    const { results: rows } = await env.DB.prepare("SELECT * FROM tour_feedback WHERE at >= ? AND at < ? ORDER BY at DESC")
      .bind(...range)
      .all<Answer>();
    return csv(rows);
  }

  const [totals, latest] = await Promise.all([
    env.DB.prepare(
      `SELECT tour, MAX(tour_name) AS tour_name, MAX(city) AS city,
              SUM(answer = 'up') AS up, SUM(answer = 'down') AS down, SUM(answer = 'skipped') AS skipped
       FROM tour_feedback WHERE at >= ? AND at < ? GROUP BY tour ORDER BY COUNT(*) DESC, tour_name`
    )
      .bind(...range)
      .all<TourTotal>(),
    env.DB.prepare("SELECT * FROM tour_feedback WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT ?")
      .bind(...range, LATEST)
      .all<Answer>(),
  ]);

  const sum = (key: "up" | "down" | "skipped") => totals.results.reduce((n, t) => n + t[key], 0);
  const up = sum("up");
  const down = sum("down");
  const query = new URLSearchParams({ ...(fromText && { from: fromText }), ...(toText && { to: toText }), format: "csv" });

  const tourRows = totals.results
    .map(
      (t) => `<tr><td><b>${esc(t.tour_name)}</b><small>${esc(t.city)}</small></td>
        <td class="n">${percent(t.up, t.down)}</td><td class="n">${t.up}</td><td class="n">${t.down}</td><td class="n">${t.skipped}</td></tr>`
    )
    .join("");
  const latestRows = latest.results
    .map((a) => {
      const when = ukParts(a.at);
      return `<tr><td>${LABELS[a.answer]}</td><td><b>${esc(a.tour_name)}</b><small>${esc(a.city)}, stop ${a.stop}</small></td>
        <td class="n">${when.date.split("-").reverse().join("/")}<small>${when.time}</small></td></tr>`;
    })
    .join("");
  const empty = `<p class="empty">No answers${fromText || toText ? " for these dates" : " yet"}.</p>`;

  return page(
    "Feedback",
    `<header><h1>Tour feedback</h1>
      <form method="post" action="${PATH}"><button class="quiet" name="action" value="logout">Sign out</button></form></header>
    <form class="filter" method="get" action="${PATH}">
      <label>From <input type="date" name="from" value="${fromText}"></label>
      <label>To <input type="date" name="to" value="${toText}"></label>
      <button>Show</button>${fromText || toText ? `<a href="${PATH}">All dates</a>` : ""}
    </form>
    <div class="cards">
      <div><strong>${up}</strong>Thumbs up</div>
      <div><strong>${down}</strong>Thumbs down</div>
      <div><strong>${percent(up, down)}</strong>Positive</div>
      <div><strong>${sum("skipped")}</strong>Skipped</div>
    </div>
    <h2>By tour</h2>
    ${tourRows ? `<table><tr><th>Tour</th><th class="n">Positive</th><th class="n">Up</th><th class="n">Down</th><th class="n">Skipped</th></tr>${tourRows}</table>` : empty}
    <h2>Latest answers</h2>
    ${latestRows ? `<table><tr><th>Answer</th><th>Tour</th><th class="n">When</th></tr>${latestRows}</table>` : empty}
    <p><a class="button" href="${PATH}?${esc(query.toString())}">Download CSV</a></p>
    <p class="note">Positive is thumbs up out of all thumbs; skipped isn't counted. Times are UK time.${
      latest.results.length === LATEST ? ` Showing the latest ${LATEST}; the CSV has them all.` : ""
    }</p>`
  );
}

const LABELS: Record<Answer["answer"], string> = { up: "👍 Up", down: "👎 Down", skipped: "Skipped" };

const percent = (up: number, down: number) => (up + down === 0 ? "–" : `${Math.round((up / (up + down)) * 100)}%`);

function csv(rows: Answer[]): Response {
  // A leading = + - @ would be run as a formula by a spreadsheet.
  const cell = (value: string | number) => `"${String(value).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const lines = rows.map((r) => {
    const when = ukParts(r.at);
    return [when.date, when.time, r.tour, r.tour_name, r.city, r.stop, r.answer, r.run_id].map(cell).join(",");
  });
  const head = "Date,Time (UK),Tour ID,Tour,City,Stop,Answer,Tour run";
  // The first character tells Excel the file is UTF-8, so accents survive.
  return new Response("﻿" + [head, ...lines].join("\r\n") + "\r\n", {
    headers: {
      ...HEADERS,
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="storystep-feedback.csv"',
    },
  });
}

// --- pages --------------------------------------------------------------------------

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function loginPage(message = "", status = 401): Response {
  return page(
    "Sign in",
    `<form class="login" method="post" action="${PATH}"><h1>Tour feedback</h1>
      ${message ? `<p class="error" role="alert">${esc(message)}</p>` : ""}
      <label>Password <input type="password" name="password" autocomplete="current-password" required autofocus></label>
      <button>Sign in</button></form>`,
    status
  );
}

function page(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title} | StoryStep</title><style>${STYLE}</style></head>
<body><main>${body}</main></body></html>`,
    { status, headers: { ...HEADERS, "content-type": "text/html; charset=utf-8" } }
  );
}

const STYLE = `
*{box-sizing:border-box}body{margin:0;background:#fff;color:#201613;font:16px/1.5 system-ui,sans-serif}
main{max-width:820px;margin:0 auto;padding:24px 20px 64px}
header{display:flex;justify-content:space-between;align-items:center;gap:16px}
h1{font-size:28px;margin:0}h2{font-size:20px;margin:40px 0 8px}
button,.button{display:inline-block;min-height:44px;padding:10px 20px;border:0;border-radius:12px;background:#b8461f;color:#fff;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
.quiet{background:none;color:#5c4b44;padding:10px 0}
a{color:#b8461f}input{display:block;min-height:44px;width:100%;padding:8px 12px;border:1px solid #cdb9ab;border-radius:10px;background:#fff;color:inherit;font:inherit}
label{font-size:14px;color:#5c4b44}
.filter{display:flex;flex-wrap:wrap;align-items:end;gap:12px;margin:20px 0}.filter a{padding:10px 0}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}
.cards div{border:1px solid #f3dcc9;border-radius:16px;padding:16px;color:#5c4b44;font-size:14px}
.cards strong{display:block;font-size:30px;line-height:1.2;color:#201613}
table{width:100%;border-collapse:collapse}th{font-size:13px;color:#5c4b44;text-align:left}
th,td{padding:12px 6px;border-bottom:1px solid #f3dcc9;vertical-align:top}.n{text-align:right;font-variant-numeric:tabular-nums}
small{display:block;color:#5c4b44}.empty,.note{color:#5c4b44}.note{font-size:14px}
.login{max-width:340px;margin:12vh auto 0;display:grid;gap:16px}.error{margin:0;color:#a3260f}
`;
