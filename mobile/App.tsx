import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ChooseSite } from "./src/choose-site";
import { WebApp } from "./src/web-app";

const SAVED_SITE = "site";
const { siteUrl, allowHttp } = Constants.expoConfig!.extra as { siteUrl: string; allowHttp: boolean };

void SplashScreen.preventAutoHideAsync();

export default function App() {
  // Undefined while the phone looks for a saved address, and null when there is none.
  const [site, setSite] = useState<string | null | undefined>(siteUrl || undefined);

  useEffect(() => {
    if (!siteUrl) AsyncStorage.getItem(SAVED_SITE).then(setSite, () => setSite(null));
  }, []);
  useEffect(() => {
    if (site === null) void SplashScreen.hideAsync();
  }, [site]);

  const choose = (chosen: string | null) => {
    setSite(chosen);
    void (chosen ? AsyncStorage.setItem(SAVED_SITE, chosen) : AsyncStorage.removeItem(SAVED_SITE));
  };

  return (
    <SafeAreaProvider>
      <StatusBar style={site === null ? "dark" : "light"} />
      {site && (
        <WebApp key={site} site={site} version={Constants.expoConfig!.version!} onChangeSite={siteUrl ? undefined : () => choose(null)} />
      )}
      {site === null && <ChooseSite allowHttp={allowHttp} onChoose={choose} />}
    </SafeAreaProvider>
  );
}
