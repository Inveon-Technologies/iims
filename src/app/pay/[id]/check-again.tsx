"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const TRIES = 20;

/** Loads the page again every 5 seconds until the payment is confirmed, but not for ever. */
export function CheckAgain() {
  const router = useRouter();
  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      if (++tries > TRIES) clearInterval(timer);
      else router.refresh();
    }, 5_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
