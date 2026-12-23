import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "./colors";

export function Button({ children, onPress, quiet = false }: { children: string; onPress: () => void; quiet?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.button, quiet && styles.quiet, pressed && styles.pressed]}
    >
      <Text style={[styles.buttonText, quiet && styles.quietText]}>{children}</Text>
    </Pressable>
  );
}

/** A whole screen with a short text and what to do next. */
export function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, backgroundColor: colors.page, justifyContent: "center", padding: 24, gap: 14 },
  title: { fontSize: 28, fontWeight: "700", color: colors.text },
  text: { fontSize: 17, lineHeight: 25, color: colors.quiet, marginBottom: 8 },
  button: { minHeight: 50, borderRadius: 10, backgroundColor: colors.teal, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  quiet: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.line },
  pressed: { opacity: 0.8 },
  buttonText: { color: "white", fontSize: 17, fontWeight: "600" },
  quietText: { color: colors.text },
});
