import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";
import { headers } from "next/headers";
import { databases } from "@/db";
import { account, session } from "@/db/schema";
import { auth } from "./auth";

/** Whether the person has a password. Someone who only uses Google has none, and Google checks them. */
export async function hasPassword(userId: string) {
  const [found] = await databases().auth
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")));
  return found !== undefined;
}

export const hasSecondStep = async (user: { id: string; twoFactorEnabled?: boolean | null }) => Boolean(user.twoFactorEnabled) || !(await hasPassword(user.id));

/** The browser and the system in words, as far as the browser tells. */
export function nameDevice(userAgent: string | null) {
  const text = userAgent ?? "";
  const first = (names: [RegExp, string][]) => names.find(([sign]) => sign.test(text))?.[1];
  const browser = first([[/Edg/, "Edge"], [/OPR|Opera/, "Opera"], [/SamsungBrowser/, "Samsung Internet"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]);
  const system = first([[/Android/, "Android"], [/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "Linux"]]);
  return [browser ?? "A browser", system && `on ${system}`].filter(Boolean).join(" ");
}

/** Where the person is signed in. The secret part of a session never leaves the server. */
export async function loadDevices(userId: string) {
  const here = (await auth().api.getSession({ headers: await headers() }))?.session.id;
  const rows = await databases().auth
    .select({ id: session.id, userAgent: session.userAgent, createdAt: session.createdAt })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.createdAt));
  return rows.map(({ id, userAgent, createdAt }) => ({ id, name: nameDevice(userAgent), createdAt, isHere: id === here }));
}
