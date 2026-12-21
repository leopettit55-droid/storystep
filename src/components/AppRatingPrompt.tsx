import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { useConsentStore } from "../analytics/consent";
import { APP_RATING_AFTER_SECONDS, appRatingAsked, recordAppRating } from "../feedback/appRating";
import { useLanguage } from "../i18n/LanguageContext";
import { emailSignupOpen } from "./EmailSignup";
import TourFeedbackCard from "./TourFeedbackCard";

/** Screens where a tour is under way: the card waits until they're left. */
const TOUR_SCREENS = new Set(["ActiveTour", "CameraTour", "ARCamera"]);

interface Props {
  /** The screen showing now (by its route name). */
  currentScreen: () => string | undefined;
}

/** True while the first-visit language chooser (src/components/LanguageGate.web.tsx) is up. */
function languageChooserOpen(): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem("storystep.languageChosen") !== "1";
  } catch {
    return false;
  }
}

/**
 * "Rate our app", once per device, after 30 seconds on StoryStep. Only time with the app
 * or page in view counts. It never covers the language chooser, the email page, the tracking banner or a
 * tour that's under way (tours have their own question): it waits for those to finish.
 */
export default function AppRatingPrompt({ currentScreen }: Props) {
  const { t } = useLanguage();
  const consent = useConsentStore((s) => s.loaded && s.status !== "unknown");
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(true);
  // Kept here, so answering the banner or choosing a language doesn't start the count again.
  const seconds = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void appRatingAsked().then((asked) => !cancelled && setFinished(asked));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (finished || open) return;
    const timer = setInterval(() => {
      const hidden = Platform.OS === "web" && typeof document !== "undefined" && document.visibilityState === "hidden";
      if (AppState.currentState === "active" && !hidden) seconds.current += 1;
      if (seconds.current < APP_RATING_AFTER_SECONDS) return;
      const screen = currentScreen();
      if (!consent || languageChooserOpen() || emailSignupOpen() || !screen || TOUR_SCREENS.has(screen)) return;
      setOpen(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [finished, open, consent, currentScreen]);

  if (!open || finished) return null;
  return (
    <TourFeedbackCard
      question={t("appRating.question")}
      blocking
      onAnswer={recordAppRating}
      onDone={() => setFinished(true)}
    />
  );
}
