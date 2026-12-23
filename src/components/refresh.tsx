"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Loads the page's data again every few seconds while something is being worked on. What is typed in forms stays. */
export function RefreshWhileWaiting({ seconds = 4 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
