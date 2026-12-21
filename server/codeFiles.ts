/**
 * The site's code files (/_expo/*, /vendor/*). For anything missing, Cloudflare Pages sends the
 * home page as a normal answer that browsers keep for hours. For a few seconds after a deploy
 * the new code file can be missing, and a browser that kept the page in its place showed a blank
 * site. So a page sent in place of a code file becomes a "not found" that nobody saves.
 */
export async function serveCodeFile(next: () => Promise<Response>): Promise<Response> {
  const res = await next();
  if (!res.headers.get("content-type")?.includes("text/html")) return res;
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
