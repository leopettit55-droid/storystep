import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FeedbackRating } from "../feedback/tourFeedback";
import { tapLight } from "../haptics";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../ThemeContext";
import type { ThemeColors } from "../theme";
import PressScale from "./PressScale";

const STARS = [1, 2, 3, 4, 5];
/** The chosen stars fill in for a moment before "Thanks!". */
const FILL_MS = 450;
const THANKS_MS = 1200;

interface Props {
  /** Asked instead of "Enjoying the tour so far?" ("Rate our app"). */
  question?: string;
  /** The tour is waiting for an answer: cover the controls. Otherwise they stay usable around the card. */
  blocking: boolean;
  /** Straight away, so the answer is kept even if the app closes during "Thanks!". */
  onAnswer: (rating: FeedbackRating) => void;
  /** The card is finished with: carry on with the tour. */
  onDone: () => void;
}

/** "Enjoying the tour so far?", shown over the tour after stop 2 (src/feedback/tourFeedback.ts).
 * Also "Rate our app" (src/components/AppRatingPrompt.tsx). */
export default function TourFeedbackCard({ question, blocking, onAnswer, onDone }: Props) {
  const { t } = useLanguage();
  const title = question ?? t("tourFeedback.question");
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [stars, setStars] = useState(0);
  const [thanks, setThanks] = useState(false);
  const answered = useRef(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!stars) return;
    const timer = setTimeout(() => setThanks(true), FILL_MS);
    return () => clearTimeout(timer);
  }, [stars]);

  useEffect(() => {
    if (!thanks) return;
    const timer = setTimeout(() => done.current(), THANKS_MS);
    return () => clearTimeout(timer);
  }, [thanks]);

  const answer = (value: FeedbackRating) => {
    // A double tap is one answer.
    if (answered.current) return;
    answered.current = true;
    tapLight();
    onAnswer(value);
    if (value === null) onDone();
    else setStars(value);
  };

  return (
    <View style={[styles.layer, blocking && styles.backdrop]} pointerEvents={blocking ? "auto" : "box-none"}>
      <View style={styles.card} role="dialog" aria-label={title}>
        {thanks ? (
          <Text style={styles.thanks} role="status">
            {t("tourFeedback.thanks")}
          </Text>
        ) : (
          <>
            <Text style={styles.question}>{title}</Text>
            <View style={styles.stars}>
              {STARS.map((n) => (
                <PressScale
                  key={n}
                  style={styles.star}
                  scaleTo={0.9}
                  role="button"
                  onPress={() => answer(n)}
                  aria-label={t("tourFeedback.stars", { count: n })}
                >
                  <Ionicons name={n <= stars ? "star" : "star-outline"} size={40} color={colors.primary} />
                </PressScale>
              ))}
            </View>
            <Pressable style={styles.skip} role="button" onPress={() => answer(null)}>
              <Text style={styles.skipText}>{t("tourFeedback.skip")}</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    layer: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 24, zIndex: 50 },
    backdrop: { backgroundColor: "rgba(20,12,10,0.45)" },
    card: {
      width: "100%",
      maxWidth: 360,
      minHeight: 220,
      justifyContent: "center",
      backgroundColor: colors.background,
      borderRadius: 24,
      paddingHorizontal: 16,
      paddingTop: 28,
      paddingBottom: 12,
      boxShadow: "0 12px 40px rgba(20,12,10,0.25)",
    },
    question: { fontSize: 22, lineHeight: 28, fontWeight: "700", color: colors.text, textAlign: "center" },
    // Five across still leaves each star at least 48 wide on the smallest phones.
    stars: { flexDirection: "row", marginTop: 20 },
    star: { flex: 1, height: 64, alignItems: "center", justifyContent: "center" },
    skip: { alignSelf: "center", minHeight: 48, minWidth: 96, marginTop: 8, alignItems: "center", justifyContent: "center" },
    skipText: { fontSize: 15, color: colors.textMid, textDecorationLine: "underline" },
    thanks: { fontSize: 26, fontWeight: "700", color: colors.text, textAlign: "center", paddingBottom: 16 },
  });
}
