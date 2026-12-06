import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { importSummary } from "@/lib/importer";
import { getI18n } from "@/lib/i18n/server";
import { ImportReview } from "@/components/ImportFlow";
import type { ImportResult } from "@/lib/importer";
import { all } from "@/lib/db";

export const metadata = { title: "Import" };

const COUNTS = ["diary", "reviews", "ratings", "watched", "likes", "watchlist"] as const;

export default async function ImportJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/settings/import/${id}`);
  const s = importSummary(Number(id), user.id);
  if (!s) notFound();
  const { t } = await getI18n();
  const back = <p className="text-sm"><Link href="/settings/import" className="text-muted hover:text-white">← {t("import.title")}</Link></p>;

  if (s.job.status === "done") {
    const r = JSON.parse(s.job.result ?? "{}") as ImportResult;
    return (
      <div className="mx-auto max-w-lg space-y-6">
        {back}
        <h1 className="font-display text-3xl font-bold">{t("import.title")}</h1>
        <p role="status" className="card p-6">{t("import.done", { logs: r.logs ?? 0, reviews: r.reviews ?? 0, watchlist: r.watchlist ?? 0 })}</p>
        <Link href={`/u/${user.username}/diary`} className="btn btn-primary">{t("import.viewDiary")}</Link>
      </div>
    );
  }

  const total = s.titles.matched + s.titles.found + s.titles.missing + s.titles.pending;
  const inCatalogue = s.titles.matched + s.titles.found;
  // Entries whose title we have, i.e. what the Import button will add (at most).
  const have = new Set(all<{ key: string }>("SELECT key FROM import_titles WHERE job_id = ? AND film_id IS NOT NULL", s.job.id).map((r) => r.key));
  const entries = s.plan.logs.filter((l) => have.has(l.key)).length + s.plan.watchlist.filter((w) => have.has(w.key)).length;
  return (
    <div className="mx-auto max-w-lg space-y-6">
      {back}
      <h1 className="font-display text-3xl font-bold">{t("import.title")}</h1>
      <section className="card space-y-4 p-6">
        <h2 className="font-display text-xl font-bold">{t("import.found")} · {t(`import.source.${s.plan.source}`)}</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {COUNTS.filter((k) => s.plan.counts[k]).map((k) => (
            <div key={k} className="rounded-xl border border-line p-3">
              <dt className="text-xs text-muted">{t(`import.count.${k}`)}</dt>
              <dd className="font-display text-2xl font-bold">{s.plan.counts[k].toLocaleString()}</dd>
            </div>
          ))}
        </dl>
        <p>{t("import.titles", { matched: inCatalogue.toLocaleString(), total: total.toLocaleString() })}</p>
        <ImportReview id={s.job.id} pending={s.titles.pending} entries={entries} username={user.username} />
        <p className="text-xs text-muted">{t("import.note")}</p>
      </section>
      {s.missing.length > 0 && (
        <details className="card p-6">
          <summary className="cursor-pointer font-semibold">{t("import.missingTitle", { n: s.titles.missing.toLocaleString() })}</summary>
          <p className="mt-2 text-sm text-muted">{t("import.missingNote")}</p>
          <ul className="mt-3 columns-1 text-sm sm:columns-2">
            {s.missing.map((m) => <li key={`${m.name}|${m.year}`} className="break-inside-avoid">{m.name}{m.year ? ` (${m.year})` : ""}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
