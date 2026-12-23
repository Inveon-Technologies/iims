"use client";

import { ScanLine } from "lucide-react";
import { usePhoneApp } from "@/lib/phone-app";
import { Button } from "./ui";

/** Only in the phone app. In a browser, people scan with the camera of the phone. */
export function ScanButton() {
  const app = usePhoneApp();
  if (!app) return null;
  return (
    <Button type="button" className="min-h-14 w-full text-base" onClick={() => app.scan()}>
      <ScanLine aria-hidden className="size-5" /> Scan the code
    </Button>
  );
}
