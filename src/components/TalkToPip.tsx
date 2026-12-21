import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import type { Waypoint } from "../content";
import { useLanguage } from "../i18n/LanguageContext";
import { apiUrl } from "../social/api";
import { listenOnce, type ListenProblem } from "../voice/speechInput";
import { speakReply } from "../voice/speechOutput";
import Mascot from "./Mascot";

type Phase = "listening" | "thinking" | "speaking" | "idle";
interface Exchange {
  question: string;
  answer: string;
}

const ANSWER_TIMEOUT_MS = 30_000;
/** Lets the speaker go quiet before listening again, so Pip doesn't hear himself. */
const AFTER_SPEAKING_MS = 350;

export interface TalkToPipProps {
  tourId: string;
  stop: Waypoint;
  /** Asked in the same breath as "Hey Pip", so it's answered straight away. */
  firstQuestion?: string;
  onClose: () => void;
}

/**
 * Talk mode (website): a spoken conversation with Pip. He listens, answers out
 * loud (server/guideAnswer.ts, the same as "Ask your guide"), then listens again.
 * Going quiet after an answer ends it and the tour carries on, hands-free.
 */
export default function TalkToPip({ tourId, stop, firstQuestion, onClose }: TalkToPipProps) {
  const { t, language } = useLanguage();
  const [phase, setPhase] = useState<Phase>(firstQuestion ? "thinking" : "listening");
  const [question, setQuestion] = useState(firstQuestion ?? "");
  const [answer, setAnswer] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const history = useRef<Exchange[]>([]);
  /** Stops whatever is going on now (listening, waiting for an answer or speaking). */
  const stopCurrent = useRef<() => void>(() => {});
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const rest = (message: string | null) => {
    setProblem(message);
    setPhase("idle");
  };

  const listen = () => {
    stopCurrent.current();
    setProblem(null);
    setQuestion("");
    setPhase("listening");
    stopCurrent.current = listenOnce({
      language,
      onText: setQuestion,
      onDone: (text) => {
        if (text) void ask(text);
        else if (history.current.length > 0) closeRef.current();
        else rest(null);
      },
      onProblem: (p: ListenProblem) => rest(t(p === "blocked" ? "talk.blocked" : "talk.failed")),
    });
  };

  const say = (text: string, audioUrl: string | null, spokenIn: string, then: () => void) => {
    setPhase("speaking");
    stopCurrent.current = speakReply({ audioUrl, text, language: spokenIn }, then);
  };

  const ask = async (text: string) => {
    stopCurrent.current();
    const request = new AbortController();
    let cancelled = false;
    const timeout = setTimeout(() => request.abort(), ANSWER_TIMEOUT_MS);
    stopCurrent.current = () => {
      cancelled = true;
      request.abort();
    };
    setQuestion(text);
    setAnswer("");
    setPhase("thinking");
    try {
      const res = await fetch(apiUrl("/api/guide-answer"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tourId, currentStop: stop.order, guideId: "pip", language, question: text, spoken: true, history: history.current }),
        signal: request.signal,
      });
      const data = (await res.json().catch(() => null)) as
        | { transcript?: string; audioUrl?: string | null; language?: string; code?: string }
        | null;
      if (cancelled) return;
      if (res.status === 429 || data?.code === "limit") {
        const message = t("talk.limit");
        setAnswer(message);
        say(message, null, language, () => closeRef.current());
        return;
      }
      if (!res.ok || !data?.transcript) throw new Error(`HTTP ${res.status}`);
      const reply = data.transcript;
      history.current = [...history.current, { question: text, answer: reply }].slice(-3);
      setAnswer(reply);
      say(reply, data.audioUrl ?? null, data.language ?? "en", () => {
        const again = setTimeout(listen, AFTER_SPEAKING_MS);
        stopCurrent.current = () => clearTimeout(again);
      });
    } catch (e) {
      if (cancelled) return;
      console.warn("[talk] couldn't get an answer", e);
      rest(t("askGuide.error", { guide: "Pip" }));
    } finally {
      clearTimeout(timeout);
    }
  };

  useEffect(() => {
    if (firstQuestion) void ask(firstQuestion);
    else listen();
    return () => stopCurrent.current();
    // Once, as talk mode opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rings spread out from Pip while he listens or speaks.
  const pulse = useRef(new Animated.Value(0)).current;
  const active = phase === "listening" || phase === "speaking";
  useEffect(() => {
    pulse.setValue(0);
    if (!active) return;
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: phase === "speaking" ? 900 : 1600, easing: Easing.out(Easing.quad), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [active, phase, pulse]);

  const status = t(`talk.${phase}` as "talk.listening");

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.page}>
        <View style={styles.middle}>
          <Text style={styles.status} role="status">
            {status}
          </Text>
          <Pressable style={styles.pip} onPress={() => phase !== "thinking" && listen()} disabled={phase === "listening"} role="button" aria-label={status}>
            <Animated.View
              style={[
                styles.ring,
                {
                  opacity: active ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }) : 0,
                  transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
                },
              ]}
            />
            <View style={[styles.disc, phase === "thinking" && styles.discThinking]}>
              <Mascot size={150} guide="pip" />
            </View>
          </Pressable>
          <View style={styles.words}>
            {question ? (
              <Text style={styles.question}>“{question}”</Text>
            ) : (
              phase === "listening" && !answer && <Text style={styles.hint}>{t("talk.listeningHint", { stop: stop.name })}</Text>
            )}
            {problem ? (
              <Text style={styles.problem} role="alert">
                {problem}
              </Text>
            ) : (
              phase === "speaking" && <Text style={styles.answer}>{answer}</Text>
            )}
          </View>
        </View>
        <Pressable style={styles.end} onPress={onClose} role="button">
          <Ionicons name="close" size={20} color="#D85A30" />
          <Text style={styles.endText}>{t("talk.end")}</Text>
        </Pressable>
        <Text style={styles.notice}>{t("askGuide.aiNotice")}</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#D85A30", alignItems: "center", paddingHorizontal: 24, paddingTop: 32, paddingBottom: 28 },
  middle: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  status: { color: "#FFFFFF", fontSize: 22, fontWeight: "800", textAlign: "center", marginBottom: 44 },
  pip: { width: 200, height: 200, alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", width: 200, height: 200, borderRadius: 100, backgroundColor: "#FFFFFF" },
  disc: { width: 200, height: 200, borderRadius: 100, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  discThinking: { opacity: 0.75 },
  words: { minHeight: 170, maxWidth: 440, marginTop: 40, gap: 12, alignItems: "center" },
  hint: { color: "#FFFFFF", fontSize: 17, textAlign: "center" },
  question: { color: "#FFFFFF", fontSize: 17, fontWeight: "700", textAlign: "center" },
  answer: { color: "#FFFFFF", fontSize: 16, lineHeight: 23, textAlign: "center" },
  problem: { color: "#FFFFFF", fontSize: 16, lineHeight: 23, fontWeight: "600", textAlign: "center" },
  end: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 50,
    paddingHorizontal: 24,
    borderRadius: 25,
    backgroundColor: "#FFFFFF",
  },
  endText: { color: "#D85A30", fontSize: 16, fontWeight: "800" },
  notice: { color: "#FFFFFF", fontSize: 12, textAlign: "center", marginTop: 14 },
});
