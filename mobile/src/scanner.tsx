import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Linking, Modal, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "./colors";
import { Button, Message } from "./parts";
import { scannedPath } from "./site";

/** The camera, for the attendance code on the teacher's or the reception's screen. */
export function Scanner({ site, onClose }: { site: string; onClose: (path: string | null) => void }) {
  const [permission, ask] = useCameraPermissions();
  const [isStrange, setIsStrange] = useState(false);
  // The camera reports the same code many times a second.
  const isDone = useRef(false);

  function read(text: string) {
    const path = scannedPath(site, text);
    if (!path) return setIsStrange(true);
    if (isDone.current) return;
    isDone.current = true;
    onClose(path);
  }

  return (
    <Modal animationType="slide" onRequestClose={() => onClose(null)}>
      {permission?.granted ? (
        <View style={styles.screen}>
          <CameraView
            style={StyleSheet.absoluteFill} barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => read(data)}
          />
          <SafeAreaView style={styles.layer}>
            <Text accessibilityLiveRegion="polite" style={styles.hint}>
              {isStrange ? "This is not an attendance code. Point at the code on the screen of your class or branch." : "Point the camera at the attendance code"}
            </Text>
            <View style={styles.frame} />
            <Button onPress={() => onClose(null)}>Cancel</Button>
          </SafeAreaView>
        </View>
      ) : (
        permission && (
          <Message title="Allow the camera" text="The app needs the camera to scan the attendance code. It takes no picture while scanning.">
            <Button onPress={() => (permission.canAskAgain ? ask() : Linking.openSettings())}>
              {permission.canAskAgain ? "Continue" : "Open the phone's settings"}
            </Button>
            <Button quiet onPress={() => onClose(null)}>Cancel</Button>
          </Message>
        )
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "black" },
  layer: { flex: 1, justifyContent: "space-between", padding: 24 },
  hint: { color: "white", backgroundColor: colors.pine, fontSize: 17, lineHeight: 24, textAlign: "center", borderRadius: 10, overflow: "hidden", padding: 14 },
  frame: { alignSelf: "center", width: 260, height: 260, borderWidth: 4, borderColor: colors.marigold, borderRadius: 24 },
});
