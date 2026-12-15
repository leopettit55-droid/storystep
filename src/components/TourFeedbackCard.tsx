import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FeedbackAnswer } from "../feedback/tourFeedback";
import { tapLight } from "../haptics";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../ThemeContext";
import type { ThemeColors } from "../theme";
import PressScale from "./PressScale";

const THANKS_MS = 1200;

interface Props {
  /** The tour is waiting for an answer: cover the controls. Otherwise they stay usable around the card. */
  blocking: boolean;
  /** Straight away, so the answer is kept even if the app closes during "Thanks!". */
  onAnswer: (answer: FeedbackAnswer) => void;
  /** The card is finished with: carry on with the tour. */
  onDone: () => void;
}

/** "Enjoying the tour so far?", shown over the tour after stop 2 (src/feedback/tourFeedback.ts). */
export default function TourFeedbackCard({ blocking, onAnswer, onDone }: Props) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [thanks, setThanks] = useState(false);
  const answered = useRef(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!thanks) return;
    const timer = setTimeout(() => done.current(), THANKS_MS);
    return () => clearTimeout(timer);
  }, [thanks]);

  const answer = (value: FeedbackAnswer) => {
    // A double tap is one answer.
    if (answered.current) return;
    answered.current = true;
    tapLight();
    onAnswer(value);
    if (value === "skipped") onDone();
    else setThanks(true);
  };

  return (
    <View style={[styles.layer, blocking && styles.backdrop]} pointerEvents={blocking ? "auto" : "box-none"}>
      <View style={styles.card} role="dialog" aria-label={t("tourFeedback.question")}>
        {thanks ? (
          <Text style={styles.thanks} role="status">
            {t("tourFeedback.thanks")}
          </Text>
        ) : (
          <>
            <Text style={styles.question}>{t("tourFeedback.question")}</Text>
            <View style={styles.thumbs}>
              <PressScale style={styles.thumb} scaleTo={0.94} onPress={() => answer("up")} aria-label={t("tourFeedback.up")}>
                <Ionicons name="thumbs-up" size={40} color={colors.primary} />
              </PressScale>
              <PressScale style={styles.thumb} scaleTo={0.94} onPress={() => answer("down")} aria-label={t("tourFeedback.down")}>
                <Ionicons name="thumbs-down" size={40} color={colors.primary} />
              </PressScale>
            </View>
            <Pressable style={styles.skip} role="button" onPress={() => answer("skipped")}>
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
      paddingHorizontal: 24,
      paddingTop: 28,
      paddingBottom: 12,
      boxShadow: "0 12px 40px rgba(20,12,10,0.25)",
    },
    question: { fontSize: 22, lineHeight: 28, fontWeight: "700", color: colors.text, textAlign: "center" },
    thumbs: { flexDirection: "row", gap: 16, marginTop: 24 },
    thumb: {
      flex: 1,
      height: 96,
      borderRadius: 20,
      backgroundColor: colors.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    skip: { alignSelf: "center", minHeight: 48, minWidth: 96, marginTop: 8, alignItems: "center", justifyContent: "center" },
    skipText: { fontSize: 15, color: colors.textMid, textDecorationLine: "underline" },
    thanks: { fontSize: 26, fontWeight: "700", color: colors.text, textAlign: "center", paddingBottom: 16 },
  });
}
