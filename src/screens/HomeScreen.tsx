import { useNavigation } from "@react-navigation/native";
import { useMemo } from "react";
import { Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { BETA } from "../beta/beta";
import BetaBadge from "../components/BetaBadge";
import LanguagePicker from "../components/LanguagePicker";
import PressScale from "../components/PressScale";
import SeasonalDecor from "../components/SeasonalDecor";
import { useLanguage } from "../i18n/LanguageContext";
import type { TabScreenNav } from "../navigation/types";
import { useTheme } from "../ThemeContext";
import { DESKTOP_BREAKPOINT, type ThemeColors } from "../theme";

type Nav = TabScreenNav<"Home">;

const HERO_IMAGE = require("../../assets/tours/westminster.jpg");

export default function HomeScreen() {
  const navigation = useNavigation<Nav>();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const link = (label: string, onPress: () => void) => (
    <Pressable key={label} role="link" style={styles.link} onPress={onPress}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.page}>
        {/* Desktop has the logo and language picker in the top bar. */}
        {!isDesktop && (
          <View style={styles.topRow}>
            <View style={styles.logo}>
              <View style={styles.logoMark}>
                <Text style={styles.logoMarkText}>S</Text>
              </View>
              <Text style={styles.logoText}>StoryStep</Text>
              {BETA && <BetaBadge />}
            </View>
            <LanguagePicker style={styles.language} />
          </View>
        )}

        <View style={[styles.main, isDesktop && styles.mainDesktop]}>
          <View style={[styles.photo, isDesktop && styles.photoDesktop]}>
            <Image source={HERO_IMAGE} style={styles.photoImage} resizeMode="cover" />
            <SeasonalDecor />
          </View>
          <View style={isDesktop && styles.textDesktop}>
            <Text style={[styles.tagline, isDesktop && styles.taglineDesktop]} role="heading">
              {t("home.tagline")}
            </Text>
            <PressScale style={styles.button} scaleTo={0.97} role="link" onPress={() => navigation.navigate("Tours")}>
              <Text style={styles.buttonText}>{t("home.exploreTours")}</Text>
            </PressScale>
            <View style={[styles.scanner, isDesktop && styles.scannerDesktop]}>
              {link(t("home.scanCardTitle"), () => navigation.navigate("CameraTour"))}
            </View>
          </View>
        </View>

        <View style={styles.footer}>
          {link(t("home.footerHelp"), () => navigation.navigate("Help"))}
          {link(t("help.contactUs"), () => navigation.navigate("ContactUs"))}
          {link(t("home.footerPrivacy"), () => navigation.navigate("PrivacyPolicy"))}
          {link(t("home.footerTerms"), () => navigation.navigate("TermsOfService"))}
        </View>
        <Text style={styles.copyright}>{t("home.footerCopy")}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    page: { flexGrow: 1, width: "100%", maxWidth: 1100, alignSelf: "center", paddingHorizontal: 20, paddingVertical: 20 },
    topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
    logo: { flexDirection: "row", alignItems: "center", gap: 10 },
    logoMark: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    logoMarkText: { color: colors.onPrimary, fontSize: 17, fontWeight: "800" },
    logoText: { fontSize: 20, fontWeight: "800", color: colors.text, fontFamily: colors.headingFont },
    language: { minHeight: 44 },

    main: { gap: 24 },
    mainDesktop: { flexDirection: "row-reverse", alignItems: "center", gap: 56, paddingVertical: 40 },
    photo: { width: "100%", height: 260, borderRadius: 24, overflow: "hidden", backgroundColor: colors.surface },
    photoDesktop: { width: "50%", height: 440 },
    photoImage: { width: "100%", height: "100%" },
    textDesktop: { flex: 1, alignItems: "flex-start" },
    tagline: { fontSize: 30, lineHeight: 37, fontWeight: "800", color: colors.text, fontFamily: colors.headingFont },
    taglineDesktop: { fontSize: 46, lineHeight: 54 },
    button: {
      minHeight: 56,
      marginTop: 24,
      paddingHorizontal: 36,
      borderRadius: 16,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    buttonText: { color: colors.onPrimary, fontSize: 18, fontWeight: "700" },
    scanner: { alignItems: "center", marginTop: 8 },
    scannerDesktop: { alignItems: "flex-start" },

    link: { minHeight: 44, justifyContent: "center" },
    linkText: { fontSize: 15, color: colors.textMid, textDecorationLine: "underline" },
    footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 22, marginTop: "auto", paddingTop: 24 },
    copyright: { fontSize: 13, color: colors.textMid, textAlign: "center", marginTop: 4 },
  });
}
