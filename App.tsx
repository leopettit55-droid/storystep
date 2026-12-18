import {
  DarkTheme as NavDarkTheme,
  DefaultTheme as NavDefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
  useRoute,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useEffect, type ComponentType } from "react";
import { StatusBar } from "expo-status-bar";
import { Alert, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ErrorBoundary from "./src/components/ErrorBoundary";
import LanguageGate from "./src/components/LanguageGate";
import CookieConsent from "./src/components/CookieConsent";
import { trackScreen } from "./src/analytics";
import { startAnalyticsWiring } from "./src/analytics/wiring";
import { LanguageProvider, useLanguage } from "./src/i18n/LanguageContext";
import { ThemeProvider, useTheme } from "./src/ThemeContext";
import MainTabNavigator from "./src/navigation/MainTabNavigator";
import TourPreviewScreen from "./src/screens/TourPreviewScreen";
import ActiveTourScreen from "./src/screens/ActiveTourScreen";
import CameraTourScreen from "./src/screens/CameraTourScreen";
import ARCameraScreen from "./src/screens/ARCameraScreen";
import PrivacyPolicyScreen from "./src/screens/PrivacyPolicyScreen";
import TermsOfServiceScreen from "./src/screens/TermsOfServiceScreen";
import ComingSoonScreen from "./src/screens/ComingSoonScreen";
import ContactUsScreen from "./src/screens/ContactUsScreen";
import LeaderboardsScreen from "./src/screens/LeaderboardsScreen";
import MyPhotosScreen from "./src/screens/MyPhotosScreen";
import TourGalleryScreen from "./src/screens/TourGalleryScreen";
import DuoLobbyScreen from "./src/screens/DuoLobbyScreen";
import type { RootStackParamList } from "./src/navigation/types";
import { getAreaById } from "./src/content";
import { useAccountStore } from "./src/account/accountStore";
import { isOnline } from "./src/offline/connectivity";
import { startCompletionSync } from "./src/social/completions";
import { useHealthStore } from "./src/health/healthPreference";
import { isTourOffline, useOfflineStore } from "./src/offline/offlineStore";
import { saveAppShell } from "./src/offline/tourFiles";
import { useTourStore } from "./src/state/tourStore";
import { startFeedbackSync } from "./src/feedback/tourFeedback";
import { startAppRatingSync } from "./src/feedback/appRating";
import AppRatingPrompt from "./src/components/AppRatingPrompt";
import { localizedAreaText } from "./src/i18n/areaTranslations";
import { localizedCityName } from "./src/i18n/cityNames";
import { notifySuccess } from "./src/haptics";
import { consumePendingPurchase, grantSubscription, grantTourPurchase } from "./src/purchases/entitlements";
import { checkTourPayment, consumePurchaseReturnParam } from "./src/purchases/stripeConfig";

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Tours marked isContentComplete: false are only listed as "coming soon". This
 * keeps them closed when opened another way too (a direct link, an old invite). */
function releasedToursOnly(Screen: ComponentType) {
  return function ReleasedToursOnly() {
    const { areaId } = (useRoute().params ?? {}) as { areaId?: string };
    const area = areaId ? getAreaById(areaId) : undefined;
    return area && !area.isContentComplete ? <ComingSoonScreen /> : <Screen />;
  };
}
const TourPreview = releasedToursOnly(TourPreviewScreen);
const ActiveTour = releasedToursOnly(ActiveTourScreen);
const TourGallery = releasedToursOnly(TourGalleryScreen);
const DuoLobby = releasedToursOnly(DuoLobbyScreen);

/** Alert.alert does nothing on the web build, so the website uses the browser's own. */
function showMessage(title: string, body: string) {
  if (Platform.OS === "web") window.alert(`${title}\n\n${body}`);
  else Alert.alert(title, body);
}

async function handlePurchaseReturn(t: (key: string, vars?: Record<string, string | number>) => string) {
  const result = consumePurchaseReturnParam();
  if (!result) return;

  if (result.kind === "tour") {
    // The tour this browser sent to checkout, used when Stripe can't be asked.
    let tourId = await consumePendingPurchase();
    if (result.sessionId) {
      const check = await checkTourPayment(result.sessionId);
      if (check.status === "unpaid") {
        showMessage(t("purchase.notConfirmedTitle"), t("purchase.notConfirmedBody"));
        return;
      }
      // Stripe's record of which tour was paid for wins: the buyer may have come
      // back in a different browser, or started checkout on another tour since.
      if (check.status === "paid" && check.tourId && getAreaById(check.tourId)) tourId = check.tourId;
    }
    if (!tourId) {
      showMessage(t("purchase.unknownTourTitle"), t("purchase.unknownTourBody"));
      return;
    }
    await grantTourPurchase(tourId);
    notifySuccess();
    const area = getAreaById(tourId);
    showMessage(
      t("purchase.completeTitle"),
      t("purchase.completeBody", { name: area?.name ?? t("purchase.thisTour") })
    );
    if (navigationRef.isReady()) {
      navigationRef.navigate("TourPreview", { areaId: tourId });
    }
    return;
  }

  await grantSubscription(result.kind);
  notifySuccess();
  showMessage(
    t("purchase.subscriptionActiveTitle"),
    result.kind === "weekly" ? t("purchase.weeklyActiveBody") : t("purchase.monthlyActiveBody")
  );
}

/** Offline tours: the service worker (live web build only, so the dev server
 * never serves stale files), the downloads list, and, when any tour is
 * downloaded and there's a connection, a fresh saved copy of the app so an
 * offline visit always opens the current version. */
async function startOffline() {
  if (Platform.OS === "web" && !__DEV__ && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("[offline] service worker:", e));
  }
  await useOfflineStore.getState().load();
  const anyDownloaded = Object.values(useOfflineStore.getState().tours).some((t) => isTourOffline(t) && !t.bundled);
  if (anyDownloaded && isOnline()) void saveAppShell();
}

type Translate = ReturnType<typeof useLanguage>["t"];

const SECTION_TITLE_KEYS: Record<string, string> = {
  Map: "nav.map",
  Tours: "nav.tours",
  Account: "nav.account",
  Help: "nav.help",
  FoodStep: "foodStep.title",
  FoodStepCity: "foodStep.title",
  FoodStepMap: "foodStep.title",
  PrivacyPolicy: "home.footerPrivacy",
  TermsOfService: "home.footerTerms",
  ContactUs: "help.contactUs",
  Leaderboards: "leaderboards.title",
  MyPhotos: "photos.myTitle",
  DuoLobby: "duo.title",
};

/** The browser tab title for a screen (web only). Tour screens match the
 * static tour pages written by scripts/build-tour-pages.ts. */
function pageTitle(routeName: string | undefined, params: unknown, t: Translate, language: string): string {
  const areaId = (params as { areaId?: string } | undefined)?.areaId;
  const area = areaId ? getAreaById(areaId) : undefined;
  if (area) {
    return t("pageTitle.tour", {
      tour: localizedAreaText(area.id, language, area).name,
      city: localizedCityName(area.city, language),
    });
  }
  const key = routeName ? SECTION_TITLE_KEYS[routeName] : undefined;
  return key ? t("pageTitle.section", { section: t(key) }) : t("pageTitle.home");
}

const currentScreen = () => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined);

function AppInner() {
  const { language, t } = useLanguage();
  useEffect(() => {
    void useAccountStore.getState().load();
    void useTourStore.getState().restoreLastLocation();
    void startOffline();
    // Finished tours made offline or before signing in get sent when possible.
    startCompletionSync();
    startFeedbackSync();
    startAppRatingSync();
    void useHealthStore.getState().load();
  }, []);
  // Usage stats (PostHog, and Google Analytics on the website), only after
  // the visitor accepts the banner.
  useEffect(() => startAnalyticsWiring(), []);
  const { colors, isDark } = useTheme();
  const navTheme = isDark ? NavDarkTheme : NavDefaultTheme;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <NavigationContainer
        ref={navigationRef}
        documentTitle={{
          enabled: Platform.OS === "web",
          formatter: (_options, route) => pageTitle(route?.name, route?.params, t, language),
        }}
        linking={{
          // Real web addresses, so a printed QR code can open a specific page:
          //   /tours                    -> the Tours tab (Oxford is listed first)
          //   /tour/oxford-magdalen     -> straight to a tour's page
          // Anything unrecognised falls back to the home page as before.
          enabled: Platform.OS === "web",
          prefixes: [],
          config: {
            screens: {
              MainTabs: {
                path: "",
                screens: {
                  Home: "",
                  Map: "map",
                  Tours: "tours",
                  Account: "account",
                  Help: "help",
                  FoodStep: "foodstep",
                  FoodStepCity: "foodstep/:cityId",
                  FoodStepMap: "foodstep/:cityId/:cuisineId",
                },
              },
              TourPreview: "tour/:areaId",
              TourGallery: "tour/:areaId/gallery",
              Leaderboards: "leaderboards",
              MyPhotos: "tour-photos",
              // An invite link: storystep.site/walk-together/ABC123 (also what the QR code holds).
              DuoLobby: "walk-together/:code?",
            },
          },
        }}
        onReady={() => handlePurchaseReturn(t)}
        onStateChange={() => {
          const route = navigationRef.getCurrentRoute();
          if (!route) return;
          const areaId = (route.params as { areaId?: string } | undefined)?.areaId;
          trackScreen(route.name, areaId ? { tour_id: areaId } : undefined);
        }}
        theme={{
          ...navTheme,
          colors: { ...navTheme.colors, background: colors.background, card: colors.surface, text: colors.text, border: colors.border, primary: colors.primary },
        }}
      >
        <Stack.Navigator
          initialRouteName="MainTabs"
          screenOptions={{ headerShown: false, animation: "fade", animationDuration: 200 }}
        >
          <Stack.Screen name="MainTabs" component={MainTabNavigator} />
          <Stack.Screen name="TourPreview" component={TourPreview} />
          <Stack.Screen name="ActiveTour" component={ActiveTour} />
          <Stack.Screen
            name="CameraTour"
            component={CameraTourScreen}
            options={{ presentation: "fullScreenModal" }}
          />
          <Stack.Screen
            name="ARCamera"
            component={ARCameraScreen}
            options={{ presentation: "fullScreenModal" }}
          />
          <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
          <Stack.Screen name="TermsOfService" component={TermsOfServiceScreen} />
          <Stack.Screen name="ComingSoon" component={ComingSoonScreen} />
          <Stack.Screen name="ContactUs" component={ContactUsScreen} />
          <Stack.Screen name="Leaderboards" component={LeaderboardsScreen} />
          <Stack.Screen name="MyPhotos" component={MyPhotosScreen} />
          <Stack.Screen name="TourGallery" component={TourGallery} />
          <Stack.Screen name="DuoLobby" component={DuoLobby} />
        </Stack.Navigator>
      </NavigationContainer>
      <AppRatingPrompt currentScreen={currentScreen} />
      <LanguageGate />
      <CookieConsent onOpenPrivacy={() => navigationRef.isReady() && navigationRef.navigate("PrivacyPolicy")} />
    </GestureHandlerRootView>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <LanguageProvider>
          <AppInner />
        </LanguageProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
