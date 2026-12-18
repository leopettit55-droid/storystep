import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useMemo } from "react";
import { Platform, Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../ThemeContext";
import type { RootStackParamList } from "../navigation/types";
import type { ThemeColors } from "../theme";

interface Props {
  /** "floating" = circular, semi-transparent, for sitting over a map/photo
   * (top-left, absolute), orange with a white arrow and edge. "inline" = plain button for a normal content flow
   * (e.g. above a scrollable page's title). */
  variant?: "floating" | "inline";
  style?: StyleProp<ViewStyle>;
  /** Instead of going back a screen. */
  onPress?: () => void;
  /** To the home page instead of back a screen. Web only: the apps go back as usual. */
  toHome?: boolean;
}

/** Every stack screen pushed with headerShown:false needs its own way back —
 * there's no native header chevron to fall back on. */
export default function BackButton({ variant = "floating", style, onPress, toHome }: Props) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Pressable
      style={[variant === "floating" ? styles.floating : styles.inline, style]}
      onPress={
        onPress ??
        (toHome && Platform.OS === "web"
          ? () => navigation.navigate("MainTabs", { screen: "Home" })
          : () => navigation.goBack())
      }
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={toHome ? "Home" : "Back"}
    >
      <Ionicons
        name="chevron-back"
        size={variant === "floating" ? 22 : 18}
        color={variant === "floating" ? colors.onPrimary : colors.text}
      />
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    floating: {
      position: "absolute",
      top: 16,
      left: 16,
      zIndex: 10,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.primary,
      borderWidth: 2,
      borderColor: "#FFFFFF",
      boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
      alignItems: "center",
      justifyContent: "center",
    },
    inline: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
  });
}
