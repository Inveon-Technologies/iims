export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0));

/** What is signed. src/lib/phone-lock.ts of the website checks the same words. */
export const signedText = (challenge: string) => new TextEncoder().encode(`inveon-lms:${challenge}`);
