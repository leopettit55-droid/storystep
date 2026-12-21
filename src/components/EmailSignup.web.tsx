import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useLanguage } from "../i18n/LanguageContext";
import { apiUrl } from "../social/api";

/** Set once someone has signed up or skipped, so the page is only offered once per device. */
export const EMAIL_ASKED_KEY = "storystep.emailAsked";
const ORANGE = "#D85A30";
const TEXT = "#201613";
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

export function emailAlreadyAsked(): boolean {
  try {
    return localStorage.getItem(EMAIL_ASKED_KEY) === "1";
  } catch {
    return true;
  }
}

let open = false;
/** True while the page is up, so "Rate our app" doesn't pop up over it. */
export function emailSignupOpen(): boolean {
  return open;
}

/**
 * "Get new tours by email": shown over the tour page the first time "Start tour" is tapped.
 * Optional: "No thanks" goes straight on to the tour. The address goes to server/emailSignup.ts and is
 * only shown on the private admin page.
 */
export default function EmailSignup({
  onTap,
  onDone,
}: {
  /** Called straight from the tap that leaves the page, for things browsers only allow then. */
  onTap?: () => void;
  onDone: () => void;
}) {
  const { t, language } = useLanguage();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    open = true;
    return () => {
      open = false;
    };
  }, []);

  const finish = () => {
    try {
      localStorage.setItem(EMAIL_ASKED_KEY, "1");
    } catch {
      // Private browsing: they may be asked again next time, which is fine.
    }
    onDone();
  };

  const skip = () => {
    onTap?.();
    finish();
  };

  const submit = async () => {
    const value = email.trim();
    if (!EMAIL.test(value)) {
      setMessage(t("emailSignup.invalid"));
      return;
    }
    onTap?.();
    setSending(true);
    setMessage(null);
    try {
      const res = await fetch(apiUrl("/api/email-signup"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: value, language }),
      });
      if (res.status === 400) {
        setMessage(t("emailSignup.invalid"));
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      finish();
    } catch {
      setMessage(t("emailSignup.failed"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal animationType="fade" onRequestClose={skip}>
      <View style={styles.page}>
        <View style={styles.card}>
          <View style={styles.icon}>
            <Ionicons name="mail" size={28} color="#FFFFFF" />
          </View>
          <Text style={styles.title} role="heading">
            {t("emailSignup.title")}
          </Text>
          <Text style={styles.body}>{t("emailSignup.body")}</Text>
          <TextInput
            style={[styles.input, message ? styles.inputError : null]}
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              if (message) setMessage(null);
            }}
            placeholder={t("emailSignup.placeholder")}
            placeholderTextColor="#A8978E"
            aria-label={t("emailSignup.placeholder")}
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={submit}
            maxLength={254}
            autoFocus
          />
          {message && (
            <Text style={styles.error} role="alert">
              {message}
            </Text>
          )}
          <Pressable style={[styles.button, sending && styles.buttonBusy]} onPress={submit} disabled={sending} role="button">
            {sending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>{t("emailSignup.submit")}</Text>}
          </Pressable>
          <Pressable onPress={skip} role="button" style={styles.skip} disabled={sending}>
            <Text style={styles.skipText}>{t("emailSignup.skip")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  card: { width: "100%", maxWidth: 400, paddingHorizontal: 24, alignItems: "center" },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: ORANGE,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  title: { color: TEXT, fontSize: 26, fontWeight: "800", textAlign: "center" },
  body: { color: "#6B5A52", fontSize: 15, lineHeight: 21, textAlign: "center", marginTop: 8, marginBottom: 22 },
  input: {
    alignSelf: "stretch",
    height: 52,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: "#EFE6DF",
    paddingHorizontal: 16,
    fontSize: 17,
    color: TEXT,
    backgroundColor: "#FFFFFF",
  },
  inputError: { borderColor: ORANGE },
  error: { alignSelf: "stretch", color: "#B2401C", fontSize: 14, marginTop: 8 },
  button: {
    alignSelf: "stretch",
    height: 52,
    borderRadius: 26,
    backgroundColor: ORANGE,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  buttonBusy: { opacity: 0.7 },
  buttonText: { color: "#FFFFFF", fontSize: 17, fontWeight: "800" },
  skip: { marginTop: 14, paddingVertical: 8, paddingHorizontal: 20 },
  skipText: { color: "#6B5A52", fontSize: 15, fontWeight: "600", textDecorationLine: "underline" },
});
