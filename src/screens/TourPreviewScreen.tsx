import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Platform, SafeAreaView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import BackButton from "../components/BackButton";
import PressScale from "../components/PressScale";
import RouteMap from "../components/RouteMap";
import Skeleton from "../components/Skeleton";
import { getAreaById } from "../content";
import { requestOrientationPermission } from "../landmark/orientationPermission";
import { localizedAreaText } from "../i18n/areaTranslations";
import { useLanguage } from "../i18n/LanguageContext";
import type { RootStackParamList } from "../navigation/types";
import { hasTourAccess } from "../purchases/entitlements";
import { BETA } from "../beta/beta";
import { openTourCheckout, stripeIsConfigured } from "../purchases/stripeConfig";
import { OfflineTourTile } from "../components/OfflineTourCard";
import DemoVideoModal from "../components/DemoVideoModal";
import EmailSignup, { emailAlreadyAsked } from "../components/EmailSignup";
import { useOnline } from "../offline/connectivity";
import { useOfflineStore } from "../offline/offlineStore";
import { isBundledTour, offlineDownloadsSupported } from "../offline/tourFiles";
import { clearTourProgress, loadTourProgress, type SavedProgress } from "../state/tourProgress";
import { useTourStore } from "../state/tourStore";
import { useTheme } from "../ThemeContext";
import { CONTENT_MAX_WIDTH, type ThemeColors } from "../theme";
import { unlockSpeech } from "../audio/speakPrompt";
import { duoCount } from "../duo/duoApi";

type Nav = NativeStackNavigationProp<RootStackParamList, "TourPreview">;

/** A tour without a demo of its own shows the Magdalen one, as an example of how StoryStep works. */
const EXAMPLE_DEMO = { src: "/demo/magdalen-demo.mp4", poster: "/demo/magdalen-demo-poster.jpg" };
type RouteProp = { params: { areaId: string } };

export default function TourPreviewScreen() {
  const navigation = useNavigation<Nav>();
  const { params } = useRoute() as unknown as RouteProp;
  const area = getAreaById(params.areaId);
  const selectArea = useTourStore((s) => s.selectArea);
  const [owned, setOwned] = useState<boolean | null>(null);
  /** Unfinished progress on this device (under 7 days old), offered as "Continue". */
  const [saved, setSaved] = useState<SavedProgress | null>(null);
  /** Set while "Download before you go?" is showing: what to do once answered. */
  const [downloadOffer, setDownloadOffer] = useState<{ go: () => void } | null>(null);
  /** Set while "Get new tours by email" is showing: what to do once answered. */
  const [emailOffer, setEmailOffer] = useState<{ go: () => void } | null>(null);
  /** How many pairs have walked this tour together (shown once there are some). */
  const [duos, setDuos] = useState(0);
  /** The demo video player is open (web only). */
  const [showDemo, setShowDemo] = useState(false);
  /** The list of stops, and a tour's "before you go" note, open when tapped. */
  const [showStops, setShowStops] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const { height: screenHeight } = useWindowDimensions();
  useEffect(() => {
    if (!area || area.scannerOnly) return;
    let cancelled = false;
    duoCount(area.id)
      .then((n) => !cancelled && setDuos(n))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [area]);
  const online = useOnline();
  const offlineStatus = useOfflineStore((s) => (area ? s.tours[area.id]?.status : undefined));
  const { language, t } = useLanguage();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  useFocusEffect(
    useCallback(() => {
      if (!area) return;
      let cancelled = false;
      setOwned(null);
      hasTourAccess(area.id).then((result) => {
        if (!cancelled) setOwned(result);
      });
      loadTourProgress(area.id).then((progress) => {
        if (!cancelled) setSaved(progress);
      });
      return () => {
        cancelled = true;
      };
    }, [area?.id])
  );

  if (!area) {
    return (
      <SafeAreaView style={styles.container}>
        <BackButton variant="inline" style={styles.notFoundBack} toHome />
        <Text style={styles.title}>{t("tourPreview.areaNotFound")}</Text>
      </SafeAreaView>
    );
  }

  const text = localizedAreaText(area.id, language, area);
  const scannerOnly = !!area.scannerOnly;
  const demoVideo = area.demoVideo ?? EXAMPLE_DEMO;
  // Every tour offers the scanner (tours without their own landmark list use their stops):
  // free where the tour says so, otherwise with the tour.
  const showScanner = !scannerOnly && (!!area.freeLandmarkScanner || !!owned);

  // Before walking off, offer to save a tour that isn't downloaded yet, so a
  // lost signal on the way doesn't stop the narration. Only while online.
  const offerDownloadFirst = (go: () => void) => () => {
    const worthOffering =
      offlineDownloadsSupported() && !isBundledTour(area) && offlineStatus !== "ready" && online;
    if (worthOffering) setDownloadOffer({ go });
    else go();
  };

  // The first time a tour is started on a device, offer new tours by email (web only).
  const offerEmailFirst = (go: () => void) => () => {
    if (emailAlreadyAsked()) go();
    else setEmailOffer({ go });
  };

  const handleDownloadThenStart = async () => {
    const go = downloadOffer?.go;
    setDownloadOffer(null);
    await useOfflineStore.getState().download(area.id);
    go?.();
  };

  const handleStartWithoutDownload = () => {
    const go = downloadOffer?.go;
    setDownloadOffer(null);
    go?.();
  };

  const handleStartTour = () => {
    // The compass turns the direction beam under the guide on the tour map. iPhones only
    // let a tap ask for it, so it's asked here; without it the beam follows the walking direction.
    void requestOrientationPermission();
    selectArea(area.id);
    navigation.navigate("ActiveTour", { areaId: area.id });
  };

  // Straight back into the tour at the saved stop — no "Get to the start",
  // and stop 1 doesn't replay.
  const handleContinue = () => {
    if (!saved) return;
    void requestOrientationPermission();
    unlockSpeech();
    selectArea(area.id);
    useTourStore.getState().resumeAt(saved.currentIndex, saved.visitedIds);
    navigation.navigate("ActiveTour", { areaId: area.id, resume: true });
  };

  const handleStartAgain = () => {
    setSaved(null);
    void clearTourProgress(area.id);
    handleStartTour();
  };

  // Free for everyone, no purchase needed. On the web it opens the camera
  // scanner (asking for compass access first, straight from this tap); on
  // native it opens the standard landmark camera.
  const handleOpenScanner = async () => {
    if (Platform.OS === 'web') {
      const orientationGranted = await requestOrientationPermission();
      navigation.navigate('ARCamera', { areaId: area.id, orientationGranted, mode: 'scanner' });
    } else {
      navigation.navigate('CameraTour', { areaId: area.id });
    }
  };

  const handleBuy = async () => {
    if (!stripeIsConfigured.singleTour) {
      Alert.alert(t("tourPreview.paymentsNotSetTitle"), t("tourPreview.paymentsNotSetBody"));
      return;
    }
    await openTourCheckout(area.id);
  };

  const canStart = !scannerOnly && !downloadOffer;
  // The small buttons under "Start tour": every extra, a word or two each (four at most, so
  // the words fit on small phones). The landmark scanner has its own row further down.
  const tiles: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }[] = [];
  if (canStart && Platform.OS === "web") {
    tiles.push({ key: "demo", icon: "play-circle-outline", label: t("tourPreview.demo"), onPress: () => setShowDemo(true) });
  }
  if (canStart && owned) {
    tiles.push({
      key: "duo",
      icon: "people-outline",
      label: t("tourPreview.withFriend"),
      onPress: () => navigation.navigate("DuoLobby", { areaId: area.id }),
    });
  }
  if (!scannerOnly) {
    tiles.push({
      key: "photos",
      icon: "images-outline",
      label: t("tourPreview.photos"),
      onPress: () => navigation.navigate("TourGallery", { areaId: area.id }),
    });
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Always a good share of the screen, so the map never gets squeezed out by the details. */}
        <View style={[styles.mapBox, { height: Math.round(Math.min(Math.max(screenHeight * 0.36, 220), 420)) }]}>
          <RouteMap
            style={styles.map}
            region={{
              lat: area.startingPoint.lat,
              lng: area.startingPoint.lng,
              latDelta: 0.012,
              lngDelta: 0.012,
            }}
            pins={[
              {
                id: "start",
                lat: area.startingPoint.lat,
                lng: area.startingPoint.lng,
                color: colors.primary,
                title: t("common.start"),
              },
              ...(scannerOnly
                ? (area.landmarks ?? []).map((l) => ({
                    id: l.id,
                    lat: l.coordinates.lat,
                    lng: l.coordinates.lng,
                    color: colors.mapPinNeutral,
                    title: l.name,
                  }))
                : area.route.map((w) => ({
                    id: w.id,
                    lat: w.coordinates.lat,
                    lng: w.coordinates.lng,
                    color: colors.mapPinNeutral,
                    title: `${w.order}. ${w.name}`,
                  }))),
            ]}
            polyline={
              scannerOnly
                ? undefined
                : area.path ?? area.route.map((w) => ({ lat: w.coordinates.lat, lng: w.coordinates.lng }))
            }
          />
          {/* On the map, never over the text. Opened from a link there's nothing to go back to, so the Tours page instead. */}
          <BackButton
            onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("MainTabs", { screen: "Tours" }))}
          />
        </View>

        <View style={styles.sheet}>
          <View style={styles.sheetInner}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>{text.name}</Text>
              {!scannerOnly && (
                <View style={styles.pricePill}>
                  <Text style={styles.price}>{BETA ? t("beta.freeBeta") : `£${area.price.singleTour.toFixed(2)}`}</Text>
                </View>
              )}
            </View>

            {!scannerOnly && (
              <>
                <Text style={styles.meta}>
                  {area.estimatedDurationMin} {t("common.min")} · {area.estimatedDistanceKm} {t("common.km")} ·{" "}
                  {area.route.length} {t("common.stops")}
                </Text>
                <View style={styles.startRow}>
                  <Ionicons name="location-outline" size={15} color={colors.textDim} />
                  <Text style={styles.startLabel}>{area.startingPoint.label}</Text>
                </View>
              </>
            )}

            {!scannerOnly && downloadOffer ? (
              <View style={styles.offer}>
                <Text style={styles.offerTitle}>{t("offline.offerTitle")}</Text>
                <Text style={styles.offerBody}>{t("offline.offerBody")}</Text>
                {/* Most walkers just want to go, so starting straight away is the
                    main button and downloading is the quiet extra. */}
                <PressScale style={styles.cta} scaleTo={0.96} onPress={handleStartWithoutDownload}>
                  <Text style={styles.ctaText}>{t("offline.offerSkip")}</Text>
                </PressScale>
                <PressScale style={styles.startAgain} scaleTo={0.96} onPress={handleDownloadThenStart}>
                  <Text style={styles.startAgainText}>{t("offline.offerDownload")}</Text>
                </PressScale>
              </View>
            ) : null}

            {canStart &&
              (owned === null ? (
                <Skeleton style={[styles.cta, styles.ctaSkeleton]} borderRadius={14} />
              ) : owned && saved ? (
                <>
                  <PressScale style={styles.cta} scaleTo={0.96} onPress={offerDownloadFirst(handleContinue)}>
                    <Text style={styles.ctaText}>
                      {t("tourPreview.continueFromStop", { number: saved.currentIndex + 1 })}
                    </Text>
                  </PressScale>
                  <PressScale style={styles.startAgain} scaleTo={0.96} onPress={offerEmailFirst(handleStartAgain)}>
                    <Text style={styles.startAgainText}>{t("tourPreview.startAgain")}</Text>
                  </PressScale>
                </>
              ) : owned ? (
                <PressScale style={styles.cta} scaleTo={0.96} onPress={offerEmailFirst(offerDownloadFirst(handleStartTour))}>
                  <Text style={styles.ctaText}>{t("activeTour.startTour")}</Text>
                </PressScale>
              ) : (
                <PressScale style={styles.cta} scaleTo={0.96} onPress={handleBuy}>
                  <Text style={styles.ctaText}>
                    {t("tourPreview.buyTour", { price: `£${area.price.singleTour.toFixed(2)}` })}
                  </Text>
                </PressScale>
              ))}

            {scannerOnly && area.freeLandmarkScanner && (
              <PressScale style={styles.cta} scaleTo={0.96} onPress={handleOpenScanner}>
                <Text style={styles.ctaText}>{t("tourPreview.useScanner")}</Text>
              </PressScale>
            )}

            {(tiles.length > 0 || !scannerOnly) && (
              <View style={styles.tiles}>
                {tiles.slice(0, 2).map((tile) => (
                  <Tile key={tile.key} icon={tile.icon} label={tile.label} onPress={tile.onPress} styles={styles} color={colors.primary} />
                ))}
                {!scannerOnly && <OfflineTourTile area={area} />}
                {tiles.slice(2).map((tile) => (
                  <Tile key={tile.key} icon={tile.icon} label={tile.label} onPress={tile.onPress} styles={styles} color={colors.primary} />
                ))}
              </View>
            )}

            {!scannerOnly && area.route.length > 0 && (
              <View style={styles.fold}>
                <PressScale
                  style={styles.foldHead}
                  scaleTo={0.98}
                  onPress={() => setShowStops((open) => !open)}
                  role="button"
                  aria-expanded={showStops}
                >
                  <Ionicons name="list-outline" size={18} color={colors.text} />
                  <Text style={styles.foldTitle}>{t("tourPreview.theStops", { count: area.route.length })}</Text>
                  <Ionicons name={showStops ? "chevron-up" : "chevron-down"} size={18} color={colors.textDim} />
                </PressScale>
                {/* The stops, in walking order, so people can see what the tour covers. */}
                {showStops &&
                  area.route.map((w) => (
                    <View key={w.id} style={styles.stopRow}>
                      <View style={styles.stopNumber}>
                        <Text style={styles.stopNumberText}>{w.order}</Text>
                      </View>
                      <Text style={styles.stopName}>{w.name}</Text>
                    </View>
                  ))}
              </View>
            )}

            {showScanner && (
              <View style={styles.fold}>
                <PressScale style={styles.foldHead} scaleTo={0.98} onPress={handleOpenScanner} role="button">
                  <Ionicons name="scan-outline" size={18} color={colors.text} />
                  <Text style={styles.foldTitle}>{t("tourPreview.useScanner")}</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
                </PressScale>
              </View>
            )}

            {area.accessNote && (
              <View style={styles.fold}>
                <PressScale
                  style={styles.foldHead}
                  scaleTo={0.98}
                  onPress={() => setShowNote((open) => !open)}
                  role="button"
                  aria-expanded={showNote}
                >
                  <Ionicons name="information-circle-outline" size={18} color={colors.text} />
                  <Text style={styles.foldTitle}>{t("tourPreview.beforeYouGo")}</Text>
                  <Ionicons name={showNote ? "chevron-up" : "chevron-down"} size={18} color={colors.textDim} />
                </PressScale>
                {showNote && <Text style={styles.accessNote}>{area.accessNote}</Text>}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {emailOffer && (
        <EmailSignup
          // iPhones only allow asking for the compass straight from a tap, and signing up takes a moment.
          onTap={() => void requestOrientationPermission()}
          onDone={() => {
            setEmailOffer(null);
            emailOffer.go();
          }}
        />
      )}

      {showDemo && (
        <DemoVideoModal
          src={demoVideo.src}
          poster={demoVideo.poster}
          tourId={area.id}
          closeLabel={t("tourPreview.demoClose")}
          onClose={() => setShowDemo(false)}
        />
      )}
    </SafeAreaView>
  );
}

type Styles = ReturnType<typeof createStyles>;

/** One of the small square buttons under "Start tour": an icon and a word or two. */
function Tile({
  icon,
  label,
  onPress,
  styles,
  color,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  styles: Styles;
  color: string;
}) {
  return (
    <PressScale style={styles.tile} scaleTo={0.95} onPress={onPress} role="button" aria-label={label}>
      <Ionicons name={icon} size={24} color={color} />
      <Text style={styles.tileText} numberOfLines={2}>
        {label}
      </Text>
    </PressScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1 },
  notFoundBack: { margin: 16 },
  mapBox: { width: "100%" },
  map: { flex: 1 },
  sheet: {
    flexGrow: 1,
    marginTop: -20,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 32,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  // Keeps the details and buttons at a readable width on desktop.
  sheetInner: { width: "100%", maxWidth: 560, alignSelf: "center" },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  title: { flex: 1, fontSize: 26, fontWeight: "700", color: colors.text },
  pricePill: { backgroundColor: colors.background, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  price: { fontSize: 13, fontWeight: "700", color: colors.primary },
  meta: { fontSize: 15, color: colors.textMid, marginTop: 6 },
  startRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  startLabel: { flex: 1, fontSize: 13, color: colors.textDim },
  cta: {
    marginTop: 20,
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: "center",
  },
  ctaText: { color: colors.onPrimary, fontSize: 17, fontWeight: "700" },
  ctaSkeleton: { height: 55 },
  tiles: { flexDirection: "row", gap: 6, marginTop: 12 },
  tile: {
    flex: 1,
    minHeight: 76,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  tileText: { color: colors.text, fontSize: 11.5, fontWeight: "600", textAlign: "center" },
  fold: { marginTop: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingHorizontal: 14 },
  foldHead: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50 },
  foldTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: "600" },
  stopRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  stopNumber: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  stopNumberText: { color: colors.primary, fontSize: 11, fontWeight: "700" },
  stopName: { flex: 1, fontSize: 14, color: colors.text },
  offer: {
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 14,
    padding: 14,
  },
  offerTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  offerBody: { color: colors.textMid, fontSize: 13, lineHeight: 19, marginTop: 4 },
  startAgain: { marginTop: 8, paddingVertical: 10, alignItems: "center" },
  startAgainText: { color: colors.textMid, fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
  accessNote: { fontSize: 13, lineHeight: 19, color: colors.textMid, paddingBottom: 14 },
  });
}
