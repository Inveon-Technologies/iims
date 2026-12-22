"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "./ui";

/** Shows a QR code that changes every few seconds, and refreshes the list beside it. */
export function LiveCode({ source, label }: { source: string; label: string }) {
  const router = useRouter();
  const [svg, setSvg] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false;
    let turn = 0;
    async function load() {
      try {
        const response = await fetch(source, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const { svg } = await response.json();
        if (stopped) return;
        setSvg(svg);
        setFailed(false);
      } catch {
        if (!stopped) setFailed(true);
      }
    }
    load();
    const timer = setInterval(() => {
      load();
      if (++turn % 2 === 0) router.refresh();
    }, 5_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [source, router]);

  return (
    <div>
      {failed && <Notice tone="error">The code cannot be refreshed. Check the internet connection.</Notice>}
      {svg && !failed && (
        // The code is drawn by our own server from our own link.
        <div role="img" aria-label={label} className="mx-auto max-w-md" dangerouslySetInnerHTML={{ __html: svg }} />
      )}
    </div>
  );
}
