import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";
import { track } from "../analytics";
import type { Area } from "../content";
import { isDemoWalk } from "../demo/demoWalk";
import { isOnline, subscribeOnline } from "../offline/connectivity";
import { apiUrl } from "../social/api";

/**
 * Mid-tour feedback: "Enjoying the tour so far?" (1 to 5 stars), asked once per tour run when
 * stop 2's story finishes (ActiveTourScreen shows the card). Answers are
 * anonymous: a random code for the run, never an account, name or location.
 *
 * An answer is kept on the phone until the server has it, so a lost signal
 * never holds up the tour. The run's code is also what stops one that's sent
 * twice from being counted twice (server/tourFeedback.ts).
 */

/** The stop whose story ending brings up the question. */
export const FEEDBACK_STOP = 2;

/** 1 to 5 stars, or null for "Skip". */
export type FeedbackRating = number | null;

export interface FeedbackRun {
  runId: string;
  /** waiting: stop 2 not finished yet. due: finished, not answered. done: answered or skipped. */
  status: "waiting" | "due" | "done";
}

interface PendingAnswer {
  runId: string;
  tourId: string;
  stop: number;
  rating: FeedbackRating;
  at: number;
}

const runKey = (areaId: string) => `storystep.feedback.run.${areaId}`;
const PENDING_KEY = "storystep.feedback.pending";
const SEND_TIMEOUT_MS = 10_000;
const RETRY_MS = 60_000;

export function randomRunId(): string {
  const bytes = new Uint8Array(16);
  // The phone apps have no crypto built in; this only needs to be unlikely to repeat.
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => (bytes[i] = Math.floor(Math.random() * 256)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function saveFeedbackRun(areaId: string, run: FeedbackRun): void {
  void AsyncStorage.setItem(runKey(areaId), JSON.stringify(run)).catch(() => {});
}

/** A tour started from the beginning: a new run, so the question can be asked again. */
export function newFeedbackRun(areaId: string): FeedbackRun {
  const run: FeedbackRun = { runId: randomRunId(), status: "waiting" };
  saveFeedbackRun(areaId, run);
  return run;
}

/** A tour continued (after a refresh, or later): the same run as before. */
export async function resumeFeedbackRun(areaId: string): Promise<FeedbackRun> {
  try {
    const run = JSON.parse((await AsyncStorage.getItem(runKey(areaId))) ?? "null") as FeedbackRun | null;
    if (run?.runId && run.status) return run;
  } catch {
    // Unreadable: treated as a new run.
  }
  return newFeedbackRun(areaId);
}

// --- sending -----------------------------------------------------------------------

/** Also held here, in case the phone won't save it (private browsing, storage full). */
let unsent: PendingAnswer[] = [];

async function readPending(): Promise<PendingAnswer[]> {
  let saved: PendingAnswer[] = [];
  try {
    saved = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) ?? "[]");
  } catch {
    // Nothing usable saved.
  }
  return [...saved, ...unsent.filter((a) => !saved.some((b) => b.runId === a.runId))];
}

const writePending = (answers: PendingAnswer[]) =>
  AsyncStorage.setItem(PENDING_KEY, JSON.stringify(answers)).catch(() => {});

/** True once the server has it (or never will accept it), so it needn't be sent again. */
async function send(answer: PendingAnswer): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(apiUrl("/api/tour-feedback"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(answer),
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
    for (const answer of await readPending()) {
      if (!isOnline() || !(await send(answer))) break;
      unsent = unsent.filter((a) => a.runId !== answer.runId);
      // Read again: another answer may have been added while this one was sending.
      await writePending((await readPending()).filter((a) => a.runId !== answer.runId));
    }
    // A weak signal doesn't always count as offline, so don't rely on it "coming back".
    if ((await readPending()).length > 0) retry = setTimeout(() => void flush(), RETRY_MS);
  } finally {
    flushing = false;
  }
}

/** Demo walks aren't real visitors; they only count on a computer running the site locally, for testing. */
export const countsAsVisit = () =>
  !isDemoWalk() || (Platform.OS === "web" && typeof window !== "undefined" && window.location.hostname === "localhost");

/** Keeps the answer and sends it in the background. Never throws and never needs waiting for. */
export function recordFeedback(area: Area, runId: string, rating: FeedbackRating): void {
  if (!countsAsVisit()) return;
  track("tour_feedback", { tour_id: area.id, tour_name: area.name, city: area.city, stop: FEEDBACK_STOP, rating, skipped: rating === null, run_id: runId });
  const item: PendingAnswer = { runId, tourId: area.id, stop: FEEDBACK_STOP, rating, at: Date.now() };
  unsent.push(item);
  void readPending().then(writePending).then(flush).catch(() => {});
}

let started = false;
/** Sends anything left from earlier, and again whenever the connection or the app comes back. */
export function startFeedbackSync(): void {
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
