/**
 * Listening with the browser's own speech recognition (web only): one spoken
 * question at a time, and an optional "Hey Pip" wake phrase. StoryStep never
 * records or receives the sound, only the words the browser hands back. Some
 * browsers (Firefox, most in-app browsers) don't have it: check
 * speechInputSupported() before offering anything.
 */

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechInputSupported(): boolean {
  return recognitionClass() !== null;
}

const LOCALES: Record<string, string> = { en: "en-GB", es: "es-ES", fr: "fr-FR", zh: "zh-CN", pt: "pt-PT", sv: "sv-SE", ja: "ja-JP", ko: "ko-KR" };
const locale = (language: string) => LOCALES[language] ?? language;

/** A pause this long after the last word means they've finished asking. */
const SILENCE_MS = 1600;
/** With nothing said for this long, stop waiting. */
const NOTHING_SAID_MS = 9000;

/** "blocked": the microphone was refused. "failed": the speech service couldn't be reached. */
export type ListenProblem = "blocked" | "failed";
const isBlocked = (error: string) => error === "not-allowed" || error === "service-not-allowed" || error === "audio-capture";

const words = (results: ArrayLike<RecognitionResult>) =>
  Array.from(results, (r) => r[0].transcript.trim())
    .join(" ")
    .trim();

/** Hears one question. `onDone` gets the words ("" if nothing was said). Returns a cancel function. */
export function listenOnce(options: {
  language: string;
  onText: (text: string) => void;
  onDone: (text: string) => void;
  onProblem: (problem: ListenProblem) => void;
}): () => void {
  const Recogniser = recognitionClass();
  if (!Recogniser) {
    options.onProblem("failed");
    return () => {};
  }
  const recognition = new Recogniser();
  recognition.lang = locale(options.language);
  recognition.continuous = false;
  recognition.interimResults = true;
  let text = "";
  let finished = false;
  let timer: ReturnType<typeof setTimeout>;

  const finish = (report: () => void) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    recognition.onresult = recognition.onerror = recognition.onend = null;
    try {
      recognition.abort();
    } catch {
      // Already stopped.
    }
    report();
  };
  // Safari doesn't always notice the end of a sentence, so a pause ends it here too.
  const wait = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => finish(() => options.onDone(text)), ms);
  };

  recognition.onresult = (e) => {
    const heard = words(e.results);
    if (!heard || heard === text) return;
    text = heard;
    options.onText(text);
    wait(SILENCE_MS);
  };
  recognition.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") finish(() => options.onDone(text));
    else finish(() => options.onProblem(isBlocked(e.error) ? "blocked" : "failed"));
  };
  recognition.onend = () => finish(() => options.onDone(text));

  wait(NOTHING_SAID_MS);
  try {
    recognition.start();
  } catch {
    finish(() => options.onProblem("failed"));
  }
  return () => finish(() => {});
}

/** "Hey Pip" in the languages on offer, with what speech recognition tends to mishear it as. */
const WAKE = /(?:^|[^\p{L}])(?:hey|hi|hay|hello|ok|okay|oye|hola|dis|salut|嘿|你好)[\s,.!]*(?:(?:pip|pips|pep|peep|bip)(?!\p{Script=Latin})|皮普|皮皮)[\s,.!?]*(.*)$/iu;

/** What was said after "Hey Pip" ("" if just that), or null if it wasn't said. */
export function afterWakePhrase(text: string): string | null {
  const match = WAKE.exec(text);
  return match ? match[1].trim() : null;
}

/** Browsers end a listening session every so often; this long before starting the next. */
const RESTART_MS = 400;
const MAX_RESTART_MS = 15_000;

/**
 * Listens for "Hey Pip" until cancelled. `onWake` gets anything asked in the same
 * breath ("Hey Pip, who built this?"). Pauses while the page is hidden.
 */
export function listenForWakePhrase(options: {
  language: string;
  onWake: (question: string) => void;
  onBlocked: () => void;
}): () => void {
  const Recogniser = recognitionClass();
  if (!Recogniser) return () => {};
  let stopped = false;
  let recognition: Recognition | null = null;
  let restart: ReturnType<typeof setTimeout>;
  let settle: ReturnType<typeof setTimeout>;
  let delay = RESTART_MS;
  /** "Hey Pip" was heard; just waiting for them to finish. */
  let woken = false;

  const release = () => {
    clearTimeout(restart);
    clearTimeout(settle);
    if (!recognition) return;
    recognition.onresult = recognition.onerror = recognition.onend = null;
    try {
      recognition.abort();
    } catch {
      // Already stopped.
    }
    recognition = null;
  };
  const stop = () => {
    stopped = true;
    release();
    document.removeEventListener("visibilitychange", onVisibility);
  };

  const start = () => {
    release();
    if (stopped || document.hidden) return;
    const session = new Recogniser();
    recognition = session;
    session.lang = locale(options.language);
    session.continuous = true;
    session.interimResults = true;
    session.onresult = (e) => {
      delay = RESTART_MS;
      const question = afterWakePhrase(words(e.results));
      if (question === null) return;
      // They may still be mid-question: wait for a pause.
      woken = true;
      clearTimeout(settle);
      settle = setTimeout(() => {
        stop();
        options.onWake(question);
      }, question ? SILENCE_MS : 900);
    };
    session.onerror = (e) => {
      if (isBlocked(e.error)) {
        stop();
        options.onBlocked();
      } else if (e.error !== "no-speech" && e.error !== "aborted") {
        // No signal, say: try again, less and less often.
        delay = Math.min(delay * 2, MAX_RESTART_MS);
      }
    };
    session.onend = () => {
      if (woken) return;
      clearTimeout(restart);
      restart = setTimeout(start, delay);
    };
    try {
      session.start();
    } catch {
      restart = setTimeout(start, MAX_RESTART_MS);
    }
  };
  const onVisibility = () => {
    woken = false;
    if (document.hidden) release();
    else start();
  };

  document.addEventListener("visibilitychange", onVisibility);
  start();
  return stop;
}
