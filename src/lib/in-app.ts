import "server-only";
import { headers } from "next/headers";

/**
 * True when the page is open in our Android or iPhone app, which adds its name to the browser's.
 * Only for what the screens show. Anyone can claim to be the app, so never decide about access with it.
 */
export const inApp = async () => (await headers()).get("user-agent")?.includes("InveonLMS/") ?? false;
