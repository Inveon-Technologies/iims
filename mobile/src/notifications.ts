import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Says whether notifications are allowed, and where to send them. Shows the phone's question only when asked to. */
export async function notificationState({ ask }: { ask: boolean }) {
  if (Platform.OS === "android") {
    // Android asks its question only once there is a channel.
    await Notifications.setNotificationChannelAsync("reminders", { name: "Reminders", importance: Notifications.AndroidImportance.HIGH });
  }
  let current = await Notifications.getPermissionsAsync();
  if (ask && !current.granted && current.canAskAgain) current = await Notifications.requestPermissionsAsync();
  if (!current.granted) return { permission: current.canAskAgain ? "undetermined" : "denied" };
  const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return { permission: "granted" };
  try {
    return { permission: "granted", token: (await Notifications.getExpoPushTokenAsync({ projectId })).data };
  } catch {
    // Without internet, or before Firebase is set up. The app tries again when it opens next.
    return { permission: "granted" };
  }
}
