"use client";
import * as React from "react";
import { useRouter } from "next/navigation";

/** Re-fetches the server component (not the whole page) while a background job runs; pauses when the tab is hidden. */
export function AutoRefresh({ everyMs = 4000 }: { everyMs?: number }) {
  const router = useRouter();
  React.useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, everyMs);
    return () => clearInterval(id);
  }, [router, everyMs]);
  return null;
}
