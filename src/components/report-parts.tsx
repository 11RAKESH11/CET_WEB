"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export const PrintButton = () => <button type="button" className="btn-quiet no-print" onClick={() => window.print()}>Print or save as PDF</button>;

/** Loads fresh data while the page is on screen. */
export function Refresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
