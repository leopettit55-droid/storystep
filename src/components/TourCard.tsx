import { Ionicons } from "@expo/vector-icons";
import { memo, useMemo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { BETA } from "../beta/beta";
import type { Area } from "../content";
import { localizedAreaText } from "../i18n/areaTranslations";
import { localizedCityName } from "../i18n/cityNames";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../ThemeContext";
import type { ThemeColors } from "../theme";
import PressScale from "./PressScale";

interface Props {
  area: Area;
  completed: boolean;
  downloaded: boolean;
  onPress: (areaId: string) => void;
}

/** One tour on the Tours page. The whole card opens the tour, not just its button. */
function TourCard({ area, completed, downloaded, onPress }: Props) {
  const { language, t } = useLanguage();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const name = localizedAreaText(area.id, language, area).name;
  const city = localizedCityName(area.city, language);
  const facts = [
    `${area.estimatedDurationMin} ${t("common.min")}`,
    `${area.estimatedDistanceKm} ${t("common.km")}`,
    `${area.route.length} ${t("common.stops")}`,
  ].join("  ·  ");

  return (
    <PressScale style={styles.card} scaleTo={0.98} role="link" aria-label={`${name}, ${city}`} onPress={() => onPress(area.id)}>
      <Image source={area.image ?? undefined} style={styles.photo} resizeMode="cover" />
      <View style={styles.body}>
        <View style={styles.cityRow}>
          <Text style={styles.city}>{city}</Text>
          {downloaded && (
            <View aria-label={t("offline.badge")}>
              <Ionicons name="cloud-done" size={18} color={colors.textMid} />
            </View>
          )}
          {completed && (
            <View aria-label={t("tours.completed")}>
              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            </View>
          )}
        </View>
        <Text style={styles.name}>{name}</Text>
        {!area.scannerOnly && <Text style={styles.facts}>{facts}</Text>}
        <View style={styles.footer}>
          {!area.scannerOnly && (
            <Text style={styles.price}>{BETA ? t("beta.freeBeta") : `£${area.price.singleTour.toFixed(2)}`}</Text>
          )}
          <View style={styles.button}>
            <Text style={styles.buttonText}>{t(area.scannerOnly ? "tourPreview.useScanner" : "tours.viewTour")}</Text>
          </View>
        </View>
      </View>
    </PressScale>
  );
}

export default memo(TourCard);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      flex: 1,
      backgroundColor: colors.background,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    photo: { width: "100%", height: 190, backgroundColor: colors.surface },
    body: { flex: 1, padding: 18 },
    cityRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    city: { flex: 1, fontSize: 14, color: colors.textMid },
    name: { fontSize: 20, lineHeight: 26, fontWeight: "700", color: colors.text, marginTop: 4 },
    facts: { fontSize: 15, lineHeight: 21, color: colors.textMid, marginTop: 6 },
    // Pushed to the bottom, so buttons line up when cards sit side by side.
    footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: "auto", paddingTop: 18 },
    price: { flexShrink: 1, fontSize: 16, fontWeight: "700", color: colors.text },
    button: {
      minHeight: 48,
      justifyContent: "center",
      paddingHorizontal: 22,
      borderRadius: 14,
      backgroundColor: colors.primary,
    },
    buttonText: { fontSize: 16, fontWeight: "700", color: colors.onPrimary },
  });
}
