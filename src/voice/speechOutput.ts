import { preferredVoice } from "../audio/voices";

/**
 * Pip's spoken replies in talk mode (web only). One audio element is kept and
 * unlocked in a tap, because iPhones only let a page play sound later on
 * through an element that has already played during one.
 */
let element: HTMLAudioElement | null = null;
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

/** Call straight from the tap that turns on talk mode or "Hey Pip". */
export function unlockVoice(): void {
  if (typeof Audio === "undefined") return;
  if (!element) {
    element = new Audio(SILENCE);
    void element.play().catch(() => {});
  }
}

/** Plays Pip's recorded answer, or reads `text` in the phone's own voice if there isn't one. Returns a stop function. */
export function speakReply(reply: { audioUrl: string | null; text: string; language: string }, onDone: () => void): () => void {
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanUp = () => {
    finished = true;
    clearTimeout(timer);
    if (element) {
      element.onended = element.onerror = null;
      element.pause();
    }
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  };
  const done = () => {
    if (finished) return;
    cleanUp();
    onDone();
  };

  let reading = false;
  const readAloud = () => {
    // A file that won't play can report it twice.
    if (finished || reading) return;
    reading = true;
    if (typeof speechSynthesis === "undefined") {
      timer = setTimeout(done, 3000);
      return;
    }
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(reply.text);
    utterance.lang = reply.language;
    const voice = preferredVoice(reply.language);
    if (voice) utterance.voice = voice;
    utterance.onend = utterance.onerror = done;
    speechSynthesis.speak(utterance);
    // Some browsers never say they've finished.
    timer = setTimeout(done, 4000 + reply.text.length * 110);
  };

  if (reply.audioUrl && typeof Audio !== "undefined") {
    element ??= new Audio();
    element.onended = done;
    element.onerror = readAloud;
    element.src = reply.audioUrl;
    element.play().catch(readAloud);
  } else {
    readAloud();
  }
  return () => {
    if (!finished) cleanUp();
  };
}
