/**
 * "Ask your guide" (tours with enableInteractiveGuide): a visitor types a
 * question at a stop, Claude answers in the chosen guide's voice from that
 * stop's script, and Google Cloud Text-to-Speech reads the answer out.
 *
 *   POST /api/guide-answer  { question, currentStop, tourId, guideId, language?, spoken?, history? }
 *     -> { audioUrl, transcript, duration, source, cached, language }
 *
 * Talk mode (src/components/TalkToPip.tsx) sends `spoken`, plus the last few questions and
 * answers as `history` so follow-ups make sense. A spoken question in a language the guides
 * don't narrate is answered in it as text only, and the phone reads it out.
 *
 * Only tours with `enableInteractiveGuide` (src/content) are answered: the
 * build writes those tours' stop scripts into tours.generated.json.
 *
 * Secrets (wrangler pages secret put …): ANTHROPIC_API_KEY, GOOGLE_TTS_API_KEY.
 * Answers are cached in KV (PHOTOS, "qa:" keys) next to the question limit.
 * Without Claude the guide gives a pre-written reply; without text-to-speech
 * the answer comes back as text only (audioUrl null); if the cache or limit
 * store fails, it carries on without them. Every question logs one
 * "guide-answer" line — question, answer, Claude tokens, voice characters and
 * seconds, timings — for latency and cost (`wrangler pages deployment tail`).
 */
import Anthropic from "@anthropic-ai/sdk";
import { guideVoice, isNarrationLanguage } from "../src/guides/voices";
import { error, json, tourById, type Env, type TourMeta } from "./social";

/** Haiku for speed and cost: answers are short and grounded in the stop's script. */
const MODEL = "claude-haiku-4-5";
/** Answers are spoken, so keep them short enough to listen to on the spot. */
const MAX_WORDS = 70;
const MAX_QUESTION_CHARS = 300;
/** Questions per visitor (IP) per stop, per hour. */
const PER_STOP_LIMIT = 5;
/** Talk mode: how much of the conversation is sent back for follow-up questions. */
const MAX_HISTORY = 3;
const MAX_HISTORY_ANSWER_CHARS = 800;
const RATE_WINDOW_S = 60 * 60;
/** Answers to the same question at the same stop are reused for a month. */
const CACHE_TTL_S = 30 * 24 * 60 * 60;

/** Each guide's character. Their voices are in src/guides/voices.ts. */
export const GUIDES: Record<string, { name: string; persona: string }> = {
  scout: { name: "Scout", persona: "the StoryStep original, warm, inviting and friendly" },
  pip: { name: "Pip", persona: "a cheerful penguin, upbeat and bubbly" },
  hoot: { name: "Professor Hoot", persona: "a wise old owl, measured, authoritative and scholarly" },
  ollie: { name: "Ollie", persona: "a young explorer, playful, cheeky and adventurous" },
};

type Stop = TourMeta["stops"][number];
export type Source = "claude" | "fallback";
export interface Cached {
  transcript: string;
  audio: string | null;
}

export async function answerGuideQuestion(
  env: Env,
  req: Request,
  waitUntil: (p: Promise<unknown>) => void
): Promise<Response> {
  const body = await req.json<Record<string, unknown>>().catch(() => null);
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, MAX_QUESTION_CHARS) : "";
  const tour = typeof body?.tourId === "string" ? tourById(body.tourId) : undefined;
  const guideId = typeof body?.guideId === "string" && body.guideId in GUIDES ? body.guideId : "scout";
  const stopNumber = Number(body?.currentStop);
  // Answers come in the walker's language where the guides speak it, else English.
  const language = typeof body?.language === "string" && isNarrationLanguage(body.language) ? body.language : "en";
  const spoken = body?.spoken === true;
  const history = spoken ? readHistory(body?.history) : [];
  const answerIn =
    spoken && typeof body?.language === "string" && /^[a-z]{2}$/.test(body.language) ? body.language : language;
  if (question.length < (answerIn === "zh" ? 2 : 3)) return error(400, "Ask a question first");
  if (!tour?.interactiveGuide) return error(404, "Ask your guide isn't available on this tour");
  const stop = Number.isInteger(stopNumber) ? tour.stops[stopNumber - 1] : undefined;
  if (!stop?.script) return error(400, "Unknown stop");

  const log: Record<string, unknown> = { event: "guide-answer", tour: tour.id, stop: stop.id, guide: guideId, language, question };
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  const rateKey = `qa:rate:${ip}:${tour.id}:${stop.id}`;
  try {
    const asked = Number((await env.PHOTOS.get(rateKey)) ?? 0);
    if (asked >= PER_STOP_LIMIT) {
      console.log(JSON.stringify({ ...log, limited: true }));
      return json({ error: "That's all the questions for this stop. Try again at the next one!", code: "limit" }, 429);
    }
    await env.PHOTOS.put(rateKey, String(asked + 1), { expirationTtl: RATE_WINDOW_S });
  } catch (e) {
    // The limit is a guard, not the feature: if the store is down, still answer.
    log.rateLimitError = e instanceof Error ? e.message : String(e);
  }

  // The voice is in the key, so a new voice doesn't replay answers recorded in the old one.
  const cacheKey = `qa:answer:${tour.id}:${stop.id}:${guideId}${language === "en" ? "" : `:${language}`}:${voiceTag(guideId, language)}:${await hash(normalise(question))}`;
  // A follow-up only makes sense within its own conversation, so those aren't shared.
  const shareable = history.length === 0 && answerIn === language;
  const cached = !shareable ? null : await env.PHOTOS.get<Cached>(cacheKey, "json").catch((e: unknown) => {
    log.cacheError = e instanceof Error ? e.message : String(e);
    return null;
  });
  if (cached) {
    const answer = { ...reply(cached, "claude", true), language };
    console.log(JSON.stringify({ ...log, cached: true, answer: cached.transcript, voiceSeconds: answer.duration }));
    return json(answer);
  }

  const started = Date.now();
  const { text: transcript, source } = await writeAnswer(env, tour, stop, guideId, answerIn, question, history, spoken, log);
  log.claudeMs = Date.now() - started;
  const ttsStarted = Date.now();
  // Pre-written replies are only in the guides' own languages.
  const said = source === "claude" ? answerIn : language;
  const audio = said === language ? await speak(env, transcript, guideId, language, log) : null;
  log.ttsMs = Date.now() - ttsStarted;
  log.ttsChars = audio ? transcript.length : 0;
  const answer = { ...reply({ transcript, audio }, source, false), language: said };
  console.log(JSON.stringify({ ...log, cached: false, source, answer: transcript, voiceSeconds: answer.duration }));

  // Only keep real answers that came with their audio.
  if (source === "claude" && audio && shareable) {
    waitUntil(
      env.PHOTOS.put(cacheKey, JSON.stringify({ transcript, audio } satisfies Cached), { expirationTtl: CACHE_TTL_S }).catch(
        (e: unknown) => console.warn("guide-answer: couldn't save the answer", e)
      )
    );
  }
  return json(answer);
}

export function reply({ transcript, audio }: Cached, source: Source, cached: boolean) {
  return {
    audioUrl: audio ? `data:audio/mpeg;base64,${audio}` : null,
    transcript,
    duration: audio ? mp3Seconds(audio) : 0,
    source,
    cached,
  };
}

interface Exchange {
  question: string;
  answer: string;
}

/** The last few exchanges of a spoken conversation, as sent by the phone. */
function readHistory(value: unknown): Exchange[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-MAX_HISTORY).flatMap((h: Partial<Record<string, unknown>> | null) => {
    const question = typeof h?.question === "string" ? h.question.trim().slice(0, MAX_QUESTION_CHARS) : "";
    const answer = typeof h?.answer === "string" ? h.answer.trim().slice(0, MAX_HISTORY_ANSWER_CHARS) : "";
    return question && answer ? [{ question, answer }] : [];
  });
}

async function writeAnswer(
  env: Env,
  tour: TourMeta,
  stop: Stop,
  guideId: string,
  language: string,
  question: string,
  history: Exchange[],
  spoken: boolean,
  log: Record<string, unknown>
): Promise<{ text: string; source: Source }> {
  const guide = GUIDES[guideId];
  if (!env.ANTHROPIC_API_KEY) {
    log.claudeError = "no key";
    return { text: fallbackAnswer(stop, language), source: "fallback" };
  }
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 20_000 });
  const stopNumber = tour.stops.indexOf(stop) + 1;
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 400,
      system:
        `You are ${guide.name}, ${guide.persona}, a tour guide on StoryStep's walking tour of ${tour.name}, ${tour.city}. ` +
        `Answer the visitor's question about ${stop.name} (stop ${stopNumber} of ${tour.stops.length}) in your distinctive voice. ` +
        // The opening stop holds the tour's key facts (who, when), so it comes along to every stop.
        (stopNumber > 1 ? `At the start of the tour you told them:\n\n<tour_intro>\n${tour.stops[0].script}\n</tour_intro>\n\n` : "") +
        `This is what you've just told them at this stop:\n\n<stop_script>\n${stop.script}\n</stop_script>\n\n` +
        `Keep answers under ${MAX_WORDS} words: answer the question first, in two to four short sentences, and let your ` +
        `character come through in how you say it rather than in extra lines. They're read aloud, so write plain spoken sentences with no lists, headings, ` +
        `markdown or emoji. Only give a date, number or name if it's in the scripts above or you're certain of it; ` +
        `if you're not sure, say so plainly rather than guess. Answer only what was asked. ` +
        (language === "es" ? `Answer in Spanish as spoken in Spain, using informal tú, whatever language the question is in. ` : "") +
        (!isNarrationLanguage(language)
          ? `Answer in ${new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? "English"}. `
          : "") +
        (spoken
          ? `The question was spoken and turned into text, so a name may be misheard: go by what they most likely meant. `
          : "") +
        `If the question has nothing to do with the tour, or isn't suitable for a family audience, ` +
        `gently bring them back to what's around them.`,
      messages: [
        ...history.flatMap((h) => [
          { role: "user" as const, content: h.question },
          { role: "assistant" as const, content: h.answer },
        ]),
        { role: "user", content: `${question}\n\nStop: ${stop.name}. Tour: ${tour.name}.` },
      ],
    });
    log.inputTokens = response.usage.input_tokens;
    log.outputTokens = response.usage.output_tokens;
    log.model = response.model;
    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join(" ")
      // It's spoken and shown as plain text: drop any markdown emphasis that slips through.
      .replace(/[*_#`]+/g, "")
      .trim();
    if (response.stop_reason === "refusal" || !text) {
      log.claudeError = response.stop_reason === "refusal" ? "refusal" : "empty";
      return { text: fallbackAnswer(stop, language), source: "fallback" };
    }
    return { text, source: "claude" };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) log.claudeError = "rate limited";
    else if (e instanceof Anthropic.AuthenticationError) log.claudeError = "bad key";
    else if (e instanceof Anthropic.APIError) log.claudeError = `api ${e.status}`;
    else log.claudeError = e instanceof Error ? e.message : String(e);
    return { text: fallbackAnswer(stop, language), source: "fallback" };
  }
}

/** When Claude can't answer: a friendly line plus the stop's opening fact. */
function fallbackAnswer(stop: Stop, language = "en"): string {
  const opening = (stop.script ?? "").split(/(?<=[.!?])\s+/)[0] ?? "";
  if (language === "es") return `¡Buena pregunta! Ahora mismo no puedo comprobarlo, pero aquí tienes algo sobre ${stop.name}: ${opening}`.trim();
  return `Good question! I can't look that up right now, but here's something about ${stop.name}: ${opening}`.trim();
}

/** Which voice a guide has now, for cache keys. */
export function voiceTag(guideId: string, language: string): string {
  const voice = guideVoice(language, guideId as Parameters<typeof guideVoice>[1]);
  return `${voice.name}@${voice.speakingRate}${voice.pitch ? `^${voice.pitch}` : ""}`;
}

/** The answer as MP3 (base64), or null if text-to-speech isn't set up or fails. */
export async function speak(env: Env, text: string, guideId: string, language: string, log: Record<string, unknown>): Promise<string | null> {
  if (!env.GOOGLE_TTS_API_KEY) {
    log.ttsError = "no key";
    return null;
  }
  const voice = guideVoice(language, guideId as Parameters<typeof guideVoice>[1]);
  try {
    const res = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GOOGLE_TTS_API_KEY },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: voice.languageCode, name: voice.name },
        audioConfig: { audioEncoding: "MP3", speakingRate: voice.speakingRate, ...(voice.pitch ? { pitch: voice.pitch } : {}) },
      }),
    });
    if (!res.ok) {
      log.ttsError = `google ${res.status}: ${(await res.text()).slice(0, 200)}`;
      return null;
    }
    const data = await res.json<{ audioContent?: string }>();
    return data.audioContent ?? null;
  } catch (e) {
    log.ttsError = e instanceof Error ? e.message : String(e);
    return null;
  }
}

/** Length of a constant-bitrate MP3, from its first frame header. */
function mp3Seconds(base64: string): number {
  const bytes = Uint8Array.from(atob(base64.slice(0, 4096)), (c) => c.charCodeAt(0));
  const total = Math.floor((base64.length * 3) / 4);
  // MPEG-2/2.5 Layer III bitrates (kbps), which is what 24 kHz speech uses; MPEG-1 for 32–48 kHz.
  const V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) continue;
    const mpeg1 = (bytes[i + 1] & 0x18) === 0x18;
    const kbps = (mpeg1 ? V1 : V2)[bytes[i + 2] >> 4];
    if (kbps) return Math.round(((total - i) * 8) / (kbps * 1000) * 10) / 10;
  }
  return 0;
}

export const normalise = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, "").replace(/\s+/g, " ").trim();

export async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
