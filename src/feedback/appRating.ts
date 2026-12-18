import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { track } from "../analytics";
import { isOnline, subscribeOnline } from "../offline/connectivity";
import { apiUrl } from "../social/api";
import { countsAsVisit, randomRunId, type FeedbackRating } from "./tourFeedback";

/**
 * "Rate our app": 1 to 5 stars, asked once per device after 30 seconds on StoryStep
 * (src/components/AppRatingPrompt.tsx shows it). Anonymous: a random code made on the
 * device, never an account, name or location. Like the tour question, the rating is kept
 * on the device until the server has it (server/appRating.ts).
 */

/** Seconds on StoryStep (with the app or page in view) before asking. */
export const APP_RATING_AFTER_SECONDS = 30;

const ASKED_KEY = "storystep.appRating.asked";
const PENDING_KEY = "storystep.appRating.pending";
const SEND_TIMEOUT_MS = 10_000;
const RETRY_MS = 60_000;

interface PendingRating {
  id: string;
  rating: FeedbackRating;
  at: number;
}

/** Answered or skipped on this device before: never asked again. */
export async function appRatingAsked(): Promise<boolean> {
  return (await AsyncStorage.getItem(ASKED_KEY).catch(() => null)) === "1";
}

/** Held here too, in case the device won't save it (private browsing, storage full). */
let unsent: PendingRating | null = null;

async function readPending(): Promise<PendingRating | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) ?? "null") as PendingRating | null;
    if (saved?.id) return saved;
  } catch {
    // Nothing usable saved.
  }
  return unsent;
}

/** True once the server has it (or never will accept it), so it needn't be sent again. */
async function send(rating: PendingRating): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(apiUrl("/api/app-rating"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(rating),
      signal: controller.signal,
    });
    return res.ok || res.status === 400 || res.status === 413;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let flushing = false;
let retry: ReturnType<typeof setTimeout> | null = null;

async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  if (retry) clearTimeout(retry);
  retry = null;
  try {
    const pending = await readPending();
    if (!pending) return;
    if (isOnline() && (await send(pending))) {
      unsent = null;
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
    } else {
      retry = setTimeout(() => void flush(), RETRY_MS);
    }
  } finally {
    flushing = false;
  }
}

/** Keeps the rating and sends it in the background. Never throws and never needs waiting for. */
export function recordAppRating(rating: FeedbackRating): void {
  void AsyncStorage.setItem(ASKED_KEY, "1").catch(() => {});
  if (!countsAsVisit()) return;
  track("app_rating", { rating, skipped: rating === null });
  unsent = { id: randomRunId(), rating, at: Date.now() };
  void AsyncStorage.setItem(PENDING_KEY, JSON.stringify(unsent))
    .catch(() => {})
    .then(flush);
}

let started = false;
/** Sends a rating left from earlier, and again whenever the connection or the app comes back. */
export function startAppRatingSync(): void {
  if (started) return;
  started = true;
  void flush();
  subscribeOnline((online) => {
    if (online) void flush();
  });
  AppState.addEventListener("change", (state) => {
    if (state === "active") void flush();
  });
}
