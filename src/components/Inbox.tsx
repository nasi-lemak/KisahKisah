"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead } from "@/app/account-actions";

/** Opening the inbox marks what's shown as read, then refreshes the bell. */
export function MarkRead({ upTo }: { upTo: number }) {
  const router = useRouter();
  useEffect(() => {
    if (upTo > 0) markNotificationsRead(upTo).then(() => router.refresh());
  }, [upTo, router]);
  return null;
}

/** A UTC "YYYY-MM-DD HH:MM:SS" time shown in the reader's own timezone and language. */
export function LocalTime({ utc }: { utc: string }) {
  const iso = `${utc.replace(" ", "T")}Z`;
  const [text, setText] = useState(utc.slice(11, 16));
  useEffect(() => setText(new Date(iso).toLocaleTimeString(document.documentElement.lang || undefined, { hour: "numeric", minute: "2-digit" })), [iso]);
  return <time dateTime={iso} className="shrink-0 text-xs text-muted" suppressHydrationWarning>{text}</time>;
}
