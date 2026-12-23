"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "./ui";

/** Tells the server once that a page was really opened, and not only loaded in advance. */
export function MarkRead({ action }: { action: () => Promise<void> }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void action();
  }, [action]);
  return null;
}

/** Stays while the page is open, also after the server has counted the notice as read. */
export function NewBadge({ isNew }: { isNew: boolean }) {
  const [show] = useState(isNew);
  return show ? <Badge>New</Badge> : null;
}
