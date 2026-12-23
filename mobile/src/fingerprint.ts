import { ed25519 } from "@noble/curves/ed25519.js";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { fromBase64Url, signedText, toBase64Url } from "./encoding";

const options: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: "Confirm that it is you",
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
};
// The store does not allow a colon in a name.
const placeOf = (key: string) => key.replace(":", ".");

/**
 * Signs the website's question with a key that the phone releases only after a fingerprint or a face. Without
 * a key it makes a new one. The phone destroys the key when someone adds a finger, and then asks to be set up again.
 */
export async function signWithFingerprint({ challenge, key }: { challenge: string; key?: string }) {
  if (!SecureStore.canUseBiometricAuthentication()) throw new Error("No fingerprint or face is set up on this phone.");
  const id = key ?? `app:${Crypto.randomUUID()}`;
  if (key) {
    const kept = await SecureStore.getItemAsync(placeOf(id), options);
    if (!kept) throw new Error("This phone does not have the key any more.");
    return { id, signature: toBase64Url(ed25519.sign(signedText(challenge), fromBase64Url(kept))) };
  }
  const secret = Crypto.getRandomBytes(32);
  await SecureStore.setItemAsync(placeOf(id), toBase64Url(secret), options);
  // Android asks for the finger when it saves. An iPhone asks only when it reads.
  if (Platform.OS === "ios") await SecureStore.getItemAsync(placeOf(id), options);
  return {
    id, publicKey: toBase64Url(ed25519.getPublicKey(secret)), signature: toBase64Url(ed25519.sign(signedText(challenge), secret)),
  };
}
