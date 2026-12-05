"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Registers the service worker and offers "Install the app" where the browser supports it (or an iPhone hint). */
export function PwaSetup({ installLabel, iosHint }: { installLabel: string; iosHint: string }) {
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    // Production builds only, so development never serves stale code from a cache.
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (standalone) return;
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as InstallEvent); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    const onInstalled = () => setDeferred(null);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (deferred) {
    return (
      <button type="button" className="btn btn-ghost py-1 text-xs" onClick={async () => { await deferred.prompt(); await deferred.userChoice; setDeferred(null); }}>
        {installLabel}
      </button>
    );
  }
  if (ios) return <p className="text-xs">{iosHint}</p>;
  return null;
}

export function RetryButton({ label }: { label: string }) {
  return <button type="button" className="btn btn-primary" onClick={() => location.reload()}>{label}</button>;
}
