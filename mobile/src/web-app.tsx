import * as Notifications from "expo-notifications";
import * as SplashScreen from "expo-splash-screen";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { readCall, type Answer, type Call } from "./bridge";
import { colors } from "./colors";
import { print, shareFile } from "./files";
import { signWithFingerprint } from "./fingerprint";
import { notificationState } from "./notifications";
import { answerScript, fetchFileScript, pageScript } from "./page-script";
import { Button, Message } from "./parts";
import { Scanner } from "./scanner";
import { destinationOf, isBareFile, pathOn, safePath } from "./site";

const script = pageScript(Platform.OS);

/** The website with the phone's own abilities around it. `onChangeSite` is only given in test versions. */
export function WebApp({ site, version, onChangeSite }: { site: string; version: string; onChangeSite?: () => void }) {
  const web = useRef<WebView<object>>(null);
  const [first, setFirst] = useState<string>();
  const isLoaded = useRef(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [path, setPath] = useState("/");
  const [progress, setProgress] = useState(1);
  const [problem, setProblem] = useState<"offline" | "server" | null>(null);
  const [reason, setReason] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const response = Notifications.useLastNotificationResponse();

  const go = useCallback((to: string) => {
    if (isLoaded.current) web.current?.injectJavaScript(`location.assign(${JSON.stringify(to)}); true;`);
    else setFirst(site + to);
  }, [site]);

  // A link in an email or a scanned code can open the app, or arrive while it is open.
  useEffect(() => {
    Linking.getInitialURL().then((url) => setFirst((current) => current ?? site + ((url && pathOn(site, url)) || "/")));
    const links = Linking.addEventListener("url", ({ url }) => {
      const to = pathOn(site, url);
      if (to) go(to);
    });
    return () => links.remove();
  }, [site, go]);

  useEffect(() => {
    const to = safePath(site, response?.notification.request.content.data?.path);
    if (!to) return;
    go(to);
    Notifications.clearLastNotificationResponse();
  }, [response, site, go]);

  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!canGoBack || problem) return false;
      web.current?.goBack();
      return true;
    });
    return () => back.remove();
  }, [canGoBack, problem]);

  const answer = (sent: Answer) => web.current?.injectJavaScript(answerScript(sent));

  async function openElsewhere(url: string) {
    if (destinationOf(site, url) === "payment") {
      await WebBrowser.openBrowserAsync(url, { toolbarColor: colors.pine, controlsColor: "white" });
      // The payment may have changed what the page shows.
      web.current?.reload();
    } else {
      await Linking.openURL(url);
    }
  }

  async function handle(call: Call): Promise<unknown> {
    switch (call.name) {
      case "scan": return setIsScanning(true);
      case "openSettings": return Linking.openSettings();
      case "fingerprint": return signWithFingerprint(call.request);
      case "notifications": return notificationState(call.request);
      case "print": return print(call.request);
      case "file": return shareFile(call.request);
      case "open": return openElsewhere(call.request.url);
    }
  }

  function onMessage({ nativeEvent }: WebViewMessageEvent) {
    // Only our own pages may use the phone.
    if (pathOn(site, nativeEvent.url) === null) return;
    const call = readCall(nativeEvent.data);
    if (!call) return;
    handle(call).then(
      (value) => answer({ id: call.id, value: value ?? null }),
      (error) => answer({ id: call.id, error: error instanceof Error ? error.message : "This did not work." }),
    );
  }

  /** A page may lead somewhere else by itself, such as to a payment or an online class. */
  function mayLoad({ url, isTopFrame }: { url: string; isTopFrame?: boolean }) {
    if (isTopFrame === false || destinationOf(site, url) === "here") return true;
    // The page that led there waits for ever, so it starts again.
    openElsewhere(url).catch(() => {}).finally(() => web.current?.reload());
    return false;
  }

  const retry = () => {
    setProblem(null);
    web.current?.reload();
  };

  return (
    <SafeAreaView style={styles.frame} edges={["top", "left", "right"]}>
      <SafeAreaView style={styles.page} edges={["bottom"]}>
        {isBareFile(path) && (
          <Pressable accessibilityRole="button" onPress={() => web.current?.goBack()} style={styles.back}>
            <Text style={styles.backText}>Back</Text>
          </Pressable>
        )}
        {first && (
          <WebView<object>
            ref={web}
            source={{ uri: first }}
            originWhitelist={["*"]}
            applicationNameForUserAgent={`InveonLMS/${version} (${Platform.OS})`}
            injectedJavaScriptBeforeContentLoaded={script}
            onMessage={onMessage}
            onShouldStartLoadWithRequest={mayLoad}
            onLoadProgress={({ nativeEvent }) => setProgress(nativeEvent.progress)}
            onLoadEnd={() => {
              isLoaded.current = true;
              setProgress(1);
              void SplashScreen.hideAsync();
            }}
            onNavigationStateChange={(state) => {
              setCanGoBack(state.canGoBack);
              setPath(pathOn(site, state.url) ?? "/");
            }}
            onError={({ nativeEvent }) => {
              setReason(`${nativeEvent.url || first}: ${nativeEvent.description} (${nativeEvent.code})`);
              setProblem("offline");
            }}
            onHttpError={({ nativeEvent }) => {
              // While the site is being updated, the server in front answers with 502 or 503.
              if (nativeEvent.statusCode >= 502 && pathOn(site, nativeEvent.url) !== null) setProblem("server");
            }}
            renderError={() => <View style={styles.page} />}
            onFileDownload={({ nativeEvent }) => web.current?.injectJavaScript(fetchFileScript(nativeEvent.downloadUrl))}
            onContentProcessDidTerminate={() => web.current?.reload()}
            onRenderProcessGone={() => web.current?.reload()}
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures
            pullToRefreshEnabled
            geolocationEnabled
            allowsInlineMediaPlayback
            mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
            webviewDebuggingEnabled={__DEV__}
            style={styles.page}
          />
        )}
        {progress < 1 && !problem && <View style={[styles.progress, { width: `${progress * 100}%` }]} />}
        {problem && (
          <Message
            title={problem === "offline" ? "No connection" : "Back in a moment"}
            text={problem === "offline" ? "Check your internet connection, then try again." : "Inveon LMS is being updated. Try again in a few minutes."}
          >
            {onChangeSite && problem === "offline" && <Text style={styles.reason}>{reason}</Text>}
            <Button onPress={retry}>Try again</Button>
            {onChangeSite && <Button quiet onPress={onChangeSite}>Change the address</Button>}
          </Message>
        )}
      </SafeAreaView>
      {isScanning && (
        <Scanner
          site={site}
          onClose={(to) => {
            setIsScanning(false);
            if (to) go(to);
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.pine },
  page: { flex: 1, backgroundColor: colors.page },
  progress: { position: "absolute", top: 0, left: 0, height: 3, backgroundColor: colors.marigold },
  reason: { color: colors.text, fontSize: 13 },
  back: { minHeight: 48, justifyContent: "center", paddingHorizontal: 16, backgroundColor: colors.pine },
  backText: { color: "white", fontSize: 17, fontWeight: "600" },
});
