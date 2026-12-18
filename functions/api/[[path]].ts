/**
 * StoryStep's social server: every /api/* request on the website lands here
 * (Cloudflare Pages Functions) and is handed to the code in server/.
 *
 *   POST /api/register       server/social.ts
 *   POST /api/completions    server/completions.ts
 *   GET  /api/leaderboard    server/leaderboard.ts
 *   *    /api/photos/...     server/photos.ts
 *   *    /api/duo/...        server/duo.ts (Walk with a friend)
 *   POST /api/guide-answer   server/guideAnswer.ts (Ask your guide)
 *   POST /api/foodstep-question  server/foodStepAnswer.ts (FoodStep's Ask your guide)
 *   POST /api/foodstep-intro  server/foodStepIntro.ts (Scout's spoken welcome on a FoodStep map)
 *   POST /api/tour-feedback  server/tourFeedback.ts (star rating after stop 2)
 *   POST /api/app-rating     server/appRating.ts ("Rate our app", after 30 seconds)
 *   POST /api/email-signup   server/emailSignup.ts ("Get new tours by email", optional)
 *   GET  /api/purchase       server/purchases.ts (confirms a paid tour with Stripe)
 */
import { recordCompletion } from "../../server/completions";
import { handleDuo } from "../../server/duo";
import { answerFoodStepQuestion } from "../../server/foodStepAnswer";
import { foodStepIntro } from "../../server/foodStepIntro";
import { answerGuideQuestion } from "../../server/guideAnswer";
import { getLeaderboard } from "../../server/leaderboard";
import { handlePhotos } from "../../server/photos";
import { confirmPurchase } from "../../server/purchases";
import { cleanName, createUser, error, json, preflight, type Env } from "../../server/social";
import { recordTourFeedback } from "../../server/tourFeedback";
import { recordAppRating } from "../../server/appRating";
import { recordEmailSignup } from "../../server/emailSignup";

async function register(env: Env, req: Request): Promise<Response> {
  const body = await req.json<Record<string, unknown>>().catch(() => null);
  const name = cleanName(body?.name);
  if (!name) return error(400, "A name is needed");
  const { user, key } = await createUser(env, name);
  return json({ userId: user.id, key });
}

export const onRequest: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (request.method === "OPTIONS") return preflight();
  const [route, ...rest] = new URL(request.url).pathname.split("/").filter(Boolean).slice(1);
  try {
    if (route === "register" && rest.length === 0) {
      return request.method === "POST" ? register(env, request) : error(405, "Use POST");
    }
    if (route === "completions" && rest.length === 0) {
      return request.method === "POST" ? recordCompletion(env, request) : error(405, "Use POST");
    }
    if (route === "leaderboard" && rest.length === 0) {
      return request.method === "GET" ? getLeaderboard(env, request, waitUntil) : error(405, "Use GET");
    }
    if (route === "photos") return handlePhotos(env, request, rest);
    if (route === "duo") return handleDuo(env, request, rest);
    if (route === "guide-answer" && rest.length === 0) {
      return request.method === "POST" ? answerGuideQuestion(env, request, waitUntil) : error(405, "Use POST");
    }
    if (route === "foodstep-question" && rest.length === 0) {
      return request.method === "POST" ? answerFoodStepQuestion(env, request, waitUntil) : error(405, "Use POST");
    }
    if (route === "foodstep-intro" && rest.length === 0) {
      return request.method === "POST" ? foodStepIntro(env, request, waitUntil) : error(405, "Use POST");
    }
    if (route === "tour-feedback" && rest.length === 0) {
      return request.method === "POST" ? recordTourFeedback(env, request) : error(405, "Use POST");
    }
    if (route === "app-rating" && rest.length === 0) {
      return request.method === "POST" ? recordAppRating(env, request) : error(405, "Use POST");
    }
    if (route === "email-signup" && rest.length === 0) {
      return request.method === "POST" ? recordEmailSignup(env, request) : error(405, "Use POST");
    }
    if (route === "purchase" && rest.length === 0) {
      return request.method === "GET" ? confirmPurchase(env, request) : error(405, "Use GET");
    }
    return error(404, "Not found");
  } catch (e) {
    console.error(e);
    return error(500, "Something went wrong");
  }
};
