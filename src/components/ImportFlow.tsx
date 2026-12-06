"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { resolveImportStep, runImport } from "@/app/import-actions";
import type { ImportResult } from "@/lib/importer";
import { useT } from "./I18n";

/** Upload step: posts the file to /api/import, then opens the review page. */
export function ImportUpload() {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const res = await fetch("/api/import", { method: "POST", body: new FormData(e.currentTarget) }).catch(() => null);
        const j = res ? await res.json().catch(() => ({})) : { error: "Network error. Try again." };
        if (j.id) router.push(`/settings/import/${j.id}`);
        else { setError(j.error ?? "Something went wrong."); setBusy(false); }
      }}
    >
      <div>
        <label className="label" htmlFor="import-file">{t("import.file")}</label>
        <input id="import-file" name="file" type="file" accept=".zip,.csv,application/zip,text/csv" multiple required className="input" />
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? t("import.reading") : t("import.upload")}</button>
    </form>
  );
}

/** Review step: optional TMDB look-up with progress, then the import itself. */
export function ImportReview({ id, pending, entries, username }: { id: number; pending: number; entries: number; username: string }) {
  const t = useT();
  const router = useRouter();
  const [lookup, setLookup] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function findMissing() {
    setError("");
    let done = 0;
    setLookup({ done, total: pending });
    for (;;) {
      const r = await resolveImportStep(id).catch(() => ({ done: 0, left: -1, error: "Network error. Try again." }));
      done += r.done;
      setLookup({ done, total: pending });
      if (r.error) { setError(r.error); break; }
      if (r.left <= 0) break;
    }
    setLookup(null);
    router.refresh();
  }

  if (result) {
    return (
      <div className="space-y-3 rounded-xl border border-jade/40 bg-jade/10 p-4" role="status">
        <p className="font-semibold">{t("import.done", { logs: result.logs, reviews: result.reviews, watchlist: result.watchlist })}</p>
        {result.skipped > 0 && <p className="text-sm text-muted">{t("import.doneSkipped", { n: result.skipped })}</p>}
        <div className="flex flex-wrap gap-2">
          <Link href={`/u/${username}/diary`} className="btn btn-primary">{t("import.viewDiary")}</Link>
          <Link href="/settings/import" className="btn btn-ghost">{t("import.again")}</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {pending > 0 && (
        lookup ? (
          <div className="space-y-1" role="status">
            <p className="text-sm">{t("import.looking", { done: lookup.done, total: lookup.total })}</p>
            <progress className="w-full accent-[var(--color-saffron)]" max={lookup.total} value={lookup.done} />
          </div>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={findMissing}>{t("import.lookup", { n: pending })}</button>
        )
      )}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button
        type="button"
        className="btn btn-primary"
        disabled={importing || !!lookup || entries === 0}
        onClick={async () => {
          setImporting(true);
          const r = await runImport(id);
          setImporting(false);
          if (r.result) setResult(r.result);
          else setError(r.error ?? "Something went wrong.");
        }}
      >
        {importing ? t("import.importing") : t("import.go", { n: entries })}
      </button>
    </div>
  );
}
