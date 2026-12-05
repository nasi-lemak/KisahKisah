"use client";

import { useState, useTransition } from "react";
import { setMyEmailPref } from "@/app/account-actions";
import type { EmailKind, EmailPrefs } from "@/lib/email-prefs-core";
import { useT } from "./I18n";

const ROWS: { kind: EmailKind; label: "email.reminders" | "email.digest" | "email.news"; hint: "email.remindersHint" | "email.digestHint" | "email.newsHint" }[] = [
  { kind: "reminders", label: "email.reminders", hint: "email.remindersHint" },
  { kind: "digest", label: "email.digest", hint: "email.digestHint" },
  { kind: "news", label: "email.news", hint: "email.newsHint" },
];

/** Per-type email switches. Each change saves straight away. */
export function EmailPrefsForm({ initial, canReceive }: { initial: EmailPrefs; canReceive: boolean }) {
  const t = useT();
  const [prefs, setPrefs] = useState(initial);
  const [status, setStatus] = useState<{ kind: EmailKind; text: string; error?: boolean } | null>(null);
  const [, start] = useTransition();
  function toggle(kind: EmailKind, on: boolean) {
    setPrefs((p) => ({ ...p, [kind]: on }));
    start(async () => {
      const r = await setMyEmailPref(kind, on);
      if (r.error) setPrefs((p) => ({ ...p, [kind]: !on }));
      setStatus({ kind, text: r.error ?? t("email.saved"), error: !!r.error });
    });
  }
  return (
    <div className="space-y-3">
      {!canReceive && <p className="rounded-md border border-saffron/40 bg-saffron/10 px-3 py-2 text-sm">{t("email.needEmail")}</p>}
      <ul className="space-y-3">
        {ROWS.map((r) => (
          <li key={r.kind} className="flex items-start gap-3">
            <input
              id={`email-${r.kind}`}
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[var(--color-saffron)]"
              checked={prefs[r.kind]}
              onChange={(e) => toggle(r.kind, e.target.checked)}
              aria-describedby={`email-${r.kind}-hint`}
            />
            <div className="min-w-0 flex-1">
              <label htmlFor={`email-${r.kind}`} className="font-semibold">{t(r.label)}</label>
              {status?.kind === r.kind && (
                <span role="status" className={`ml-2 text-xs ${status.error ? "text-red-300" : "text-jade"}`}>{status.text}</span>
              )}
              <p id={`email-${r.kind}-hint`} className="text-sm text-muted">{t(r.hint)}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">{t("email.note")}</p>
    </div>
  );
}
