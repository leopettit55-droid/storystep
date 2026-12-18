import { useRef, useState } from "react";
import { Animated, StyleSheet } from "react-native";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../ThemeContext";
import EmailSignup, { emailAlreadyAsked } from "./EmailSignup.web";
import FlagLanguagePicker from "./FlagLanguagePicker.web";

const SESSION_KEY = "storystep.languageChosen";

/** First page on web (the page a QR code opens): a white page (dark while a
 * seasonal look is on) of flags to pick a language. Sits above the whole app, so once a flag is chosen it
 * fades away to reveal the usual app underneath. Shown once per session.
 * The first time on a device, an optional "Get new tours by email" page follows the flags. */
export default function LanguageGate() {
  const { language, setLanguage } = useLanguage();
  const { colors, season } = useTheme();
  const alreadyChosen = typeof window !== "undefined" && sessionStorage.getItem(SESSION_KEY) === "1";
  const [done, setDone] = useState(alreadyChosen);
  const [askEmail, setAskEmail] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;

  if (done) return null;

  const close = () => {
    // Only now, so "Rate our app" (which waits for this) doesn't pop up over the email page.
    sessionStorage.setItem(SESSION_KEY, "1");
    Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }).start(() => setDone(true));
  };

  const handleSelect = (code: string) => {
    setLanguage(code);
    if (emailAlreadyAsked()) close();
    else setAskEmail(true);
  };

  return (
    <Animated.View style={[styles.page, season && { backgroundColor: colors.background }, { opacity }]}>
      {askEmail ? <EmailSignup onDone={close} /> : <FlagLanguagePicker current={language} onSelect={handleSelect} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: {
    // Pinned to the browser window, not the app's root view, so it also
    // covers the tab bar.
    // @ts-expect-error "fixed" is web-only
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#FFFFFF",
    zIndex: 1000,
    alignItems: "center",
    justifyContent: "center",
  },
});
