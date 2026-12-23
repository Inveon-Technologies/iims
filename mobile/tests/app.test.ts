import { ed25519 } from "@noble/curves/ed25519.js";
import { createPublicKey, verify } from "node:crypto";
import { expect, test } from "vitest";
import { readCall } from "../src/bridge";
import { fromBase64Url, signedText, toBase64Url } from "../src/encoding";
import { answerScript, pageScript } from "../src/page-script";
import { destinationOf, isBareFile, pathOn, safePath, scannedPath, siteFrom } from "../src/site";

const SITE = "https://iims.example.com";

test("a typed address becomes the site, and only with https", () => {
  expect(siteFrom(" iims.example.com/sign-in ")).toBe(SITE);
  expect(siteFrom("https://iims.example.com")).toBe(SITE);
  expect(siteFrom("http://iims.example.com")).toBeNull();
  expect(siteFrom("http://localhost:3100", true)).toBe("http://localhost:3100");
  expect(siteFrom("javascript:alert(1)")).toBeNull();
  expect(siteFrom("")).toBeNull();
});

test("look-alike addresses are not our site", () => {
  expect(pathOn(SITE, `${SITE}/i/a?x=1#y`)).toBe("/i/a?x=1#y");
  for (const other of ["https://iims.example.com.evil.test/i/a", "https://iims.example.com@evil.test/", "http://iims.example.com/", "nonsense"]) {
    expect(pathOn(SITE, other)).toBeNull();
  }
  expect(safePath(SITE, "/i/a/fees")).toBe("/i/a/fees");
  for (const bad of ["//evil.test/x", "/\\evil.test", "https://evil.test", undefined, 5]) expect(safePath(SITE, bad)).toBeNull();
});

test("the scanner opens attendance codes only", () => {
  expect(scannedPath(SITE, `${SITE}/i/a/attend/class/1?c=abc`)).toBe("/i/a/attend/class/1?c=abc");
  expect(scannedPath(SITE, `${SITE}/i/a/settings`)).toBeNull();
  expect(scannedPath(SITE, "https://evil.test/i/a/attend/class/1")).toBeNull();
  expect(scannedPath(SITE, "upi://pay?pa=x")).toBeNull();
});

test("payments open above the app, and other addresses go to the phone", () => {
  expect(destinationOf(SITE, `${SITE}/pay/1`)).toBe("here");
  expect(destinationOf(SITE, "https://rzp.io/i/abc")).toBe("payment");
  expect(destinationOf(SITE, "https://api.razorpay.com/v1/x")).toBe("payment");
  expect(destinationOf(SITE, "https://notrazorpay.com/")).toBe("phone");
  expect(destinationOf(SITE, "tel:+919876543210")).toBe("phone");
  expect(destinationOf(SITE, "https://zoom.us/j/1")).toBe("phone");
  expect(isBareFile("/i/a/files/1")).toBe(true);
  expect(isBareFile("/i/a/fees")).toBe(false);
});

test("only well-formed calls from a page are read", () => {
  expect(readCall('{"id":1,"name":"scan"}')).toMatchObject({ name: "scan" });
  expect(readCall('{"id":1,"name":"fingerprint","request":{"challenge":"x"}}')).toMatchObject({ name: "fingerprint" });
  for (const bad of [
    "x", "null", '{"name":"scan"}', '{"id":1,"name":"constructor"}', '{"id":1,"name":"notifications","request":{"ask":"yes"}}',
    '{"id":1,"name":"fingerprint","request":{"challenge":"x","key":"../other"}}',
  ]) expect(readCall(bad), bad).toBeNull();
});

test("the page gets its answers, and a failure as an error", async () => {
  const sent: { id: number; name: string }[] = [];
  const page: Record<string, any> = { ReactNativeWebView: { postMessage: (text: string) => sent.push(JSON.parse(text)) } };
  const run = (code: string) => new Function("window", "document", "location", code)(page, { addEventListener() {} }, {});
  run(pageScript("ios"));
  run(pageScript("ios"));
  const good = page.InveonApp.notifications({ ask: false });
  const bad = page.InveonApp.fingerprint({ challenge: "x" });
  run(answerScript({ id: sent[0].id, value: { permission: "granted", note: "a\u2028b" } }));
  run(answerScript({ id: sent[1].id, error: "No finger" }));
  expect(await good).toEqual({ permission: "granted", note: "a\u2028b" });
  await expect(bad).rejects.toThrow("No finger");
});

test("the website can check what the app signs", () => {
  const secret = new Uint8Array(32).fill(7);
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: toBase64Url(ed25519.getPublicKey(secret)) }, format: "jwk" });
  const signature = toBase64Url(ed25519.sign(signedText("question"), secret));
  expect(signature).toHaveLength(86);
  expect(verify(null, Buffer.from("iims:question"), key, Buffer.from(signature, "base64url"))).toBe(true);
  expect(fromBase64Url(toBase64Url(secret))).toEqual(secret);
});
