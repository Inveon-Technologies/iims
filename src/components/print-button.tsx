"use client";

import { pageForPrinting, phoneApp } from "@/lib/phone-app";
import { Button } from "./ui";

export function PrintButton({ children }: { children: string }) {
  return (
    <Button type="button" onClick={() => {
      const app = phoneApp();
      if (app) void app.print(pageForPrinting());
      else window.print();
    }}>
      {children}
    </Button>
  );
}
