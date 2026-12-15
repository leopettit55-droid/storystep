import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useAccountStore } from "../account/accountStore";
import TourCard from "../components/TourCard";
import { areas, type Area } from "../content";
import { COMING_SOON_CITIES } from "../content/comingSoonCities";
import { tapLight } from "../haptics";
import { localizedAreaText } from "../i18n/areaTranslations";
import { localizedCityName } from "../i18n/cityNames";
import { useLanguage } from "../i18n/LanguageContext";
import type { TabScreenNav } from "../navigation/types";
import { useOfflineStore } from "../offline/offlineStore";
import { useTheme } from "../ThemeContext";
import type { ThemeColors } from "../theme";

type Nav = TabScreenNav<"Tours">;

/** City order on this page; a new city's tours show up once it's added here. */
const CITIES: Area["city"][] = ["Oxford", "London", "Paris", "Edinburgh", "Dublin", "Glasgow", "Barcelona", "Buenos Aires"];

const inCityOrder = CITIES.flatMap((city) => areas.filter((a) => a.city === city));
const OPEN_TOURS = inCityOrder.filter((a) => a.isContentComplete);
const UNFINISHED_TOURS = inCityOrder.filter((a) => !a.isContentComplete);
const OPEN_CITIES = CITIES.filter((city) => OPEN_TOURS.some((a) => a.city === city));

const GAP = 20;
const MAX_WIDTH = 1100;

export default function AreaSelectScreen() {
  const navigation = useNavigation<Nav>();
  const { language, t } = useLanguage();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const columns = width >= 1000 ? 3 : width >= 680 ? 2 : 1;
  const completedTourIds = useAccountStore((s) => s.completedTourIds);
  const offlineTours = useOfflineStore((s) => s.tours);

  const [city, setCity] = useState<Area["city"] | null>(null);
  const [soonOpen, setSoonOpen] = useState(false);
  const list = useRef<FlatList<Area>>(null);

  const tours = city ? OPEN_TOURS.filter((a) => a.city === city) : OPEN_TOURS;

  const chooseCity = (next: Area["city"] | null) => {
    tapLight();
    setCity(next);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const openTour = useCallback((areaId: string) => navigation.navigate("TourPreview", { areaId }), [navigation]);

  const cityButton = (value: Area["city"] | null, label: string) => {
    const selected = city === value;
    return (
      <Pressable
        key={label}
        role="button"
        aria-pressed={selected}
        style={[styles.city, selected && styles.citySelected]}
        onPress={() => chooseCity(value)}
      >
        <Text style={[styles.cityText, selected && styles.cityTextSelected]}>{label}</Text>
      </Pressable>
    );
  };

  const comingSoon = (
    <View style={styles.soon}>
      <Pressable role="button" aria-expanded={soonOpen} style={styles.soonHeader} onPress={() => setSoonOpen((open) => !open)}>
        <Text style={styles.soonTitle}>{t("common.comingSoon")}</Text>
        <Ionicons name={soonOpen ? "chevron-up" : "chevron-down"} size={20} color={colors.textMid} />
      </Pressable>
      {soonOpen && (
        <>
          <Text style={styles.soonTours}>
            {UNFINISHED_TOURS.map((a) => `${localizedAreaText(a.id, language, a).name} (${localizedCityName(a.city, language)})`).join("  ·  ")}
          </Text>
          <View style={styles.soonCities}>
            {COMING_SOON_CITIES.map((c) => (
              <Pressable key={c.id} role="link" style={styles.soonCity} onPress={() => navigation.navigate("ComingSoon", { cityName: c.name })}>
                <Text style={styles.soonCityText}>{localizedCityName(c.name, language)}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.title} role="heading">
            {t("tours.title")}
          </Text>
          <Pressable role="link" style={styles.photos} onPress={() => navigation.navigate("MyPhotos")}>
            <Text style={styles.photosText}>{t("photos.myTitle")}</Text>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.citiesScroll} contentContainerStyle={styles.cities}>
          {cityButton(null, t("tours.allCities"))}
          {OPEN_CITIES.map((c) => cityButton(c, localizedCityName(c, language)))}
        </ScrollView>
      </View>
      <FlatList
        // The number of columns can't change on a list that's already showing.
        key={columns}
        ref={list}
        data={tours}
        numColumns={columns}
        keyExtractor={(area) => area.id}
        renderItem={({ item }) => (
          <View style={{ width: `${100 / columns}%`, padding: GAP / 2 }}>
            <TourCard
              area={item}
              completed={completedTourIds.includes(item.id)}
              downloaded={offlineTours[item.id]?.status === "ready"}
              onPress={openTour}
            />
          </View>
        )}
        contentContainerStyle={styles.list}
        initialNumToRender={columns * 3}
        ListFooterComponent={comingSoon}
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", paddingTop: 20, paddingBottom: 8 },
    titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: GAP },
    title: { fontSize: 32, fontWeight: "700", color: colors.text, fontFamily: colors.headingFont },
    photos: { minHeight: 48, justifyContent: "center" },
    photosText: { fontSize: 15, fontWeight: "600", color: colors.textMid, textDecorationLine: "underline" },
    citiesScroll: { flexGrow: 0 },
    cities: { gap: 8, paddingHorizontal: GAP, paddingVertical: 8 },
    city: {
      minHeight: 48,
      justifyContent: "center",
      paddingHorizontal: 18,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    citySelected: { backgroundColor: colors.primary, borderColor: colors.primary },
    cityText: { fontSize: 16, fontWeight: "600", color: colors.text },
    cityTextSelected: { color: colors.onPrimary },
    list: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", paddingHorizontal: GAP / 2, paddingBottom: 40 },
    soon: { margin: GAP / 2, marginTop: 24, borderTopWidth: 1, borderColor: colors.border },
    soonHeader: { minHeight: 60, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    soonTitle: { fontSize: 18, fontWeight: "700", color: colors.text },
    soonTours: { fontSize: 15, lineHeight: 26, color: colors.textMid, marginBottom: 12 },
    soonCities: { flexDirection: "row", flexWrap: "wrap", columnGap: 20 },
    soonCity: { minHeight: 44, justifyContent: "center" },
    soonCityText: { fontSize: 15, color: colors.textMid, textDecorationLine: "underline" },
  });
}
